#!/usr/bin/env python3
"""Train the two-frame or three-frame basketball patch classifier (CPU).

Calibration ONLY. Colors are used to select weak training examples, never as
model features. Inspect the proposed crops when adapting the two profiles to
new footage. See docs/benchmark-results.md for the recipe and limitations.
"""

import argparse
import json
import re
import subprocess
from pathlib import Path

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

LOCAL = Path("validation/local").resolve()
SIDE = 160


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def calibration_sources(manifests):
    seen_ids, videos = set(), set()
    selected = []
    for path, profile, skip in manifests:
        path = Path(path).resolve()
        skip = float(skip)
        if profile not in ("amber", "red") or not 0 <= skip < 20:
            raise ValueError("Expected red or amber and an opening offset in [0,20) seconds.")
        manifest = read(path)
        if manifest["schemaVersion"] != 2:
            raise ValueError("Expected a version 2 manifest.")
        for clip in manifest["clips"]:
            name = clip["id"]
            video = (path.parent / clip["video"]).resolve()
            if name in seen_ids or video in videos or not re.fullmatch(r"[a-zA-Z0-9_-]+", name):
                raise ValueError(f"Duplicate or invalid clip: {name}")
            seen_ids.add(name)
            videos.add(video)
            if clip["split"] == "holdout":
                continue
            if clip["split"] != "calibration" or not clip["cohort"].startswith("controlled-"):
                raise ValueError(f"Expected controlled calibration data: {name}")
            if not video.is_relative_to(LOCAL):
                raise ValueError("Training videos must be under validation/local.")
            labels = path.parent / "labels" / "ball" / f"{name}.json"
            start = round(skip * 30) if int(clip["segmentId"]) == 0 else 0
            selected.append((name, video, labels, profile, start))
    return selected


def frames(video):
    stream = json.loads(subprocess.check_output([
        "ffprobe", "-v", "error", "-select_streams", "v:0",
        "-show_entries", "stream=width,height,avg_frame_rate", "-of", "json", str(video),
    ]))["streams"][0]
    if stream["avg_frame_rate"] != "30/1":
        raise ValueError("Use prepared 30 fps segments.")
    height = round(320 * stream["height"] / stream["width"])
    if not SIDE <= height <= 640:
        raise ValueError("Unsupported frame aspect ratio.")
    raw = subprocess.check_output([
        "ffmpeg", "-loglevel", "error", "-i", str(video), "-vf", f"scale=320:{height}:flags=bilinear",
        "-pix_fmt", "rgb24", "-f", "rawvideo", "-",
    ])
    return np.frombuffer(raw, dtype=np.uint8).reshape(-1, height, 320, 3)


def find_center(frame, profile):
    """Compact warm-color components at the apparent scale in the training crops."""
    r, g, b = frame.astype("int16").transpose(2, 0, 1)
    if profile == "amber":
        radius = 15
        mask = (r-g >= 16) & (g-b > 47) & (g-b > (r-g)*0.9) & (r > 109) & (g < 190) & (b < 120)
        mask[:208] = False
        mask[424:] = False
        y, x = np.nonzero(mask)
        if len(y) < 180:
            return
        # Keep the neighborhood of the densest diameter-wide window.
        s = np.pad(mask, (16, 16)).cumsum(0, dtype="int32").cumsum(1, dtype="int32")
        v = s[30:, 30:] + s[:-30, :-30] - s[30:, :-30] - s[:-30, 30:]
        cy, cx = np.unravel_index(v.argmax(), v.shape)
        outside = (x-cx)**2 + (y-cy)**2 > 22**2
        mask[y[outside], x[outside]] = False
    else:
        radius = 8
        mask = (r-g >= 29) & (g-b >= 4) & (r < 152) & (g < 73) & (r-b > 47) & (g*5 < r*3)
        mask[:62] = False
        mask[157:] = False
    area = np.pi * radius**2
    count = mask.sum()
    if not 0.19 * area < count < 1.45 * area:
        return
    y, x = np.nonzero(mask)
    cx, cy = np.median(x), np.median(y)
    for _ in range(3):
        inside = (x-cx)**2 + (y-cy)**2 < (radius*1.23)**2
        if inside.sum() < 0.27 * area:
            return
        cx, cy = x[inside].mean(), y[inside].mean()
    sx, sy = x[inside].std(), y[inside].std()
    if min(sx, sy) < 0.28*radius or max(sx, sy) > 0.62*radius or inside.sum()/count < 0.62:
        return
    return round(cx + 0.5, 1), round(cy + 0.5, 1), radius * 2


def training_frames(count, start, labels):
    # Three preceding frames are potential model inputs. Leave a 100 ms
    # guard either side of every original and diagnostic evaluation time.
    excluded = set()
    for label in labels:
        index = round(label["timeMs"] * 0.03)
        excluded.update(range(index - 3, index + 4))
    return (i for i in range(max(start, 3), count) if i not in excluded)


def partial_center(frame, profile):
    """Weak amber targets for slivers beside legs, at the mixed camera scale.

    Return visible area rather than diameter for minority sampling. These
    profile-specific color and framing assumptions never run in the browser.
    """
    if profile != "amber":
        raise ValueError("Three-frame crops require the amber profile.")
    r, g, b = frame.astype("int16").transpose(2, 0, 1)
    mask = (r-g >= 16) & (g-b > 47) & (g-b > (r-g)*0.9) & (r > 109) & (g < 190) & (b < 120)
    mask[:205] = False
    mask[400:] = False
    y, x = np.nonzero(mask)
    if len(y) < 40:
        return
    grid = np.histogram2d(y, x, bins=(36, 20), range=((0, 576), (0, 320)))[0]
    cy, cx = np.array(np.unravel_index(grid.argmax(), grid.shape))*16 + 8
    for radius in (26, 20, 17, 17):
        inside = (x-cx)**2 + (y-cy)**2 < radius**2
        if inside.sum() < 40:
            return
        cx, cy = x[inside].mean(), y[inside].mean()
    if max(y[inside].std(), x[inside].std()) < 3:
        return
    return cx + 0.5, cy + 0.5, int(inside.sum())


def dataset(sources, diagnostic, locate=find_center):
    crops, locations = [], []
    for name, video, sidecar, profile, start in sources:
        primary = read(sidecar)
        if primary["clipId"] != name or not primary["labels"] or name not in diagnostic:
            raise ValueError(f"Missing required evaluation times for {name}")
        samples = frames(video)
        _, h, w, _ = samples.shape
        begin = len(crops)
        for i in training_frames(len(samples), start, primary["labels"] + diagnostic[name]):
            point = locate(samples[i], profile)
            if not point:
                continue
            x, y, extent = point
            left = max(0, min(round(x) - SIDE//2, w - SIDE))
            top = max(0, min(round(y) - SIDE//2, h - SIDE))
            t = samples[i-3:i+1, top:top+SIDE, left:left+SIDE]
            gray = np.round(0.299*t[..., 0] + 0.587*t[..., 1] + 0.114*t[..., 2])
            crops.append(gray.astype("uint8"))
            locations.append([float(x) - left, float(y) - top, extent])
        print(name, len(crops) - begin, "weak examples", flush=True)
    if not crops:
        raise ValueError("No calibration crops.")
    return torch.from_numpy(np.stack(crops)), torch.tensor(locations)


def triplet_batch(imgs, pts, ids):
    """Vary the spacing of the two older samples without reversing time."""
    n = len(ids)
    centers = pts[ids, None, :2]
    pair = torch.randint(0, 3, (n,))
    target = torch.stack([imgs[ids, 3], imgs[ids, 2-(pair == 2).long()],
                          imgs[ids, 1-(pair > 0).long()]], dim=1).float()
    pos = centers + torch.rand(n, 4, 2)*9 - 4.5
    neg = torch.rand(n, 32, 2)*148 + 6
    near = centers + F.normalize(torch.randn(n, 12, 2), dim=-1)*(15 + torch.rand(n, 12, 1)*40)
    loc = torch.cat([pos, near, neg], dim=1)
    scale = 4.5 + (torch.rand(n, loc.size(1), 1, 1, 1)-0.5)*1.4
    return target, loc, scale


def train(imgs, pts, steps, triplet=False):
    torch.set_num_threads(5)
    torch.use_deterministic_algorithms(True)
    torch.manual_seed(171 if triplet else 512)
    patch, diameter = 12, 7
    n, channels, width, keep = (64, 3, 48, 8) if triplet else (80, 2, 32, 10)
    dim = patch * patch * channels
    model = nn.Sequential(nn.Linear(dim, width), nn.ReLU(), nn.Linear(width, width//2),
                          nn.ReLU(), nn.Linear(width//2, 1))
    optimizer = torch.optim.AdamW(model.parameters(), lr=0.003)
    axis = torch.arange(patch) - (patch-1)/2
    grid = torch.stack(torch.meshgrid(axis, axis, indexing="xy"), dim=-1)
    bank = torch.zeros(len(imgs), keep, dim)
    # In the triplet set the third value is visible area, not diameter.
    if triplet:
        weights = torch.where(pts[:, 2] < 180, 4., torch.where(pts[:, 2] < 320, 2., 1.))
    for step in range(steps):
        ids = torch.multinomial(weights, n, replacement=True) if triplet else torch.randint(0, len(imgs), (n,))
        centers, size = pts[ids, None, :2], pts[ids, None, 2:3]
        if triplet:
            target, loc, scale = triplet_batch(imgs, pts, ids)
        else:
            pos = centers + (torch.rand(n, 4, 2)-0.5)*size*0.3
            neg = torch.rand(n, 56, 2)*SIDE
            near = centers + F.normalize(torch.randn(n, 12, 2), dim=-1)*size*(0.53 + torch.rand(n, 12, 1)*1.8)
            loc = torch.cat([pos, near, neg], dim=1)
            scale = size[:, :, None, None, :]/diameter * (0.82 + torch.rand(n, loc.size(1), 1, 1, 1)*0.36)
            # Current frame paired with the same region 1-3 frames earlier.
            target = torch.stack([imgs[ids, 3], imgs[ids, torch.randint(0, 3, (n,))]], dim=1).float()
        coords = loc[:, :, None, None] + grid*scale
        patches = F.grid_sample(target, (coords/SIDE*2-1).flatten(1, 2), align_corners=False,
                                padding_mode="border").view(n, channels, -1, patch, patch)
        if step % 2:
            patches = patches.flip(-1)
        blur = step % 7 == 1 if triplet else step % 4 == 0
        if blur:
            patches = F.avg_pool2d(patches.flatten(0, 1), 3, stride=1, padding=1,
                                   count_include_pad=False).view(n, channels, -1, patch, patch)
        patches = patches.flatten(3)
        patches += torch.randn_like(patches)*(2 if triplet else 1.8)
        current = patches[:, 0]
        centered = current - current.mean(dim=2, keepdim=True)
        luma = centered / torch.sqrt(centered.square().mean(dim=2, keepdim=True) + 144)
        delta = current - patches[:, 1]
        if triplet:
            older = current - patches[:, 2]
            patches = torch.cat([luma, (delta/50).clamp(-2, 2), (older/50).clamp(-2, 2)], dim=-1)
        else:
            patches = torch.cat([luma, (delta.abs()/40).clamp(max=2)], dim=-1)
        # Retain the most convincing negatives per crop between batches.
        inputs = torch.cat([patches, bank[ids]], dim=1)
        logits = model(inputs).squeeze(-1)
        negative = logits[:, 4:].clone()
        reject = (loc[:, 4:] - centers).norm(dim=-1) < (15 if triplet else size[:, :, 0]*0.52)
        negative[:, :loc.size(1)-4].masked_fill_(reject, -100)
        hard = negative.topk(keep)
        # A crop can occur more than once in the same batch. Explicitly keep
        # the last entry rather than race duplicate indexed writes on CPU.
        mined = inputs[:, 4:].gather(1, hard.indices.unsqueeze(-1).expand(-1, -1, dim))
        last = {key: i for i, key in enumerate(ids.tolist())}
        bank[list(last)] = mined[list(last.values())]
        loss = F.softplus(-logits[:, :4]).mean()
        if triplet:
            loss = loss + 1.8*F.softplus(hard.values).mean() + F.softplus(negative).mean()
        else:
            loss = loss + F.softplus(hard.values).mean()*2.5
        optimizer.zero_grad()
        loss.backward()
        optimizer.step()
        if step % 500 == 0:
            print(step, round(loss.item(), 4), flush=True)
        if step == (2600 if triplet else 2500):
            optimizer.param_groups[0]["lr"] = 0.0008

    def packed(tensor):
        return [round(x, 6) for x in tensor.detach().flatten().tolist()]

    layers = [{"weights": packed(layer.weight), "bias": packed(layer.bias)}
              for layer in model if isinstance(layer, nn.Linear)]
    if triplet:
        return dict(id="ball-triplet-v1", layers=layers, patchSize=patch, diameter=diameter,
                    trainingFrames=len(imgs), calibrationOnly=True,
                    channels=["normalizedLuma", "signedLumaDifference", "signedOlderLumaDifference"])
    return dict(id="ball-temporal-v1", calibrationOnly=True, trainingFrames=len(imgs),
                patchSize=patch, diameter=diameter, layers=layers,
                channels=["normalizedLuma", "absoluteLumaDifference"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", nargs=3, metavar=("MANIFEST", "PROFILE", "SKIP_SECONDS"),
                        action="append", required=True)
    parser.add_argument("--diagnostic-labels", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--triplet", action="store_true", help="Train the partial-disk model (amber profile only)")
    parser.add_argument("--steps", type=int)
    args = parser.parse_args()
    out = args.output.resolve()
    steps = args.steps if args.steps is not None else (4000 if args.triplet else 3500)
    if out.exists() or not out.is_relative_to(LOCAL) or out.suffix != ".json" or steps < 1:
        parser.error("Use a new .json under validation/local and a positive number of steps.")
    locate = partial_center if args.triplet else find_center
    samples = dataset(calibration_sources(args.dataset), read(args.diagnostic_labels), locate)
    result = train(*samples, steps, triplet=args.triplet)
    with out.open("x", encoding="utf-8") as f:
        json.dump(result, f, separators=(",", ":"), allow_nan=False)
        f.write("\n")
    print(result["trainingFrames"], "training crops;", out)


if __name__ == "__main__":
    main()

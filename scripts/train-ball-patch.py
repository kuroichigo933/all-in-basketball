"""Train a compact, grayscale basketball sliding-window classifier on calibration images."""
import argparse
import json
from pathlib import Path
import subprocess

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

PATCH = 12
DIAMETER = 7
SIDE = 208


def load_dataset(root):
    data = json.loads((root / "dataset.json").read_text(encoding="utf8"))
    if data["split"] != "calibration" or any(row["split"] != "calibration" for row in data["samples"]):
        raise ValueError("Only calibration samples are permitted")
    images, boxes = [], []
    for sample in data["samples"]:
        if not sample["trainingEligible"] or sample["visibility"] != "visible":
            continue
        path = (root / sample["image"]).resolve()
        if not path.is_relative_to(root.resolve()):
            raise ValueError("Image must belong to the calibration dataset")
        box = sample["box"]
        # Make the ball approximately 14px across, independent of format.
        width = round(14 / box["width"])
        height = round(14 / box["height"])
        raw = subprocess.check_output(["ffmpeg", "-loglevel", "error", "-i", str(path), "-vf",
                                       f"scale={width}:{height}:flags=area", "-pix_fmt", "gray",
                                       "-frames:v", "1", "-f", "rawvideo", "-"])
        image = torch.from_numpy(np.frombuffer(raw, dtype=np.uint8).copy().reshape(height, width)).float()
        x = (box["x"] + box["width"] / 2) * width
        y = (box["y"] + box["height"] / 2) * height
        left = min(max(0, round(x - SIDE / 2)), max(0, width - SIDE))
        top = min(max(0, round(y - SIDE / 2)), max(0, height - SIDE))
        tile = image[top:top + SIDE, left:left + SIDE]
        images.append(F.pad(tile[None], (0, SIDE - tile.shape[1], 0, SIDE - tile.shape[0]), mode="replicate"))
        boxes.append((x - left, y - top))
    if not images:
        raise ValueError("No eligible visible basketballs")
    return torch.stack(images), torch.tensor(boxes)


def train(images, centers):
    model = nn.Sequential(nn.Linear(PATCH * PATCH, 24), nn.ReLU(), nn.Linear(24, 12), nn.ReLU(), nn.Linear(12, 1))
    optimizer = torch.optim.AdamW(model.parameters(), lr=0.003)
    axis = torch.arange(PATCH) - (PATCH - 1) / 2
    grid = torch.stack(torch.meshgrid(axis, axis, indexing="xy"), dim=-1)
    n = len(images)
    bank = torch.empty(n, 0, PATCH * PATCH)
    for step in range(1250):
        # A few positives and many hard negatives (limbs, shoes, seams and background).
        pos = centers[:, None] + (torch.rand(n, 4, 2) - 0.5) * 4.2
        neg = torch.rand(n, 96, 2) * SIDE
        offsets = torch.randn(n, 12, 2)
        near = centers[:, None] + F.normalize(offsets, dim=-1) * (7 + torch.rand(n, 12, 1) * 24)
        loc = torch.cat([pos, neg, near], dim=1)
        scale = 1.55 + torch.rand(n, loc.size(1), 1, 1, 1) * 1.0
        coords = loc[:, :, None, None] + grid * scale
        patches = F.grid_sample(images, (coords / SIDE * 2 - 1).flatten(1, 2),
                                align_corners=False, padding_mode="border").view(n, -1, PATCH, PATCH)
        if step % 2:
            patches = patches.flip(-1)
        patches = patches.reshape(-1, 1, PATCH, PATCH)
        if step % 5 == 0:
            patches = F.avg_pool2d(patches, 3, stride=1, padding=1, count_include_pad=False)
        patches = patches.flatten(1)
        patches += torch.randn_like(patches) * 2
        patches -= patches.mean(dim=1, keepdim=True)
        patches /= torch.sqrt(patches.square().mean(dim=1, keepdim=True) + 12 ** 2)
        inputs = torch.cat([patches.view(n, -1, PATCH * PATCH), bank], dim=1)
        logits = model(inputs).squeeze(-1)
        negative = logits[:, 4:].clone()
        negative[:, :loc.size(1) - 4].masked_fill_((loc[:, 4:] - centers[:, None]).norm(dim=-1) < 7, -100)
        # Revisit shapes that scored highest on earlier passes through the gym.
        hard = negative.topk(20)
        bank = inputs[:, 4:].gather(1, hard.indices.unsqueeze(-1).expand(-1, -1, PATCH * PATCH))
        loss = F.softplus(-logits[:, :4]).mean() + F.softplus(hard.values).mean() * 2
        optimizer.zero_grad()
        loss.backward()
        optimizer.step()
        if step % 100 == 0:
            print(step, round(loss.item(), 4), flush=True)
    return model


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    torch.set_num_threads(4)
    torch.manual_seed(19)
    images, centers = load_dataset(args.dataset)
    model = train(images, centers)
    layers = [{"weights": layer.weight.detach().flatten().tolist(), "bias": layer.bias.detach().tolist()}
              for layer in model if isinstance(layer, nn.Linear)]
    for layer in layers:
        for key in layer:
            layer[key] = [round(x, 6) for x in layer[key]]
    args.output.write_text(json.dumps(dict(id="ball-patch-v1", calibrationOnly=True, trainingFrames=len(images),
                                           patchSize=PATCH, diameter=DIAMETER, layers=layers), separators=(",", ":")) + "\n",
                           encoding="utf8")


if __name__ == "__main__":
    main()

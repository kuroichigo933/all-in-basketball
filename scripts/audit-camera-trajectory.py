#!/usr/bin/env python3
"""Locate possible jumps between hand labels on the amber calibration source.

Diagnostic only: the weak centers overlap training and preferentially cover
unobstructed orange disks. Never use them to label events or pass a gate.
"""
import argparse
import json
import math
from pathlib import Path
import runpy

training = runpy.run_path(str(Path(__file__).with_name("train-temporal-ball-patch.py")))
read = training["read"]
RADIUS = 15  # pixels at 320px wide in the training-only amber profile


def reference(manifest, skip):
    clips = read(manifest)["clips"]
    if not clips or any(c["split"] != "calibration" or int(c["segmentId"]) != i or
                        c["sourceId"] != clips[0]["sourceId"] for i, c in enumerate(clips)):
        raise ValueError("Expected consecutive calibration clips from one source.")
    points, offset, height = {}, 0, None
    sources = training["calibration_sources"]([(manifest, "amber", skip)])
    for clip, (_, video, _, profile, start) in zip(clips, sources):
        samples = training["frames"](video)
        if height is not None and height != samples.shape[1]:
            raise ValueError("Camera segments must have the same dimensions.")
        height = samples.shape[1]
        if len(samples) != round(clip["labelReview"]["durationMs"] * 0.03):
            raise ValueError("Frame count differs from reviewed duration.")
        for i in range(start, len(samples)):
            center = training["find_center"](samples[i], profile)
            if center:
                points[offset+i] = center[:2]
        offset += len(samples)
        del samples
    if not points:
        raise ValueError("No compact amber regions found.")
    return points, height, offset


def audit(samples, frames, points, height, preview=False):
    if not samples or len(samples) != len(frames):
        raise ValueError("Sample and frame counts must match.")
    previous = -1
    missing, wrong, predicted, measured = [], [], 0, 0
    for sample, (_, index) in zip(samples, frames):
        if type(index) is not int or index <= previous or abs(index*1000/30 - sample["timeMs"]) > 301:
            raise ValueError("Invalid frame index or clock drift.")
        previous = index
        if index not in points:
            continue
        point = sample["ball"]
        if point is None:
            missing.append(index)
            continue
        x, y = points[index]
        error = math.hypot(point["x"]*320 - x, point["y"]*height - y)
        if not math.isfinite(error):
            raise ValueError("Invalid point.")
        if error > RADIUS:
            wrong.append(index)
        elif preview or sample["ballMeasured"]:
            measured += 1
        else:
            predicted += 1
    return dict(samples=len(samples), comparable=measured + predicted + len(missing) + len(wrong),
                measuredHits=measured, predictedHits=predicted, wrongFrames=wrong, missingFrames=missing)


def audit_overlay(entries, points, height):
    """Marker geometry at paint opportunities, not compositor timestamps.

    Report every sampled source frame once. Lag comparisons use the same
    frames at each offset, without filling any missing markers.
    """
    shifts = range(-4, 5)
    previous = -1
    comparable = hits = missing = shared = 0
    errors = {shift: [] for shift in shifts}
    for index, marker in entries:
        if type(index) is not int or index < 0 or index <= previous or index >= 8191:
            raise ValueError("Expected increasing camera overlay frame indices.")
        previous = index
        if index not in points:
            continue
        comparable += 1
        if marker is None:
            missing += 1
            continue
        x, y = marker["x"]*320, marker["y"]*height
        if not math.isfinite(x) or not math.isfinite(y):
            raise ValueError("Invalid overlay position.")
        hits += math.dist((x, y), points[index]) <= RADIUS
        if all(index+shift in points for shift in shifts):
            shared += 1
            for shift in shifts:
                errors[shift].append(math.dist((x, y), points[index+shift]))
    return dict(samples=len(entries), comparable=comparable, hits=hits, missing=missing,
                wrong=comparable-hits-missing, shared=shared,
                hitsBySourceOffset={k: sum(d <= RADIUS for d in v) for k, v in errors.items()},
                meanErrorPxBySourceOffset={k: round(sum(v)/shared, 2) if shared else None for k, v in errors.items()})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--skip-seconds", type=float, default=10)
    parser.add_argument("--overlay", action="store_true", help="Read .overlay.json sidecars from the browser test")
    parser.add_argument("sessions", type=Path, nargs="+")
    args = parser.parse_args()
    points, height, total = reference(args.manifest, args.skip_seconds)
    reports = {}
    for path in args.sessions:
        session = read(path)
        if session["sampling"]["strategy"] != "live-throttled" or session["clip"]["id"] != "live-session":
            raise ValueError("Expected a live camera export.")
        observations = [o for o in session["observations"] if o["playerDetected"]]
        full = audit(observations, read(path.with_suffix(".frames.json")), points, height)
        report = {"full": full}
        if args.overlay:
            report["overlay"] = audit_overlay(read(path.with_suffix(".overlay.json")), points, height)
        if session.get("previewSamples"):
            report["preview"] = audit(session["previewSamples"], read(path.with_suffix(".preview.json")),
                                      points, height, preview=True)
        reports[str(path)] = report
    print(json.dumps(dict(diagnosticOnly=True, sourceFrames=total, compactAmberFrames=len(points),
                          radiusPx=RADIUS, sessions=reports), indent=2))


if __name__ == "__main__":
    main()

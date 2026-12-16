"""Run with python scripts/test-temporal-ball-patch.py (requires training dependencies)."""
import json
import runpy
import tempfile
import unittest
from pathlib import Path

import torch
import numpy as np

training = runpy.run_path(str(Path(__file__).with_name("train-temporal-ball-patch.py")))
trajectory = runpy.run_path(str(Path(__file__).with_name("audit-camera-trajectory.py")))
camera = runpy.run_path(str(Path(__file__).with_name("prepare-indexed-camera.py")))


class PatchTrainingTest(unittest.TestCase):
    def test_camera_tiers_stamp_after_degradation_and_refuse_overwrites(self):
        root = camera["ROOT"]
        with tempfile.TemporaryDirectory() as directory:
            task = camera["camera_command"]
            with self.assertRaisesRegex(ValueError, "local clips"):
                task(Path(directory) / "video.mjpeg", [root / "clip.mp4"], "hard")
        for tier in ["easy", "medium", "hard"]:
            command = task(root / "unused-test-output.mjpeg", [root / "clip.mp4"], tier)
            self.assertIn("-n", command)
            filters = command[command.index("-filter_complex") + 1]
            self.assertEqual(filters.count("drawbox="), 14)
            self.assertIn("fps=30", filters)
            for effect in camera["TIERS"][tier]:
                self.assertLess(filters.index(effect), filters.index("drawbox="))
            self.assertNotIn("tmix", filters)
            self.assertEqual(command[-2], "mjpeg")

    def test_overlay_uses_the_same_indices_to_compare_source_lag(self):
        points = {i: (i * 20, 100) for i in range(14)}
        rows = [[4, {"x": 60/320, "y": 0.5}], [5, None],
                [6, {"x": 100/320, "y": 0.5}], [13, {"x": 260/320, "y": 0.5}]]
        report = trajectory["audit_overlay"](rows, points, 200)
        self.assertEqual(report["comparable"], 4)
        self.assertEqual((report["hits"], report["wrong"], report["missing"]), (1, 2, 1))
        self.assertEqual(report["shared"], 2)
        self.assertEqual(report["hitsBySourceOffset"][-1], 2)
        self.assertEqual(report["hitsBySourceOffset"][0], 0)
        with self.assertRaisesRegex(ValueError, "indices"):
            trajectory["audit_overlay"](rows + rows, points, 200)

    def test_trajectory_keeps_missing_wrong_and_predicted_separate(self):
        samples = [dict(timeMs=i*100, ball={"x": 0.5, "y": 0.5}, ballMeasured=i != 1)
                   for i in range(5)]
        samples[2]["ball"] = None
        samples[3]["ball"]["x"] = 0.75
        frames = [[0, 3*i] for i in range(5)]
        points = {i*3: (160, 100) for i in range(4)}
        report = trajectory["audit"](samples, frames, points, 200)
        self.assertEqual(report, dict(samples=5, comparable=4, measuredHits=1, predictedHits=1,
                                      missingFrames=[6], wrongFrames=[9]))
        with self.assertRaisesRegex(ValueError, "index"):
            trajectory["audit"](samples, frames[:-1]+[frames[3]], points, 200)

    def test_dense_reference_rejects_holdout_before_reading_video(self):
        with tempfile.TemporaryDirectory() as path:
            manifest = Path(path) / "manifest.json"
            manifest.write_text(json.dumps({"clips": [{"split": "holdout"}]}))
            with self.assertRaisesRegex(ValueError, "calibration"):
                trajectory["reference"](manifest, 10)

    def test_partial_crops_require_an_amber_fragment(self):
        image = np.zeros((568, 320, 3), dtype=np.uint8)
        locate = training["partial_center"]
        self.assertIsNone(locate(image, "amber"))
        with self.assertRaisesRegex(ValueError, "amber"):
            locate(image, "red")
        image[260:264, 150:162, :] = [180, 140, 50]
        self.assertEqual(locate(image, "amber"), (156, 262, 48))

    def test_repeated_triplet_training_matches_despite_oversampling(self):
        imgs = torch.arange(4*4*160*160, dtype=torch.uint8).view(4, 4, 160, 160)
        pts = torch.tensor([[80., 80., size] for size in (44, 150, 260, 410)])
        first = training["train"](imgs, pts, 4, triplet=True)
        self.assertEqual(first, training["train"](imgs, pts, 4, triplet=True))
        self.assertEqual(first["id"], "ball-triplet-v1")
        self.assertEqual(len(first["layers"][0]["weights"]), 12*12*3*48)

    def test_exclude_scored_frames_from_current_and_history(self):
        indices = list(training["training_frames"](30, 0, [{"timeMs": 300}, {"timeMs": 600}]))
        self.assertEqual(indices, [3, 4, 5, 13, 14, *range(22, 30)])
        for i in indices:
            self.assertFalse({9, 18}.intersection(range(i-3, i+1)))

    def test_skip_holdout_before_opening_sidecars_and_reject_duplicate_video(self):
        with tempfile.TemporaryDirectory() as path:
            manifest = Path(path) / "manifest.json"
            clip = dict(id="one", segmentId="000", video=str(training["LOCAL"] / "one.mp4"),
                        cohort="controlled-test", split="holdout")
            args = [(manifest, "red", "0")]
            manifest.write_text(json.dumps(dict(schemaVersion=2, clips=[clip])))
            self.assertEqual(training["calibration_sources"](args), [])
            other = dict(clip, id="two", split="calibration")
            manifest.write_text(json.dumps(dict(schemaVersion=2, clips=[clip, other])))
            with self.assertRaisesRegex(ValueError, "Duplicate"):
                training["calibration_sources"](args)

    def test_repeated_batch_indices_are_deterministic(self):
        imgs = torch.arange(4*4*160*160, dtype=torch.uint8).view(4, 4, 160, 160)
        pts = torch.tensor([[80., 80., 20.]] * 4)
        first = training["train"](imgs, pts, 4)
        second = training["train"](imgs, pts, 4)
        self.assertEqual(first, second)
        self.assertEqual(first["trainingFrames"], 4)
        self.assertEqual(len(first["layers"][0]["weights"]), 12*12*2*32)


if __name__ == "__main__":
    unittest.main()

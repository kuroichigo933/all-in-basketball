import test from "node:test";
import assert from "node:assert/strict";
import { detectBallPatches } from "../lib/motion/ballPatches.ts";
import { rankBallCandidates } from "../lib/motion/calibratedBallCandidateRanker.ts";
import type { BallMeasurement } from "../lib/motion/onlineBallTracker.ts";

const pose = { leftWrist: { x: 0.3, y: 0.4 }, rightWrist: { x: 0.7, y: 0.4 },
  leftHip: { x: 0.42, y: 0.5 }, rightHip: { x: 0.58, y: 0.5 },
  leftKnee: { x: 0.3, y: 0.75 }, rightKnee: { x: 0.7, y: 0.75 } };

test("ignores untextured patches, invalid dimensions and collapsed player scale", () => {
  const pixels = new Uint8ClampedArray(100 * 80 * 4).fill(120);
  assert.deepEqual(detectBallPatches(pixels, 100, 80, pose), []);
  assert.deepEqual(detectBallPatches(pixels, 80, 80, pose), []);
  assert.deepEqual(detectBallPatches(pixels, 100, 80, { ...pose, leftHip: pose.rightHip }), []);
});

test("grayscale patch detection responds to a compact dark circle without color or movement", () => {
  const width = 100, height = 80;
  const pixels = new Uint8ClampedArray(width * height * 4).fill(190);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const offset = (y * width + x) * 4;
    if (Math.hypot(x - 30, y - 42) < 10) pixels.fill(30, offset, offset + 3);
  }
  const candidates = detectBallPatches(pixels, width, height, pose);
  assert.ok(candidates.length > 0 && candidates.length <= 3);
  assert.ok(Math.hypot(candidates[0].point.x * width - 30, candidates[0].point.y * height - 42) < 6);
  assert.ok(candidates[0].confidence >= 0.65);
});

test("a corroborated basketball wins over an isolated high patch score on the floor", () => {
  const ball: BallMeasurement = { point: { x: 0.3, y: 0.48 }, confidence: 0.8,
    source: "detected", detectorId: "ball-patch-v1", apparentSize: 0.06 };
  const ranked = rankBallCandidates([ball, { ...ball, point: { x: 0.43, y: 0.88 }, confidence: 0.995 },
    { ...ball, source: "color", detectorId: undefined, confidence: 0.4 }], pose);
  assert.ok(ranked[0].identityConfidence > ranked[1].identityConfidence);
  assert.ok(ranked.every((item) => item.identityConfidence >= 0 && item.identityConfidence <= 1));
});

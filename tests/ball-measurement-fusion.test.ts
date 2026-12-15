import test from "node:test";
import assert from "node:assert/strict";
import { fuseBallMeasurements } from "../lib/motion/ballMeasurementFusion.ts";
import type { BallMeasurement } from "../lib/motion/onlineBallTracker.ts";

const candidate = (x: number, source: BallMeasurement["source"], overrides: Partial<BallMeasurement> = {}): BallMeasurement => ({
  point: { x, y: 0.6 }, confidence: 0.6, source, apparentSize: 0.06,
  appearanceConfidence: 0.8, identityConfidence: 0.9, ...overrides,
});

test("fuses overlapping cross-detector evidence into one stable center", () => {
  const fused = fuseBallMeasurements([
    candidate(0.4, "color", { apparentSize: 0.08 }),
    candidate(0.42, "motion", { apparentSize: 0.05 }),
  ]);
  assert.equal(fused.length, 1);
  assert.equal(fused[0].source, "color");
  assert.ok(fused[0].point.x > 0.4 && fused[0].point.x < 0.42);
  assert.ok(fused[0].point.x < 0.41, "the full-sized color component should outweigh a motion fragment");
});

test("keeps same-source and spatially separate candidates independent", () => {
  const sameSource = fuseBallMeasurements([candidate(0.4, "motion"), candidate(0.41, "motion")]);
  const separate = fuseBallMeasurements([candidate(0.2, "color"), candidate(0.7, "motion")]);
  assert.equal(sameSource.length, 2);
  assert.equal(separate.length, 2);
});

test("a second detector cannot bridge two nearby candidates from the same source", () => {
  const fused = fuseBallMeasurements([candidate(0.4, "motion"), candidate(0.42, "color"), candidate(0.44, "motion")]);
  assert.equal(fused.length, 2);
  assert.equal(fused[1].point.x, 0.44);
});

test("preserves learned-detector provenance when evidence is fused", () => {
  const fused = fuseBallMeasurements([
    candidate(0.4, "color"),
    candidate(0.41, "detected", { detectorId: "basketball-model", confidence: 0.8 }),
  ]);
  assert.equal(fused[0].source, "detected");
  assert.equal(fused[0].detectorId, "basketball-model");
  assert.equal(fused[0].confidence, 0.8);
});

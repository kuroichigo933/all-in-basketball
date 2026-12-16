import test from "node:test";
import assert from "node:assert/strict";
import { fuseBallMeasurements } from "../lib/motion/ballMeasurementFusion.ts";
import { APPEARANCE_ID } from "../lib/motion/ballAppearance.ts";
import type { BallMeasurement } from "../lib/motion/onlineBallTracker.ts";

const candidate = (x: number, source: BallMeasurement["source"], overrides: Partial<BallMeasurement> = {}): BallMeasurement => ({
  point: { x, y: 0.6 }, confidence: 0.6, source, apparentSize: 0.06,
  appearanceConfidence: 0.8, identityConfidence: 0.9, ...overrides,
});

test("a tiny weak motion fragment cannot acquire a wrist even with a high pose score", () => {
  const fragment = candidate(0.3, "motion", { apparentSize: 0.009, confidence: 0.1, identityConfidence: 0.98 });
  const ball = candidate(0.31, "detected");
  assert.deepEqual(fuseBallMeasurements([fragment]), []);
  assert.deepEqual(fuseBallMeasurements([ball, fragment]), [ball]);
  for (const change of [{ confidence: 0.2 }, { apparentSize: 0.012 }, { detectorId: "radial-appearance-v1" }]) {
    assert.equal(fuseBallMeasurements([{ ...fragment, ...change }]).length, 1);
  }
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

test("weights the reference disk above an overlapping partial patch without hiding patch provenance", () => {
  const patch = candidate(0.42, "detected", { detectorId: "ball-patch-v1" });
  const [center] = fuseBallMeasurements([candidate(0.4, "color", { detectorId: APPEARANCE_ID }), patch]);
  assert.ok(center.point.x > 0.4 && center.point.x < 0.41);
  assert.equal(center.detectorId, patch.detectorId);
});

test("a strong raw color fragment can combine with a moving edge but not a clothing patch", () => {
  const edge = candidate(0.4, "motion", { apparentSize: 0.05 });
  const fragment = candidate(0.424, "color", { apparentSize: 0.03 });
  const [merged] = fuseBallMeasurements([edge, fragment]);
  assert.ok(merged.point.x > edge.point.x && merged.point.x < fragment.point.x);
  assert.equal(fuseBallMeasurements([{ ...edge, detectorId: "radial-appearance-v1" }, fragment]).length, 2);
  assert.equal(fuseBallMeasurements([edge, { ...fragment, confidence: 0.1 }]).length, 2);
});

test("an oversized moving limb cannot shift or inflate a session disk", () => {
  const disk = candidate(0.42, "color", { detectorId: APPEARANCE_ID, apparentSize: 0.05 });
  const arm = candidate(0.4, "motion", { apparentSize: 0.08 });
  assert.deepEqual(fuseBallMeasurements([arm, disk]), [disk]);
  const [fused] = fuseBallMeasurements([arm, disk, candidate(0.41, "detected")]);
  assert.equal(fused.source, "detected");
  assert.equal(fused.apparentSize, 0.06);
  assert.ok(fused.point.x > 0.41);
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

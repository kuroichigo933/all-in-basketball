import test from "node:test";
import assert from "node:assert/strict";
import { ballTrajectory, crossingGeometry, checkedIntermediateBall } from "../lib/motion/intermediateBall.ts";
import { validateAnalysisExport } from "../lib/motion/validation.ts";
import type { MotionObservation } from "../lib/motion/types.ts";

const sample = (timeMs: number, x: number): MotionObservation => ({
  timeMs, ball: { x, y: 0.55 }, playerDetected: true, ballMeasured: true, ballConfidence: 0.7, poseConfidence: 0.9,
  leftHip: { x: 0.44, y: 0.46 }, rightHip: { x: 0.56, y: 0.46 }, leftKnee: { x: 0.34, y: 0.7 },
  rightKnee: { x: 0.66, y: 0.7 }, leftWrist: { x: 0.4, y: 0.5 }, rightWrist: { x: 0.6, y: 0.5 },
});
const a = sample(0, 0.44);
const reading = { timeMs: 32, point: { x: 0.52, y: 0.65 }, confidence: 0.7 };
const b = { ...sample(80, 0.56), intermediateBall: reading };

test("the live trajectory retains validated readings, expires old points and breaks on loss", () => {
  assert.deepEqual(ballTrajectory([a,b]), [a.ball, reading.point, b.ball]);
  assert.deepEqual(ballTrajectory([a,b], 48), [b.ball]);
  assert.deepEqual(ballTrajectory([a,b], 49), [reading.point, b.ball]);
  assert.deepEqual(ballTrajectory([a, { ...a, timeMs: 20, ball: null }, b]), [b.ball]);
  assert.deepEqual(ballTrajectory([a, { ...b, ballMeasured: false }]), [a.ball, b.ball]);
});

test("a weak sideways excursion does not override two consistent measured positions", () => {
  const next = { ...sample(66, 0.45), intermediateBall: { ...reading, confidence: 0.21, point: { x: 0.53, y: 0.55 } } };
  assert.equal(checkedIntermediateBall(a, next), null);
  assert.ok(checkedIntermediateBall(a, { ...next, intermediateBall: { ...next.intermediateBall, confidence: 0.6 } }));
  assert.ok(checkedIntermediateBall(a, { ...next, intermediateBall: { ...next.intermediateBall, point: { x: 0.45, y: 0.68 } } }));
});

test("an intermediate bounce refines an existing crossing in both directions", () => {
  for (const [before, after, offset] of [[a,b,-0.06], [{...b, timeMs:0}, {...a,timeMs:80,intermediateBall:reading},0.06]] as const) {
    const { ratio, y } = crossingGeometry(before, after, offset, -offset);
    assert.ok(Math.abs(ratio - (offset < 0 ? 0.3 : 0.55)) < 0.0001);
    assert.ok(Math.abs(y - 0.625) < 0.0001);
  }
});

test("stale, unbounded or unmeasured samples never substitute for a valid pose pair", () => {
  for (const invalid of [
    { ...b, timeMs: 151 }, { ...b, ballMeasured: false }, { ...b, playerDetected: false },
    { ...b, intermediateBall: { ...reading, confidence: 0.08 } },
    { ...b, intermediateBall: { ...reading, point: { x: 0.9, y: 0.1 } } },
    { ...b, intermediateBall: { ...reading, timeMs: 0 } },
  ]) {
    assert.equal(checkedIntermediateBall(a, invalid), null);
    assert.deepEqual(crossingGeometry(a, invalid, -0.06, 0.06), { ratio: 0.5, y: 0.55 });
  }
  const reversed = { ...b, intermediateBall: { ...reading, point: { x: 0.43, y: 0.6 } } };
  assert.deepEqual(crossingGeometry(a, reversed, -0.06, 0.06), { ratio: 0.5, y: 0.55 });
});

test("an export requires intermediate times strictly between their bracketing poses", () => {
  const data = { schemaVersion: 2, sampleIntervalMs: 80, observations: [a,b], labels: [] };
  assert.doesNotThrow(() => validateAnalysisExport(data));
  for (const invalid of [{ timeMs: 80 }, { timeMs: 0 }, { confidence: 2 }, { point: { x: -1, y: 0 } }]) {
    assert.throws(() => validateAnalysisExport({ ...data,
      observations: [a, { ...b, intermediateBall: { ...reading, ...invalid } }] }), /intermediate/);
  }
});

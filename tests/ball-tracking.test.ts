import test from "node:test";
import assert from "node:assert/strict";
import { trackBallContinuity } from "../lib/motion/trackBall.ts";
import { APPEARANCE_ID } from "../lib/motion/ballAppearance.ts";
import type { MotionObservation } from "../lib/motion/types.ts";

const frame = (timeMs: number, x: number | null): MotionObservation => ({
  timeMs, poseConfidence: 0.9, ballConfidence: x === null ? 0 : 0.8,
  ball: x === null ? null : { x, y: 0.6 },
  leftWrist: { x: 0.3, y: 0.5 }, rightWrist: { x: 0.7, y: 0.5 },
  leftHip: { x: 0.4, y: 0.5 }, rightHip: { x: 0.6, y: 0.5 },
  leftKnee: { x: 0.42, y: 0.75 }, rightKnee: { x: 0.58, y: 0.75 },
});

test("rejects only bounded one-frame sideways reference jumps in the move history", () => {
  const before = { ...frame(0, 0.35), ballMeasured: true };
  const spike = { ...frame(80, 0.66), ballDetectorId: APPEARANCE_ID, ballSource: "color" as const,
    ballMeasured: true, ballMeasurement: { x: 0.66, y: 0.6 },
    leftShoulder: { x: 0.4, y: 0.25 }, rightShoulder: { x: 0.6, y: 0.25 } };
  const after = { ...frame(160, 0.37), ballMeasured: true };
  const corrected = trackBallContinuity([before, spike, after])[1];
  assert.equal(corrected.ballSource, "interpolated");
  assert.equal(corrected.ballMeasurement, undefined);
  assert.equal(corrected.ball?.x, 0.36);
  assert.equal(spike.ball?.x, 0.66);
  assert.equal(trackBallContinuity([before, spike])[1].ball?.x, 0.66);
  assert.equal(trackBallContinuity([before, spike, { ...after, ballMeasured: false }])[1].ball?.x, 0.66);
  assert.equal(trackBallContinuity([before, spike, { ...after, ball: { x: 0.73, y: 0.6 } }])[1].ball?.x, 0.66);
  assert.equal(trackBallContinuity([before, { ...spike, ball: { x: 0.37, y: 0.88 } }, after])[1].ball?.y, 0.88);
});

test("a one-sample leg lock cannot create a second switch during a handoff", () => {
  const make = (t: number, x: number) => ({
    ...frame(t, x), ballMeasured: true, leftShoulder: { x: 0.45, y: 0.3 }, rightShoulder: { x: 0.55, y: 0.3 },
    ballDetectorId: "ball-patch-v1",
  });
  for (const mirror of [false, true]) {
    const observations = [0.45, 0.53, 0.47, 0.61].map((x, i) => make(i * 83, mirror ? 1 - x : x));
    const result = trackBallContinuity(observations);
    assert.equal(result[1].ballMeasured, true);
    assert.equal(result[2].ballMeasured, false);
    assert.equal(result[2].ballSource, "interpolated");
    assert.ok(Math.abs(result[2].ball!.x - (mirror ? 0.43 : 0.57)) < 0.001);
    assert.ok(observations.every((o) => o.ballMeasured));
  }
});

test("a motion-only shoe jump between aligned measured bounces is not a handoff", () => {
  for (const sign of [-1, 1]) {
    const points = [0.06, -0.034, 0.052].map((dx, i) => ({
      ...frame(70 * i, 0.5 + sign * dx), ballMeasured: true,
      leftShoulder: { x: 0.44, y: 0.3 }, rightShoulder: { x: 0.56, y: 0.3 },
      ballSource: i === 1 ? "motion" as const : "detected" as const,
    }));
    assert.equal(trackBallContinuity(points.slice(0, 2))[1].ballMeasured, true);
    const filtered = trackBallContinuity(points);
    assert.equal(filtered[1].ballSource, "interpolated");
    assert.equal(filtered[1].ballMeasured, false);
    assert.equal(points[1].ballSource, "motion");
    points[2].ballSource = "motion";
    assert.equal(trackBallContinuity(points)[1].ballMeasured, true);
    points[2].ballSource = "detected";
    points[2].ball!.x = 0.5 - sign * 0.13;
    assert.equal(trackBallContinuity(points)[1].ballMeasured, true, "continued transfer");
  }
});

test("a pair of radial locks cannot split a continuing transfer into two events", () => {
  for (const mirror of [false, true]) {
    const samples = [0.48, 0.53, 0.46, 0.47, 0.61].map((x, i) => ({
      ...frame(i * 70, mirror ? 1 - x : x), ballMeasured: true,
      leftShoulder: { x: 0.45, y: 0.3 }, rightShoulder: { x: 0.55, y: 0.3 },
      ballSource: (i === 2 || i === 3 ? "motion" : "detected") as MotionObservation["ballSource"],
      ballDetectorId: i === 2 || i === 3 ? "radial-appearance-v1" : "sports-ball",
    }));
    const result = trackBallContinuity(samples);
    assert.deepEqual(result.map(o => o.ballMeasured), [true, true, false, false, true]);
    assert.equal(result[2].ballSource, "interpolated");
    assert.equal(result[3].ballMeasurement, undefined);
    assert.ok(samples.every(o => o.ballMeasured));
    const preserved = (seq: MotionObservation[], maxGapMs?: number) =>
      assert.ok(trackBallContinuity(seq, { maxGapMs }).every(o => o.ballMeasured));
    preserved(samples.slice(0, 4)); // no catch
    preserved(samples, 180);
    preserved(samples.map((o, i) => i === 0 ? { ...o, ball: samples[4].ball } : o)); // actual turn
    preserved(samples.map((o, i) => i === 2 ? { ...o, ballDetectorId: "sports-ball", ballSource: "detected" } : o));
  }
});

test("a measured catch can disprove two weak patches locked on one knee", () => {
  for (const sign of [-1, 1]) {
    const series = [0, 0.135, 0.135, -0.075].map((dx, i) => ({
      ...frame(70 * i, 0.5 + sign * dx), ballMeasured: true, ballMeasurementSize: 0.06,
      leftKnee: { x: 0.5 + sign * 0.14, y: 0.6 },
      ballConfidence: [0.85, 0.7, 0.7, 0.98][i], ballDetectorId: "ball-patch-v1",
    }));
    assert.deepEqual(trackBallContinuity(series).map(o => o.ballMeasured), [true, false, false, true]);
    for (const change of [{ ballConfidence: 0.9 }, { leftKnee: { x: 0.5, y: 0.7 } },
      { ballDetectorId: "sports-ball" }]) {
      const other = series.map((o, i) => i === 2 ? { ...o, ...change } : o);
      assert.ok(trackBallContinuity(other).every(o => o.ballMeasured));
    }
  }
});

test("corrects a brief sideways patch lock only after a measured return", () => {
  for (const direction of [-1, 1]) {
    const series = [0, 0.17, 0.18, 0.13, 0.01].map((dx, i) => ({
      ...frame(i * 66, 0.5 + direction * dx), ballMeasured: true,
      ballDetectorId: i === 0 || i === 4 ? "sports-ball" : i === 2 ? "ball-temporal-v1" : "ball-patch-v1",
    }));
    assert.ok(trackBallContinuity(series.slice(0, 4)).every((o) => o.ballMeasured));
    const result = trackBallContinuity(series);
    assert.ok(result.slice(1, 4).every((o) => !o.ballMeasured && o.ballSource === "interpolated" &&
      !o.ballDetectorId && Math.abs(o.ball!.x - 0.5) <= 0.01));
    assert.ok(series.every((o) => o.ballMeasured));
    assert.ok(trackBallContinuity(series, { maxGapMs: 200 }).every((o) => o.ballMeasured));
    series[2].ballDetectorId = "sports-ball";
    assert.ok(trackBallContinuity(series).every((o) => o.ballMeasured));
  }
});

test("only a confirmed descending wrist release can recover a missing acquisition frame", () => {
  const first = { ...frame(100, null), playerDetected: true };
  const box = { timeMs: 100, point: { x: 0.3, y: 0.53 }, confidence: 0.45, size: 0.06, detectorId: "sports-ball" };
  const next: MotionObservation = { ...frame(200, 0.32), playerDetected: true, ballMeasured: true, ballSource: "detected",
    leftWrist: { x: 0.32, y: 0.57 }, ballMeasurementSize: 0.07, acquisitionBox: box };
  assert.equal(trackBallContinuity([first])[0].ball, null);
  const recovered = trackBallContinuity([first, next])[0];
  assert.deepEqual(recovered.ball, box.point);
  assert.equal(recovered.ballMeasured, true);
  assert.equal(recovered.ballDetectorId, box.detectorId);
  assert.equal(first.ball, null);
  for (const change of [{ timeMs: 300 }, { ballMeasured: false }, { ballSource: "motion" as const },
    { ballMeasurementSize: 0.14 }, { leftWrist: first.leftWrist }, { leftWrist: { ...next.leftWrist, visibility: 0.1 } },
    { acquisitionBox: { ...box, detectorId: "ball-patch-v1" } }, { acquisitionBox: { ...box, timeMs: 50 } }]) {
    assert.equal(trackBallContinuity([first, { ...next, ...change }])[0].ball, null);
  }
});

test("interpolates a short gap bounded by plausible detections", () => {
  const tracked = trackBallContinuity([frame(0, 0.3), frame(100, null), frame(200, null), frame(300, 0.6)]);
  assert.equal(tracked[1].ballSource, "interpolated");
  assert.ok(Math.abs(tracked[1].ball!.x - 0.4) < 0.001);
  assert.ok(Math.abs(tracked[2].ball!.x - 0.5) < 0.001);
  assert.ok(Math.abs(tracked[1].ballConfidence - 0.56) < Number.EPSILON);
});

test("does not invent an unbounded or long-gap track", () => {
  const leading = trackBallContinuity([frame(0, null), frame(100, 0.3)]);
  assert.equal(leading[0].ball, null);
  const long = trackBallContinuity([frame(0, 0.3), frame(300, null), frame(600, 0.5)]);
  assert.equal(long[1].ball, null);
});

test("rejects physically implausible jumps", () => {
  const tracked = trackBallContinuity([frame(0, 0), frame(100, null), frame(200, 1)], { maxNormalizedSpeedPerSecond: 2 });
  assert.equal(tracked[1].ball, null);
});

test("preserves measurement provenance and does not use predictions as anchors", () => {
  const color = { ...frame(0, 0.2), ballSource: "color" as const };
  const predicted = { ...frame(100, 0.8), ballSource: "interpolated" as const, ballConfidence: 0.3 };
  const motion = { ...frame(200, 0.4), ballSource: "motion" as const };
  const tracked = trackBallContinuity([color, predicted, motion]);
  assert.equal(tracked[0].ballSource, "color");
  assert.equal(tracked[1].ballSource, "interpolated");
  assert.ok(Math.abs(tracked[1].ball!.x - 0.3) < 0.001);
  assert.equal(tracked[2].ballSource, "motion");
});

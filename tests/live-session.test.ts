import test from "node:test";
import assert from "node:assert/strict";
import { LiveSession, replayLiveMoves } from "../lib/motion/liveSession.ts";
import { replayContinuousCalibration } from "../lib/motion/continuousCalibration.ts";
import type { MotionObservation } from "../lib/motion/types.ts";

const frame = (timeMs: number, x: number, y = 0.62): MotionObservation => ({
  timeMs, poseConfidence: 0.9, ballConfidence: 0.85, ball: { x, y },
  leftWrist: { x: 0.32, y: 0.58 }, rightWrist: { x: 0.68, y: 0.58 },
  leftHip: { x: 0.4, y: 0.48 }, rightHip: { x: 0.6, y: 0.48 },
  leftKnee: { x: 0.42, y: 0.75 }, rightKnee: { x: 0.58, y: 0.75 },
});

function segment(index: number): Parameters<typeof replayContinuousCalibration>[0][number] {
  const observations = Array.from({ length: 6 }, (_, i) => ({
    ...frame(i * 100, 0.3), ballCandidates: [], ball: null, ballConfidence: 0,
  }));
  return {
    clip: { id: "test-" + index, sourceId: "test", cohort: "drill", segmentId: String(index), split: "calibration",
      observations: "test.json", expected: [{ move: "crossover", startMs: 100, endMs: 450 }],
      labelReview: { protocol: "manual-independent-event-v1", reviewFps: 10, durationMs: 500, reviewedLabelCount: 1 } },
    data: { schemaVersion: 2, labels: [], result: null, observations, sampleIntervalMs: 100 },
  };
}

test("continuous replay handles shared timestamps once and shifts labels without mutating them", () => {
  const second = segment(1);
  const report = replayContinuousCalibration([segment(0), second]);
  assert.equal(report.samples, 11);
  assert.equal(report.durationMs, 1000);
  assert.deepEqual(report.missed.map((e) => e.startMs), [100, 600]);
  assert.equal(second.clip.expected[0].startMs, 100);
  assert.equal(second.data.observations[0].timeMs, 0);
});

test("continuous replay refuses cross-split, cross-source and discontinuous clips", () => {
  const next = segment(1);
  next.clip.split = "holdout";
  assert.throws(() => replayContinuousCalibration([segment(0), next]), /calibration/);
  next.clip.split = "calibration";
  next.clip.sourceId = "other";
  assert.throws(() => replayContinuousCalibration([segment(0), next]), /one source/);
  assert.throws(() => replayContinuousCalibration([segment(0), segment(2)]), /consecutive/);
  const truncated = segment(0);
  truncated.data.observations.splice(3);
  assert.throws(() => replayContinuousCalibration([truncated, segment(1)]), /timing/);
});

test("camera and replay emit the same completed move only after it settles", () => {
  const transfer = [frame(0, 0.3), frame(250, 0.5, 0.49), frame(500, 0.7)];
  assert.deepEqual(replayLiveMoves(transfer), []);
  const observations = [...transfer, frame(700, 0.65), frame(900, 0.63), frame(1200, 0.63)];
  const session = new LiveSession();
  const events = observations.map((item) => session.update(item).completed).filter(Boolean);
  assert.equal(events.length, 1);
  assert.equal(events[0]?.move, "behind-the-back");
  assert.equal(events[0]?.emittedAtMs, 900);
  assert.deepEqual(replayLiveMoves(observations), events);
});

test("live windows expire old observations and never mutate earlier positions", () => {
  const session = new LiveSession();
  session.update(frame(0, 0.3));
  const gap = session.update({ ...frame(100, 0.9), ballSource: "interpolated" });
  const filled = session.update(frame(200, 0.5));
  assert.equal(gap.tracked[1].ball?.x, 0.9);
  assert.equal(filled.tracked[1].ball?.x, 0.4);
  assert.equal(session.update(frame(4300, 0.5)).tracked.length, 1);
  assert.throws(() => session.update(frame(4300, 0.5)), /increase/);
});

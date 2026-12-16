import test from "node:test";
import assert from "node:assert/strict";
import { LiveSession, replayLiveMoves } from "../lib/motion/liveSession.ts";
import { replayContinuousCalibration } from "../lib/motion/continuousCalibration.ts";
import { evaluateCameraCalibration, reducedCadence } from "../lib/motion/cameraCalibration.ts";
import { combineCameraLabels, scoreCameraOverlay, scoreIndexedCamera } from "../lib/motion/indexedCamera.ts";
import { summarizeSampling } from "../lib/motion/sampling.ts";
import { summarizeAnalysis } from "../lib/motion/detectMoves.ts";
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

test("full-pass selection audit separates lost candidates, detector misses and unsampled labels", () => {
  const { clip, data } = segment(0);
  const labels = { [clip.id]: [0, 100, 200, 400].map((timeMs) => ({
    timeMs, visibility: "visible", box: { x: 0.45, y: 0.55, width: 0.1, height: 0.1 },
  })) };
  data.observations = [0, 100, 200].map((timeMs) => ({
    ...frame(timeMs, timeMs === 200 ? 0.5 : 0.85), playerDetected: true,
    ballCandidates: timeMs === 0 ? [{ point: { x: 0.5, y: 0.6 }, source: "motion", confidence: 0.3 }] : [],
  }));
  const score = () => scoreIndexedCamera(data, [[0, 0], [100, 3], [200, 6]], [clip], labels);
  const report = score();
  assert.deepEqual(report.selectionMissesMs, { unsampled: [400], notProposed: [100], notSelected: [0] });
  assert.equal(report.nearest.truePositives, 1);
  assert.equal(report.nearest.falseNegatives, 3);
  data.observations[0].ballCandidates![0].point.x = NaN;
  assert.throws(score, /candidate point/);
  delete data.observations[0].ballCandidates;
  assert.equal(score().selectionMissesMs, undefined);
  assert.deepEqual(score().nearest, report.nearest);
});

test("combined schedules cannot award the same captured position twice", () => {
  const { clip, data } = segment(0);
  data.observations = [{ ...frame(100, 0.5), playerDetected: true }];
  const labels = (timeMs: number) => ({ [clip.id]: [
    { timeMs, visibility: "visible", box: { x: 0.45, y: 0.55, width: 0.1, height: 0.1 } },
  ] });
  const score = (schedule: Record<string, unknown>) => scoreIndexedCamera(data, [[0, 3]], [clip], schedule).nearest;
  assert.equal(score(labels(67)).truePositives, 1);
  assert.equal(score(labels(133)).truePositives, 1);
  const combined = score(combineCameraLabels([clip], labels(133), labels(67)));
  assert.equal(combined.truePositives, 1);
  assert.equal(combined.falseNegatives, 1);
  assert.throws(() => combineCameraLabels([clip], labels(67), labels(67)), /Duplicate/);
  assert.throws(() => combineCameraLabels([clip], labels(67), labels(500)), /interval/);
});

test("overlay evaluation counts missing circles, not nearby frames or predictions from the tracker", () => {
  const { clip } = segment(0);
  const box = { x: 0.45, y: 0.55, width: 0.1, height: 0.1 };
  const labels = { [clip.id]: [0, 100, 200, 300].map(timeMs => ({ timeMs, visibility: "visible", box })) };
  const ball = { x: 0.5, y: 0.6 };
  const samples = [[0, ball], [3, null], [4, ball], [6, { x: 0.2, y: 0.6 }], [8, ball]];
  const result = scoreCameraOverlay(samples, [clip], labels);
  assert.equal(result.exactSamples, 3);
  assert.equal(result.exact?.truePositives, 1);
  assert.equal(result.exact?.falseNegatives, 2);
  assert.deepEqual(result.unsampledMs, [300]);
  assert.equal(scoreCameraOverlay([[1, ball]], [clip], labels).exact, null);
  assert.throws(() => scoreCameraOverlay([[1, ball], [1, ball]], [clip], labels), /index/);
  assert.throws(() => scoreCameraOverlay([[1, { ...ball, y: NaN }]], [clip], labels), /position/);
  assert.throws(() => scoreCameraOverlay(samples, [{ ...clip, split: "holdout" }], labels), /calibration/);
});

test("indexed camera separates exact source samples from nearest-frame scoring", () => {
  const { clip, data } = segment(0);
  data.observations = [0, 100, 200].map((t) => ({ ...frame(t, 0.5), playerDetected: t !== 100 }));
  const labels = { [clip.id]: [0, 233, 500].map((timeMs) => ({
    timeMs, visibility: "visible", box: { x: 0.45, y: 0.55, width: 0.1, height: 0.1 },
  })) };
  const report = scoreIndexedCamera(data, [[0, 0], [200, 6]], [clip], labels);
  assert.equal(report.visibleLabels, 3);
  assert.equal(report.exactSamples, 1);
  assert.equal(report.exact?.truePositives, 1);
  assert.equal(report.nearest.truePositives, 2);
  assert.equal(report.nearest.falseNegatives, 1);
  assert.equal(report.pastOnly.truePositives, 2);
  const early = { [clip.id]: [{ ...labels[clip.id][1], timeMs: 167 }] };
  const later = scoreIndexedCamera(data, [[0, 0], [200, 6]], [clip], early);
  assert.equal(later.nearest.truePositives, 1);
  assert.equal(later.pastOnly.truePositives, 0);
  assert.equal(later.pastOnly.falseNegatives, 1);
  data.previewSamples = [
    { timeMs: 0, ball: { x: 0.9, y: 0.1 } }, { timeMs: 100, ball: null }, { timeMs: 233, ball: { x: 0.5, y: 0.62 } },
  ];
  const preview = scoreIndexedCamera(data, [[0, 0], [200, 6]], [clip], labels, [[0, 0], [100, 3], [233, 7]]);
  assert.ok("withPreview" in preview);
  assert.equal(preview.motionHistory, undefined);
  assert.equal(preview.exactSamples, 1);
  assert.equal(preview.withPreview.indexedFrames, 3);
  assert.equal(preview.withPreview.exactSamples, 2);
  assert.equal(preview.withPreview.exact?.truePositives, 2);
  assert.equal(preview.withPreview.nearest.falseNegatives, 1);
  assert.throws(() => scoreIndexedCamera(data, [[0, 0], [200, 6]], [clip], labels, [[0, 0]]), /counts/);
  assert.throws(() => scoreIndexedCamera(data, [[0, 0]], [clip], labels), /counts/);
  assert.throws(() => scoreIndexedCamera(data, [[0, 3], [200, 2]], [clip], labels), /index/);
  assert.throws(() => scoreIndexedCamera(data, [[0, 0], [200, 88]], [clip], labels), /drift/);
});

test("a neighboring visible frame cannot establish a measurement during an exact occlusion", () => {
  const { clip, data } = segment(0);
  data.observations = [{ ...frame(100, 0.5), playerDetected: true, ballMeasured: true }];
  const score = (timeMs: number) => scoreIndexedCamera(data, [[100, 3]], [clip],
    { [clip.id]: [{ timeMs, visibility: "occluded" }] });
  assert.equal(score(133).occlusion.measuredFrames, 1);
  assert.equal(score(133).exactOcclusion?.measuredFrames, 0);
  assert.equal(score(133).exactOcclusion?.unmatchedLabels, 1);
  assert.equal(score(100).exactOcclusion?.measuredFrames, 1);
});

test("camera provenance counts measurements on the selected samples without rematching a prediction", () => {
  const { clip, data } = segment(0);
  const point = { x: 0.5, y: 0.62 };
  data.observations = [0, 100, 200].map((timeMs) => ({
    ...frame(timeMs, 0.5), playerDetected: true, ballMeasured: timeMs !== 100,
    ballMeasurement: timeMs !== 100 ? point : undefined,
  }));
  data.previewSamples = [100, 167].map((timeMs) => ({ timeMs, ball: point }));
  const labels = { [clip.id]: [0, 100, 167].map((timeMs) => ({
    timeMs, visibility: "visible", box: { x: 0.45, y: 0.55, width: 0.1, height: 0.1 },
  })) };
  const report = scoreIndexedCamera(data, [[0, 0], [100, 3], [200, 6]], [clip], labels, [[100, 3], [167, 5]]);
  assert.ok("withPreview" in report);
  assert.deepEqual(report.localized, { measured: 2, predicted: 1, unknown: 0 });
  assert.deepEqual(report.pastOnlyLocalized, { measured: 1, predicted: 1, unknown: 0 });
  assert.equal(report.withPreview.raw?.truePositives, 2);
  assert.deepEqual(report.withPreview.localized, report.localized);
  assert.deepEqual(report.withPreview.pastOnlyLocalized, report.localized);
});

test("indexed motion history counts only linked, checked readings and never replaces a full pass", () => {
  const { clip, data } = segment(0);
  const point = { x: 0.5, y: 0.62 };
  data.observations = [0, 100, 200, 300].map((timeMs) => ({
    ...frame(timeMs, 0.5), playerDetected: true, ballMeasured: true,
    intermediateBall: timeMs ? { timeMs: timeMs - 50, point, confidence: timeMs === 200 ? 0.05 : 0.7 } : undefined,
  }));
  data.previewSamples = [50, 150, 250].map((timeMs) => ({ timeMs, ball: point }));
  const labels = { [clip.id]: [33, 133, 300].map((timeMs) => ({
    timeMs, visibility: "visible", box: { x: 0.45, y: 0.55, width: 0.1, height: 0.1 },
  })) };
  const score = () => scoreIndexedCamera(data, [[0,0],[100,3],[200,6],[300,9]], [clip], labels, [[50,1],[150,4],[250,9]]);
  const report = score();
  assert.ok("motionHistory" in report && report.motionHistory);
  assert.equal(report.exactSamples, 1);
  assert.equal(report.withPreview.exactSamples, 3);
  assert.equal(report.motionHistory.attached, 3);
  assert.equal(report.motionHistory.verified, 2);
  assert.equal(report.motionHistory.indexedFrames, 5);
  assert.equal(report.motionHistory.exactSamples, 2);
  data.previewSamples[0].ball = { x: 0.2, y: 0.2 };
  assert.throws(score, /captured preview/);
});

test("cadence stress drops stale paired readings and preserves the captured session", () => {
  const point = { x: 0.5, y: 0.6 };
  const samples = Array.from({ length: 6 }, (_, i) => ({
    ...frame(i * 66, 0.5),
    intermediateBall: { timeMs: i * 66 - 33, point, confidence: 0.8 },
    acquisitionBox: { timeMs: i * 66 - 66, point, size: 0.1, confidence: 0.9, detectorId: "object" },
  }));
  const result = reducedCadence(samples, 0, false);
  assert.deepEqual(result.map(o => o.timeMs), [66, 132, 264, 330]);
  assert.deepEqual(result.map(o => o.intermediateBall?.timeMs), [undefined, 99, undefined, 297]);
  assert.deepEqual(result.map(o => o.acquisitionBox?.timeMs), [undefined, 66, undefined, 264]);
  assert.ok(reducedCadence(samples, 2, true).every(o => !o.intermediateBall));
  assert.ok(samples.every(o => o.intermediateBall && o.acquisitionBox));
});

test("camera calibration compares delivered events separately from replay and optional center review", () => {
  const { clip, data } = segment(0);
  const second = segment(1).clip;
  const manifest = { schemaVersion: 2 as const, clips: [clip, second] };
  data.observations = Array.from({ length: 11 }, (_, i) => frame(i * 100, 0.3));
  data.clip = clip;
  data.sampling = summarizeSampling(data.observations, 1000, 100, "live-throttled");
  data.result = summarizeAnalysis(data.observations, [
    { move: "crossover", startMs: 600, endMs: 900, confidence: 0.8, evidence: [] },
  ]);
  assert.throws(() => evaluateCameraCalibration(manifest, data), /live camera/);
  data.clip = { ...clip, id: "live-session" };
  const report = evaluateCameraCalibration(manifest, data, { crossover: [0.7] });
  const stress = evaluateCameraCalibration(manifest, data, { crossover: [0.7] }, undefined, { cadenceStress: true });
  assert.equal(report.cadenceStress, undefined);
  assert.deepEqual(stress.delivered, report.delivered);
  assert.deepEqual(stress.replay, report.replay);
  assert.deepEqual(stress.cadenceStress?.map(s => s.samples), [7, 7, 8, 7, 7, 8]);
  assert.ok(stress.cadenceStress?.every(s => s.replay.total.falseNegatives === 2));
  assert.equal(report.delivered.total.truePositives, 1);
  assert.equal(report.delivered.total.falseNegatives, 1);
  assert.equal(report.delivered.centerAudit?.total.falseNegatives, 0);
  assert.equal(report.delivered.emissionDelayMs, null);
  const timed = [
    { ...data.result.moves[0], startMs: 0, endMs: 300, emittedAtMs: 550 },
    { ...data.result.moves[0], startMs: 400, endMs: 800, emittedAtMs: 1000 },
  ];
  const timing = () => evaluateCameraCalibration(manifest,
    { ...data, result: { ...data.result!, moves: timed } }).delivered.emissionDelayMs;
  assert.deepEqual(timing(), { samples: 2, median: 225, p95: 250, maximum: 250 });
  timed[0].emittedAtMs = 200;
  assert.equal(timing(), null);
  assert.equal(report.replay.total.truePositives, 0);
  assert.equal(report.labelAgreement?.markedOnly.length, 1);
  assert.equal(report.labelAgreement?.sameClassMatches, 1);
  assert.equal(report.labelAgreement?.requiredFor95Recall, 2);
  const reviewed = { "behind-the-back": [0.2], crossover: [0.7, 0.99] };
  second.boundaryExclusions = [{ startMs: 480, endMs: 500, edge: "end" }];
  const scored = evaluateCameraCalibration(manifest, data, reviewed);
  const empty = evaluateCameraCalibration(manifest, { ...data, result: { ...data.result!, moves: [] } }, reviewed);
  assert.deepEqual(scored.labelAgreement, empty.labelAgreement);
  assert.equal(scored.labelAgreement?.substitutions[0].marked.move, "crossover");
  assert.equal(scored.labelAgreement?.substitutions[0].reviewed.move, "behind-the-back");
  assert.equal(scored.labelAgreement?.excludedReviewCount, 1);
  assert.equal(scored.labelAgreement?.eligibleReviewCount, 2);
  assert.deepEqual(scored.delivered.total, report.delivered.total);
  assert.equal(empty.delivered.total.truePositives, 0);
  assert.throws(() => evaluateCameraCalibration(manifest, data, { crossover: [1.1] }), /center times/);
  second.split = "holdout";
  assert.throws(() => evaluateCameraCalibration(manifest, data), /calibration/);
  second.split = "calibration";
  data.observations.pop();
  assert.throws(() => evaluateCameraCalibration(manifest, data), /Incomplete/);
});

test("private handoff notes audit only reviewed windows and cannot override camera scoring", () => {
  const { clip, data } = segment(0);
  const manifest = { schemaVersion: 2 as const, clips: [clip] };
  data.clip = { ...clip, id: "live-session" };
  data.sampling = summarizeSampling(data.observations, 500, 100, "live-throttled");
  data.result = summarizeAnalysis(data.observations, []);
  const notes = { sourceId: clip.sourceId, reviewOnly: true, windows: [
    { start: 0.1, end: 0.4, complete: true, marks: [{ centerSeconds: 0.2, kind: "same-hand bounce" }] },
  ] };
  const run = () => evaluateCameraCalibration(manifest, data, undefined, notes);
  const baseline = evaluateCameraCalibration(manifest, data);
  assert.equal(run().windowReviews?.[0].agreement?.markedOnly.length, 1);
  assert.deepEqual(run().windowReviews?.[0].sameHandMs, [200]);
  notes.windows[0].marks[0].kind = "between-the-legs";
  assert.equal(run().windowReviews?.[0].agreement?.substitutions.length, 1);
  assert.deepEqual(run().delivered, baseline.delivered);
  notes.windows[0].marks[0].kind = "unclear";
  assert.equal(run().windowReviews?.[0].agreement, null);
  notes.windows[0].marks[0].centerSeconds = 0.42;
  assert.throws(run, /inside each/);
  notes.windows[0].complete = false;
  assert.throws(run, /Finish/);
  notes.sourceId = "other";
  assert.throws(run, /source/);
});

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
  assert.equal(events[0]?.emittedAtMs, 700);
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

import test from "node:test";
import assert from "node:assert/strict";
import { buildValidationSegmentArgs, parsePrepareArgs } from "../scripts/prepare-validation.ts";
import { parseMoveLabelCsv, segmentMoveLabels } from "../lib/motion/moveLabelCsv.ts";
import { parseMixedImportArgs } from "../scripts/import-mixed-validation.ts";
import { resolveValidationObservationsDirectory, validationObservationPath } from "../lib/motion/validationObservations.ts";
import { resolve } from "node:path";
import { assessHoldoutSourceIsolation, evaluateGates, filterBoundaryExcludedEvents, parseMoveSelection, selectSplit, validateAnalysisExport, validateManifest } from "../lib/motion/validation.ts";

test("rejects contradictory occlusion flags and invalid marker-only samples", () => {
  const valid = { schemaVersion: 2, sampleIntervalMs: 80, observations: [
    { timeMs: 0, poseConfidence: 1, ballConfidence: 0.7, ballMeasured: false, ballLikelyHidden: true },
  ], labels: [], previewSamples: [{ timeMs: 42, ball: null }, { timeMs: 122, ball: { x: 0.5, y: 0.64 } }] };
  assert.doesNotThrow(() => validateAnalysisExport(valid));
  const withFloor = (y: number, aspect: number) => validateAnalysisExport({ ...valid,
    observations: [{ ...valid.observations[0], floor: { y, aspect } }] });
  assert.doesNotThrow(() => withFloor(0.82, 9 / 16));
  assert.throws(() => withFloor(1.2, 9 / 16), /floor/);
  assert.throws(() => withFloor(0.9, 0), /floor/);
  assert.throws(() => validateAnalysisExport({ ...valid,
    observations: [{ ...valid.observations[0], ballMeasured: true }] }), /occlusion/);
  assert.throws(() => validateAnalysisExport({ ...valid, previewSamples: [...valid.previewSamples].reverse() }), /refresh/);
  assert.throws(() => validateAnalysisExport({ ...valid,
    previewSamples: [{ timeMs: 22, ball: { x: 1.2, y: 0.4 } }] }), /refresh/);
});

test("parses arbitrary validation source paths", () => {
  assert.deepEqual(parsePrepareArgs(["--input", "D:/clip.mov", "--id", "behind-01", "--move", "behind-the-back"]), { input: "D:/clip.mov", id: "behind-01", move: "behind-the-back", segmentSeconds: 20 });
  assert.deepEqual(parsePrepareArgs(["--input", "D:/mixed.mov", "--id", "mixed-01", "--move", "mixed", "--duration-seconds", "84"]), { input: "D:/mixed.mov", id: "mixed-01", move: "mixed", segmentSeconds: 20, durationSeconds: 84 });
  assert.throws(() => parsePrepareArgs(["--input", "clip.mov", "--id", "x", "--move", "unknown"]));
});

test("forces browser-compatible 8-bit H.264 segment output", () => {
  const args = buildValidationSegmentArgs("source.mov", "target.mp4", 20, 20);
  assert.deepEqual(args.slice(args.indexOf("-c:v"), args.indexOf("-preset")), ["-c:v", "libx264", "-pix_fmt", "yuv420p"]);
  assert.ok(args.includes("+faststart"));
});

test("normalizes mixed-move CSV and rejects overlapping labels", () => {
  const labels = parseMoveLabelCsv("start,end,move\n00:14.0,00:14.8,crossover,\n01:04.0,01:04.5,behind the back,", 84_000);
  assert.deepEqual(labels.map((label) => ({ ...label })), [
    { startMs: 14_000, endMs: 14_800, move: "crossover" },
    { startMs: 64_000, endMs: 64_500, move: "behind-the-back" },
  ]);
  assert.throws(() => parseMoveLabelCsv("start,end,move\n00:10.0,00:11.0,crossover\n00:10.5,00:11.5,crossover", 20_000), /Overlapping/);
});

test("segments mixed labels without moving boundary-spanning events", () => {
  const labels = parseMoveLabelCsv("start,end,move\n00:19.8,00:20.2,crossover\n00:20.2,00:21.0,between-the-legs", 40_000);
  const result = segmentMoveLabels(labels, 40_000, 20_000);
  assert.equal(result.boundaryExcluded.length, 1);
  assert.deepEqual(result.segments[1].expected, [{ startMs: 200, endMs: 1_000, move: "between-the-legs" }]);
});

test("parses calibration-only mixed manifest import arguments", () => {
  assert.deepEqual(parseMixedImportArgs(["--csv", "labels.csv", "--source-id", "mixed-01", "--duration-seconds", "84"]), {
    csv: "labels.csv", sourceId: "mixed-01", cohort: "controlled-front-camera-mixed", split: "calibration", durationSeconds: 84, segmentSeconds: 20,
    output: "validation/local/manifests/mixed-01.json",
  });
  assert.equal(parseMixedImportArgs(["--csv", "labels.csv", "--source-id", "holdout-01", "--duration-seconds", "20", "--split", "holdout"]).split, "holdout");
  assert.throws(() => parseMixedImportArgs(["--csv", "labels.csv", "--source-id", "mixed-01", "--duration-seconds", "20", "--split", "test"]), /split/);
});

test("blocks release gates when calibration and holdout reuse a source", () => {
  const manifest = validateManifest({ schemaVersion: 2, clips: [
    { id: "a", sourceId: "s", segmentId: "001", cohort: "controlled", split: "calibration", observations: "a.json", expected: [] },
    { id: "b", sourceId: "s", segmentId: "002", cohort: "controlled", split: "holdout", observations: "b.json", expected: [] },
  ] });
  assert.deepEqual(selectSplit(manifest, "calibration").map((clip) => clip.id), ["a"]);
  const metrics = { truePositives: 20, falsePositives: 0, falseNegatives: 0, precision: 1, recall: 1, f1: 1, meets95Percent: true };
  const isolation = assessHoldoutSourceIsolation(manifest);
  assert.equal(isolation.status, "blocked");
  assert.deepEqual(isolation.overlappingSourceIds, ["s"]);
  const gates = evaluateGates([{ move: "behind-the-back", startMs: 0, endMs: 1 }, { move: "between-the-legs", startMs: 2, endMs: 3 }], metrics,
    { split: "holdout", independentHoldout: false });
  assert.equal(gates.controlledTwoClass.status, "blocked");
  assert.equal(gates.liveThreeMove.status, "blocked");
  assert.equal(gates.fiveClassRelease.status, "blocked");
});

test("allows holdout gates only when declared calibration and holdout sources are disjoint", () => {
  const manifest = validateManifest({ schemaVersion: 2, clips: [
    { id: "a", sourceId: "calibration-source", segmentId: "001", cohort: "controlled", split: "calibration", observations: "a.json", expected: [] },
    { id: "b", sourceId: "holdout-source", segmentId: "001", cohort: "controlled", split: "holdout", observations: "b.json", expected: [] },
  ] });
  const isolation = assessHoldoutSourceIsolation(manifest);
  assert.equal(isolation.status, "pass");
  const metrics = { truePositives: 20, falsePositives: 0, falseNegatives: 0, precision: 1, recall: 1, f1: 1, meets95Percent: true };
  const labels = [{ move: "behind-the-back" as const, startMs: 0, endMs: 1 }, { move: "between-the-legs" as const, startMs: 2, endMs: 3 }];
  assert.equal(evaluateGates(labels, metrics, { split: "holdout", independentHoldout: true }).controlledTwoClass.status, "pass");
});

test("does not infer independent holdout or five-class release success from coverage alone", () => {
  const holdoutOnly = validateManifest({ schemaVersion: 2, clips: [
    { id: "h", sourceId: "holdout-source", segmentId: "001", cohort: "controlled", split: "holdout", observations: "h.json", expected: [] },
  ] });
  assert.equal(assessHoldoutSourceIsolation(holdoutOnly).status, "blocked");
  const metrics = { truePositives: 100, falsePositives: 0, falseNegatives: 0, precision: 1, recall: 1, f1: 1, meets95Percent: true };
  const labels = ["crossover", "between-the-legs", "behind-the-back", "hesitation", "in-and-out"]
    .map((move, index) => ({ move: move as "crossover" | "between-the-legs" | "behind-the-back" | "hesitation" | "in-and-out", startMs: index * 2, endMs: index * 2 + 1 }));
  assert.equal(evaluateGates(labels, metrics, { split: "calibration", independentHoldout: false }, metrics, metrics).fiveClassRelease.status, "blocked");
  assert.equal(evaluateGates(labels, metrics, { split: "holdout", independentHoldout: false }, metrics, metrics).fiveClassRelease.status, "blocked");
  assert.equal(evaluateGates(labels, metrics, { split: "holdout", independentHoldout: true }, metrics, metrics).fiveClassRelease.status, "pass");
});

test("selects all three live moves for mixed calibration and reports its gate", () => {
  assert.deepEqual(parseMoveSelection("crossover,between-the-legs,behind-the-back"), ["crossover", "between-the-legs", "behind-the-back"]);
  assert.throws(() => parseMoveSelection("crossover,unknown"), /Invalid move selection/);
  const metrics = { truePositives: 60, falsePositives: 2, falseNegatives: 2, precision: 60 / 62, recall: 60 / 62, f1: 60 / 62, meets95Percent: true };
  const labels = ["crossover", "between-the-legs", "behind-the-back"].map((move, index) => ({ move: move as "crossover" | "between-the-legs" | "behind-the-back", startMs: index * 2, endMs: index * 2 + 1 }));
  const gates = evaluateGates(labels, metrics, { split: "calibration", independentHoldout: false }, metrics);
  assert.equal(gates.liveThreeMove.status, "pass");
  assert.match(gates.liveThreeMove.reason, /calibration gate/);
  assert.equal(gates.controlledTwoClass.status, "blocked");
});

test("validates split-aware manifests", () => {
  const manifest = { schemaVersion: 2, clips: [{ id: "a", sourceId: "s", segmentId: "001", cohort: "controlled", split: "holdout", observations: "a.json", expected: [] }] };
  assert.equal(validateManifest(manifest).clips[0].split, "holdout");
  assert.throws(() => validateManifest({ ...manifest, clips: [{ ...manifest.clips[0], sourceId: "" }] }));
});

test("rejects malformed source-of-truth labels and duplicate clips", () => {
  const clip = { id: "a", sourceId: "s", segmentId: "001", cohort: "controlled", split: "calibration", observations: "a.json",
    expected: [{ move: "crossover", startMs: 100, endMs: 200 }] };
  assert.throws(() => validateManifest({ schemaVersion: 2, toleranceMs: -1, clips: [clip] }), /toleranceMs/);
  assert.throws(() => validateManifest({ schemaVersion: 2, clips: [clip, { ...clip }] }), /Duplicate validation clip/);
  assert.throws(() => validateManifest({ schemaVersion: 2, clips: [clip, { ...clip, id: "b" }] }), /Duplicate validation source\/segment/);
  assert.throws(() => validateManifest({ schemaVersion: 2, clips: [{ ...clip, expected: [
    { move: "crossover", startMs: 100, endMs: 300 },
    { move: "behind-the-back", startMs: 250, endMs: 400 },
  ] }] }), /Overlapping or unsorted/);
  assert.throws(() => validateManifest({ schemaVersion: 2, clips: [{ ...clip, expected: [
    { move: "unknown", startMs: 100, endMs: 200 },
  ] }] }), /Invalid expected move/);
});

test("validates explicit segment-boundary exclusions and filters only event centers inside them", () => {
  const clip = { id: "a", sourceId: "s", segmentId: "001", cohort: "controlled", split: "calibration", observations: "a.json",
    labelReview: { protocol: "manual-independent-event-v1", reviewFps: 30, durationMs: 20_000, reviewedLabelCount: 1 },
    expected: [{ move: "crossover", startMs: 18_000, endMs: 19_000 }],
    boundaryExclusions: [{ startMs: 19_250, endMs: 20_000, edge: "end" }] } as const;
  const validated = validateManifest({ schemaVersion: 2, clips: [clip] });
  assert.deepEqual(filterBoundaryExcludedEvents([
    { move: "crossover", startMs: 18_000, endMs: 19_000 },
    { move: "between-the-legs", startMs: 19_300, endMs: 19_900 },
  ], validated.clips[0]).map((event) => event.move), ["crossover"]);
  assert.throws(() => validateManifest({ schemaVersion: 2, clips: [{ ...clip,
    boundaryExclusions: [{ startMs: 19_250, endMs: 19_900, edge: "end" }] }] }), /boundary exclusions/);
  assert.throws(() => validateManifest({ schemaVersion: 2, clips: [{ ...clip,
    boundaryExclusions: [{ startMs: 18_000, endMs: 20_000, edge: "end" }] }] }), /Expected move center/);
});

test("validates observation exports before tuning or evaluation", () => {
  const observation = { timeMs: 0, poseConfidence: 0.8, ballConfidence: 0.7, ball: { x: 0.4, y: 0.6 } };
  const data = { schemaVersion: 2, clip: { id: "clip-a" }, sampleIntervalMs: 100, observations: [observation], labels: [], result: null };
  assert.equal(validateAnalysisExport(data, "clip-a").observations.length, 1);
  assert.throws(() => validateAnalysisExport(data, "clip-b"), /belongs to/);
  assert.throws(() => validateAnalysisExport({ ...data, observations: [observation, { ...observation, timeMs: 0 }] }), /out-of-order/);
  assert.throws(() => validateAnalysisExport({ ...data, observations: [{ ...observation, ball: { x: 1.1, y: 0.5 } }] }), /ball position/);
});

test("acquisition metadata belongs to the immediately preceding missing observation", () => {
  const first = { timeMs: 0, poseConfidence: 0.9, ballConfidence: 0, ball: null };
  const acquisitionBox = { timeMs: 0, point: { x: 0.35, y: 0.53 }, confidence: 0.45, size: 0.06, detectorId: "model" };
  const next = { ...first, timeMs: 80, ball: { x: 0.4, y: 0.6 }, ballMeasured: true, ballConfidence: 0.66, acquisitionBox };
  const data = { schemaVersion: 2, sampleIntervalMs: 80, observations: [first, next], labels: [], result: null };
  assert.deepEqual(validateAnalysisExport(data).observations[1].acquisitionBox, acquisitionBox);
  for (const bad of [{ timeMs: 20 }, { point: { x: -1, y: 0 } }, { detectorId: "ball-temporal-v1" },
    { size: 0 }, { confidence: NaN }]) {
    assert.throws(() => validateAnalysisExport({ ...data, observations: [first,
      { ...next, acquisitionBox: { ...acquisitionBox, ...bad } }] }), /acquisition/);
  }
  assert.throws(() => validateAnalysisExport({ ...data, observations: [{ ...first, ball: next.ball }, next] }), /acquisition/);
});

test("round-trips finite metric world landmarks and rejects malformed depth data", () => {
  const observation = { timeMs: 0, poseConfidence: 0.8, ballConfidence: 0.7, ball: { x: 0.4, y: 0.6 },
    leftWristWorld: { x: -0.22, y: 0.14, z: -0.38, visibility: 0.96 },
    rightHipWorld: { x: 0.11, y: 0.03, z: 0.07 } };
  const data = { schemaVersion: 2, sampleIntervalMs: 100, observations: [observation], labels: [], result: null };
  assert.deepEqual(validateAnalysisExport(data).observations[0].leftWristWorld, observation.leftWristWorld);
  assert.throws(() => validateAnalysisExport({ ...data, observations: [{ ...observation,
    leftWristWorld: { x: 0, y: 0, z: Number.NaN } }] }), /world landmark leftWristWorld/);
  assert.throws(() => validateAnalysisExport({ ...data, observations: [{ ...observation,
    leftWristWorld: { x: 0, y: 0, visibility: 1.1 } }] }), /world landmark leftWristWorld/);
});

test("validates optional detector capture metadata", () => {
  const manifest = { schemaVersion: 2, clips: [{ id: "a", sourceId: "s", segmentId: "001", cohort: "controlled", split: "calibration", observations: "a.json", expected: [] }] };
  assert.equal(validateManifest({ ...manifest, clips: [{ ...manifest.clips[0], capture: {
    ballAppearance: " black ", playerId: " player-b ", lighting: " indoor ", hardNegative: true,
  } }] }).clips[0].capture?.ballAppearance, "black");
  assert.throws(() => validateManifest({ ...manifest, clips: [{ ...manifest.clips[0], capture: {
    ballAppearance: "", playerId: "player-b", lighting: "indoor", hardNegative: true,
  } }] }), /capture metadata/);
});

test("confines named observation overrides to local validation data", () => {
  const directory = resolveValidationObservationsDirectory("validation/local/repeatability/run-a");
  assert.equal(directory, resolve("validation/local/repeatability/run-a"));
  assert.equal(validationObservationPath(resolve("validation/local/manifests"),
    { id: "clip-001", observations: "../../observations/clip-001.json" }, directory), resolve(directory, "clip-001.json"));
  assert.equal(validationObservationPath(resolve("validation/local/manifests"),
    { id: "clip-001", observations: "../../observations/clip-001.json" }), resolve("validation/observations/clip-001.json"));
  assert.throws(() => resolveValidationObservationsDirectory("validation/observations"), /validation\/local/);
});

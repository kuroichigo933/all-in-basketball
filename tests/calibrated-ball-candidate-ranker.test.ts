import test from "node:test";
import assert from "node:assert/strict";
import { BALL_CANDIDATE_FEATURES, CALIBRATED_BALL_CANDIDATE_RANKER, candidateIdentityFeatures,
  rankBallCandidates, scoreBallCandidateIdentity, validateCalibratedBallCandidateRanker } from "../lib/motion/calibratedBallCandidateRanker.ts";

const pose = { leftWrist: { x: 0.3, y: 0.4 }, rightWrist: { x: 0.7, y: 0.4 },
  leftHip: { x: 0.4, y: 0.6 }, rightHip: { x: 0.6, y: 0.6 },
  leftKnee: { x: 0.4, y: 0.8 }, rightKnee: { x: 0.6, y: 0.8 } };

test("loads the versioned calibration-only ball candidate ranker", () => {
  assert.equal(CALIBRATED_BALL_CANDIDATE_RANKER.calibrationOnly, true);
  assert.deepEqual(CALIBRATED_BALL_CANDIDATE_RANKER.features, [...BALL_CANDIDATE_FEATURES]);
  assert.equal(CALIBRATED_BALL_CANDIDATE_RANKER.layers.at(-1)?.weights.length, 1);
});

test("extracts finite pose-relative candidate features and a bounded score", () => {
  const candidate = { point: { x: 0.45, y: 0.65 }, confidence: 0.4, source: "motion" as const,
    apparentSize: 0.05, appearanceConfidence: 0.7 };
  assert.equal(candidateIdentityFeatures(candidate, pose).length, BALL_CANDIDATE_FEATURES.length);
  assert.ok(candidateIdentityFeatures(candidate, pose).every(Number.isFinite));
  const score = scoreBallCandidateIdentity(candidate, pose);
  assert.ok(score >= 0 && score <= 1);
});

test("a ball-sized object prediction outranks an isolated lookalike patch but a tiny box does not", () => {
  const object = { point: { x: 0.25, y: 0.65 }, source: "detected" as const, confidence: 0.2, apparentSize: 0.06 };
  const patch = { ...object, point: { x: 0.7, y: 0.56 }, detectorId: "ball-patch-v1", confidence: 0.96 };
  const [full, tiny, patchResult] = rankBallCandidates([object,
    { ...object, point: { x: 0.9, y: 0.7 }, apparentSize: 0.015 }, patch], pose);
  assert.ok(full.identityConfidence > patchResult.identityConfidence);
  assert.ok(tiny.identityConfidence < patchResult.identityConfidence);
});

test("when no patch is available, independent nearby motion supports a weak object prediction", () => {
  const detection = { point: { x: 0.4, y: 0.55 }, source: "detected" as const, confidence: 0.17, apparentSize: 0.06 };
  const motion = { ...detection, source: "motion" as const, confidence: 0.35, apparentSize: 0.02 };
  const [supported] = rankBallCandidates([detection, motion], pose);
  const [unrelated] = rankBallCandidates([detection, { ...motion, point: { x: 0.6, y: 0.55 } }], pose);
  assert.ok(supported.identityConfidence > unrelated.identityConfidence);
});

test("rejects a ranker with a mismatched feature contract", () => {
  assert.throws(() => validateCalibratedBallCandidateRanker({ ...CALIBRATED_BALL_CANDIDATE_RANKER,
    features: ["wrong"] }), /feature contract/);
});

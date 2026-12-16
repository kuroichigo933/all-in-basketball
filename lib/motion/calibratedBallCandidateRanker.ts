import { isPatchDetector } from "./patchDetector.ts";
import artifact from "./models/calibrated-ball-candidate-ranker-v1.json" with { type: "json" };
import type { BallMeasurement } from "./onlineBallTracker.ts";
import { APPEARANCE_ID } from "./ballAppearance.ts";
import type { MotionObservation, Point } from "./types.ts";

export const BALL_CANDIDATE_FEATURES = [
  "confidence", "apparentSize", "appearanceConfidence", "sourceDetected", "sourceColor", "sourceMotion", "x", "y",
  "nearestWristDistance", "nearestKneeDistance", "nearestHipDistance", "xFromHipCenter", "yFromHipCenter", "yFromKneeCenter",
] as const;

type Layer = { weights: number[][]; bias: number[]; activation: "relu" | "linear" };
export type CalibratedBallCandidateRanker = {
  schemaVersion: 1; id: string; calibrationOnly: true; features: string[];
  mean: number[]; standardDeviation: number[]; layers: Layer[];
};
export type BallCandidatePoseContext = {
  leftWrist: Point; rightWrist: Point; leftHip: Point; rightHip: Point; leftKnee: Point; rightKnee: Point;
};

const distance = (first: Point, second: Point) => Math.hypot(first.x - second.x, first.y - second.y);
const midpoint = (first: Point, second: Point): Point => ({ x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 });

export function candidateIdentityFeatures(measurement: BallMeasurement, pose: BallCandidatePoseContext): number[] {
  const hipCenter = midpoint(pose.leftHip, pose.rightHip);
  const kneeCenter = midpoint(pose.leftKnee, pose.rightKnee);
  const point = measurement.point;
  return [measurement.confidence, measurement.apparentSize ?? 0, measurement.appearanceConfidence ?? 0.5,
    Number(measurement.source === "detected"), Number(measurement.source === "color"), Number(measurement.source === "motion"),
    point.x, point.y, Math.min(distance(point, pose.leftWrist), distance(point, pose.rightWrist)),
    Math.min(distance(point, pose.leftKnee), distance(point, pose.rightKnee)),
    Math.min(distance(point, pose.leftHip), distance(point, pose.rightHip)),
    point.x - hipCenter.x, point.y - hipCenter.y, point.y - kneeCenter.y];
}

export function validateCalibratedBallCandidateRanker(value: unknown): CalibratedBallCandidateRanker {
  if (!value || typeof value !== "object") throw new Error("Ball candidate ranker must be an object.");
  const model = value as Partial<CalibratedBallCandidateRanker>;
  if (model.schemaVersion !== 1 || model.calibrationOnly !== true || !model.id) throw new Error("Unsupported ball candidate ranker artifact.");
  if (JSON.stringify(model.features) !== JSON.stringify(BALL_CANDIDATE_FEATURES)) throw new Error("Ball candidate ranker feature contract does not match runtime.");
  const width = BALL_CANDIDATE_FEATURES.length;
  if (model.mean?.length !== width || model.standardDeviation?.length !== width || !model.layers?.length) throw new Error("Ball candidate ranker dimensions are invalid.");
  let inputWidth: number = width;
  for (const layer of model.layers) {
    if (!Array.isArray(layer.weights) || layer.weights.length !== layer.bias?.length ||
      layer.weights.some((row) => row.length !== inputWidth) || !["relu", "linear"].includes(layer.activation)) {
      throw new Error("Ball candidate ranker layer dimensions are invalid.");
    }
    inputWidth = layer.weights.length;
  }
  if (inputWidth !== 1) throw new Error("Ball candidate ranker must emit one identity logit.");
  return model as CalibratedBallCandidateRanker;
}

export const CALIBRATED_BALL_CANDIDATE_RANKER = validateCalibratedBallCandidateRanker(artifact);

export function scoreBallCandidateIdentity(measurement: BallMeasurement, pose: BallCandidatePoseContext,
  model: CalibratedBallCandidateRanker = CALIBRATED_BALL_CANDIDATE_RANKER) {
  let values = candidateIdentityFeatures(measurement, pose).map((value, index) =>
    (value - model.mean[index]) / Math.max(0.01, model.standardDeviation[index]));
  for (const layer of model.layers) values = layer.weights.map((weights, output) => {
    const value = weights.reduce((sum, weight, input) => sum + weight * values[input], layer.bias[output]);
    return layer.activation === "relu" ? Math.max(0, value) : value;
  });
  const logit = Math.max(-30, Math.min(30, values[0]));
  return 1 / (1 + Math.exp(-logit));
}

export function rankBallCandidates<T extends BallMeasurement>(measurements: T[], pose: BallCandidatePoseContext,
  model: CalibratedBallCandidateRanker = CALIBRATED_BALL_CANDIDATE_RANKER) {
  const hasPatches = measurements.some((candidate) => isPatchDetector(candidate.detectorId));
  const movingPatches = measurements.filter((p) => isPatchDetector(p.detectorId) && p.confidence >= 0.99 &&
    measurements.some((m) => m.source === "motion" && !m.detectorId && m.confidence >= 0.12 &&
      distance(m.point, p.point) < 0.035));
  return measurements.map((item) => {
    if (item.detectorId === APPEARANCE_ID) {
      // The session reference is selective: confidence is the excess
      // matching pixel fraction over the local background, not a class logit.
      return { ...item, identityConfidence: Math.min(0.99, 0.8 + item.confidence * 0.65) };
    }
    const prior = scoreBallCandidateIdentity(item, pose, model);
    if (!hasPatches) {
      // A full-size learned box should not lose to a tiny body fragment
      // merely because the fragment is near a familiar screen coordinate.
      const learned = item.source === "detected" && (item.apparentSize ?? 0) >= 0.035 &&
        (item.confidence >= 0.35 || measurements.some((other) => other.source !== "detected" &&
          other.confidence >= 0.15 && distance(item.point, other.point) <= (item.apparentSize ?? 0) * 0.5));
      return { ...item, identityConfidence: learned ? 0.9 + item.confidence * 0.1 : prior * 0.9 };
    }
    // The pose ranker has never seen patch logits. Compare their independent
    // evidence instead of treating the two as equivalent detector scores.
    const patch = isPatchDetector(item.detectorId);
    // A near-threshold object box can lock onto shorts while a strong patch
    // follows the bouncing ball. Keep the box as a fallback, but don't grant
    // it a semantic override against separate, moving patch evidence.
    if (!patch && item.source === "detected" && item.confidence < 0.15 && movingPatches.length &&
        movingPatches.every((p) => distance(item.point, p.point) > 0.055)) {
      return { ...item, identityConfidence: Math.min(0.45, prior) };
    }
    const size = item.apparentSize ?? 0;
    const near = measurements.filter((other) => other !== item &&
      distance(other.point, item.point) < Math.max(other.apparentSize ?? 0, size) * 0.54);
    const corroborated = near.some((other) => other.source === "detected" &&
      !isPatchDetector(other.detectorId) && (other.apparentSize ?? 0) > 0.032);
    const color = near.some((other) => other.source === "color" && other.confidence > 0.18 &&
      (other.apparentSize ?? 0) > 0.026);
    const motion = near.some((other) => other.source === "motion" && (other.apparentSize ?? 0) > 0.02);
    const wrist = Math.min(distance(item.point, pose.leftWrist), distance(item.point, pose.rightWrist));
    // Only use a moving color component as catch evidence away from
    // the torso. The hand itself can otherwise be the apparent ball.
    const atWrist = item.source === "color" && !item.detectorId && item.confidence >= 0.4 && size >= 0.032 &&
      size <= 0.075 && [pose.leftWrist, pose.rightWrist].some((hand) =>
        (hand.visibility ?? 1) >= 0.35 && distance(item.point, hand) < size * 0.5) &&
      Math.abs(item.point.x - (pose.leftHip.x + pose.rightHip.x) / 2) > Math.abs(pose.leftHip.x - pose.rightHip.x) &&
      near.some((m) => m.source === "motion" && !m.detectorId && m.confidence >= 0.35 &&
        distance(m.point, item.point) < size * 0.35);
    const proximity = Math.max(0, 1 - wrist / 0.17);
    // The object model supplies semantic evidence the grayscale patch
    // classifier lacks. Tiny boxes still need support from other cues.
    const base = patch ? 0.52 : item.source === "detected" && size > 0.032 ? 0.9
      : item.source === "color" && size > 0.033 ? 0.23 : 0.15;
    const evidence = base + item.confidence * 0.39 + proximity * 0.13 + (patch ? 0 : prior * 0.22) +
      Number(corroborated) * 0.26 + Number(color) * 0.16 + Number(motion) * 0.12 + Number(atWrist) * 0.12;
    const identityConfidence = 1 / (1 + Math.exp((0.83 - evidence) * 7));
    return { ...item, identityConfidence };
  });
}

export function poseContextFromObservation(observation: MotionObservation): BallCandidatePoseContext {
  return { leftWrist: observation.leftWrist, rightWrist: observation.rightWrist, leftHip: observation.leftHip,
    rightHip: observation.rightHip, leftKnee: observation.leftKnee, rightKnee: observation.rightKnee };
}

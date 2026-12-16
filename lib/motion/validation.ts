import type { ExpectedMove, EvaluationMetrics } from "./evaluate.ts";
import type { AnalysisSummary, MoveName, MotionObservation, Point } from "./types.ts";
import type { SamplingDiagnostics } from "./sampling.ts";
import type { BallIdentityEvaluationLabel } from "./evaluateBall.ts";
import { isPatchDetector } from "./patchDetector.ts";

export const ALL_MOVE_NAMES: MoveName[] = ["crossover", "between-the-legs", "behind-the-back", "hesitation", "in-and-out"];
export const CONTROLLED_MOVE_NAMES: MoveName[] = ["behind-the-back", "between-the-legs"];
export const LIVE_MOVE_NAMES: MoveName[] = ["crossover", "between-the-legs", "behind-the-back"];
export type ValidationSplit = "calibration" | "holdout";
export type BallCaptureMetadata = {
  ballAppearance: string;
  playerId: string;
  lighting: string;
  hardNegative: boolean;
};
export type BoundaryExclusion = {
  startMs: number;
  endMs: number;
  edge: "start" | "end";
};
export type ValidationClip = {
  id: string; sourceId: string; segmentId: string; cohort: string; split: ValidationSplit;
  capture?: BallCaptureMetadata;
  labelReview?: { protocol: "manual-independent-event-v1"; reviewFps: number; durationMs: number; reviewedLabelCount: number };
  /** Explicit source-reviewed intervals containing only partial events cut by segmentation. */
  boundaryExclusions?: BoundaryExclusion[];
  video?: string; observations: string; expected: ExpectedMove[];
};
export type ValidationManifest = { schemaVersion: 2; toleranceMs?: number; clips: ValidationClip[] };
export type AnalysisExport = {
  schemaVersion: 2; clip?: Omit<ValidationClip, "observations" | "expected">;
  sampleIntervalMs: number; observations: MotionObservation[]; labels: ExpectedMove[];
  previewSamples?: import("./previewMarker.ts").PreviewSample[];
  ballLabels?: BallIdentityEvaluationLabel[]; result: AnalysisSummary | null; sampling?: SamplingDiagnostics;
};
export type GateResult = { status: "pass" | "fail" | "blocked"; reason: string };
export type HoldoutSourceIsolation = {
  status: "pass" | "blocked";
  calibrationSourceIds: string[];
  holdoutSourceIds: string[];
  overlappingSourceIds: string[];
  reason: string;
};
export type ValidationReport = {
  split: ValidationSplit; clips: number; processed: number; failures: string[];
  total: EvaluationMetrics; controlledTotal: EvaluationMetrics; liveThreeTotal: EvaluationMetrics;
  byClass: Partial<Record<MoveName, EvaluationMetrics>>;
  coverage: { pose: number; detectedBall: number; trackedBall: number };
  holdoutSourceIsolation: HoldoutSourceIsolation;
  gates: { controlledTwoClass: GateResult; liveThreeMove: GateResult; fiveClassRelease: GateResult };
};

export function validateBallCaptureMetadata(value: unknown): BallCaptureMetadata {
  if (!value || typeof value !== "object") throw new Error("Ball capture metadata must be an object.");
  const capture = value as Partial<BallCaptureMetadata>;
  if (
    typeof capture.ballAppearance !== "string" || !capture.ballAppearance.trim() ||
    typeof capture.playerId !== "string" || !capture.playerId.trim() ||
    typeof capture.lighting !== "string" || !capture.lighting.trim() ||
    typeof capture.hardNegative !== "boolean"
  ) throw new Error("Invalid ball capture metadata.");
  return {
    ballAppearance: capture.ballAppearance.trim(),
    playerId: capture.playerId.trim(),
    lighting: capture.lighting.trim(),
    hardNegative: capture.hardNegative,
  };
}

export function validateManifest(value: unknown): ValidationManifest {
  if (!value || typeof value !== "object") throw new Error("Manifest must be an object.");
  const manifest = value as Partial<ValidationManifest>;
  if (manifest.schemaVersion !== 2 || !Array.isArray(manifest.clips) || !manifest.clips.length) throw new Error("Manifest schemaVersion 2 requires at least one clip.");
  if (manifest.toleranceMs !== undefined && (!Number.isFinite(manifest.toleranceMs) || manifest.toleranceMs < 0)) {
    throw new Error("Manifest toleranceMs must be a finite non-negative number.");
  }
  const clipIds = new Set<string>();
  const sourceSegments = new Set<string>();
  for (const clip of manifest.clips) {
    if (!clip.id || !clip.sourceId || !clip.segmentId || !clip.cohort || !["calibration", "holdout"].includes(clip.split) || !clip.observations || !Array.isArray(clip.expected)) {
      throw new Error(`Invalid validation clip: ${clip.id ?? "unknown"}`);
    }
    if (clipIds.has(clip.id)) throw new Error(`Duplicate validation clip ID: ${clip.id}`);
    clipIds.add(clip.id);
    const sourceSegment = `${clip.sourceId}\u0000${clip.segmentId}`;
    if (sourceSegments.has(sourceSegment)) throw new Error(`Duplicate validation source/segment: ${clip.sourceId}/${clip.segmentId}`);
    sourceSegments.add(sourceSegment);
    let previousEndMs = -1;
    for (let index = 0; index < clip.expected.length; index += 1) {
      const label = clip.expected[index];
      if (!label || !ALL_MOVE_NAMES.includes(label.move) || !Number.isFinite(label.startMs) || !Number.isFinite(label.endMs) || label.startMs < 0 || label.endMs <= label.startMs) {
        throw new Error(`Invalid expected move ${index + 1} in validation clip: ${clip.id}`);
      }
      if (label.startMs < previousEndMs) throw new Error(`Overlapping or unsorted expected moves in validation clip: ${clip.id}`);
      previousEndMs = label.endMs;
    }
    if (clip.capture) {
      try { clip.capture = validateBallCaptureMetadata(clip.capture); }
      catch { throw new Error(`Invalid capture metadata for validation clip: ${clip.id}`); }
    }
    if (clip.labelReview && (clip.labelReview.protocol !== "manual-independent-event-v1" ||
      !Number.isFinite(clip.labelReview.reviewFps) || clip.labelReview.reviewFps <= 0 || clip.labelReview.reviewFps > 240 ||
      !Number.isFinite(clip.labelReview.durationMs) || clip.labelReview.durationMs <= 0 ||
      !Number.isInteger(clip.labelReview.reviewedLabelCount) || clip.labelReview.reviewedLabelCount !== clip.expected.length)) {
      throw new Error(`Invalid label-review provenance for validation clip: ${clip.id}`);
    }
    if (clip.boundaryExclusions !== undefined) {
      if (!Array.isArray(clip.boundaryExclusions)) throw new Error(`Invalid boundary exclusions for validation clip: ${clip.id}`);
      let previousExclusionEndMs = -1;
      for (const exclusion of clip.boundaryExclusions) {
        if (!exclusion || !Number.isFinite(exclusion.startMs) || !Number.isFinite(exclusion.endMs) ||
          exclusion.startMs < 0 || exclusion.endMs <= exclusion.startMs ||
          !["start", "end"].includes(exclusion.edge) || exclusion.startMs < previousExclusionEndMs ||
          exclusion.edge === "start" && exclusion.startMs !== 0 ||
          exclusion.edge === "end" && clip.labelReview && exclusion.endMs !== clip.labelReview.durationMs) {
          throw new Error(`Invalid boundary exclusions for validation clip: ${clip.id}`);
        }
        if (clip.expected.some((label) => isBoundaryExcludedEvent(label, [exclusion]))) {
          throw new Error(`Expected move center falls inside a boundary exclusion for validation clip: ${clip.id}`);
        }
        previousExclusionEndMs = exclusion.endMs;
      }
    }
  }
  return manifest as ValidationManifest;
}

export function isBoundaryExcludedEvent(
  event: Pick<ExpectedMove, "startMs" | "endMs">,
  exclusions: BoundaryExclusion[] = [],
) {
  const centerMs = (event.startMs + event.endMs) / 2;
  return exclusions.some((exclusion) => centerMs >= exclusion.startMs && centerMs <= exclusion.endMs);
}

/** Keeps partial segment-boundary motion out of both calibration selection and scoring. */
export function filterBoundaryExcludedEvents<T extends Pick<ExpectedMove, "startMs" | "endMs">>(
  events: T[],
  clip: Pick<ValidationClip, "boundaryExclusions">,
) {
  return events.filter((event) => !isBoundaryExcludedEvent(event, clip.boundaryExclusions));
}

export function validateAnalysisExport(value: unknown, expectedClipId?: string): AnalysisExport {
  if (!value || typeof value !== "object") throw new Error("Analysis export must be an object.");
  const analysis = value as Partial<AnalysisExport>;
  if (analysis.schemaVersion !== 2 || !Number.isFinite(analysis.sampleIntervalMs) || analysis.sampleIntervalMs! <= 0 ||
    !Array.isArray(analysis.observations) || !Array.isArray(analysis.labels)) {
    throw new Error("Analysis export schemaVersion 2 requires a positive sample interval, observations, and labels.");
  }
  if (expectedClipId && analysis.clip?.id && analysis.clip.id !== expectedClipId) {
    throw new Error(`Analysis export belongs to ${analysis.clip.id}, not ${expectedClipId}.`);
  }
  let previousTimeMs = -1;
  const worldPointFields = ["leftShoulderWorld", "rightShoulderWorld", "leftWristWorld", "rightWristWorld",
    "leftHipWorld", "rightHipWorld", "leftKneeWorld", "rightKneeWorld"] as const;
  const validWorldPoint = (point: Point) => Number.isFinite(point.x) && Number.isFinite(point.y) &&
    (point.z === undefined || Number.isFinite(point.z)) &&
    (point.visibility === undefined || Number.isFinite(point.visibility) && point.visibility >= 0 && point.visibility <= 1);
  for (let index = 0; index < analysis.observations.length; index += 1) {
    const observation = analysis.observations[index];
    if (!observation || !Number.isFinite(observation.timeMs) || observation.timeMs < 0 || observation.timeMs <= previousTimeMs ||
      !Number.isFinite(observation.poseConfidence) || observation.poseConfidence < 0 || observation.poseConfidence > 1 ||
      !Number.isFinite(observation.ballConfidence) || observation.ballConfidence < 0 || observation.ballConfidence > 1) {
      throw new Error(`Invalid or out-of-order observation ${index + 1} in analysis export.`);
    }
    const floor = observation.floor;
    if (floor !== undefined && (!floor || !Number.isFinite(floor.y) || floor.y <= 0 || floor.y > 1 ||
        !Number.isFinite(floor.aspect) || floor.aspect <= 0)) {
      throw new Error("Invalid floor geometry.");
    }
    const box = observation.acquisitionBox;
    if (box !== undefined && (!box || !index || box.timeMs !== previousTimeMs ||
      !observation.ballMeasured || !observation.ball || analysis.observations[index - 1].ball ||
      !Number.isFinite(box.size) || box.size < 0.035 || box.size > 0.14 ||
      !Number.isFinite(box.confidence) || box.confidence < 0 || box.confidence > 1 ||
      typeof box.detectorId !== "string" || !box.detectorId.trim() || isPatchDetector(box.detectorId) ||
      !box.point || !validWorldPoint(box.point) || box.point.x < 0 || box.point.x > 1 ||
      box.point.y < 0 || box.point.y > 1)) throw new Error("Invalid acquisition box.");
    const intermediate = observation.intermediateBall;
    if (intermediate !== undefined && (!index || !intermediate || !Number.isFinite(intermediate.timeMs) ||
      intermediate.timeMs <= previousTimeMs || intermediate.timeMs >= observation.timeMs ||
      !Number.isFinite(intermediate.confidence) || intermediate.confidence < 0 || intermediate.confidence > 1 ||
      !intermediate.point || !validWorldPoint(intermediate.point) ||
      intermediate.point.x < 0 || intermediate.point.x > 1 || intermediate.point.y < 0 || intermediate.point.y > 1)) {
      throw new Error("Invalid intermediate ball reading.");
    }
    if (observation.ballLikelyHidden !== undefined &&
      (typeof observation.ballLikelyHidden !== "boolean" || (observation.ballLikelyHidden && observation.ballMeasured))) {
      throw new Error("Invalid ball occlusion state.");
    }
    if (observation.ball && (!Number.isFinite(observation.ball.x) || !Number.isFinite(observation.ball.y) ||
      observation.ball.x < 0 || observation.ball.x > 1 || observation.ball.y < 0 || observation.ball.y > 1)) {
      throw new Error(`Invalid normalized ball position in observation ${index + 1}.`);
    }
    for (const field of worldPointFields) {
      const point = observation[field];
      if (point !== undefined && (!point || typeof point !== "object" || !validWorldPoint(point))) {
        throw new Error(`Invalid metric world landmark ${field} in observation ${index + 1}.`);
      }
    }
    previousTimeMs = observation.timeMs;
  }
  if (analysis.previewSamples !== undefined) {
    if (!Array.isArray(analysis.previewSamples)) throw new Error("Invalid preview samples.");
    let previous = -1;
    for (const sample of analysis.previewSamples) {
      if (!sample || !Number.isFinite(sample.timeMs) || sample.timeMs <= previous || sample.timeMs < 0 ||
          (sample.ball !== null && (!sample.ball || !validWorldPoint(sample.ball) ||
            sample.ball.x < 0 || sample.ball.x > 1 || sample.ball.y < 0 || sample.ball.y > 1))) {
        throw new Error("Invalid marker refresh.");
      }
      previous = sample.timeMs;
    }
  }
  return analysis as AnalysisExport;
}

export function selectSplit(manifest: ValidationManifest, split: ValidationSplit) {
  return manifest.clips.filter((clip) => clip.split === split);
}

export function parseMoveSelection(value: string, fallback: MoveName[] = CONTROLLED_MOVE_NAMES) {
  if (!value.trim()) return [...fallback];
  const moves = Array.from(new Set(value.split(",").map((move) => move.trim()).filter(Boolean))) as MoveName[];
  if (!moves.length || moves.some((move) => !ALL_MOVE_NAMES.includes(move))) throw new Error(`Invalid move selection: ${value}`);
  return moves;
}

/**
 * Establishes source independence from manifest provenance. A holdout-only
 * manifest cannot prove independence because its calibration sources are not
 * declared alongside it.
 */
export function assessHoldoutSourceIsolation(manifest: ValidationManifest): HoldoutSourceIsolation {
  const calibrationSourceIds = Array.from(new Set(selectSplit(manifest, "calibration").map((clip) => clip.sourceId))).sort();
  const holdoutSourceIds = Array.from(new Set(selectSplit(manifest, "holdout").map((clip) => clip.sourceId))).sort();
  const calibrationSources = new Set(calibrationSourceIds);
  const overlappingSourceIds = holdoutSourceIds.filter((sourceId) => calibrationSources.has(sourceId));
  if (!calibrationSourceIds.length) return { status: "blocked", calibrationSourceIds, holdoutSourceIds, overlappingSourceIds,
    reason: "Manifest must declare calibration sources before holdout source independence can be established." };
  if (!holdoutSourceIds.length) return { status: "blocked", calibrationSourceIds, holdoutSourceIds, overlappingSourceIds,
    reason: "Manifest has no holdout sources." };
  if (overlappingSourceIds.length) return { status: "blocked", calibrationSourceIds, holdoutSourceIds, overlappingSourceIds,
    reason: `Holdout source IDs overlap calibration: ${overlappingSourceIds.join(", ")}.` };
  return { status: "pass", calibrationSourceIds, holdoutSourceIds, overlappingSourceIds,
    reason: "Holdout source IDs are disjoint from every calibration source ID declared in the manifest." };
}

export function evaluateGates(
  labels: ExpectedMove[],
  controlledMetrics: EvaluationMetrics,
  context: { split: ValidationSplit; independentHoldout: boolean },
  liveMetrics: EvaluationMetrics = controlledMetrics,
  releaseMetrics: EvaluationMetrics = liveMetrics,
) {
  const represented = new Set(labels.map((label) => label.move));
  const controlled = CONTROLLED_MOVE_NAMES.every((move) => represented.has(move));
  const liveThree = LIVE_MOVE_NAMES.every((move) => represented.has(move));
  const allFive = ALL_MOVE_NAMES.every((move) => represented.has(move));
  const holdoutReady = context.split === "holdout" && context.independentHoldout;
  return {
    controlledTwoClass: !controlled
      ? { status: "blocked", reason: "Evaluation set must contain behind-the-back and between-the-legs labels." } as GateResult
      : !holdoutReady
        ? { status: "blocked", reason: "Controlled two-class release gate requires source-independent holdout data; calibration metrics remain diagnostic only." } as GateResult
        : { status: controlledMetrics.meets95Percent ? "pass" : "fail", reason: "Source-independent holdout contains both controlled classes; gate uses only controlled-class predictions." } as GateResult,
    liveThreeMove: !liveThree
      ? { status: "blocked", reason: "Evaluation set must contain crossover, between-the-legs, and behind-the-back labels." } as GateResult
      : context.split === "calibration"
        ? { status: liveMetrics.meets95Percent ? "pass" : "fail", reason: "Calibration set contains all three live moves; this is a same-source calibration gate, not release evidence." } as GateResult
        : !context.independentHoldout
          ? { status: "blocked", reason: "Live three-move holdout gate requires source independence from calibration." } as GateResult
          : { status: liveMetrics.meets95Percent ? "pass" : "fail", reason: "Source-independent holdout contains all three live move classes." } as GateResult,
    fiveClassRelease: !allFive
      ? { status: "blocked", reason: "Independent labeled evaluation data do not cover all five move classes." } as GateResult
      : !holdoutReady
        ? { status: "blocked", reason: "Five-class release gate requires source-independent holdout data; calibration coverage cannot pass it." } as GateResult
        : { status: releaseMetrics.meets95Percent ? "pass" : "fail", reason: "Source-independent holdout contains all five move classes." } as GateResult,
  };
}

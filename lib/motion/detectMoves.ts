import type { AnalysisSummary, MotionObservation, MoveDetection, Point } from "./types.ts";
import { APPEARANCE_ID } from "./ballAppearance.ts";
import { crossingGeometry } from "./intermediateBall.ts";
import { isPatchDetector } from "./patchDetector.ts";

const clamp = (value: number) => Math.max(0, Math.min(1, value));
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const distance3d = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
const torsoWidth = (o: MotionObservation) => Math.max(0.08, distance(o.leftHip, o.rightHip));
/**
 * Knee stance must not use torsoWidth's 8%-of-frame tracking floor: that
 * makes equivalent anatomy appear narrower as the player moves away. The
 * frontal-view shoulder span is scale-stable; old exports without shoulders
 * use a conservative hip-to-shoulder approximation.
 */
const stanceWidth = (o: MotionObservation) => {
  const shoulders = o.leftShoulder && o.rightShoulder &&
    (o.leftShoulder.visibility ?? 1) >= 0.35 && (o.rightShoulder.visibility ?? 1) >= 0.35
    ? distance(o.leftShoulder, o.rightShoulder) : 0;
  return Math.max(0.025, shoulders || distance(o.leftHip, o.rightHip) * 1.5);
};
const centerX = (o: MotionObservation) => (o.leftHip.x + o.rightHip.x) / 2;

export type MoveDetectionConfig = {
  minimumPoseConfidence: number;
  minimumBallConfidence: number;
  maximumObservationGapMs: number;
  minimumScreenLateralTravel: number;
  maximumTorsoCenterTravelHipWidths: number;
  minimumKeypointConfidence: number;
  /** Minimum accepted confidence for the behind-the-back class after all
   * geometric conflict resolution. */
  minimumBehindBackConfidence: number;
  /** Legacy names retained for saved configs; stance thresholds are shoulder-width normalized. */
  behindMaximumKneeSpreadHipWidths: number;
  lateralBetweenLegsMinimumKneeSpreadHipWidths: number;
  lateralBetweenLegsStrongKneeSpreadHipWidths: number;
  betweenLegsVeryStrongKneeSpreadHipWidths: number;
  /** Minimum shoulder-normalized stance for a wrist-depth-only BTL fallback. */
  betweenLegsDepthBandMinimumKneeSpreadShoulderWidths: number;
  /** Moderate stance accepted only with simultaneous wrist and measured-ball corridor support. */
  betweenLegsLowCorridorMinimumKneeSpreadShoulderWidths: number;
  minimumLegCorridorBallRatio: number;
  /** A clearly front-of-body controlling wrist vetoes BTL unless stance is extreme. */
  betweenLegsFrontDepthVetoShoulderWidths: number;
  betweenLegsFrontDepthOverrideStanceShoulderWidths: number;
  /** Metric world-space depth vetoes front-of-body transfers that project as
   * behind-the-back or between-the-legs in the image plane. */
  behindBackFrontWorldDepthVetoShoulderWidths: number;
  betweenLegsFrontWorldDepthVetoShoulderWidths: number;
  betweenLegsFrontWorldDepthOverrideStanceShoulderWidths: number;
  /** Reclassifies a world-landmark BTB fallback when the measured crossing is
   * below the hips and the legs are visibly open at that instant. */
  betweenLegsCrossingRelabelStanceShoulderWidths: number;
  /** Extreme stance in the prior 150 ms can survive a sparse sample at the handoff itself. */
  betweenLegsRecentExtremeKneeSpreadHipWidths: number;
  /** Recent stance window used when knee-corridor hand state lags the ball transfer. */
  poseTransferRecentStanceWindowMs: number;
  /** Rejects outside-corridor handoffs when lower-body pose has visibly collapsed. */
  minimumPlausibleKneeSpreadHipWidths: number;
  poseTransferBallProximityHipWidths: number;
  poseTransferCrossoverMaximumWristDepthHipWidths: number;
  poseTransferOutsideCorridorCrossoverMaximumWristDepthHipWidths: number;
  poseTransferOutsideCorridorBetweenLegsMinimumWristDepthHipWidths: number;
  poseTransferOutsideCorridorBetweenLegsMaximumWristDepthHipWidths: number;
  poseTransferMaximumTorsoTravelHipWidths: number;
  poseTransferConfirmationMs: number;
  poseTransferCooldownMs: number;
  minimumLateralDurationMs: number;
  lateralWindowMs: number;
  centerlineMarginHipWidths: number;
  lateralTravelHipWidths: number;
  handProximityHipWidths: number;
  lateralCrossoverMaximumWristDepthHipWidths: number;
  minimumLegCorridorControlRatio: number;
  legRegionHipMargin: number;
  hipBandHalfHeight: number;
  inAndOutWindowMs: number;
  inAndOutInwardTravel: number;
  inAndOutReturnTolerance: number;
  hesitationMinimumMs: number;
  hesitationMaximumMs: number;
  hesitationApproachTravel: number;
  hesitationMaximumTravel: number;
};

export const DEFAULT_MOVE_DETECTION_CONFIG: Readonly<MoveDetectionConfig> = {
  minimumPoseConfidence: 0.35, minimumBallConfidence: 0.25, maximumObservationGapMs: 350,
  minimumScreenLateralTravel: 0.04, maximumTorsoCenterTravelHipWidths: 0.8,
  minimumKeypointConfidence: 0.35, behindMaximumKneeSpreadHipWidths: 1.76,
  minimumBehindBackConfidence: 0.6,
  lateralBetweenLegsMinimumKneeSpreadHipWidths: 1.72,
  lateralBetweenLegsStrongKneeSpreadHipWidths: 1.76,
  betweenLegsVeryStrongKneeSpreadHipWidths: 1.8,
  betweenLegsDepthBandMinimumKneeSpreadShoulderWidths: 1.78,
  betweenLegsLowCorridorMinimumKneeSpreadShoulderWidths: 1.6,
  minimumLegCorridorBallRatio: 0.1,
  betweenLegsFrontDepthVetoShoulderWidths: -4.8,
  betweenLegsFrontDepthOverrideStanceShoulderWidths: 1.9,
  behindBackFrontWorldDepthVetoShoulderWidths: -0.9,
  betweenLegsFrontWorldDepthVetoShoulderWidths: -1.2,
  betweenLegsFrontWorldDepthOverrideStanceShoulderWidths: 1.75,
  betweenLegsCrossingRelabelStanceShoulderWidths: 1.74,
  betweenLegsRecentExtremeKneeSpreadHipWidths: 1.84,
  poseTransferRecentStanceWindowMs: 600,
  minimumPlausibleKneeSpreadHipWidths: 1,
  poseTransferBallProximityHipWidths: 1, poseTransferCrossoverMaximumWristDepthHipWidths: -7,
  poseTransferOutsideCorridorCrossoverMaximumWristDepthHipWidths: -5.8,
  poseTransferOutsideCorridorBetweenLegsMinimumWristDepthHipWidths: -5.25,
  poseTransferOutsideCorridorBetweenLegsMaximumWristDepthHipWidths: -4,
  poseTransferMaximumTorsoTravelHipWidths: 0.25,
  poseTransferConfirmationMs: 250, poseTransferCooldownMs: 300,
  minimumLateralDurationMs: 400,
  lateralWindowMs: 1400, centerlineMarginHipWidths: 0.18, lateralTravelHipWidths: 0.55,
  handProximityHipWidths: 2.2, lateralCrossoverMaximumWristDepthHipWidths: -7,
  minimumLegCorridorControlRatio: 0.25,
  legRegionHipMargin: 0.15, hipBandHalfHeight: 0.3,
  inAndOutWindowMs: 1600, inAndOutInwardTravel: 0.45, inAndOutReturnTolerance: 0.45,
  hesitationMinimumMs: 450, hesitationMaximumMs: 1600, hesitationApproachTravel: 0.25,
  hesitationMaximumTravel: 0.7,
};

function quality(window: MotionObservation[]) {
  return window.reduce((sum, o) => sum + Math.min(o.poseConfidence, o.ballConfidence), 0) / window.length;
}

const SAME_MOVE_CENTER_GAP_MS = 220;
const COMPETING_MOVE_CENTER_GAP_MS = 300;
const DECISIVE_SPECIFIC_CONFIDENCE_MARGIN = 0.12;

function addIfDistinct(found: MoveDetection[], detection: MoveDetection) {
  const duplicateIndex = found.findIndex((candidate) =>
    candidate.move === detection.move &&
    (Math.abs((detection.startMs + detection.endMs) / 2 - (candidate.startMs + candidate.endMs) / 2) <= SAME_MOVE_CENTER_GAP_MS ||
      Math.abs(detection.startMs - candidate.startMs) <= SAME_MOVE_CENTER_GAP_MS ||
      Math.abs(detection.endMs - candidate.endMs) <= SAME_MOVE_CENTER_GAP_MS));
  if (duplicateIndex < 0) {
    found.push(detection);
    return;
  }
  if (detection.confidence > found[duplicateIndex].confidence) found[duplicateIndex] = detection;
}

const eventCenterMs = (detection: MoveDetection) => (detection.startMs + detection.endMs) / 2;
const hasLargeObservationGap = (window: MotionObservation[], maximumGapMs: number) =>
  window.slice(1).some((observation, index) => observation.timeMs - window[index].timeMs > maximumGapMs);
const isSpecificLateralMove = (detection: MoveDetection) =>
  detection.move === "between-the-legs" || detection.move === "behind-the-back";
const isLateralMove = (detection: MoveDetection) => detection.move === "crossover" || isSpecificLateralMove(detection);
const isMeasuredBall = (observation: MotionObservation) => observation.ball && observation.ballSource !== "interpolated" && observation.ballSource !== "missing";
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const interpolatePoint = (a: Point, b: Point, ratio: number): Point => ({
  x: a.x + (b.x - a.x) * ratio,
  y: a.y + (b.y - a.y) * ratio,
  visibility: Math.min(a.visibility ?? 1, b.visibility ?? 1),
});

/**
 * A low wrap can pass behind a knee before it crosses the hip centerline.
 * Check the release while the player's stance is still open, not the later
 * forward reach as they collect the bounce. Require two measured sightings
 * with the releasing hand deeper than the receiving hand.
 */
function lowWrapRelease(o: MotionObservation, side: number, config: MoveDetectionConfig) {
  if (!isMeasuredBall(o) || !o.leftShoulderWorld || !o.rightShoulderWorld || !o.leftKneeWorld ||
    !o.rightKneeWorld || !o.leftWristWorld || !o.rightWristWorld || !o.leftHipWorld || !o.rightHipWorld) return false;
  const width = distance3d(o.leftShoulderWorld, o.rightShoulderWorld);
  const span = Math.abs(o.leftKnee.x - o.rightKnee.x);
  if (width < 0.1 || span < config.minimumPlausibleKneeSpreadHipWidths * stanceWidth(o) ||
      distance3d(o.leftKneeWorld, o.rightKneeWorld) < config.betweenLegsLowCorridorMinimumKneeSpreadShoulderWidths * width) return false;
  const left = (o.leftKnee.x - o.rightKnee.x) * side > 0;
  const wrist = left ? o.leftWrist : o.rightWrist;
  const knee = left ? o.leftKnee : o.rightKnee;
  const hip = left ? o.leftHip : o.rightHip;
  const releasing = left ? o.leftWristWorld : o.rightWristWorld;
  const receiving = left ? o.rightWristWorld : o.leftWristWorld;
  const offset = (o.ball!.x - centerX(o)) * side;
  return Math.min(wrist.visibility ?? 1, o.leftKnee.visibility ?? 1, o.rightKnee.visibility ?? 1) >= config.minimumKeypointConfidence &&
    releasing.z !== undefined && receiving.z !== undefined && releasing.z - receiving.z > 0.5 * width &&
    wrist.y > hip.y && o.ball!.y > knee.y && offset > 0 && offset < span &&
    Math.abs(o.ball!.x - wrist.x) < 0.25 * span;
}

function lowWrapTransfer(usable: MotionObservation[], index: number, endIndex: number, side: number,
  config: MoveDetectionConfig): MoveDetection | undefined {
  const crossing = usable[index + 1];
  const release: MotionObservation[] = [];
  for (let i = index; i >= 0 && crossing.timeMs - usable[i].timeMs <= config.poseTransferRecentStanceWindowMs; i--) {
    // A measured swing back outside the stance separates an earlier
    // same-hand bounce from the release that actually crossed the body.
    const o = usable[i];
    if (isMeasuredBall(o) && (o.ball!.x - centerX(o)) * side > Math.abs(o.leftKnee.x - o.rightKnee.x) &&
        o.ball!.y < Math.min(o.leftKnee.y, o.rightKnee.y)) break;
    if (lowWrapRelease(o, side, config)) release.push(o);
  }
  if (release.length < 2) return;
  // Use the middle release sample (array is newest first). The earliest
  // sighting may be the previous dribble, the last can already be a catch.
  const a = release[Math.floor(release.length / 2)];
  const arrival = usable.slice(index + 1, endIndex + 1).filter((o) =>
    isMeasuredBall(o) && (centerX(o) - o.ball!.x) * side > 0.25 * stanceWidth(o));
  const c = arrival.find((o, i) => i > 0 && o.timeMs - a.timeMs >= config.minimumLateralDurationMs);
  if (!c || c.timeMs - a.timeMs > config.lateralWindowMs ||
      Math.abs(a.ball!.x - c.ball!.x) < config.minimumScreenLateralTravel ||
      Math.abs(a.ball!.x - c.ball!.x) <= config.lateralTravelHipWidths * torsoWidth(a) ||
      Math.abs(centerX(c) - centerX(a)) > config.maximumTorsoCenterTravelHipWidths * torsoWidth(a)) return;
  const wrap = usable.filter((o) => o.timeMs >= a.timeMs && o.timeMs <= c.timeMs);
  if (hasLargeObservationGap(wrap, config.maximumObservationGapMs)) return;
  return { move: "between-the-legs", releaseGeometry: "low-wrap", startMs: a.timeMs, endMs: c.timeMs,
    confidence: clamp(0.6 + quality(wrap) * 0.35),
    evidence: ["low wrap behind the releasing knee", "measured ball persisted on the opposite side"] };
}

function centerlineCrossing(window: MotionObservation[], width: number) {
  const relative = window.map((observation) => (observation.ball!.x - centerX(observation)) / width);
  for (let index = 0; index < window.length - 1; index += 1) {
    if (Math.sign(relative[index]) === Math.sign(relative[index + 1])) continue;
    const denominator = relative[index + 1] - relative[index];
    if (denominator === 0) continue;
    const a = window[index]; const b = window[index + 1];
    const { ratio, y } = crossingGeometry(a, b, relative[index] * width, relative[index + 1] * width);
    const leftHip = interpolatePoint(a.leftHip, b.leftHip, ratio);
    const rightHip = interpolatePoint(a.rightHip, b.rightHip, ratio);
    return {
      ball: { x: (leftHip.x + rightHip.x) / 2, y },
      leftHip, rightHip,
      leftKnee: interpolatePoint(a.leftKnee, b.leftKnee, ratio), rightKnee: interpolatePoint(a.rightKnee, b.rightKnee, ratio),
    };
  }
  return null;
}

/**
 * Sliding temporal windows can describe one physical ball transfer several ways.
 * Keep one label for candidates with effectively the same event center, favoring
 * stronger evidence and then the anatomically more specific rule.
 */
export function resolveMoveDetections(detections: MoveDetection[]): MoveDetection[] {
  const ranked = [...detections].sort((a, b) => b.confidence - a.confidence || a.startMs - b.startMs || a.endMs - b.endMs);
  const deduplicated: MoveDetection[] = [];
  for (const candidate of ranked) {
    if (deduplicated.some((event) => event.move === candidate.move && Math.abs(eventCenterMs(event) - eventCenterMs(candidate)) <= SAME_MOVE_CENTER_GAP_MS)) continue;
    deduplicated.push(candidate);
  }
  // Different rules can describe the same physical handoff a few samples
  // apart. Retain a specific classification only when it decisively beats
  // every contradictory candidate; otherwise abstain. Applying the rule in
  // both directions prevents a weak pose-transfer fallback from surviving
  // beside a substantially stronger lateral-window classification.
  const decisiveSpecific = deduplicated.filter((candidate) => isSpecificLateralMove(candidate) && (() => {
    const competitors = deduplicated.filter((event) => isSpecificLateralMove(event) && event.move !== candidate.move &&
      Math.abs(eventCenterMs(event) - eventCenterMs(candidate)) <= COMPETING_MOVE_CENTER_GAP_MS);
    return competitors.length > 0 && competitors.every((event) =>
      candidate.confidence - event.confidence >= DECISIVE_SPECIFIC_CONFIDENCE_MARGIN);
  })());
  const conflictLosers = new Set(deduplicated.filter((candidate) => isSpecificLateralMove(candidate) && decisiveSpecific.some((event) =>
    event.move !== candidate.move && Math.abs(eventCenterMs(event) - eventCenterMs(candidate)) <= COMPETING_MOVE_CENTER_GAP_MS)));
  const eligible = deduplicated.filter((candidate) => !conflictLosers.has(candidate));
  const ambiguousSpecific = eligible.filter((candidate) => isSpecificLateralMove(candidate) && eligible.some((event) =>
    isSpecificLateralMove(event) && event.move !== candidate.move && Math.abs(eventCenterMs(event) - eventCenterMs(candidate)) <= COMPETING_MOVE_CENTER_GAP_MS));
  const unambiguous = eligible.filter((candidate) => !ambiguousSpecific.some((event) =>
    isLateralMove(candidate) && Math.abs(eventCenterMs(event) - eventCenterMs(candidate)) <= COMPETING_MOVE_CENTER_GAP_MS));
  const accepted = unambiguous.filter((candidate) => candidate.move !== "crossover" || !unambiguous.some((event) =>
    isSpecificLateralMove(event) && Math.abs(eventCenterMs(event) - eventCenterMs(candidate)) <= COMPETING_MOVE_CENTER_GAP_MS));
  return accepted.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs || b.confidence - a.confidence);
}

/** During a turn, shoulder depth can decrease immediately after a bounce.
 * The hip depth, knee spacing and lean must still agree on the profile. */
function profileSamples(usable: MotionObservation[], config: MoveDetectionConfig) {
  return usable.flatMap((o) => {
    if (!isMeasuredBall(o) || !o.ballMeasured || o.playerDetected === false || !o.leftShoulder || !o.rightShoulder ||
        !o.leftShoulderWorld || !o.rightShoulderWorld || !o.leftHipWorld || !o.rightHipWorld ||
        !o.leftWristWorld || !o.rightWristWorld || !o.leftKneeWorld || !o.rightKneeWorld) return [];
    const width = distance3d(o.leftShoulderWorld, o.rightShoulderWorld);
    const depth = (o.leftShoulderWorld.z ?? 0) - (o.rightShoulderWorld.z ?? 0);
    const hipDepth = (o.leftHipWorld.z ?? 0) - (o.rightHipWorld.z ?? 0);
    if (width < 0.1 || Math.abs(depth) < 0.5 * width || hipDepth * Math.sign(depth) < 0.3 * width ||
        distance3d(o.leftKneeWorld, o.rightKneeWorld) > width) return [];
    const hipZ = ((o.leftHipWorld.z ?? 0) + (o.rightHipWorld.z ?? 0)) / 2;
    const far = depth > 0 ? o.leftWrist : o.rightWrist;
    const near = depth > 0 ? o.rightWrist : o.leftWrist;
    const farZ = (depth > 0 ? o.leftWristWorld : o.rightWristWorld).z;
    const nearZ = (depth > 0 ? o.rightWristWorld : o.leftWristWorld).z;
    if (farZ === undefined || nearZ === undefined || nearZ > hipZ - 0.2 * width || farZ <= hipZ) return [];
    const hip = centerX(o);
    const lean = (o.leftShoulder.x + o.rightShoulder.x) / 2 - hip;
    const torsoHeight = (o.leftHip.y + o.rightHip.y - o.leftShoulder.y - o.rightShoulder.y) / 2;
    if (Math.abs(lean) < Math.min(0.02, torsoHeight * 0.08) || torsoHeight < 0.04 || lean * ((o.leftKnee.x + o.rightKnee.x) / 2 - hip) <= 0) return [];
    const ball = o.ball!;
    const gap = (w: Point) => Math.hypot((ball.x - w.x) / lean, (ball.y - w.y) / torsoHeight);
    const nearGap = gap(near), farGap = gap(far);
    return [{ o, hip, torsoHeight, ball, direction: Math.sign(lean), hand: Math.sign(depth), lean: Math.abs(lean),
      offset: (ball.x - hip) / lean,
      sideOn: Math.abs(depth) >= 0.75 * width && Math.abs(lean) >= 0.02,
      nearRelease: (near.visibility ?? 1) >= config.minimumKeypointConfidence && nearGap < 0.7 &&
        Math.abs(near.x - ball.x) < Math.abs(far.x - ball.x) && near.y <= ball.y,
      farCatch: (far.visibility ?? 1) >= config.minimumKeypointConfidence * 0.5 && farZ > hipZ + 0.1 * width &&
        distance(ball, far) < 0.35 * torsoHeight && distance(ball, near) > distance(ball, far) + 0.12 * torsoHeight,
      // The far hand is partly occluded in profile. Its projected
      // position alone is insufficient: verify the subsequent path.
      release: (far.visibility ?? 1) >= config.minimumKeypointConfidence * 0.5 && farGap < 0.65 && farGap < nearGap,
      catch: nearGap < 0.65 && (near.visibility ?? 1) >= config.minimumKeypointConfidence &&
        nearGap < farGap }];
  });
}

/** In the near-to-far direction the wrists can overlap in projection
 * before the ball goes behind the hip. Follow a measured descent and
 * rise, then require two independent readings at the far wrist. */
function nearHandReleases(samples: ReturnType<typeof profileSamples>, config: MoveDetectionConfig) {
  const found: MoveDetection[] = [];
  for (const bounce of samples) {
    const t = bounce.o.timeMs;
    if (!bounce.sideOn || bounce.o.ballSource !== "detected" || bounce.offset > -0.25 ||
        bounce.ball.y < Math.max(bounce.o.leftKnee.y, bounce.o.rightKnee.y)) continue;
    const nearby = samples.filter((s) => s.hand === bounce.hand && s.direction === bounce.direction &&
      Math.abs(s.o.timeMs - t) <= 500 && Math.abs(s.hip - bounce.hip) < bounce.torsoHeight * 0.25);
    const start = nearby.findLast((s) => s.nearRelease && s.o.timeMs < t && t - s.o.timeMs <= 350 &&
      bounce.ball.y - s.ball.y > bounce.torsoHeight * 0.65 &&
      (s.ball.x - bounce.ball.x) * bounce.direction > bounce.torsoHeight * 0.3);
    if (!start) continue;
    const catches = nearby.filter((s) => s.farCatch && s.o.timeMs > t &&
      bounce.ball.y - s.ball.y > bounce.torsoHeight * 0.65);
    const end = catches.find((s, i) => i > 0 && s.o.timeMs - catches[i - 1].o.timeMs <= 150);
    if (!end || end.o.timeMs - start.o.timeMs < config.minimumLateralDurationMs ||
        end.o.timeMs - start.o.timeMs > config.lateralWindowMs) continue;
    const path = nearby.filter((s) => s.o.timeMs >= start.o.timeMs && s.o.timeMs <= end.o.timeMs);
    const observed = path.map((s) => s.o);
    if (hasLargeObservationGap(observed, config.maximumObservationGapMs) ||
        !path.some((s) => s.o.timeMs > start.o.timeMs && s.o.timeMs < t && s.ball.y > start.ball.y &&
          s.ball.y < bounce.ball.y && (s.ball.x - start.ball.x) * bounce.direction < 0) ||
        !path.some((s) => s.o.timeMs > t && s.o.timeMs < end.o.timeMs && s.ball.y < bounce.ball.y && s.offset < -0.15)) continue;
    addIfDistinct(found, { move: "behind-the-back", releaseGeometry: "profile-bounce", startMs: start.o.timeMs, endMs: end.o.timeMs,
      confidence: clamp(0.5 + 0.35 * quality(observed)),
      evidence: ["profile release by the near hand", "measured bounce behind the hip", "two measurements confirmed the far wrist catch"] });
  }
  return found;
}

/** In profile a handoff can return to the same screen side. Require
 * a measured bounce behind the hip, not just a shift of the player's body. */
function profileReceptions(usable: MotionObservation[], config: MoveDetectionConfig): MoveDetection[] {
  const samples = profileSamples(usable, config);
  const found = nearHandReleases(samples, config);
  const sideOn = samples.filter((s) => s.sideOn);
  for (const bounce of sideOn) {
    const t = bounce.o.timeMs;
    if (bounce.offset > -0.25 || bounce.ball.y < Math.max(bounce.o.leftKnee.y, bounce.o.rightKnee.y)) continue;
    const nearby = sideOn.filter((s) => Math.abs(s.o.timeMs - t) <= 400 &&
      s.direction === bounce.direction && s.hand === bounce.hand && Math.abs(s.hip - bounce.hip) < bounce.lean * 0.4);
    const start = nearby.findLast((s) => s.release && s.offset > 0.4 && s.o.timeMs < t &&
      bounce.ball.y - s.ball.y > bounce.torsoHeight * 0.65);
    const end = nearby.find((s) => s.catch && s.o.timeMs > t && s.offset < 0.5 &&
      bounce.ball.y - s.ball.y > bounce.torsoHeight * 0.65);
    if (!start || !end || end.o.timeMs - start.o.timeMs < config.minimumLateralDurationMs) continue;
    const path = nearby.filter((s) => s.o.timeMs >= start.o.timeMs && s.o.timeMs <= end.o.timeMs);
    const observed = path.map((s) => s.o);
    if (!observed.some((o) => o.ballSource === "detected") ||
        end.o.timeMs - start.o.timeMs > config.lateralWindowMs ||
        path.filter((s) => s.offset < -0.15).length < 2 ||
        hasLargeObservationGap(observed, Math.min(200, config.maximumObservationGapMs))) continue;
    addIfDistinct(found, { move: "behind-the-back", releaseGeometry: "profile-bounce", startMs: start.o.timeMs, endMs: end.o.timeMs,
      confidence: clamp(0.5 + 0.35 * quality(observed)),
      evidence: ["profile release by the far hand", "measured bounce behind the hip", "near wrist received the ball"] });
  }
  return found;
}

/** Emits all rule candidates before temporal conflict resolution. Intended for diagnostics and detector tests. */
export function detectMoveCandidates(observations: MotionObservation[], config: MoveDetectionConfig = DEFAULT_MOVE_DETECTION_CONFIG): MoveDetection[] {
  const usable = observations.filter((o) => o.ball && o.poseConfidence >= config.minimumPoseConfidence && o.ballConfidence >= config.minimumBallConfidence);
  const found: MoveDetection[] = [];

  for (let crossingIndex = 0; crossingIndex < usable.length - 1; crossingIndex += 1) {
    const beforeCrossing = usable[crossingIndex]; const afterCrossing = usable[crossingIndex + 1];
    const beforeOffset = beforeCrossing.ball!.x - centerX(beforeCrossing); const afterOffset = afterCrossing.ball!.x - centerX(afterCrossing);
    if (beforeOffset === 0 || beforeOffset * afterOffset > 0 || afterCrossing.timeMs - beforeCrossing.timeMs > config.maximumObservationGapMs) continue;
    const beforeSide = Math.sign(beforeOffset);
    let afterSide = Math.sign(afterOffset);
    if (!afterSide) {
      const next = usable.slice(crossingIndex + 2).find((observation) => Math.sign(observation.ball!.x - centerX(observation)) !== 0);
      afterSide = next ? Math.sign(next.ball!.x - centerX(next)) : 0;
    }
    if (!afterSide || beforeSide === afterSide) continue;
    const halfWindowMs = config.lateralWindowMs / 2;
    // A ball-sized point near the center can alternate signs as a hand
    // passes in front. End the search only on an established opposite side.
    const beyondCenter = (o: MotionObservation, offset: number) => Math.abs(offset) > 0.25 * stanceWidth(o);
    let startIndex = crossingIndex; let startMagnitude = Math.abs(beforeOffset);
    for (let index = crossingIndex; index >= 0 && beforeCrossing.timeMs - usable[index].timeMs <= halfWindowMs; index -= 1) {
      const offset = usable[index].ball!.x - centerX(usable[index]); const side = Math.sign(offset);
      if (side && side !== beforeSide && beyondCenter(usable[index], offset)) break;
      if (side === beforeSide && isMeasuredBall(usable[index]) && Math.abs(offset) >= startMagnitude) { startIndex = index; startMagnitude = Math.abs(offset); }
    }
    let endIndex = crossingIndex + 1; let endMagnitude = Math.abs(afterOffset);
    for (let index = crossingIndex + 1; index < usable.length && usable[index].timeMs - afterCrossing.timeMs <= halfWindowMs; index += 1) {
      const offset = usable[index].ball!.x - centerX(usable[index]); const side = Math.sign(offset);
      if (side && side !== afterSide && beyondCenter(usable[index], offset)) break;
      if (side !== afterSide || !isMeasuredBall(usable[index])) continue;
      // A moving shoe can briefly extend a bounce farther than the
      // subsequent catch. Prefer the confirmed catch when that isolated
      // motion peak would otherwise cut the transfer short.
      const peak = usable[endIndex], next = usable[index];
      const catchAfterBounce = peak.ballSource === "motion" && next.ballSource === "detected" &&
        peak.timeMs - usable[startIndex].timeMs < config.minimumLateralDurationMs + 100 &&
        next.timeMs - usable[startIndex].timeMs >= config.minimumLateralDurationMs &&
        next.timeMs - peak.timeMs <= 300 && Math.abs(offset) >= 0.8 * endMagnitude &&
        peak.ball!.y > Math.max(peak.leftKnee.y, peak.rightKnee.y) &&
        next.ball!.y < Math.max(next.leftKnee.y, next.rightKnee.y);
      if (Math.abs(offset) >= endMagnitude || catchAfterBounce) { endIndex = index; endMagnitude = Math.abs(offset); }
    }

    const wrap = lowWrapTransfer(usable, crossingIndex, endIndex, beforeSide, config);
    if (wrap) { addIfDistinct(found, wrap); continue; }
    const window = usable.slice(startIndex, endIndex + 1);
    const a = usable[startIndex]; const c = usable[endIndex];
    if (c.timeMs - a.timeMs < config.minimumLateralDurationMs || c.timeMs - a.timeMs > config.lateralWindowMs ||
      hasLargeObservationGap(window, config.maximumObservationGapMs)) continue;
    if (!isMeasuredBall(a) || !isMeasuredBall(c)) continue;
    // Motion on a player entering the frame is not a release. If the pose
    // disappears, require a visible hand or independent ball sighting
    // before joining that motion to a different object after the gap.
    if (a.ballSource === "motion" && hasLargeObservationGap(window, 200) &&
        !usable.slice(startIndex, crossingIndex + 1).some(o =>
          (isMeasuredBall(o) && o.ballSource !== "motion") ||
          [o.leftWrist, o.rightWrist].some(w => (w.visibility ?? 1) >= config.minimumKeypointConfidence &&
            w.x >= 0 && w.x <= 1 && w.y >= 0 && w.y <= 1))) continue;
    const width = median(window.map(torsoWidth));
    const ax = (a.ball!.x - centerX(a)) / width;
    const cx = (c.ball!.x - centerX(c)) / width;
    const displacement = Math.abs(cx - ax);
    const screenTravel = Math.abs(c.ball!.x - a.ball!.x);
    const torsoCenterTravel = Math.abs(centerX(c) - centerX(a)) / width;
    const changedSide = Math.sign(ax) !== Math.sign(cx) && Math.abs(ax) > config.centerlineMarginHipWidths && Math.abs(cx) > config.centerlineMarginHipWidths;
    const nearHands = Math.min(distance(a.ball!, a.leftWrist), distance(a.ball!, a.rightWrist), distance(c.ball!, c.leftWrist), distance(c.ball!, c.rightWrist));
    const crossing = centerlineCrossing(window, width);
    if (!changedSide || !crossing || displacement <= config.lateralTravelHipWidths || screenTravel < config.minimumScreenLateralTravel || torsoCenterTravel > config.maximumTorsoCenterTravelHipWidths) continue;
    const hipTop = Math.min(crossing.leftHip.y, crossing.rightHip.y);
    const kneeBottom = Math.max(crossing.leftKnee.y, crossing.rightKnee.y);
    const legLeft = Math.min(crossing.leftKnee.x, crossing.rightKnee.x);
    const legRight = Math.max(crossing.leftKnee.x, crossing.rightKnee.x);
    const hipBottom = Math.max(crossing.leftHip.y, crossing.rightHip.y);
    const throughLegRegion = crossing.ball.x > legLeft && crossing.ball.x < legRight &&
      crossing.ball.y > hipBottom + width * config.legRegionHipMargin && crossing.ball.y < kneeBottom;
    const throughHipBand = crossing.ball.x > Math.min(crossing.leftHip.x, crossing.rightHip.x) &&
      crossing.ball.x < Math.max(crossing.leftHip.x, crossing.rightHip.x) &&
      crossing.ball.y >= hipTop - width * config.hipBandHalfHeight && crossing.ball.y <= hipBottom + width * config.hipBandHalfHeight;
    const legCorridorControlFrames = window.filter((observation) => {
      const observationWidth = torsoWidth(observation);
      const observationHipBottom = Math.max(observation.leftHip.y, observation.rightHip.y);
      const observationKneeBottom = Math.max(observation.leftKnee.y, observation.rightKnee.y);
      const observationKneeLeft = Math.min(observation.leftKnee.x, observation.rightKnee.x);
      const observationKneeRight = Math.max(observation.leftKnee.x, observation.rightKnee.x);
      return [observation.leftWrist, observation.rightWrist].some((wrist) =>
        (wrist.visibility ?? 1) >= config.minimumKeypointConfidence &&
        wrist.x > observationKneeLeft && wrist.x < observationKneeRight &&
        wrist.y > observationHipBottom && wrist.y < observationKneeBottom &&
        distance(observation.ball!, wrist) < observationWidth * config.handProximityHipWidths);
    }).length;
    const legCorridorControlRatio = legCorridorControlFrames / window.length;
    const legCorridorBallFrames = window.filter((observation) => {
      const observationWidth = torsoWidth(observation);
      const observationHipBottom = Math.max(observation.leftHip.y, observation.rightHip.y);
      const observationKneeBottom = Math.max(observation.leftKnee.y, observation.rightKnee.y);
      const observationKneeLeft = Math.min(observation.leftKnee.x, observation.rightKnee.x);
      const observationKneeRight = Math.max(observation.leftKnee.x, observation.rightKnee.x);
      return isMeasuredBall(observation) && observation.ball!.x > observationKneeLeft && observation.ball!.x < observationKneeRight &&
        observation.ball!.y > observationHipBottom + observationWidth * config.legRegionHipMargin && observation.ball!.y < observationKneeBottom;
    }).length;
    const legCorridorBallRatio = legCorridorBallFrames / window.length;
    const kneeSpreadHipWidths = median(window.map((observation) =>
      Math.abs(observation.leftKnee.x - observation.rightKnee.x) / stanceWidth(observation)));
    const wristDepths = [crossingIndex, crossingIndex + 1].flatMap((index) => {
      const observation = usable[index]; const observationWidth = torsoWidth(observation);
      const hipDepth = ((observation.leftHip.z ?? 0) + (observation.rightHip.z ?? 0)) / 2;
      return [observation.leftWrist.z, observation.rightWrist.z]
        .filter((depth): depth is number => depth !== undefined)
        .map((depth) => (depth - hipDepth) / observationWidth);
    });
    const controllingWristDepths = window.flatMap((observation) => {
      if (!isMeasuredBall(observation)) return [];
      const wrists = [observation.leftWrist, observation.rightWrist].filter((wrist) => wrist.z !== undefined);
      if (!wrists.length) return [];
      const wrist = wrists.reduce((nearest, candidate) =>
        distance(observation.ball!, candidate) < distance(observation.ball!, nearest) ? candidate : nearest);
      const hipDepth = ((observation.leftHip.z ?? 0) + (observation.rightHip.z ?? 0)) / 2;
      return [(wrist.z! - hipDepth) / stanceWidth(observation)];
    });
    const hasMetricWorld = window.some((observation) => observation.leftHipWorld && observation.rightHipWorld &&
      observation.leftShoulderWorld && observation.rightShoulderWorld);
    const crossoverDepthSupported = !wristDepths.length || Math.min(...wristDepths) < config.lateralCrossoverMaximumWristDepthHipWidths;
    const centeredBelowHips = crossing.ball.x > legLeft && crossing.ball.x < legRight &&
      crossing.ball.y > hipBottom + width * config.legRegionHipMargin;
    const betweenLegsStanceSupported = kneeSpreadHipWidths >= config.lateralBetweenLegsStrongKneeSpreadHipWidths ||
      kneeSpreadHipWidths >= config.lateralBetweenLegsMinimumKneeSpreadHipWidths &&
        legCorridorControlRatio >= config.minimumLegCorridorControlRatio;
    // Sparse 10 Hz inference can bracket the actual low crossing with two
    // higher samples. Preserve the measured in-corridor ball/hand evidence
    // from the rest of the transfer window instead of classifying that
    // interpolation artifact as a crossover or behind-the-back move.
    const temporalBetweenLegsSupported = kneeSpreadHipWidths >= config.lateralBetweenLegsMinimumKneeSpreadHipWidths &&
      legCorridorControlRatio >= config.minimumLegCorridorControlRatio && legCorridorBallRatio >= 0.2;
    const depthBandBetweenLegsSupported = kneeSpreadHipWidths >= config.betweenLegsDepthBandMinimumKneeSpreadShoulderWidths &&
      wristDepths.some((depth) => depth >= config.poseTransferOutsideCorridorBetweenLegsMinimumWristDepthHipWidths &&
        depth <= config.poseTransferOutsideCorridorBetweenLegsMaximumWristDepthHipWidths) &&
      (!hasMetricWorld || kneeSpreadHipWidths >= config.betweenLegsVeryStrongKneeSpreadHipWidths ||
        legCorridorBallRatio >= config.minimumLegCorridorBallRatio);
    const lowCorridorBetweenLegsSupported =
      kneeSpreadHipWidths >= config.betweenLegsLowCorridorMinimumKneeSpreadShoulderWidths &&
      legCorridorControlRatio >= config.minimumLegCorridorControlRatio &&
      legCorridorBallRatio >= config.minimumLegCorridorBallRatio;
    const frontDepthVeto = controllingWristDepths.length > 0 && median(controllingWristDepths) <
      config.betweenLegsFrontDepthVetoShoulderWidths &&
      kneeSpreadHipWidths < config.betweenLegsFrontDepthOverrideStanceShoulderWidths;
    // In very wide stances, 10 Hz samples can miss the instant the ball is
    // inside the leg corridor entirely. Requiring sustained in-corridor wrist
    // control keeps this fallback anatomical rather than stance-only.
    const wideStanceBetweenLegsSupported = kneeSpreadHipWidths >= config.betweenLegsVeryStrongKneeSpreadHipWidths &&
      legCorridorControlRatio >= config.minimumLegCorridorControlRatio;
    const projectedBehindDepthSupported = wristDepths.length > 0 && !crossoverDepthSupported;
    if (!frontDepthVeto && (centeredBelowHips && betweenLegsStanceSupported && legCorridorBallRatio > 0 ||
      temporalBetweenLegsSupported || wideStanceBetweenLegsSupported || depthBandBetweenLegsSupported || lowCorridorBetweenLegsSupported)) {
      addIfDistinct(found, { move: "between-the-legs", startMs: a.timeMs, endMs: c.timeMs,
        confidence: clamp(0.55 + quality(window) * 0.3 + Math.min(displacement, 1) * 0.15),
        evidence: ["measured ball endpoints crossed the body centerline", "crossing point stayed between the projected knees and below the hips",
          `normalized knee spread remained wide at ${kneeSpreadHipWidths.toFixed(2)} shoulder widths`,
          `a controlling wrist was visible in the leg corridor for ${(legCorridorControlRatio * 100).toFixed(0)}% of the transfer`,
          `measured ball occupied the leg corridor for ${(legCorridorBallRatio * 100).toFixed(0)}% of the transfer`,
          ...(lowCorridorBetweenLegsSupported ? ["moderate stance retained simultaneous wrist and measured-ball corridor support"] : []),
          ...(depthBandBetweenLegsSupported ? ["wrist depth crossed the between-the-legs depth band"] : [])] });
    } else if (throughHipBand || (throughLegRegion || centeredBelowHips) &&
      (projectedBehindDepthSupported || !wristDepths.length)) {
      addIfDistinct(found, { move: "behind-the-back", startMs: a.timeMs, endMs: c.timeMs,
        confidence: clamp(0.48 + quality(window) * 0.3 + Math.min(displacement, 1) * 0.17),
        evidence: [...(centeredBelowHips && !throughLegRegion && !throughHipBand
          ? ["measured ball endpoints crossed behind the body", "crossing point passed below the projected knee line",
            `normalized knee spread remained narrow at ${kneeSpreadHipWidths.toFixed(2)} shoulder widths`, "wrist depth stayed behind the crossover depth boundary"]
          : throughLegRegion
          ? ["measured ball endpoints crossed behind the body", "crossing point entered the projected leg region without sustained wrist control in that corridor"]
          : ["measured ball endpoints crossed at hip height", "crossing point stayed in the narrow hip band", "trajectory avoided the between-knee region"]),
          `normalized knee spread ${kneeSpreadHipWidths.toFixed(2)} shoulder widths`,
          `leg-corridor wrist/ball support ${(legCorridorControlRatio * 100).toFixed(0)}%/${(legCorridorBallRatio * 100).toFixed(0)}%`] });
    } else if (nearHands < width * config.handProximityHipWidths && crossoverDepthSupported) {
      const confidence = clamp(0.45 + displacement * 0.18 + quality(window) * 0.25);
      addIfDistinct(found, { move: "crossover", startMs: a.timeMs, endMs: c.timeMs, confidence,
        evidence: ["ball crossed the hip centerline", `normalized lateral travel ${displacement.toFixed(2)}`, "ball remained near a wrist",
          wristDepths.length ? "a controlling wrist stayed in front of the hips" : "pose depth was unavailable; lateral anatomy was used",
          `normalized knee spread ${kneeSpreadHipWidths.toFixed(2)} shoulder widths`,
          `leg-corridor wrist/ball support ${(legCorridorControlRatio * 100).toFixed(0)}%/${(legCorridorBallRatio * 100).toFixed(0)}%`] });
    }
  }

  const corridorHands = usable.map((observation): "left" | "right" | null => {
    const hipBottom = Math.max(observation.leftHip.y, observation.rightHip.y);
    const kneeBottom = Math.max(observation.leftKnee.y, observation.rightKnee.y);
    const kneeLeft = Math.min(observation.leftKnee.x, observation.rightKnee.x);
    const kneeRight = Math.max(observation.leftKnee.x, observation.rightKnee.x);
    const wristInside = (wrist: Point) => (wrist.visibility ?? 1) >= config.minimumKeypointConfidence &&
      wrist.x > kneeLeft && wrist.x < kneeRight && wrist.y > hipBottom && wrist.y < kneeBottom;
    const leftInside = wristInside(observation.leftWrist); const rightInside = wristInside(observation.rightWrist);
    const activeHand = leftInside && rightInside
      ? (observation.leftWrist.y >= observation.rightWrist.y ? "left" : "right")
      : leftInside ? "left" : rightInside ? "right" : null;
    return activeHand;
  });
  let previousActiveHand: "left" | "right" | null = null;
  let lastPoseTransferMs = Number.NEGATIVE_INFINITY;
  for (let index = 0; index < usable.length; index += 1) {
    const observation = usable[index]; const previousObservation = usable[index - 1];
    const activeHand = corridorHands[index];
    if (!activeHand || activeHand === previousActiveHand) continue;
    if (!previousActiveHand) { previousActiveHand = activeHand; continue; }
    previousActiveHand = activeHand;
    if (!previousObservation || !isMeasuredBall(observation) || !isMeasuredBall(previousObservation) ||
      observation.timeMs - previousObservation.timeMs > config.maximumObservationGapMs ||
      observation.timeMs - lastPoseTransferMs < config.poseTransferCooldownMs) continue;
    const activeWrist = activeHand === "left" ? observation.leftWrist : observation.rightWrist;
    const width = torsoWidth(observation);
    if (Math.abs(centerX(observation) - centerX(previousObservation)) / width > config.poseTransferMaximumTorsoTravelHipWidths ||
      distance(observation.ball!, activeWrist) > width * config.poseTransferBallProximityHipWidths) continue;
    const kneeSpread = Math.abs(observation.leftKnee.x - observation.rightKnee.x) / stanceWidth(observation);
    const recentKneeSpread = Math.max(...usable.slice(0, index + 1)
      .filter((candidate) => observation.timeMs - candidate.timeMs <= config.poseTransferRecentStanceWindowMs)
      .map((candidate) => Math.abs(candidate.leftKnee.x - candidate.rightKnee.x) / stanceWidth(candidate)));
    const hipDepth = ((observation.leftHip.z ?? 0) + (observation.rightHip.z ?? 0)) / 2;
    const wristDepthHipWidths = activeWrist.z === undefined ? null : (activeWrist.z - hipDepth) / width;
    const move: MoveDetection["move"] = wristDepthHipWidths !== null && wristDepthHipWidths < config.poseTransferCrossoverMaximumWristDepthHipWidths
      ? "crossover"
      : kneeSpread >= config.behindMaximumKneeSpreadHipWidths || recentKneeSpread >= config.betweenLegsVeryStrongKneeSpreadHipWidths
        ? "between-the-legs" : "behind-the-back";
    if (move === "between-the-legs") {
      const confirmations = corridorHands.slice(index).filter((hand, relativeIndex) =>
        usable[index + relativeIndex].timeMs - observation.timeMs <= config.poseTransferConfirmationMs && hand === activeHand).length;
      if (confirmations < 2) continue;
    }
    addIfDistinct(found, {
      move, startMs: Math.max(0, observation.timeMs - 200), endMs: observation.timeMs + 200,
      confidence: clamp(0.5 + Math.min(observation.poseConfidence, observation.ballConfidence) * 0.25 + Math.min(1, Math.abs(kneeSpread - config.behindMaximumKneeSpreadHipWidths)) * 0.12),
      evidence: ["controlling wrist changed inside the knee corridor", "measured ball stayed near the receiving wrist", move === "crossover"
        ? `receiving wrist stayed ${Math.abs(wristDepthHipWidths!).toFixed(2)} hip widths in front of the hips`
        : move === "behind-the-back" ? "knee spread remained narrow relative to the hips"
        : recentKneeSpread > kneeSpread ? "recent wide stance preceded the delayed receiving-hand state"
        : "receiving hand persisted while the knee spread remained wide"],
    });
    lastPoseTransferMs = observation.timeMs;
  }

  // Crossovers often keep the ball above or outside the knee corridor, so the
  // corridor-only handoff rule cannot see them. Track measured ball control at
  // either wrist and emit a crossover when control changes on consecutive
  // frames, the receiving hand remains outside the knee corridor, and the new
  // hand persists long enough to reject a one-frame pose wobble.
  const controllingHands = usable.map((observation): "left" | "right" | null => {
    if (!isMeasuredBall(observation)) return null;
    const leftDistance = distance(observation.ball!, observation.leftWrist);
    const rightDistance = distance(observation.ball!, observation.rightWrist);
    const width = torsoWidth(observation);
    if (Math.min(leftDistance, rightDistance) > width * config.handProximityHipWidths) return null;
    return leftDistance <= rightDistance ? "left" : "right";
  });
  const wristInKneeCorridor = (observation: MotionObservation, hand: "left" | "right") => {
    const wrist = hand === "left" ? observation.leftWrist : observation.rightWrist;
    const hipBottom = Math.max(observation.leftHip.y, observation.rightHip.y);
    const kneeBottom = Math.max(observation.leftKnee.y, observation.rightKnee.y);
    const kneeLeft = Math.min(observation.leftKnee.x, observation.rightKnee.x);
    const kneeRight = Math.max(observation.leftKnee.x, observation.rightKnee.x);
    return wrist.x > kneeLeft && wrist.x < kneeRight && wrist.y > hipBottom && wrist.y < kneeBottom;
  };
  let previousControlHand: "left" | "right" | null = null;
  let lastCrossoverTransferMs = Number.NEGATIVE_INFINITY;
  for (let index = 0; index < usable.length; index += 1) {
    const activeHand = controllingHands[index];
    if (!activeHand) continue;
    if (!previousControlHand) { previousControlHand = activeHand; continue; }
    if (activeHand === previousControlHand) continue;
    // A handoff behind the torso can hide the ball for one sample. Bridge
    // only an explicit short occlusion; control on both sides and the
    // receiving-hand confirmation must still be measured, not predicted.
    const gap = usable[index - 1];
    const bridge = gap?.ballLikelyHidden && gap.ballSource === "interpolated" && index >= 2 &&
      usable[index].timeMs - usable[index - 2].timeMs <= 250;
    const previousIndex = index - (bridge ? 2 : 1);
    const previousObservation = usable[previousIndex]; const previousFrameHand = controllingHands[previousIndex];
    previousControlHand = activeHand;
    const observation = usable[index];
    if (!previousObservation || previousFrameHand === null || previousFrameHand === activeHand ||
      observation.timeMs - previousObservation.timeMs > config.maximumObservationGapMs ||
      observation.timeMs - lastCrossoverTransferMs < config.poseTransferCooldownMs ||
      wristInKneeCorridor(observation, activeHand)) continue;
    const width = torsoWidth(observation);
    const kneeSpreadHipWidths = Math.abs(observation.leftKnee.x - observation.rightKnee.x) / stanceWidth(observation);
    if (kneeSpreadHipWidths < config.minimumPlausibleKneeSpreadHipWidths) continue;
    const recentKneeSpreadHipWidths = Math.max(...usable.slice(0, index + 1)
      .filter((candidate) => observation.timeMs - candidate.timeMs <= 150)
      .map((candidate) => Math.abs(candidate.leftKnee.x - candidate.rightKnee.x) / stanceWidth(candidate)));
    const activeWrist = activeHand === "left" ? observation.leftWrist : observation.rightWrist;
    const hipDepth = ((observation.leftHip.z ?? 0) + (observation.rightHip.z ?? 0)) / 2;
    const wristDepthHipWidths = activeWrist.z === undefined ? null : (activeWrist.z - hipDepth) / width;
    const previousBallOffset = (previousObservation.ball!.x - centerX(previousObservation)) / width;
    const currentBallOffset = (observation.ball!.x - centerX(observation)) / width;
    const crossedBody = Math.sign(previousBallOffset) !== Math.sign(currentBallOffset) &&
      Math.abs(previousBallOffset) > config.centerlineMarginHipWidths && Math.abs(currentBallOffset) > config.centerlineMarginHipWidths;
    if (!crossedBody || Math.abs(observation.ball!.x - previousObservation.ball!.x) < config.minimumScreenLateralTravel ||
      Math.abs(centerX(observation) - centerX(previousObservation)) / width > config.poseTransferMaximumTorsoTravelHipWidths) continue;
    const confirmations = controllingHands.slice(index).filter((hand, relativeIndex) =>
      usable[index + relativeIndex].timeMs - observation.timeMs <= config.poseTransferConfirmationMs && hand === activeHand).length;
    if (confirmations < 2) continue;
    const frontOfBodyCrossover = wristDepthHipWidths === null ||
      wristDepthHipWidths < config.poseTransferOutsideCorridorCrossoverMaximumWristDepthHipWidths;
    const outsideCorridorBetweenLegs = wristDepthHipWidths !== null &&
      wristDepthHipWidths >= config.poseTransferOutsideCorridorBetweenLegsMinimumWristDepthHipWidths &&
      wristDepthHipWidths <= config.poseTransferOutsideCorridorBetweenLegsMaximumWristDepthHipWidths &&
      kneeSpreadHipWidths >= config.lateralBetweenLegsMinimumKneeSpreadHipWidths;
    const move: MoveDetection["move"] = kneeSpreadHipWidths >= config.betweenLegsVeryStrongKneeSpreadHipWidths ||
      recentKneeSpreadHipWidths >= config.betweenLegsRecentExtremeKneeSpreadHipWidths || outsideCorridorBetweenLegs
      ? "between-the-legs"
      : frontOfBodyCrossover ? "crossover" : "behind-the-back";
    addIfDistinct(found, { move, startMs: Math.max(0, observation.timeMs - 200), endMs: observation.timeMs + 200,
      confidence: clamp(0.48 + Math.min(observation.poseConfidence, observation.ballConfidence) * 0.3),
      evidence: ["measured ball control changed between wrists", "receiving hand remained outside the knee corridor", "receiving hand control persisted",
        ...(move === "between-the-legs" ? ["wide stance and wrist depth supplied sparse-sampling between-the-legs evidence"] : []),
        ...(move === "behind-the-back" ? ["receiving wrist stayed behind the outside-corridor crossover depth boundary"] : []),
        `normalized knee spread ${kneeSpreadHipWidths.toFixed(2)} shoulder widths`,
        ...(recentKneeSpreadHipWidths >= config.betweenLegsRecentExtremeKneeSpreadHipWidths
          ? [`recent knee spread reached ${recentKneeSpreadHipWidths.toFixed(2)} shoulder widths`] : []),
        wristDepthHipWidths === null ? "receiving wrist depth unavailable" : `receiving wrist depth ${wristDepthHipWidths.toFixed(2)} hip widths`] });
    lastCrossoverTransferMs = observation.timeMs;
  }

  for (let i = 4; i < usable.length; i += 1) {
    const window = usable.slice(i - 4, i + 1);
    const [a, , middle, , e] = window;
    if (e.timeMs - a.timeMs > config.inAndOutWindowMs || hasLargeObservationGap(window, config.maximumObservationGapMs)) continue;
    if (![a, middle, e].every(isMeasuredBall)) continue;
    const width = torsoWidth(middle);
    const start = (a.ball!.x - centerX(a)) / width;
    const apex = (middle.ball!.x - centerX(middle)) / width;
    const end = (e.ball!.x - centerX(e)) / width;
    const sameSide = Math.sign(start) === Math.sign(end) && Math.sign(start) !== 0 && Math.abs(start) > 0.25 && Math.abs(end) > 0.25;
    const movedInward = Math.abs(start) - Math.abs(apex);
    const returned = Math.abs(end - start) < config.inAndOutReturnTolerance;
    const endpointHand = start < 0 ? "left" : "right";
    const hand = endpointHand === "left" ? e.leftWrist : e.rightWrist;
    const nearSameHand = distance(e.ball!, hand) < width * 1.8;
    if (sameSide && movedInward > config.inAndOutInwardTravel && returned && nearSameHand) {
      addIfDistinct(found, { move: "in-and-out", startMs: a.timeMs, endMs: e.timeMs,
        confidence: clamp(0.46 + quality(window) * 0.3 + Math.min(movedInward, 1) * 0.2),
        evidence: [`ball moved inward ${movedInward.toFixed(2)} hip widths`, "ball returned to its original side", `ball finished near the ${endpointHand} wrist`] });
    }
  }

  for (let i = 4; i < usable.length; i += 1) {
    const window = usable.slice(i - 3, i + 1);
    const approach = usable[i - 4];
    const duration = window.at(-1)!.timeMs - window[0].timeMs;
    if (duration < config.hesitationMinimumMs || duration > config.hesitationMaximumMs || hasLargeObservationGap([approach, ...window], config.maximumObservationGapMs)) continue;
    if (![approach, ...window].every(isMeasuredBall)) continue;
    const travel = window.slice(1).reduce((sum, o, j) => sum + distance(o.ball!, window[j].ball!), 0);
    const approachTravel = distance(approach.ball!, window[0].ball!);
    const wristDistance = Math.min(distance(window.at(-1)!.ball!, window.at(-1)!.leftWrist), distance(window.at(-1)!.ball!, window.at(-1)!.rightWrist));
    if (approachTravel > torsoWidth(window[0]) * config.hesitationApproachTravel && travel < torsoWidth(window[0]) * config.hesitationMaximumTravel && wristDistance < torsoWidth(window[0]) * 1.5) {
      addIfDistinct(found, { move: "hesitation", startMs: window[0].timeMs, endMs: window.at(-1)!.timeMs,
        confidence: clamp(0.45 + quality(window) * 0.35 + (1 - travel / torsoWidth(window[0])) * 0.2),
        evidence: ["ball slowed after visible approach motion", "ball motion paused for at least 450 ms", "ball stayed near a hand"] });
    }
  }

  // Profile evidence and the image-plane crossing use different depth
  // checks. Do not discard either before those checks have run.
  found.push(...profileReceptions(usable, config));
  return found.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs || b.confidence - a.confidence);
}

/** A side-on turn puts the release closer to the camera than the catch.
 * Require distinct wrist control before the bounce and a measured rear catch
 * confirmed by another observation. No time or position is clip-specific. */
function rearReception(measured: MotionObservation[], candidate: MoveDetection, config: MoveDetectionConfig) {
  const center = eventCenterMs(candidate);
  const control = measured.flatMap((o) => {
    if (o.timeMs < candidate.startMs || o.ballConfidence < config.minimumBallConfidence || !o.ball ||
        !o.leftShoulderWorld || !o.rightShoulderWorld || !o.leftHipWorld || !o.rightHipWorld ||
        !o.leftWristWorld || !o.rightWristWorld) return [];
    const width = distance3d(o.leftShoulderWorld, o.rightShoulderWorld);
    if (width < 0.1) return [];
    const left = distance(o.ball, o.leftWrist), right = distance(o.ball, o.rightWrist);
    const wrist = left < right ? o.leftWrist : o.rightWrist;
    const world = left < right ? o.leftWristWorld : o.rightWristWorld;
    const hipZ = ((o.leftHipWorld.z ?? 0) + (o.rightHipWorld.z ?? 0)) / 2;
    if (Math.min(left, right) >= 0.07 || (wrist.visibility ?? 1) < config.minimumKeypointConfidence) return [];
    return [{ left: left < right, time: o.timeMs, offset: o.ball.x - centerX(o), margin: Math.abs(left - right),
      rear: (world.z ?? 0) - hipZ > 0.1 * width }];
  });
  return control.some((release) => {
    if (release.time > center || release.margin <= 0.01) return false;
    const received = control.filter((p) => p.time >= center && p.rear && p.left !== release.left &&
      p.margin > 0.04 && p.offset * release.offset < 0);
    return received.some((p, i) => i > 0 && p.time - received[i - 1].time <= 150);
  });
}

/** Use a short sequence of metric landmarks instead of a single projected
 * knee span, which varies sharply with camera aspect and body rotation. */
function refineMetricTransfer(candidate: MoveDetection, observations: MotionObservation[], config: MoveDetectionConfig) {
  // A profile bounce has its own measured path. Applying the frontal
  // crossing test here would reject a return to the same screen side.
  if (candidate.releaseGeometry === "profile-bounce") return candidate;
  const center = eventCenterMs(candidate);
  const window = observations.filter((o) => Math.abs(o.timeMs - center) <= 500 &&
    o.poseConfidence >= config.minimumPoseConfidence);
  const geometry = window.flatMap((o) => {
    if (!o.leftShoulderWorld || !o.rightShoulderWorld || !o.leftHipWorld || !o.rightHipWorld ||
        !o.leftWristWorld || !o.rightWristWorld || !o.leftKneeWorld || !o.rightKneeWorld) return [];
    const width = distance3d(o.leftShoulderWorld, o.rightShoulderWorld);
    if (width < 0.1 || Math.min(o.leftKneeWorld.visibility ?? 1, o.rightKneeWorld.visibility ?? 1) < config.minimumKeypointConfidence) return [];
    const hip = ((o.leftHipWorld.z ?? 0) + (o.rightHipWorld.z ?? 0)) / 2;
    return [{ sample: o, hip, width, stance: distance3d(o.leftKneeWorld, o.rightKneeWorld) / width,
      front: (Math.max(o.leftWristWorld.z ?? 0, o.rightWristWorld.z ?? 0) - hip) / width }];
  });
  if (geometry.length < 4) return undefined;
  const projectedStance = (o: MotionObservation) => Math.abs(o.leftKnee.x - o.rightKnee.x) / stanceWidth(o);
  const projected = median(window.map(projectedStance));
  const stance = median(geometry.map((g) => g.stance));
  const front = median(geometry.map((g) => g.front));
  // Don't borrow the far side of the next dribble to substantiate a one-frame
  // identity jump. Allow the receiving hand up to 200 ms to collect the ball.
  const offset = (o: MotionObservation) => (o.ball!.x - centerX(o)) / stanceWidth(o);
  const measured = window.filter((o) => o.timeMs <= candidate.endMs + 200 && isMeasuredBall(o));
  const offsets = measured.filter((o) => o.timeMs >= candidate.startMs &&
    o.ballConfidence >= config.minimumBallConfidence).map(offset);
  if (offsets.length < 3 || Math.min(...offsets) > -0.2 || Math.max(...offsets) < 0.2) return null;
  // In profile a shoe can win the image classifier while both hands
  // stay on the other side. A group of distant patches by itself is
  // not a release or a reception, even when it persists across frames.
  if (Math.max(...offsets) - Math.min(...offsets) > 4) {
    for (const side of [-1, 1]) {
      const points = measured.filter(o => o.timeMs >= candidate.startMs &&
        o.ballConfidence >= config.minimumBallConfidence && offset(o) * side >= 0.2);
      if (points.length && points.every(o => isPatchDetector(o.ballDetectorId) && Math.abs(offset(o)) > 2 &&
          [o.leftWrist, o.rightWrist].every(w => (w.x - centerX(o)) * side < 0))) return null;
    }
  }
  // In a densely sampled handoff, one patch on a wrist followed by
  // motion on that side is not a second transfer. Require repeat
  // sightings on each side only when the detector had enough chances.
  if (offsets.length >= 10 && candidate.endMs - candidate.startMs >= 600) {
    const sightings = measured.filter((o) => o.timeMs >= candidate.startMs &&
      o.ballConfidence >= config.minimumBallConfidence &&
      (o.ballSource === "detected" || o.ballSource === "color")).map(offset);
    if (sightings.length >= 8 && (sightings.filter((x) => x < -0.2).length < 2 ||
        sightings.filter((x) => x > 0.2).length < 2)) return null;
  }
  const first = measured.find((o) => o.timeMs >= candidate.startMs)!;
  // Motion or a still patch on a walking player's shoe can cross the
  // centerline. Require a nearby wrist or independent release evidence.
  const weakRelease = (o: MotionObservation) => o.ballSource === "motion" ||
    (o.ballDetectorId === "ball-patch-v1" && o.floor && o.ball!.y >= o.floor.y);
  if (weakRelease(first) && first.ball!.y > Math.max(first.leftHip.y, first.rightHip.y)) {
    const sameSide = measured.filter(o => Math.abs(o.timeMs - first.timeMs) <= config.poseTransferConfirmationMs &&
      offset(first) * offset(o) > 0);
    if (sameSide.every(o => weakRelease(o) &&
        [o.leftWrist, o.rightWrist].every(w => distance(w, o.ball!) > stanceWidth(o)))) return null;
  }
  // A clip can start during a catch: the only visible wrist and the ball
  // move together across center, with no evidence of a releasing hand.
  if (!observations.some((o) => o.timeMs < first.timeMs - config.poseTransferConfirmationMs && isMeasuredBall(o))) {
    const start = measured.filter((o) => o.timeMs >= first.timeMs &&
      o.timeMs <= first.timeMs + config.poseTransferConfirmationMs);
    const releaseLeft = (first.leftKnee.x - first.rightKnee.x) * offset(first) > 0;
    const hasRelease = start.some((o) => {
      const hand = releaseLeft ? o.leftWrist : o.rightWrist;
      const other = releaseLeft ? o.rightWrist : o.leftWrist;
      return (hand.visibility ?? 1) >= config.minimumKeypointConfidence &&
        offset(first) * offset(o) > 0 && distance(o.ball!, hand) < distance(o.ball!, other);
    });
    if (!hasRelease) return null;
  }
  // A matching sleeve or knee can persist for several frames. When enough
  // independent measurements exist, a reference alone cannot prove a switch.
  if (offsets.length >= 5 && measured.some((o) => o.ballDetectorId === APPEARANCE_ID)) {
    const independent = measured.filter((o) => o.timeMs >= candidate.startMs - 150 &&
      o.ballDetectorId !== APPEARANCE_ID).map(offset);
    if (independent.length >= 4 && (Math.min(...independent) > -0.1 || Math.max(...independent) < 0.1)) return null;
  }
  if (candidate.releaseGeometry === "low-wrap") return candidate;
  // A slow two-handed carry can graze the estimated hip line. Require
  // clear downward travel in the central part of a long transfer, not a
  // later bounce after the player has already changed sides.
  const slow = candidate.endMs - candidate.startMs >= 1000;
  const low = (slow ? measured : window).some((o, index) => {
    if (!isMeasuredBall(o)) return false;
    const hip = Math.max(o.leftHip.y, o.rightHip.y);
    if (!slow) return o.ball!.y > hip;
    const thigh = Math.max(0, (o.leftKnee.y + o.rightKnee.y) / 2 - hip);
    const depth = o.ball!.y - 0.2 * thigh;
    // Lowering a held ball between the legs is not a finished dribble.
    return depth > hip && measured.slice(0, index).some((a) => a.ball!.y < depth) &&
      measured.slice(index + 1).some((b) => b.ball!.y < depth);
  });
  if (!low) return null;
  if (stance < 1 && projected < 1) {
    // In profile the hips can pass a stationary ball as the player walks by.
    // Require both descent and recovery before falling back to wrist depth.
    const height = measured.map((o) => o.ball!.y);
    const bounce = height.some((y, i) => y - Math.min(...height.slice(0, i)) >= 0.05 &&
      y - Math.min(...height.slice(i + 1)) >= 0.05);
    if (front < 0 || !bounce) return null;
    if (candidate.move === "behind-the-back" && rearReception(measured, candidate, config)) {
      return { ...candidate, evidence: [...candidate.evidence, "profile bounce with confirmed rear wrist reception"] };
    }
    return undefined;
  }
  // Perspective can widen the projected stance during a rear handoff. If the
  // metric knees are narrow, look for an actual low reach toward the middle.
  const narrow = stance < config.lateralBetweenLegsMinimumKneeSpreadHipWidths;
  const lowReach = window.filter((o) => [o.leftWrist, o.rightWrist].some((p) =>
    (p.visibility ?? 1) >= config.minimumKeypointConfidence && p.y >= Math.min(o.leftHip.y, o.rightHip.y) &&
    Math.abs(p.x - centerX(o)) < 0.45 * stanceWidth(o))).length / window.length;
  const open = projected >= config.lateralBetweenLegsStrongKneeSpreadHipWidths &&
    (!narrow || lowReach >= config.minimumLegCorridorControlRatio);
  // A brief change in stance at release can get diluted by setup
  // frames. Require both metric width and a low reach to use the
  // narrower time interval between the two hands.
  const spreadDuringTransfer = !open && stance >= config.lateralBetweenLegsStrongKneeSpreadHipWidths &&
    lowReach >= config.minimumLegCorridorControlRatio &&
    median(window.filter((o) => o.timeMs >= candidate.startMs && o.timeMs <= candidate.endMs)
      .map(projectedStance)) >= config.lateralBetweenLegsStrongKneeSpreadHipWidths;
  let move = candidate.move;
  // A sparse handoff uses an estimated start. A measured release just
  // before it may show the full width of a front crossover. Only extend
  // the span on the starting side, never establish a crossing this way.
  const release = measured.filter((o) => o.timeMs < candidate.startMs).at(-1);
  const span = release && release.ballConfidence >= config.minimumBallConfidence &&
    candidate.startMs - release.timeMs <= 100 && offset(release) * offsets[0] > 0
    ? [offset(release), ...offsets] : offsets;
  // A low reach through spread knees can span more than two shoulder
  // widths without swinging outside the legs. Require clear extra travel
  // relative to the stance before overriding a through-the-legs handoff.
  const requiredReach = candidate.move === "between-the-legs"
    ? Math.max(2.3, 1.5 * Math.max(projected, stance)) : 2.3;
  const frontReach = front < -0.85 && lowReach >= 0.6 &&
    projected < config.lateralBetweenLegsStrongKneeSpreadHipWidths &&
    Math.max(...span) - Math.min(...span) > requiredReach;
  // At low cadence the setup can dominate the median. For an unusually
  // wide pass, check both wrists at the actual crossing, not just release.
  const crossing = geometry.filter(({ sample: o }) => o.timeMs >= candidate.startMs && o.timeMs <= candidate.endMs &&
    Math.abs(o.timeMs - center) <= 150 && o.ballMeasured && isMeasuredBall(o) && o.ballConfidence >= config.minimumBallConfidence &&
    (o.leftWristWorld?.visibility ?? 0) >= config.minimumKeypointConfidence &&
    (o.rightWristWorld?.visibility ?? 0) >= config.minimumKeypointConfidence && Math.abs(offset(o)) <= 1);
  const wideFront = Math.min(...span) < -1.4 && Math.max(...span) > 1.4 &&
    crossing.filter(({ front: depth }) => depth < -1).length >= 2;
  // At reduced cadence the receiving hand can dominate the median. Look
  // for consecutive opposite-side measurements under both lowered hands.
  const lowCrossing = crossing.some(({ sample: b, front: depth }, i) => {
    if (!i) return false;
    const { sample: a, front: prior } = crossing[i - 1];
    return b.timeMs - a.timeMs <= 150 && offset(a) * offset(b) < 0 && Math.max(depth, prior) >= -1 &&
      [a, b].every(o => Math.abs(offset(o)) <= 0.5 &&
        [o.leftWrist, o.rightWrist].every(w => w.y >= Math.min(o.leftHip.y, o.rightHip.y) && w.y < o.ball!.y));
  });
  const lowPass = stance >= config.lateralBetweenLegsStrongKneeSpreadHipWidths && lowCrossing &&
    projected >= config.lateralBetweenLegsMinimumKneeSpreadHipWidths;
  if (lowPass && !wideFront) move = "between-the-legs";
  else if ((front < -1 || frontReach || wideFront) && projected < config.betweenLegsRecentExtremeKneeSpreadHipWidths) move = "crossover";
  else if (open || spreadDuringTransfer || stance >= config.betweenLegsVeryStrongKneeSpreadHipWidths) move = "between-the-legs";
  else if (narrow) move = "behind-the-back";
  // Knee spacing alone can shrink under foreshortening. A through-leg
  // release keeps the same visible wrist low and in front at midline.
  // A rear wrap normally leaves that wrist outside or hidden.
  const centralReach = (move === "behind-the-back" ||
    (move === "crossover" && candidate.move === "between-the-legs" && lowCrossing && !wideFront && front >= -1 &&
      crossing.some(({ sample }) => projectedStance(sample) >= config.lateralBetweenLegsStrongKneeSpreadHipWidths))) &&
    projected >= 0.9 * config.lateralBetweenLegsStrongKneeSpreadHipWidths &&
    stance >= 0.9 * config.lateralBetweenLegsStrongKneeSpreadHipWidths &&
    (["left", "right"] as const).some(side => {
      const reach = geometry.filter(({ sample: o, hip, width }) => {
        if (Math.abs(o.timeMs - center) > 250 || o.timeMs < candidate.startMs || o.timeMs > candidate.endMs) return false;
        const wrist = o[`${side}Wrist`], world = o[`${side}WristWorld`];
        if (!world || (wrist.visibility ?? 0) < 0.6 || (world.visibility ?? 0) < 0.6) return false;
        return wrist.y >= Math.min(o.leftHip.y, o.rightHip.y) && Math.abs(wrist.x - centerX(o)) <= stanceWidth(o) * 0.5 &&
          (world.z ?? 0) - hip < -0.7 * width;
      });
      return reach.some(({ sample: a }, i) => i > 0 && a.timeMs - reach[i - 1].sample.timeMs <= 150 &&
        [a, reach[i - 1].sample].some(o => o.ballMeasured && isMeasuredBall(o) && o.ballConfidence >= config.minimumBallConfidence));
    });
  if (centralReach) move = "between-the-legs";
  // A through-the-legs bounce can initially look like a crossover while
  // the receiving hand is still empty. Don't promote a rear-path estimate
  // on wrist depth alone if the far-side ball is still below both knees.
  if (move === "crossover" && candidate.move === "behind-the-back" &&
      !measured.some((o) => o.timeMs >= center && o.ballConfidence >= config.minimumBallConfidence &&
        offset(o) * offsets[0] < 0 && o.ball!.y <= Math.max(o.leftKnee.y, o.rightKnee.y))) return null;
  return { ...candidate, move, evidence: [...candidate.evidence,
    ...(wideFront && move === "crossover" ? ["wide pass with both wrists forward at the measured crossing"] : []),
    ...(lowPass && move === "between-the-legs" ? ["low measured crossing under both hands in a spread stance"] : []),
    ...(centralReach ? ["sustained low forward wrist reach at the center of a spread stance"] : []),
    ...(spreadDuringTransfer && move === "between-the-legs"
      ? ["low hand reach and wide knee spacing during the measured handoff"] : []),
    `median metric knee span ${stance.toFixed(2)}, rear wrist depth ${front.toFixed(2)} shoulder widths`] };
}

export function detectMoves(observations: MotionObservation[], config: MoveDetectionConfig = DEFAULT_MOVE_DETECTION_CONFIG): MoveDetection[] {
  const refinedTransfers = new Set<MoveDetection>();
  const candidates = detectMoveCandidates(observations, config).flatMap((candidate): MoveDetection[] => {
    if (!isLateralMove(candidate)) return [candidate];
    const refined = refineMetricTransfer(candidate, observations, config);
    if (refined === null) return [];
    if (refined) { refinedTransfers.add(refined); return [refined]; }
    if (candidate.move === "crossover") return [candidate];
    const window = observations.filter((observation) => observation.ball && observation.timeMs >= candidate.startMs &&
      observation.timeMs <= candidate.endMs);
    const worldDepths = window.flatMap((observation) => {
      if (!observation.leftWristWorld || !observation.rightWristWorld || !observation.leftHipWorld ||
        !observation.rightHipWorld || !observation.leftShoulderWorld || !observation.rightShoulderWorld) return [];
      const wrist = distance(observation.ball!, observation.leftWrist) <= distance(observation.ball!, observation.rightWrist)
        ? observation.leftWristWorld : observation.rightWristWorld;
      const hipDepth = ((observation.leftHipWorld.z ?? 0) + (observation.rightHipWorld.z ?? 0)) / 2;
      const shoulderWidth = Math.max(0.05, distance3d(observation.leftShoulderWorld, observation.rightShoulderWorld));
      return [((wrist.z ?? 0) - hipDepth) / shoulderWidth];
    });
    if (!worldDepths.length) return [candidate];
    const worldDepth = median(worldDepths);
    const shoulderDepthAsymmetries = window.flatMap((observation) => {
      if (!observation.leftShoulderWorld || !observation.rightShoulderWorld) return [];
      const shoulderWidth = Math.max(0.05, distance3d(observation.leftShoulderWorld, observation.rightShoulderWorld));
      return [Math.abs((observation.leftShoulderWorld.z ?? 0) - (observation.rightShoulderWorld.z ?? 0)) / shoulderWidth];
    });
    const hipDepthAsymmetries = window.flatMap((observation) => {
      if (!observation.leftHipWorld || !observation.rightHipWorld ||
        !observation.leftShoulderWorld || !observation.rightShoulderWorld) return [];
      const shoulderWidth = Math.max(0.05, distance3d(observation.leftShoulderWorld, observation.rightShoulderWorld));
      return [Math.abs((observation.leftHipWorld.z ?? 0) - (observation.rightHipWorld.z ?? 0)) / shoulderWidth];
    });
    candidate.evidence = [...candidate.evidence,
      `median controlling-wrist world depth ${worldDepth.toFixed(2)} shoulder widths`,
      ...(shoulderDepthAsymmetries.length
        ? [`median shoulder-depth asymmetry ${median(shoulderDepthAsymmetries).toFixed(2)} shoulder widths`] : []),
      ...(hipDepthAsymmetries.length
        ? [`median hip-depth asymmetry ${median(hipDepthAsymmetries).toFixed(2)} shoulder widths`] : [])];
    if (candidate.move === "behind-the-back") {
      return worldDepth >= config.behindBackFrontWorldDepthVetoShoulderWidths ? [candidate] : [];
    }
    const stance = median(window.map((observation) =>
      Math.abs(observation.leftKnee.x - observation.rightKnee.x) / stanceWidth(observation)));
    candidate.evidence = [...candidate.evidence,
      `metric-pose median stance ${stance.toFixed(2)} shoulder widths`];
    if (worldDepth >= config.betweenLegsFrontWorldDepthVetoShoulderWidths ||
      stance >= config.betweenLegsFrontWorldDepthOverrideStanceShoulderWidths) return [candidate];
    // A lateral transfer does not disappear merely because metric pose proves
    // it occurred in front of the hips. Preserve the event as the generic
    // front-body class instead of turning a correct crossover into a false
    // negative after rejecting the more specific BTL interpretation.
    return [{ ...candidate, move: "crossover",
      evidence: [...candidate.evidence, "front-of-body metric depth reclassified the transfer as a crossover"] }];
  });
  // A conventional crossing can end at the bounce, before the far
  // wrist reappears. Do not count the later confirmation as a second pass.
  const distinct = candidates.filter((m) => m.releaseGeometry !== "profile-bounce" ||
    !candidates.some((other) => other.move === m.move && other.releaseGeometry !== "profile-bounce" &&
      other.confidence >= config.minimumBehindBackConfidence &&
      Math.min(m.endMs, other.endMs) - Math.max(m.startMs, other.startMs) >=
        Math.min(m.endMs - m.startMs, other.endMs - other.startMs) / 3));
  return resolveMoveDetections(distinct).map((candidate): MoveDetection => {
    if (candidate.move !== "behind-the-back" || refinedTransfers.has(candidate)) return candidate;
    const window = observations.filter((observation) => observation.ball && observation.timeMs >= candidate.startMs &&
      observation.timeMs <= candidate.endMs);
    if (!window.length) return candidate;
    const crossing = window.reduce((nearest, observation) => Math.abs(observation.ball!.x - centerX(observation)) <
      Math.abs(nearest.ball!.x - centerX(nearest)) ? observation : nearest);
    // Restrict this refinement to the new metric-pose contract so historical
    // image-only exports retain their exact behavior.
    if (!crossing.leftShoulderWorld || !crossing.rightShoulderWorld) return candidate;
    const crossingStance = Math.abs(crossing.leftKnee.x - crossing.rightKnee.x) / stanceWidth(crossing);
    const imageHipWidth = Math.max(0.025, distance(crossing.leftHip, crossing.rightHip));
    const crossingBelowHips = crossing.ball!.y > Math.max(crossing.leftHip.y, crossing.rightHip.y) +
      imageHipWidth * config.legRegionHipMargin;
    return crossingBelowHips && crossingStance >= config.betweenLegsCrossingRelabelStanceShoulderWidths
      ? { ...candidate, move: "between-the-legs",
        evidence: [...candidate.evidence, `metric-pose crossing stance reached ${crossingStance.toFixed(2)} shoulder widths`] }
      : candidate;
  }).filter((candidate) => candidate.move !== "behind-the-back" ||
    candidate.confidence >= config.minimumBehindBackConfidence);
}

export function summarizeAnalysis(observations: MotionObservation[], moves = detectMoves(observations)): AnalysisSummary {
  const count = observations.length;
  const detected = observations.filter((o) => o.ball && (o.ballMeasured ?? (o.ballSource !== "interpolated" && o.ballSource !== "missing"))).length;
  return {
    observations: count,
    poseCoverage: count ? observations.filter((o) => o.poseConfidence >= 0.35).length / count : 0,
    ballCoverage: count ? observations.filter((o) => o.ball).length / count : 0,
    detectedBallCoverage: count ? detected / count : 0,
    interpolatedBallFrames: observations.filter((o) => o.ballSource === "interpolated").length,
    moves,
  };
}

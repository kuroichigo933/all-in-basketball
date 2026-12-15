import type { AnalysisSummary, MotionObservation, MoveDetection, Point } from "./types.ts";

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

function centerlineCrossing(window: MotionObservation[], width: number) {
  const relative = window.map((observation) => (observation.ball!.x - centerX(observation)) / width);
  for (let index = 0; index < window.length - 1; index += 1) {
    if (Math.sign(relative[index]) === Math.sign(relative[index + 1])) continue;
    const denominator = relative[index + 1] - relative[index];
    if (denominator === 0) continue;
    const ratio = clamp(-relative[index] / denominator);
    const a = window[index]; const b = window[index + 1];
    return {
      ball: interpolatePoint(a.ball!, b.ball!, ratio),
      leftHip: interpolatePoint(a.leftHip, b.leftHip, ratio), rightHip: interpolatePoint(a.rightHip, b.rightHip, ratio),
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
    let startIndex = crossingIndex; let startMagnitude = Math.abs(beforeOffset);
    for (let index = crossingIndex; index >= 0 && beforeCrossing.timeMs - usable[index].timeMs <= halfWindowMs; index -= 1) {
      const offset = usable[index].ball!.x - centerX(usable[index]); const side = Math.sign(offset);
      if (side && side !== beforeSide) break;
      if (side === beforeSide && isMeasuredBall(usable[index]) && Math.abs(offset) >= startMagnitude) { startIndex = index; startMagnitude = Math.abs(offset); }
    }
    let endIndex = crossingIndex + 1; let endMagnitude = Math.abs(afterOffset);
    for (let index = crossingIndex + 1; index < usable.length && usable[index].timeMs - afterCrossing.timeMs <= halfWindowMs; index += 1) {
      const offset = usable[index].ball!.x - centerX(usable[index]); const side = Math.sign(offset);
      if (side && side !== afterSide) break;
      if (side === afterSide && isMeasuredBall(usable[index]) && Math.abs(offset) >= endMagnitude) { endIndex = index; endMagnitude = Math.abs(offset); }
    }
    const window = usable.slice(startIndex, endIndex + 1);
    const a = usable[startIndex]; const c = usable[endIndex];
    if (c.timeMs - a.timeMs < config.minimumLateralDurationMs || c.timeMs - a.timeMs > config.lateralWindowMs ||
      hasLargeObservationGap(window, config.maximumObservationGapMs)) continue;
    if (!isMeasuredBall(a) || !isMeasuredBall(c)) continue;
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
    const previousObservation = usable[index - 1]; const previousFrameHand = controllingHands[index - 1];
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

  return found.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs || b.confidence - a.confidence);
}

/** Use a short sequence of metric landmarks instead of a single projected
 * knee span, which varies sharply with camera aspect and body rotation. */
function refineMetricTransfer(candidate: MoveDetection, observations: MotionObservation[], config: MoveDetectionConfig) {
  const center = eventCenterMs(candidate);
  const window = observations.filter((o) => Math.abs(o.timeMs - center) <= 500 &&
    o.poseConfidence >= config.minimumPoseConfidence);
  const geometry = window.flatMap((o) => {
    if (!o.leftShoulderWorld || !o.rightShoulderWorld || !o.leftHipWorld || !o.rightHipWorld ||
        !o.leftWristWorld || !o.rightWristWorld || !o.leftKneeWorld || !o.rightKneeWorld) return [];
    const width = distance3d(o.leftShoulderWorld, o.rightShoulderWorld);
    if (width < 0.1 || Math.min(o.leftKneeWorld.visibility ?? 1, o.rightKneeWorld.visibility ?? 1) < config.minimumKeypointConfidence) return [];
    const hip = ((o.leftHipWorld.z ?? 0) + (o.rightHipWorld.z ?? 0)) / 2;
    return [{ stance: distance3d(o.leftKneeWorld, o.rightKneeWorld) / width,
      front: (Math.max(o.leftWristWorld.z ?? 0, o.rightWristWorld.z ?? 0) - hip) / width }];
  });
  if (geometry.length < 4) return undefined;
  const projected = median(window.map((o) => Math.abs(o.leftKnee.x - o.rightKnee.x) / stanceWidth(o)));
  const stance = median(geometry.map((g) => g.stance));
  const front = median(geometry.map((g) => g.front));
  const offsets = window.filter((o) => isMeasuredBall(o) && o.ballConfidence >= config.minimumBallConfidence)
    .map((o) => (o.ball!.x - centerX(o)) / stanceWidth(o));
  if (offsets.length < 3 || Math.min(...offsets) > -0.2 || Math.max(...offsets) < 0.2) return null;
  const low = window.some((o) => isMeasuredBall(o) && o.ball!.y > Math.max(o.leftHip.y, o.rightHip.y));
  if (!low) return null;
  if (stance < 1 && projected < 1) return front < 0 ? null : undefined;
  let move = candidate.move;
  if (front < -1 && projected < config.betweenLegsRecentExtremeKneeSpreadHipWidths) move = "crossover";
  else if (projected >= config.lateralBetweenLegsStrongKneeSpreadHipWidths || stance >= config.betweenLegsVeryStrongKneeSpreadHipWidths) move = "between-the-legs";
  else if (stance < config.lateralBetweenLegsMinimumKneeSpreadHipWidths) move = "behind-the-back";
  return { ...candidate, move, evidence: [...candidate.evidence,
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
  return resolveMoveDetections(candidates).map((candidate): MoveDetection => {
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

import { matchBallTexture } from "./ballTexture.ts";
import { detectBallPatches } from "./ballPatches.ts";
import type { BallAppearance } from "./ballAppearance.ts";
import type { BallMeasurement } from "./onlineBallTracker.ts";
import type { MotionObservation } from "./types.ts";

export type PreviewSample = { timeMs: number; ball: MotionObservation["ball"] };

/** A display-only match on the actual video element; never feeds the
 * sampled marker, motion history, ball detector or session export. */
export function alignDisplayMarker(reference: BallAppearance, frame: MotionObservation, pixels: Uint8ClampedArray,
  width: number, height: number, ageMs: number, previous?: Uint8ClampedArray | null) {
  const { ball, ballMeasurementSize: size } = frame;
  if (!frame.playerDetected || !frame.ballMeasured || !ball || !size || size < 0.03 ||
      ageMs < 0 || ageMs > 130 || pixels.length !== width * height * 4) return;
  const diameter = size * Math.sqrt(width * height);
  const pad = Math.min(100, 3.5 * diameter);
  let match = reference.displayMatch(pixels, width, height, frame.timeMs + ageMs, {
    left: ball.x - pad / width, right: ball.x + pad / width,
    top: ball.y - pad / height, bottom: ball.y + pad / height,
  }, ball);
  if ((!match || match.confidence < 0.18) && previous?.length === pixels.length &&
      diameter >= 16) {
    const neutral = reference.canUseTemporalPatches(frame.timeMs);
    if (!neutral && !(frame.ballSource === "detected" && frame.ballConfidence >= 0.9)) return;
    const texture = matchBallTexture(previous, pixels, width, height, ball, diameter);
    if (texture && texture.confidence >= 0.4) {
      match = { ...texture, source: "motion", apparentSize: size, detectorId: "display-texture" };
    } else {
      if (!neutral) return;
      const patch = detectBallPatches(pixels, width, height, frame, ball, previous)[0];
      if (!patch || patch.confidence < 0.9) return;
      match = patch;
    }
  }
  if (!match?.apparentSize || match.confidence < 0.18 || Math.abs(match.apparentSize / size - 1) > 0.55) return;
  if (Math.hypot((match.point.x - ball.x) * width, (match.point.y - ball.y) * height) > diameter * 2.4) return;
  return match;
}

// At a low bounce both classifiers may weaken as the ball passes a leg.
// A matched pair is a single tentative reading, not independent evidence
// for acquisition. Keep the lower confidence for the next-pose check.
export function lowBounceMarker(frame: MotionObservation, width: number, height: number,
  temporal?: BallMeasurement, still?: BallMeasurement) {
  const { ball, ballMeasurementSize, floor } = frame;
  if (!ball || !ballMeasurementSize || !frame.ballMeasured || frame.ballSource !== "detected" ||
      frame.ballConfidence < 0.8 || !floor || ball.y <= Math.max(frame.leftKnee.y, frame.rightKnee.y) ||
      temporal?.detectorId !== "ball-temporal-v1" || still?.detectorId !== "ball-patch-v1" ||
      !temporal.apparentSize || !still.apparentSize) return;
  const diameter = ballMeasurementSize * Math.sqrt(width * height);
  const confidence = Math.min(temporal.confidence, still.confidence);
  const gap = (floor.y - ball.y) * height;
  if (diameter < 20 || gap < 0 || gap > diameter * 1.2 || confidence < 0.68 ||
      Math.hypot((temporal.point.x - still.point.x) * width, (temporal.point.y - still.point.y) * height) > diameter * 0.35) return;
  for (const { point, apparentSize } of [temporal, still]) {
    if (!apparentSize || Math.abs(apparentSize / ballMeasurementSize - 1) > 0.3 ||
        point.y > floor.y || point.y <= Math.min(frame.leftKnee.y, frame.rightKnee.y) ||
        Math.hypot((point.x - ball.x) * width, (point.y - ball.y) * height) > diameter) return;
  }
  return { ...temporal, confidence };
}

// At floor contact both two-frame grids can be uncertain. Require a real
// descent endpoint and agreement on the current image. Unlike the full
// pass this search stays within one span of the previous measurement.
export function confirmBounceMarker(frame: MotionObservation, width: number, height: number,
  temporal: BallMeasurement, triplet?: BallMeasurement) {
  const { ball, floor, ballMeasurementSize } = frame;
  if (!ball || !floor || !frame.ballMeasured || frame.ballSource !== "detected" || frame.ballConfidence < 0.4 ||
      !ballMeasurementSize || temporal.detectorId !== "ball-temporal-v1" || temporal.confidence < 0.3 ||
      triplet?.detectorId !== "ball-triplet-v1" || triplet.confidence < 0.995 || !triplet.apparentSize ||
      Math.abs(triplet.apparentSize / ballMeasurementSize - 1) > 0.32) return;
  const size = ballMeasurementSize * Math.sqrt(width * height);
  const knee = Math.max(frame.leftKnee.y, frame.rightKnee.y);
  const distance = (p: typeof ball) => Math.hypot((p.x - triplet.point.x) * width, (p.y - triplet.point.y) * height);
  if (size < 20 || ball.y <= knee || triplet.point.y <= knee || (floor.y - ball.y) * height > size * 1.2 ||
      Math.max(ball.y, triplet.point.y) > floor.y || distance(ball) > size ||
      distance(temporal.point) > size * 0.5) return;
  return { ...triplet, confidence: Math.min(temporal.confidence, 0.85) };
}

// The full pass can take most of an inference interval. Refresh only the
// marker using recent ball appearance. These points never train the reference
// or create poses. They require a second measured pose to refine a crossing.
export function refreshBallMarker(reference: BallAppearance, observation: MotionObservation,
  pixels: Uint8ClampedArray, width: number, height: number, timeMs: number, prior?: Uint8ClampedArray | null,
  older?: Uint8ClampedArray | null) {
  const dt = timeMs - observation.timeMs;
  const previous = observation.ball;
  if (!previous || !observation.ballMeasured || !observation.playerDetected || dt < 20 || dt > 100) return null;
  const { candidates: [match], likelyHidden } = reference.recover(pixels, width, height, timeMs, [], {
    left: previous.x - 0.26, right: previous.x + 0.26, top: previous.y - 0.23, bottom: previous.y + 0.23,
  }, previous);
  // Do not chase a wrist after a distinctive disk has disappeared.
  // For neutral balls or a cold appearance reference, search only near
  // a fresh measurement. A patch can refine the trail after verification,
  // but must stay below the lateral motion veto threshold (0.25).
  if (likelyHidden) return null;
  let candidate = match;
  if (!candidate || candidate.confidence < 0.16) {
    if (dt > 60 || !observation.ballMeasurementSize) return null;
    const temporal = prior && reference.canUseTemporalPatches(timeMs)
      ? detectBallPatches(pixels, width, height, observation, previous, prior)[0] : undefined;
    const best = temporal && temporal.confidence >= 0.85 ? temporal :
      detectBallPatches(pixels, width, height, observation, previous)[0];
    let patch = best?.confidence >= 0.85 ? best : lowBounceMarker(observation, width, height, temporal, best);
    if (!patch && temporal && prior && older?.length === pixels.length && dt <= 45 && observation.floor &&
        previous.y > Math.max(observation.leftKnee.y, observation.rightKnee.y)) {
      const triplet = detectBallPatches(pixels, width, height, observation, previous, prior, older)[0];
      patch = confirmBounceMarker(observation, width, height, temporal, triplet);
    }
    if (!patch) return null;
    candidate = { ...patch, confidence: patch.confidence * 0.24 };
  }
  if (!candidate.apparentSize) return null;
  const diameter = candidate.apparentSize * Math.sqrt(width * height);
  const dx = Math.abs(candidate.point.x - previous.x) * width;
  const dy = Math.abs(candidate.point.y - previous.y) * height;
  if (dx > diameter * (0.5 + dt / 39) || dy > diameter * (0.6 + dt / 25)) return null;
  return candidate;
}

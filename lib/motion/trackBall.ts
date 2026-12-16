import { isPatchDetector } from "./patchDetector.ts";
import type { MotionObservation, Point } from "./types.ts";

export type BallTrackingOptions = {
  maxGapMs?: number;
  maxNormalizedSpeedPerSecond?: number;
  confidenceDecay?: number;
};

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

// Acquisition is delayed by one frame. A real release may already be
// underway then. Recover only an actual first-frame model box that moves
// with the same visible hand into a second, independently measured sighting.
function confirmedRelease(first: MotionObservation, next: MotionObservation) {
  const box = next.acquisitionBox;
  if (!box || first.ball || first.ballLikelyHidden || !first.playerDetected || !next.playerDetected ||
      first.timeMs !== box.timeMs || next.timeMs - first.timeMs > 150 || next.timeMs <= first.timeMs ||
      !next.ballMeasured || !next.ball || next.ballSource !== "detected" || next.ballConfidence < 0.4 ||
      !next.ballMeasurementSize || next.ballMeasurementSize < box.size * 0.5 || next.ballMeasurementSize > box.size * 2 ||
      isPatchDetector(box.detectorId) || next.ball.y <= box.point.y || distance(next.ball, box.point) > box.size * 2) return;
  const ball = next.ball;
  const hand = (["leftWrist", "rightWrist"] as const).some(key => {
    const a = first[key], b = next[key];
    return a && b && (a.visibility ?? 1) >= 0.5 && (b.visibility ?? 1) >= 0.5 &&
      distance(a, box.point) <= box.size && distance(b, ball) <= box.size &&
      b.y > a.y && Math.abs((b.y - a.y) - (ball.y - box.point.y)) < box.size * 0.5;
  });
  if (hand) return { ...first, ball: box.point, ballSource: "detected" as const, ballMeasured: true,
    ballConfidence: box.confidence, ballMeasurement: box.point, ballMeasurementSize: box.size, ballDetectorId: box.detectorId };
}

/**
 * Fills only short gaps bounded by real detections. This deliberately avoids
 * extrapolation: an unbounded missing ball remains missing instead of becoming
 * a confident-looking guess.
 */
export function trackBallContinuity(
  observations: MotionObservation[],
  options: BallTrackingOptions = {},
): MotionObservation[] {
  const maxGapMs = options.maxGapMs ?? 300;
  const maxSpeed = options.maxNormalizedSpeedPerSecond ?? 4;
  const confidenceDecay = options.confidenceDecay ?? 0.7;
  const tracked: MotionObservation[] = observations.map((observation) => ({
    ...observation,
    ballSource: observation.ball ? (observation.ballSource ?? "detected") : "missing",
  }));

  for (let i = 1; i < tracked.length; i++) {
    if (!tracked[i].acquisitionBox) continue;
    const release = confirmedRelease(tracked[i - 1], tracked[i]);
    if (release) tracked[i - 1] = release;
  }

  const discard = (i: number) => {
    tracked[i] = { ...tracked[i], ball: null, ballSource: "missing", ballMeasured: false, ballConfidence: 0,
      ballMeasurement: undefined, ballMeasurementSize: undefined, ballDetectorId: undefined };
  };

  // A patch on the other wrist can persist for two or three frames.
  // Discard a short out-and-back only when measured endpoints agree
  // and the entire excursion comes from patches, not an object box.
  for (let start = 1; start + 2 < tracked.length; start++) {
    const before = tracked[start - 1];
    if (!isPatchDetector(tracked[start].ballDetectorId) || !before.ballMeasured || !before.ball) continue;
    const origin = before.ball;
    for (let end = start; end <= start + 2 && end + 1 < tracked.length; end++) {
      const current = tracked[end], after = tracked[end + 1];
      if (!current.ballMeasured || !current.ball || !isPatchDetector(current.ballDetectorId)) break;
      if (end === start || !after.ballMeasured || !after.ball) continue;
      const elapsed = after.timeMs - before.timeMs;
      if (elapsed <= 0 || elapsed > Math.min(300, maxGapMs) || distance(origin, after.ball) > maxSpeed * elapsed / 1000) continue;
      const direction = Math.sign(current.ball.x - origin.x);
      const edge = direction > 0 ? Math.max(origin.x, after.ball.x) : Math.min(origin.x, after.ball.x);
      // Two weak still patches stuck to the same knee can generate a
      // second switch while the real catch continues away from center.
      const kneeLock = end === start + 1 && elapsed <= 250 && after.ballConfidence >= 0.9 &&
        before.ballConfidence >= 0.8 && (["leftKnee", "rightKnee"] as const).some(key =>
          [tracked[start], current].every(o => o.ballDetectorId === "ball-patch-v1" &&
            o.ballConfidence < 0.8 && o.ballMeasurementSize && (o[key].visibility ?? 1) >= 0.6 &&
            distance(o.ball!, o[key]) < o.ballMeasurementSize * 0.3));
      const gap = Math.max(0.08, (kneeLock ? 1.5 : 2) * Math.abs(origin.x - after.ball.x));
      if (!tracked.slice(start, end + 1).every((o) => (o.ball!.x - edge) * direction > gap)) continue;
      for (let k = start; k <= end; k++) discard(k);
      start = end;
      break;
    }
  }

  // During a transfer the radial search can stay on the releasing knee
  // for two frames. Require continued travel on both sides of that pair,
  // with a measured catch: a single away-and-back move is not enough.
  for (let i = 2; i + 2 < tracked.length; i++) {
    const first = tracked[i], second = tracked[i + 1];
    if (first.ballDetectorId !== "radial-appearance-v1" || second.ballDetectorId !== "radial-appearance-v1" ||
        !first.leftShoulder || !first.rightShoulder) continue;
    const release = tracked[i - 2], before = tracked[i - 1], after = tracked[i + 2];
    const elapsed = after.timeMs - before.timeMs;
    if (elapsed <= 0 || elapsed > Math.min(250, maxGapMs) || before.timeMs - release.timeMs > 120 ||
        ![release, before, after].every((o) => o.ballMeasured && (o.ballSource === "detected" || o.ballSource === "color")) ||
        !first.ballMeasured || !second.ballMeasured || !release.ball || !before.ball || !first.ball || !second.ball || !after.ball ||
        distance(before.ball, after.ball) > maxSpeed * elapsed / 1000) continue;
    const span = Math.max(0.05, Math.abs(first.leftShoulder.x - first.rightShoulder.x));
    const direction = Math.sign(after.ball.x - before.ball.x);
    if ((before.ball.x - release.ball.x) * direction > 0.25 * span &&
        (after.ball.x - before.ball.x) * direction > 0.5 * span &&
        (before.ball.x - first.ball.x) * direction > 0.5 * span &&
        (before.ball.x - second.ball.x) * direction > 0.5 * span) {
      discard(i);
      discard(i + 1);
    }
  }

  // A knee or moving limb can briefly win even a learned box. Only reject
  // isolated horizontal reversals bounded by two actual measurements. This
  // uses one later sample already in the rolling window, never a future frame
  // for the current marker, and leaves vertical bounces and raw exports alone.
  for (let i = 1; i + 1 < tracked.length; i++) {
    const before = tracked[i - 1], current = tracked[i], after = tracked[i + 1];
    if (!current.leftShoulder || !current.rightShoulder ||
        !before.ballMeasured || !current.ballMeasured || !after.ballMeasured ||
        !before.ball || !current.ball || !after.ball) continue;
    const elapsed = after.timeMs - before.timeMs;
    if (elapsed <= 0 || elapsed > Math.min(maxGapMs, 260) ||
        distance(before.ball, after.ball) > maxSpeed * elapsed / 1000) continue;
    const span = Math.max(0.05, Math.abs(current.leftShoulder.x - current.rightShoulder.x));
    const incoming = current.ball.x - before.ball.x;
    const outgoing = after.ball.x - current.ball.x;
    if (incoming * outgoing >= 0 || Math.min(Math.abs(incoming), Math.abs(outgoing)) < 0.55 * span) continue;
    // In a two-step zigzag through a handoff, keep the initial movement
    // toward the receiving hand and discard the smaller step back.
    // At the bottom of a stationary dribble the radial detector may
    // find the opposite shoe. A motion-only point between two aligned
    // model/appearance sightings is not the start of a hand change.
    const isolatedMotion = current.ballSource === "motion" &&
      (before.ballSource === "detected" || before.ballSource === "color") &&
      (after.ballSource === "detected" || after.ballSource === "color") &&
      Math.abs(after.ball.x - before.ball.x) <= 0.2 * span;
    if (!isolatedMotion && Math.abs(incoming) > Math.abs(outgoing) && Math.abs(outgoing) < 0.9 * span) continue;
    discard(i);
  }

  let previousDetected = -1;
  for (let index = 0; index < tracked.length; index += 1) {
    const observation = tracked[index];
    const isMeasured = observation.ball && observation.ballSource !== "interpolated" && observation.ballSource !== "missing";
    if (!isMeasured) continue;
    if (previousDetected >= 0 && index - previousDetected > 1) {
      const before = tracked[previousDetected];
      const after = tracked[index];
      const elapsedMs = after.timeMs - before.timeMs;
      const speed = distance(before.ball!, after.ball!) / (elapsedMs / 1000);

      if (elapsedMs <= maxGapMs && elapsedMs > 0 && speed <= maxSpeed) {
        for (let gapIndex = previousDetected + 1; gapIndex < index; gapIndex += 1) {
          const ratio = (tracked[gapIndex].timeMs - before.timeMs) / elapsedMs;
          tracked[gapIndex] = {
            ...tracked[gapIndex],
            ball: {
              x: before.ball!.x + (after.ball!.x - before.ball!.x) * ratio,
              y: before.ball!.y + (after.ball!.y - before.ball!.y) * ratio,
            },
            ballConfidence: Math.min(before.ballConfidence, after.ballConfidence) * confidenceDecay,
            ballSource: "interpolated",
            ballMeasured: false,
          };
        }
      }
    }
    previousDetected = index;
  }
  return tracked;
}

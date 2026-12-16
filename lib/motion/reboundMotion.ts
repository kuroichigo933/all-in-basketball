import type { BallMeasurement, OnlineBallTrack } from "./onlineBallTracker.ts";
import type { MotionObservation, Point } from "./types.ts";
import { isTemporalPatch } from "./patchDetector.ts";

type Descent = { point: Point; timeMs: number };
type Rebound = Descent & { size: number; dx: number; interval: number; aspectScale: number };

/** The ball can disappear behind a leg immediately after the bounce.
 * Keep the incoming lateral direction even if the first radial match
 * jumps to the other leg. This is an association hint, not a position. */
export class ReboundMotion {
  private previous?: Descent & { size: number };
  private bounce?: Rebound;
  private rising?: Point;

  reset() {
    this.previous = this.bounce = undefined;
    this.rising = undefined;
  }

  observe(timeMs: number, track: OnlineBallTrack | null, kneeY: number, floor?: MotionObservation["floor"]) {
    const before = this.previous;
    this.previous = undefined;
    this.rising = this.bounce && before?.timeMs === this.bounce.timeMs && track && !track.predicted &&
      track.source === "motion" && !track.detectorId && track.point.y < before.point.y &&
      (track.point.x - before.point.x) * this.bounce.dx > 0 ? { ...track.point } : undefined;
    if (!track || track.predicted || track.source !== "detected" || track.detectorId === "ball-patch-v1" ||
        !track.apparentSize || track.apparentSize < 0.045 || track.apparentSize > 0.14 || track.confidence < 0.4) return;

    // A new reliable measurement supersedes any prior bounce. Weaker
    // observations can neither create nor extend a trajectory.
    this.bounce = undefined;
    const { point, apparentSize: size } = track;
    this.previous = { point: { ...point }, timeMs, size };
    if (!before || !floor || !(floor.aspect > 0)) return;
    const interval = timeMs - before.timeMs;
    const dx = point.x - before.point.x;
    const aspectScale = Math.sqrt(floor.aspect);
    if (interval >= 20 && interval <= 110 && point.y > kneeY && point.y <= floor.y &&
        floor.y - point.y < size * aspectScale * 0.7 && point.y - before.point.y > size * 0.2 &&
        Math.abs(dx) > size * 0.3 && Math.abs(dx) < size * 0.8 / aspectScale) {
      this.bounce = { ...this.previous, size, dx, interval, aspectScale };
    }
  }

  /** Only the first return after a measured floor contact. A marker
   * between poses can corroborate an earlier-than-projected rising edge. */
  private earlyRise(timeMs: number, items: readonly BallMeasurement[], marker?: MotionObservation["intermediateBall"]) {
    const b = this.bounce;
    if (!b || b.timeMs !== this.previous?.timeMs || !marker || marker.confidence < 0.2 ||
        marker.timeMs <= b.timeMs || marker.timeMs >= timeMs || marker.point.y >= b.point.y ||
        Math.abs(marker.point.x - b.point.x) >= b.size * 0.5 || items.some(m => m.source !== "motion")) return;
    return items.find(m => !m.detectorId && m.confidence > 0.25 && m.apparentSize &&
      m.apparentSize >= b.size * 0.35 && m.apparentSize <= b.size * 1.25 &&
      (m.point.x - b.point.x) * b.dx > 0 && m.point.y < marker.point.y &&
      Math.hypot(m.point.x - marker.point.x, m.point.y - marker.point.y) < b.size * 0.7);
  }

  // Immediately after a measured rising edge, a static patch centered
  // on a hip can be shorts. Let any credible independent sighting win.
  occluded(timeMs: number, items: readonly BallMeasurement[], hips: readonly Point[], aspect: number) {
    const rise = this.rising, b = this.bounce;
    if (!rise || !b || timeMs - b.timeMs > Math.min(180, 2.6 * b.interval)) return false;
    const patch = items.find(m => m.detectorId === "ball-patch-v1");
    if (!patch) {
      // Frame differencing can leave a fading disk where the ball
      // bounced. Do not reverse a rise back to the same floor contact.
      const returning = items.some(m => m.source === "motion" && !m.detectorId && m.confidence < 0.2 &&
        (m.identityConfidence ?? 0) > 0.5 && m.point.y - rise.y > b.size * 0.35 &&
        Math.hypot(m.point.x - b.point.x, m.point.y - b.point.y) < b.size * 0.4);
      return returning && !items.some(m => m.source === "color" ||
        (m.source === "detected" && ((m.apparentSize ?? 1) > b.size * 0.4 || m.confidence > 0.2 ||
          (m.identityConfidence ?? 1) > 0.1)) ||
        (m.source === "motion" && !m.detectorId && m.confidence > 0.22 &&
          (m.point.x - rise.x) * b.dx > 0 && m.point.y < rise.y));
    }
    const size = patch.apparentSize;
    if (!size || size <= 0.04 || patch.confidence >= 0.95 ||
        !hips.some(h => Math.hypot((h.x - patch.point.x) * aspect, h.y - patch.point.y) <
          0.22 * size * Math.sqrt(aspect))) return false;
    return !items.some(m => m !== patch && (m.source === "color" ||
      (m.source === "detected" && (isTemporalPatch(m.detectorId) || (m.apparentSize ?? 1) > size * 0.4 ||
        m.confidence > 0.2 || (m.identityConfidence ?? 1) > 0.1)) ||
      (m.source === "motion" && !m.detectorId && (m.apparentSize ?? 0) >= size * 0.55 && m.confidence >= 0.25)));
  }

  /** Two near-floor readings can straddle the bounce even if the full
   * passes missed the descent. Require a unique measured rising edge. */
  fromContact(timeMs: number, items: readonly BallMeasurement[], marker?: MotionObservation["intermediateBall"],
    floor?: MotionObservation["floor"]) {
    if (!this.previous || !floor || !(floor.aspect > 0) || !marker || marker.confidence < 0.2 ||
        items.some(m => m.source !== "motion")) return;
    const { point: start, timeMs: last, size } = this.previous;
    const mid = marker.point, elapsed = timeMs - last, dt = marker.timeMs - last;
    const diameter = size * Math.sqrt(floor.aspect), dx = mid.x - start.x;
    const lateral = Math.abs(dx) * floor.aspect;
    if (elapsed > 110 || dt < 20 || dt >= elapsed || lateral < diameter * 0.2 || lateral > diameter * 0.85 ||
        Math.abs(mid.y - start.y) > diameter * 0.35 || Math.min(mid.y, start.y) < floor.y - diameter ||
        Math.max(mid.y, start.y) > floor.y) return;
    const expectedX = start.x + dx * elapsed / dt;
    const edges = items.filter(m => !m.detectorId && m.confidence > 0.25 && m.apparentSize &&
      m.apparentSize > size * 0.33 && m.apparentSize < size * 1.25 && (m.point.x - mid.x) * dx > 0 &&
      Math.abs(m.point.x - expectedX) * floor.aspect < diameter * 0.45 &&
      m.point.y < mid.y - diameter * 0.2 && m.point.y > mid.y - diameter);
    if (edges.length === 1) return edges[0];
  }

  match(timeMs: number, items: readonly BallMeasurement[], marker?: MotionObservation["intermediateBall"]) {
    if (!this.bounce) return;
    const { point, timeMs: start, size, dx, interval, aspectScale } = this.bounce;
    const elapsed = timeMs - start;
    const steps = elapsed / interval;
    if (elapsed <= 0 || elapsed > 180 || steps > 2.6) return;
    if (items.some(m => m.source === "color" || (m.source === "detected" &&
        (m.detectorId !== "ball-patch-v1" || (m.identityConfidence ?? 1) >= 0.8)))) return;

    const projectedX = point.x + dx * steps;
    // Only a fresh moving component on the rising side can win. Never
    // emit the projected point, or use a radial edge as motion evidence.
    const rise = size * (steps > 1.5 ? 2 : 1);
    let best: BallMeasurement | undefined;
    let error = size * 0.45;
    for (const m of items) {
      if (m.source !== "motion" || m.detectorId || m.confidence <= 0.25 || !m.apparentSize ||
          m.apparentSize <= size * 0.33 || m.apparentSize >= size * 1.25 ||
          m.point.y >= point.y || m.point.y <= point.y - rise) continue;
      const distance = Math.abs(m.point.x - projectedX);
      if (distance < error) { best = m; error = distance; }
    }
    if (best) return best;
    const early = this.earlyRise(timeMs, items, marker);
    if (early) return early;
    // The first return may travel less far than the incoming ball.
    // If a radial edge reverses the transfer at floor height, look for
    // a single fresh rising component on the outgoing side instead.
    if (this.previous?.timeMs === start && !marker && items.every(m => m.source === "motion") &&
        items.some(m => m.detectorId === "radial-appearance-v1" && (m.identityConfidence ?? 0) > 0.5 &&
          (m.point.x - point.x) * dx < 0 && Math.abs(m.point.y - point.y) < size * 0.25)) {
      const edges = items.filter(m => !m.detectorId && m.confidence > 0.3 && m.apparentSize &&
        m.apparentSize > size * 0.4 && m.apparentSize < size && (m.point.x - point.x) * dx > 0 &&
        Math.abs(m.point.x - point.x) <= Math.abs(dx) && point.y - m.point.y > size * 0.3 &&
        point.y - m.point.y < size);
      if (edges.length === 1) return edges[0];
    }
    // On the second return sample a still patch may sit on the knee.
    // Confirm lateral travel in pixel units and require a strong moving
    // edge directly above the patch. Neither one alone can extend reach.
    if (!marker && steps > 1.5 && aspectScale < 1 && items.filter(m => m.source === "detected").length === 1) {
      const patch = items.find(m => m.detectorId === "ball-patch-v1");
      if (patch && patch.point.y < point.y) {
        return items.find(m => m.source === "motion" && !m.detectorId && m.confidence > 0.3 && m.apparentSize &&
          m.apparentSize > size * 0.4 && m.apparentSize < size && (m.point.x - point.x) * dx > 0 &&
          Math.abs(m.point.x - projectedX) * aspectScale < error && point.y - m.point.y < rise &&
          Math.abs(m.point.x - patch.point.x) < size * 0.3 &&
          patch.point.y - m.point.y > size * 0.4 && patch.point.y - m.point.y < size);
      }
    }
  }
}

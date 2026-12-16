import { isPatchDetector, isTemporalPatch } from "./patchDetector.ts";
import { fuseBallMeasurements } from "./ballMeasurementFusion.ts";
import type { MotionObservation, Point } from "./types.ts";
import { APPEARANCE_ID } from "./ballAppearance.ts";
import { ReboundMotion } from "./reboundMotion.ts";

export type BallMeasurement = {
  point: Point;
  confidence: number;
  source: NonNullable<MotionObservation["ballSource"]>;
  detectorId?: string;
  /** Square root of candidate area divided by frame area. */
  apparentSize?: number;
  /** Color-neutral component shape/contrast or learned-box roundness evidence. */
  appearanceConfidence?: number;
  /** Pose-relative calibration candidate-ranker output. */
  identityConfidence?: number;
};
export type OnlineBallTrack = BallMeasurement & { predicted: boolean; measurementPoint?: Point;
  acquisitionBox?: MotionObservation["acquisitionBox"] };
type AssociationPose = Pick<MotionObservation,
  "leftHip" | "rightHip" | "leftKnee" | "rightKnee" | "leftShoulder" | "rightShoulder"> &
  Partial<Pick<MotionObservation, "leftWrist" | "rightWrist">>;
export type OnlineBallTrackerConfig = {
  /** A strong, ball-sized learned detection may replace a stale heuristic identity immediately. */
  immediateDetectedMinimumConfidence: number;
  immediateDetectedMinimumSize: number;
  immediateDetectedMaximumSize: number;
  /** Motion candidates may challenge a stale identity only after two coherent frames. */
  challengerMotionMinimumConfidence: number;
  challengerMotionMinimumSize: number;
  challengerColorMinimumConfidence: number;
  /** Learned detections farther than this from the predicted track must confirm as challengers. */
  immediateDetectedMaximumDistance: number;
  /** Relative influence of candidate identity quality during normal association. */
  associationQualityWeight: number;
  /** Relative influence of apparent-size continuity during normal association. */
  associationSizeWeight: number;
  /** Relative influence of color-neutral shape/contrast evidence during normal association. */
  associationAppearanceWeight: number;
  /** Relative influence of color-neutral appearance when ranking distant identity challengers. */
  challengerAppearanceWeight: number;
  /** Relative influence of the calibrated ranker in identity-quality comparisons. */
  identityQualityWeight: number;
  /** A candidate above this ranker score may replace the current track immediately. */
  identityOverrideMinimumConfidence: number;
  /** Fraction of the measurement residual applied to the emitted track point. */
  measurementCorrectionGain: number;
  /** Fraction of the measurement residual applied to velocity estimation. */
  velocityCorrectionGain: number;
};

export const DEFAULT_ONLINE_BALL_TRACKER_CONFIG: Readonly<OnlineBallTrackerConfig> = {
  immediateDetectedMinimumConfidence: 0.1,
  immediateDetectedMinimumSize: 0.045,
  immediateDetectedMaximumSize: 0.09,
  challengerMotionMinimumConfidence: 0.2,
  challengerMotionMinimumSize: 0.035,
  challengerColorMinimumConfidence: 0.25,
  immediateDetectedMaximumDistance: 0.3,
  associationQualityWeight: 0.55,
  associationSizeWeight: 0.15,
  associationAppearanceWeight: 0.3,
  challengerAppearanceWeight: 0,
  identityQualityWeight: 0.5,
  identityOverrideMinimumConfidence: 0.5,
  measurementCorrectionGain: 1,
  velocityCorrectionGain: 0.35,
};

const clamp = (value: number, minimum: number, maximum: number) => Math.max(minimum, Math.min(maximum, value));
const sourceReliability: Record<BallMeasurement["source"], number> = {
  detected: 1,
  color: 0.92,
  motion: 0.72,
  interpolated: 0,
  missing: 0,
};
const minimumMeasurementConfidence: Record<BallMeasurement["source"], number> = {
  detected: 0.08, color: 0.08, motion: 0.08, interpolated: 1, missing: 1,
};

const measurementQuality = (measurement: BallMeasurement) => {
  const detectedSizeMultiplier = measurement.source === "detected" && measurement.apparentSize !== undefined
    ? Math.max(0.3, Math.min(1, (measurement.apparentSize - 0.015) / 0.035)) : 1;
  const identityBoost = measurement.source === "detected" ? 1.18
    : measurement.source === "color" && (measurement.apparentSize ?? 0) >= 0.028 ? 1.1 : 1;
  return measurement.confidence * sourceReliability[measurement.source] * identityBoost * detectedSizeMultiplier;
};

const identityQuality = (measurement: BallMeasurement, config: OnlineBallTrackerConfig) => {
  const weight = clamp(config.identityQualityWeight, 0, 1);
  return measurementQuality(measurement) * (1 - weight) + (measurement.identityConfidence ?? 0.5) * weight;
};

const reportedConfidence = (measurement: BallMeasurement, config: OnlineBallTrackerConfig) =>
  Math.max(measurement.confidence, (measurement.identityConfidence ?? 0) * clamp(config.identityQualityWeight, 0, 1));

const sizeContinuity = (measurement: BallMeasurement, trackedSize: number | null) => {
  if (!trackedSize || !measurement.apparentSize) return 0.5;
  const octaveDistance = Math.abs(Math.log2(measurement.apparentSize / trackedSize));
  return Math.max(0, 1 - octaveDistance);
};

const canChallengeIdentity = (measurement: BallMeasurement, config: OnlineBallTrackerConfig) =>
  (measurement.source === "detected" && (measurement.apparentSize ?? 0) >= 0.025) ||
  (measurement.source === "color" && measurement.confidence >= config.challengerColorMinimumConfidence &&
    (measurement.apparentSize ?? 0) >= 0.028) ||
  (measurement.source === "motion" && measurement.confidence >= config.challengerMotionMinimumConfidence &&
    (measurement.apparentSize ?? 0) >= config.challengerMotionMinimumSize);

const challengerQuality = (measurement: BallMeasurement, config: OnlineBallTrackerConfig) => {
  const appearanceWeight = clamp(config.challengerAppearanceWeight, 0, 1);
  return identityQuality(measurement, config) * (1 - appearanceWeight) +
    (measurement.appearanceConfidence ?? 0.5) * appearanceWeight;
};

/** Estimate the local floor from visible contact landmarks.
 * Skip cropped/raised feet. Used for coasting and motion association,
 * never for counting a move. */
export function floorContactY(pose: readonly Point[], aspect: number): MotionObservation["floor"] {
  // MediaPipe heel and foot index pairs. Use the lower foot if staggered.
  const feet = [29, 30].flatMap((i) => {
    const heel = pose[i], toe = pose[i + 2], knee = pose[i - 4];
    if (!heel || !toe || !knee || Math.min(heel.visibility ?? 0, toe.visibility ?? 0, knee.visibility ?? 0) < 0.5) return [];
    const y = Math.max(heel.y, toe.y);
    if (!(y > 0 && y <= 1 && y > knee.y && Math.abs(heel.y - toe.y) < (y - knee.y) * 0.35)) return [];
    return [y];
  });
  if (!feet.length || !Number.isFinite(aspect) || aspect <= 0) return;
  return { y: Math.max(...feet), aspect };
}

export class OnlineBallTracker {
  private readonly rebound = new ReboundMotion();
  private reference?: { timeMs: number; point: Point };
  private restingStart?: { timeMs: number; point: Point; size: number };
  private unconfirmedRise?: { timeMs: number; point: Point; dx: number; size: number };
  private point: Point | null = null;
  private velocity: Point = { x: 0, y: 0 };
  private pending: { point: Point; radial: boolean; size?: number; stationary?: boolean; alternatives: { point: Point; size: number }[]; timeMs: number;
    box?: MotionObservation["acquisitionBox"] } | null = null;
  private challenger: { measurement: BallMeasurement; timeMs: number } | null = null;
  private updatedAt = 0;
  private measuredAt = 0;
  private confidence = 0;
  private apparentSize: number | null = null;
  private lastDiameter = 0;
  private readonly maxGapMs: number;
  private readonly maxSpeedPerSecond: number;
  private readonly config: OnlineBallTrackerConfig;

  constructor(maxGapMs = 500, maxSpeedPerSecond = 3.5, config: Partial<OnlineBallTrackerConfig> = {}) {
    this.maxGapMs = maxGapMs; this.maxSpeedPerSecond = maxSpeedPerSecond;
    this.config = { ...DEFAULT_ONLINE_BALL_TRACKER_CONFIG, ...config };
  }

  reset() {
    this.rebound.reset();
    this.unconfirmedRise = undefined;
    this.restingStart = undefined;
    this.reference = undefined;
    this.lastDiameter = 0;
    this.point = null;
    this.velocity = { x: 0, y: 0 };
    this.pending = this.challenger = null;
    this.updatedAt = this.measuredAt = this.confidence = 0;
    this.apparentSize = null;
  }

  recentMeasurement(timeMs: number) {
    const age = timeMs - this.measuredAt;
    if (this.point && this.lastDiameter >= 0.045 && this.measuredAt === this.updatedAt && age >= 20 && age <= 110) {
      return { ...this.point };
    }
  }

  /** A still patch on the entering player must not suppress the edge
   * search at a previously observed resting disk. Never extend its age. */
  restingSearch(timeMs: number) {
    const start = this.restingStart;
    if (start && timeMs > this.updatedAt && timeMs - this.updatedAt <= 150 &&
        timeMs - this.measuredAt <= 210 && timeMs - start.timeMs <= 1400) return { ...start.point };
  }

  seed(timeMs: number, point: Point) {
    this.reset();
    this.point = { ...point };
    this.updatedAt = this.measuredAt = timeMs;
    this.confidence = 0.8;
  }

  // At startup a moving shoe can win the first frame while a resting
  // ball is also visible. Keep only compact radial alternatives for one
  // frame. A model box can confirm them, or a stable disk can resolve
  // an otherwise ambiguous knee match as the player enters.
  private acquisitionStart(first: BallMeasurement, measurements: BallMeasurement[], timeMs: number) {
    const alternatives = first.source === "motion" ? measurements
      .filter((m) => m !== first && m.source === "motion" && m.detectorId === "radial-appearance-v1" &&
        m.confidence >= 0.3 && (m.identityConfidence ?? 0) >= 0.7 && m.apparentSize)
      .map((m) => ({ point: { ...m.point }, size: m.apparentSize! })) : [];
    const box = first.source === "detected" && first.detectorId && !isPatchDetector(first.detectorId) &&
      first.apparentSize && first.apparentSize >= 0.035 && first.apparentSize <= 0.14 &&
      first.confidence >= 0.1 && (first.identityConfidence ?? 0) >= 0.8 ?
      { timeMs, point: { ...first.point }, confidence: reportedConfidence(first, this.config),
        size: first.apparentSize, detectorId: first.detectorId } : undefined;
    const radial = first.detectorId === "radial-appearance-v1" && first.confidence >= 0.45 && (first.identityConfidence ?? 0) >= 0.7;
    return { point: { ...first.point }, radial, size: first.apparentSize, alternatives, timeMs, box };
  }

  private acquisitionOrigin(measurements: BallMeasurement[], elapsedMs: number) {
    const { point, alternatives } = this.pending!;
    if (elapsedMs <= 0 || elapsedMs > 150 || !alternatives.length) return point;
    for (const box of measurements) {
      const size = box.apparentSize;
      if (box.source !== "detected" || isPatchDetector(box.detectorId) || !size || size < 0.045 || size > 0.12 ||
          box.confidence < 0.15 || (box.identityConfidence ?? 0) < 0.9) continue;
      const distance = (p: Point) => Math.hypot(box.point.x - p.x, box.point.y - p.y);
      if (distance(point) <= size * 2) continue;
      const near = alternatives.filter((a) => a.size >= 0.5 * size && a.size < 1.5 * size && distance(a.point) < 0.5 * size)
        .sort((a, b) => distance(a.point) - distance(b.point))[0];
      if (near) return near.point;
    }
    return point;
  }

  private rememberSize(measurement: BallMeasurement) {
    this.lastDiameter = measurement.apparentSize ?? 0;
    if (!measurement.apparentSize) return;
    this.apparentSize = this.apparentSize === null ? measurement.apparentSize : this.apparentSize * 0.7 + measurement.apparentSize * 0.3;
  }

  // A still patch can jump to shorts precisely as the ball hits the
  // floor. Require a measured descent and a separate, recent marker near
  // contact, then select a current moving edge, never the marker itself.
  private contactEdge(items: BallMeasurement[], timeMs: number, marker?: MotionObservation["intermediateBall"],
    floor?: MotionObservation["floor"]) {
    const start = this.point, elapsed = timeMs - this.updatedAt;
    if (!start || !floor || !(floor.aspect > 0) || !marker || marker.confidence < 0.2 ||
        elapsed > 110 || this.measuredAt !== this.updatedAt || this.lastDiameter < 0.045 ||
        marker.timeMs - this.updatedAt < 20 || marker.timeMs >= timeMs || this.velocity.y < 0.25) return;
    const mid = marker.point, diameter = this.lastDiameter * Math.sqrt(floor.aspect);
    if (mid.y < start.y + diameter * 0.25 || mid.y > floor.y || floor.y - mid.y > diameter * 0.8 ||
        Math.abs(mid.x - start.x) * floor.aspect > diameter ||
        !items.some(m => m.detectorId === "ball-patch-v1") ||
        items.some(m => m.source !== "motion" && (m.detectorId !== "ball-patch-v1" ||
          m.confidence >= 0.9 || m.point.y > mid.y - diameter))) return;
    const edges = items.filter(m => m.source === "motion" && !m.detectorId && m.confidence >= 0.22 &&
      m.apparentSize && m.apparentSize >= this.lastDiameter * 0.45 && m.apparentSize <= this.lastDiameter * 1.2 &&
      m.point.y <= floor.y && Math.hypot((m.point.x - mid.x) * floor.aspect, m.point.y - mid.y) < diameter * 0.55);
    if (edges.length === 1) return edges[0];
  }

  /** Use motion to resolve conflicts on an established track, never for acquisition.
   * A tiny piece of a moving limb can outrank the disk on a diagonal
   * descent. On the return a static patch can lock beyond the moving edge. */
  private supportedMotion(items: BallMeasurement[], elapsed: number, aspect = 1,
    marker?: MotionObservation["intermediateBall"]) {
    const start = this.point, size = this.lastDiameter;
    if (!start || size < 0.045 || this.measuredAt !== this.updatedAt || elapsed <= 0 || elapsed > 110) return;
    // A low-scoring box much smaller than the last disk is not
    // corroboration. It stays in the normal pool if no motion wins.
    const patches = items.filter((m) => m.detectorId === "ball-patch-v1");
    const boxes = items.filter((m) => m.source !== "motion" && m.detectorId !== "ball-patch-v1");
    const weakFragment = (m: BallMeasurement) => m.source === "detected" && !isPatchDetector(m.detectorId) &&
      (m.apparentSize ?? Infinity) < size * 0.4 && (m.identityConfidence ?? 1) < 0.2 &&
      (m.confidence < 0.15 || (!patches.length && m.confidence < 0.25 && (m.identityConfidence ?? 1) < 0.1));
    if (!boxes.every(weakFragment)) return;
    const dx = this.velocity.x * elapsed / 1000, dy = this.velocity.y * elapsed / 1000;
    const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
    const moving = items.filter((m) => m.source === "motion" && !m.detectorId && m.confidence > 0.22 &&
      (m.apparentSize ?? 0) >= size * 0.4 && (m.apparentSize ?? 0) <= size * 1.2);
    if (marker) {
      // During a wrap the hand can stop while the ball keeps falling.
      // A mid-frame marker can confirm direction but cannot be the new
      // measurement or overrule an object, patch or color candidate.
      const mid = marker.point;
      const dt = marker.timeMs - this.updatedAt;
      if (boxes.length || patches.length || marker.confidence < 0.2 || dt < 20 || dt >= elapsed ||
          Math.abs(this.velocity.x) <= 0.15 || this.velocity.y <= 0.25 ||
          Math.abs(mid.x - start.x) < 0.01 || (mid.x - start.x) * dx <= 0 || mid.y <= start.y ||
          distance(start, mid) > size || !items.some(m => !m.detectorId && m.confidence < 0.2 &&
            (m.identityConfidence ?? 0) > 0.5 && (m.apparentSize ?? Infinity) < size * 0.4)) return;
      return moving.find(m => m.confidence > 0.25 && m.point.y > mid.y &&
        (m.point.x - mid.x) * dx > 0 && distance(m.point, mid) < size * 0.85);
    }
    if (!patches.length) {
      if (!items.some((m) =>
        (m.identityConfidence ?? 0) > 0.5 && (m.apparentSize ?? Infinity) < size * 0.4 && m.confidence < 0.2)) return;
      const predicted = { x: start.x + dx, y: start.y + dy };
      const diagonal = Math.abs(dx) > 0.025 && Math.abs(dy) > 0.025;
      // At camera cadence, a fast descent can cover less than the usual
      // displacement in a short frame. Require continued travel on both
      // axes before accepting a slightly accelerated pass.
      const descending = elapsed >= 30 && Math.abs(this.velocity.x) > 0.34 && this.velocity.y > 0.34;
      const continuing = moving.filter((m) => (m.point.x - start.x) * dx > 0 &&
        boxes.every((box) => m.confidence > box.confidence && m.apparentSize! > 1.5 * box.apparentSize!));
      const match = continuing.find((m) =>
        (diagonal && distance(m.point, predicted) < size * 0.85) ||
        (descending && m.point.y > start.y && distance(m.point, predicted) < size * 0.95));
      if (match) return match;
      // If the moving foreground broke into tiny pieces, a pair of
      // nearby radial peaks can still locate the descending disk.
      if (!boxes.length && !moving.length && diagonal && dy > 0) {
        const edges = items.filter(m => m.detectorId === "radial-appearance-v1" && m.confidence > 0.35 &&
          (m.apparentSize ?? 0) >= size * 0.55 && (m.apparentSize ?? Infinity) <= size * 1.3 &&
          (m.point.x - start.x) * dx > 0 && m.point.y > start.y && distance(m.point, predicted) < size * 0.6);
        edges.sort((a, b) => distance(a.point, predicted) - distance(b.point, predicted));
        if (edges.length >= 2) {
          const separation = distance(edges[0].point, edges[1].point);
          if (separation > size * 0.1 && separation < size * 0.55) return edges[0];
        }
      }
      if (!descending || !(aspect > 0 && aspect < 1)) return;
      // In portrait, a fast lateral pass can cover a large fraction of
      // the narrow frame. Recheck descent in pixels / sqrt(width*height),
      // the units of apparentSize. Keep the vertical and patch guards.
      const scale = Math.sqrt(aspect);
      return continuing.find(({ point }) => point.y > start.y &&
        Math.hypot((point.x - predicted.x) * scale, (point.y - predicted.y) / scale) < size * 0.85);
    }
    // During a fast pass a leg can resemble the disk directly above or
    // below it. If the lone still patch reverses vertical travel, prefer
    // a strong moving region at the same lateral position and closer in
    // height. Don't redirect a rebound without that independent evidence.
    if (patches.length === 1 && elapsed <= 100) {
      const patch = patches[0].point;
      const jump = patch.y - start.y;
      if (dy * jump < 0 && Math.abs(jump) > size * 0.6 && Math.abs(patch.x - start.x) > size * 0.75) {
        const edge = moving.find((m) => m.confidence > 0.3 &&
          Math.abs(m.point.x - patch.x) < size * 0.35 && Math.abs(m.point.y - start.y) < size * 0.55 &&
          Math.abs(m.point.y - patch.y) > size * 0.4 && Math.abs(m.point.y - patch.y) < size);
        if (edge) return edge;
      }
    }
    if (dy >= -0.015 || patches.some((p) => p.confidence >= 0.98)) return;
    // Allow more displacement when inference samples are farther apart.
    const reach = size * Math.max(2, elapsed * 0.03);
    return moving.find((m) => m.point.y < start.y && distance(m.point, start) < size * 2.5 &&
      patches.some((p) => distance(p.point, start) > reach && distance(m.point, p.point) < size * 0.8 &&
        distance(m.point, start) < distance(p.point, start)));
  }

  // Two high-contrast sightings at acquisition can precede the first
  // model box. Require the same edge in fresh pixels, not a stationary
  // prediction. A real pickup, displaced detector or timeout wins.
  private initialDisk(timeMs: number, items: readonly BallMeasurement[], floor: MotionObservation["floor"]) {
    const start = this.restingStart;
    if (!start) return;
    const distance = (m: BallMeasurement) => Math.hypot(m.point.x - start.point.x, m.point.y - start.point.y);
    // A new box at the resting location confirms identity but does not
    // imply motion. Use its measurement without restarting the timer.
    if (this.restingSearch(timeMs)) {
      const box = items.find(m => m.source === "detected" && !isPatchDetector(m.detectorId) &&
        m.apparentSize && Math.abs(m.apparentSize / start.size - 1) < 0.6 &&
        (m.identityConfidence ?? 0) >= 0.8 && distance(m) <= start.size * 0.35);
      if (box && !items.some(m => m !== box && m.source === "detected" && !isPatchDetector(m.detectorId))) return box;
    }
    if (timeMs - start.timeMs <= 1400 && timeMs - this.measuredAt <= 210 &&
        items.every(m => m.source === "motion" || (m.detectorId === "ball-patch-v1" &&
          distance(m) > 3 * start.size && (m.confidence < 0.9 ||
          (floor && Math.abs(m.point.y - floor.y) < start.size && m.point.y - start.point.y > 2 * start.size))))) {
      const edge = items.find(m => m.detectorId === "radial-appearance-v1" &&
        m.confidence >= 0.45 && m.apparentSize && Math.abs(m.apparentSize / start.size - 1) <= 0.35 &&
        distance(m) < 0.25 * start.size);
      if (edge) return edge;
      if (timeMs - this.measuredAt <= 150 && !items.some(m => distance(m) < start.size)) {
        this.velocity = { x: 0, y: 0 };
        return null; // brief dropout, never a measurement
      }
    }
    this.restingStart = undefined;
  }

  // When a player approaches a resting ball, the moving leg can outscore
  // both edges of the ball. Only combine fresh, opposing radial proposals.
  // These matches cannot renew the short object/appearance reference.
  private restingBall(timeMs: number, items: readonly BallMeasurement[]) {
    const start = this.point, size = this.lastDiameter;
    if (!this.reference || !start || size < 0.035 || this.measuredAt !== this.updatedAt ||
        timeMs - this.reference.timeMs > 180 || Math.hypot(this.velocity.x, this.velocity.y) >= 0.26 ||
        Math.hypot(start.x - this.reference.point.x, start.y - this.reference.point.y) >= size * 0.2 ||
        items.some(m => m.source !== "motion")) return;
    const edges = items.filter(m => m.detectorId === "radial-appearance-v1" && m.confidence > 0.2 &&
      m.apparentSize && m.apparentSize >= size * 0.5 && m.apparentSize <= size * 1.4 &&
      Math.hypot(m.point.x - start.x, m.point.y - start.y) < size * 0.35);
    if (edges.length < 2 || !edges.some(({ point: a }) => edges.some(({ point: b }) =>
      (a.x - start.x) * (b.x - start.x) + (a.y - start.y) * (b.y - start.y) < 0 &&
      Math.hypot(a.x - b.x, a.y - b.y) > size * 0.25))) return;
    const best = edges.reduce((a, b) => a.confidence >= b.confidence ? a : b);
    const x = edges.reduce((sum, m) => sum + m.point.x, 0) / edges.length;
    const y = edges.reduce((sum, m) => sum + m.point.y, 0) / edges.length;
    return { ...best, point: { x, y }, apparentSize: size };
  }

  // During pickup a swinging shoe can be the only confident moving patch.
  // Coast briefly if a visible hand is still on the slow ball at the floor.
  // A nearby patch, a separate box or an active dribble must still win.
  private floorPickup(items: readonly BallMeasurement[], pose: AssociationPose, timeMs: number,
    floor: NonNullable<MotionObservation["floor"]>) {
    const center = this.point, size = this.lastDiameter;
    if (!center || size < 0.04 || timeMs - this.measuredAt > 250 || !(floor.aspect > 0) ||
        center.y < Math.max(pose.leftKnee.y, pose.rightKnee.y)) return false;
    const scale = Math.sqrt(floor.aspect);
    const height = (floor.y - center.y) / scale;
    if (height < 0 || height > size * 1.5 || Math.hypot(this.velocity.x * scale, this.velocity.y / scale) > size * 6) return false;
    const nearHand = [pose.leftWrist, pose.rightWrist].some(w => w && (w.visibility ?? 0) >= 0.5 &&
      Math.hypot((w.x - center.x) * scale, (w.y - center.y) / scale) <= size * 1.25);
    return nearHand && items.some(m => isPatchDetector(m.detectorId)) &&
      items.every(m => isPatchDetector(m.detectorId) ? Math.abs(m.point.x - center.x) * scale > size * 2.5 :
        m.source === "motion" && (m.identityConfidence ?? 1) < 0.25);
  }

  // A quiet two-handed hold can leave only tiny differences at the
  // fingers and a distant radial knee match. Coast once; do not turn
  // wrist positions or finger motion into a new ball measurement.
  private quietHold(items: readonly BallMeasurement[], pose: AssociationPose, elapsed: number, aspect: number) {
    const { leftWrist: left, rightWrist: right } = pose;
    const center = this.point, size = this.lastDiameter;
    if (!left || !right || !center || size < 0.045 || elapsed < 30 || elapsed > 110 ||
        this.measuredAt !== this.updatedAt || center.y >= Math.min(pose.leftHip.y, pose.rightHip.y) ||
        (left.x - center.x) * (right.x - center.x) >= 0) return false;
    const scale = Math.sqrt(aspect);
    const near = (w: Point) => (w.visibility ?? 0) > 0.5 &&
      Math.hypot((w.x - center.x) * scale, (w.y - center.y) / scale) < size;
    return near(left) && near(right) &&
      Math.hypot(this.velocity.x * scale, this.velocity.y / scale) * elapsed / 1000 < size * 0.75 &&
      items.every(m => m.source === "motion" && (m.identityConfidence ?? 1) < 0.25 &&
        (m.detectorId || m.confidence <= 0.2 || (m.apparentSize ?? 1) <= size * 0.4));
  }

  /** Accept the ranked, pre-fusion proposals in both the camera and replay.
   * Keep originals for audit, including rejected patches and small blobs. */
  updateRanked(timeMs: number, measurements: BallMeasurement[], acceptMeasurements: boolean,
    pose: AssociationPose,
    intermediate?: MotionObservation["intermediateBall"], floor?: MotionObservation["floor"]) {
    const elapsed = timeMs - this.updatedAt;
    if (!acceptMeasurements || elapsed <= 0 || elapsed > 110) {
      this.rebound.reset();
      this.reference = undefined;
    }
    if (!acceptMeasurements || elapsed <= 0 || elapsed > 150 || intermediate) this.restingStart = undefined;
    // An entering player's knee has very strong motion and shape scores.
    // Only change the acquisition origin for a unique repeated shape away
    // from the knees, never over a box, a patch, or a moving ball in hand.
    const pending = this.pending;
    if (acceptMeasurements && pending?.radial && timeMs > pending.timeMs &&
        timeMs - pending.timeMs <= 150 && measurements.every(m => m.source === "motion") &&
        ![pose.leftWrist, pose.rightWrist].some(w => w && (w.visibility ?? 1) >= 0.5 &&
          Math.hypot(w.x - pending.point.x, w.y - pending.point.y) < 0.12)) {
      const nearKnee = [pose.leftKnee, pose.rightKnee].some(k => Math.hypot(k.x - pending.point.x, k.y - pending.point.y) < 0.09);
      const stable = measurements.flatMap(disk => {
        const size = disk.apparentSize;
        if (disk.detectorId !== "radial-appearance-v1" || disk.confidence < 0.45 || !size || size < 0.035 ||
            disk.point.y >= Math.min(pose.leftKnee.y, pose.rightKnee.y) ||
            [pose.leftKnee, pose.rightKnee].some(k => Math.abs(k.x - disk.point.x) <= size * 2)) return [];
        // Even the first choice can lose its pose-relative score when the
        // player starts walking. Require an exact repeat in that case.
        const origin = nearKnee ? pending.alternatives.find(a => Math.abs(a.size / size - 1) < 0.2 &&
          Math.hypot(a.point.x - disk.point.x, a.point.y - disk.point.y) < size * 0.2) :
          (size === pending.size && disk.point.x === pending.point.x && disk.point.y === pending.point.y ? pending : undefined);
        return origin ? [{ disk, origin }] : [];
      });
      if (stable.length === 1) {
        this.pending = { ...pending, point: stable[0].origin.point, stationary: true };
        measurements = [stable[0].disk];
      }
    }
    const track = this.associate(timeMs, measurements, acceptMeasurements, pose, intermediate, floor);
    if (acceptMeasurements) this.rebound.observe(timeMs, track, Math.max(pose.leftKnee.y, pose.rightKnee.y), floor);
    if (track && !track.predicted && track.confidence >= 0.3 && (track.detectorId === APPEARANCE_ID ||
        (track.source === "detected" && !isPatchDetector(track.detectorId)))) {
      this.reference = { timeMs, point: { ...track.point } };
    }
    return track;
  }

  private resolvePatchReversal(timeMs: number, measurements: BallMeasurement[], acceptMeasurements: boolean,
    pose: AssociationPose, intermediate: MotionObservation["intermediateBall"], floor: MotionObservation["floor"]) {
    const elapsed = timeMs - this.updatedAt;
    const rise = this.unconfirmedRise;
    this.unconfirmedRise = undefined;
    if (!acceptMeasurements || elapsed <= 0 || elapsed > 110 || !this.point ||
        measurements.some(m => m.source !== "motion" && m.detectorId !== "ball-patch-v1")) return;
    const start = this.point, size = this.lastDiameter;
    const marker = intermediate?.point;
    // A weak still patch on the opposite leg can reverse a handoff
    // even as the box and next marker agree. Coast for one pass only.
    if (marker && intermediate && intermediate.confidence >= 0.2 && intermediate.timeMs > this.updatedAt &&
        intermediate.timeMs < timeMs && this.reference?.timeMs === this.updatedAt && size >= 0.045 &&
        start.y > Math.max(pose.leftKnee.y, pose.rightKnee.y) && Math.abs(this.velocity.x) > 0.3 &&
        marker.y < start.y && Math.abs(marker.x - start.x) > size * 0.2 &&
        (marker.x - start.x) * this.velocity.x > 0 && Math.hypot(marker.x - start.x, marker.y - start.y) < size &&
        measurements.some(m => m.detectorId === "ball-patch-v1") &&
        measurements.every(m => m.source === "motion" || (m.confidence < 0.9 &&
          (m.point.x - start.x) * this.velocity.x < 0 && Math.abs(m.point.x - start.x) > size)) &&
        !measurements.some(m => !m.detectorId && m.confidence > 0.25 && (m.point.x - start.x) * this.velocity.x > 0)) {
      this.unconfirmedRise = { timeMs, point: { ...marker }, dx: this.velocity.x, size };
      return this.update(timeMs, [], false, undefined, floor);
    }
    if (rise?.timeMs === this.updatedAt && !intermediate && timeMs - this.measuredAt <= 180) {
      const edge = measurements.filter(m => m.source === "motion" && !m.detectorId &&
        m.confidence > 0.3 && m.apparentSize && m.apparentSize > rise.size * 0.4 &&
        m.apparentSize < rise.size * 1.2 && (m.point.x - rise.point.x) * rise.dx > 0 &&
        m.point.y < rise.point.y && Math.hypot(m.point.x - rise.point.x, m.point.y - rise.point.y) < rise.size * 1.6);
      if (edge.length === 1 && measurements.every(m => m.source === "motion" ||
          (m.confidence < 0.9 && (m.point.x - rise.point.x) * rise.dx < 0))) {
        return this.update(timeMs, edge, true, undefined, floor);
      }
    }
  }

  private associate(timeMs: number, measurements: BallMeasurement[], acceptMeasurements: boolean,
    pose: AssociationPose, intermediate: MotionObservation["intermediateBall"], floor: MotionObservation["floor"]) {
    const elapsed = timeMs - this.updatedAt;
    if (acceptMeasurements && floor && elapsed > 0 && elapsed <= 110 &&
        this.floorPickup(measurements, pose, timeMs, floor)) {
      // A little measurement jitter shouldn't send a resting ball rolling.
      this.velocity = { x: 0, y: 0 };
      return this.update(timeMs, [], false, undefined, floor);
    }
    const disk = this.initialDisk(timeMs, measurements, floor);
    if (disk === null) return this.update(timeMs, [], false, undefined, floor);
    if (disk) return this.update(timeMs, [disk], true, undefined, floor);
    const reversal = this.resolvePatchReversal(timeMs, measurements, acceptMeasurements, pose, intermediate, floor);
    if (reversal !== undefined) return reversal;
    const supported = acceptMeasurements && (this.rebound.match(timeMs, measurements, intermediate) ??
      this.rebound.fromContact(timeMs, measurements, intermediate, floor) ??
      this.contactEdge(measurements, timeMs, intermediate, floor) ??
      (intermediate ? undefined : this.restingBall(timeMs, measurements)) ??
      this.supportedMotion(measurements, elapsed, floor?.aspect, intermediate));
    if (supported) {
      // Resolve association only. Retain the original motion confidence,
      // provenance and unmodified candidates in the observation.
      return this.update(timeMs, [{ ...supported, identityConfidence: Math.max(0.5, supported.identityConfidence ?? 0) }],
        true, undefined, floor);
    }
    if (acceptMeasurements && !intermediate && floor &&
        (this.rebound.occluded(timeMs, measurements, [pose.leftHip, pose.rightHip], floor.aspect) ||
         this.quietHold(measurements, pose, elapsed, floor.aspect))) {
      return this.update(timeMs, [], false, undefined, floor);
    }
    // A small body fragment may win the object score even while the
    // intermediate reading and an independent temporal patch both follow
    // the measured ball. Keep full-sized boxes and fast transfers.
    if (acceptMeasurements && intermediate && intermediate.confidence >= 0.2 &&
        intermediate.timeMs > this.updatedAt && intermediate.timeMs < timeMs &&
        elapsed <= 110 && this.point && this.measuredAt === this.updatedAt && this.lastDiameter > 0 &&
        Math.hypot(intermediate.point.x - this.point.x, intermediate.point.y - this.point.y) <= this.lastDiameter) {
      const distance = (m: BallMeasurement) => Math.hypot(m.point.x - intermediate.point.x, m.point.y - intermediate.point.y);
      if (measurements.some((m) => isTemporalPatch(m.detectorId) && m.confidence >= 0.97 &&
          distance(m) <= this.lastDiameter)) {
        measurements = measurements.filter((m) => m.source !== "detected" || isPatchDetector(m.detectorId) ||
          !m.apparentSize || m.apparentSize >= this.lastDiameter * 0.78 || distance(m) <= Math.max(0.1, 1.5 * this.lastDiameter));
      }
    }
    if (acceptMeasurements && this.point && this.measuredAt === this.updatedAt && elapsed > 0 && elapsed <= 120 &&
        pose.leftShoulder && pose.rightShoulder) {
      // On a nearly vertical descent, a floor bounce cannot reverse
      // lateral travel by two diameters in one sample. Coast through an
      // isolated still patch on the opposite knee, not a separate box.
      const start = this.point;
      if (floor && elapsed <= 100 && this.lastDiameter >= 0.04 && this.velocity.y > 0.4 &&
          start.y > Math.max(pose.leftKnee.y, pose.rightKnee.y) && floor.y > start.y &&
          floor.y - start.y < this.lastDiameter * Math.sqrt(floor.aspect) &&
          Math.abs(this.velocity.x) * floor.aspect < this.velocity.y * 0.5 &&
          measurements.some(m => m.detectorId === "ball-patch-v1") &&
          measurements.every(m => m.source === "motion" ? m.confidence < 0.25 :
            m.detectorId === "ball-patch-v1" && m.point.y < start.y &&
            Math.abs(m.point.x - start.x) * Math.sqrt(floor.aspect) > this.lastDiameter * 2 &&
            (m.point.x - start.x) * this.velocity.x <= 0)) {
        return this.update(timeMs, [], false, undefined, floor);
      }
      // On a low dribble a knee or shorts can look round for one frame.
      // Don't teleport from below the knees to a weak, isolated hip patch.
      const hipY = (pose.leftHip.y + pose.rightHip.y) / 2;
      const thigh = (pose.leftKnee.y + pose.rightKnee.y) / 2 - hipY;
      if (thigh > 0 && this.point.y > hipY + 1.25 * thigh) {
        const mid = (pose.leftHip.x + pose.rightHip.x) / 2;
        const width = Math.max(0.03, Math.abs(pose.leftShoulder.x - pose.rightShoulder.x));
        const supported = measurements.some((m) => m.source === "color" ||
          m.source === "detected" && (m.detectorId !== "ball-patch-v1" || m.confidence > 0.95) ||
          m.source === "motion" && !m.detectorId && (m.apparentSize ?? 0) >= 0.04 && m.confidence > 0.25);
        if (!supported && measurements.some((m) => m.detectorId === "ball-patch-v1" &&
            Math.abs(m.point.x - mid) < width * 0.8 && Math.abs(m.point.y - hipY) < thigh * 0.5)) {
          return this.update(timeMs, [], false, intermediate, floor);
        }
      }
    }
    return this.update(timeMs, fuseBallMeasurements(measurements), acceptMeasurements, intermediate, floor);
  }

  update(timeMs: number, measurements: BallMeasurement[], acceptMeasurements = true,
    intermediate?: MotionObservation["intermediateBall"], floor?: MotionObservation["floor"]): OnlineBallTrack | null {
    if (!acceptMeasurements) measurements = [];
    measurements = measurements.filter((measurement) =>
      measurement.confidence >= minimumMeasurementConfidence[measurement.source] ||
      (measurement.identityConfidence ?? 0) >= this.config.identityOverrideMinimumConfidence);
    if (!this.point) {
      const first = [...measurements].filter((measurement) => sourceReliability[measurement.source] > 0)
        .sort((a, b) => identityQuality(b, this.config) - identityQuality(a, this.config))[0];
      if (!first) { this.pending = null; return null; }
      if (this.pending) {
        const elapsedMs = timeMs - this.pending.timeMs;
        const origin = this.acquisitionOrigin(measurements, elapsedMs);
        const gate = clamp(0.14 + Math.max(0, elapsedMs) / 1000 * 1.6, 0.14, 0.3);
        const coherent = measurements.filter((measurement) => sourceReliability[measurement.source] > 0).map((measurement) => {
          const separation = Math.hypot(measurement.point.x - origin.x, measurement.point.y - origin.y);
          const proximity = Math.max(0, 1 - separation / gate);
          return { measurement, separation, score: identityQuality(measurement, this.config) * 0.6 + proximity * 0.4 };
        }).filter((candidate) => elapsedMs > 0 && elapsedMs <= 250 && candidate.separation <= gate)
          .sort((a, b) => b.score - a.score)[0];
        if (coherent) {
          const dtSeconds = elapsedMs / 1000;
          const velocity = { x: (coherent.measurement.point.x - origin.x) / dtSeconds,
            y: (coherent.measurement.point.y - origin.y) / dtSeconds };
          const speed = Math.hypot(velocity.x, velocity.y); const scale = speed > this.maxSpeedPerSecond ? this.maxSpeedPerSecond / speed : 1;
          this.point = { ...coherent.measurement.point }; this.velocity = { x: velocity.x * scale, y: velocity.y * scale };
          this.rememberSize(coherent.measurement);
          const acquisitionBox = this.pending.box;
          const m = coherent.measurement;
          this.restingStart = undefined;
          if (this.pending.radial && m.detectorId === "radial-appearance-v1" && m.confidence >= 0.45 &&
              ((m.identityConfidence ?? 0) >= 0.7 || this.pending.stationary) &&
              m.apparentSize && m.apparentSize >= 0.035 &&
              elapsedMs <= 150 && coherent.separation < m.apparentSize * 0.2) {
            this.restingStart = { timeMs, point: { ...m.point }, size: m.apparentSize };
          }
          this.pending = null; this.updatedAt = timeMs; this.measuredAt = timeMs;
          this.confidence = reportedConfidence(coherent.measurement, this.config);
          return { ...coherent.measurement, confidence: this.confidence, point: { ...this.point }, predicted: false, acquisitionBox,
            measurementPoint: { ...coherent.measurement.point } };
        }
      }
      this.pending = this.acquisitionStart(first, measurements, timeMs);
      return null;
    }
    const dtMs = Math.max(1, timeMs - this.updatedAt); const dtSeconds = dtMs / 1000;
    // A color component can suddenly merge the wrist with clothing.
    // If its diameter jumps by more than 60% in a single sample,
    // require a model box, a session match or a separate size-consistent
    // color component. Motion alone can also describe the departing limb.
    const diameter = this.lastDiameter;
    if (this.measuredAt === this.updatedAt && dtMs <= 120 && diameter >= 0.035 &&
        measurements.some((m) => m.source === "color" && !m.detectorId && (m.apparentSize ?? 0) > diameter * 1.6)) {
      measurements = measurements.filter((m) => m.source === "detected" || m.detectorId === APPEARANCE_ID ||
        m.source === "color" && (m.apparentSize ?? 0) >= diameter * 0.6 && (m.apparentSize ?? 0) <= diameter * 1.6);
    }
    // A moving limb can appear where the ball just was. When an independent
    // intermediate sighting confirms lateral travel, reject motion-only
    // proposals that jump back across the previous center. Keep true changes
    // of hand supported by a model/appearance measurement and vertical bounces.
    const intermediateDt = intermediate ? intermediate.timeMs - this.updatedAt : 0;
    if (intermediate && this.measuredAt === this.updatedAt && intermediate.confidence >= 0.25 &&
        intermediateDt >= 20 && intermediateDt < dtMs && dtMs <= 100) {
      const dx = intermediate.point.x - this.point.x;
      const dy = intermediate.point.y - this.point.y;
      if (Math.abs(dx) >= 0.012 && dx * this.velocity.x > 0 && Math.abs(this.velocity.x) >= 0.15 &&
          Math.hypot(dx, dy) < 0.025 + this.maxSpeedPerSecond * intermediateDt / 1000) {
        const direction = Math.sign(dx);
        const previousX = this.point.x;
        measurements = measurements.filter((m) => m.source !== "motion" ||
          (m.point.x - previousX) * direction >= 0 || (m.point.x - intermediate.point.x) * direction > -0.03);
      }
    }
    const predicted = { x: this.point.x + this.velocity.x * dtSeconds, y: this.point.y + this.velocity.y * dtSeconds };
    const isPatch = (m: BallMeasurement) => isPatchDetector(m.detectorId);
    // A patch can confidently match a shoe or the opposite hand. Gate
    // only fresh, consecutive readings, with a localization allowance
    // plus travel in frame widths/heights per second. Permit rebounds,
    // an established descent and fast transfers without a nearby rival.
    if (dtMs <= 130 && this.measuredAt === this.updatedAt) {
      const start = this.point;
      const maxDrop = 0.04 + dtSeconds * 2.2;
      const maxSide = 0.04 + dtSeconds * 1.7;
      const nearbyPatch = measurements.some((m) => isPatch(m) &&
        Math.abs(m.point.x - start.x) <= maxSide / 2 && Math.abs(m.point.y - start.y) <= maxDrop);
      measurements = measurements.filter((m) => {
        if (!isPatch(m)) return true;
        if (m.point.y - start.y > maxDrop && this.velocity.y < 0.65) return false;
        return !nearbyPatch || Math.min(Math.abs(m.point.x - predicted.x), Math.abs(m.point.x - start.x)) <= maxSide;
      });
    }
    const speed = Math.hypot(this.velocity.x, this.velocity.y);
    const gate = clamp(0.04 + speed * dtSeconds * 0.5 + 6 * dtSeconds ** 2, 0.14, 0.3);
    const candidates = measurements.map((measurement) => {
      const distance = Math.hypot(measurement.point.x - predicted.x, measurement.point.y - predicted.y);
      const proximity = Math.max(0, 1 - distance / gate);
      const quality = identityQuality(measurement, this.config);
      const size = sizeContinuity(measurement, this.apparentSize);
      const appearance = measurement.appearanceConfidence ?? 0.5;
      const proximityWeight = Math.max(0, 1 - this.config.associationQualityWeight - this.config.associationSizeWeight -
        this.config.associationAppearanceWeight);
      return { measurement, distance, score: quality * this.config.associationQualityWeight +
        proximity * proximityWeight + size * this.config.associationSizeWeight + appearance * this.config.associationAppearanceWeight };
    }).filter((candidate) => candidate.distance <= gate).sort((a, b) => b.score - a.score);
    const selected = candidates[0];

    // Use continuity only to break near-ties. A real bounce can reverse
    // direction in one sample, so stronger evidence must still win anywhere.
    const overrideCandidates = measurements.filter((measurement) =>
      (measurement.identityConfidence ?? 0) >= this.config.identityOverrideMinimumConfidence);
    // Two grayscale patches can describe the ball and a nearby knee almost
    // equally well. Favor horizontal continuity through vertical bounces,
    // but never boost patches against a full model box or a session match.
    const ambiguousPatches = overrideCandidates.filter(isPatch).length > 1 &&
      !measurements.some((m) => m.detectorId === APPEARANCE_ID ||
        (m.source === "detected" && !isPatch(m) && (m.apparentSize ?? 0) > 0.035));
    const overrideScore = (measurement: BallMeasurement) => {
      const distance = Math.hypot(measurement.point.x - predicted.x, measurement.point.y - predicted.y);
      const horizontal = ambiguousPatches && isPatch(measurement)
        ? 0.15 * Math.max(0, 1 - Math.abs(measurement.point.x - predicted.x) / gate) : 0;
      return (measurement.identityConfidence ?? 0) + 0.05 * Math.max(0, 1 - distance / gate) + horizontal;
    };
    let identityOverride = overrideCandidates.sort((a, b) => overrideScore(b) - overrideScore(a))[0];
    // Continuity can favor a tiny motion fragment after a brief false lock.
    // Do not let that bonus beat a stronger, separate ball-sized object.
    if (identityOverride?.source === "motion" && identityOverride.apparentSize &&
        !measurements.some((m) => m.source === "color" || isPatch(m))) {
      const fragment = identityOverride;
      const box = overrideCandidates.find((m) => m.source === "detected" && m.apparentSize &&
        m.apparentSize >= 0.045 && m.apparentSize < 0.12 && m.apparentSize > 2 * fragment.apparentSize! &&
        (m.identityConfidence ?? 0) >= 0.9 && (m.identityConfidence ?? 0) > (fragment.identityConfidence ?? 0) &&
        Math.hypot(m.point.x - fragment.point.x, m.point.y - fragment.point.y) >= m.apparentSize);
      if (box) identityOverride = box;
    }
    if (identityOverride) {
      // The residual is the *error* in our velocity prediction. Treating it
      // as velocity made a constant-speed track stop every other frame.
      const proposedVelocity = { x: (identityOverride.point.x - this.point.x) / dtSeconds,
        y: (identityOverride.point.y - this.point.y) / dtSeconds };
      const proposedSpeed = Math.hypot(proposedVelocity.x, proposedVelocity.y);
      const velocityScale = proposedSpeed > this.maxSpeedPerSecond ? this.maxSpeedPerSecond / proposedSpeed : 1;
      this.point = { ...identityOverride.point };
      this.velocity = { x: proposedVelocity.x * velocityScale, y: proposedVelocity.y * velocityScale };
      this.challenger = null; this.rememberSize(identityOverride); this.updatedAt = timeMs; this.measuredAt = timeMs;
      this.confidence = reportedConfidence(identityOverride, this.config);
      return { ...identityOverride, confidence: this.confidence, point: { ...this.point }, predicted: false,
        measurementPoint: { ...identityOverride.point } };
    }

    const immediateDetected = measurements.filter((measurement) => measurement.source === "detected" &&
      measurement.confidence >= this.config.immediateDetectedMinimumConfidence &&
      (measurement.apparentSize ?? 0) >= this.config.immediateDetectedMinimumSize &&
      (measurement.apparentSize ?? 0) <= this.config.immediateDetectedMaximumSize &&
      Math.hypot(measurement.point.x - predicted.x, measurement.point.y - predicted.y) <= this.config.immediateDetectedMaximumDistance)
      .sort((a, b) => identityQuality(b, this.config) - identityQuality(a, this.config))[0];
    if (immediateDetected) {
      this.point = { ...immediateDetected.point }; this.velocity = { x: 0, y: 0 }; this.challenger = null;
      this.rememberSize(immediateDetected);
      this.updatedAt = timeMs; this.measuredAt = timeMs; this.confidence = reportedConfidence(immediateDetected, this.config);
      return { ...immediateDetected, confidence: this.confidence, point: { ...this.point }, predicted: false,
        measurementPoint: { ...immediateDetected.point } };
    }

    // Continuity alone can trap the tracker on a stable hand or clothing edge.
    // Only a learned detection or a full-sized color component may challenge
    // that identity, and it must be motion-coherent for two consecutive frames.
    const distantIdentityCandidates = measurements.filter((measurement) =>
      canChallengeIdentity(measurement, this.config) &&
      Math.hypot(measurement.point.x - predicted.x, measurement.point.y - predicted.y) > gate)
      .sort((a, b) => challengerQuality(b, this.config) - challengerQuality(a, this.config));
    if (this.challenger) {
      const elapsedMs = timeMs - this.challenger.timeMs;
      const challengerGate = clamp(0.1 + Math.max(0, elapsedMs) / 1000 * 1.6, 0.1, 0.3);
      const coherent = distantIdentityCandidates.map((measurement) => ({ measurement,
        separation: Math.hypot(measurement.point.x - this.challenger!.measurement.point.x,
          measurement.point.y - this.challenger!.measurement.point.y) }))
        .filter((candidate) => elapsedMs > 0 && elapsedMs <= 250 && candidate.separation <= challengerGate)
        .sort((a, b) => challengerQuality(b.measurement, this.config) - challengerQuality(a.measurement, this.config))[0];
      if (coherent) {
        const challengerDtSeconds = elapsedMs / 1000;
        const velocity = { x: (coherent.measurement.point.x - this.challenger.measurement.point.x) / challengerDtSeconds,
          y: (coherent.measurement.point.y - this.challenger.measurement.point.y) / challengerDtSeconds };
        const challengerSpeed = Math.hypot(velocity.x, velocity.y);
        const velocityScale = challengerSpeed > this.maxSpeedPerSecond ? this.maxSpeedPerSecond / challengerSpeed : 1;
        this.point = { ...coherent.measurement.point };
        this.velocity = { x: velocity.x * velocityScale, y: velocity.y * velocityScale };
        this.rememberSize(coherent.measurement);
        this.challenger = null; this.updatedAt = timeMs; this.measuredAt = timeMs;
        this.confidence = reportedConfidence(coherent.measurement, this.config);
        return { ...coherent.measurement, confidence: this.confidence, point: { ...this.point }, predicted: false,
          measurementPoint: { ...coherent.measurement.point } };
      }
      if (elapsedMs > 250 || !distantIdentityCandidates.length) this.challenger = null;
    }
    if (!this.challenger && distantIdentityCandidates[0]) {
      this.challenger = { measurement: { ...distantIdentityCandidates[0], point: { ...distantIdentityCandidates[0].point } }, timeMs };
    }
    if (selected) {
      const residual = { x: selected.measurement.point.x - predicted.x, y: selected.measurement.point.y - predicted.y };
      const nextVelocity = { x: this.velocity.x + residual.x / dtSeconds * this.config.velocityCorrectionGain,
        y: this.velocity.y + residual.y / dtSeconds * this.config.velocityCorrectionGain };
      const nextSpeed = Math.hypot(nextVelocity.x, nextVelocity.y); const velocityScale = nextSpeed > this.maxSpeedPerSecond ? this.maxSpeedPerSecond / nextSpeed : 1;
      this.velocity = { x: nextVelocity.x * velocityScale, y: nextVelocity.y * velocityScale };
      this.point = { x: clamp(predicted.x + residual.x * this.config.measurementCorrectionGain, 0, 1),
        y: clamp(predicted.y + residual.y * this.config.measurementCorrectionGain, 0, 1) };
      this.rememberSize(selected.measurement);
      this.updatedAt = timeMs; this.measuredAt = timeMs; this.confidence = reportedConfidence(selected.measurement, this.config);
      return { ...selected.measurement, confidence: this.confidence, point: { ...this.point }, predicted: false,
        measurementPoint: { ...selected.measurement.point } };
    }
    if (timeMs - this.measuredAt <= this.maxGapMs) {
      // Only reflect a downward coast that crosses a visible floor.
      // The latest diameter is sqrt(box area / frame area), so multiply
      // by sqrt(width / height) for a vertical diameter in image space.
      if (floor && this.lastDiameter && this.velocity.y > 0) {
        const bottom = floor.y - 0.5 * this.lastDiameter * Math.sqrt(floor.aspect);
        if (this.point.y <= bottom && predicted.y > bottom) {
          predicted.y = bottom - (predicted.y - bottom) * 0.75;
          this.velocity.y *= -0.75;
        }
      }
      this.point = { x: clamp(predicted.x, 0, 1), y: clamp(predicted.y, 0, 1) }; this.updatedAt = timeMs;
      this.confidence *= Math.exp(-dtMs / 300);
      return { point: { ...this.point }, confidence: this.confidence, source: "interpolated", predicted: true };
    }
    this.point = null; this.velocity = { x: 0, y: 0 }; this.challenger = null; this.updatedAt = 0; this.measuredAt = 0; this.confidence = 0; this.apparentSize = null;
    const first = [...measurements].filter((measurement) => sourceReliability[measurement.source] > 0)
      .sort((a, b) => identityQuality(b, this.config) - identityQuality(a, this.config))[0];
    this.pending = first ? this.acquisitionStart(first, measurements, timeMs) : null;
    return null;
  }
}

import type { MotionObservation, Point } from "./types.ts";

type Reading = NonNullable<MotionObservation["intermediateBall"]>;

/** Check a ball-only sighting against the next full pass before using it.
 * Never create an endpoint, a wrist observation, or a crossing from it. */
export function checkedIntermediateBall(before: MotionObservation, after: MotionObservation): Reading | null {
  const reading = after.intermediateBall;
  if (!reading || !before.ball || !after.ball || !before.ballMeasured || !after.ballMeasured ||
    !before.playerDetected || !after.playerDetected || reading.confidence < 0.16 ||
    reading.timeMs <= before.timeMs || reading.timeMs >= after.timeMs || after.timeMs - before.timeMs > 150) return null;
  const { point } = reading;
  // A weak patch can jump sideways onto a hand for one frame. Keep
  // vertical rebounds and well-supported changes of direction.
  if (reading.confidence < 0.25 && (point.x < Math.min(before.ball.x, after.ball.x) - 0.06 ||
      point.x > Math.max(before.ball.x, after.ball.x) + 0.06)) return null;
  const plausible = (o: MotionObservation, position: Point) => {
    const elapsed = Math.abs(reading.timeMs - o.timeMs);
    // Allow for camera clock quantization, but reject a distant body lock.
    return Math.hypot(position.x - point.x, position.y - point.y) <= 0.055 + 3 * elapsed / 1000;
  };
  if (!plausible(before, before.ball) || !plausible(after, after.ball)) return null;
  return reading;
}

/** Rebuild the visible trail on every full pass, keeping verified ball-only
 * points between poses. Never draw a line across a lost track. */
export function ballTrajectory(history: readonly MotionObservation[], windowMs = 650): Point[] {
  const start = (history.at(-1)?.timeMs ?? 0) - windowMs;
  const path: Point[] = [];
  for (let i = history.length - 1; i >= 0; i--) {
    const current = history[i];
    if (!current.ball || current.timeMs <= start) break;
    path.push(current.ball);
    const reading = i > 0 && checkedIntermediateBall(history[i - 1], current);
    if (reading && reading.timeMs > start) path.push(reading.point);
  }
  return path.reverse();
}

/** Offset is relative to the hip center. An intervening observation can
 * change the crossing height and time, but only within the original segment. */
export function crossingGeometry(a: MotionObservation, b: MotionObservation, ax: number, bx: number) {
  const ratio = ax / (ax - bx);
  const linearY = a.ball!.y + (b.ball!.y - a.ball!.y) * ratio;
  const reading = checkedIntermediateBall(a, b);
  if (!reading || !ax || !bx) return { ratio, y: linearY };
  const t = (reading.timeMs - a.timeMs) / (b.timeMs - a.timeMs);
  const hip = (a.ball!.x - ax) * (1 - t) + (b.ball!.x - bx) * t;
  const mx = reading.point.x - hip;
  if (mx < Math.min(ax, bx) || mx > Math.max(ax, bx)) return { ratio, y: linearY };
  if (mx * ax <= 0) {
    const fraction = ax / (ax - mx);
    return { ratio: t * fraction, y: a.ball!.y + fraction * (reading.point.y - a.ball!.y) };
  }
  const fraction = mx / (mx - bx);
  return { ratio: t + (1 - t) * fraction, y: reading.point.y + fraction * (b.ball!.y - reading.point.y) };
}

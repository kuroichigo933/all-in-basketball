import { detectMoves, type MoveDetectionConfig } from "./detectMoves.ts";
import { selectCompletedLiveMove, type LiveMoveCursor } from "./liveMoveEvents.ts";
import { trackBallContinuity } from "./trackBall.ts";
import type { MotionObservation, MoveDetection } from "./types.ts";

export const LIVE_WINDOW_MS = 4_000;
export type EmittedMove = MoveDetection & { emittedAtMs: number };

/** The camera and offline live replay advance this exact same causal window. */
export class LiveSession {
  private history: MotionObservation[] = [];
  private cursor: LiveMoveCursor | null = null;
  private readonly config?: MoveDetectionConfig;

  constructor(config?: MoveDetectionConfig) {
    this.config = config;
  }

  update(observation: MotionObservation) {
    const { timeMs } = observation;
    const previous = this.history.at(-1);
    if (previous && previous.timeMs >= timeMs) throw new Error("Live timestamps must increase.");
    this.history.push(observation);
    while (timeMs - this.history[0].timeMs > LIVE_WINDOW_MS) this.history.shift();
    const tracked = trackBallContinuity(this.history);
    const move = selectCompletedLiveMove(detectMoves(tracked, this.config), timeMs, this.cursor);
    const completed = move ? { ...move, emittedAtMs: timeMs } : null;
    if (completed) this.cursor = completed;
    return { tracked, completed };
  }
}

/** No synthetic end frames or future gap fills: score only events the user saw. */
export function replayLiveMoves(observations: MotionObservation[], config?: MoveDetectionConfig): EmittedMove[] {
  const session = new LiveSession(config);
  const events: EmittedMove[] = [];
  for (const observation of observations) {
    const { completed } = session.update(observation);
    if (completed) events.push(completed);
  }
  return events;
}

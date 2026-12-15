import { evaluateDetections, matchDetections } from "./evaluate.ts";
import type { MoveDetectionConfig } from "./detectMoves.ts";
import { replayLiveMoves } from "./liveSession.ts";
import { replayBallTracking } from "./replayBallTracking.ts";
import type { OnlineBallTrackerConfig } from "./onlineBallTracker.ts";
import { assertUsableSampling } from "./sampling.ts";
import { filterBoundaryExcludedEvents, type AnalysisExport, type ValidationClip } from "./validation.ts";

/**
 * Diagnostic only. A camera session does not reset every 20 seconds. Keep the
 * tracker and settle window alive across consecutive, reviewed calibration
 * segments. This cannot restore vision-model state at a cut or add labels for
 * boundary-spanning events, so it never participates in release scoring.
 */
export function replayContinuousCalibration(
  segments: { clip: ValidationClip; data: AnalysisExport }[],
  toleranceMs?: number,
  moveConfig?: MoveDetectionConfig,
  ballConfig?: Partial<OnlineBallTrackerConfig>,
) {
  if (segments.length < 2) throw new Error("Continuous calibration requires at least two segments.");
  const [first] = segments;
  let offset = 0;
  const joined = segments.map(({ clip, data }, index) => {
    if (clip.split !== "calibration" || clip.sourceId !== first.clip.sourceId || clip.cohort !== first.clip.cohort ||
        !/^\d+$/.test(clip.segmentId) || Number(clip.segmentId) !== Number(first.clip.segmentId) + index) {
      throw new Error("Expected consecutive calibration segments from one source and cohort.");
    }
    const duration = clip.labelReview?.durationMs;
    const interval = data.sampleIntervalMs;
    if (!duration || interval !== first.data.sampleIntervalMs || data.observations[0]?.timeMs !== 0 ||
        Math.abs((data.observations.at(-1)?.timeMs ?? 0) - duration) > interval ||
        clip.expected.some((event) => event.endMs > duration)) {
      throw new Error(`Missing review duration or inconsistent sample timing in ${clip.id}.`);
    }
    assertUsableSampling(data.observations, interval, data.sampling);
    const shift = <T extends { startMs: number; endMs: number }>(event: T) =>
      ({ ...event, startMs: offset + event.startMs, endMs: offset + event.endMs });
    const part = {
      expected: clip.expected.map(shift),
      exclusions: (clip.boundaryExclusions ?? []).map(shift),
      // The next segment owns the shared instant; don't feed it twice.
      observations: data.observations.filter((o) => o.timeMs < duration ||
        (index === segments.length - 1 && o.timeMs === duration)).map((o) => ({ ...o, timeMs: o.timeMs + offset })),
    };
    offset += duration;
    return part;
  });
  const observations = joined.flatMap((part) => part.observations);
  assertUsableSampling(observations, first.data.sampleIntervalMs);
  const expected = joined.flatMap((part) => part.expected);
  const moves = replayLiveMoves(replayBallTracking(observations, ballConfig), moveConfig);
  const actual = filterBoundaryExcludedEvents(moves, { boundaryExclusions: joined.flatMap((part) => part.exclusions) });
  const matches = matchDetections(expected, actual, toleranceMs);
  return {
    sourceId: first.clip.sourceId, durationMs: offset, samples: observations.length,
    total: evaluateDetections(expected, actual, toleranceMs),
    missed: matches.unmatchedExpected.map((i) => expected[i]),
    spurious: matches.unmatchedActual.map((i) => actual[i]),
  };
}

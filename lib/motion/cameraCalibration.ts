import { evaluateDetections, matchDetections, matchMoveConfusions, type ExpectedMove } from "./evaluate.ts";
import { replayLiveMoves } from "./liveSession.ts";
import { filterBoundaryExcludedEvents, LIVE_MOVE_NAMES, type AnalysisExport, type ValidationManifest } from "./validation.ts";
import type { MotionObservation, MoveDetection } from "./types.ts";

/** Drop one in three full passes. Never reuse a reading tied to a dropped
 * predecessor, or retime a pose to fill the gap. This tests the live event
 * window, not the detector, which already saw all frames at capture time. */
export function reducedCadence(samples: readonly MotionObservation[], phase: 0 | 1 | 2, fullOnly: boolean) {
  return samples.flatMap((sample, i) => {
    if (i % 3 === phase) return [];
    const adjacent = i > 0 && (i - 1) % 3 !== phase;
    if (!adjacent) return [{ ...sample, acquisitionBox: undefined, intermediateBall: undefined }];
    return [fullOnly ? { ...sample, intermediateBall: undefined } : sample];
  });
}

function reviewWindows(input: unknown, sourceId: string, durationMs: number) {
  const notes = input as { sourceId?: string; reviewOnly?: boolean; windows?: unknown };
  if (!notes || notes.sourceId !== sourceId || notes.reviewOnly !== true ||
      !Array.isArray(notes.windows) || !notes.windows.length) throw new Error("Expected review-only notes from this source.");
  let previousEnd = -1;
  return notes.windows.map((item) => {
    if (!item || item.complete !== true || !Array.isArray(item.marks)) throw new Error("Finish every review window.");
    const startMs = Math.round(item.start * 1000), endMs = Math.round(item.end * 1000);
    if (!Number.isFinite(item.start) || !Number.isFinite(item.end) || startMs < 0 || startMs <= previousEnd ||
        endMs <= startMs || endMs > durationMs) throw new Error("Expected ordered non-overlapping windows inside the source.");
    previousEnd = endMs;
    const switches: ExpectedMove[] = [], sameHandMs: number[] = [], unclearMs: number[] = [];
    let previousMark = -1;
    for (const mark of item.marks) {
      if (!Number.isFinite(mark?.centerSeconds)) throw new Error("Invalid review timestamp.");
      const time = Math.round(mark.centerSeconds * 1000);
      if (time < startMs || time > endMs || time <= previousMark) throw new Error("Expected increasing marks inside each review window.");
      previousMark = time;
      if (mark.kind === "same-hand bounce") sameHandMs.push(time);
      else if (mark.kind === "unclear") unclearMs.push(time);
      else {
        const move = LIVE_MOVE_NAMES.find((name) => name === mark.kind);
        if (!move) throw new Error("Invalid review mark.");
        switches.push({ move, startMs: time, endMs: time });
      }
    }
    return { startMs, endMs, switches, sameHandMs, unclearMs };
  });
}

function report(labels: ExpectedMove[], moves: MoveDetection[], toleranceMs: number) {
  const matches = matchDetections(labels, moves, toleranceMs);
  return {
    total: evaluateDetections(labels, moves, toleranceMs),
    byClass: Object.fromEntries(LIVE_MOVE_NAMES.map((move) => [move, evaluateDetections(
      labels.filter((e) => e.move === move), moves.filter((e) => e.move === move), toleranceMs)])),
    missed: matches.unmatchedExpected.map((i) => labels[i]),
    extra: matches.unmatchedActual.map((i) => moves[i]),
  };
}

// The simulated webcam plays a single source from t=0. Source timing is
// approximate: wall clock and media clock can drift, unlike a paced export.
export function evaluateCameraCalibration(manifest: ValidationManifest, data: AnalysisExport,
  centerSeconds?: Record<string, number[]>, reviewNotes?: unknown, options?: { cadenceStress?: boolean }) {
  if (data.sampling?.strategy !== "live-throttled" || data.clip?.id !== "live-session" ||
      !Array.isArray(data.result?.moves)) throw new Error("Expected a live camera session export.");
  const first = manifest.clips[0];
  if (!first || !manifest.clips.some((c) => c.expected.length)) throw new Error("Expected labeled calibration clips.");
  let offset = 0;
  const joined = manifest.clips.map((clip, i) => {
    const duration = clip.labelReview?.durationMs;
    if (clip.split !== "calibration" || clip.sourceId !== first.sourceId || clip.cohort !== first.cohort ||
        !/^\d+$/.test(clip.segmentId) || Number(clip.segmentId) !== i || !duration) {
      throw new Error("Expected consecutive reviewed calibration segments from one source, starting at zero.");
    }
    const shift = <T extends { startMs: number; endMs: number }>(e: T) =>
      ({ ...e, startMs: offset + e.startMs, endMs: offset + e.endMs });
    const result = { labels: clip.expected.map(shift), exclusions: (clip.boundaryExclusions ?? []).map(shift) };
    offset += duration;
    return result;
  });
  const duration = data.observations.at(-1)?.timeMs ?? 0;
  if (duration < offset || (data.observations[0]?.timeMs ?? Infinity) > 250) throw new Error("Incomplete source coverage.");
  const expected = joined.flatMap((part) => part.labels);
  const boundaryExclusions = joined.flatMap((part) => part.exclusions);
  const centers = centerSeconds && Object.entries(centerSeconds).flatMap(([key, times]) => {
    const move = LIVE_MOVE_NAMES.find((name) => name === key);
    if (!move || !Array.isArray(times)) throw new Error("Invalid review class.");
    return times.map((seconds, i) => {
      const time = Math.round(seconds * 1000);
      if (!Number.isFinite(seconds) || time < 0 || time > offset || (i && seconds <= times[i - 1])) {
        throw new Error("Expected increasing center times in seconds within the reviewed source.");
      }
      return { move, startMs: time, endMs: time };
    });
  });
  // Compare annotations without looking at any predicted events. Neither
  // review replaces the other or changes how delivered detections score.
  function compareLabels(review: ExpectedMove[], labels = expected) {
    const eligible = filterBoundaryExcludedEvents(review, { boundaryExclusions });
    const match = matchMoveConfusions(labels, eligible, manifest.toleranceMs ?? 300);
    const substitutions = match.pairs.flatMap(({expectedIndex, actualIndex}) =>
      labels[expectedIndex].move === eligible[actualIndex].move ? []
        : [{ marked: labels[expectedIndex], reviewed: eligible[actualIndex] }]);
    return {
      markedCount: labels.length, eligibleReviewCount: eligible.length, excludedReviewCount: review.length - eligible.length,
      requiredFor95Recall: Math.ceil(labels.length * 0.95), sameClassMatches: match.pairs.length - substitutions.length,
      substitutions, markedOnly: match.unmatchedExpected.map((i) => labels[i]),
      reviewedOnly: match.unmatchedActual.map((i) => eligible[i]),
    };
  }
  const windowReviews = reviewNotes === undefined ? undefined : reviewWindows(reviewNotes, first.sourceId, offset)
    .map((w) => {
      const labels = expected.filter((label) => {
        const center = (label.startMs + label.endMs) / 2;
        return center >= w.startMs && center <= w.endMs;
      });
      return { ...w, agreement: w.unclearMs.length ? null : compareLabels(w.switches, labels) };
    });
  function score(moves: MoveDetection[]) {
    const within = moves.filter((m) => (m.startMs + m.endMs) / 2 <= offset);
    const marked = filterBoundaryExcludedEvents(within, { boundaryExclusions });
    // Media-clock settling time across every call the player saw,
    // including boundary events. This excludes inference and rendering.
    const delays = within.flatMap((m) => {
      if (!("emittedAtMs" in m) || typeof m.emittedAtMs !== "number" || !Number.isFinite(m.emittedAtMs) ||
          m.emittedAtMs < m.endMs || m.emittedAtMs > duration) return [];
      return [m.emittedAtMs - m.endMs];
    }).sort((a, b) => a - b);
    const middle = Math.floor(delays.length / 2);
    return {
      ...report(expected, marked, manifest.toleranceMs ?? 300),
      excluded: within.length - marked.length,
      emissionDelayMs: delays.length && delays.length === within.length ? {
        samples: delays.length,
        median: (delays[middle] + delays[Math.floor((delays.length - 1) / 2)]) / 2,
        p95: delays[Math.ceil(delays.length * 0.95) - 1], maximum: delays.at(-1)!,
      } : null,
      // Optional secondary audit counts every handoff including those at cuts.
      centerAudit: centers && report(centers, within.map((m) => {
        const center = (m.startMs + m.endMs) / 2;
        return { ...m, startMs: center, endMs: center };
      }), 300),
    };
  }
  const cadenceStress = options?.cadenceStress ? [false, true].flatMap(fullOnly =>
    ([0, 1, 2] as const).map(phase => {
      const samples = reducedCadence(data.observations, phase, fullOnly);
      return { phase, fullOnly, samples: samples.length,
        firstMs: samples[0]?.timeMs, lastMs: samples.at(-1)?.timeMs,
        replay: score(replayLiveMoves(samples)) };
    })) : undefined;
  return { diagnosticOnly: true, sourceId: first.sourceId, reviewedMs: offset, observedMs: duration, cadenceStress,
    samples: data.observations.length, labelAgreement: centers && compareLabels(centers), windowReviews,
    delivered: score(data.result.moves), replay: score(replayLiveMoves(data.observations)) };
}

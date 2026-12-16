import { auditBallSelection, evaluateBallIdentity, validateBallIdentityEvaluationLabels, type BallIdentityObservation } from "./evaluateBall.ts";
import { checkedIntermediateBall } from "./intermediateBall.ts";
import { LIVE_WINDOW_MS } from "./liveSession.ts";
import { trackBallContinuity } from "./trackBall.ts";
import type { AnalysisExport, ValidationClip } from "./validation.ts";

function indexSamples<T extends { timeMs: number }>(samples: T[], frames: unknown) {
  if (!Array.isArray(frames) || !frames.length || frames.length !== samples.length) {
    throw new Error("Frame index and observation counts disagree.");
  }
  let last = -1;
  return samples.map((observation, i) => {
    const n = frames[i]?.[1];
    if (!Number.isInteger(n) || n <= last || n >= 8191) throw new Error("Invalid or non-increasing frame index.");
    last = n;
    const timeMs = Math.round(n * 1000 / 30);
    if (!Number.isFinite(observation.timeMs) || Math.abs(timeMs - observation.timeMs) > 300) {
      throw new Error("Camera source clock drift exceeds 300 ms.");
    }
    return { ...observation, timeMs };
  });
}

/** Run one assignment across schedules. Adding independent reports could
 * credit a single captured frame twice when checks are close together. */
export function combineCameraLabels(clips: ValidationClip[], original: Record<string, unknown>,
  supplemental: Record<string, unknown>) {
  return Object.fromEntries(clips.map(({ id, labelReview }) => {
    const labels = validateBallIdentityEvaluationLabels([
      ...validateBallIdentityEvaluationLabels(original[id]),
      ...validateBallIdentityEvaluationLabels(supplemental[id]),
    ]);
    if (!labelReview || labels.some(l => l.timeMs >= labelReview.durationMs)) {
      throw new Error(`Camera labels outside reviewed interval: ${id}.`);
    }
    return [id, labels];
  }));
}

function cameraLabels(clips: ValidationClip[], labelsByClip: Record<string, unknown>) {
  let offset = 0;
  return clips.flatMap((clip) => {
    const duration = clip.labelReview?.durationMs;
    if (!duration || clip.split !== "calibration") throw new Error("Expected reviewed calibration clips.");
    const shifted = validateBallIdentityEvaluationLabels(labelsByClip[clip.id])
      .map((l) => ({ ...l, timeMs: offset + l.timeMs }));
    offset += duration;
    return shifted;
  });
}

/** Score the displayed circle only at its actual source frame. Missing
 * markers count as misses. A frame not audited is separately unsampled. */
export function scoreCameraOverlay(entries: unknown, clips: ValidationClip[], labelsByClip: Record<string, unknown>) {
  if (!Array.isArray(entries) || !entries.length) throw new Error("Missing overlay samples.");
  const labels = cameraLabels(clips, labelsByClip);
  let last = -1;
  const observations = entries.map((entry): BallIdentityObservation => {
    if (!Array.isArray(entry) || entry.length !== 2) throw new Error("Invalid overlay entry.");
    const [index, marker] = entry;
    if (!Number.isInteger(index) || index <= last || index >= 8191) throw new Error("Invalid overlay index.");
    last = index;
    if (marker !== null && ![marker?.x, marker?.y].every(v => Number.isFinite(v) && v >= 0 && v <= 1)) {
      throw new Error("Invalid overlay position.");
    }
    return { timeMs: Math.round(index * 1000 / 30), ball: marker };
  });
  const sampled = new Set(observations.map(o => o.timeMs));
  const visible = labels.filter(l => l.visibility === "visible");
  const exact = visible.filter(l => sampled.has(l.timeMs));
  return {
    diagnosticOnly: true, visibleLabels: visible.length, exactSamples: exact.length,
    unsampledMs: visible.filter(l => !sampled.has(l.timeMs)).map(l => l.timeMs),
    exact: exact.length ? evaluateBallIdentity(exact, observations, { timestampToleranceMs: 0 }).tracked : null,
  };
}

// The pixel detector only reads the camera canvas on valid player crops.
// No interpolation of ball coordinates, frame IDs or missed ground truth.
export function scoreIndexedCamera(data: AnalysisExport, frames: unknown,
  clips: ValidationClip[], labelsByClip: Record<string, unknown>, previewFrames?: unknown) {
  const indexed = indexSamples(data.observations.filter((o) => o.playerDetected), frames);
  const labels = cameraLabels(clips, labelsByClip);
  const visible = labels.filter((l) => l.visibility === "visible");
  const occluded = labels.filter((l) => l.visibility === "occluded");
  function score(observations: BallIdentityObservation[]) {
    const sampled = new Set(observations.map((o) => o.timeMs));
    const exact = visible.filter((l) => sampled.has(l.timeMs));
    const nearest = evaluateBallIdentity(labels, observations);
    const pastOnly = evaluateBallIdentity(labels, observations, { pastOnly: true });
    return {
      indexedFrames: observations.length, visibleLabels: visible.length, exactSamples: exact.length,
      exact: exact.length ? evaluateBallIdentity(exact, observations, { timestampToleranceMs: 0 }).tracked : null,
      nearest: nearest.tracked,
      localized: nearest.provenance.localized,
      raw: nearest.raw,
      occlusion: nearest.occlusion,
      // A visible ball one frame before/after an occlusion is not proof
      // of a lock during it. Report missing exact samples explicitly.
      exactOcclusion: occluded.length ?
        evaluateBallIdentity(occluded, observations, { timestampToleranceMs: 0 }).occlusion : null,
      // Same tolerance, no later frame allowed. This is capture time,
      // not paint latency. Verified history also requires the next pose.
      pastOnly: pastOnly.tracked,
      pastOnlyLocalized: pastOnly.provenance.localized,
    };
  }
  const primary = { ...score(indexed), selectionMissesMs: auditBallSelection(labels, indexed) };
  if (previewFrames === undefined) return primary;
  // The preview export records only a current-image match or null; it
  // does not include the stale point left on screen after a failed search.
  const attempts = indexSamples(data.previewSamples ?? [], previewFrames).map(({ timeMs, ball }) =>
    ({ timeMs, ball, ballMeasured: ball !== null, ballMeasurement: ball ?? undefined }));
  // A failed refresh leaves the old marker in place; only actual updates
  // supply a new location. Full observations win ties on the same pixels.
  const updates = attempts.filter((o) => o.ball !== null);
  function combined(extra: BallIdentityObservation[]) {
    const unique = new Map<number, BallIdentityObservation>();
    for (const o of [...extra, ...indexed]) unique.set(o.timeMs, o);
    return score(Array.from(unique.values()).sort((a, b) => a.timeMs - b.timeMs));
  }
  // Link by capture clock before indexing. Only count a reading if it was
  // actually attached and survived the next pose's continuity checks.
  const byClock = new Map(data.previewSamples?.map((s, i) => [s.timeMs, attempts[i]]));
  const verified: BallIdentityObservation[] = [];
  let attached = 0, start = 0;
  for (let i = 0; i < data.observations.length; i++) {
    const o = data.observations[i];
    if (!o.intermediateBall) continue;
    attached++;
    const { timeMs, point } = o.intermediateBall;
    const sample = byClock.get(timeMs);
    if (!sample?.ball || sample.ball.x !== point.x || sample.ball.y !== point.y) {
      throw new Error("Intermediate ball does not match the captured preview.");
    }
    // Use the same causal window as the camera. A multi-frame patch
    // excursion can only be rejected when we see its return.
    while (o.timeMs - data.observations[start].timeMs > LIVE_WINDOW_MS) start++;
    const recent = trackBallContinuity(data.observations.slice(start, i + 1));
    if (recent.length > 1 && checkedIntermediateBall(recent.at(-2)!, o)) verified.push(sample);
  }
  return { ...primary,
    withPreview: { attempts: attempts.length, updates: updates.length, ...combined(updates) },
    motionHistory: attached ? { attached, verified: verified.length, ...combined(verified) } : undefined };
}

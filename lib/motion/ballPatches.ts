import model from "./models/ball-patch-v1.json" with { type: "json" };
import temporal from "./models/ball-temporal-v1.json" with { type: "json" };
import triplet from "./models/ball-triplet-v1.json" with { type: "json" };
import { isPatchDetector, isTemporalPatch } from "./patchDetector.ts";
import type { BallMeasurement } from "./onlineBallTracker.ts";
import type { Point } from "./types.ts";

const { patchSize, diameter } = model;
const prepare = (input: typeof model) => input.layers.map(({ weights, bias }) => ({
  weights: new Float32Array(weights), bias: new Float32Array(bias),
}));

const stillLayers = prepare(model);
const temporalLayers = prepare(temporal);
const tripletLayers = prepare(triplet);

// Sharing one pose-scaled image between windows keeps the inner loop to
// contiguous dot products. No camera pixels leave the browser.
function score(values: Float32Array, scratch: Float32Array, layers: typeof stillLayers) {
  let input = values;
  let output = scratch;
  for (const { weights, bias } of layers) {
    const count = weights.length / bias.length;
    let k = 0;
    for (let neuron = 0; neuron < bias.length; neuron++) {
      let value = bias[neuron];
      for (let i = 0; i < count; i++) value += weights[k++] * input[i];
      output[neuron] = bias.length === 1 ? value : Math.max(0, value);
    }
    const swap = input;
    input = output;
    output = swap;
  }
  return input[0];
}

export type PatchPose = {
  leftShoulder?: Point; rightShoulder?: Point; leftHip: Point; rightHip: Point;
  leftWrist: Point; rightWrist: Point; leftKnee: Point; rightKnee: Point;
};

/** Match the ranker's full-box confidence threshold. Small or uncertain
 * detections still need an independent search, including on neutral balls. */
export function needsPatchSearch(boxes: readonly BallMeasurement[]) {
  return !boxes.some((box) => box.source === "detected" && !isPatchDetector(box.detectorId) &&
    box.confidence >= 0.35 && (box.apparentSize ?? 0) >= 0.035 && (box.apparentSize ?? 0) <= 0.14);
}

// A stationary ball between the hands produces little frame difference.
// Require the same disk on two differently aligned grids before preferring
// a weaker temporal result over a still patch (often shorts or a knee).
function heldBallPatch(rgba: Uint8ClampedArray, width: number, height: number, pose: PatchPose,
  prior: Uint8ClampedArray, candidates: readonly BallMeasurement[]) {
  const { leftWrist: left, rightWrist: right } = pose;
  if (!candidates.length || prior.length !== rgba.length ||
      (left.visibility ?? 0) <= 0.5 || (right.visibility ?? 0) <= 0.5 ||
      Math.max(left.y, right.y) >= Math.min(pose.leftHip.y, pose.rightHip.y)) return;
  const mid = { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 };
  const span = (a: Point, b: Point) => Math.hypot((a.x - b.x) * width, (a.y - b.y) * height);
  const fits = (m: BallMeasurement) => {
    const size = (m.apparentSize ?? 0) * Math.sqrt(width * height);
    return m.detectorId === temporal.id && m.confidence >= 0.75 && size >= 20 &&
      Math.abs(left.x - right.x) * width >= size * 0.6 && span(left, right) <= size * 1.65 &&
      (left.x - m.point.x) * (right.x - m.point.x) < 0 && span(m.point, mid) < size * 0.5;
  };
  const full = candidates.find(fits);
  if (!full) return;
  const local = detectBallPatches(rgba, width, height, pose, mid, prior).find(fits);
  if (local?.apparentSize && span(local.point, full.point) <= local.apparentSize * Math.sqrt(width * height) * 0.3) {
    // With almost no motion, the difference classifier can favor the
    // disk's rim. A strong overlapping still patch centers it better.
    const still = detectBallPatches(rgba, width, height, pose, mid)[0];
    if (still?.confidence >= 0.97 &&
        Math.max(span(still.point, local.point), span(still.point, full.point)) <= local.apparentSize * Math.sqrt(width * height) * 0.3) {
      return still;
    }
    return local.confidence > full.confidence ? local : full;
  }
}

/** At pickup a moving shoe can look like a disk. Prefer another actual
 * detection at the last measured position only when the player reaches
 * below the knees and the winner lies well beyond either hand. */
export function pickupPatch(pose: PatchPose, width: number, height: number, recent: Point,
  candidates: readonly BallMeasurement[], searchNear?: () => readonly BallMeasurement[]) {
  const best = candidates[0];
  if (!best?.apparentSize || !isTemporalPatch(best.detectorId) || best.confidence < 0.97) return;
  const size = best.apparentSize * Math.sqrt(width * height);
  const distance = (a: Point, b: Point) => Math.hypot((a.x - b.x) * width, (a.y - b.y) * height);
  const knee = Math.min(pose.leftKnee.y, pose.rightKnee.y);
  const wrists = [pose.leftWrist, pose.rightWrist];
  if (size < 20 || recent.y <= knee || best.point.y <= knee || distance(best.point, recent) < size * 2.5 ||
      wrists.some(w => distance(best.point, w) < size * 2)) return;
  const reaching = wrists.filter(w => (w.visibility ?? 0) > 0.5 && w.y > knee && distance(w, recent) < size * 1.5);
  if (!reaching.length) return;
  const fits = (m: BallMeasurement) => m.detectorId === temporal.id && m.point.y > knee &&
    distance(m.point, recent) < size * 0.65 && reaching.some(w => distance(w, m.point) < size * 1.35);
  // The full grid may put the center of a stationary disk between cells.
  // Recheck locally only on conflict, with a stricter acceptance threshold.
  return candidates.slice(1).find(m => m.confidence >= 0.8 && fits(m)) ??
    searchNear?.().find(m => m.confidence >= 0.9 && fits(m));
}

/** Only supply prior pixels for a recent, neutral, independently sized ball. */
export function searchBallPatches(rgba: Uint8ClampedArray, width: number, height: number, pose: PatchPose,
  prior?: Uint8ClampedArray | null, older?: Uint8ClampedArray | null, recent?: Point): BallMeasurement[] {
  if (prior && prior.length === rgba.length) {
    const temporal = detectBallPatches(rgba, width, height, pose, undefined, prior);
    const pickup = (candidates: BallMeasurement[]) => recent && pickupPatch(pose, width, height, recent,
      candidates, () => detectBallPatches(rgba, width, height, pose, recent, prior));
    if (temporal[0]?.confidence >= 0.97) {
      return [pickup(temporal) ?? temporal[0]];
    }
    const held = heldBallPatch(rgba, width, height, pose, prior, temporal);
    if (held) return [held];
    if (older?.length === rgba.length) {
      const edge = detectBallPatches(rgba, width, height, pose, undefined, prior, older)[0];
      if (edge?.confidence >= 0.995) return [pickup([edge, ...temporal]) ?? edge];
    }
  }
  return detectBallPatches(rgba, width, height, pose).filter((item) => item.confidence >= 0.65);
}

export function detectBallPatches(rgba: Uint8ClampedArray, width: number, height: number,
  pose: PatchPose, near?: Point, prior?: Uint8ClampedArray | null, older?: Uint8ClampedArray | null): BallMeasurement[] {
  const previous = prior?.length === rgba.length ? prior : null;
  const history = previous && older?.length === rgba.length ? older : null;
  const layers = history ? tripletLayers : previous ? temporalLayers : stillLayers;
  const detectorId = history ? triplet.id : previous ? temporal.id : model.id;
  const span = (a: Point, b: Point) => Math.hypot((a.x - b.x) * width, (a.y - b.y) * height);
  const shoulders = pose.leftShoulder && pose.rightShoulder ? span(pose.leftShoulder, pose.rightShoulder) : 0;
  const torso = pose.leftShoulder && pose.rightShoulder ?
    (span(pose.leftShoulder, pose.leftHip) + span(pose.rightShoulder, pose.rightHip)) / 2 : 0;
  const scale = Math.max(shoulders, span(pose.leftHip, pose.rightHip) * 1.55, torso * 0.64);
  if (width < 2 || height < 2 || !Number.isFinite(scale) || scale < 7 || rgba.length !== width * height * 4) return [];
  // A marker refresh has a measured starting point and only one
  // intervening frame. Bound that search to one player span per axis.
  const center = (pose.leftHip.x + pose.rightHip.x) * width / 2;
  const left = Math.max(0, near ? near.x * width - scale : center - scale * 2.5);
  const right = Math.min(width, near ? near.x * width + scale : center + scale * 2.5);
  const top = Math.max(0, near ? near.y * height - scale :
    Math.min(pose.leftHip.y, pose.rightHip.y, pose.leftWrist.y, pose.rightWrist.y) * height - scale * 0.7);
  const bottom = Math.min(height, near ? near.y * height + scale :
    Math.max(pose.leftKnee.y, pose.rightKnee.y) * height + scale * 1.65);
  if (!(right > left && bottom > top)) return [];
  const count = patchSize ** 2;
  const patch = new Float32Array(count * (history ? 3 : previous ? 2 : 1));
  const scratch = new Float32Array(layers[0].bias.length);
  const hits: { x: number; y: number; size: number; logit: number }[] = [];
  const size = scale * 0.8;
  if (history && size < 20) return [];
  const step = size / diameter;
  const cols = Math.ceil((right - left) / step) + patchSize;
  const rows = Math.ceil((bottom - top) / step) + patchSize;
  if (cols * rows > 16000) return [];
  const pixels = new Float32Array(cols * rows);
  const changes = previous ? new Float32Array(cols * rows) : null;
  const olderChanges = history ? new Float32Array(cols * rows) : null;
  const luma = (data: Uint8ClampedArray, i: number) => data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
  for (let j = 0; j < rows; j++) {
    const y = Math.min(height - 1.001, Math.max(0, top + (j - (patchSize - 1) / 2) * step - 0.5));
    const row = Math.floor(y) * width;
    const dy = y - Math.floor(y);
    for (let i = 0; i < cols; i++) {
      const x = Math.min(width - 1.001, Math.max(0, left + (i - (patchSize - 1) / 2) * step - 0.5));
      const offset = (row + Math.floor(x)) * 4;
      const dx = x - Math.floor(x);
      const below = offset + width * 4;
      const index = j * cols + i;
      pixels[index] = (luma(rgba, offset) * (1 - dx) + luma(rgba, offset + 4) * dx) * (1 - dy) +
        (luma(rgba, below) * (1 - dx) + luma(rgba, below + 4) * dx) * dy;
      if (changes && previous) {
        const old = (luma(previous, offset) * (1 - dx) + luma(previous, offset + 4) * dx) * (1 - dy) +
          (luma(previous, below) * (1 - dx) + luma(previous, below + 4) * dx) * dy;
        if (olderChanges && history) {
          const before = (luma(history, offset) * (1 - dx) + luma(history, offset + 4) * dx) * (1 - dy) +
            (luma(history, below) * (1 - dx) + luma(history, below + 4) * dx) * dy;
          changes[index] = Math.max(-2, Math.min(2, (pixels[index] - old) / 50));
          olderChanges[index] = Math.max(-2, Math.min(2, (pixels[index] - before) / 50));
        } else {
          changes[index] = Math.min(2, Math.abs(old - pixels[index]) / 40);
        }
      }
    }
  }
  // The signed differences help distinguish a partially visible ball from
  // the leg in front of it. Keep this extra pass off the floor and torso,
  // where a spurious hit can interrupt the rebound or handoff.
  const minY = (Math.min(pose.leftHip.y, pose.rightHip.y) - 0.03) * height;
  const maxY = (Math.max(pose.leftKnee.y, pose.rightKnee.y) + 0.01) * height;
  for (let j = 0; j < rows - patchSize; j++) for (let i = 0; i < cols - patchSize; i++) {
    if (history && !near && (top + j * step < minY || top + j * step > maxY ||
        Math.abs(left + i * step - center) > Math.min(0.23 * width, scale * 2))) continue;
    let sum = 0, sumSq = 0, k = 0;
    for (let v = 0; v < patchSize; v++) {
      const offset = (j + v) * cols + i;
      for (let u = 0; u < patchSize; u++) {
        const value = pixels[offset + u];
        if (changes) patch[count + k] = changes[offset + u];
        if (olderChanges) patch[count * 2 + k] = olderChanges[offset + u];
        patch[k++] = value;
        sum += value;
        sumSq += value * value;
      }
    }
    const mean = sum / count;
    const variance = sumSq / count - mean * mean;
    if (variance < 64) continue;
    const gain = 1 / Math.sqrt(variance + 144);
    for (let p = 0; p < count; p++) patch[p] = (patch[p] - mean) * gain;
    const logit = score(patch, scratch, layers);
    if (logit > -1) hits.push({ x: left + i * step, y: top + j * step, size, logit });
  }
  const output: BallMeasurement[] = [];
  for (const hit of hits.sort((a, b) => b.logit - a.logit)) {
    const point = { x: hit.x / width, y: hit.y / height };
    if (output.some((item) => span(item.point, point) < hit.size * 0.6)) continue;
    const confidence = 1 / (1 + Math.exp(-hit.logit));
    output.push({ point, confidence, source: "detected", detectorId,
      apparentSize: hit.size / Math.sqrt(width * height), appearanceConfidence: confidence });
    if (output.length === 3) break;
  }
  return output;
}

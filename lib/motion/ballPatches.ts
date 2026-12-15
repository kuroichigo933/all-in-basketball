import model from "./models/ball-patch-v1.json" with { type: "json" };
import type { BallMeasurement } from "./onlineBallTracker.ts";
import type { Point } from "./types.ts";

const { patchSize, diameter } = model;
const layers = model.layers.map(({ weights, bias }) => ({
  weights: new Float32Array(weights), bias: new Float32Array(bias),
}));

// Sharing one pose-scaled image between windows keeps the inner loop to
// contiguous dot products. No camera pixels leave the browser.
function score(values: Float32Array, scratch: Float32Array) {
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

export function detectBallPatches(rgba: Uint8ClampedArray, width: number, height: number, pose: PatchPose): BallMeasurement[] {
  const span = (a: Point, b: Point) => Math.hypot((a.x - b.x) * width, (a.y - b.y) * height);
  const shoulders = pose.leftShoulder && pose.rightShoulder ? span(pose.leftShoulder, pose.rightShoulder) : 0;
  const torso = pose.leftShoulder && pose.rightShoulder ?
    (span(pose.leftShoulder, pose.leftHip) + span(pose.rightShoulder, pose.rightHip)) / 2 : 0;
  const scale = Math.max(shoulders, span(pose.leftHip, pose.rightHip) * 1.55, torso * 0.64);
  if (width < 2 || height < 2 || !Number.isFinite(scale) || scale < 7 || rgba.length !== width * height * 4) return [];
  const center = (pose.leftHip.x + pose.rightHip.x) * width / 2;
  const left = Math.max(0, center - scale * 2.5);
  const right = Math.min(width, center + scale * 2.5);
  const top = Math.max(0, Math.min(pose.leftHip.y, pose.rightHip.y, pose.leftWrist.y, pose.rightWrist.y) * height - scale * 0.7);
  const bottom = Math.min(height, Math.max(pose.leftKnee.y, pose.rightKnee.y) * height + scale * 1.65);
  if (!(right > left && bottom > top)) return [];
  const count = patchSize ** 2;
  const patch = new Float32Array(count);
  const scratch = new Float32Array(layers[0].bias.length);
  const hits: { x: number; y: number; size: number; logit: number }[] = [];
  const size = scale * 0.8;
  const step = size / diameter;
  const cols = Math.ceil((right - left) / step) + patchSize;
  const rows = Math.ceil((bottom - top) / step) + patchSize;
  if (cols * rows > 16000) return [];
  const pixels = new Float32Array(cols * rows);
  const luma = (index: number) => rgba[index] * 0.299 + rgba[index + 1] * 0.587 + rgba[index + 2] * 0.114;
  for (let j = 0; j < rows; j++) {
    const y = Math.min(height - 1.001, Math.max(0, top + (j - (patchSize - 1) / 2) * step - 0.5));
    const row = Math.floor(y) * width;
    const dy = y - Math.floor(y);
    for (let i = 0; i < cols; i++) {
      const x = Math.min(width - 1.001, Math.max(0, left + (i - (patchSize - 1) / 2) * step - 0.5));
      const offset = (row + Math.floor(x)) * 4;
      const dx = x - Math.floor(x);
      const below = offset + width * 4;
      pixels[j * cols + i] = (luma(offset) * (1 - dx) + luma(offset + 4) * dx) * (1 - dy) +
        (luma(below) * (1 - dx) + luma(below + 4) * dx) * dy;
    }
  }
  for (let j = 0; j < rows - patchSize; j++) for (let i = 0; i < cols - patchSize; i++) {
    let sum = 0, sumSq = 0, k = 0;
    for (let v = 0; v < patchSize; v++) {
      const offset = (j + v) * cols + i;
      for (let u = 0; u < patchSize; u++) {
        const value = pixels[offset + u];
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
    const logit = score(patch, scratch);
    if (logit > -1) hits.push({ x: left + i * step, y: top + j * step, size, logit });
  }
  const output: BallMeasurement[] = [];
  for (const hit of hits.sort((a, b) => b.logit - a.logit)) {
    const point = { x: hit.x / width, y: hit.y / height };
    if (output.some((item) => span(item.point, point) < hit.size * 0.6)) continue;
    const confidence = 1 / (1 + Math.exp(-hit.logit));
    output.push({ point, confidence, source: "detected", detectorId: model.id,
      apparentSize: hit.size / Math.sqrt(width * height), appearanceConfidence: confidence });
    if (output.length === 3) break;
  }
  return output;
}

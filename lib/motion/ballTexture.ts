import type { Point } from "./types.ts";

/** Local block matching on a recent measured disk. Does not train appearance. */
export function matchBallTexture(before: Uint8ClampedArray, now: Uint8ClampedArray, width: number, height: number,
  center: Point, diameter: number) {
  if (!(diameter >= 16 && diameter <= 64) || before.length !== width * height * 4 ||
      now.length !== before.length || !Number.isFinite(center.x + center.y)) return;
  const x = Math.floor(center.x * width), y = Math.floor(center.y * height);
  const radius = Math.ceil(diameter * 0.42);
  if (x < radius || x >= width - radius || y < radius || y >= height - radius) return;
  const offsets: number[] = [], values: number[] = [];
  let sum = 0, squares = 0;
  for (let v = -4; v <= 4; v++) for (let u = -4; u <= 4; u++) {
    if (u * u + v * v > 16) continue;
    const offset = (Math.round(v * radius / 4) * width + Math.round(u * radius / 4)) * 4;
    // Sample green as a low-cost brightness proxy, not a target hue.
    const value = before[(y * width + x) * 4 + offset + 1];
    offsets.push(offset);
    values.push(value);
    sum += value;
    squares += value * value;
  }
  const count = values.length;
  // Reject flat source and target patches: they match almost anywhere.
  if (squares / count - (sum / count) ** 2 < 64) return;
  let score = 24, bx = x, by = y;
  const step = diameter / 9;
  for (let j = -18; j <= 18; j++) for (let i = -11; i <= 11; i++) {
    const cx = x + Math.round(i * step), cy = y + Math.round(j * step);
    if (cx < radius || cy < radius || cx >= width - radius || cy >= height - radius) continue;
    const base = (cy * width + cx) * 4 + 1;
    let error = 0, total = 0, squared = 0;
    for (let k = 0; k < count; k++) {
      const value = now[base + offsets[k]];
      total += value;
      squared += value * value;
      error += Math.min(50, Math.abs(values[k] - value));
    }
    if (squared / count - (total / count) ** 2 < 64) continue;
    const cost = error / count + (i * i + j * j) * 0.01;
    if (cost < score) { score = cost; bx = cx; by = cy; }
  }
  if (score < 24) return { point: { x: (bx + 0.5) / width, y: (by + 0.5) / height }, confidence: 1 - score / 32 };
}

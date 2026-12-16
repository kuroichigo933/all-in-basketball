/** Estimate highlight headroom from a small image of the whole scene.
 * Keep normal lighting untouched. Exclude isolated highlights and cap
 * the gain to avoid amplifying shadows or a completely covered lens. */
export function modelExposure(pixels: Uint8ClampedArray): number {
  if (pixels.length < 256 || pixels.length % 4 !== 0) return 1;
  const levels = new Uint32Array(256);
  for (let i = 0; i < pixels.length; i += 4) {
    levels[Math.max(pixels[i], pixels[i + 1], pixels[i + 2])]++;
  }
  let count = 0;
  for (let i = 255; i > 0; i--) {
    count += levels[i];
    if (count < pixels.length / 40) continue;
    if (i < 32 || i >= 200) return 1;
    return Math.min(1.6, 220 / i);
  }
  return 1;
}

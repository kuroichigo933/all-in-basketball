import type { Point } from "./types.ts";

export type NormalizedBounds = { left: number; top: number; right: number; bottom: number };
export type ColorBallCandidate = { center: Point; confidence: number; pixels: number; apparentSize: number; appearanceConfidence: number;
  detectorId?: string };

export function detectOrangeBallPixelCandidates(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  bounds: NormalizedBounds = { left: 0, top: 0, right: 1, bottom: 1 },
  previous: Point | null = null,
  maximumCandidates = 4,
): ColorBallCandidate[] {
  const mask = new Uint8Array(width * height); const visited = new Uint8Array(width * height);
  const left = Math.max(0, Math.floor(bounds.left * width)); const right = Math.min(width - 1, Math.ceil(bounds.right * width));
  const top = Math.max(0, Math.floor(bounds.top * height)); const bottom = Math.min(height - 1, Math.ceil(bounds.bottom * height));
  for (let y = top; y <= bottom; y += 1) for (let x = left; x <= right; x += 1) {
    const offset = (y * width + x) * 4; const r = rgba[offset]; const g = rgba[offset + 1]; const b = rgba[offset + 2];
    const max = Math.max(r, g, b); const min = Math.min(r, g, b);
    const orange = r > 55 && r > g * 1.28 && g > b * 1.02 && max - min > 28;
    // Warm lighting can shift an orange ball toward amber. Require strong
    // blue-channel separation so floorboards and skin stay out of this band.
    const amber = r > 100 && r > g * 1.1 && g > b * 1.65 && r - b > 68;
    if (orange || amber) mask[y * width + x] = 1;
  }
  const candidates: Array<{ candidate: ColorBallCandidate; score: number }> = [];
  const queueX = new Int32Array(width * height); const queueY = new Int32Array(width * height);
  for (let sy = top; sy <= bottom; sy += 1) for (let sx = left; sx <= right; sx += 1) {
    const start = sy * width + sx; if (!mask[start] || visited[start]) continue;
    let head = 0; let tail = 1; queueX[0] = sx; queueY[0] = sy; visited[start] = 1;
    let pixels = 0; let sumX = 0; let sumY = 0; let minX = sx; let maxX = sx; let minY = sy; let maxY = sy;
    while (head < tail) {
      const x = queueX[head]; const y = queueY[head]; head += 1; pixels += 1; sumX += x; sumY += y;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      // Basketball seams and motion blur can split one orange ball into thin,
      // disconnected islands. Join orange pixels across a one-pixel gap while
      // retaining the component's original pixels for fill/size scoring.
      for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) {
        if (!dx && !dy || Math.abs(dx) + Math.abs(dy) > 2) continue;
        const nx = x + dx; const ny = y + dy;
        if (nx < left || nx > right || ny < top || ny > bottom) continue; const index = ny * width + nx;
        if (mask[index] && !visited[index]) { visited[index] = 1; queueX[tail] = nx; queueY[tail] = ny; tail += 1; }
      }
    }
    if (pixels < 6 || pixels > Math.max(900, width * height * 0.007)) continue;
    const boxWidth = maxX - minX + 1; const boxHeight = maxY - minY + 1; const aspect = Math.min(boxWidth, boxHeight) / Math.max(boxWidth, boxHeight);
    const fill = pixels / (boxWidth * boxHeight); if (aspect < 0.45 || fill < 0.28) continue;
    const center = { x: sumX / pixels / width, y: sumY / pixels / height };
    const continuity = previous ? Math.max(0, 1 - Math.hypot(center.x - previous.x, center.y - previous.y) * 3) : 0.5;
    const apparentSize = Math.sqrt(pixels / (width * height));
    const sizeScore = Math.min(1, pixels / 45); const score = aspect * 0.3 + fill * 0.25 + continuity * 0.3 + sizeScore * 0.15;
    const appearanceConfidence = aspect * 0.5 + fill * 0.3 + sizeScore * 0.2;
    candidates.push({ candidate: { center, confidence: Math.min(0.72, Math.max(0.12, score * 0.72)), pixels,
      apparentSize, appearanceConfidence }, score });
  }
  return candidates.sort((a, b) => b.score - a.score || b.candidate.pixels - a.candidate.pixels)
    .slice(0, Math.max(0, maximumCandidates)).map(({ candidate }) => candidate);
}

export function detectOrangeBallPixels(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  bounds: NormalizedBounds = { left: 0, top: 0, right: 1, bottom: 1 },
  previous: Point | null = null,
): ColorBallCandidate | null {
  return detectOrangeBallPixelCandidates(rgba, width, height, bounds, previous, 1)[0] ?? null;
}

/** Color-neutral circular edge proposals for a stationary or slowly moving ball.
 * Temporal association and the pose-relative ranker remain responsible for
 * identity; this pass only ensures a plausible round object is not invisible
 * merely because its hue differs from an orange basketball. */
export function detectRoundBallPixelCandidates(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  bounds: NormalizedBounds = { left: 0, top: 0, right: 1, bottom: 1 },
  previous: Point | null = null,
  maximumCandidates = 6,
): ColorBallCandidate[] {
  if (maximumCandidates <= 0 || rgba.length !== width * height * 4 || width < 16 || height < 16) return [];
  const luminance = new Float32Array(width * height);
  for (let index = 0; index < luminance.length; index += 1) {
    const offset = index * 4;
    luminance[index] = rgba[offset] * 0.299 + rgba[offset + 1] * 0.587 + rgba[offset + 2] * 0.114;
  }
  const left = Math.max(0, Math.floor(bounds.left * width)); const right = Math.min(width - 1, Math.ceil(bounds.right * width));
  const top = Math.max(0, Math.floor(bounds.top * height)); const bottom = Math.min(height - 1, Math.ceil(bounds.bottom * height));
  const directions = Array.from({ length: 16 }, (_, index) => {
    const angle = index * Math.PI * 2 / 16; return { x: Math.cos(angle), y: Math.sin(angle) };
  });
  const minimumDimension = Math.min(width, height);
  const radii = [0.022, 0.032, 0.044, 0.058].map((fraction) => Math.max(4, Math.round(minimumDimension * fraction)))
    .filter((radius, index, values) => values.indexOf(radius) === index);
  const proposals: Array<{ candidate: ColorBallCandidate; radius: number; score: number }> = [];
  for (const radius of radii) {
    const margin = Math.ceil(radius * 1.3);
    // Every probe is inside the margin. Precompute integer offsets once per
    // radius instead of rounding and clamping 32 samples for every center.
    const offsets = (factor: number) => directions.map(({ x, y }) =>
      Math.round(y * radius * factor) * width + Math.round(x * radius * factor));
    const inside = offsets(0.62);
    const outside = offsets(1.22);
    for (let y = Math.max(top + margin, margin); y <= Math.min(bottom - margin, height - margin - 1); y += 2) {
      for (let x = Math.max(left + margin, margin); x <= Math.min(right - margin, width - margin - 1); x += 2) {
        let absoluteDifference = 0; let signedDifference = 0; let strongEdges = 0;
        const index = y * width + x;
        for (let k = 0; k < directions.length; k++) {
          const difference = luminance[index + inside[k]] - luminance[index + outside[k]]; const magnitude = Math.abs(difference);
          absoluteDifference += magnitude; signedDifference += difference;
          if (magnitude >= 12) strongEdges += 1;
        }
        const meanEdge = absoluteDifference / directions.length;
        const coverage = strongEdges / directions.length;
        const polarityCoherence = absoluteDifference ? Math.abs(signedDifference) / absoluteDifference : 0;
        if (meanEdge < 11 || coverage < 0.5 || polarityCoherence < 0.22) continue;
        const center = { x: x / width, y: y / height };
        const continuity = previous ? Math.max(0, 1 - Math.hypot(center.x - previous.x, center.y - previous.y) * 3) : 0.35;
        const edgeScore = Math.min(1, meanEdge / 45);
        const score = edgeScore * 0.42 + coverage * 0.34 + polarityCoherence * 0.14 + continuity * 0.1;
        const pixels = Math.PI * radius * radius;
        proposals.push({ radius, score, candidate: { center, confidence: Math.min(0.52, Math.max(0.1, score * 0.58)),
          pixels, apparentSize: Math.sqrt(pixels / (width * height)),
          appearanceConfidence: edgeScore * 0.45 + coverage * 0.4 + polarityCoherence * 0.15,
          detectorId: "radial-appearance-v1" } });
      }
    }
  }
  const selected: Array<{ candidate: ColorBallCandidate; radius: number }> = [];
  for (const proposal of proposals.sort((a, b) => b.score - a.score || b.radius - a.radius)) {
    if (selected.some((existing) => {
      const distancePixels = Math.hypot((existing.candidate.center.x - proposal.candidate.center.x) * width,
        (existing.candidate.center.y - proposal.candidate.center.y) * height);
      return distancePixels < Math.max(existing.radius, proposal.radius) * 0.85;
    })) continue;
    selected.push(proposal);
    if (selected.length >= Math.max(0, maximumCandidates)) break;
  }
  return selected.map(({ candidate }) => candidate);
}

export function detectMovingBallPixelCandidates(
  rgba: Uint8ClampedArray,
  previousRgba: Uint8ClampedArray | null,
  width: number,
  height: number,
  bounds: NormalizedBounds = { left: 0, top: 0, right: 1, bottom: 1 },
  previous: Point | null = null,
  maximumCandidates = 5,
  olderRgba: Uint8ClampedArray | null = null,
): ColorBallCandidate[] {
  if (maximumCandidates <= 0 || !previousRgba || previousRgba.length !== rgba.length || rgba.length !== width * height * 4) return [];
  const mask = new Uint8Array(width * height);
  const temporalMask = olderRgba && olderRgba.length === rgba.length ? new Uint8Array(width * height) : null;
  const left = Math.max(0, Math.floor(bounds.left * width)); const right = Math.min(width - 1, Math.ceil(bounds.right * width));
  const top = Math.max(0, Math.floor(bounds.top * height)); const bottom = Math.min(height - 1, Math.ceil(bounds.bottom * height));
  for (let y = top; y <= bottom; y += 1) for (let x = left; x <= right; x += 1) {
    const offset = (y * width + x) * 4; const r = rgba[offset]; const g = rgba[offset + 1]; const b = rgba[offset + 2];
    const difference = (Math.abs(r - previousRgba[offset]) + Math.abs(g - previousRgba[offset + 1]) + Math.abs(b - previousRgba[offset + 2])) / 3;
    const olderDifference = olderRgba && olderRgba.length === rgba.length
      ? (Math.abs(r - olderRgba[offset]) + Math.abs(g - olderRgba[offset + 1]) + Math.abs(b - olderRgba[offset + 2])) / 3
      : difference;
    if (difference > 22 && olderDifference > 18) mask[y * width + x] = 1;
    // A slowly moving or briefly held ball can be identical to the immediately
    // previous frame while still differing from the older frame. Preserve that
    // longer-baseline evidence as a separate, lower-confidence component pass;
    // mixing it into the primary mask would merge the current ball with ghosts.
    if (temporalMask && olderDifference > 22) temporalMask[y * width + x] = 1;
  }
  const primaryCandidates: Array<{ candidate: ColorBallCandidate; score: number }> = [];
  const supplementalCandidates: Array<{ candidate: ColorBallCandidate; score: number }> = [];
  const queueX = new Int32Array(width * height); const queueY = new Int32Array(width * height);
  const collect = (componentMask: Uint8Array, output: Array<{ candidate: ColorBallCandidate; score: number }>,
    confidenceScale: number, requireCurrentContrast: boolean, bridgeGaps: boolean) => {
    const visited = new Uint8Array(width * height);
    for (let sy = top; sy <= bottom; sy += 1) for (let sx = left; sx <= right; sx += 1) {
      const start = sy * width + sx; if (!componentMask[start] || visited[start]) continue;
      let head = 0; let tail = 1; queueX[0] = sx; queueY[0] = sy; visited[start] = 1;
      let pixels = 0; let sumX = 0; let sumY = 0; let sumLuminance = 0; let minX = sx; let maxX = sx; let minY = sy; let maxY = sy;
      while (head < tail) {
        const x = queueX[head]; const y = queueY[head]; head += 1; pixels += 1; sumX += x; sumY += y;
        const colorOffset = (y * width + x) * 4; sumLuminance += rgba[colorOffset] * 0.299 + rgba[colorOffset + 1] * 0.587 + rgba[colorOffset + 2] * 0.114;
        minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
        const radius = bridgeGaps ? 2 : 1;
        for (let dy = -radius; dy <= radius; dy += 1) for (let dx = -radius; dx <= radius; dx += 1) {
          if ((!dx && !dy) || Math.abs(dx) + Math.abs(dy) > radius) continue;
          const nx = x + dx; const ny = y + dy;
          if (nx < left || nx > right || ny < top || ny > bottom) continue; const index = ny * width + nx;
          if (componentMask[index] && !visited[index]) { visited[index] = 1; queueX[tail] = nx; queueY[tail] = ny; tail += 1; }
        }
      }
      if (pixels < 5 || pixels > 750) continue;
      const boxWidth = maxX - minX + 1; const boxHeight = maxY - minY + 1; const aspect = Math.min(boxWidth, boxHeight) / Math.max(boxWidth, boxHeight);
      const fill = pixels / (boxWidth * boxHeight); if (aspect < 0.42 || fill < 0.22) continue;
      const center = { x: sumX / pixels / width, y: sumY / pixels / height };
      let borderLuminance = 0; let borderPixels = 0;
      for (let y = Math.max(top, minY - 2); y <= Math.min(bottom, maxY + 2); y += 1) for (let x = Math.max(left, minX - 2); x <= Math.min(right, maxX + 2); x += 1) {
        if (x >= minX && x <= maxX && y >= minY && y <= maxY) continue; const offset = (y * width + x) * 4;
        borderLuminance += rgba[offset] * 0.299 + rgba[offset + 1] * 0.587 + rgba[offset + 2] * 0.114; borderPixels += 1;
      }
      const contrast = borderPixels ? Math.min(1, Math.abs(sumLuminance / pixels - borderLuminance / borderPixels) / 80) : 0;
      // Old-position ghosts contain today's background pixels and have almost
      // no current-frame contrast. This gate retains a real held ball while
      // suppressing those stale silhouettes from the longer-baseline pass.
      if (requireCurrentContrast && contrast < 0.1) continue;
      const continuity = previous ? Math.max(0, 1 - Math.hypot(center.x - previous.x, center.y - previous.y) * 3.5) : 0.35;
      const apparentSize = Math.sqrt(pixels / (width * height));
      const sizeScore = Math.exp(-0.5 * (Math.log(pixels / 70) / 1.1) ** 2);
      const score = (aspect * 0.2 + fill * 0.12 + continuity * 0.2 + sizeScore * 0.24 + contrast * 0.24) * confidenceScale;
      const appearanceConfidence = aspect * 0.35 + fill * 0.15 + sizeScore * 0.25 + contrast * 0.25;
      output.push({ candidate: { center, confidence: Math.min(0.68, Math.max(0.08, score * 0.7)), pixels,
        apparentSize, appearanceConfidence }, score });
    }
  };
  collect(mask, primaryCandidates, 1, false, false);
  if (temporalMask) collect(temporalMask, supplementalCandidates, 0.82, true, true);
  const selected: ColorBallCandidate[] = [];
  // Never let experimental longer-baseline evidence evict a candidate that
  // the proven two-frame detector would have emitted.
  selected.push(...primaryCandidates.sort((a, b) => b.score - a.score || b.candidate.pixels - a.candidate.pixels)
    .slice(0, Math.max(0, maximumCandidates)).map(({ candidate }) => candidate));
  const primaryCount = selected.length;
  for (const { candidate } of supplementalCandidates.sort((a, b) => b.score - a.score || b.candidate.pixels - a.candidate.pixels)) {
    if (selected.some((existing) => Math.hypot(existing.center.x - candidate.center.x, existing.center.y - candidate.center.y) < 0.012)) continue;
    selected.push(candidate);
    if (selected.length >= primaryCount + Math.ceil(Math.max(0, maximumCandidates) / 2)) break;
  }
  return selected;
}

export function detectMovingBallPixels(
  rgba: Uint8ClampedArray,
  previousRgba: Uint8ClampedArray | null,
  width: number,
  height: number,
  bounds: NormalizedBounds = { left: 0, top: 0, right: 1, bottom: 1 },
  previous: Point | null = null,
): ColorBallCandidate | null {
  return detectMovingBallPixelCandidates(rgba, previousRgba, width, height, bounds, previous, 1)[0] ?? null;
}

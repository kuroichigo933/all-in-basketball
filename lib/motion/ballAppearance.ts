import { isPatchDetector } from "./patchDetector.ts";
import type { BallMeasurement } from "./onlineBallTracker.ts";
import { detectRoundBallPixelCandidates, type NormalizedBounds } from "./colorBall.ts";
import type { Point } from "./types.ts";

const isFullBox = (box: BallMeasurement) => box.source === "detected" &&
  !isPatchDetector(box.detectorId) && (box.apparentSize ?? 0) > 0.035;

export const APPEARANCE_ID = "session-appearance-v1";
type Sample = { red: number; blue: number; light: number; size: number };

const median = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1];

// A resting ball can lose the object score when the player walks in front
// of it. Recheck the same pixels, not just the last known coordinates.
type Disk = { point: Point; size: number; timeMs: number };
type Texture = { values: number[]; mean: number; spread: number };

function diskTexture(rgba: Uint8ClampedArray, width: number, height: number, { point, size }: Disk): Texture | undefined {
  const values: number[] = [];
  let sum = 0, squares = 0, chroma = 0;
  for (let v = -4; v <= 4; v++) for (let u = -4; u <= 4; u++) {
    if (u * u + v * v > 18) continue;
    const x = Math.floor(point.x * width + u * size * 0.12);
    const y = Math.floor(point.y * height + v * size * 0.12);
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const i = (y * width + x) * 4;
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    const luma = (r + 2 * g + b) / 4;
    chroma += Math.max(r, g, b) - Math.min(r, g, b);
    sum += luma;
    squares += luma * luma;
    values.push(luma);
  }
  const mean = sum / values.length;
  const spread = Math.sqrt(squares / values.length - mean * mean);
  // Flat patches can match anywhere. Colorful balls have a separate,
  // translation-tolerant appearance search.
  if (spread >= 12 && chroma < values.length * 30) return { values, mean, spread };
}

function matchesTexture(a: Texture, b: Texture) {
  let error = 0, covariance = 0;
  for (let i = 0; i < a.values.length; i++) {
    error += Math.abs(a.values[i] - b.values[i]);
    covariance += (a.values[i] - a.mean) * (b.values[i] - b.mean);
  }
  const correlation = covariance / (a.values.length * a.spread * b.spread);
  if (error <= 8 * a.values.length && correlation >= 0.88) return Math.min(1, correlation);
  // A passing leg can uncover or hide one edge of a stationary disk.
  // Accept only if at least 85% of the *same* pixels barely changed,
  // including real contrast (not a flat wall with one moving edge).
  const stable = a.values.filter((value, i) => Math.abs(value - b.values[i]) <= 8);
  if (stable.length < a.values.length * 0.85) return 0;
  const mean = stable.reduce((sum, value) => sum + value, 0) / stable.length;
  const variance = stable.reduce((sum, value) => sum + (value - mean) ** 2, 0) / stable.length;
  return variance >= 16 ** 2 ? stable.length / a.values.length : 0;
}

// Opponent channels suppress neutral brightness changes. Luminance keeps
// shadows and skin from looking like the reference under indoor lighting.
export class BallAppearance {
  private anchors: Sample[] = [];
  private tapped = false;
  private lastAnchor = -Infinity;
  private lastDisk?: Disk & { texture?: Texture };
  private frameWidth = 0;
  private frameHeight = 0;

  reset() {
    this.tapped = false;
    this.anchors = [];
    this.lastAnchor = -Infinity;
    this.lastDisk = undefined;
  }

  /** An explicit live correction can initialize appearance without two
   * model boxes. Require a separate, centered circular edge and a compact
   * match in these pixels. A tap alone never creates a measurement. */
  sampleTap(rgba: Uint8ClampedArray, width: number, height: number, timeMs: number, point: Point) {
    const margin = 0.16 * Math.sqrt(width * height);
    const bounds = { left: point.x - margin / width, right: point.x + margin / width,
      top: point.y - margin / height, bottom: point.y + margin / height };
    const scale = Math.sqrt(width * height);
    const nearTap = (center: Point, diameter: number) =>
      Math.hypot((center.x - point.x) * width, (center.y - point.y) * height) <= diameter * 0.4;
    const round = detectRoundBallPixelCandidates(rgba, width, height, bounds, point, 8)
      .find((c) => c.apparentSize >= 0.032 && c.apparentSize <= 0.14 &&
        c.appearanceConfidence >= 0.7 && nearTap(c.center, c.apparentSize * scale));
    if (!round) return false;
    const diameter = round.apparentSize * scale * 2 / Math.sqrt(Math.PI);
    const sample = new BallAppearance();
    sample.frameWidth = width;
    sample.frameHeight = height;
    sample.remember(rgba, width, height, round.center, diameter, timeMs);
    sample.tapped = true;
    const [match] = sample.find(rgba, width, height, timeMs, [], bounds);
    if (!match || match.confidence < 0.4 || !nearTap(match.point, diameter)) return false;
    this.reset();
    this.frameWidth = width;
    this.frameHeight = height;
    this.lastAnchor = timeMs;
    this.anchors = sample.anchors;
    this.tapped = true;
    return true;
  }

  /** Check this frame before deferring a slow object pass. Neither a tap
   * nor a previous measurement by itself is sufficient. */
  strongMatch(rgba: Uint8ClampedArray, width: number, height: number, timeMs: number, previous: Point) {
    if (this.tapped || this.anchors.length < 3 || timeMs - this.lastAnchor > 180 ||
        timeMs <= this.lastAnchor || width !== this.frameWidth || height !== this.frameHeight) return;
    const { size, red, blue } = this.reference();
    if (Math.hypot(red, blue) < 40) return;
    const [match] = this.find(rgba, width, height, timeMs, [], {
      left: previous.x - 3 * size / width, right: previous.x + 3 * size / width,
      top: previous.y - 3 * size / height, bottom: previous.y + 3 * size / height,
    });
    if (match && match.confidence >= 0.25 &&
        Math.hypot((match.point.x - previous.x) * width, (match.point.y - previous.y) * height) <= 2 * size) return match;
  }

  private remember(rgba: Uint8ClampedArray, width: number, height: number, point: Point, size: number, timeMs: number) {
    const radius = Math.max(1, Math.round(size * 0.24));
    const x = Math.floor(point.x * width);
    const y = Math.floor(point.y * height);
    if (x < radius || x >= width - radius || y < radius || y >= height - radius) return;
    const red: number[] = [], blue: number[] = [], light: number[] = [];
    const step = Math.max(1, Math.floor(radius / 3));
    for (let v = -radius; v <= radius; v += step) for (let u = -radius; u <= radius; u += step) {
      if (u * u + v * v > radius * radius) continue;
      const k = ((y + v) * width + x + u) * 4;
      const r = rgba[k], g = rgba[k + 1], b = rgba[k + 2];
      red.push(r - g);
      blue.push(b - g);
      light.push((r + 2 * g + b) / 4);
    }
    this.anchors.push({ red: median(red), blue: median(blue), light: median(light), size });
    if (this.anchors.length > 15) this.anchors.shift();
    this.lastAnchor = timeMs;
  }

  /** Prefer temporal patches when a recent model-confirmed disk has
   * little chroma. Do not switch an established colorful ball on an
   * isolated low-saturation frame or a single tap. */
  canUseTemporalPatches(timeMs: number) {
    const age = timeMs - this.lastAnchor;
    // An established size and low chroma can still select the temporal
    // classifier through several rapid passes without a fresh object box.
    // This never supplies a position or extends the appearance reference.
    const stableScale = this.anchors.length >= 6 && this.anchors.slice(-6).every(s =>
      s.size >= 20 && Math.hypot(s.red, s.blue) < 30);
    if (this.anchors.length < 3 || !(age >= 0 && age <= (stableScale ? 6000 : 2000))) return false;
    const { red, blue, size } = this.reference();
    // On small disks the difference image tends to merge the ball and
    // the moving hand. Use the independent box scale in analysis pixels.
    return size >= 20 && Math.hypot(red, blue) < 30;
  }

  private reference() {
    return {
      red: median(this.anchors.map((s) => s.red)), blue: median(this.anchors.map((s) => s.blue)),
      light: median(this.anchors.map((s) => s.light)), size: median(this.anchors.map((s) => s.size)),
    };
  }

  // Only search for a partial disk after the normal reference and object
  // passes fail. A recent, distinctive reference can also supply *negative*
  // evidence: don't acquire a moving leg when no patch resembles the ball.
  recover(rgba: Uint8ClampedArray, width: number, height: number, timeMs: number, boxes: BallMeasurement[],
    bounds: NormalizedBounds, previous: Point | null, motion: readonly Point[] = [], hips?: readonly [Point, Point]) {
    const candidates = this.find(rgba, width, height, timeMs, boxes, bounds);
    // A weak distant match may be a court logo when a leg hides the
    // ball. Try the local fragment search before accepting a jump of
    // several ball diameters. Keep strong sightings and vertical bounces.
    const match = candidates[0];
    if (previous && match?.apparentSize && match.confidence < 0.25) {
      const diameter = match.apparentSize * Math.sqrt(width * height);
      if (Math.abs(match.point.x - previous.x) * width > 2.25 * diameter) candidates.pop();
    }
    if (candidates.length || !previous || boxes.some(isFullBox)) return { candidates, likelyHidden: false };
    return this.partialDisk(rgba, width, height, timeMs, bounds, previous, motion, hips);
  }

  // Share fragment matching with the display without calling find(), which
  // mutates the reference clock and resting-disk state. Never supply motion
  // evidence for pixels that have not gone through a detector pass.
  displayMatch(rgba: Uint8ClampedArray, width: number, height: number, timeMs: number,
    bounds: NormalizedBounds, previous: Point) {
    const [match] = this.displayMatches(rgba, width, height, bounds);
    if (match?.confidence >= 0.18) return match;
    return this.partialDisk(rgba, width, height, timeMs, bounds, previous, []).candidates[0];
  }

  private partialDisk(rgba: Uint8ClampedArray, width: number, height: number, timeMs: number,
    bounds: NormalizedBounds, previous: Point, motion: readonly Point[], hips?: readonly [Point, Point]) {
    const candidates: BallMeasurement[] = [];
    const fallback = { candidates, likelyHidden: false };
    if (this.anchors.length < 3 || timeMs < this.lastAnchor || timeMs - this.lastAnchor > 400 ||
        width !== this.frameWidth || height !== this.frameHeight || rgba.length !== width * height * 4) return fallback;

    const { red, blue, light, size } = this.reference();
    const chroma = Math.hypot(red, blue);
    if (chroma < 40 || size < 10) return fallback;
    // At ~10-15 Hz a bounce can reverse vertically, but crossing the entire
    // stance in one frame is unlikely. Bound the search in pixel coordinates.
    const x0 = previous.x * width, y0 = previous.y * height;
    const left = Math.max(0, Math.floor(Math.max(bounds.left * width, x0 - size * 1.85)));
    const right = Math.min(width, Math.ceil(Math.min(bounds.right * width, x0 + size * 1.85)));
    const top = Math.max(0, Math.floor(Math.max(bounds.top * height, y0 - size * 3)));
    const bottom = Math.min(height, Math.ceil(Math.min(bounds.bottom * height, y0 + size * 3)));
    if (right - left < size || bottom - top < size) return fallback;
    const stride = right - left + 1;
    const mask = new Uint32Array(stride * (bottom - top + 1));
    for (let y = top; y < bottom; y++) {
      let sum = 0;
      for (let x = left; x < right; x++) {
        const i = (y * width + x) * 4;
        const r = rgba[i] - rgba[i + 1], b = rgba[i + 2] - rgba[i + 1];
        const value = rgba[i + 1] + (r + b) / 4;
        const magnitude = Math.sqrt(r * r + b * b);
        // Compare hue and saturation under variable light. The dot product
        // rejects opposite hues which have the same perpendicular error.
        if (value >= light * 0.35 && value <= light * 1.27 && r * red + b * blue > 0 &&
          magnitude >= chroma * 0.53 && magnitude <= chroma * 1.5 && magnitude * light >= 0.94 * chroma * value &&
          Math.abs(r * blue - b * red) <= 34 * magnitude) sum++;
        const j = (y + 1 - top) * stride + x + 1 - left;
        mask[j] = mask[j - stride] + sum;
      }
    }
    const radius = Math.round(size * 0.2);
    const offset = radius * stride;
    let best = 0, cx = 0, cy = 0;
    for (let y = top + radius; y <= bottom - radius; y++) for (let x = left + radius; x <= right - radius; x++) {
      const k = (y - top) * stride + x - left;
      const count = mask[k + radius + offset] + mask[k - radius - offset] -
        mask[k + radius - offset] - mask[k - radius + offset];
      if (count > best) { best = count; cx = x; cy = y; }
    }
    const density = best / (4 * radius * radius);
    // A small crescent can remain visible while the rest of the ball
    // passes behind a leg. Require independent motion at the same location
    // and a minimum pixel count; motion elsewhere cannot lift the veto.
    const supported = best >= 6 && motion.some((point) =>
      Math.hypot(point.x * width - cx, point.y * height - cy) <= radius);
    if (!supported && density < 0.2 && hips) {
      // Downsampling a partially hidden ball mixes its edge with the
      // background. Accept lower saturation only in a compact moving
      // region with tighter hue agreement. Never learn from these pixels.
      const hipCenter = (hips[0].x + hips[1].x) / 2;
      const hipSpan = Math.abs(hips[0].x - hips[1].x);
      let count = 0, centerX = 0, centerY = 0;
      for (const point of motion) {
        // Hands and shins also have moving edges. Restrict this weaker
        // test to a ball emerging near hip height outside the torso.
        if (Math.abs(point.x - hipCenter) < Math.max(hipSpan, size * 0.75 / width) ||
            Math.abs(point.y - (hips[0].y + hips[1].y) / 2) * height > size * 0.75) continue;
        const x0 = Math.round(point.x * width), y0 = Math.round(point.y * height);
        if (x0 < left || x0 >= right || y0 < top || y0 >= bottom) continue;
        let hits = 0, sumX = 0, sumY = 0;
        for (let y = Math.max(top, y0 - radius); y <= Math.min(bottom - 1, y0 + radius); y++) {
          for (let x = Math.max(left, x0 - radius); x <= Math.min(right - 1, x0 + radius); x++) {
            const i = (y * width + x) * 4;
            const r = rgba[i] - rgba[i + 1], b = rgba[i + 2] - rgba[i + 1];
            const value = rgba[i + 1] + (r + b) / 4;
            const magnitude = Math.sqrt(r * r + b * b);
            if (value < light * 0.45 || value > light * 1.4 || r * red + b * blue <= 0 ||
                magnitude < chroma * 0.45 || magnitude > chroma * 1.5 || magnitude * light < 0.5 * chroma * value ||
                Math.abs(r * blue - b * red) > 22 * magnitude) continue;
            hits++;
            sumX += x + 0.5;
            sumY += y + 0.5;
          }
        }
        if (hits > count) { count = hits; centerX = sumX / hits; centerY = sumY / hits; }
      }
      const support = count / (2 * radius + 1) ** 2;
      if (count >= 12 && support >= 0.14) {
        const strength = Math.min(0.25, Math.max(0.16, support));
        candidates.push({ point: { x: centerX / width, y: centerY / height }, confidence: strength,
          appearanceConfidence: strength, source: "color", detectorId: APPEARANCE_ID, apparentSize: size / Math.sqrt(width * height) });
        return fallback;
      }
    }
    if (density < 0.05 && !supported) return { candidates, likelyHidden: true };
    if (density < 0.2 && !supported) return fallback;
    const confidence = Math.min(0.35, Math.max(supported ? 0.16 : 0, density * 0.6));
    candidates.push({ point: { x: cx / width, y: cy / height }, confidence, appearanceConfidence: confidence,
      source: "color", detectorId: APPEARANCE_ID, apparentSize: size / Math.sqrt(width * height) });
    return fallback;
  }

  find(rgba: Uint8ClampedArray, width: number, height: number, timeMs: number, boxes: BallMeasurement[],
    bounds: NormalizedBounds = { left: 0, top: 0, right: 1, bottom: 1 }): BallMeasurement[] {
    if (rgba.length !== width * height * 4 || width < 8 || height < 8) return [];
    if (width !== this.frameWidth || height !== this.frameHeight ||
      timeMs < this.lastAnchor || (this.anchors.length && timeMs - this.lastAnchor > 6000)) this.reset();
    this.frameWidth = width;
    this.frameHeight = height;
    const areaScale = Math.sqrt(width * height);
    // A pair of weak boxes may confirm a resting ball, but must never
    // train the moving color reference or defer an object pass.
    if (this.lastDisk && (timeMs < this.lastDisk.timeMs || timeMs - this.lastDisk.timeMs > 700)) this.lastDisk = undefined;
    const anchor = boxes.filter((box) => box.source === "detected" && !isPatchDetector(box.detectorId) &&
      box.confidence >= 0.1 && (box.apparentSize ?? 0) > 0.035 && (box.apparentSize ?? 0) < 0.14)
      .sort((a, b) => b.confidence - a.confidence)[0];
    if (anchor && timeMs !== this.lastDisk?.timeMs) {
      if (this.tapped && anchor.confidence >= 0.15) this.reset();
      const size = anchor.apparentSize! * areaScale;
      const point = { ...anchor.point };
      const last = this.lastDisk;
      // Use symmetric tolerances: changing the order of a looser and
      // tighter box around the same resting disk shouldn't break the cue.
      const scale = last && (last.size + size) / 2;
      const stable = last && scale && size >= 16 && Math.abs(size - last.size) < scale * 0.2 &&
        Math.hypot((point.x - last.point.x) * width, (point.y - last.point.y) * height) <= scale * 0.18;
      const disk = { point, size, timeMs };
      this.lastDisk = { ...disk, texture: stable && !this.tapped ? diskTexture(rgba, width, height, disk) : undefined };
      if (anchor.confidence >= 0.15) this.remember(rgba, width, height, point, size, timeMs);
    }
    // This reference is a recovery cue. Do not compete with a ball-sized
    // object classification, or allow the appearance cue to teach itself.
    if (boxes.some(isFullBox)) return [];
    const disk = this.lastDisk;
    if (disk?.texture && timeMs > disk.timeMs && timeMs - disk.timeMs <= 400 &&
        disk.point.x >= bounds.left && disk.point.x <= bounds.right &&
        disk.point.y >= bounds.top && disk.point.y <= bounds.bottom) {
      const current = diskTexture(rgba, width, height, disk);
      const score = current && matchesTexture(disk.texture, current);
      if (score) return [{ point: { ...disk.point }, confidence: score * 0.7, appearanceConfidence: score,
        source: "color", detectorId: APPEARANCE_ID, apparentSize: disk.size / areaScale }];
    }
    return this.displayMatches(rgba, width, height, bounds);
  }

  /** Read-only color search for the current preview. Does not refresh,
   * clear or train the detector's appearance history. */
  displayMatches(rgba: Uint8ClampedArray, width: number, height: number, bounds: NormalizedBounds): BallMeasurement[] {
    if (width !== this.frameWidth || height !== this.frameHeight || rgba.length !== width * height * 4 ||
        this.anchors.length < (this.tapped ? 1 : 2)) return [];
    const areaScale = Math.sqrt(width * height);
    // A brief first sighting can be the only clear view before an occlusion.
    // For a two-sample reference require independent, consistent detections.
    if (this.anchors.length === 2) {
      const [a, b] = this.anchors;
      if (Math.max(a.size, b.size) > Math.min(a.size, b.size) * 1.5 ||
          Math.hypot(a.red - b.red, a.blue - b.blue, (a.light - b.light) / 2) > 28) return [];
    }
    const { red, blue, light, size } = this.reference();
    const neutral = red * red + blue * blue < 30 * 30;
    if (neutral && light > 65 && light < 200) return [];
    const tolerance = neutral ? 24 : 20;
    const brightnessWeight = neutral ? 1 : 0.5;
    const left = Math.max(0, Math.floor(bounds.left * width));
    const right = Math.min(width, Math.ceil(bounds.right * width));
    const top = Math.max(0, Math.floor(bounds.top * height));
    const bottom = Math.min(height, Math.ceil(bounds.bottom * height));
    const stride = right - left + 1;
    if (stride < size || bottom - top < size) return [];
    const integral = new Uint32Array(stride * (bottom - top + 1));
    for (let y = top; y < bottom; y++) {
      const row = (y + 1 - top) * stride;
      let sum = 0;
      for (let x = left; x < right; x++) {
        const k = (y * width + x) * 4;
        const r = rgba[k], g = rgba[k + 1], b = rgba[k + 2];
        const dr = r - g - red, db = b - g - blue, dl = (r + 2 * g + b) / 4 - light;
        if (dr * dr + db * db + dl * dl * brightnessWeight < tolerance * tolerance) sum++;
        const index = row + x + 1 - left;
        integral[index] = integral[index - stride] + sum;
      }
    }
    const square = (k: number, radius: number) => {
      const dy = stride * radius;
      return integral[k + radius + dy] + integral[k - radius - dy] -
        integral[k + radius - dy] - integral[k - radius + dy];
    };
    const inner = Math.max(2, Math.round(size * 0.38));
    const outer = Math.max(inner + 1, Math.ceil(size * 0.76));
    const step = Math.max(1, Math.round(size * 0.08));
    const coreArea = inner * inner * 4;
    const ringArea = outer * outer * 4 - coreArea;
    let best = 0, cx = 0, cy = 0;
    for (let y = top + outer; y <= bottom - outer; y += step) {
      for (let x = left + outer; x <= right - outer; x += step) {
        const k = (y - top) * stride + x - left;
        const core = square(k, inner);
        const strength = core / coreArea - (square(k, outer) - core) / ringArea;
        if (strength > best) { best = strength; cx = x; cy = y; }
      }
    }
    // Dark clothing, shadows and highlights often match neutral samples.
    // Require a more complete separated disk when chroma isn't distinctive.
    if (best < (neutral ? 0.58 : this.tapped ? 0.4 : 0.12)) return [];
    // A sleeve or the torso may hide one side of the ball. Recenter the
    // reference-size window on the visible matching pixels.
    let sumX = 0, sumY = 0, count = 0;
    for (let y = cy - inner; y < cy + inner; y++) for (let x = cx - inner; x < cx + inner; x++) {
      const i = (y + 1 - top) * stride + x + 1 - left;
      if (integral[i] - integral[i - 1] === integral[i - stride] - integral[i - stride - 1]) continue;
      count++;
      sumX += x + 0.5;
      sumY += y + 0.5;
    }
    return [{ point: { x: sumX / count / width, y: sumY / count / height }, confidence: best, appearanceConfidence: best,
      source: "color", detectorId: APPEARANCE_ID, apparentSize: size / areaScale }];
  }
}

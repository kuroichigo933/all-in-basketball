import test from "node:test";
import assert from "node:assert/strict";
import { detectMovingBallPixelCandidates, detectMovingBallPixels, detectOrangeBallPixelCandidates, detectOrangeBallPixels,
  detectRoundBallPixelCandidates } from "../lib/motion/colorBall.ts";

test("finds a compact orange basketball component", () => {
  const width = 40; const height = 30; const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 14; y <= 18; y += 1) for (let x = 24; x <= 28; x += 1) {
    if (Math.hypot(x - 26, y - 16) <= 2.5) { const offset = (y * width + x) * 4; pixels[offset] = 150; pixels[offset + 1] = 70; pixels[offset + 2] = 35; pixels[offset + 3] = 255; }
  }
  const result = detectOrangeBallPixels(pixels, width, height);
  assert.ok(result); assert.ok(Math.abs(result.center.x - 26 / width) < 0.03); assert.ok(result.confidence >= 0.25);
  assert.ok(result.appearanceConfidence > 0.6);
});

test("finds a compact moving black basketball", () => {
  const width = 40; const height = 30; const previous = new Uint8ClampedArray(width * height * 4).fill(180); const current = previous.slice();
  for (let y = 14; y <= 18; y += 1) for (let x = 24; x <= 28; x += 1) if (Math.hypot(x - 26, y - 16) <= 2.5) {
    const offset = (y * width + x) * 4; current[offset] = 20; current[offset + 1] = 20; current[offset + 2] = 20; current[offset + 3] = 255;
  }
  const result = detectMovingBallPixels(current, previous, width, height);
  assert.ok(result); assert.ok(Math.abs(result.center.x - 26 / width) < 0.03);
  assert.ok(result.appearanceConfidence > 0.5);
});

test("moving-ball fallback is color independent", () => {
  const width = 40; const height = 30; const previous = new Uint8ClampedArray(width * height * 4).fill(120); const current = previous.slice();
  for (let y = 10; y <= 14; y += 1) for (let x = 10; x <= 14; x += 1) if (Math.hypot(x - 12, y - 12) <= 2.5) {
    const offset = (y * width + x) * 4; current[offset] = 220; current[offset + 1] = 105; current[offset + 2] = 45; current[offset + 3] = 255;
  }
  assert.ok(detectMovingBallPixels(current, previous, width, height));
});

test("rejects elongated orange regions", () => {
  const width = 40; const height = 30; const pixels = new Uint8ClampedArray(width * height * 4);
  for (let x = 5; x < 30; x += 1) { const offset = (15 * width + x) * 4; pixels[offset] = 160; pixels[offset + 1] = 70; pixels[offset + 2] = 30; pixels[offset + 3] = 255; }
  assert.equal(detectOrangeBallPixels(pixels, width, height), null);
});

test("finds amber under gym lighting and respects a disabled proposal budget", () => {
  const width = 100, height = 80;
  const blank = new Uint8ClampedArray(width * height * 4).fill(160);
  const frame = blank.slice();
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (Math.hypot(x - 45, y - 52) < 6) frame.set([195, 160, 55, 255], (y * width + x) * 4);
  }
  const candidate = detectOrangeBallPixels(frame, width, height);
  assert.ok(candidate && Math.abs(candidate.center.x - 0.45) < 0.02);
  assert.deepEqual(detectMovingBallPixelCandidates(frame, blank, width, height, undefined, null, 0, blank), []);
  assert.deepEqual(detectRoundBallPixelCandidates(frame, width, height, undefined, null, 0), []);
});

test("finds a stationary grayscale ball from circular edge evidence", () => {
  const width = 100; const height = 80; const pixels = new Uint8ClampedArray(width * height * 4).fill(185);
  for (let y = 34; y <= 46; y += 1) for (let x = 44; x <= 56; x += 1) if (Math.hypot(x - 50, y - 40) <= 5) {
    const offset = (y * width + x) * 4; pixels[offset] = 55; pixels[offset + 1] = 55; pixels[offset + 2] = 55; pixels[offset + 3] = 255;
  }
  const candidates = detectRoundBallPixelCandidates(pixels, width, height, undefined, null, 3);
  assert.ok(candidates.length > 0);
  assert.ok(Math.hypot(candidates[0].center.x - 0.5, candidates[0].center.y - 0.5) < 0.04);
  assert.equal(candidates[0].detectorId, "radial-appearance-v1");
});

test("does not create circular appearance candidates in a uniform frame", () => {
  const width = 100; const height = 80; const pixels = new Uint8ClampedArray(width * height * 4).fill(120);
  assert.deepEqual(detectRoundBallPixelCandidates(pixels, width, height), []);
});

test("joins orange ball lobes split by a dark one-pixel seam", () => {
  const width = 40; const height = 30; const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 12; y <= 18; y += 1) for (const [left, right] of [[15, 17], [19, 21]]) for (let x = left; x <= right; x += 1) {
    const offset = (y * width + x) * 4; pixels[offset] = 170; pixels[offset + 1] = 75; pixels[offset + 2] = 30; pixels[offset + 3] = 255;
  }
  const results = detectOrangeBallPixelCandidates(pixels, width, height);
  assert.equal(results.length, 1); assert.ok(Math.abs(results[0].center.x - 18 / width) < 0.02);
});

test("retains multiple compact motion candidates for temporal fusion", () => {
  const width = 60; const height = 30;
  const previous = new Uint8ClampedArray(width * height * 4).fill(150); const current = previous.slice();
  for (const centerX of [14, 44]) for (let y = 12; y <= 18; y += 1) for (let x = centerX - 3; x <= centerX + 3; x += 1) {
    if (Math.hypot(x - centerX, y - 15) > 3.2) continue;
    const offset = (y * width + x) * 4; current[offset] = 15; current[offset + 1] = 15; current[offset + 2] = 15; current[offset + 3] = 255;
  }
  const candidates = detectMovingBallPixelCandidates(current, previous, width, height);
  assert.equal(candidates.length, 2);
  assert.ok(candidates.some((candidate) => Math.abs(candidate.center.x - 14 / width) < 0.03));
  assert.ok(candidates.some((candidate) => Math.abs(candidate.center.x - 44 / width) < 0.03));
});

test("three-frame motion keeps the new ball position instead of old-position ghosts", () => {
  const width = 60; const height = 30;
  const makeFrame = (centerX: number) => {
    const pixels = new Uint8ClampedArray(width * height * 4).fill(170);
    for (let y = 12; y <= 18; y += 1) for (let x = centerX - 3; x <= centerX + 3; x += 1) {
      if (Math.hypot(x - centerX, y - 15) > 3.2) continue;
      const offset = (y * width + x) * 4; pixels[offset] = 15; pixels[offset + 1] = 15; pixels[offset + 2] = 15; pixels[offset + 3] = 255;
    }
    return pixels;
  };
  const candidates = detectMovingBallPixelCandidates(makeFrame(44), makeFrame(28), width, height, undefined, { x: 28 / width, y: 0.5 }, 5, makeFrame(12));
  assert.equal(candidates.length, 1);
  assert.ok(Math.abs(candidates[0].center.x - 44 / width) < 0.03);
});

test("longer-baseline motion retains a briefly held dark ball and rejects its old-position ghost", () => {
  const width = 80; const height = 40;
  const makeFrame = (centerX: number | null) => {
    const pixels = new Uint8ClampedArray(width * height * 4).fill(180);
    if (centerX !== null) for (let y = 16; y <= 24; y += 1) for (let x = centerX - 4; x <= centerX + 4; x += 1) {
      if (Math.hypot(x - centerX, y - 20) > 4.2) continue;
      const offset = (y * width + x) * 4; pixels[offset] = 15; pixels[offset + 1] = 15; pixels[offset + 2] = 15; pixels[offset + 3] = 255;
    }
    return pixels;
  };
  const candidates = detectMovingBallPixelCandidates(makeFrame(58), makeFrame(58), width, height,
    undefined, { x: 58 / width, y: 0.5 }, 5, makeFrame(18));
  assert.ok(candidates.length >= 1);
  assert.ok(Math.abs(candidates[0].center.x - 58 / width) < 0.03);
  assert.ok(!candidates.some((candidate) => Math.abs(candidate.center.x - 18 / width) < 0.04));
});

test("does not prefer an oversized round motion blob over a ball-sized component", () => {
  const width = 80; const height = 50;
  const previous = new Uint8ClampedArray(width * height * 4).fill(180); const current = previous.slice();
  for (const [centerX, centerY, radius] of [[20, 25, 3], [58, 25, 10]]) {
    for (let y = centerY - radius; y <= centerY + radius; y += 1) for (let x = centerX - radius; x <= centerX + radius; x += 1) {
      if (Math.hypot(x - centerX, y - centerY) > radius) continue;
      const offset = (y * width + x) * 4; current[offset] = 15; current[offset + 1] = 15; current[offset + 2] = 15; current[offset + 3] = 255;
    }
  }
  const result = detectMovingBallPixels(current, previous, width, height);
  assert.ok(result); assert.ok(Math.abs(result.center.x - 20 / width) < 0.03);
});

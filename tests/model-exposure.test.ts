import assert from "node:assert/strict";
import test from "node:test";
import { modelExposure } from "../lib/motion/modelExposure.ts";

test("model gain uses scene highlights, not the ball or a single bright reflection", () => {
  const scene = new Uint8ClampedArray(24 * 24 * 4).fill(160);
  for (let i = 3; i < scene.length; i += 4) scene[i] = 255;
  scene[0] = 255;
  assert.equal(modelExposure(scene), 220 / 160);
  for (let i = 0; i < scene.length; i += 4) scene[i] = 220;
  assert.equal(modelExposure(scene), 1);
  assert.equal(modelExposure(scene.fill(60)), 1.6);
  assert.equal(modelExposure(scene.fill(0)), 1);
  assert.equal(modelExposure(scene.slice(0, 6)), 1);
});

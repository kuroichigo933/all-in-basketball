import { performance } from "node:perf_hooks";
import { detectMoves } from "../lib/motion/detectMoves.ts";
import type { MotionObservation } from "../lib/motion/types.ts";

const fixture: MotionObservation[] = Array.from({ length: 300 }, (_, index) => {
  const phase = index % 12;
  const ballX = phase <= 6 ? 0.3 + phase / 6 * 0.4 : 0.7 - (phase - 6) / 6 * 0.4;
  return {
    timeMs: index * 100, poseConfidence: 0.9, ballConfidence: 0.85,
    leftWrist: { x: 0.3, y: 0.4 }, rightWrist: { x: 0.7, y: 0.4 },
    leftHip: { x: 0.4, y: 0.48 }, rightHip: { x: 0.6, y: 0.48 },
    leftKnee: { x: 0.25, y: 0.75 }, rightKnee: { x: 0.75, y: 0.75 },
    ball: { x: ballX, y: 0.4 },
  };
});
const started = performance.now();
const moves = detectMoves(fixture);
const elapsed = performance.now() - started;
console.log(JSON.stringify({ fixture: "synthetic-smoke", observations: fixture.length, detections: moves.length, detectorMs: Number(elapsed.toFixed(2)) }, null, 2));

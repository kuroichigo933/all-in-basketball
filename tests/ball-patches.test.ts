import test from "node:test";
import assert from "node:assert/strict";
import { detectBallPatches, needsPatchSearch, pickupPatch, searchBallPatches } from "../lib/motion/ballPatches.ts";
import { BallAppearance } from "../lib/motion/ballAppearance.ts";
import { alignDisplayMarker, confirmBounceMarker, lowBounceMarker, refreshBallMarker } from "../lib/motion/previewMarker.ts";
import { rankBallCandidates } from "../lib/motion/calibratedBallCandidateRanker.ts";
import type { BallMeasurement } from "../lib/motion/onlineBallTracker.ts";

const pose = { leftWrist: { x: 0.3, y: 0.4 }, rightWrist: { x: 0.7, y: 0.4 },
  leftHip: { x: 0.42, y: 0.5 }, rightHip: { x: 0.58, y: 0.5 },
  leftKnee: { x: 0.3, y: 0.75 }, rightKnee: { x: 0.7, y: 0.75 } };

test("only a strong ball-sized object box can skip the secondary search", () => {
  const model: BallMeasurement = { point: pose.leftWrist, source: "detected", confidence: 0.35, apparentSize: 0.07 };
  assert.equal(needsPatchSearch([model]), false);
  assert.equal(needsPatchSearch([]), true);
  for (const change of [{ confidence: 0.34 }, { apparentSize: 0.034 }, { apparentSize: 0.15 },
    { apparentSize: undefined }, { source: "motion" as const },
    { detectorId: "ball-patch-v1" }, { detectorId: "ball-temporal-v1" }, { detectorId: "ball-triplet-v1" }]) {
    assert.equal(needsPatchSearch([{ ...model, ...change }]), true);
  }
});

test("ignores untextured patches, invalid dimensions and collapsed player scale", () => {
  const pixels = new Uint8ClampedArray(100 * 80 * 4).fill(120);
  assert.deepEqual(detectBallPatches(pixels, 100, 80, pose), []);
  assert.deepEqual(detectBallPatches(pixels, 80, 80, pose), []);
  assert.deepEqual(detectBallPatches(pixels, 100, 80, { ...pose, leftHip: pose.rightHip }), []);
});

function darkDisk() {
  const width = 100, height = 80;
  const pixels = new Uint8ClampedArray(width * height * 4).fill(190);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const offset = (y * width + x) * 4;
    if (Math.hypot(x - 30, y - 42) < 10) pixels.fill(30, offset, offset + 3);
  }
  return { pixels, width, height };
}

test("grayscale patch detection responds to a compact dark circle without color or movement", () => {
  const { pixels, width, height } = darkDisk();
  const candidates = detectBallPatches(pixels, width, height, pose);
  assert.ok(candidates.length > 0 && candidates.length <= 3);
  assert.ok(Math.hypot(candidates[0].point.x * width - 30, candidates[0].point.y * height - 42) < 6);
  assert.ok(candidates[0].confidence >= 0.65);
});

test("the temporal model localizes a moving dark disk and rejects mismatched history", () => {
  const { pixels, width, height } = darkDisk();
  const prior = new Uint8ClampedArray(pixels.length).fill(190);
  const near = { x: 0.25, y: 0.5 };
  const locate = (history?: Uint8ClampedArray) => detectBallPatches(pixels, width, height, pose, near, history);
  const [candidate] = locate(prior);
  assert.equal(candidate.detectorId, "ball-temporal-v1");
  assert.ok(candidate.confidence > 0.97);
  assert.ok(Math.hypot(candidate.point.x * width - 30, candidate.point.y * height - 42) < 4);
  assert.notDeepEqual(locate(pixels), locate(prior));
  assert.deepEqual(locate(prior.subarray(4)), locate());
  assert.ok(prior.every((v) => v === 190));
});

test("a display-only patch needs fresh neutral reference and a measured ball", () => {
  const width = 220, height = 220;
  const before = new Uint8ClampedArray(width * height * 4).fill(190);
  const pixels = before.slice();
  for (let i = 0; i < width * height; i++) {
    if (Math.hypot(i % width - 61, Math.floor(i / width) - 110) < 11) pixels.fill(30, i * 4, i * 4 + 3);
  }
  const ref = new BallAppearance();
  const ball = { x: 0.25, y: 0.5 };
  const frame = { ...pose, leftHip: { x: 0.46, y: 0.5 }, rightHip: { x: 0.54, y: 0.5 },
    playerDetected: true, ball, ballConfidence: 0.95, poseConfidence: 1,
    timeMs: 200, ballMeasured: true, ballMeasurementSize: 0.1 };
  const read = (measured: boolean) => alignDisplayMarker(ref, { ...frame, ballMeasured: measured },
    pixels, width, height, 55, before);
  assert.equal(read(true), undefined);
  for (const t of [0, 100, 200]) ref.find(before, width, height, t, [{
    point: ball, detectorId: "sports-ball", source: "detected", apparentSize: 0.1, confidence: 0.9,
  }]);
  assert.equal(read(false), undefined);
  assert.equal(read(true)?.detectorId, "ball-temporal-v1");

  // In two camera frames the ball can descend nearly two diameters.
  const fast = before.slice();
  for (let i = 0; i < width * height; i++) {
    if (Math.hypot(i % width - 61, Math.floor(i / width) - 154) < 11) fast.fill(30, 4 * i, 4 * i + 3);
  }
  const current = alignDisplayMarker(ref, frame, fast, width, height, 80, pixels);
  assert.equal(current?.detectorId, "display-texture");
  assert.ok(current && Math.abs(current.point.y * height - 154) < 5);
  assert.equal(alignDisplayMarker(ref, frame, fast, width, height, 131, pixels), undefined);
  assert.equal(alignDisplayMarker(ref, frame, before, width, height, 80, pixels), undefined);
  assert.deepEqual(frame.ball, { x: 0.25, y: 0.5 });
});

test("signed motion fallback needs two aligned frames and a ball-sized patch between hip and knee", () => {
  const w = 160;
  function disk(x: number) {
    const pixels = new Uint8ClampedArray(w * w * 4).fill(45);
    for (let i = 0; i < w * w; i++) {
      if (Math.hypot(i % w - x, Math.floor(i / w) - 100) < 15) pixels.fill(125, 4 * i, 4 * i + 3);
    }
    return pixels;
  }
  const [current, prior, older] = [80, 83, 86].map(disk);
  const search = (history?: Uint8ClampedArray) => searchBallPatches(current, w, w, pose, prior, history);
  const [match] = search(older);
  assert.equal(match.detectorId, "ball-triplet-v1");
  assert.ok(match.confidence >= 0.995);
  assert.ok(Math.hypot(match.point.x * w - 80, match.point.y * w - 100) < 11);
  assert.notEqual(search()[0]?.detectorId, match.detectorId);
  assert.deepEqual(search(older.subarray(4)), search());
  assert.deepEqual(searchBallPatches(current, w, w, pose, null, older), searchBallPatches(current, w, w, pose));
  const high = { ...pose, leftKnee: pose.leftHip, rightKnee: pose.rightHip };
  assert.ok(detectBallPatches(current, w, w, high, undefined, prior, older).every(m => m.point.y <= 0.51));
  assert.deepEqual(older, disk(86));
});

test("a reachable pickup patch beats a far shoe only with a fresh nearby ball and low visible wrist", () => {
  const reachable = { ...pose, rightWrist: { x: 0.52, y: 0.79, visibility: 0.9 } };
  const shoe: BallMeasurement = { confidence: 0.999, detectorId: "ball-temporal-v1", point: { x: 0.13, y: 0.84 },
    source: "detected", apparentSize: 0.06 };
  const ball = { ...shoe, confidence: 0.83, point: { x: 0.5, y: 0.83 } };
  const recent = { x: 0.51, y: 0.82 };
  const pick = (change = {}, wrist = reachable.rightWrist, previous = recent, first = shoe) =>
    pickupPatch({ ...reachable, rightWrist: wrist }, 320, 560, previous, [first, { ...ball, ...change }]);
  assert.deepEqual(pick(), ball);
  assert.equal(pick({ confidence: 0.6 }), undefined);
  assert.equal(pick({ detectorId: "ball-patch-v1" }), undefined);
  assert.equal(pick({}, { ...reachable.rightWrist, visibility: 0.1 }), undefined);
  assert.equal(pick({}, { ...reachable.rightWrist, y: 0.72 }), undefined);
  assert.equal(pick({}, undefined, { x: 0.65, y: 0.83 }), undefined);
  assert.equal(pick({}, undefined, undefined, { ...shoe, point: { x: 0.42, y: 0.84 } }), undefined);
  const local = { ...ball, confidence: 0.95 };
  let searches = 0;
  const retry = (confidence = local.confidence) => {
    searches++;
    return [{ ...local, confidence }];
  };
  assert.deepEqual(pickupPatch(reachable, 320, 560, recent, [shoe, ball], retry), ball);
  assert.equal(pickupPatch(pose, 320, 560, recent, [shoe], retry), undefined);
  assert.equal(searches, 0);
  assert.deepEqual(pickupPatch(reachable, 320, 560, recent, [shoe], retry), local);
  assert.equal(pickupPatch(reachable, 320, 560, recent, [shoe], () => retry(0.83)), undefined);
  assert.equal(searches, 2);
});

test("a weak temporal patch needs a visible two-hand hold and a matching local disk", () => {
  const w = 160;
  const pixels = new Uint8ClampedArray(w * w * 4).fill(200);
  for (let i = 0; i < w * w; i++) {
    if (Math.hypot(i % w - 80, Math.floor(i / w) - 72) < 14) pixels.fill(30, 4 * i, 4 * i + 3);
  }
  const hands = { ...pose, leftHip: { x: 0.43, y: 0.65 }, rightHip: { x: 0.57, y: 0.65 },
    leftWrist: { x: 0.4, y: 0.45, visibility: 1 }, rightWrist: { x: 0.6, y: 0.45, visibility: 1 } };
  const [weak] = detectBallPatches(pixels, w, w, hands, undefined, pixels);
  assert.ok(weak.confidence < 0.97);
  const search = (player = hands, prior = pixels) => searchBallPatches(pixels, w, w, player, prior);
  const [match] = search();
  assert.equal(match.detectorId, "ball-patch-v1");
  assert.ok(Math.hypot(match.point.x * w - 80, match.point.y * w - 72) < 2);
  for (const leftWrist of [{ ...hands.leftWrist, visibility: 0 }, { ...hands.leftWrist, x: 0.1 },
    { ...hands.leftWrist, x: 0.57 }, { ...hands.leftWrist, y: 0.7 }]) {
    const invalid = { ...hands, leftWrist };
    assert.deepEqual(search(invalid), searchBallPatches(pixels, w, w, invalid));
  }
  assert.deepEqual(search(hands, pixels.subarray(4)), searchBallPatches(pixels, w, w, hands));
  pixels.fill(200);
  assert.deepEqual(search(), []);
});

test("the neutral preview follows a nearby disk, never acquires, and respects a known occlusion", () => {
  const { pixels, width, height } = darkDisk();
  const appearance = new BallAppearance();
  const frame = { ...pose, timeMs: 100, ball: { x: 0.25, y: 0.5 }, ballMeasured: true, ballMeasurementSize: 0.2,
    playerDetected: true, poseConfidence: 1, ballConfidence: 0.8 };
  const refresh = (observation = frame, dt = 33) =>
    refreshBallMarker(appearance, observation, pixels, width, height, frame.timeMs + dt);
  const marker = refresh();
  assert.equal(marker?.detectorId, "ball-patch-v1");
  assert.ok(marker && marker.confidence >= 0.16 && marker.confidence < 0.25);
  assert.ok(Math.hypot(marker.point.x * width - 30, marker.point.y * height - 42) < 4);
  assert.equal(refresh({ ...frame, ballMeasured: false }), null);
  assert.equal(refresh({ ...frame, playerDetected: false }), null);
  assert.equal(refresh({ ...frame, ball: { x: 0.75, y: 0.5 } }), null);
  assert.equal(refresh(frame, 80), null);
  const orange = new Uint8ClampedArray(pixels.length);
  for (let i = 0; i < orange.length; i += 4) orange.set([200, 120, 60, 255], i);
  for (const t of [0, 50, 100]) appearance.find(orange, width, height, t, [
    { point: frame.ball, source: "detected", confidence: 0.9, apparentSize: 0.13 },
  ]);
  assert.equal(refresh(), null);
});

test("weak patch agreement is limited to a measured, sized bounce near the floor", () => {
  const frame = { ...pose, timeMs: 100, ball: { x: 0.5, y: 0.85 }, ballMeasured: true, ballSource: "detected" as const,
    ballMeasurementSize: 0.08, playerDetected: true, poseConfidence: 1, ballConfidence: 0.98, floor: { y: 0.89, aspect: 0.5 } };
  const motion: BallMeasurement = { point: { x: 0.47, y: 0.82 }, apparentSize: 0.08, confidence: 0.76,
    source: "detected", detectorId: "ball-temporal-v1" };
  const still = { ...motion, point: { x: 0.46, y: 0.81 }, confidence: 0.7, detectorId: "ball-patch-v1" };
  const result = lowBounceMarker(frame, 320, 640, motion, still);
  assert.deepEqual(result?.point, motion.point);
  assert.equal(result?.confidence, 0.7);
  const third = { ...still, confidence: 0.999, detectorId: "ball-triplet-v1" };
  assert.deepEqual(confirmBounceMarker(frame, 320, 640, motion, third)?.point, third.point);
  assert.equal(confirmBounceMarker(frame, 320, 640, motion, third)?.confidence, motion.confidence);
  assert.equal(confirmBounceMarker(frame, 320, 640, still, third), undefined);
  assert.equal(confirmBounceMarker(frame, 320, 640, motion, { ...third, confidence: 0.97 }), undefined);
  assert.equal(confirmBounceMarker(frame, 320, 640, motion, { ...third, point: { x: 0.4, y: 0.81 } }), undefined);
  assert.equal(confirmBounceMarker({ ...frame, ballMeasured: false }, 320, 640, motion, third), undefined);
  assert.equal(confirmBounceMarker({ ...frame, floor: undefined }, 320, 640, motion, third), undefined);
  assert.equal(lowBounceMarker(frame, 320, 640, motion, motion), undefined);
  assert.equal(lowBounceMarker(frame, 320, 640, undefined, still), undefined);
  for (const change of [{ ballMeasured: false }, { floor: undefined }, { ballSource: "motion" as const },
    { ballMeasurementSize: 0.03 }, { ballConfidence: 0.4 }, { ball: { x: 0.5, y: 0.72 } },
    { floor: { y: 0.98, aspect: 0.5 } }, { ball: { x: 0.7, y: 0.85 } }]) {
    assert.equal(lowBounceMarker({ ...frame, ...change }, 320, 640, motion, still), undefined);
  }
  for (const change of [{ confidence: 0.6 }, { apparentSize: 0.14 }, { point: { x: 0.54, y: 0.82 } }]) {
    assert.equal(lowBounceMarker(frame, 320, 640, motion, { ...still, ...change }), undefined);
  }
});

test("a moving patch can challenge a distant weak object box, not an overlapping or strong box", () => {
  const patch: BallMeasurement = { point: { x: 0.3, y: 0.5 }, confidence: 0.997, apparentSize: 0.07,
    source: "detected", detectorId: "ball-patch-v1" };
  const moving: BallMeasurement = { ...patch, source: "motion", confidence: 0.2, detectorId: undefined };
  const box: BallMeasurement = { ...patch, point: { x: 0.5, y: 0.6 }, detectorId: "sports-ball", confidence: 0.11 };
  const score = (c: BallMeasurement, ...others: BallMeasurement[]) =>
    rankBallCandidates([c, patch, ...others], pose)[0].identityConfidence;
  assert.ok(score(box, moving) < 0.5);
  assert.ok(score(box) > 0.5);
  assert.ok(score(box, { ...moving, detectorId: "radial-appearance-v1" }) > 0.5);
  assert.ok(score({ ...box, confidence: 0.45 }, moving) > 0.5);
  assert.ok(score({ ...box, point: patch.point }, moving) > 0.5);
});

test("a compact catch needs a visible outside wrist and independent motion to challenge a patch", () => {
  const patch: BallMeasurement = { point: { x: 0.5, y: 0.45 }, source: "detected",
    detectorId: "ball-patch-v1", confidence: 0.87, apparentSize: 0.06 };
  const ball: BallMeasurement = { point: pose.leftWrist, source: "color", confidence: 0.48, apparentSize: 0.045 };
  const motion: BallMeasurement = { ...ball, source: "motion", confidence: 0.45 };
  const hidden = { ...pose, leftWrist: { ...pose.leftWrist, visibility: 0.1 } };
  const score = (m: BallMeasurement, context = pose) => rankBallCandidates([ball, patch, m], context)[0].identityConfidence;
  assert.ok(score(motion) > score(motion, hidden));
  assert.equal(score({ ...motion, detectorId: "radial-appearance-v1" }), score(motion, hidden));
  assert.equal(score({ ...motion, confidence: 0.1 }), score(motion, hidden));
  const wide = { ...pose, leftHip: { x: 0.35, y: 0.5 }, rightHip: { x: 0.65, y: 0.5 } };
  assert.equal(score(motion, wide), score(motion, { ...wide, leftWrist: hidden.leftWrist }));
});

test("a corroborated basketball wins over an isolated high patch score on the floor", () => {
  const ball: BallMeasurement = { point: { x: 0.3, y: 0.48 }, confidence: 0.8,
    source: "detected", detectorId: "ball-patch-v1", apparentSize: 0.06 };
  const ranked = rankBallCandidates([ball, { ...ball, point: { x: 0.43, y: 0.88 }, confidence: 0.995 },
    { ...ball, source: "color", detectorId: undefined, confidence: 0.4 }], pose);
  assert.ok(ranked[0].identityConfidence > ranked[1].identityConfidence);
  assert.ok(ranked.every((item) => item.identityConfidence >= 0 && item.identityConfidence <= 1));
});

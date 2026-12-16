import test from "node:test";
import assert from "node:assert/strict";
import { APPEARANCE_ID, BallAppearance } from "../lib/motion/ballAppearance.ts";
import type { BallMeasurement } from "../lib/motion/onlineBallTracker.ts";
import { alignDisplayMarker, refreshBallMarker } from "../lib/motion/previewMarker.ts";

const box: BallMeasurement = {
  point: { x: 0.3, y: 0.5 }, confidence: 0.7, apparentSize: 0.1,
  detectorId: "sports-ball", source: "detected",
};

function pixels(center: number, rgb: number[]) {
  const frame = new Uint8ClampedArray(100 * 100 * 4).fill(190);
  for (let y = 45; y < 55; y++) for (let x = center - 5; x < center + 5; x++) {
    if (Math.hypot(x - center, y - 50) < 5) frame.set(rgb, (y * 100 + x) * 4);
  }
  return frame;
}

function texturedDisk() {
  const frame = new Uint8ClampedArray(200 * 200 * 4).fill(165);
  for (let y = 90; y <= 110; y++) for (let x = 50; x <= 70; x++) {
    if (Math.hypot(x - 60, y - 100) > 10) continue;
    const value = x > 60 ? 80 : 145;
    frame.set([value, value, value], (y * 200 + x) * 4);
  }
  return frame;
}

test("a resting neutral ball needs distinct object frames and current texture, never a self-renewing hold", () => {
  const ref = new BallAppearance(), frame = texturedDisk();
  const weak = { ...box, confidence: 0.11 };
  const find = (t: number, boxes: BallMeasurement[] = []) => ref.find(frame, 200, 200, t, boxes);
  find(0, [weak]);
  find(0, [weak]);
  find(50, [{ ...box, detectorId: "ball-temporal-v1" }]);
  assert.deepEqual(find(60), []);
  find(100, [weak]);
  assert.deepEqual(find(100), [], "cannot measure the same frame twice");
  const [match] = find(120);
  assert.equal(match?.detectorId, APPEARANCE_ID);
  assert.deepEqual(match.point, weak.point);
  assert.deepEqual(ref.find(frame, 200, 200, 130, [], { left: 0.4, right: 1, top: 0, bottom: 1 }), []);
  assert.deepEqual(ref.find(frame.slice().fill(150), 200, 200, 150, []), []);
  assert.deepEqual(ref.find(frame.map((v) => 255 - v), 200, 200, 180, []), []);
  assert.deepEqual(ref.find(frame.map((v) => v + 16), 200, 200, 200, []), []);
  assert.ok(find(490).length);
  assert.deepEqual(find(501), []);
  assert.equal(ref.canUseTemporalPatches(501), false);
});

test("a passing leg can cover an edge but not the contrasting center of a stationary disk", () => {
  const ref = new BallAppearance(), frame = texturedDisk();
  const weak = { ...box, confidence: 0.11 };
  ref.find(frame, 200, 200, 0, [{ ...weak, apparentSize: 0.121 }]);
  ref.find(frame, 200, 200, 100, [weak]);
  const cover = (right: number) => {
    const covered = frame.slice();
    for (let y = 90; y <= 110; y++) covered.fill(0, (y * 200 + 50) * 4, (y * 200 + right) * 4);
    return covered;
  };
  const [match] = ref.find(cover(52), 200, 200, 160, []);
  assert.equal(match?.detectorId, APPEARANCE_ID);
  assert.deepEqual(match?.point, box.point);
  assert.deepEqual(ref.find(cover(58), 200, 200, 220, []), []);
  assert.deepEqual(ref.find(cover(52), 200, 200, 510, []), []);
});

test("a new model location, reset, rollback or resize discards the stationary cue", () => {
  const frame = texturedDisk();
  for (const mode of ["move", "reset", "time", "resize", "gap", "uniform"]) {
    const ref = new BallAppearance();
    const source = mode === "uniform" ? frame.slice().fill(125) : frame;
    ref.find(source, 200, 200, mode === "gap" ? 0 : 800, [box]);
    ref.find(source, 200, 200, 900, [box]);
    if (mode === "move") ref.find(source, 200, 200, 950, [{ ...box, point: { x: 0.7, y: 0.4 } }]);
    if (mode === "reset") ref.reset();
    if (mode === "time") ref.find(source, 200, 200, 890, []);
    if (mode === "resize") ref.find(source, 160, 250, 950, []);
    assert.deepEqual(ref.find(source, 200, 200, 1000, []), [], mode);
  }
});

function learn(color: number[]) {
  const appearance = new BallAppearance();
  for (const time of [0, 100, 200]) {
    assert.deepEqual(appearance.find(pixels(30, color), 100, 100, time, [box]), []);
  }
  return appearance;
}

test("only recent independent object samples can enable neutral patch tracking", () => {
  const ref = new BallAppearance();
  const gray = new Uint8ClampedArray(220 * 220 * 4).fill(60);
  const amber = gray.slice();
  for (let i = 0; i < amber.length; i += 4) amber.set([155, 65, 10], i);
  for (const t of [0, 100]) ref.find(gray, 220, 220, t, [box]);
  for (const detectorId of ["ball-patch-v1", "ball-temporal-v1", "ball-triplet-v1"]) {
    ref.find(gray, 220, 220, 200, [{ ...box, detectorId }]);
    assert.equal(ref.canUseTemporalPatches(240), false);
  }
  ref.find(gray, 220, 220, 300, [box]);
  assert.equal(ref.canUseTemporalPatches(299), false);
  assert.equal(ref.canUseTemporalPatches(340), true);
  assert.equal(ref.canUseTemporalPatches(2301), false);
  assert.equal(ref.canUseTemporalPatches(NaN), false);
  for (const t of [330, 350, 370]) ref.find(gray, 220, 220, t, [box]);
  assert.equal(ref.canUseTemporalPatches(6000), true);
  assert.equal(ref.canUseTemporalPatches(6371), false);
  ref.find(amber, 220, 220, 390, [box]);
  assert.equal(ref.canUseTemporalPatches(2500), false);
  ref.find(gray, 242, 200, 400, []);
  assert.equal(ref.canUseTemporalPatches(400), false);
  assert.equal(learn([60, 60, 60]).canUseTemporalPatches(340), false, "distant ball");
  const orange = new BallAppearance();
  for (const t of [0, 100, 200]) orange.find(amber, 220, 220, t, [box]);
  orange.find(gray, 220, 220, 300, [box]);
  assert.equal(orange.canUseTemporalPatches(340), false);
});

test("learns the current ball instead of assuming orange and yields to a full object box", () => {
  for (const color of [[140, 44, 17], [12, 13, 11], [25, 74, 158]]) {
    const appearance = learn(color);
    const frame = pixels(70, color);
    const [candidate] = appearance.find(frame, 100, 100, 300, []);
    assert.equal(candidate?.detectorId, APPEARANCE_ID);
    assert.ok(Math.abs(candidate.point.x - 0.7) < 0.02 && Math.abs(candidate.point.y - 0.5) < 0.02);
    assert.deepEqual(appearance.find(frame, 100, 100, 400, [{ ...box, confidence: 0.12 }]), []);
    assert.deepEqual(appearance.find(frame, 100, 100, 500, [], { top: 0, left: 0, right: 0.5, bottom: 1 }), []);
    assert.deepEqual(appearance.find(frame, 100, 100, 6500, []), []);
  }
});

test("display can follow a small visible fragment without training or reviving a stale reference", () => {
  const rgb = [155, 65, 10], ref = learn(rgb);
  const image = new Uint8ClampedArray(100 * 100 * 4).fill(190);
  for (let y = 49; y <= 50; y++) for (let x = 40; x < 43; x++) image.set(rgb, 4 * (100 * y + x));
  const bounds = { left: 0, top: 0, right: 1, bottom: 1 };
  const before = JSON.stringify(ref);
  assert.equal(ref.displayMatches(image, 100, 100, bounds).length, 0);
  const match = ref.displayMatch(image, 100, 100, 270, bounds, box.point);
  assert.ok(match && Math.abs(match.point.x - 0.41) < 0.03);
  assert.equal(ref.displayMatch(image, 100, 100, 601, bounds, box.point), undefined);
  assert.equal(ref.displayMatch(image, 100, 100, 270, bounds, { x: 0.8, y: 0.5 }), undefined);
  assert.equal(ref.displayMatch(image, 80, 125, 270, bounds, box.point), undefined);
  assert.equal(JSON.stringify(ref), before);
});

test("a deferred pass needs fresh model support and strong local contrast on the current frame", () => {
  const rgb = [155, 65, 10];
  const ref = learn(rgb), frame = pixels(39, rgb);
  const probe = (t: number) => ref.strongMatch(frame, 100, 100, t, box.point);
  assert.ok(probe(300));
  assert.equal(probe(400), undefined, "a strong match does not refresh the reference");
  assert.equal(ref.strongMatch(pixels(80, rgb), 100, 100, 300, box.point), undefined);
  assert.equal(ref.strongMatch(new Uint8ClampedArray(frame.length), 100, 100, 300, box.point), undefined);
  ref.reset();
  assert.equal(probe(300), undefined);
  assert.ok(ref.sampleTap(pixels(30, rgb), 100, 100, 200, box.point));
  assert.equal(probe(300), undefined);
});

test("a centered tap can recover a moving black or colored ball without a model box", () => {
  for (const rgb of [[20, 22, 21], [155, 65, 10], [10, 54, 180]]) {
    const ref = new BallAppearance();
    assert.equal(ref.sampleTap(pixels(30, rgb), 100, 100, 0, box.point), true);
    const [match] = ref.find(pixels(55, rgb), 100, 100, 80, []);
    assert.ok(match && Math.abs(match.point.x - 0.55) < 0.02);
    assert.deepEqual(ref.find(pixels(30, rgb), 100, 100, 7000, []), []);
  }
});

test("taps do not turn into model sightings or survive a reset or size change", () => {
  const rgb = [20, 22, 21], frame = pixels(30, rgb), ref = new BallAppearance();
  assert.equal(ref.sampleTap(frame, 100, 100, 0, { x: 0.6, y: 0.5 }), false);
  assert.equal(ref.sampleTap(new Uint8ClampedArray(frame.length), 100, 100, 0, box.point), false);
  assert.deepEqual(ref.find(frame, 100, 100, 10, []), []);
  for (const reason of ["reset", "resize", "model"]) {
    assert.ok(ref.sampleTap(frame, 100, 100, 100, box.point));
    if (reason === "reset") ref.reset();
    if (reason === "resize") ref.find(frame, 80, 125, 120, []);
    if (reason === "model") ref.find(frame, 100, 100, 120, [box]);
    assert.deepEqual(ref.find(frame, 100, 100, 200, []), []);
  }
});

test("a predictor, patch, or repeated timestamp cannot establish an appearance reference", () => {
  const appearance = new BallAppearance();
  const frame = pixels(30, [20, 65, 185]);
  for (const time of [0, 100, 200, 300]) {
    appearance.find(frame, 100, 100, time, [{ ...box, source: "interpolated" },
      { ...box, source: "color", detectorId: APPEARANCE_ID }, { ...box, detectorId: "ball-patch-v1" }]);
  }
  assert.deepEqual(appearance.find(frame, 100, 100, 350, []), []);
  for (let i = 0; i < 3; i++) appearance.find(frame, 100, 100, 400, [box]);
  assert.deepEqual(appearance.find(frame, 100, 100, 500, []), []);
});

test("two sightings can support recovery only when they agree", () => {
  const frame = pixels(30, [140, 44, 17]);
  for (const agree of [false, true]) {
    const reference = new BallAppearance();
    reference.find(frame, 100, 100, 0, [box]);
    reference.find(agree ? frame : pixels(30, [25, 74, 158]), 100, 100, 100, [box]);
    assert.equal(reference.find(frame, 100, 100, 200, []).length, agree ? 1 : 0);
  }
});

test("uniform background, stale sessions and rotation do not reuse a lock", () => {
  const color = [135, 40, 12];
  const frame = pixels(30, color);
  const appearance = learn(color);
  const solid = new Uint8ClampedArray(frame.length);
  for (let i = 0; i < solid.length; i += 4) solid.set(color, i);
  assert.deepEqual(appearance.find(solid, 100, 100, 300, []), []);
  assert.deepEqual(appearance.find(frame, 80, 125, 400, []), []);
  assert.deepEqual(appearance.find(frame, 100, 100, 500, []), []);
  const other = learn(color);
  other.reset();
  assert.deepEqual(other.find(frame, 100, 100, 550, []), []);
});

const entireFrame = { left: 0, top: 0, right: 1, bottom: 1 };

test("preview updates require a fresh measured player lock and cannot extend a session reference", () => {
  const color = [140, 44, 17];
  const appearance = learn(color);
  const frame = pixels(36, color);
  const observed = { timeMs: 200, ball: box.point, ballMeasured: true, playerDetected: true, poseConfidence: 1,
    ballConfidence: 0.7, leftWrist: box.point, rightWrist: box.point, leftKnee: box.point, rightKnee: box.point,
    leftHip: box.point, rightHip: box.point };
  const update = (o: typeof observed, time = 260) => refreshBallMarker(appearance, o, frame, 100, 100, time);
  const display = (age: number, measured = true) => alignDisplayMarker(appearance,
    { ...observed, ballMeasured: measured, ballMeasurementSize: box.apparentSize }, frame, 100, 100, age);
  const before = JSON.stringify(appearance);
  assert.ok(display(55)!.point.x > 0.34);
  assert.equal(display(55, false), undefined);
  assert.equal(display(150), undefined);
  assert.equal(JSON.stringify(appearance), before);
  assert.ok(update(observed)!.point.x > 0.34);
  assert.equal(observed.ball.x, 0.3);
  assert.equal(update({ ...observed, ballMeasured: false }), null);
  assert.equal(update({ ...observed, playerDetected: false }), null);
  assert.equal(update(observed, 315), null);
  assert.equal(update({ ...observed, timeMs: 6180 }, 6240), null);
});

test("finds a shadowed fragment near the track despite a distant matching fragment", () => {
  const appearance = learn([200, 140, 65]);
  const frame = pixels(80, [125, 80, 30]);
  for (let y = 48; y < 52; y++) for (let x = 36; x < 40; x++) frame.set([125, 80, 30], 4 * (100 * y + x));
  const result = appearance.recover(frame, 100, 100, 300, [], entireFrame, box.point);
  assert.equal(result.likelyHidden, false);
  assert.equal(result.candidates[0]?.detectorId, APPEARANCE_ID);
  assert.ok(Math.abs(result.candidates[0].point.x - 0.38) < 0.02);
});

test("a weak distant color patch cannot hide a nearer fragment; clear reacquisition still works", () => {
  const color = [200, 140, 65];
  const appearance = learn(color);
  const frame = new Uint8ClampedArray(100 * 100 * 4).fill(190);
  for (let y = 48; y < 52; y++) for (let x = 78; x < 81; x++) frame.set(color, 4 * (100 * y + x));
  for (let y = 48; y < 52; y++) for (let x = 36; x < 40; x++) frame.set([125, 80, 30], 4 * (100 * y + x));
  assert.ok(appearance.find(frame, 100, 100, 300, [])[0].point.x > 0.7);
  const recover = (rgba: Uint8ClampedArray) => appearance.recover(rgba, 100, 100, 300, [], entireFrame, box.point);
  assert.ok(Math.abs(recover(frame).candidates[0].point.x - 0.38) < 0.02);
  assert.ok(recover(pixels(80, color)).candidates[0].point.x > 0.7);
});

test("a sliver requires recent matching color and independent motion in the same patch", () => {
  const appearance = new BallAppearance();
  const frame = new Uint8ClampedArray(200 * 200 * 4).fill(190);
  for (let y = 90; y < 110; y++) for (let x = 50; x < 70; x++) frame.set([200, 140, 65], 4 * (200 * y + x));
  for (const time of [0,100,200]) appearance.find(frame, 200, 200, time, [{ ...box, apparentSize: 0.12 }]);
  frame.fill(190);
  const near = { x: 0.405, y: 0.5 };
  const recover = (motion: typeof near[]) => appearance.recover(frame, 200, 200, 300, [], entireFrame, box.point, motion);
  for (let y = 99; y < 101; y++) for (let x = 80; x < 83; x++) frame.set([125, 80, 30], 4 * (200 * y + x));
  assert.equal(recover([]).candidates.length, 0);
  assert.equal(recover([box.point]).candidates.length, 0);
  assert.equal(recover([near]).candidates[0]?.detectorId, APPEARANCE_ID);
  frame.set([190, 190, 190], 4 * (200 * 99 + 80));
  assert.equal(recover([near]).candidates.length, 0);
});

test("a washed-out fragment needs enough moving pixels of the reference hue", () => {
  const reference = learn([200, 140, 65]);
  const point = { x: 0.38, y: 0.5 };
  const frame = new Uint8ClampedArray(100 * 100 * 4).fill(190);
  const recover = (p: typeof point, x = 0.28, y = 0.45) =>
    reference.recover(frame, 100, 100, 300, [], entireFrame, box.point, [p], [{ x: x - 0.03, y }, { x: x + 0.03, y }]);
  const fill = (rgb: number[]) => {
    for (let y = 48; y < 52; y++) for (let x = 36; x < 40; x++) frame.set(rgb, 4 * (100 * y + x));
  };
  fill([175, 130, 74]);
  assert.equal(recover(box.point).likelyHidden, true);
  assert.equal(recover(point, 0.38).likelyHidden, true, "do not track a hand over the torso");
  assert.equal(recover(point, 0.28, 0.28).likelyHidden, true, "do not track a moving shin");
  const result = recover(point);
  assert.equal(result.likelyHidden, false);
  assert.equal(result.candidates[0]?.detectorId, APPEARANCE_ID);
  assert.ok(Math.abs(result.candidates[0].point.x - point.x) < 0.01);
  fill([175, 130, 120]);
  assert.equal(recover(point).likelyHidden, true);
});

test("only a recent chromatic reference with a track can veto weak proposals", () => {
  const appearance = learn([200, 140, 65]);
  const frame = pixels(30, [55, 100, 150]);
  const recover = (time: number, previous: typeof box.point | null, boxes: BallMeasurement[] = []) =>
    appearance.recover(frame, 100, 100, time, boxes, entireFrame, previous);
  assert.equal(recover(300, null).likelyHidden, false);
  assert.equal(recover(350, box.point, [{ ...box, detectorId: "ball-patch-v1" }]).likelyHidden, true);
  assert.equal(recover(400, box.point, [{ ...box, confidence: 0.1 }]).likelyHidden, false);
  assert.equal(recover(601, box.point).likelyHidden, false);
  assert.equal(learn([12, 13, 11]).recover(frame, 100, 100, 300, [], entireFrame, box.point).likelyHidden, false);
});

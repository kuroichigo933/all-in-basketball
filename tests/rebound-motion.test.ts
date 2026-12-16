import assert from "node:assert/strict";
import test from "node:test";
import { ReboundMotion } from "../lib/motion/reboundMotion.ts";
import { OnlineBallTracker, type BallMeasurement, type OnlineBallTrack } from "../lib/motion/onlineBallTracker.ts";

const floor = { y: 0.66, aspect: 0.5625 };
const pose = {
  leftHip: { x: 0.45, y: 0.49 }, rightHip: { x: 0.55, y: 0.49 },
  leftKnee: { x: 0.4, y: 0.57 }, rightKnee: { x: 0.6, y: 0.57 },
};
const box = (x: number, y: number): OnlineBallTrack => ({
  source: "detected", point: { x, y }, detectorId: "sports-ball", confidence: 0.66,
  identityConfidence: 0.95, apparentSize: 0.072, predicted: false,
});
const edge: BallMeasurement = {
  source: "motion", point: { x: 0.59, y: 0.54 }, confidence: 0.32, apparentSize: 0.03, identityConfidence: 0.04,
};
const staticPatch: BallMeasurement = { ...box(0.33, 0.52), detectorId: "ball-patch-v1", identityConfidence: 0.43 };

test("a handoff can keep its incoming direction through a one-frame radial lock", () => {
  for (const sign of [-1, 1]) {
    const x = (dx: number) => 0.5 + sign * dx;
    const tracker = new OnlineBallTracker();
    tracker.seed(0, { x: x(-0.1), y: 0.57 });
    tracker.updateRanked(65, [box(x(-0.045), 0.61)], true, pose, undefined, floor);
    tracker.updateRanked(130, [box(x(0), 0.635)], true, pose, undefined, floor);
    const knee = { ...edge, point: { x: x(-0.055), y: 0.59 }, detectorId: "radial-appearance-v1", identityConfidence: 0.9 };
    assert.equal(tracker.updateRanked(195, [knee], true, pose)?.detectorId, knee.detectorId);
    const actual = { ...edge, point: { x: x(0.09), y: 0.54 } };
    const received = tracker.updateRanked(260, [staticPatch, actual], true, pose);
    assert.equal(received?.source, "motion");
    assert.equal(received?.predicted, false);
    assert.deepEqual(received?.measurementPoint, actual.point);
    assert.equal(received?.confidence, actual.confidence);
    assert.equal(actual.identityConfidence, 0.04);
  }
});

test("a projection needs a fresh rising component and cannot beat stronger measurements", () => {
  const hint = new ReboundMotion();
  hint.observe(0, box(0.455, 0.605), 0.57, floor);
  hint.observe(70, box(0.5, 0.635), 0.57, floor);
  assert.equal(hint.match(210, []), undefined);
  assert.equal(hint.match(210, [staticPatch, edge]), edge);
  for (const rival of [box(0.3, 0.5), { ...staticPatch, identityConfidence: 0.93 },
    { ...staticPatch, detectorId: "ball-temporal-v1" }, { ...edge, source: "color" as const }]) {
    assert.equal(hint.match(210, [edge, rival]), undefined);
  }
  for (const bad of [{ ...edge, detectorId: "radial-appearance-v1" }, { ...edge, confidence: 0.1 },
    { ...edge, apparentSize: 0.01 }, { ...edge, point: { x: 0.59, y: 0.65 } },
    { ...edge, point: { x: 0.45, y: 0.55 } }]) {
    assert.equal(hint.match(210, [bad]), undefined);
  }
  assert.equal(hint.match(252, [edge]), undefined);
  hint.reset();
  assert.equal(hint.match(210, [edge]), undefined);
});

test("predictions, vertical bounces, high dribbles and unreliable feet cannot seed a transfer", () => {
  for (const start of [box(0.5, 0.6), box(0.45, 0.635), { ...box(0.45, 0.6), predicted: true },
    { ...box(0.45, 0.6), detectorId: "ball-patch-v1" }]) {
    const hint = new ReboundMotion();
    hint.observe(0, start, 0.57, floor);
    hint.observe(70, box(0.5, 0.635), 0.57, floor);
    assert.equal(hint.match(210, [edge]), undefined);
  }
  for (const line of [undefined, { ...floor, y: 0.8 }, { ...floor, y: 0.58 }]) {
    const hint = new ReboundMotion();
    hint.observe(0, box(0.455, 0.605), 0.57, floor);
    hint.observe(70, box(0.5, 0.635), 0.57, line);
    assert.equal(hint.match(210, [edge]), undefined);
  }
});

test("a rising marker confirms a nearer moving edge but never substitutes for it", () => {
  const hint = new ReboundMotion();
  hint.observe(0, box(0.44, 0.59), 0.57, floor);
  hint.observe(70, box(0.5, 0.635), 0.57, floor);
  const marker = { timeMs: 100, point: { x: 0.51, y: 0.615 }, confidence: 0.23 };
  const rise = { ...edge, point: { x: 0.52, y: 0.59 } };
  assert.equal(hint.match(140, [rise]), undefined);
  assert.equal(hint.match(140, [], marker), undefined);
  assert.equal(hint.match(140, [rise], marker), rise);
  for (const invalid of [{ ...marker, confidence: 0.1 }, { ...marker, timeMs: 70 },
    { ...marker, point: { x: 0.51, y: 0.64 } }, { ...marker, timeMs: 140 }]) {
    assert.equal(hint.match(140, [rise], invalid), undefined);
  }
  hint.observe(140, { ...rise, predicted: false }, 0.57, floor);
  assert.equal(hint.match(210, [rise], { ...marker, timeMs: 175 }), undefined);
});

test("the first rising component permits one predicted frame at an unsupported hip patch", () => {
  const setup = () => {
    const tracker = new OnlineBallTracker();
    tracker.seed(0, { x: 0.38, y: 0.55 });
    tracker.updateRanked(10, [box(0.44, 0.59)], true, pose, undefined, floor);
    tracker.updateRanked(70, [box(0.5, 0.635)], true, pose, undefined, floor);
    const marker = { timeMs: 100, point: { x: 0.51, y: 0.615 }, confidence: 0.23 };
    tracker.updateRanked(140, [{ ...edge, point: { x: 0.52, y: 0.59 } }], true, pose, marker, floor);
    return tracker;
  };
  const hip = { ...staticPatch, point: pose.rightHip, confidence: 0.78, identityConfidence: 0.84 };
  const tracker = setup();
  const coast = tracker.updateRanked(210, [hip], true, pose, undefined, floor);
  assert.equal(coast?.predicted, true);
  assert.equal(coast?.measurementPoint, undefined);
  assert.equal(tracker.updateRanked(280, [hip], true, pose, undefined, floor)?.predicted, false);
  const catchBox = box(0.62, 0.5);
  const ghost = { ...edge, point: { x: 0.5, y: 0.635 }, confidence: 0.14, identityConfidence: 0.9 };
  assert.equal(setup().updateRanked(210, [ghost], true, pose, undefined, floor)?.predicted, true);
  assert.deepEqual(setup().updateRanked(210, [ghost, catchBox], true, pose, undefined, floor)?.point, catchBox.point);
  assert.equal(setup().updateRanked(245, [ghost], true, pose, undefined, floor)?.predicted, false);
  assert.deepEqual(setup().updateRanked(210, [hip, catchBox], true, pose, undefined, floor)?.point, catchBox.point);
  for (const observed of [{ ...hip, confidence: 0.98 }, { ...hip, point: { x: 0.63, y: 0.49 } }]) {
    assert.equal(setup().updateRanked(210, [observed], true, pose, undefined, floor)?.predicted, false);
  }
});

test("a floor reversal needs one distinct forward edge; an aligned knee needs motion above it", () => {
  const hint = new ReboundMotion();
  hint.observe(0, box(0.44, 0.6), 0.57, floor);
  hint.observe(65, box(0.5, 0.635), 0.57, floor);
  const reverse = { ...edge, point: { x: 0.44, y: 0.63 }, detectorId: "radial-appearance-v1", identityConfidence: 0.85 };
  const outgoing = { ...edge, point: { x: 0.515, y: 0.59 } };
  assert.equal(hint.match(130, [reverse]), undefined);
  assert.equal(hint.match(130, [reverse, outgoing]), outgoing);
  assert.equal(hint.match(130, [reverse, outgoing, { ...outgoing }]), undefined);
  assert.equal(hint.match(130, [reverse, outgoing, box(0.55, 0.61)]), undefined);
  const patch = { ...staticPatch, point: { x: 0.66, y: 0.57 } };
  const aligned = { ...edge, point: { x: 0.66, y: 0.52 } };
  assert.equal(hint.match(195, [aligned]), undefined);
  assert.equal(hint.match(195, [aligned, patch]), aligned);
  assert.equal(hint.match(195, [aligned, staticPatch]), undefined);
  assert.equal(hint.match(195, [aligned, patch, box(0.68, 0.54)]), undefined);
});

test("a rising marker can veto one backward patch but cannot supply a measurement", () => {
  for (const sign of [-1, 1]) {
    const x = (dx: number) => 0.5 + sign * dx;
    const marker = { timeMs: 95, point: { x: x(0.025), y: 0.59 }, confidence: 0.22 };
    const patch = { ...staticPatch, point: { x: x(-0.1), y: 0.54 }, confidence: 0.78 };
    const setup = () => {
      const tracker = new OnlineBallTracker();
      tracker.seed(0, { x: x(-0.05), y: 0.61 });
      tracker.updateRanked(65, [box(0.5, 0.61)], true, pose, undefined, floor);
      return tracker;
    };
    const tracker = setup();
    const coast = tracker.updateRanked(130, [patch], true, pose, marker, floor);
    assert.equal(coast?.predicted, true);
    assert.equal(coast?.measurementPoint, undefined);
    const actual = { ...edge, point: { x: x(0.08), y: 0.53 } };
    const recovered = tracker.updateRanked(195, [patch, actual], true, pose, undefined, floor);
    assert.equal(recovered?.predicted, false);
    assert.deepEqual(recovered?.measurementPoint, actual.point);
    const lost = setup();
    lost.updateRanked(130, [patch], true, pose, marker, floor);
    assert.equal(lost.updateRanked(195, [patch, actual], false, pose)?.predicted, true);
    assert.equal(setup().updateRanked(130, [patch, box(x(0.06), 0.55)], true, pose, marker)?.predicted, false);
    assert.equal(setup().updateRanked(130, [patch], true, pose, { ...marker, timeMs: 65 })?.predicted, false);
  }
});

test("a floor-level marker confirms a single rising edge even without a measured descent", () => {
  const hint = new ReboundMotion();
  const marker = { timeMs: 100, point: { x: 0.5, y: 0.63 }, confidence: 0.23 };
  const rising = { ...edge, point: { x: 0.45, y: 0.59 } };
  const read = (items = [rising], mid = marker) => hint.fromContact(130, items, mid, floor);
  assert.equal(read(), undefined);
  hint.observe(70, box(0.54, 0.63), 0.58, floor);
  assert.equal(read(), rising);
  assert.equal(read([rising, { ...rising }]), undefined);
  assert.equal(read([rising, box(0.39, 0.59)]), undefined);
  assert.equal(read([{ ...rising, point: { x: 0.45, y: 0.53 } }]), undefined);
  assert.equal(read([rising], { ...marker, confidence: 0.14 }), undefined);
  assert.equal(read([rising], { ...marker, timeMs: 130 }), undefined);
  assert.equal(hint.fromContact(130, [rising], marker), undefined);
  hint.reset();
  assert.equal(read(), undefined);
});

test("lost pose and manual corrections invalidate the previous descent", () => {
  for (const reset of ["lost", "seed", "reset"]) {
    const tracker = new OnlineBallTracker();
    tracker.seed(0, { x: 0.4, y: 0.58 });
    tracker.updateRanked(65, [box(0.455, 0.61)], true, pose, undefined, floor);
    tracker.updateRanked(130, [box(0.5, 0.635)], true, pose, undefined, floor);
    if (reset === "lost") tracker.updateRanked(195, [], false, pose);
    else if (reset === "seed") tracker.seed(195, staticPatch.point);
    else tracker.reset();
    assert.notEqual(tracker.updateRanked(260, [staticPatch, edge], true, pose)?.source, "motion");
  }
});

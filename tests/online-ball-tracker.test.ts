import test from "node:test";
import assert from "node:assert/strict";
import { type BallMeasurement, DEFAULT_ONLINE_BALL_TRACKER_CONFIG, OnlineBallTracker, floorContactY } from "../lib/motion/onlineBallTracker.ts";

const candidate = (x: number, y: number, confidence: number, source: "detected" | "color" | "motion", apparentSize?: number) =>
  ({ point: { x, y }, confidence, source, apparentSize });

test("a seed, stale point or prediction cannot enable near-hand pickup preference", () => {
  const tracker = new OnlineBallTracker();
  tracker.seed(0, { x: 0.4, y: 0.6 });
  assert.equal(tracker.recentMeasurement(60), undefined);
  tracker.update(65, [candidate(0.4, 0.6, 0.8, "detected", 0.06)]);
  assert.deepEqual(tracker.recentMeasurement(130), { x: 0.4, y: 0.6 });
  assert.equal(tracker.recentMeasurement(180), undefined);
  tracker.update(130, []);
  assert.equal(tracker.recentMeasurement(160), undefined);
});

test("only an acquired, high-identity object can carry a first sighting into move history", () => {
  const box = { ...candidate(0.5, 0.5, 0.5, "detected", 0.06), detectorId: "sports-ball", identityConfidence: 0.95 };
  for (const first of [box, { ...box, detectorId: "ball-temporal-v1" }, { ...box, identityConfidence: 0.3 }]) {
    const tracker = new OnlineBallTracker();
    assert.equal(tracker.update(0, [first]), null);
    const next = tracker.update(70, [{ ...box, point: { x: 0.5, y: 0.55 } }]);
    assert.deepEqual(next?.acquisitionBox, first === box ?
      { point: box.point, confidence: 0.5, timeMs: 0, size: 0.06, detectorId: box.detectorId } : undefined);
    assert.equal(tracker.update(140, [box])?.acquisitionBox, undefined);
  }
});

test("opposing radial edges hold a resting ball briefly when a moving leg wins the ranker", () => {
  const pose = { leftHip: { x: 0.4, y: 0.4 }, rightHip: { x: 0.6, y: 0.4 },
    leftKnee: { x: 0.4, y: 0.52 }, rightKnee: { x: 0.6, y: 0.52 } };
  const box = { ...candidate(0.5, 0.6, 0.6, "detected", 0.06), detectorId: "sports-ball", identityConfidence: 0.96 };
  const leg = { ...candidate(0.42, 0.55, 0.3, "motion", 0.04), identityConfidence: 0.8 };
  const edge = (y: number) => ({ ...candidate(0.5, y, 0.27, "motion", 0.04),
    detectorId: "radial-appearance-v1", identityConfidence: 0.1 });
  const edges = [leg, edge(0.59), edge(0.61)];
  const start = (x = 0.5) => {
    const tracker = new OnlineBallTracker();
    tracker.updateRanked(0, [{ ...box, point: { x, y: 0.6 } }], true, pose);
    tracker.updateRanked(70, [box], true, pose);
    return tracker;
  };
  const tracker = start();
  for (const time of [140, 210]) {
    const track = tracker.updateRanked(time, edges, true, pose);
    assert.deepEqual(track?.measurementPoint, box.point);
    assert.equal(track?.detectorId, "radial-appearance-v1");
    assert.equal(track?.confidence, 0.27);
  }
  assert.deepEqual(tracker.updateRanked(280, edges, true, pose)?.point, leg.point);
  for (const partial of [[leg, edge(0.59)], [leg, edge(0.58), edge(0.599)]]) {
    assert.deepEqual(start().updateRanked(140, partial, true, pose)?.point, leg.point);
  }
  for (const detectorId of ["sports-ball", "ball-temporal-v1"]) {
    const pickup = { ...box, detectorId, point: { x: 0.55, y: 0.52 } };
    assert.deepEqual(start().updateRanked(140, [...edges, pickup], true, pose)?.point, pickup.point);
  }
  assert.deepEqual(start(0.45).updateRanked(140, edges, true, pose)?.point, leg.point);
  assert.deepEqual(start().updateRanked(200, edges, true, pose)?.point, leg.point);
});

test("a quiet two-hand hold can coast past one knee match without concealing a release", () => {
  const pose = { leftHip: { x: 0.45, y: 0.52 }, rightHip: { x: 0.55, y: 0.52 },
    leftKnee: { x: 0.42, y: 0.61 }, rightKnee: { x: 0.58, y: 0.61 },
    leftWrist: { x: 0.45, y: 0.45, visibility: 0.9 }, rightWrist: { x: 0.55, y: 0.45, visibility: 0.9 } };
  const floor = { aspect: 0.56, y: 0.7 };
  const start = () => {
    const tracker = new OnlineBallTracker();
    tracker.seed(0, { x: 0.5, y: 0.45 });
    tracker.update(60, [candidate(0.5, 0.45, 0.9, "detected", 0.07)]);
    return tracker;
  };
  const knee = { ...candidate(0.44, 0.55, 0.15, "motion", 0.03), detectorId: "radial-appearance-v1", identityConfidence: 0.03 };
  const tracker = start();
  const hold = tracker.updateRanked(120, [knee], true, pose, undefined, floor);
  assert.equal(hold?.predicted, true);
  assert.equal(hold?.measurementPoint, undefined);
  assert.equal(tracker.updateRanked(180, [knee], true, pose, undefined, floor)?.predicted, false);
  const oneHand = { ...pose, leftWrist: { ...pose.leftWrist, visibility: 0.1 } };
  assert.equal(start().updateRanked(120, [knee], true, oneHand, undefined, floor)?.predicted, false);
  for (const source of ["motion", "detected"] as const) {
    const release = { ...candidate(0.46, 0.54, 0.5, source, 0.06), identityConfidence: 0.15 };
    assert.deepEqual(start().updateRanked(120, [release], true, pose, undefined, floor)?.measurementPoint, release.point);
  }
});

test("a weak shorts patch cannot override a verified descent to one moving floor edge", () => {
  const pose = { leftHip: { x: 0.48, y: 0.5 }, rightHip: { x: 0.52, y: 0.5 },
    leftKnee: { x: 0.4, y: 0.57 }, rightKnee: { x: 0.6, y: 0.57 } };
  const marker = { timeMs: 100, point: { x: 0.47, y: 0.626 }, confidence: 0.23 };
  const edge = candidate(0.50, 0.635, 0.25, "motion", 0.047);
  const patch = { ...candidate(0.53, 0.517, 0.79, "detected", 0.076),
    detectorId: "ball-patch-v1", identityConfidence: 0.72 };
  function run(reading = marker, items: BallMeasurement[] = [patch, edge], floor = 0.66, start = 0.55) {
    const tracker = new OnlineBallTracker();
    tracker.update(0, [candidate(0.36, start, 0.98, "detected", 0.077)]);
    tracker.update(65, [candidate(0.422, 0.591, 0.98, "detected", 0.077)]);
    return tracker.updateRanked(130, items, true, pose, reading, { aspect: 0.56, y: floor })?.measurementPoint;
  }
  assert.deepEqual(run(), edge.point);
  assert.deepEqual(run({ ...marker, confidence: 0.1 }), patch.point);
  assert.deepEqual(run({ ...marker, timeMs: 65 }), patch.point);
  assert.deepEqual(run(marker, [patch, edge, { ...edge, point: { x: 0.46, y: 0.63 } }]), patch.point);
  assert.deepEqual(run(marker, [edge, { ...patch, detectorId: "ball-triplet-v1" }]), patch.point);
  assert.deepEqual(run(marker, undefined, 0.85), patch.point);
  assert.deepEqual(run(marker, undefined, 0.66, 0.61), patch.point);
});

test("a shrinking object box needs to beat agreeing temporal and intermediate evidence", () => {
  const pose = { leftHip: { x: 0.48, y: 0.5 }, rightHip: { x: 0.52, y: 0.5 },
    leftKnee: { x: 0.4, y: 0.65 }, rightKnee: { x: 0.6, y: 0.65 } };
  const marker = { timeMs: 130, point: { x: 0.286, y: 0.49 }, confidence: 0.23 };
  function run(reading = marker, size = 0.04, confidence = 0.99, t = 165) {
    const tracker = new OnlineBallTracker();
    tracker.seed(0, { x: 0.28, y: 0.5 });
    tracker.update(100, [{ ...candidate(0.28, 0.5, 0.7, "detected", 0.065), identityConfidence: 0.95 }]);
    return tracker.updateRanked(t, [
      { ...candidate(0.48, 0.58, 0.18, "detected", size), detectorId: "sports-ball", identityConfidence: 0.99 },
      { ...candidate(0.3, 0.5, confidence, "detected", 0.07), detectorId: "ball-temporal-v1", identityConfidence: 0.77 },
    ], true, pose, reading)?.detectorId;
  }
  assert.equal(run(), "ball-temporal-v1");
  assert.equal(run({ ...marker, timeMs: 100 }), "sports-ball");
  assert.equal(run({ ...marker, timeMs: 170 }), "sports-ball");
  assert.equal(run({ ...marker, confidence: 0.18 }), "sports-ball");
  assert.equal(run({ ...marker, point: { x: 0.45, y: 0.5 } }), "sports-ball");
  assert.equal(run(marker, 0.06), "sports-ball");
  assert.equal(run(marker, 0.04, 0.96), "sports-ball");
  assert.equal(run(marker, 0.04, 0.99, 230), "sports-ball");
});

test("a measured diagonal path can reject a tiny high-ranked motion fragment", () => {
  const pose = { leftHip: { x: 0.4, y: 0.5 }, rightHip: { x: 0.6, y: 0.5 },
    leftKnee: { x: 0.4, y: 0.65 }, rightKnee: { x: 0.6, y: 0.65 } };
  const run = (t: number, fragmentSize = 0.02, mid?: { point: { x: number; y: number }; timeMs: number; confidence: number }, boxSize?: number) => {
    const tracker = new OnlineBallTracker();
    tracker.seed(0, { x: 0.7, y: 0.5 });
    tracker.update(65, [{ ...candidate(0.65, 0.54, 0.9, "detected", 0.07), identityConfidence: 0.9 }]);
    const disk = { ...candidate(0.57, 0.59, 0.27, "motion", 0.045), identityConfidence: 0.04 };
    const fragment = { ...candidate(0.61, 0.64, 0.15, "motion", fragmentSize), identityConfidence: 0.9 };
    const box = { ...candidate(0.76, 0.56, 0.13, "detected", boxSize), detectorId: "sports-ball", identityConfidence: 0.05 };
    const chosen = tracker.updateRanked(t, boxSize ? [disk, fragment, box] : [disk, fragment], true, pose, mid);
    assert.equal(disk.identityConfidence, 0.04);
    return chosen;
  };
  assert.equal(run(130)?.point.x, 0.57);
  assert.equal(run(130)?.source, "motion");
  assert.equal(run(130, 0.04)?.point.x, 0.61);
  assert.equal(run(130, 0.02, { point: { x: 0.63, y: 0.6 }, timeMs: 99, confidence: 0.2 })?.point.x, 0.61);
  assert.equal(run(130, 0.02, undefined, 0.022)?.point.x, 0.57);
  assert.equal(run(130, 0.02, undefined, 0.07)?.point.x, 0.61);
  assert.equal(run(200)?.point.x, 0.61);
});

test("a short camera interval does not turn a descending ball into a tiny arm fragment", () => {
  const pose = { leftHip: { x: 0.4, y: 0.5 }, rightHip: { x: 0.6, y: 0.5 },
    leftKnee: { x: 0.4, y: 0.65 }, rightKnee: { x: 0.6, y: 0.65 } };
  const run = (dt: number, y: number, initialX = 0.69, boxSize = 0.02, score = 0.18, identity = 0.03) => {
    const tracker = new OnlineBallTracker();
    tracker.seed(0, { x: initialX, y: 0.49 });
    tracker.update(75, [{ ...candidate(0.66, 0.52, 0.8, "detected", 0.07), identityConfidence: 0.9 }]);
    const disk = { ...candidate(0.58, y, 0.29, "motion", 0.045), identityConfidence: 0.04 };
    const arm = { ...candidate(0.63, 0.51, 0.13, "motion", 0.018), identityConfidence: 0.78 };
    const box = { ...candidate(0.7, 0.5, score, "detected", boxSize), detectorId: "sports-ball", identityConfidence: identity };
    return tracker.updateRanked(75 + dt, [disk, arm, box], true, pose)?.point.x;
  };
  assert.equal(run(60, 0.57), 0.58);
  assert.equal(run(80, 0.57), 0.58);
  assert.equal(run(60, 0.515), 0.63);
  assert.equal(run(60, 0.57, 0.67), 0.63);
  assert.equal(run(60, 0.57, 0.69, 0.07, 0.7, 0.99), 0.7);
  assert.equal(run(60, 0.57, 0.69, 0.02, 0.3), 0.63);
  assert.equal(run(60, 0.57, 0.69, 0.02, 0.18, 0.3), 0.63);
});

test("a falling marker distinguishes a continuing disk from a small hand fragment", () => {
  const pose = { leftHip: { x: 0.4, y: 0.5 }, rightHip: { x: 0.6, y: 0.5 },
    leftKnee: { x: 0.4, y: 0.65 }, rightKnee: { x: 0.6, y: 0.65 } };
  const run = (timeMs: number, y = 0.54) => {
    const tracker = new OnlineBallTracker();
    tracker.seed(0, { x: 0.7, y: 0.49 });
    tracker.update(75, [{ ...candidate(0.68, 0.52, 0.9, "detected", 0.06), identityConfidence: 0.9 }]);
    const hand = { ...candidate(0.62, 0.50, 0.13, "motion", 0.014), identityConfidence: 0.8 };
    const ball = { ...candidate(0.63, 0.56, 0.28, "motion", 0.028), identityConfidence: 0.21 };
    return tracker.updateRanked(140, [ball, hand], true, pose, { timeMs, point: { x: 0.66, y }, confidence: 0.23 });
  };
  assert.equal(run(105)?.measurementPoint?.x, 0.63);
  assert.equal(run(105, 0.51)?.measurementPoint?.x, 0.62);
  assert.equal(run(75)?.measurementPoint?.x, 0.62);
  assert.equal(run(140)?.measurementPoint?.x, 0.62);
});

test("a portrait descent can reach a lateral disk in pixel space but not an equally distant vertical one", () => {
  const pose = { leftHip: { x: 0.4, y: 0.5 }, rightHip: { x: 0.6, y: 0.5 },
    leftKnee: { x: 0.4, y: 0.65 }, rightKnee: { x: 0.6, y: 0.65 } };
  const run = (aspect: number, x = 0.565, y = 0.56) => {
    const tracker = new OnlineBallTracker();
    tracker.seed(0, { x: 0.69, y: 0.49 });
    tracker.update(75, [{ ...candidate(0.66, 0.52, 0.8, "detected", 0.07), identityConfidence: 0.9 }]);
    const disk = { ...candidate(x, y, 0.29, "motion", 0.045), identityConfidence: 0.04 };
    const fragment = { ...candidate(0.6, 0.63, 0.13, "motion", 0.02), identityConfidence: 0.78 };
    return tracker.updateRanked(135, [disk, fragment], true, pose, undefined, { aspect, y: 0.75 })?.point.x;
  };
  assert.equal(run(9 / 16), 0.565);
  assert.equal(run(1), 0.6);
  assert.equal(run(16 / 9), 0.6);
  assert.equal(run(9 / 16, 0.63, 0.62), 0.6);
  assert.equal(run(9 / 16, 0.54), 0.6);
});

test("an aligned moving edge can resolve a vertical patch reversal during lateral travel only", () => {
  const pose = { leftHip: { x: 0.4, y: 0.5 }, rightHip: { x: 0.6, y: 0.5 },
    leftKnee: { x: 0.4, y: 0.65 }, rightKnee: { x: 0.6, y: 0.65 } };
  function run(x = 0.61, edgeX = x, confidence = 0.42, t = 130, originY = 0.59, temporal = false) {
    const tracker = new OnlineBallTracker();
    tracker.seed(0, { x: 0.51, y: originY });
    tracker.update(65, [{ ...candidate(0.53, 0.5, 0.82, "detected", 0.07), identityConfidence: 0.8 }]);
    const patch = { ...candidate(x, 0.57, 0.99, "detected", 0.07), identityConfidence: 0.8,
      detectorId: temporal ? "ball-temporal-v1" : "ball-patch-v1" };
    const edge = { ...candidate(edgeX, 0.525, confidence, "motion", 0.034), identityConfidence: 0.19 };
    return tracker.updateRanked(t, [patch, edge], true, pose);
  }
  assert.equal(run()?.source, "motion");
  assert.equal(run()?.confidence, 0.42);
  assert.equal(run(0.54)?.source, "detected"); // vertical rebound
  assert.equal(run(0.61, 0.54)?.source, "detected");
  assert.equal(run(0.61, 0.61, 0.24)?.source, "detected");
  assert.equal(run(0.61, 0.61, 0.42, 180)?.source, "detected");
  assert.equal(run(0.61, 0.61, 0.42, 130, 0.44)?.source, "detected");
  assert.equal(run(0.61, 0.61, 0.42, 130, 0.59, true)?.source, "detected");
});

test("a rising moving edge can challenge a distant patch only at fast sampling rates", () => {
  const pose = { leftHip: { x: 0.4, y: 0.5 }, rightHip: { x: 0.6, y: 0.5 },
    leftKnee: { x: 0.4, y: 0.65 }, rightKnee: { x: 0.6, y: 0.65 } };
  function run(t: number, confidence: number, detectorId: string) {
    const tracker = new OnlineBallTracker();
    tracker.seed(0, { x: 0.5, y: 0.63 });
    tracker.update(80, [{ ...candidate(0.48, 0.59, 0.78, "motion", 0.08), identityConfidence: 0.9 }]);
    return tracker.updateRanked(t, [
      { ...candidate(0.68, 0.56, confidence, "detected", 0.07), detectorId, identityConfidence: 0.73 },
      { ...candidate(0.635, 0.53, 0.31, "motion", 0.04), identityConfidence: 0.05 },
    ], true, pose);
  }
  assert.equal(run(145, 0.96, "ball-patch-v1")?.point.x, 0.635);
  assert.equal(run(180, 0.96, "ball-patch-v1")?.point.x, 0.68);
  assert.equal(run(145, 0.99, "ball-patch-v1")?.point.x, 0.68);
  assert.equal(run(145, 0.96, "ball-temporal-v1")?.point.x, 0.68);
  assert.equal(run(145, 0.96, "sports-ball")?.point.x, 0.68);
});

test("continuity cannot give a tiny motion fragment priority over a stronger full ball box", () => {
  const run = (size: number, score: number, id = "sports-ball") => {
    const tracker = new OnlineBallTracker();
    tracker.seed(0, { x: 0.2, y: 0.5 });
    return tracker.update(70, [
      { ...candidate(0.2, 0.5, 0.3, "motion", size), identityConfidence: 0.9 },
      { ...candidate(0.45, 0.58, 0.15, "detected", 0.06), detectorId: id, identityConfidence: score },
    ])?.source;
  };
  assert.equal(run(0.025, 0.92), "detected");
  assert.equal(run(0.04, 0.92), "motion");
  assert.equal(run(0.025, 0.92, "ball-temporal-v1"), "motion");
  assert.equal(run(0.025, 0.89), "motion");
});

test("fuses candidates by continuity instead of confidence alone", () => {
  const tracker = new OnlineBallTracker(); tracker.seed(0, { x: 0.2, y: 0.5 });
  const result = tracker.update(100, [
    { point: { x: 0.24, y: 0.52 }, confidence: 0.5, source: "motion" },
    { point: { x: 0.9, y: 0.1 }, confidence: 0.99, source: "detected" },
  ]);
  assert.ok(result); assert.ok(result.point.x < 0.3); assert.equal(result.source, "motion");
});

test("a descending prediction can rebound at a visible floor, never overriding a measurement", () => {
  const pose = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.6, visibility: 0.9 }));
  pose[29].y = 0.83; pose[31].y = 0.84;
  const floor = floorContactY(pose, 16 / 9);
  assert.deepEqual(floor, { y: 0.84, aspect: 16 / 9 });
  pose[31].visibility = 0.1;
  assert.equal(floorContactY(pose, 16 / 9), undefined);
  pose[31].visibility = 1; pose[31].y = 1.1;
  assert.equal(floorContactY(pose, 16 / 9), undefined);
  const falling = () => {
    const tracker = new OnlineBallTracker();
    tracker.seed(0, { x: 0.4, y: 0.65 });
    tracker.update(100, [{ ...candidate(0.43, 0.78, 0.9, "detected", 0.06), identityConfidence: 0.95 }]);
    return tracker;
  };
  const tracker = falling();
  const prediction = tracker.update(200, [], false, undefined, floor);
  assert.equal(prediction?.predicted, true);
  assert.equal(prediction?.measurementPoint, undefined);
  assert.ok(Math.abs(prediction!.point.y - 0.7175) < 1e-6);
  assert.ok(tracker.update(250, [], false, undefined, floor)!.point.y < prediction!.point.y);
  assert.ok(falling().update(200, [])!.point.y > 0.9);
  const box = candidate(0.46, 0.85, 0.9, "detected", 0.06);
  assert.deepEqual(falling().update(200, [box], true, undefined, floor)?.point, box.point);
});

test("a sudden oversized color blob cannot transfer a fresh lock to the player's clothing", () => {
  const run = (extras: ReturnType<typeof candidate>[], delay = 100) => {
    const tracker = new OnlineBallTracker();
    tracker.seed(0, { x: 0.3, y: 0.5 });
    tracker.update(100, [candidate(0.32, 0.52, 0.9, "detected", 0.06)]);
    return tracker.update(100 + delay, [
      { ...candidate(0.35, 0.52, 0.44, "color", 0.105), identityConfidence: 0.91 },
      candidate(0.36, 0.53, 0.32, "motion", 0.025), ...extras,
    ]);
  };
  assert.equal(run([])?.predicted, true);
  assert.equal(run([candidate(0.37, 0.53, 0.8, "detected", 0.06)])?.source, "detected");
  const color = candidate(0.38, 0.52, 0.72, "color", 0.056);
  assert.deepEqual(run([color])?.point, color.point);
  assert.equal(run([], 250)?.source, "color");
});

const patch = (x: number, y: number, identityConfidence: number) => ({
  ...candidate(x, y, 0.95, "detected", 0.06), detectorId: "ball-patch-v1", identityConfidence,
});

test("two close circular edges can sustain a diagonal descent past a tiny motion fragment", () => {
  const pose = { leftHip: { x: 0.4, y: 0.5 }, rightHip: { x: 0.6, y: 0.5 },
    leftKnee: { x: 0.4, y: 0.62 }, rightKnee: { x: 0.6, y: 0.62 } };
  const speck = { ...candidate(0.62, 0.54, 0.11, "motion", 0.014), identityConfidence: 0.8 };
  const edge = (x: number, y: number) => ({ ...candidate(x, y, 0.45, "motion", 0.05),
    detectorId: "radial-appearance-v1", identityConfidence: 0.05 });
  const follow = (items: BallMeasurement[]) => {
    const tracker = new OnlineBallTracker();
    tracker.update(0, [patch(0.39, 0.48, 0.95)]);
    tracker.update(70, [patch(0.43, 0.52, 0.95)]);
    return tracker.updateRanked(140, [speck, ...items], true, pose)?.measurementPoint;
  };
  const near = edge(0.47, 0.56), second = edge(0.48, 0.575);
  assert.deepEqual(follow([second, near]), near.point);
  assert.notDeepEqual(follow([near]), near.point);
  assert.notDeepEqual(follow([near, near]), near.point);
  assert.notDeepEqual(follow([near, edge(0.4, 0.6)]), near.point);
  const box = { ...candidate(0.49, 0.54, 0.91, "detected", 0.06), detectorId: "sports-ball", identityConfidence: 0.97 };
  assert.deepEqual(follow([box, near, second]), box.point);
});

test("a still knee patch across a vertical bounce is not a measured reversal", () => {
  const pose = { leftHip: { x: 0.4, y: 0.4 }, rightHip: { x: 0.6, y: 0.4 },
    leftKnee: { x: 0.4, y: 0.52 }, rightKnee: { x: 0.6, y: 0.52 },
    leftShoulder: { x: 0.38, y: 0.3 }, rightShoulder: { x: 0.62, y: 0.3 } };
  const floor = { y: 0.66, aspect: 0.56 };
  const follow = (next: BallMeasurement) => {
    const tracker = new OnlineBallTracker();
    tracker.update(0, [patch(0.64, 0.55, 0.95)]);
    tracker.update(70, [patch(0.64, 0.62, 0.95)]);
    return tracker.updateRanked(140, [next], true, pose, undefined, floor);
  };
  const knee = patch(0.42, 0.56, 0.96);
  assert.equal(follow(knee)?.predicted, true);
  assert.equal(follow(knee)?.measurementPoint, undefined);
  assert.deepEqual(follow({ ...knee, detectorId: "sports-ball" })?.measurementPoint, knee.point);
  const rebound = patch(0.62, 0.57, 0.97);
  assert.deepEqual(follow(rebound)?.measurementPoint, rebound.point);
});

test("a unique stationary disk can disambiguate a knee before the first model box", () => {
  const pose = { leftHip: { x: 0.12, y: 0.5 }, rightHip: { x: 0.22, y: 0.5 },
    leftKnee: { x: 0.1, y: 0.74 }, rightKnee: { x: 0.2, y: 0.74 } };
  const edge = (x: number, y: number, identityConfidence: number) => ({
    ...candidate(x, y, 0.52, "motion", 0.04), detectorId: "radial-appearance-v1", identityConfidence,
  });
  const leg = edge(0.15, 0.74, 0.9);
  const disk = edge(0.44, 0.6, 0.8);
  const other = edge(0.57, 0.6, 0.75);
  const fresh = edge(0.443, 0.6, 0);
  const follow = (extra: BallMeasurement[] = [], hand = false) => {
    const tracker = new OnlineBallTracker();
    tracker.updateRanked(0, [leg, disk, other], true, pose);
    return tracker.updateRanked(70, [leg, fresh, ...extra], true,
      hand ? { ...pose, rightWrist: leg.point } : pose)?.measurementPoint;
  };
  assert.deepEqual(follow(), fresh.point);
  assert.deepEqual(follow([other]), leg.point);
  assert.deepEqual(follow([], true), leg.point);
  const box = { ...candidate(0.2, 0.66, 0.9, "detected", 0.06), detectorId: "sports-ball", identityConfidence: 0.98 };
  assert.notDeepEqual(follow([box]), fresh.point);
});

test("a resting edge can lose its pose score and gain a matching box without losing its location", () => {
  const pose = { leftHip: { x: 0.1, y: 0.4 }, rightHip: { x: 0.2, y: 0.4 },
    leftKnee: { x: 0.1, y: 0.7 }, rightKnee: { x: 0.2, y: 0.7 } };
  const tracker = new OnlineBallTracker();
  const disk = { ...candidate(0.45, 0.6, 0.52, "motion", 0.04), detectorId: "radial-appearance-v1", identityConfidence: 0.9 };
  const edge = { ...disk, identityConfidence: 0.02 };
  const leg = { ...candidate(0.32, 0.55, 0.43, "motion", 0.012), identityConfidence: 0.9 };
  const box = { ...candidate(0.454, 0.6, 0.2, "detected", 0.052), detectorId: "sports-ball", identityConfidence: 0.9 };
  tracker.updateRanked(0, [disk], true, pose);
  assert.equal(tracker.restingSearch(70), undefined);
  tracker.updateRanked(70, [edge], true, pose);
  assert.deepEqual(tracker.restingSearch(140), disk.point);
  assert.deepEqual(tracker.updateRanked(140, [box, leg], true, pose)?.measurementPoint, box.point);
  assert.deepEqual(tracker.updateRanked(210, [leg, edge], true, pose)?.measurementPoint, edge.point);
  assert.equal(tracker.restingSearch(400), undefined);
  const pickup = { ...box, point: { x: 0.4, y: 0.51 }, confidence: 0.9 };
  assert.deepEqual(tracker.updateRanked(280, [pickup, edge], true, pose)?.measurementPoint, pickup.point);
  assert.equal(tracker.restingSearch(350), undefined);
});

test("repeated radial acquisition resists a walking leg but yields on pickup or timeout", () => {
  const pose = { leftHip: { x: 0.2, y: 0.5 }, rightHip: { x: 0.3, y: 0.5 },
    leftKnee: { x: 0.2, y: 0.66 }, rightKnee: { x: 0.3, y: 0.66 } };
  const floor = { y: 0.8, aspect: 0.56 };
  const edge = { ...candidate(0.44, 0.6, 0.5, "motion", 0.04), detectorId: "radial-appearance-v1", identityConfidence: 0.9 };
  const leg = { ...candidate(0.29, 0.58, 0.45, "motion", 0.02), identityConfidence: 0.95 };
  const fresh = { ...edge, point: { x: 0.435, y: 0.6 }, identityConfidence: 0 };
  const pickup = { ...candidate(0.48, 0.53, 0.9, "detected", 0.06), detectorId: "sports-ball", identityConfidence: 0.98 };
  const start = (first = edge) => {
    const tracker = new OnlineBallTracker();
    tracker.updateRanked(0, [first], true, pose);
    tracker.updateRanked(70, [edge], true, pose);
    return tracker;
  };
  const tracker = start();
  assert.deepEqual(tracker.updateRanked(140, [leg, fresh], true, pose)?.measurementPoint, fresh.point);
  const coast = tracker.updateRanked(210, [patch(0.2, 0.8, 0.95)], true, pose, undefined, floor);
  assert.equal(coast?.predicted, true);
  assert.equal(coast?.measurementPoint, undefined);
  assert.deepEqual(tracker.updateRanked(280, [leg, edge], true, pose)?.measurementPoint, edge.point);
  assert.deepEqual(tracker.updateRanked(350, [pickup, fresh], true, pose)?.measurementPoint, pickup.point);
  const expired = start();
  for (let t = 140; t <= 1470; t += 70) expired.updateRanked(t, [edge], true, pose);
  assert.deepEqual(expired.updateRanked(1540, [leg, fresh], true, pose)?.measurementPoint, leg.point);
  assert.deepEqual(start({ ...edge, detectorId: "other" }).updateRanked(140, [leg, fresh], true, pose)?.measurementPoint, leg.point);
});

test("a floor pickup can coast past a swinging shoe without inventing a measurement", () => {
  const pose = { leftHip: { x: 0.4, y: 0.4 }, rightHip: { x: 0.6, y: 0.4 },
    leftKnee: { x: 0.4, y: 0.52 }, rightKnee: { x: 0.6, y: 0.52 },
    rightWrist: { x: 0.46, y: 0.57, visibility: 0.8 } };
  const floor = { y: 0.66, aspect: 0.56 };
  const shoe = { ...patch(0.12, 0.62, 0.95), detectorId: "ball-temporal-v1" };
  const start = () => {
    const tracker = new OnlineBallTracker();
    tracker.update(0, [patch(0.42, 0.62, 0.95)]);
    tracker.update(70, [patch(0.43, 0.62, 0.95)]);
    return tracker;
  };
  const tracker = start();
  for (const t of [140, 210, 280]) {
    const track = tracker.updateRanked(t, [shoe], true, pose, undefined, floor);
    assert.equal(track?.predicted, true);
    assert.equal(track?.measurementPoint, undefined);
    assert.equal(track?.point.x, 0.43);
  }
  assert.equal(tracker.updateRanked(350, [shoe], true, pose, undefined, floor)?.predicted, false);
  const object = { ...shoe, detectorId: "sports-ball" };
  assert.equal(start().updateRanked(140, [object], true, pose, undefined, floor)?.detectorId, "sports-ball");
  const low = { ...pose, rightWrist: { ...pose.rightWrist, visibility: 0.1 } };
  assert.equal(start().updateRanked(140, [shoe], true, low, undefined, floor)?.predicted, false);
});

test("a shoe patch cannot pull a fresh stationary ball to the floor", () => {
  const tracker = new OnlineBallTracker();
  const shoe = patch(0.48, 0.84, 0.98);
  tracker.seed(0, { x: 0.51, y: 0.5 });
  const missed = tracker.update(100, [shoe]);
  assert.equal(missed?.predicted, true);
  assert.equal(missed?.measurementPoint, undefined);
  assert.deepEqual(tracker.update(200, [shoe])?.measurementPoint, shoe.point);
  tracker.seed(0, { x: 0.51, y: 0.5 });
  const model = { ...shoe, detectorId: "sports-ball" };
  assert.deepEqual(tracker.update(100, [model])?.measurementPoint, model.point);
  tracker.seed(0, { x: 0.51, y: 0.4 });
  tracker.update(100, [patch(0.5, 0.5, 0.95)]);
  assert.deepEqual(tracker.update(200, [shoe])?.measurementPoint, shoe.point);
  const rebound = patch(0.49, 0.52, 0.95);
  assert.deepEqual(tracker.update(300, [rebound])?.measurementPoint, rebound.point);
});

test("a close patch beats an opposite wrist but not a fast transfer on course", () => {
  const tracker = new OnlineBallTracker();
  const near = patch(0.21, 0.67, 0.61);
  const far = patch(0.52, 0.5, 0.99);
  tracker.seed(0, { x: 0.2, y: 0.55 });
  assert.deepEqual(tracker.update(100, [far, near])?.measurementPoint, near.point);
  tracker.seed(0, { x: 0.2, y: 0.55 });
  assert.deepEqual(tracker.update(100, [far])?.measurementPoint, far.point);
  tracker.seed(0, { x: 0.04, y: 0.55 });
  tracker.update(100, [patch(0.2, 0.55, 0.92)]);
  assert.deepEqual(tracker.update(200, [far, near])?.measurementPoint, far.point);
});

test("disambiguates competing patches horizontally without overruling a model box", () => {
  const tracker = new OnlineBallTracker();
  const bounce = patch(0.29, 0.53, 0.79);
  const knee = patch(0.47, 0.61, 0.87);
  tracker.seed(0, { x: 0.3, y: 0.65 });
  assert.deepEqual(tracker.update(100, [bounce, knee])?.point, bounce.point);
  tracker.seed(0, { x: 0.3, y: 0.65 });
  const model = { ...patch(0.49, 0.64, 0.9), detectorId: "sports-ball" };
  assert.deepEqual(tracker.update(100, [bounce, knee, model])?.point, model.point);
  tracker.seed(0, { x: 0.3, y: 0.65 });
  assert.deepEqual(tracker.update(100, [bounce, { ...knee, identityConfidence: 0.99 }])?.point, knee.point);
});

test("confirmed lateral travel guards against a motion blob jumping behind the ball", () => {
  const run = (change: Partial<{ timeMs: number; confidence: number; point: {x:number;y:number} }> = {},
    source: "motion" | "detected" = "motion", x = 0.38) => {
    const tracker = new OnlineBallTracker();
    tracker.seed(0, { x: 0.36, y: 0.55 });
    tracker.update(67, [{ ...candidate(0.4, 0.6, 0.9, "detected"), identityConfidence: 0.96 }]);
    return tracker.update(134, [candidate(x, 0.59, 0.8, source)], true,
      { timeMs: 101, point: { x: 0.42, y: 0.625 }, confidence: 0.37, ...change });
  };
  assert.equal(run()?.predicted, true);
  assert.equal(run({ timeMs: 134 })?.predicted, false);
  assert.equal(run({ confidence: 0.1 })?.predicted, false);
  assert.equal(run({ point: { x: 0.38, y: 0.61 } })?.predicted, false);
  assert.equal(run({}, "detected")?.predicted, false);
  assert.equal(run({}, "motion", 0.44)?.predicted, false);
});

test("bridges short losses but expires stale tracks", () => {
  const tracker = new OnlineBallTracker(300); tracker.seed(0, { x: 0.2, y: 0.5 });
  tracker.update(100, [{ point: { x: 0.3, y: 0.5 }, confidence: 0.8, source: "detected" }]);
  const predicted = tracker.update(200, []); assert.ok(predicted?.predicted); assert.ok(predicted.point.x > 0.3);
  assert.equal(tracker.update(450, []), null);
});

test("manual seed enables low-confidence reacquisition", () => {
  const tracker = new OnlineBallTracker(); tracker.seed(1000, { x: 0.5, y: 0.6 });
  const result = tracker.update(1100, [{ point: { x: 0.54, y: 0.62 }, confidence: 0.25, source: "motion" }]);
  assert.ok(result); assert.equal(result.predicted, false);
});

test("rejects a far high-confidence distractor after establishing a track", () => {
  const tracker = new OnlineBallTracker(); tracker.seed(0, { x: 0.2, y: 0.5 });
  tracker.update(100, [{ point: { x: 0.24, y: 0.5 }, confidence: 0.65, source: "motion" }]);
  const result = tracker.update(200, [{ point: { x: 0.58, y: 0.5 }, confidence: 0.99, source: "detected" }]);
  assert.ok(result?.predicted); assert.ok(result.point.x < 0.35);
});

test("retains plausible fast motion with an adaptive association gate", () => {
  const tracker = new OnlineBallTracker(); tracker.seed(0, { x: 0.2, y: 0.5 });
  assert.equal(tracker.update(100, [{ point: { x: 0.3, y: 0.5 }, confidence: 0.7, source: "motion" }])?.predicted, false);
  const result = tracker.update(200, [{ point: { x: 0.43, y: 0.5 }, confidence: 0.7, source: "motion" }]);
  assert.ok(result); assert.equal(result.predicted, false); assert.ok(result.point.x > 0.38);
});

test("decays prediction confidence by elapsed time rather than frame count", () => {
  const stepped = new OnlineBallTracker(); stepped.seed(0, { x: 0.2, y: 0.5 });
  stepped.update(100, []); const steppedResult = stepped.update(200, []);
  const single = new OnlineBallTracker(); single.seed(0, { x: 0.2, y: 0.5 });
  const singleResult = single.update(200, []);
  assert.ok(steppedResult && singleResult);
  assert.ok(Math.abs(steppedResult.confidence - singleResult.confidence) < 0.000001);
});

test("does not acquire a negligible pose-demoted visual candidate", () => {
  const tracker = new OnlineBallTracker();
  assert.equal(tracker.update(0, [{ point: { x: 0.5, y: 0.9 }, confidence: 0.02, source: "motion" }]), null);
});

test("does not acquire candidates while player evidence is unavailable", () => {
  const tracker = new OnlineBallTracker();
  const distractor = [{ point: { x: 0.5, y: 0.5 }, confidence: 0.9, source: "color" as const }];
  assert.equal(tracker.update(0, distractor, false), null);
  assert.equal(tracker.update(100, distractor, false), null);
});

test("predicts briefly instead of resetting when player evidence is temporarily unavailable", () => {
  const tracker = new OnlineBallTracker(300); tracker.seed(0, { x: 0.2, y: 0.5 });
  tracker.update(100, [{ point: { x: 0.3, y: 0.5 }, confidence: 0.8, source: "motion" }]);
  const predicted = tracker.update(200, [{ point: { x: 0.9, y: 0.1 }, confidence: 0.99, source: "color" }], false);
  assert.ok(predicted?.predicted); assert.ok(predicted.point.x < 0.5);
  assert.equal(tracker.update(450, [], false), null);
});

test("the next object box can confirm a stationary alternate instead of a moving shoe", () => {
  const shoe = { ...candidate(0.19, 0.5, 0.5, "motion", 0.08), detectorId: "radial-appearance-v1", identityConfidence: 0.9 };
  const ball = { ...candidate(0.44, 0.61, 0.36, "motion", 0.04), detectorId: "radial-appearance-v1", identityConfidence: 0.84 };
  const box = { ...candidate(0.45, 0.61, 0.17, "detected", 0.06), detectorId: "sports-ball", identityConfidence: 0.92 };
  function start() {
    const tracker = new OnlineBallTracker();
    assert.equal(tracker.update(0, [shoe, ball]), null);
    return tracker;
  }
  const hit = start().update(66, [shoe, box]);
  assert.equal(hit?.detectorId, box.detectorId);
  assert.deepEqual(hit?.measurementPoint, box.point);
  assert.equal(start().update(160, [shoe, box])?.detectorId, shoe.detectorId);
  assert.equal(start().update(66, [shoe, { ...box, detectorId: "ball-temporal-v1" }])?.detectorId, shoe.detectorId);
  assert.equal(start().update(66, [shoe, { ...box, confidence: 0.11 }])?.detectorId, shoe.detectorId);
  const lost = start();
  assert.equal(lost.update(66, [box], false), null);
  assert.equal(lost.update(130, [box]), null);
  const reset = start();
  reset.reset();
  assert.equal(reset.update(60, [box]), null);
});

test("requires two coherent frames before automatic acquisition", () => {
  const tracker = new OnlineBallTracker();
  assert.equal(tracker.update(0, [{ point: { x: 0.4, y: 0.6 }, confidence: 0.7, source: "motion" }]), null);
  const acquired = tracker.update(100, [{ point: { x: 0.46, y: 0.62 }, confidence: 0.65, source: "motion" }]);
  assert.ok(acquired); assert.equal(acquired.predicted, false);
  assert.deepEqual(acquired.measurementPoint, { x: 0.46, y: 0.62 });
});

test("acquires a held ball after two coherent frames", () => {
  const tracker = new OnlineBallTracker();
  assert.equal(tracker.update(0, [{ point: { x: 0.5, y: 0.6 }, confidence: 0.95, source: "motion" }]), null);
  const acquired = tracker.update(100, [{ point: { x: 0.5, y: 0.6 }, confidence: 0.95, source: "motion" }]);
  assert.ok(acquired); assert.equal(acquired.predicted, false);
});

test("reports provenance only from the measurement that confirms acquisition", () => {
  const tracker = new OnlineBallTracker();
  assert.equal(tracker.update(0, [{ point: { x: 0.4, y: 0.6 }, confidence: 0.9, source: "detected", detectorId: "pending-detector" }]), null);
  const acquired = tracker.update(100, [{ point: { x: 0.43, y: 0.61 }, confidence: 0.7, source: "motion" }]);
  assert.ok(acquired); assert.equal(acquired.source, "motion"); assert.equal(acquired.detectorId, undefined);
  assert.deepEqual(acquired.measurementPoint, { x: 0.43, y: 0.61 });
});

test("does not reseed an expired track from one isolated distractor", () => {
  const tracker = new OnlineBallTracker(300); tracker.seed(0, { x: 0.2, y: 0.5 });
  tracker.update(100, [{ point: { x: 0.24, y: 0.5 }, confidence: 0.7, source: "motion" }]);
  assert.equal(tracker.update(500, [{ point: { x: 0.8, y: 0.2 }, confidence: 0.99, source: "detected" }]), null);
  assert.equal(tracker.update(800, []), null);
});

test("alternating distant automatic candidates never confirm an identity", () => {
  const tracker = new OnlineBallTracker();
  assert.equal(tracker.update(0, [{ point: { x: 0.1, y: 0.5 }, confidence: 0.8, source: "motion" }]), null);
  assert.equal(tracker.update(100, [{ point: { x: 0.9, y: 0.5 }, confidence: 0.8, source: "motion" }]), null);
  assert.equal(tracker.update(200, [{ point: { x: 0.1, y: 0.5 }, confidence: 0.8, source: "motion" }]), null);
  assert.equal(tracker.update(300, [{ point: { x: 0.9, y: 0.5 }, confidence: 0.8, source: "motion" }]), null);
});

test("switches from a stale heuristic lock after two coherent learned detections", () => {
  const tracker = new OnlineBallTracker(500, 3.5, { immediateDetectedMinimumConfidence: Number.POSITIVE_INFINITY });
  tracker.seed(0, { x: 0.2, y: 0.5 });
  assert.ok(tracker.update(100, [
    { point: { x: 0.21, y: 0.5 }, confidence: 0.6, source: "motion", apparentSize: 0.01 },
    { point: { x: 0.7, y: 0.5 }, confidence: 0.7, source: "detected", apparentSize: 0.05 },
  ])!.point.x < 0.3);
  const switched = tracker.update(200, [
    { point: { x: 0.22, y: 0.5 }, confidence: 0.6, source: "motion", apparentSize: 0.01 },
    { point: { x: 0.74, y: 0.52 }, confidence: 0.65, source: "detected", apparentSize: 0.05 },
  ]);
  assert.ok(switched); assert.equal(switched.source, "detected"); assert.ok(switched.point.x > 0.7);
});

test("optionally lets a strong ball-sized learned detection replace a stale lock immediately", () => {
  const tracker = new OnlineBallTracker(500, 3.5, {
    immediateDetectedMinimumConfidence: 0.3,
    immediateDetectedMinimumSize: 0.04,
    immediateDetectedMaximumSize: 0.09,
    immediateDetectedMaximumDistance: 1.5,
  });
  tracker.seed(0, { x: 0.2, y: 0.5 });
  const result = tracker.update(100, [
    { point: { x: 0.21, y: 0.5 }, confidence: 0.7, source: "motion", apparentSize: 0.02 },
    { point: { x: 0.75, y: 0.55 }, confidence: 0.4, source: "detected", apparentSize: 0.06 },
  ]);
  assert.equal(result?.source, "detected"); assert.ok(result!.point.x > 0.7);
});

test("optionally switches from a stale lock after two coherent ball-sized motion candidates", () => {
  const tracker = new OnlineBallTracker(500, 3.5, {
    immediateDetectedMinimumConfidence: Number.POSITIVE_INFINITY,
    challengerMotionMinimumConfidence: 0.18,
    challengerMotionMinimumSize: 0.02,
  });
  tracker.seed(0, { x: 0.2, y: 0.5 });
  const first = tracker.update(100, [
    { point: { x: 0.21, y: 0.5 }, confidence: 0.7, source: "motion", apparentSize: 0.01 },
    { point: { x: 0.7, y: 0.62 }, confidence: 0.22, source: "motion", apparentSize: 0.03 },
  ]);
  assert.ok(first!.point.x < 0.3);
  const switched = tracker.update(200, [
    { point: { x: 0.22, y: 0.5 }, confidence: 0.7, source: "motion", apparentSize: 0.01 },
    { point: { x: 0.74, y: 0.64 }, confidence: 0.2, source: "motion", apparentSize: 0.03 },
  ]);
  assert.equal(switched?.source, "motion"); assert.ok(switched!.point.x > 0.7);
});

test("can disable coherent color challengers during an occlusion", () => {
  const tracker = new OnlineBallTracker(500, 3.5, { challengerColorMinimumConfidence: 2 });
  tracker.seed(0, { x: 0.2, y: 0.5 });
  const distractor = (x: number) => [{ point: { x, y: 0.75 }, confidence: 0.7, source: "color" as const, apparentSize: 0.05 }];
  assert.equal(tracker.update(100, distractor(0.7))?.predicted, true);
  const result = tracker.update(200, distractor(0.72));
  assert.equal(result?.predicted, true); assert.ok(result!.point.x < 0.4);
});

test("uses the calibrated default to confirm a distant moderate-confidence learned ball", () => {
  const tracker = new OnlineBallTracker(); tracker.seed(0, { x: 0.2, y: 0.5 });
  const first = tracker.update(100, [
    { point: { x: 0.21, y: 0.5 }, confidence: 0.7, source: "motion", apparentSize: 0.02 },
    { point: { x: 0.75, y: 0.55 }, confidence: 0.1, source: "detected", apparentSize: 0.06 },
  ]);
  assert.equal(first?.source, "motion");
  const result = tracker.update(200, [
    { point: { x: 0.22, y: 0.5 }, confidence: 0.7, source: "motion", apparentSize: 0.02 },
    { point: { x: 0.77, y: 0.55 }, confidence: 0.1, source: "detected", apparentSize: 0.06 },
  ]);
  assert.equal(result?.source, "detected"); assert.ok(result!.point.x > 0.7);
});

test("uses repeat-robust challenger thresholds in the live default", () => {
  assert.deepEqual({
    motionConfidence: DEFAULT_ONLINE_BALL_TRACKER_CONFIG.challengerMotionMinimumConfidence,
    motionSize: DEFAULT_ONLINE_BALL_TRACKER_CONFIG.challengerMotionMinimumSize,
    colorConfidence: DEFAULT_ONLINE_BALL_TRACKER_CONFIG.challengerColorMinimumConfidence,
    immediateDistance: DEFAULT_ONLINE_BALL_TRACKER_CONFIG.immediateDetectedMaximumDistance,
    sizeWeight: DEFAULT_ONLINE_BALL_TRACKER_CONFIG.associationSizeWeight,
    appearanceWeight: DEFAULT_ONLINE_BALL_TRACKER_CONFIG.associationAppearanceWeight,
    challengerAppearanceWeight: DEFAULT_ONLINE_BALL_TRACKER_CONFIG.challengerAppearanceWeight,
    identityQualityWeight: DEFAULT_ONLINE_BALL_TRACKER_CONFIG.identityQualityWeight,
    identityOverride: DEFAULT_ONLINE_BALL_TRACKER_CONFIG.identityOverrideMinimumConfidence,
    measurementGain: DEFAULT_ONLINE_BALL_TRACKER_CONFIG.measurementCorrectionGain,
    velocityGain: DEFAULT_ONLINE_BALL_TRACKER_CONFIG.velocityCorrectionGain,
  }, { motionConfidence: 0.2, motionSize: 0.035, colorConfidence: 0.25, immediateDistance: 0.3,
    sizeWeight: 0.15, appearanceWeight: 0.3, challengerAppearanceWeight: 0,
    identityQualityWeight: 0.5, identityOverride: 0.5,
    measurementGain: 1, velocityGain: 0.35 });
});

test("requires a distant learned candidate to confirm when immediate override distance is bounded", () => {
  const tracker = new OnlineBallTracker(500, 3.5, { immediateDetectedMaximumDistance: 0.2 });
  tracker.update(0, [candidate(0.25, 0.5, 0.8, "color", 0.05)]);
  tracker.update(100, [candidate(0.26, 0.5, 0.8, "color", 0.05)]);
  const firstChallenge = tracker.update(200, [candidate(0.8, 0.5, 0.9, "detected", 0.06)]);
  assert.ok(firstChallenge); assert.ok(firstChallenge.point.x < 0.4);
  const confirmed = tracker.update(300, [candidate(0.81, 0.5, 0.9, "detected", 0.06)]);
  assert.ok(confirmed); assert.ok(confirmed.point.x > 0.7);
});

test("can use apparent-size continuity to disambiguate equally close candidates", () => {
  const tracker = new OnlineBallTracker(500, 3.5, { associationQualityWeight: 0.2, associationSizeWeight: 0.6,
    immediateDetectedMinimumConfidence: 2 });
  tracker.update(0, [candidate(0.4, 0.5, 0.8, "color", 0.05)]);
  tracker.update(100, [candidate(0.41, 0.5, 0.8, "color", 0.05)]);
  const track = tracker.update(200, [
    candidate(0.42, 0.5, 0.75, "motion", 0.1),
    candidate(0.44, 0.5, 0.7, "motion", 0.05),
  ]);
  assert.ok(track?.measurementPoint?.x && track.measurementPoint.x > 0.43);
});

test("can use color-neutral appearance evidence to disambiguate equally close candidates", () => {
  const tracker = new OnlineBallTracker(500, 3.5, { associationQualityWeight: 0.2, associationSizeWeight: 0,
    associationAppearanceWeight: 0.7, immediateDetectedMinimumConfidence: 2 });
  tracker.seed(0, { x: 0.5, y: 0.5 });
  const track = tracker.update(100, [
    { point: { x: 0.48, y: 0.5 }, confidence: 0.8, source: "motion", appearanceConfidence: 0.2 },
    { point: { x: 0.52, y: 0.5 }, confidence: 0.6, source: "motion", appearanceConfidence: 0.95 },
  ]);
  assert.ok(track?.measurementPoint); assert.ok(track.measurementPoint.x > 0.5);
});

test("can emit the accepted measurement without positional lag", () => {
  const tracker = new OnlineBallTracker(500, 3.5, { measurementCorrectionGain: 1,
    immediateDetectedMinimumConfidence: 2 });
  tracker.seed(0, { x: 0.4, y: 0.5 });
  const track = tracker.update(100, [candidate(0.5, 0.55, 0.7, "motion", 0.05)]);
  assert.deepEqual(track?.point, { x: 0.5, y: 0.55 });
});

test("can use appearance to choose between coherent distant identity challengers", () => {
  const tracker = new OnlineBallTracker(500, 3.5, { immediateDetectedMinimumConfidence: 2,
    challengerAppearanceWeight: 0.8 });
  tracker.seed(0, { x: 0.2, y: 0.5 });
  const candidates = (offset: number) => [
    { point: { x: 0.21 + offset, y: 0.5 }, confidence: 0.7, source: "motion" as const,
      apparentSize: 0.01, appearanceConfidence: 0.2 },
    { point: { x: 0.65 + offset, y: 0.55 }, confidence: 0.8, source: "motion" as const,
      apparentSize: 0.05, appearanceConfidence: 0.1 },
    { point: { x: 0.75 + offset, y: 0.55 }, confidence: 0.4, source: "motion" as const,
      apparentSize: 0.05, appearanceConfidence: 0.95 },
  ];
  assert.ok(tracker.update(100, candidates(0))!.point.x < 0.3);
  const switched = tracker.update(200, candidates(0.01));
  assert.ok(switched); assert.ok(switched.point.x > 0.7);
});

test("can immediately recover a distant calibration-ranker identity", () => {
  const tracker = new OnlineBallTracker(500, 3.5, { immediateDetectedMinimumConfidence: 2,
    identityOverrideMinimumConfidence: 0.9 });
  tracker.seed(0, { x: 0.2, y: 0.5 });
  const recovered = tracker.update(100, [
    { point: { x: 0.22, y: 0.5 }, confidence: 0.8, source: "motion", identityConfidence: 0.1 },
    { point: { x: 0.75, y: 0.6 }, confidence: 0.02, source: "motion", identityConfidence: 0.98 },
  ]);
  assert.ok(recovered); assert.ok(recovered.point.x > 0.7); assert.ok(recovered.confidence > 0.45);
});
test("a near tie follows the predicted path but stronger evidence can reverse the ball", () => {
  const tracker = new OnlineBallTracker();
  const ball = (x: number, identityConfidence: number) => ({
    point: { x, y: 0.5 }, source: "detected" as const, confidence: 0.8, identityConfidence,
  });
  tracker.seed(0, { x: 0.3, y: 0.5 });
  tracker.update(100, [ball(0.4, 0.9)]);
  assert.equal(tracker.update(200, [ball(0.3, 0.83), ball(0.5, 0.8)])?.point.x, 0.5);
  assert.equal(tracker.update(300, [ball(0.4, 0.95), ball(0.6, 0.8)])?.point.x, 0.4);
});

test("constant velocity survives consecutive identity updates followed by an occlusion", () => {
  const tracker = new OnlineBallTracker();
  tracker.seed(0, { x: 0.2, y: 0.5 });
  for (const t of [100, 200]) tracker.update(t, [{ point: { x: 0.2 + t / 2000, y: 0.5 },
    confidence: 0.8, source: "detected", identityConfidence: 0.99 }]);
  const prediction = tracker.update(300, []);
  assert.ok(prediction?.predicted);
  assert.ok(Math.abs(prediction.point.x - 0.35) < 1e-6);
});

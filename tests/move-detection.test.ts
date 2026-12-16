import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_MOVE_DETECTION_CONFIG, detectMoveCandidates, detectMoves, resolveMoveDetections, summarizeAnalysis } from "../lib/motion/detectMoves.ts";
import type { MotionObservation, MoveDetection, MoveName } from "../lib/motion/types.ts";

const frame = (timeMs: number, ballX: number, ballY = 0.62): MotionObservation => ({
  timeMs, poseConfidence: 0.9, ballConfidence: 0.85,
  leftWrist: { x: 0.32, y: 0.58 }, rightWrist: { x: 0.68, y: 0.58 },
  leftHip: { x: 0.4, y: 0.48 }, rightHip: { x: 0.6, y: 0.48 },
  leftKnee: { x: 0.42, y: 0.75 }, rightKnee: { x: 0.58, y: 0.75 },
  ball: { x: ballX, y: ballY },
});

const detection = (move: MoveName, startMs: number, endMs: number, confidence: number): MoveDetection =>
  ({ move, startMs, endMs, confidence, evidence: [] });

test("uses repeat-robust lateral transfer defaults", () => {
  assert.equal(DEFAULT_MOVE_DETECTION_CONFIG.minimumLateralDurationMs, 400);
  assert.equal(DEFAULT_MOVE_DETECTION_CONFIG.behindMaximumKneeSpreadHipWidths, 1.76);
  assert.equal(DEFAULT_MOVE_DETECTION_CONFIG.lateralBetweenLegsMinimumKneeSpreadHipWidths, 1.72);
  assert.equal(DEFAULT_MOVE_DETECTION_CONFIG.lateralBetweenLegsStrongKneeSpreadHipWidths, 1.76);
  assert.equal(DEFAULT_MOVE_DETECTION_CONFIG.betweenLegsVeryStrongKneeSpreadHipWidths, 1.8);
  assert.equal(DEFAULT_MOVE_DETECTION_CONFIG.minimumLegCorridorControlRatio, 0.25);
  assert.equal(DEFAULT_MOVE_DETECTION_CONFIG.poseTransferBallProximityHipWidths, 1);
  assert.equal(DEFAULT_MOVE_DETECTION_CONFIG.lateralCrossoverMaximumWristDepthHipWidths, -7);
  assert.equal(DEFAULT_MOVE_DETECTION_CONFIG.poseTransferOutsideCorridorCrossoverMaximumWristDepthHipWidths, -5.8);
  assert.equal(DEFAULT_MOVE_DETECTION_CONFIG.poseTransferOutsideCorridorBetweenLegsMaximumWristDepthHipWidths, -4);
  assert.equal(DEFAULT_MOVE_DETECTION_CONFIG.poseTransferCooldownMs, 300);
  assert.equal(DEFAULT_MOVE_DETECTION_CONFIG.betweenLegsRecentExtremeKneeSpreadHipWidths, 1.84);
  assert.equal(DEFAULT_MOVE_DETECTION_CONFIG.poseTransferRecentStanceWindowMs, 600);
  assert.equal(DEFAULT_MOVE_DETECTION_CONFIG.minimumPlausibleKneeSpreadHipWidths, 1);
  assert.equal(DEFAULT_MOVE_DETECTION_CONFIG.minimumBehindBackConfidence, 0.6);
  assert.equal(DEFAULT_MOVE_DETECTION_CONFIG.behindBackFrontWorldDepthVetoShoulderWidths, -0.9);
  assert.equal(DEFAULT_MOVE_DETECTION_CONFIG.betweenLegsFrontWorldDepthVetoShoulderWidths, -1.2);
  assert.equal(DEFAULT_MOVE_DETECTION_CONFIG.betweenLegsCrossingRelabelStanceShoulderWidths, 1.74);
});

test("resolved detection is reproducible from exposed rule candidates", () => {
  const observations = [frame(0, 0.3), frame(250, 0.5), frame(500, 0.7)];
  assert.deepEqual(detectMoves(observations), resolveMoveDetections(detectMoveCandidates(observations)));
});

test("a pose gap cannot turn off-screen motion into a release", () => {
  const release = [frame(0, 0.3), frame(80, 0.38)].map(o => ({ ...o, ballSource: "motion" as const,
    leftWrist: { x: -0.04, y: 0.45, visibility: 0.6 }, rightWrist: { x: 0.01, y: 0.4, visibility: 0.1 } }));
  const arrival = [frame(405, 0.6), frame(470, 0.7)];
  assert.deepEqual(detectMoveCandidates([...release, ...arrival]), []);
  const visible = release.map(o => ({ ...o, leftWrist: { x: 0.31, y: 0.5, visibility: 0.7 } }));
  assert.equal(detectMoveCandidates([...visible, ...arrival]).length, 1);
});

test("a single motion peak below the knee does not shorten a measured catch", () => {
  const bounce = [frame(0, 0.3), frame(140, 0.4), frame(230, 0.51),
    { ...frame(340, 0.72, 0.8), ballSource: "motion" as const }];
  assert.deepEqual(detectMoveCandidates(bounce), []);
  const caught = { ...frame(480, 0.7), ballSource: "detected" as const };
  assert.equal(detectMoveCandidates([...bounce, caught])[0]?.endMs, 480);
  assert.deepEqual(detectMoveCandidates([...bounce, { ...caught, ballSource: "motion" }]), []);
  const latePeak = [...bounce.slice(0, -1), { ...bounce[3], timeMs: 410 }];
  assert.equal(detectMoveCandidates([...latePeak, { ...caught, timeMs: 630 }])[0]?.endMs, 630);
  assert.equal(detectMoveCandidates([...latePeak, { ...caught, timeMs: 730 }])[0]?.endMs, 410);
});

test("metric handoff uses sustained wrist depth and rejects an above-hip pass", () => {
  const transfer = [0.3, 0.35, 0.46, 0.56, 0.65, 0.7].map((x, i) => ({
    ...frame(i * 100, x, 0.49),
    leftShoulderWorld: { x: -0.25, y: 0, z: 0 }, rightShoulderWorld: { x: 0.25, y: 0, z: 0 },
    leftHipWorld: { x: -0.15, y: 0.4, z: 0 }, rightHipWorld: { x: 0.15, y: 0.4, z: 0 },
    leftKneeWorld: { x: -0.4, y: 0.8, z: 0 }, rightKneeWorld: { x: 0.4, y: 0.8, z: 0 },
    leftWristWorld: { x: -0.3, y: 0.3, z: i === 2 ? 0 : -0.65 },
    rightWristWorld: { x: 0.3, y: 0.3, z: -0.65 },
  }));
  assert.equal(detectMoves(transfer)[0]?.move, "crossover");
  const shoes = transfer.map((o, i) => i < 3 ? {
    ...o, ball: { x: o.ball!.x, y: 0.9 }, ballSource: "detected" as const,
    ballDetectorId: "ball-patch-v1", floor: { y: 0.87, aspect: 0.56 },
    leftWrist: { x: 0.35, y: 0.38 }, rightWrist: { x: 0.68, y: 0.38 },
  } : o);
  assert.deepEqual(detectMoves(shoes), []);
  assert.deepEqual(detectMoves(shoes.map((o, i) => i < 3 ? { ...o, ballSource: "motion" as const } : o)), []);
  assert.equal(detectMoves(shoes.map((o, i) => i < 3 ? { ...o, ballDetectorId: "sports-ball" } : o)).length, 1);
  const dense = [0.3, 0.37, 0.37, 0.43, 0.43, 0.48, 0.51, 0.52, 0.54, 0.7].map((x, i) => ({
    ...transfer[0], timeMs: i * 67, ball: { x, y: 0.52 }, ballSource: "detected" as const, ballMeasured: true,
  }));
  const catchFrame = { ...dense[9], timeMs: 670 };
  assert.equal(detectMoveCandidates(dense)[0]?.move, "behind-the-back");
  assert.equal(detectMoves(dense).length, 0);
  assert.equal(detectMoves([...dense, { ...catchFrame, ballSource: "motion" }]).length, 0);
  assert.equal(detectMoves([...dense, catchFrame])[0]?.move, "crossover");
  const noisyCenter = [0.3, 0.35, 0.52, 0.48, 0.65, 0.7].map((x, i) => ({
    ...transfer[i], ball: { x, y: 0.49 },
  }));
  assert.deepEqual(detectMoves(noisyCenter).map((event) => event.move), ["crossover"]);
  const startupCatch = transfer.map((o) => ({ ...o, leftWrist: { ...o.leftWrist, visibility: 0.15 } }));
  const visibleRelease = transfer.map((o) => ({ ...o, rightWrist: { ...o.rightWrist, visibility: 0.15 } }));
  assert.equal(detectMoves(visibleRelease)[0]?.move, "crossover");
  const alreadyCaught = transfer.map((o) => ({ ...o, leftWrist: o.rightWrist, rightWrist: o.ball! }));
  assert.deepEqual(detectMoves(alreadyCaught), []);
  assert.deepEqual(detectMoves(startupCatch), []);
  const established = [frame(0, 0.4), ...startupCatch.map((o) => ({ ...o, timeMs: o.timeMs + 600 }))];
  assert.equal(detectMoves(established)[0]?.move, "crossover");
  const highPass = transfer.map((item) => ({ ...item, ball: { ...item.ball!, y: 0.44 } }));
  assert.equal(detectMoves(highPass).length, 0);
  const carry = transfer.map((o) => ({ ...o, timeMs: o.timeMs * 2 }));
  assert.equal(detectMoves(carry).length, 0);
  const lowering = carry.map((o, i) => ({ ...o, ball: { ...o.ball!, y: 0.48 + i * 0.04 } }));
  assert.equal(detectMoves(lowering).length, 0);
  const bounce = carry.map((o, i) => i === 3 ? { ...o, ball: { ...o.ball!, y: 0.7 } } : o);
  assert.equal(detectMoves(bounce)[0]?.move, "crossover");
  const unmeasured = transfer.map((item) => ({ ...item, ballSource: "interpolated" as const }));
  assert.equal(detectMoves(unmeasured).length, 0);
});

test("a low release behind a knee survives the later forward reach in both directions", () => {
  const transfer = [0.33, 0.37, 0.42, 0.48, 0.55, 0.61, 0.67, 0.7].map((x, i) => ({
    ...frame(i * 100, x, 0.8),
    leftKnee: { x: 0.32, y: 0.7 }, rightKnee: { x: 0.68, y: 0.7 },
    leftWrist: { x, y: 0.67 },
    leftShoulderWorld: { x: -0.25, y: 0, z: 0 }, rightShoulderWorld: { x: 0.25, y: 0, z: 0 },
    leftHipWorld: { x: -0.15, y: 0.4, z: 0 }, rightHipWorld: { x: 0.15, y: 0.4, z: 0 },
    leftKneeWorld: { x: -0.42, y: 0.8, z: 0 }, rightKneeWorld: { x: 0.42, y: 0.8, z: 0 },
    leftWristWorld: { x: -0.3, y: 0.3, z: i < 3 ? -0.2 : -0.65 },
    rightWristWorld: { x: 0.3, y: 0.3, z: -0.65 },
  }));
  const wrap = (obs: MotionObservation[]) => detectMoves(obs).filter((d) => d.releaseGeometry === "low-wrap");
  assert.deepEqual(wrap(transfer).map((d) => d.move), ["between-the-legs"]);
  const opposite = transfer.map((o) => ({ ...o, ball: { x: 1 - o.ball!.x, y: o.ball!.y },
    leftWrist: o.rightWrist, rightWrist: { x: 1 - o.leftWrist.x, y: o.leftWrist.y },
    leftWristWorld: o.rightWristWorld, rightWristWorld: o.leftWristWorld }));
  assert.equal(wrap(opposite).length, 1);
  assert.equal(wrap(transfer.map((o) => ({ ...o, leftWristWorld: o.rightWristWorld }))).length, 0);
  assert.equal(wrap(transfer.map((o, i) => i < 2 ? { ...o, ballSource: "interpolated" } : o)).length, 0);
  assert.equal(wrap(transfer.slice(0, 6)).length, 0);
  // An outside return above the knee ends the earlier low dribble.
  const outside = transfer.map((o, i) => i === 2 ? { ...o, ball: { x: 0.1, y: 0.58 } } : o);
  assert.equal(wrap(outside).length, 0);
  assert.equal(wrap(outside.map((o, i) => i === 2 ? { ...o, ballSource: "interpolated" } : o)).length, 1);
  assert.equal(wrap(transfer.map((o, i) => i >= 4 ? { ...o, timeMs: o.timeMs + 500 } : o)).length, 0);
});

test("a side-on far-to-near bounce wraps behind the hip even when it returns to the same screen side", () => {
  const wrap = (direction: number): MotionObservation[] => [
    [0.57, 0.55], [0.52, 0.59], [0.47, 0.65], [0.46, 0.8], [0.47, 0.71], [0.5, 0.6],
  ].map(([x, y], i) => {
    const at = (x: number, y: number) => ({ x: 0.5 + (x - 0.5) * direction, y });
    return {
      ...frame(i * 100, at(x, y).x, y), ballMeasured: true, ballSource: "detected",
      leftHip: at(0.49, 0.55), rightHip: at(0.51, 0.55),
      leftShoulder: at(0.55, 0.4), rightShoulder: at(0.57, 0.4),
      leftKnee: at(0.54, 0.72), rightKnee: at(0.56, 0.72),
      leftWrist: at(0.57, 0.55), rightWrist: at(0.5, 0.6),
      leftWristWorld: { x: 0, y: 0, z: 0.15 }, rightWristWorld: { x: 0, y: 0, z: -0.2 },
      leftHipWorld: { x: 0, y: 0, z: 0.1 }, rightHipWorld: { x: 0, y: 0, z: -0.1 },
      leftShoulderWorld: { x: 0, y: 0, z: 0.18 }, rightShoulderWorld: { x: 0, y: 0, z: -0.18 },
      leftKneeWorld: { x: 0, y: 0, z: 0.12 }, rightKneeWorld: { x: 0, y: 0, z: -0.12 },
    };
  });
  const profile = (obs: MotionObservation[]) => detectMoves(obs).filter((m) => m.releaseGeometry === "profile-bounce");
  for (const direction of [-1, 1]) {
    const o = wrap(direction);
    assert.deepEqual(profile(o).map((m) => m.move), ["behind-the-back"]);
    assert.equal(profile(o.map((p) => ({ ...p, ball: { ...p.ball!, y: 0.6 } }))).length, 0);
    assert.equal(profile(o.map((p) => ({ ...p, leftWrist: { ...p.leftWrist, visibility: 0 } }))).length, 0);
    assert.equal(profile(o.map((p) => ({ ...p, rightWrist: p.leftWrist }))).length, 0);
    assert.equal(profile(o.map((p, i) => i === 3 ? { ...p, ballMeasured: false } : p)).length, 0);
    assert.equal(profile(o.map((p, i) => i === 5 ? { ...p, leftHipWorld: p.rightHipWorld } : p)).length, 0);
    assert.equal(profile(o.map((p) => ({ ...p, ball: { ...p.ball!, x: 0.5 + direction * 0.06 } }))).length, 0);
  }
});

test("a near-hand release in profile requires descent, rear bounce and sustained far-hand control", () => {
  const wrap = (direction: number): MotionObservation[] => [
    [0.54, 0.57], [0.485, 0.67], [0.46, 0.81], [0.47, 0.71], [0.52, 0.57], [0.54, 0.56],
  ].map(([x, y], i) => {
    const at = (x: number, y: number) => ({ x: 0.5 + (x - 0.5) * direction, y });
    const turning = i > 3;
    return {
      ...frame(i * 100, at(x, y).x, y), ballMeasured: true, ballSource: "detected",
      leftHip: at(0.49, 0.55), rightHip: at(0.51, 0.55),
      leftShoulder: at(0.54, 0.4), rightShoulder: at(0.56, 0.4),
      leftKnee: at(0.54, 0.72), rightKnee: at(0.56, 0.72),
      rightWrist: i === 0 ? at(0.54, 0.54) : at(0.46, 0.61),
      leftWrist: turning ? at(x, y - 0.02) : at(0.62, 0.57),
      leftWristWorld: { x: 0, y: 0, z: 0.15 }, rightWristWorld: { x: 0, y: 0, z: -0.2 },
      leftHipWorld: { x: 0, y: 0, z: 0.1 }, rightHipWorld: { x: 0, y: 0, z: -0.1 },
      leftShoulderWorld: { x: turning ? 0.2 : 0, y: 0, z: 0.15 },
      rightShoulderWorld: { x: turning ? -0.2 : 0, y: 0, z: -0.15 },
      leftKneeWorld: { x: 0, y: 0, z: 0.12 }, rightKneeWorld: { x: 0, y: 0, z: -0.12 },
    };
  });
  const profile = (obs: MotionObservation[]) =>
    detectMoves(obs).filter((m) => m.releaseGeometry === "profile-bounce");
  for (const direction of [-1, 1]) {
    const o = wrap(direction);
    assert.deepEqual(profile(o).map((m) => m.move), ["behind-the-back"]);
    assert.equal(profile(o.slice(0, -1)).length, 0);
    for (const index of [0, 1, 2, 3, 4, 5]) {
      assert.equal(profile(o.map((p, i) => i === index ? { ...p, ballMeasured: false } : p)).length, 0);
    }
    assert.equal(profile(o.map((p, i) => i < 4 ? p : { ...p, leftWrist: p.rightWrist, rightWrist: p.leftWrist })).length, 0);
    assert.equal(profile(o.map((p) => ({ ...p, leftWristWorld: p.rightWristWorld }))).length, 0);
    assert.equal(profile(o.map((p, i) => i !== 2 ? p : { ...p, ball: { x: 0.5, y: 0.81 } })).length, 0);
    assert.equal(profile(o.map((p, i) => i < 4 ? p : { ...p, timeMs: p.timeMs + 400 })).length, 0);
  }
});

test("a measured rear reception can settle a profile bounce when the releasing hand was in front", () => {
  const profile = [0.3, 0.35, 0.43, 0.49, 0.53, 0.59, 0.66, 0.7].map((x, i) => ({
    ...frame(i * 100, x, [0.56, 0.57, 0.59, 0.6, 0.68, 0.64, 0.57, 0.56][i]),
    leftShoulder: { x: 0.4, y: 0.2 }, rightShoulder: { x: 0.6, y: 0.2 },
    leftShoulderWorld: { x: -0.25, y: 0, z: 0 }, rightShoulderWorld: { x: 0.25, y: 0, z: 0 },
    leftHipWorld: { x: -0.15, y: 0.4, z: 0 }, rightHipWorld: { x: 0.15, y: 0.4, z: 0 },
    leftKneeWorld: { x: -0.2, y: 0.8, z: 0 }, rightKneeWorld: { x: 0.2, y: 0.8, z: 0 },
    leftWrist: { x: i < 5 ? x : 0.3, y: 0.58 },
    leftWristWorld: { x: -0.3, y: 0.3, z: -0.6 }, rightWristWorld: { x: 0.3, y: 0.3, z: 0.12 },
  }));
  const rear = (obs: MotionObservation[]) => detectMoves(obs).find((d) => d.move === "behind-the-back");
  assert.ok(rear(profile)?.evidence.some((e) => e.includes("rear wrist reception")));
  assert.equal(rear(profile.map((o, i) => i === 6 ? { ...o, rightWrist: { ...o.rightWrist, visibility: 0 } } : o)), undefined);
  assert.equal(rear(profile.map((o) => ({ ...o, ball: { ...o.ball!, y: 0.57 } }))), undefined);
});

test("narrow metric knees require low wrist reach to support a wide projected transfer", () => {
  const rear = [0.3, 0.35, 0.46, 0.56, 0.65, 0.7].map((x, i) => ({
    ...frame(i * 100, x, 0.51),
    leftShoulder: { x: 0.4, y: 0.2 }, rightShoulder: { x: 0.6, y: 0.2 },
    leftKnee: { x: 0.32, y: 0.75 }, rightKnee: { x: 0.68, y: 0.75 },
    leftShoulderWorld: { x: -0.25, y: 0, z: 0 }, rightShoulderWorld: { x: 0.25, y: 0, z: 0 },
    leftHipWorld: { x: -0.15, y: 0.4, z: 0 }, rightHipWorld: { x: 0.15, y: 0.4, z: 0 },
    leftKneeWorld: { x: -0.4, y: 0.8, z: 0 }, rightKneeWorld: { x: 0.4, y: 0.8, z: 0 },
    leftWristWorld: { x: -0.3, y: 0.3, z: -0.2 }, rightWristWorld: { x: 0.3, y: 0.3, z: -0.2 },
  }));
  assert.equal(detectMoves(rear)[0]?.move, "behind-the-back");
  const through = rear.map((o) => ({ ...o, leftWrist: { x: 0.5, y: 0.55 } }));
  assert.equal(detectMoves(through)[0]?.move, "between-the-legs");
  const narrow = rear.map((o) => ({ ...o,
    leftKnee: { x: 0.42, y: 0.75 }, rightKnee: { x: 0.58, y: 0.75 },
    leftKneeWorld: { x: -0.2, y: 0.8, z: 0 }, rightKneeWorld: { x: 0.2, y: 0.8, z: 0 },
    leftWristWorld: { x: -0.3, y: 0.3, z: 0.1 }, rightWristWorld: { x: 0.3, y: 0.3, z: 0.1 },
  }));
  assert.equal(detectMoves(narrow).length, 0, "a flat side-on path is not a bounce");
  const onlyReference = rear.map((o, i) => ({ ...o,
    ball: { ...o.ball!, x: [0.3, 0.35, 0.46, 0.49, 0.65, 0.7][i] },
    ballDetectorId: i < 4 ? "sports-ball" : "session-appearance-v1",
  }));
  assert.equal(detectMoves(onlyReference).length, 0, "a reference alone cannot override four same-side sightings");
});

test("metric world depth rejects front-body projections without affecting legacy observations", () => {
  const withWorldDepth = (observation: MotionObservation, wristDepth: number): MotionObservation => ({
    ...observation,
    leftShoulderWorld: { x: -0.25, y: 0, z: 0 }, rightShoulderWorld: { x: 0.25, y: 0, z: 0 },
    leftHipWorld: { x: -0.15, y: 0.4, z: 0 }, rightHipWorld: { x: 0.15, y: 0.4, z: 0 },
    leftWristWorld: { x: -0.3, y: 0.3, z: wristDepth }, rightWristWorld: { x: 0.3, y: 0.3, z: wristDepth },
  });
  const transfer = [frame(0, 0.3), frame(250, 0.5, 0.49), frame(500, 0.7)];
  assert.ok(detectMoves(transfer).some((move) => move.move === "behind-the-back"));
  assert.equal(detectMoves(transfer.map((observation) => withWorldDepth(observation, -0.55)))
    .some((move) => move.move === "behind-the-back"), false);
  assert.ok(detectMoveCandidates(transfer.map((observation) => withWorldDepth(observation, -0.55)))
    .some((move) => move.move === "behind-the-back"));
  assert.ok(detectMoves(transfer.map((observation) => withWorldDepth(observation, -0.35)))
    .some((move) => move.move === "behind-the-back"));
});

test("metric world depth preserves a vetoed between-the-legs transfer as a crossover", () => {
  const frontMetricTransfer = (observation: MotionObservation): MotionObservation => ({
    ...observation,
    leftWrist: { x: 0.5, y: 0.62, z: -0.3, visibility: 0.95 },
    rightWrist: { ...observation.rightWrist, z: -0.3 },
    leftKnee: { x: 0.2525, y: 0.75 }, rightKnee: { x: 0.7475, y: 0.75 },
    leftShoulderWorld: { x: -0.25, y: 0, z: 0 }, rightShoulderWorld: { x: 0.25, y: 0, z: 0 },
    leftHipWorld: { x: -0.15, y: 0.4, z: 0 }, rightHipWorld: { x: 0.15, y: 0.4, z: 0 },
    leftWristWorld: { x: -0.3, y: 0.3, z: -1 }, rightWristWorld: { x: 0.3, y: 0.3, z: -1 },
  });
  const observations = [
    frontMetricTransfer(frame(0, 0.3, 0.62)),
    frontMetricTransfer(frame(250, 0.5, 0.62)),
    frontMetricTransfer(frame(500, 0.7, 0.62)),
  ];
  assert.ok(detectMoveCandidates(observations).some((move) => move.move === "between-the-legs"));
  const moves = detectMoves(observations);
  assert.equal(moves.some((move) => move.move === "between-the-legs"), false);
  const crossover = moves.find((move) => move.move === "crossover");
  assert.ok(crossover);
  assert.match(crossover.evidence.join(" "), /reclassified the transfer as a crossover/);
});

test("metric pose reclassifies a low open-stance crossing without changing image-only exports", () => {
  const crossing = (observation: MotionObservation, wide: boolean): MotionObservation => ({ ...observation,
    leftKnee: { x: wide ? 0.23 : 0.42, y: 0.75 }, rightKnee: { x: wide ? 0.77 : 0.58, y: 0.75 },
    leftShoulderWorld: { x: -0.25, y: 0, z: 0 }, rightShoulderWorld: { x: 0.25, y: 0, z: 0 },
  });
  const imageOnly = [frame(0, 0.3, 0.49), frame(250, 0.5, 0.65), frame(500, 0.7, 0.49)];
  assert.ok(detectMoves(imageOnly).some((move) => move.move === "behind-the-back"));
  const metricPose = imageOnly.map((observation, index) => crossing(observation, index === 1));
  assert.ok(detectMoves(metricPose).some((move) => move.move === "between-the-legs"));
  assert.equal(detectMoves(metricPose).some((move) => move.move === "behind-the-back"), false);
});

test("rejects a weak behind-the-back fallback below the acceptance floor", () => {
  const observations = [frame(0, 0.3, 0.49), frame(250, 0.5, 0.49), frame(500, 0.7, 0.49)];
  assert.ok(detectMoveCandidates(observations).some((move) => move.move === "behind-the-back"));
  assert.equal(detectMoves(observations, { ...DEFAULT_MOVE_DETECTION_CONFIG, minimumBehindBackConfidence: 1.1 })
    .some((move) => move.move === "behind-the-back"), false);
});

test("detects a crossover with timestamps and evidence", () => {
  const moves = detectMoves([frame(0, 0.3), frame(250, 0.5, 0.35), frame(500, 0.7)]);
  const move = moves.find((candidate) => candidate.move === "crossover");
  assert.ok(move);
  assert.deepEqual([move.startMs, move.endMs], [0, 500]);
  assert.ok(move.confidence > 0.7);
  assert.ok(move.evidence.length >= 2);
});

test("detects between-the-legs only when the middle sample is in the leg region", () => {
  const controlled = (observation: MotionObservation): MotionObservation => ({
    ...observation,
    leftWrist: { x: 0.5, y: 0.62, visibility: 0.95 },
    leftKnee: { x: 0.2, y: 0.75 }, rightKnee: { x: 0.8, y: 0.75 },
  });
  const moves = detectMoves([frame(0, 0.3), controlled(frame(250, 0.5, 0.62)), controlled(frame(500, 0.7, 0.62))]);
  assert.ok(moves.some((move) => move.move === "between-the-legs"));
  const outside = detectMoves([frame(0, 0.3), frame(250, 0.5, 0.3), frame(500, 0.7)]);
  assert.equal(outside.some((move) => move.move === "between-the-legs"), false);
});

test("keeps between-the-legs anatomy scale invariant for a smaller player", () => {
  const controlled = (observation: MotionObservation): MotionObservation => ({
    ...observation,
    leftWrist: { x: 0.5, y: 0.62, visibility: 0.95 },
    leftKnee: { x: 0.2, y: 0.75 }, rightKnee: { x: 0.8, y: 0.75 },
  });
  const shrinkPoint = (point: MotionObservation["leftHip"]) => ({
    ...point, x: 0.5 + (point.x - 0.5) * 0.25, y: 0.5 + (point.y - 0.5) * 0.25,
  });
  const shrink = (observation: MotionObservation): MotionObservation => ({
    ...observation,
    leftWrist: shrinkPoint(observation.leftWrist), rightWrist: shrinkPoint(observation.rightWrist),
    leftHip: shrinkPoint(observation.leftHip), rightHip: shrinkPoint(observation.rightHip),
    leftKnee: shrinkPoint(observation.leftKnee), rightKnee: shrinkPoint(observation.rightKnee),
    ball: observation.ball ? shrinkPoint(observation.ball) : null,
  });
  const fullSize = [frame(0, 0.3), controlled(frame(250, 0.5, 0.62)), controlled(frame(500, 0.7, 0.62))];
  assert.ok(detectMoves(fullSize.map(shrink)).some((move) => move.move === "between-the-legs"));
});

test("retains temporal between-the-legs evidence when sparse samples interpolate the crossing too high", () => {
  const controlled = (observation: MotionObservation): MotionObservation => ({
    ...observation,
    leftWrist: { x: 0.5, y: 0.62, visibility: 0.95 },
    leftKnee: { x: 0.2, y: 0.75 }, rightKnee: { x: 0.8, y: 0.75 },
  });
  const moves = detectMoves([
    controlled(frame(0, 0.3, 0.62)),
    controlled(frame(250, 0.45, 0.44)),
    controlled(frame(500, 0.7, 0.44)),
  ]);
  assert.ok(moves.some((move) => move.move === "between-the-legs"));
  assert.equal(moves.some((move) => move.move === "behind-the-back"), false);
  assert.ok(moves.find((move) => move.move === "between-the-legs")!.endMs <= 500);
});

test("uses joint wrist and ball corridor support for a moderate between-the-legs stance", () => {
  const moderate = (observation: MotionObservation): MotionObservation => ({
    ...observation,
    leftWrist: { x: 0.5, y: 0.62, visibility: 0.95 },
    leftKnee: { x: 0.2525, y: 0.75 }, rightKnee: { x: 0.7475, y: 0.75 },
  });
  const moves = detectMoves([
    moderate(frame(0, 0.3, 0.62)), moderate(frame(250, 0.5, 0.62)), moderate(frame(500, 0.7, 0.62)),
  ]);
  const betweenLegs = moves.find((move) => move.move === "between-the-legs");
  assert.ok(betweenLegs);
  assert.match(betweenLegs.evidence.join(" "), /simultaneous wrist and measured-ball corridor support/);
});

test("front controlling-wrist depth vetoes moderate-stance between-the-legs evidence", () => {
  const front = (observation: MotionObservation): MotionObservation => ({
    ...observation,
    leftHip: { ...observation.leftHip, z: 0 }, rightHip: { ...observation.rightHip, z: 0 },
    leftWrist: { x: 0.5, y: 0.62, z: -1.6, visibility: 0.95 },
    rightWrist: { ...observation.rightWrist, z: -1.6 },
    leftKnee: { x: 0.2525, y: 0.75 }, rightKnee: { x: 0.7475, y: 0.75 },
  });
  const moves = detectMoves([
    front(frame(0, 0.3, 0.62)), front(frame(250, 0.5, 0.62)), front(frame(500, 0.7, 0.62)),
  ]);
  assert.equal(moves.some((move) => move.move === "between-the-legs"), false);
  assert.ok(moves.some((move) => move.move === "crossover"));
});

test("abstains from a lateral crossover when both wrists stay shallow in pose depth", () => {
  const shallow = (observation: MotionObservation): MotionObservation => ({
    ...observation,
    leftWrist: { ...observation.leftWrist, z: -0.3 }, rightWrist: { ...observation.rightWrist, z: -0.3 },
    leftHip: { ...observation.leftHip, z: 0 }, rightHip: { ...observation.rightHip, z: 0 },
  });
  const moves = detectMoves([shallow(frame(0, 0.3, 0.3)), shallow(frame(250, 0.5, 0.3)), shallow(frame(500, 0.7, 0.3))]);
  assert.equal(moves.some((move) => move.move === "crossover"), false);
});

test("does not call a projected leg-region crossing between-the-legs without sustained wrist control", () => {
  const moves = detectMoves([frame(0, 0.3), frame(250, 0.5, 0.62), frame(500, 0.7)]);
  assert.equal(moves.some((move) => move.move === "between-the-legs"), false);
  assert.ok(moves.some((move) => move.move === "behind-the-back"));
});

test("detects a controlled hesitation and returns no invented result for missing ball data", () => {
  const pause = [frame(-200, 0.5, 0.7), frame(0, 0.66, 0.58), frame(200, 0.665, 0.58), frame(400, 0.66, 0.58), frame(650, 0.665, 0.58)];
  assert.ok(detectMoves(pause).some((move) => move.move === "hesitation"));
  const missing = pause.map((item) => ({ ...item, ball: null, ballConfidence: 0 }));
  assert.deepEqual(summarizeAnalysis(missing).moves, []);
  assert.equal(summarizeAnalysis(missing).ballCoverage, 0);
  const stationary = [frame(0, 0.66, 0.58), frame(200, 0.665, 0.58), frame(400, 0.66, 0.58), frame(600, 0.665, 0.58), frame(800, 0.66, 0.58)];
  assert.equal(detectMoves(stationary).some((move) => move.move === "hesitation"), false);
});

test("distinguishes a hip-band behind-the-back from a high crossover", () => {
  const behind = detectMoves([frame(0, 0.3), frame(250, 0.5, 0.49), frame(500, 0.7)]);
  assert.ok(behind.some((move) => move.move === "behind-the-back"));
  assert.equal(behind.some((move) => move.move === "between-the-legs"), false);
  const high = detectMoves([frame(0, 0.3), frame(250, 0.5, 0.3), frame(500, 0.7)]);
  assert.ok(high.some((move) => move.move === "crossover"));
  assert.equal(high.some((move) => move.move === "behind-the-back"), false);
});

test("detects an in-and-out return without inventing a crossover", () => {
  const observations = [frame(0, 0.72), frame(200, 0.64), frame(400, 0.52), frame(600, 0.63), frame(800, 0.7)];
  const moves = detectMoves(observations);
  assert.ok(moves.some((move) => move.move === "in-and-out"));
  assert.equal(moves.some((move) => move.move === "crossover"), false);
  const oneWay = [frame(0, 0.72), frame(200, 0.65), frame(400, 0.58), frame(600, 0.5), frame(800, 0.42)];
  assert.equal(detectMoves(oneWay).some((move) => move.move === "in-and-out"), false);
});

test("accepts isolated threshold configuration for dataset tuning", () => {
  const observations = [frame(0, 0.3), frame(250, 0.5, 0.3), frame(500, 0.7)];
  assert.ok(detectMoves(observations).some((move) => move.move === "crossover"));
  const strict = { ...DEFAULT_MOVE_DETECTION_CONFIG, lateralTravelHipWidths: 3 };
  assert.equal(detectMoves(observations, strict).some((move) => move.move === "crossover"), false);
});

test("abstains when one physical transfer has contradictory specific anatomy", () => {
  const resolved = resolveMoveDetections([
    detection("crossover", 10_500, 10_800, 0.88),
    detection("between-the-legs", 10_667, 10_967, 0.82),
    detection("crossover", 10_800, 11_100, 0.9),
    detection("behind-the-back", 10_700, 11_000, 0.8),
  ]);
  assert.deepEqual(resolved, []);
});

test("retains a decisive behind-the-back candidate over weaker conflicting BTL anatomy", () => {
  const behind = detection("behind-the-back", 12_300, 13_100, 0.88);
  const resolved = resolveMoveDetections([
    behind,
    detection("between-the-legs", 12_500, 12_900, 0.7),
  ]);
  assert.deepEqual(resolved, [behind]);
});

test("retains a decisive BTL candidate over a weaker conflicting behind fallback", () => {
  const betweenLegs = detection("between-the-legs", 7_900, 8_700, 0.92);
  const resolved = resolveMoveDetections([
    detection("behind-the-back", 7_900, 8_300, 0.69),
    betweenLegs,
  ]);
  assert.deepEqual(resolved, [betweenLegs]);
});

test("resolves competing specific candidates separated by three 10 Hz samples", () => {
  const betweenLegs = detection("between-the-legs", 10_500, 11_400, 0.92);
  const resolved = resolveMoveDetections([
    detection("behind-the-back", 10_500, 10_900, 0.7),
    betweenLegs,
  ]);
  assert.deepEqual(resolved, [betweenLegs]);
});

test("deduplicates the same move independent of insertion order and keeps later repetitions", () => {
  const resolved = resolveMoveDetections([
    detection("crossover", 0, 250, 0.7),
    detection("hesitation", 2_000, 2_500, 0.75),
    detection("crossover", 200, 450, 0.9),
    detection("crossover", 1_000, 1_250, 0.8),
  ]);
  assert.deepEqual(resolved.filter((move) => move.move === "crossover").map((move) => move.startMs), [200, 1_000]);
});

test("rejects a move window spanning a large observation gap", () => {
  const observations = [frame(0, 0.3), frame(200, 0.5, 0.3), frame(700, 0.7)];
  assert.deepEqual(detectMoves(observations), []);
});

test("does not classify a lateral transfer from predicted endpoints", () => {
  const observations = [
    { ...frame(0, 0.3), ballSource: "interpolated" as const },
    frame(250, 0.5, 0.62),
    frame(500, 0.7),
  ];
  assert.deepEqual(detectMoves(observations), []);
});

test("does not turn torso jitter into screen-space ball travel", () => {
  const shifted = (observation: MotionObservation, amount: number): MotionObservation => ({
    ...observation,
    leftHip: { ...observation.leftHip, x: observation.leftHip.x + amount }, rightHip: { ...observation.rightHip, x: observation.rightHip.x + amount },
    leftKnee: { ...observation.leftKnee, x: observation.leftKnee.x + amount }, rightKnee: { ...observation.rightKnee, x: observation.rightKnee.x + amount },
  });
  const observations = [shifted(frame(0, 0.5, 0.3), 0.1), frame(250, 0.5, 0.3), shifted(frame(500, 0.5, 0.3), -0.1)];
  assert.deepEqual(detectMoves(observations), []);
});

test("uses normalized knee spread to distinguish pose-supported transfers", () => {
  const transfer = (wideStance: boolean): MotionObservation[] => {
    const source = { ...frame(0, 0.62, 0.62),
      leftWrist: { x: 0.3, y: 0.55, z: -0.2, visibility: 0.95 },
      rightWrist: { x: 0.56, y: 0.62, z: -0.2, visibility: 0.95 },
      leftHip: { x: 0.4, y: 0.48, z: 0 }, rightHip: { x: 0.6, y: 0.48, z: 0 } };
    const destination = { ...frame(300, 0.38, 0.62),
      leftWrist: { x: 0.44, y: 0.62, z: 0, visibility: 0.95 },
      rightWrist: { x: 0.7, y: 0.55, z: -0.2, visibility: 0.95 },
      leftHip: { x: 0.4, y: 0.48, z: 0 }, rightHip: { x: 0.6, y: 0.48, z: 0 },
      leftKnee: { x: wideStance ? 0.1 : 0.42, y: 0.75 }, rightKnee: { x: wideStance ? 0.9 : 0.58, y: 0.75 } };
    const confirmation = { ...destination, timeMs: 450 };
    return [source, destination, confirmation];
  };
  const poseOnly = { ...DEFAULT_MOVE_DETECTION_CONFIG, lateralTravelHipWidths: 10 };
  assert.ok(detectMoves(transfer(true), poseOnly).some((move) => move.move === "between-the-legs"));
  assert.ok(detectMoves(transfer(false), poseOnly).some((move) => move.move === "behind-the-back"));
});

test("uses a recently wide stance when knee-corridor hand state arrives late", () => {
  const source = { ...frame(0, 0.56, 0.62),
    leftWrist: { x: 0.25, y: 0.55, visibility: 0.95 }, rightWrist: { x: 0.56, y: 0.62, visibility: 0.95 },
    leftKnee: { x: 0.1, y: 0.75 }, rightKnee: { x: 0.9, y: 0.75 } };
  const destination = { ...frame(500, 0.5, 0.62),
    leftWrist: { x: 0.5, y: 0.62, visibility: 0.95 }, rightWrist: { x: 0.7, y: 0.55, visibility: 0.95 },
    leftKnee: { x: 0.42, y: 0.75 }, rightKnee: { x: 0.58, y: 0.75 } };
  const continuation = { ...source, timeMs: 300,
    leftKnee: { x: 0.42, y: 0.75 }, rightKnee: { x: 0.58, y: 0.75 } };
  const moves = detectMoves([source, continuation, destination, { ...destination, timeMs: 650 }],
    { ...DEFAULT_MOVE_DETECTION_CONFIG, lateralTravelHipWidths: 10 });
  const betweenLegs = moves.find((move) => move.move === "between-the-legs");
  assert.ok(betweenLegs);
  assert.match(betweenLegs.evidence.join(" "), /recent wide stance/);
});

test("keeps consecutive lateral repetitions that share a measured endpoint", () => {
  const moves = detectMoves([
    frame(0, 0.3, 0.49), frame(200, 0.4, 0.49), frame(400, 0.55, 0.49), frame(600, 0.7, 0.49),
    frame(800, 0.55, 0.49), frame(1_000, 0.4, 0.49), frame(1_200, 0.3, 0.49),
  ]);
  assert.equal(moves.filter((move) => move.move === "behind-the-back").length, 2);
});

test("uses stance and wrist depth for a behind-the-back crossing below the projected knees", () => {
  const behindDepth = (observation: MotionObservation): MotionObservation => ({
    ...observation,
    leftWrist: { ...observation.leftWrist, z: -0.25 }, rightWrist: { ...observation.rightWrist, z: -0.25 },
    leftHip: { ...observation.leftHip, z: 0 }, rightHip: { ...observation.rightHip, z: 0 },
  });
  const moves = detectMoves([
    behindDepth(frame(0, 0.3, 0.82)),
    behindDepth(frame(250, 0.5, 0.82)),
    behindDepth(frame(500, 0.7, 0.82)),
  ]);
  const behind = moves.find((move) => move.move === "behind-the-back");
  assert.ok(behind);
  assert.match(behind.evidence.join(" "), /below the projected knee line/);
});

test("uses a wide stance for a between-the-legs crossing below the projected knees", () => {
  const wide = (observation: MotionObservation): MotionObservation => ({
    ...observation,
    leftKnee: { x: 0.2, y: 0.75 }, rightKnee: { x: 0.8, y: 0.75 },
  });
  const moves = detectMoves([wide(frame(0, 0.3, 0.82)), wide(frame(250, 0.5, 0.82)), wide(frame(500, 0.7, 0.82))]);
  assert.ok(moves.some((move) => move.move === "between-the-legs"));
  assert.equal(moves.some((move) => move.move === "behind-the-back"), false);
});

test("requires path or depth support for a moderate-stance crossing below the knees", () => {
  const moderate = (observation: MotionObservation): MotionObservation => ({
    ...observation,
    leftKnee: { x: 0.235, y: 0.75 }, rightKnee: { x: 0.765, y: 0.75 },
  });
  const moves = detectMoves([
    moderate(frame(0, 0.3, 0.82)),
    moderate(frame(250, 0.5, 0.82)),
    moderate(frame(500, 0.7, 0.82)),
  ]);
  assert.equal(moves.some((move) => move.move === "between-the-legs"), false);
  assert.ok(moves.some((move) => move.move === "behind-the-back"));
});

test("a low, spread handoff is not narrowed by the setup and recovery steps", () => {
  const sequence = [0.64, 0.7, 0.68, 0.63, 0.56, 0.48, 0.46, 0.41, 0.37, 0.36, 0.45].map((x, i) => {
    const spread = i >= 4 && i <= 8 ? 0.178 : 0.16;
    return {
      ...frame(i * 100, x, i === 4 || i === 5 ? 0.8 : 0.49),
      leftShoulder: { x: 0.4, y: 0.2 }, rightShoulder: { x: 0.6, y: 0.2 },
      leftKnee: { x: 0.5 - spread, y: 0.75 }, rightKnee: { x: 0.5 + spread, y: 0.75 },
      leftWrist: { x: 0.5, y: 0.55, z: 0.1 }, rightWrist: { x: 0.68, y: 0.48, z: 0.1 },
      leftShoulderWorld: { x: -0.25, y: 0.1 }, rightShoulderWorld: { x: 0.25, y: 0.1 },
      leftHipWorld: { x: -0.15, y: 0.4 }, rightHipWorld: { x: 0.15, y: 0.4 },
      leftKneeWorld: { x: -0.445, y: 0.8 }, rightKneeWorld: { x: 0.445, y: 0.8 },
      leftWristWorld: { x: -0.3, y: 0.3, z: -0.35 }, rightWristWorld: { x: 0.3, y: 0.3, z: -0.35 },
    };
  });
  assert.equal(detectMoveCandidates(sequence)[0]?.move, "behind-the-back");
  assert.equal(detectMoves(sequence)[0]?.move, "between-the-legs");
  const upright = sequence.map((o) => ({ ...o, leftWrist: { ...o.leftWrist, y: 0.4 } }));
  assert.equal(detectMoves(upright)[0]?.move, "behind-the-back");
  const low = sequence.map((o, i) => ({
    ...o, ball: { ...o.ball!, y: i >= 4 ? 0.8 : 0.49 },
    leftWristWorld: { ...o.leftWristWorld, z: -0.55 }, rightWristWorld: { ...o.rightWristWorld, z: -0.55 },
  }));
  assert.equal(detectMoveCandidates(low)[0]?.move, "behind-the-back");
  assert.deepEqual(detectMoves(low), [], "no crossover from wrist depth while the ball is still below both knees");
  const caught = low.map((o, i) => i >= 8 ? { ...o, ball: { ...o.ball, y: 0.65 } } : o);
  assert.equal(detectMoves(caught)[0]?.move, "crossover");
});

test("a low reach in a spread stance needs extra travel to override a leg transfer", () => {
  const pass = (reach: number) => [0.5 - reach, 0.32, 0.43, 0.57, 0.68, 0.5 + reach].map((x, i) => ({
    ...frame(i * 100, x),
    leftShoulder: { x: 0.4, y: 0.2 }, rightShoulder: { x: 0.6, y: 0.2 },
    leftKnee: { x: 0.326, y: 0.75 }, rightKnee: { x: 0.674, y: 0.75 },
    leftWrist: { x: 0.5, y: 0.55 },
    leftShoulderWorld: { x: -0.25, y: 0.1 }, rightShoulderWorld: { x: 0.25, y: 0.1 },
    leftHipWorld: { x: -0.15, y: 0.4 }, rightHipWorld: { x: 0.15, y: 0.4 },
    leftKneeWorld: { x: -0.43, y: 0.8 }, rightKneeWorld: { x: 0.43, y: 0.8 },
    leftWristWorld: { x: -0.3, y: 0.3, z: -0.46 }, rightWristWorld: { x: 0.3, y: 0.3, z: -0.46 },
  }));
  assert.equal(detectMoves(pass(0.24))[0]?.move, "between-the-legs");
  assert.equal(detectMoves(pass(0.33))[0]?.move, "crossover");
  const foreshortened = pass(0.265).map(o => ({
    ...o, leftKneeWorld: { x: -0.46, y: 0.8 }, rightKneeWorld: { x: 0.46, y: 0.8 },
  }));
  assert.equal(detectMoveCandidates(foreshortened)[0]?.move, "between-the-legs");
  assert.equal(detectMoves(foreshortened)[0]?.move, "between-the-legs");
});

function metricPass(xs: number[], spread = 1.79) {
  return xs.map((x, i) => {
    const z = i === 2 || i === 3 ? -0.6 : -0.3;
    return {
      ...frame(i * 100, x), ballMeasured: true, ballSource: "detected" as const,
      leftShoulder: { x: 0.4, y: 0.2 }, rightShoulder: { x: 0.6, y: 0.2 },
      leftKnee: { x: 0.326, y: 0.75 }, rightKnee: { x: 0.674, y: 0.75 },
      leftShoulderWorld: { x: -0.25, y: 0.1 }, rightShoulderWorld: { x: 0.25, y: 0.1 },
      leftHipWorld: { x: -0.15, y: 0.4 }, rightHipWorld: { x: 0.15, y: 0.4 },
      leftKneeWorld: { x: -spread / 4, y: 0.8 }, rightKneeWorld: { x: spread / 4, y: 0.8 },
      leftWristWorld: { x: -0.3, y: 0.3, z, visibility: 0.9 },
      rightWristWorld: { x: 0.3, y: 0.3, z, visibility: 0.9 },
    };
  });
}

test("a brief forward reach needs two visible wrists at two measured central samples", () => {
  const pass = metricPass([0.16, 0.29, 0.42, 0.58, 0.71, 0.84]);
  assert.equal(detectMoves(pass)[0]?.move, "crossover");
  pass[2].ballMeasured = false;
  assert.notEqual(detectMoves(pass)[0]?.move, "crossover");
  pass[2].ballMeasured = true;
  pass[2].rightWristWorld.visibility = 0.1;
  assert.notEqual(detectMoves(pass)[0]?.move, "crossover");
});

test("a measured crossing below lowered hands can resolve a sparse wide-stance handoff", () => {
  const pass = metricPass([0.28, 0.32, 0.42, 0.58, 0.68, 0.72]);
  pass[2].rightWristWorld.z = -0.3;
  assert.equal(detectMoves(pass)[0]?.move, "between-the-legs");
  pass[2].leftWrist.y = 0.4;
  assert.notEqual(detectMoves(pass)[0]?.move, "between-the-legs");
});

test("a foreshortened leg transfer requires repeated visible forward reach from the same wrist", () => {
  const pass = metricPass([0.28, 0.32, 0.42, 0.58, 0.68, 0.72], 1.65);
  assert.equal(detectMoves(pass)[0]?.move, "behind-the-back");
  for (const i of [2, 3]) pass[i].leftWrist = { x: 0.47, y: 0.56, visibility: 0.9 };
  assert.equal(detectMoves(pass)[0]?.move, "between-the-legs");
  pass[2].leftWristWorld.visibility = 0.1;
  assert.equal(detectMoves(pass)[0]?.move, "behind-the-back");
  pass[2].rightWrist = { x: 0.53, y: 0.56, visibility: 0.9 };
  assert.equal(detectMoves(pass)[0]?.move, "behind-the-back");
});

test("a wide low crossing with sustained wrist reach preserves a through-leg release", () => {
  const pass = metricPass([0.22, 0.32, 0.46, 0.54, 0.68, 0.78], 1.67).map((o, i) => ({
    ...o, leftWrist: { x: i < 2 ? o.ball!.x : 0.48, y: 0.56, visibility: 0.9 },
    leftWristWorld: { ...o.leftWristWorld, z: -0.45 },
    rightWristWorld: { ...o.rightWristWorld, z: -0.45 },
    leftKnee: { x: i === 2 ? 0.31 : 0.326, y: 0.75 },
  }));
  assert.equal(detectMoveCandidates(pass)[0]?.move, "between-the-legs");
  assert.equal(detectMoves(pass)[0]?.move, "between-the-legs");
  pass[2].rightWrist.y = 0.39;
  assert.equal(detectMoves(pass)[0]?.move, "crossover");
});

test("distant patches across the body from both wrists cannot establish a release", () => {
  const pickup = metricPass([0.18, 0.19, 0.21, 0.55, 0.72, 0.74]).map(o => ({
    ...o, leftWrist: { x: 0.52, y: 0.56 }, ballDetectorId: "ball-temporal-v1",
    leftShoulder: { x: 0.45, y: 0.2 }, rightShoulder: { x: 0.55, y: 0.2 },
  }));
  assert.deepEqual(detectMoves(pickup), []);
  pickup[1].ballDetectorId = "mediapipe-efficientdet-sports-ball";
  assert.equal(detectMoves(pickup).length, 1);
});

test("a measured release just before a sparse handoff preserves a wide front crossover", () => {
  const poseOnly = { ...DEFAULT_MOVE_DETECTION_CONFIG, lateralTravelHipWidths: 10 };
  const path = [0.2, 0.21, 0.42, 0.71, 0.79, 0.8, 0.77].map((x, i) => ({
    ...frame([0, 199, 290, 400, 510, 590, 700][i], x),
    leftShoulder: { x: 0.4, y: 0.2 }, rightShoulder: { x: 0.6, y: 0.2 },
    leftKnee: { x: i === 3 ? 0.31 : 0.33, y: 0.75 }, rightKnee: { x: 0.68, y: 0.75 },
    leftWrist: { x: i < 3 ? x : 0.5, y: 0.56 }, rightWrist: { x: i < 3 ? 0.5 : x, y: 0.56 },
    leftShoulderWorld: { x: -0.25, y: 0.1 }, rightShoulderWorld: { x: 0.25, y: 0.1 },
    leftHipWorld: { x: -0.15, y: 0.4 }, rightHipWorld: { x: 0.15, y: 0.4 },
    leftKneeWorld: { x: -0.46, y: 0.8 }, rightKneeWorld: { x: 0.46, y: 0.8 },
    leftWristWorld: { x: -0.3, y: 0.3, z: -0.47 }, rightWristWorld: { x: 0.3, y: 0.3, z: -0.47 },
  }));
  assert.equal(detectMoves(path, poseOnly)[0]?.move, "crossover");
  const lost = path.map((o, i) => i === 1 ? { ...o, ballMeasured: false, ballSource: "interpolated" as const } : o);
  assert.equal(detectMoves(lost, poseOnly)[0]?.move, "between-the-legs");
});

test("uses normalized wrist depth to distinguish a front-of-body crossover handoff", () => {
  const source = { ...frame(0, 0.62, 0.62), rightWrist: { x: 0.56, y: 0.62, z: 0, visibility: 0.95 } };
  const destination = { ...frame(300, 0.38, 0.62), leftWrist: { x: 0.44, y: 0.62, z: -1.6, visibility: 0.95 } };
  const moves = detectMoves([source, destination, { ...destination, timeMs: 450 }], { ...DEFAULT_MOVE_DETECTION_CONFIG, lateralTravelHipWidths: 10 });
  const crossover = moves.find((move) => move.move === "crossover");
  assert.ok(crossover);
  assert.match(crossover.evidence.join(" "), /in front of the hips/);
  assert.equal(moves.some((move) => move.move === "between-the-legs"), false);
});

test("does not treat the first wrist seen in the knee corridor as a handoff", () => {
  const firstControl = { ...frame(300, 0.44, 0.62),
    leftWrist: { x: 0.44, y: 0.62, z: 0, visibility: 0.95 },
    rightWrist: { x: 0.7, y: 0.55, z: -0.2, visibility: 0.95 },
    leftHip: { x: 0.4, y: 0.48, z: 0 }, rightHip: { x: 0.6, y: 0.48, z: 0 } };
  assert.deepEqual(detectMoves([frame(0, 0.44, 0.62), firstControl], { ...DEFAULT_MOVE_DETECTION_CONFIG, lateralTravelHipWidths: 10 }), []);
});

test("pose-supported transfer requires measured ball evidence at the wrist switch", () => {
  const transfer = [
    { ...frame(0, 0.62), rightWrist: { x: 0.56, y: 0.62, visibility: 0.95 } },
    { ...frame(300, 0.38), leftWrist: { x: 0.44, y: 0.62, visibility: 0.95 }, ballSource: "interpolated" as const },
  ];
  const poseOnly = { ...DEFAULT_MOVE_DETECTION_CONFIG, lateralTravelHipWidths: 10 };
  assert.deepEqual(detectMoves(transfer, poseOnly), []);
});

test("detects a pose-supported crossover when measured wrist control switches above the knee corridor", () => {
  const plausible = (observation: MotionObservation): MotionObservation => ({ ...observation,
    leftKnee: { x: 0.3, y: 0.75 }, rightKnee: { x: 0.7, y: 0.75 },
    leftWrist: { x: 0.32, y: 0.42 }, rightWrist: { x: 0.68, y: 0.42 } });
  const transfer = [
    { ...frame(0, 0.32, 0.42), ballSource: "detected" as const },
    { ...frame(200, 0.68, 0.42), ballSource: "detected" as const },
    { ...frame(350, 0.68, 0.42), ballSource: "detected" as const },
  ].map(plausible);
  const poseOnly = { ...DEFAULT_MOVE_DETECTION_CONFIG, lateralTravelHipWidths: 10 };
  const crossover = detectMoves(transfer, poseOnly).find((move) => move.move === "crossover");
  assert.ok(crossover); assert.match(crossover.evidence.join(" "), /control changed between wrists/);
  const hidden = { ...plausible(frame(100, 0.5, 0.42)), ballSource: "interpolated" as const,
    ballLikelyHidden: true, ballMeasured: false };
  const crossing = [transfer[0], hidden, ...transfer.slice(1)];
  assert.equal(detectMoves(crossing, poseOnly).filter((m) => m.move === "crossover").length, 1);
  assert.deepEqual(detectMoves(crossing.slice(0, 3), poseOnly), []);
  assert.deepEqual(detectMoves([transfer[0], { ...hidden, ballLikelyHidden: false }, ...transfer.slice(1)], poseOnly), []);
  assert.deepEqual(detectMoves([transfer[0], hidden, { ...transfer[1], timeMs: 300 }, transfer[2]], poseOnly), []);
});

test("pose-supported crossover rejects one-frame wrist-control wobble", () => {
  const plausible = (observation: MotionObservation): MotionObservation => ({ ...observation,
    leftKnee: { x: 0.3, y: 0.75 }, rightKnee: { x: 0.7, y: 0.75 },
    leftWrist: { x: 0.32, y: 0.42 }, rightWrist: { x: 0.68, y: 0.42 } });
  const wobble = [
    { ...frame(0, 0.32, 0.42), ballSource: "detected" as const },
    { ...frame(200, 0.68, 0.42), ballSource: "detected" as const },
    { ...frame(350, 0.32, 0.42), ballSource: "detected" as const },
  ].map(plausible);
  const poseOnly = { ...DEFAULT_MOVE_DETECTION_CONFIG, lateralTravelHipWidths: 10 };
  assert.equal(detectMoves(wobble, poseOnly).some((move) => move.move === "crossover"), false);
});

test("outside-corridor handoff rejects collapsed lower-body pose geometry", () => {
  const collapsed = (observation: MotionObservation): MotionObservation => ({
    ...observation,
    leftKnee: { x: 0.49, y: 0.75 }, rightKnee: { x: 0.51, y: 0.75 },
    leftWrist: { x: 0.32, y: 0.42 }, rightWrist: { x: 0.68, y: 0.42 },
  });
  const moves = detectMoves([
    collapsed({ ...frame(0, 0.32, 0.42), ballSource: "detected" as const }),
    collapsed({ ...frame(200, 0.68, 0.42), ballSource: "detected" as const }),
    collapsed({ ...frame(350, 0.68, 0.42), ballSource: "detected" as const }),
  ], { ...DEFAULT_MOVE_DETECTION_CONFIG, lateralTravelHipWidths: 10 });
  assert.equal(moves.some((move) => move.move === "crossover" || move.move === "between-the-legs" || move.move === "behind-the-back"), false);
});

test("uses a very wide stance to recover a sparse outside-corridor between-the-legs handoff", () => {
  const wide = (observation: MotionObservation): MotionObservation => ({
    ...observation,
    leftKnee: { x: 0.21, y: 0.75 }, rightKnee: { x: 0.79, y: 0.75 },
    leftWrist: { x: 0.32, y: 0.42 }, rightWrist: { x: 0.68, y: 0.42 },
  });
  const transfer = [
    wide({ ...frame(0, 0.32, 0.42), ballSource: "detected" as const }),
    wide({ ...frame(200, 0.68, 0.42), ballSource: "detected" as const }),
    wide({ ...frame(350, 0.68, 0.42), ballSource: "detected" as const }),
  ];
  const poseOnly = { ...DEFAULT_MOVE_DETECTION_CONFIG, lateralTravelHipWidths: 10 };
  const moves = detectMoves(transfer, poseOnly);
  assert.ok(moves.some((move) => move.move === "between-the-legs"));
  assert.equal(moves.some((move) => move.move === "crossover"), false);
});

test("does not turn an ordinary wide-stance crossover into between-the-legs", () => {
  const ordinaryWide = (observation: MotionObservation): MotionObservation => ({
    ...observation,
    leftKnee: { x: 0.235, y: 0.75 }, rightKnee: { x: 0.765, y: 0.75 },
    leftWrist: { x: 0.32, y: 0.42 }, rightWrist: { x: 0.68, y: 0.42 },
  });
  const transfer = [
    ordinaryWide({ ...frame(0, 0.32, 0.42), ballSource: "detected" as const }),
    ordinaryWide({ ...frame(200, 0.68, 0.42), ballSource: "detected" as const }),
    ordinaryWide({ ...frame(350, 0.68, 0.42), ballSource: "detected" as const }),
  ];
  const moves = detectMoves(transfer, { ...DEFAULT_MOVE_DETECTION_CONFIG, lateralTravelHipWidths: 10 });
  assert.ok(moves.some((move) => move.move === "crossover"));
  assert.equal(moves.some((move) => move.move === "between-the-legs"), false);
});

test("can use an extreme stance immediately before a sparse outside-corridor handoff", () => {
  const pose = (observation: MotionObservation, kneeLeft: number, kneeRight: number): MotionObservation => ({
    ...observation,
    leftKnee: { x: kneeLeft, y: 0.75 }, rightKnee: { x: kneeRight, y: 0.75 },
    leftWrist: { x: 0.32, y: 0.42, z: -1.2 }, rightWrist: { x: 0.68, y: 0.42, z: -1.2 },
  });
  const moves = detectMoves([
    pose({ ...frame(0, 0.32, 0.42), ballSource: "detected" as const }, 0.24, 0.76),
    pose({ ...frame(100, 0.32, 0.42), ballSource: "detected" as const }, 0.21, 0.79),
    pose({ ...frame(200, 0.68, 0.42), ballSource: "detected" as const }, 0.24, 0.76),
    pose({ ...frame(350, 0.68, 0.42), ballSource: "detected" as const }, 0.24, 0.76),
  ], { ...DEFAULT_MOVE_DETECTION_CONFIG, lateralTravelHipWidths: 10,
    betweenLegsRecentExtremeKneeSpreadHipWidths: 1.9 });
  const betweenLegs = moves.find((move) => move.move === "between-the-legs");
  assert.ok(betweenLegs);
  assert.match(betweenLegs.evidence.join(" "), /recent knee spread/);
});

test("uses wrist depth to classify outside-corridor handoffs across all three live moves", () => {
  const transfer = (wristDepth: number, kneeLeft: number, kneeRight: number) => {
    const pose = (observation: MotionObservation): MotionObservation => ({
      ...observation,
      leftHip: { ...observation.leftHip, z: 0 }, rightHip: { ...observation.rightHip, z: 0 },
      leftKnee: { x: kneeLeft, y: 0.75 }, rightKnee: { x: kneeRight, y: 0.75 },
      leftWrist: { x: 0.32, y: 0.42, z: wristDepth }, rightWrist: { x: 0.68, y: 0.42, z: wristDepth },
    });
    return [
      pose({ ...frame(0, 0.32, 0.42), ballSource: "detected" as const }),
      pose({ ...frame(200, 0.68, 0.42), ballSource: "detected" as const }),
      pose({ ...frame(350, 0.68, 0.42), ballSource: "detected" as const }),
    ];
  };
  const poseOnly = { ...DEFAULT_MOVE_DETECTION_CONFIG, lateralTravelHipWidths: 10 };
  assert.ok(detectMoves(transfer(-1.2, 0.3, 0.7), poseOnly).some((move) => move.move === "crossover"));
  assert.ok(detectMoves(transfer(-0.7, 0.3, 0.7), poseOnly).some((move) => move.move === "behind-the-back"));
  assert.ok(detectMoves(transfer(-0.8, 0.23, 0.77), poseOnly).some((move) => move.move === "between-the-legs"));
});

test("aligns sparse lateral and pose evidence inside the between-the-legs wrist-depth band", () => {
  const depthBand = (observation: MotionObservation): MotionObservation => ({
    ...observation,
    leftHip: { ...observation.leftHip, z: 0 }, rightHip: { ...observation.rightHip, z: 0 },
    leftKnee: { x: 0.23, y: 0.75 }, rightKnee: { x: 0.77, y: 0.75 },
    leftWrist: { x: 0.32, y: 0.42, z: -0.9 }, rightWrist: { x: 0.68, y: 0.42, z: -0.9 },
  });
  const moves = detectMoves([
    depthBand({ ...frame(0, 0.3, 0.3), ballSource: "detected" as const }),
    depthBand({ ...frame(250, 0.5, 0.3), ballSource: "detected" as const }),
    depthBand({ ...frame(500, 0.7, 0.3), ballSource: "detected" as const }),
  ]);
  assert.ok(moves.some((move) => move.move === "between-the-legs"));
  assert.equal(moves.some((move) => move.move === "behind-the-back"), false);
  assert.ok(moves.find((move) => move.move === "between-the-legs")!.endMs <= 500);
});

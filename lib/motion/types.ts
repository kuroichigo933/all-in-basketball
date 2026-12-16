export type Point = { x: number; y: number; z?: number; visibility?: number };

export type BallCandidateObservation = {
  point: Point;
  confidence: number;
  source: "detected" | "color" | "motion";
  detectorId?: string;
  apparentSize?: number;
  /** Color-neutral shape/contrast evidence computed before temporal association. */
  appearanceConfidence?: number;
  /** Calibration-cohort candidate identity ranker output; never a human label. */
  identityConfidence?: number;
};

export type MotionObservation = {
  timeMs: number;
  poseConfidence: number;
  /** Whether this frame supplied enough player evidence to accept new ball measurements. */
  playerDetected?: boolean;
  ballConfidence: number;
  leftWrist: Point;
  rightWrist: Point;
  leftShoulder?: Point;
  rightShoulder?: Point;
  leftHip: Point;
  rightHip: Point;
  leftKnee: Point;
  rightKnee: Point;
  /** Metric MediaPipe world landmarks, when available. Kept separate from
   * image-normalized points so video geometry and camera depth cannot be mixed. */
  leftShoulderWorld?: Point;
  rightShoulderWorld?: Point;
  leftWristWorld?: Point;
  rightWristWorld?: Point;
  leftHipWorld?: Point;
  rightHipWorld?: Point;
  leftKneeWorld?: Point;
  rightKneeWorld?: Point;
  ball: Point | null;
  ballSource?: "detected" | "color" | "motion" | "interpolated" | "missing";
  /** True for a measurement accepted on this frame, false for tracker prediction or absence. */
  ballMeasured?: boolean;
  /** Initial object box, available only on the frame confirming acquisition. */
  acquisitionBox?: { timeMs: number; point: Point; confidence: number; size: number; detectorId: string };
  /** Independent ball-only reading between this pose and the preceding pose. */
  intermediateBall?: { timeMs: number; point: Point; confidence: number };
  /** Recent distinctive reference vanished; keep proposals for replay, but coast this frame. */
  ballLikelyHidden?: boolean;
  /** Visible foot contact line and video width/height, for coasting and motion association. */
  floor?: { y: number; aspect: number };
  /** Accepted detector candidate before temporal smoothing; absent on predicted frames. */
  ballMeasurement?: Point;
  /** Model identifier when the accepted measurement came from a learned detector. */
  ballDetectorId?: string;
  /** Square root of accepted candidate area divided by frame area, for identity diagnostics. */
  ballMeasurementSize?: number;
  /** All pose-adjusted candidates before temporal association, retained for validation replay. */
  ballCandidates?: BallCandidateObservation[];
};

export type MoveName = "crossover" | "between-the-legs" | "behind-the-back" | "hesitation" | "in-and-out";

export type MoveDetection = {
  move: MoveName;
  startMs: number;
  endMs: number;
  confidence: number;
  /** Release geometry already measured before the receiving wrist reached forward. */
  releaseGeometry?: "low-wrap" | "profile-bounce";
  evidence: string[];
};

export type AnalysisSummary = {
  observations: number;
  poseCoverage: number;
  ballCoverage: number;
  detectedBallCoverage: number;
  interpolatedBallFrames: number;
  moves: MoveDetection[];
};

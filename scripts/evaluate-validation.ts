import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DEFAULT_MOVE_DETECTION_CONFIG, detectMoveCandidates, detectMoves, summarizeAnalysis, type MoveDetectionConfig } from "../lib/motion/detectMoves.ts";
import { combineEvaluations, combineMoveConfusions, evaluateDetections, evaluateMoveConfusion, matchDetections, matchMoveConfusions } from "../lib/motion/evaluate.ts";
import type { ExpectedMove } from "../lib/motion/evaluate.ts";
import type { AnalysisSummary } from "../lib/motion/types.ts";
import { replayLiveMoves } from "../lib/motion/liveSession.ts";
import { replayContinuousCalibration } from "../lib/motion/continuousCalibration.ts";
import { trackBallContinuity } from "../lib/motion/trackBall.ts";
import { replayBallTracking } from "../lib/motion/replayBallTracking.ts";
import type { OnlineBallTrackerConfig } from "../lib/motion/onlineBallTracker.ts";
import { assertUsableSampling } from "../lib/motion/sampling.ts";
import { ALL_MOVE_NAMES, CONTROLLED_MOVE_NAMES, LIVE_MOVE_NAMES, assessHoldoutSourceIsolation, evaluateGates, filterBoundaryExcludedEvents, isBoundaryExcludedEvent, selectSplit, validateAnalysisExport, validateManifest, type ValidationSplit } from "../lib/motion/validation.ts";
import { resolveValidationObservationsDirectory, validationObservationPath } from "../lib/motion/validationObservations.ts";

function option(name: string, fallback?: string) { const index = process.argv.indexOf(name); return index >= 0 ? process.argv[index + 1] : fallback; }
const manifestPath = resolve(option("--manifest", "validation/manifest.json")!);
const split = option("--split", "holdout") as ValidationSplit;
const configPath = option("--config");
const observationsOption = option("--observations-dir");
const live = process.argv.includes("--live");
const continuous = process.argv.includes("--continuous");
if (continuous && (split !== "calibration" || !live)) throw new Error("--continuous requires --live --split calibration.");
const includeDiagnostics = process.argv.includes("--diagnostics");
const observationsDirectory = observationsOption ? resolveValidationObservationsDirectory(observationsOption) : undefined;
const ballConfigOption = option("--ball-config");
const ballConfig = ballConfigOption
  ? JSON.parse(readFileSync(resolve(ballConfigOption), "utf8")) as Partial<OnlineBallTrackerConfig>
  : null;
if (!existsSync(manifestPath)) { console.error(`Validation manifest not found: ${manifestPath}`); process.exitCode = 2; }
else {
  const manifest = validateManifest(JSON.parse(readFileSync(manifestPath, "utf8")));
  const clips = selectSplit(manifest, split);
  if (!clips.length) throw new Error(`Manifest has no ${split} clips.`);
  const resolvedConfig = configPath ? resolve(configPath) : null;
  if (resolvedConfig && !existsSync(resolvedConfig)) throw new Error(`Move configuration not found: ${resolvedConfig}`);
  const config: MoveDetectionConfig = resolvedConfig
    ? { ...DEFAULT_MOVE_DETECTION_CONFIG, ...JSON.parse(readFileSync(resolvedConfig, "utf8")) }
    : { ...DEFAULT_MOVE_DETECTION_CONFIG };
  const failures: string[] = []; const rows: Array<ReturnType<typeof evaluateDetections> & { id: string }> = [];
  const classRows = new Map(ALL_MOVE_NAMES.map((move) => [move, [] as ReturnType<typeof evaluateDetections>[]]));
  const confusionRows: ReturnType<typeof evaluateMoveConfusion>[] = [];
  const diagnostics: Array<{ id: string; spurious: ReturnType<typeof detectMoves>; missed: ExpectedMove[];
    matched: Array<{ expected: ExpectedMove; actual: ReturnType<typeof detectMoves>[number] }>;
    misclassified: Array<{ expected: ExpectedMove; actual: ReturnType<typeof detectMoves>[number] }>;
    suppressedCandidates: Array<{ expected: ExpectedMove; candidates: ReturnType<typeof detectMoveCandidates> }>;
    boundaryExcluded: ReturnType<typeof detectMoves> }> = [];
  const labels: ExpectedMove[] = []; const summaries: AnalysisSummary[] = [];
  const segments: Parameters<typeof replayContinuousCalibration>[0] = [];
  for (const clip of clips) {
    try {
      const data = validateAnalysisExport(JSON.parse(readFileSync(validationObservationPath(dirname(manifestPath), clip, observationsDirectory), "utf8")), clip.id);
      assertUsableSampling(data.observations, data.sampleIntervalMs, data.sampling);
      if (continuous) segments.push({ clip, data });
      const input = ballConfig ? replayBallTracking(data.observations, ballConfig) : data.observations;
      const observations = trackBallContinuity(input);
      const rawCandidates = includeDiagnostics ? detectMoveCandidates(observations, config) : [];
      // Diagnostics must describe the same post-filtered detector used by a
      // normal evaluation. Resolving raw candidates here used to bypass the
      // metric world-depth veto and BTB-to-BTL refinement, producing an error
      // list for a different detector whenever --diagnostics was enabled.
      const resolvedActual = live ? replayLiveMoves(input, config) : detectMoves(observations, config);
      const actual = filterBoundaryExcludedEvents(resolvedActual, clip);
      const boundaryExcluded = resolvedActual.filter((detection) => isBoundaryExcludedEvent(detection, clip.boundaryExclusions));
      const matches = matchDetections(clip.expected, actual, manifest.toleranceMs);
      rows.push({ id: clip.id, ...evaluateDetections(clip.expected, actual, manifest.toleranceMs) });
      const spurious = matches.unmatchedActual.map((index) => actual[index]);
      const missed = matches.unmatchedExpected.map((index) => clip.expected[index]);
      const matched = matches.pairs.map(({ expectedIndex, actualIndex }) =>
        ({ expected: clip.expected[expectedIndex], actual: actual[actualIndex] }));
      const confusionMatches = matchMoveConfusions(clip.expected, actual, manifest.toleranceMs);
      const misclassified = confusionMatches.pairs.filter(({ expectedIndex, actualIndex }) =>
        clip.expected[expectedIndex].move !== actual[actualIndex].move)
        .map(({ expectedIndex, actualIndex }) => ({ expected: clip.expected[expectedIndex], actual: actual[actualIndex] }));
      const toleranceMs = manifest.toleranceMs ?? 300;
      const suppressedCandidates = missed.map((expected) => ({ expected, candidates: rawCandidates.filter((candidate) =>
        candidate.startMs <= expected.endMs + toleranceMs && candidate.endMs >= expected.startMs - toleranceMs &&
        !actual.some((event) => event.startMs === candidate.startMs && event.endMs === candidate.endMs && event.move === candidate.move)) })).filter(({ candidates }) => candidates.length);
      if (spurious.length || missed.length || misclassified.length || boundaryExcluded.length) diagnostics.push({ id: clip.id, spurious, missed, matched, misclassified, suppressedCandidates, boundaryExcluded });
      confusionRows.push(evaluateMoveConfusion(clip.expected, actual, manifest.toleranceMs)); labels.push(...clip.expected);
      summaries.push(summarizeAnalysis(live ? input : observations, actual));
      classRows.forEach((scores, move) => scores.push(evaluateDetections(
        clip.expected.filter((e) => e.move === move), actual.filter((e) => e.move === move), manifest.toleranceMs)));
    } catch (error) {
      failures.push(`${clip.id}: ${error instanceof Error ? error.message : String(error)}`);
      classRows.forEach((scores, move) => scores.push(evaluateDetections(clip.expected.filter((e) => e.move === move), [])));
    }
  }
  const total = combineEvaluations(Array.from(classRows.values()).flat());
  const byClass = Object.fromEntries(Array.from(classRows, ([move, scores]) => [move, combineEvaluations(scores)]));
  const controlledTotal = combineEvaluations(CONTROLLED_MOVE_NAMES.map((move) => byClass[move]));
  const liveThreeTotal = combineEvaluations(LIVE_MOVE_NAMES.map((move) => byClass[move]));
  const holdoutSourceIsolation = assessHoldoutSourceIsolation(manifest);
  const average = (key: "poseCoverage" | "detectedBallCoverage" | "ballCoverage") => summaries.length ? summaries.reduce((sum, item) => sum + item[key], 0) / summaries.length : 0;
  const report = { split, mode: live ? "live-replay" : "whole-clip", clips: clips.length, observationsDirectory: observationsDirectory ?? null,
    moveConfig: resolvedConfig, ballConfig: ballConfigOption ?? null,
    processed: rows.length, failures, total, controlledTotal, liveThreeTotal, byClass,
    ...(continuous && !failures.length ? { continuousDiagnostic: replayContinuousCalibration(
      segments, manifest.toleranceMs, config, ballConfig ?? undefined) } : {}),
    ...(includeDiagnostics ? { diagnostics } : {}),
    confusion: combineMoveConfusions(confusionRows), coverage: { pose: average("poseCoverage"), detectedBall: average("detectedBallCoverage"), trackedBall: average("ballCoverage") },
    holdoutSourceIsolation,
    gates: evaluateGates(failures.length ? [] : labels, controlledTotal,
      { split, independentHoldout: holdoutSourceIsolation.status === "pass" }, liveThreeTotal, total) };
  console.log(JSON.stringify(report, null, 2));
  const holdoutGateFailed = split === "holdout" && report.gates.controlledTwoClass.status !== "pass";
  if (failures.length || holdoutGateFailed || report.gates.liveThreeMove.status === "fail") process.exitCode = 1;
}

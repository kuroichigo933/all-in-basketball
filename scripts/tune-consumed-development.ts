import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { detectMoves } from "../lib/motion/detectMoves.ts";
import { combineEvaluations, evaluateDetections } from "../lib/motion/evaluate.ts";
import { evaluationCounts, isBetterRobustMoveScore, summarizeRobustMoveScore } from "../lib/motion/moveConfigSelection.ts";
import { buildScaleRobustMoveConfigGrid } from "../lib/motion/moveConfigGrid.ts";
import type { OnlineBallTrackerConfig } from "../lib/motion/onlineBallTracker.ts";
import { replayBallTracking } from "../lib/motion/replayBallTracking.ts";
import { assertUsableSampling } from "../lib/motion/sampling.ts";
import { trackBallContinuity } from "../lib/motion/trackBall.ts";
import { filterBoundaryExcludedEvents, LIVE_MOVE_NAMES, parseMoveSelection, selectSplit, validateAnalysisExport,
  validateManifest, type ValidationSplit } from "../lib/motion/validation.ts";
import { resolveValidationObservationsDirectory, validationObservationPath } from "../lib/motion/validationObservations.ts";

type DevelopmentDataset = { manifestPath: string; split: ValidationSplit; observationsDirectory: string; ballConfigPath: string };

export function parseDevelopmentDataset(value: string): DevelopmentDataset {
  const [manifest, split, observations, ballConfig, ...extra] = value.split("=");
  if (!manifest || !observations || !ballConfig || extra.length || (split !== "calibration" && split !== "holdout")) {
    throw new Error("Development datasets must use <manifest>=<calibration|holdout>=<observations-dir>=<ball-config>.");
  }
  return { manifestPath: resolve(manifest), split, observationsDirectory: resolveValidationObservationsDirectory(observations),
    ballConfigPath: resolve(ballConfig) };
}

function options(name: string) {
  return process.argv.flatMap((value, index) => value === name && process.argv[index + 1] ? [process.argv[index + 1]] : []);
}
function option(name: string, fallback: string) { const index = process.argv.indexOf(name); return index >= 0 ? process.argv[index + 1] : fallback; }
function inside(parent: string, child: string) { const path = relative(parent, child); return path === "" || Boolean(path && !path.startsWith("..") && !isAbsolute(path)); }

if (process.argv[1]?.endsWith("tune-consumed-development.ts")) {
  const specs = options("--dataset").map(parseDevelopmentDataset);
  if (specs.length < 2) throw new Error("Provide at least two --dataset values so robust selection spans multiple fixed runs.");
  const tuningMoves = parseMoveSelection(option("--moves", LIVE_MOVE_NAMES.join(",")));
  const localRoot = resolve("validation/local");
  const output = resolve(option("--output", "validation/local/consumed-development-move-config.json"));
  if (!inside(localRoot, output)) throw new Error("Consumed-development tuning output must stay under validation/local/.");

  const sourceIds = new Set<string>();
  const runs = specs.map((spec) => {
    if (!existsSync(spec.manifestPath) || !existsSync(spec.ballConfigPath)) throw new Error("A development manifest or ball config does not exist.");
    const manifest = validateManifest(JSON.parse(readFileSync(spec.manifestPath, "utf8")));
    const clips = selectSplit(manifest, spec.split);
    if (!clips.length) throw new Error(`${spec.manifestPath} has no ${spec.split} clips.`);
    clips.forEach((clip) => sourceIds.add(clip.sourceId));
    const ballConfig = JSON.parse(readFileSync(spec.ballConfigPath, "utf8")) as Partial<OnlineBallTrackerConfig>;
    return {
      id: `${spec.manifestPath}:${spec.split}:${spec.observationsDirectory}`,
      toleranceMs: manifest.toleranceMs,
      clips: clips.map((clip) => {
        const data = validateAnalysisExport(JSON.parse(readFileSync(
          validationObservationPath(dirname(spec.manifestPath), clip, spec.observationsDirectory), "utf8")), clip.id);
        assertUsableSampling(data.observations, data.sampleIntervalMs, data.sampling);
        return { clip, observations: trackBallContinuity(replayBallTracking(data.observations, ballConfig)) };
      }),
    };
  });
  if (sourceIds.size < 2) throw new Error("Consumed-development robust tuning requires at least two source recordings.");

  const candidates = buildScaleRobustMoveConfigGrid();
  let best: { config: (typeof candidates)[number]; score: ReturnType<typeof summarizeRobustMoveScore> } | null = null;
  for (const config of candidates) {
    const perRun = runs.map((run) => combineEvaluations(run.clips.map(({ clip, observations }) => evaluateDetections(
      clip.expected.filter((label) => tuningMoves.includes(label.move)),
      filterBoundaryExcludedEvents(detectMoves(observations, config), clip).filter((detection) => tuningMoves.includes(detection.move)),
      run.toleranceMs,
    ))));
    const score = summarizeRobustMoveScore(perRun, combineEvaluations(perRun.map(evaluationCounts)));
    if (isBetterRobustMoveScore(score, best?.score ?? null)) best = { config, score };
  }
  if (!best) throw new Error("Consumed-development tuning produced no candidate.");
  writeFileSync(output, `${JSON.stringify(best.config, null, 2)}\n`);
  console.log(JSON.stringify({ evidence: "consumed-development-only", releaseEligible: false, datasets: specs, sourceIds: Array.from(sourceIds).sort(),
    tuningMoves, candidates: candidates.length, selection: "maximum-worst-run-f1", ...best.score, output }, null, 2));
}

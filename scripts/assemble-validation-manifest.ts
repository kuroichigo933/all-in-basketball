import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { assessHoldoutSourceIsolation, validateManifest, type ValidationManifest, type ValidationSplit } from "../lib/motion/validation.ts";

export type ValidationAssemblyArgs = {
  calibration: string[];
  holdout: string[];
  output: string;
  toleranceMs: number;
};

function option(argv: string[], name: string, fallback?: string) {
  const index = argv.indexOf(name);
  const value = index >= 0 ? argv[index + 1] : fallback;
  if (!value || value.startsWith("--")) throw new Error(`Missing value for ${name}.`);
  return value;
}

function manifestList(value: string) {
  const paths = value.split(",").map((path) => path.trim()).filter(Boolean);
  if (!paths.length) throw new Error("Validation assembly requires at least one manifest in each split.");
  return paths;
}

export function parseValidationAssemblyArgs(argv: string[]): ValidationAssemblyArgs {
  const toleranceMs = Number(option(argv, "--tolerance-ms", "300"));
  if (!Number.isFinite(toleranceMs) || toleranceMs < 0) throw new Error("--tolerance-ms must be a finite non-negative number.");
  return {
    calibration: manifestList(option(argv, "--calibration")),
    holdout: manifestList(option(argv, "--holdout")),
    output: option(argv, "--output", "validation/local/manifests/independent-evaluation.json"),
    toleranceMs,
  };
}

function requireOnlySplit(manifests: ValidationManifest[], split: ValidationSplit) {
  const wrong = manifests.flatMap((manifest) => manifest.clips.filter((clip) => clip.split !== split).map((clip) => clip.id));
  if (wrong.length) throw new Error(`${split} manifest input contains clips assigned to another split: ${wrong.join(", ")}.`);
}

export function assembleValidationManifestData(
  calibration: ValidationManifest[],
  holdout: ValidationManifest[],
  toleranceMs = 300,
) {
  if (!calibration.length || !holdout.length) throw new Error("Validation assembly requires calibration and holdout manifests.");
  requireOnlySplit(calibration, "calibration");
  requireOnlySplit(holdout, "holdout");
  const manifest = validateManifest({ schemaVersion: 2, toleranceMs,
    clips: [...calibration.flatMap((item) => item.clips), ...holdout.flatMap((item) => item.clips)] });
  const isolation = assessHoldoutSourceIsolation(manifest);
  if (isolation.status !== "pass") throw new Error(isolation.reason);
  return { manifest, isolation };
}

export function resolveValidationAssemblyOutput(path: string) {
  const localRoot = resolve("validation/local");
  const output = resolve(path);
  const fromRoot = relative(localRoot, output);
  if (!fromRoot || fromRoot.startsWith("..") || isAbsolute(fromRoot)) {
    throw new Error("Assembled validation manifest must stay under validation/local/.");
  }
  return output;
}

export function rebaseValidationManifestPaths(
  manifest: ValidationManifest,
  sourceManifestPath: string,
  outputManifestPath: string,
): ValidationManifest {
  const sourceRoot = dirname(resolve(sourceManifestPath));
  const outputRoot = dirname(resolve(outputManifestPath));
  const rebase = (path: string) => relative(outputRoot, resolve(sourceRoot, path)).replaceAll("\\", "/");
  return {
    ...manifest,
    clips: manifest.clips.map((clip) => ({
      ...clip,
      observations: rebase(clip.observations),
      ...(clip.video ? { video: rebase(clip.video) } : {}),
    })),
  };
}

export function assembleValidationManifest(args: ValidationAssemblyArgs) {
  const calibrationPaths = args.calibration.map((path) => resolve(path));
  const holdoutPaths = args.holdout.map((path) => resolve(path));
  const output = resolveValidationAssemblyOutput(args.output);
  if ([...calibrationPaths, ...holdoutPaths].includes(output)) throw new Error("Assembly output cannot overwrite an input manifest.");
  const read = (path: string) => rebaseValidationManifestPaths(
    validateManifest(JSON.parse(readFileSync(path, "utf8"))), path, output);
  const { manifest, isolation } = assembleValidationManifestData(calibrationPaths.map(read), holdoutPaths.map(read), args.toleranceMs);
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  const report = { output, clips: manifest.clips.length, calibrationClips: manifest.clips.filter((clip) => clip.split === "calibration").length,
    holdoutClips: manifest.clips.filter((clip) => clip.split === "holdout").length, isolation };
  console.log(JSON.stringify(report, null, 2));
  return report;
}

if (process.argv[1]?.endsWith("assemble-validation-manifest.ts")) {
  assembleValidationManifest(parseValidationAssemblyArgs(process.argv.slice(2)));
}

import test from "node:test";
import assert from "node:assert/strict";
import { relative, resolve } from "node:path";
import { assembleValidationManifestData, parseValidationAssemblyArgs, rebaseValidationManifestPaths, resolveValidationAssemblyOutput } from "../scripts/assemble-validation-manifest.ts";
import { validateManifest, type ValidationSplit } from "../lib/motion/validation.ts";

const manifest = (sourceId: string, split: ValidationSplit, segmentId = "000") => validateManifest({ schemaVersion: 2, clips: [{
  id: `${sourceId}-${segmentId}`, sourceId, segmentId, cohort: "front-camera", split,
  observations: `observations/${sourceId}-${segmentId}.json`, expected: [],
}] });

test("parses an explicit calibration and holdout assembly", () => {
  assert.deepEqual(parseValidationAssemblyArgs([
    "--calibration", "cal-a.json,cal-b.json", "--holdout", "holdout.json", "--tolerance-ms", "250",
  ]), {
    calibration: ["cal-a.json", "cal-b.json"], holdout: ["holdout.json"],
    output: "validation/local/manifests/independent-evaluation.json", toleranceMs: 250,
  });
  assert.throws(() => parseValidationAssemblyArgs(["--calibration", "cal.json", "--holdout", "holdout.json", "--tolerance-ms", "-1"]), /tolerance/);
});

test("assembles only source-disjoint, correctly assigned splits", () => {
  const assembled = assembleValidationManifestData([manifest("cal-a", "calibration")], [manifest("holdout-a", "holdout")]);
  assert.equal(assembled.isolation.status, "pass");
  assert.deepEqual(assembled.manifest.clips.map((clip) => clip.split), ["calibration", "holdout"]);
  assert.throws(() => assembleValidationManifestData([manifest("same", "calibration", "000")], [manifest("same", "holdout", "001")]), /overlap calibration/);
  assert.throws(() => assembleValidationManifestData([manifest("wrong", "holdout")], [manifest("holdout", "holdout")]), /calibration manifest input/);
});

test("confines assembled release manifests to ignored local validation storage", () => {
  assert.equal(resolveValidationAssemblyOutput("validation/local/manifests/release.json"), resolve("validation/local/manifests/release.json"));
  assert.throws(() => resolveValidationAssemblyOutput("validation/manifest.json"), /validation\/local/);
});

test("rebases clip paths when input and assembled manifests use different directories", () => {
  const sourcePath = resolve("validation/manifest.json");
  const outputPath = resolve("validation/local/manifests/release.json");
  const source = manifest("cal-a", "calibration");
  source.clips[0].video = "local/videos/cal-a.mp4";
  const [clip] = rebaseValidationManifestPaths(source, sourcePath, outputPath).clips;
  const outputRoot = resolve("validation/local/manifests");
  assert.equal(clip.observations, relative(outputRoot, resolve("validation/observations/cal-a-000.json")).replaceAll("\\", "/"));
  assert.equal(clip.video, relative(outputRoot, resolve("validation/local/videos/cal-a.mp4")).replaceAll("\\", "/"));
});

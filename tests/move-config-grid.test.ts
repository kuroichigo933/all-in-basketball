import test from "node:test";
import assert from "node:assert/strict";
import { buildScaleRobustMoveConfigGrid } from "../lib/motion/moveConfigGrid.ts";
import { parseDevelopmentDataset } from "../scripts/tune-consumed-development.ts";

test("builds a bounded monotonic scale-robust move grid", () => {
  const candidates = buildScaleRobustMoveConfigGrid();
  assert.ok(candidates.length >= 1_000 && candidates.length <= 4_000);
  assert.ok(candidates.every((config) =>
    config.lateralBetweenLegsMinimumKneeSpreadHipWidths < config.lateralBetweenLegsStrongKneeSpreadHipWidths &&
    config.lateralBetweenLegsStrongKneeSpreadHipWidths <= config.betweenLegsVeryStrongKneeSpreadHipWidths &&
    config.betweenLegsVeryStrongKneeSpreadHipWidths <= config.betweenLegsRecentExtremeKneeSpreadHipWidths));
});

test("parses explicit consumed-development dataset assignments", () => {
  const parsed = parseDevelopmentDataset("validation/manifest.json=holdout=validation/local/run-a=validation/local/ball.json");
  assert.equal(parsed.split, "holdout");
  assert.match(parsed.manifestPath, /validation[\\/]manifest\.json$/);
  assert.throws(() => parseDevelopmentDataset("validation/manifest.json=release=run=ball.json"), /must use/);
});

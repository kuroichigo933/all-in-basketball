import { DEFAULT_MOVE_DETECTION_CONFIG, type MoveDetectionConfig } from "./detectMoves.ts";

/**
 * Focused grid for the shoulder-normalized stance contract. This deliberately
 * stays small enough to score several source recordings together; it is not a
 * release-validation procedure and must never consume an untouched holdout.
 */
export function buildScaleRobustMoveConfigGrid(
  base: MoveDetectionConfig = DEFAULT_MOVE_DETECTION_CONFIG,
): MoveDetectionConfig[] {
  const candidates: MoveDetectionConfig[] = [];
  for (const minimumLateralDurationMs of [300, 400, 500])
    for (const poseTransferCooldownMs of [300, 400, 450])
      for (const behindMaximumKneeSpreadHipWidths of [1.72, 1.76, 1.78, 1.8])
        for (const lateralBetweenLegsStrongKneeSpreadHipWidths of [1.76, 1.79, 1.82])
          for (const betweenLegsVeryStrongKneeSpreadHipWidths of [1.8, 1.82, 1.83, 1.86, 1.9])
            for (const betweenLegsRecentExtremeKneeSpreadHipWidths of [1.84, 1.87, 1.9])
              for (const minimumLegCorridorControlRatio of [0.25, 0.35, 0.45]) {
                if (lateralBetweenLegsStrongKneeSpreadHipWidths > betweenLegsVeryStrongKneeSpreadHipWidths ||
                  betweenLegsVeryStrongKneeSpreadHipWidths > betweenLegsRecentExtremeKneeSpreadHipWidths) continue;
                candidates.push({
                  ...base,
                  minimumLateralDurationMs,
                  poseTransferCooldownMs,
                  behindMaximumKneeSpreadHipWidths,
                  lateralBetweenLegsMinimumKneeSpreadHipWidths: lateralBetweenLegsStrongKneeSpreadHipWidths - 0.04,
                  lateralBetweenLegsStrongKneeSpreadHipWidths,
                  betweenLegsVeryStrongKneeSpreadHipWidths,
                  betweenLegsRecentExtremeKneeSpreadHipWidths,
                  minimumLegCorridorControlRatio,
                });
              }
  return candidates;
}

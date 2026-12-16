import type { BallMeasurement } from "./onlineBallTracker.ts";
import { APPEARANCE_ID } from "./ballAppearance.ts";

const sourceWeight: Record<BallMeasurement["source"], number> = {
  detected: 1.2,
  color: 1,
  motion: 0.75,
  interpolated: 0,
  missing: 0,
};

const distance = (first: BallMeasurement, second: BallMeasurement) =>
  Math.hypot(first.point.x - second.point.x, first.point.y - second.point.y);

const fusionRadius = (first: BallMeasurement, second: BallMeasurement) => {
  // A confident moving edge and a compact color component may describe
  // opposite sides of the same partial disk. Preserve the tighter gate
  // for radial clothing edges, model boxes and session matches.
  const pixelPair = !first.detectorId && !second.detectorId &&
    Math.min(first.confidence, second.confidence) >= 0.25 &&
    Math.min(first.apparentSize ?? 0, second.apparentSize ?? 0) >= 0.028 &&
    (first.source === "color" && second.source === "motion" ||
     first.source === "motion" && second.source === "color");
  const sizeSum = (first.apparentSize ?? 0.025) + (second.apparentSize ?? 0.025);
  return Math.max(0.018, Math.min(0.04, sizeSum * (pixelPair ? 0.32 : 0.22)));
};

const quality = (measurement: BallMeasurement) =>
  (measurement.identityConfidence ?? measurement.confidence) + measurement.confidence * 0.1;

const centerWeight = (measurement: BallMeasurement) =>
  // The reference estimates the whole disk, unlike a moving edge or a patch.
  (measurement.detectorId === APPEARANCE_ID ? 2 : 1) *
  sourceWeight[measurement.source] * (0.2 + (measurement.identityConfidence ?? measurement.confidence)) *
  (0.015 + (measurement.apparentSize ?? 0.02)) * (0.5 + (measurement.appearanceConfidence ?? 0.5));

/**
 * Consolidates overlapping color, motion, and learned-model evidence for the
 * same ball. Detectors often see different pieces of a fast-moving ball; using
 * one fragment as the center causes visible marker jitter and false switches.
 * Same-source candidates remain separate so nearby motion blobs are not
 * silently collapsed into a single identity.
 */
export function fuseBallMeasurements(measurements: BallMeasurement[]): BallMeasurement[] {
  const clusters: BallMeasurement[][] = [];
  // Tiny low-contrast difference blobs at a moving wrist can receive a
  // high pose score. Don't let them drag a disk or seed a hand switch.
  const usable = measurements.filter((m) => m.source !== "motion" || m.detectorId ||
    m.apparentSize === undefined || m.apparentSize >= 0.012 || m.confidence >= 0.2);
  for (const measurement of usable.sort((a, b) => quality(b) - quality(a))) {
    const cluster = clusters.find((items) => items.every((item) => item.source !== measurement.source &&
      distance(item, measurement) <= fusionRadius(item, measurement)));
    if (cluster) cluster.push(measurement);
    else clusters.push([measurement]);
  }

  return clusters.flatMap((cluster) => {
    if (cluster.length < 2) return cluster;
    // A moving arm can merge with the ball in the difference mask.
    // Do not let a much larger blob drag a matched session disk off
    // center or inflate the diameter used for the next prediction.
    const disk = cluster.find((m) => m.detectorId === APPEARANCE_ID);
    if (disk?.apparentSize) {
      const limit = 1.4 * disk.apparentSize;
      cluster = cluster.filter((m) => m.source !== "motion" || (m.apparentSize ?? 0) <= limit);
      if (cluster.length === 1) return cluster;
    }
    const weights = cluster.map(centerWeight); const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
    const strongestSource = (["detected", "color", "motion"] as const).find((source) =>
      cluster.some((measurement) => measurement.source === source)) ?? cluster[0].source;
    const strongest = cluster.find((measurement) => measurement.source === strongestSource)!;
    const weighted = (value: (measurement: BallMeasurement) => number | undefined, fallback: number) => totalWeight
      ? cluster.reduce((sum, measurement, index) => sum + (value(measurement) ?? fallback) * weights[index], 0) / totalWeight
      : fallback;
    return [{
      point: { x: weighted((measurement) => measurement.point.x, strongest.point.x),
        y: weighted((measurement) => measurement.point.y, strongest.point.y) },
      confidence: Math.max(...cluster.map((measurement) => measurement.confidence)),
      source: strongestSource,
      detectorId: strongest.detectorId,
      apparentSize: Math.max(...cluster.map((measurement) => measurement.apparentSize ?? 0)),
      appearanceConfidence: weighted((measurement) => measurement.appearanceConfidence, 0.5),
      identityConfidence: Math.max(...cluster.map((measurement) => measurement.identityConfidence ?? 0)),
    }];
  });
}

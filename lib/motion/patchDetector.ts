export function isTemporalPatch(id?: string) {
  return id === "ball-temporal-v1" || id === "ball-triplet-v1";
}

/** Image classifiers are fallback patches, not independent object boxes. */
export function isPatchDetector(id?: string) {
  return id === "ball-patch-v1" || isTemporalPatch(id);
}

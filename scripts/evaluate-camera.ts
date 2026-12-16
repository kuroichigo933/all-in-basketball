import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { replayBallTracking } from "../lib/motion/replayBallTracking.ts";
import { combineCameraLabels, scoreCameraOverlay, scoreIndexedCamera } from "../lib/motion/indexedCamera.ts";
import { evaluateCameraCalibration } from "../lib/motion/cameraCalibration.ts";
import { validateAnalysisExport, validateManifest } from "../lib/motion/validation.ts";

function read(flag: string) {
  const i = process.argv.indexOf(flag);
  if (i < 0 || !process.argv[i + 1]) throw new Error(`Missing ${flag} path.`);
  return JSON.parse(readFileSync(process.argv[i + 1], "utf8"));
}

const manifest = validateManifest(read("--manifest"));
const session = validateAnalysisExport(read("--session"), "live-session");
const centers = process.argv.includes("--review-centers") ? read("--review-centers") : undefined;
const result = evaluateCameraCalibration(manifest, session, centers,
  process.argv.includes("--review-notes") ? read("--review-notes") : undefined,
  { cadenceStress: process.argv.includes("--cadence-stress") });
let ball, candidateReplay, overlay;
if (process.argv.includes("--overlay-frames") && !process.argv.includes("--frames")) {
  throw new Error("Scoring the camera overlay requires --frames.");
}
if (process.argv.includes("--replay-candidates") && !process.argv.includes("--frames")) {
  throw new Error("Replaying camera candidates requires --frames.");
}
if (process.argv.includes("--frames")) {
  const root = dirname(process.argv[process.argv.indexOf("--manifest") + 1]);
  const frames = read("--frames");
  const preview = process.argv.includes("--preview-frames") ? read("--preview-frames") : undefined;
  const original = Object.fromEntries(manifest.clips.map(({ id }) => {
    if (!/^[a-zA-Z0-9._-]+$/.test(id)) throw new Error("Invalid clip ID.");
    const sidecar = JSON.parse(readFileSync(resolve(root, "labels", "ball", id + ".json"), "utf8"));
    if (sidecar.schemaVersion !== 1 || sidecar.clipId !== id) throw new Error("Invalid ball sidecar.");
    return [id, sidecar.labels];
  }));
  const extra = process.argv.includes("--diagnostic-labels") ? read("--diagnostic-labels") : undefined;
  const combined = extra === undefined ? undefined : combineCameraLabels(manifest.clips, original, extra);
  const score = (data: typeof session) => ({
    original: scoreIndexedCamera(data, frames, manifest.clips, original, preview),
    extra: extra === undefined ? undefined : scoreIndexedCamera(data, frames, manifest.clips, extra, preview),
    combined: combined && scoreIndexedCamera(data, frames, manifest.clips, combined, preview),
  });
  ball = score(session);
  if (process.argv.includes("--overlay-frames")) {
    overlay = scoreCameraOverlay(read("--overlay-frames"), manifest.clips, combined ?? original);
  }
  if (process.argv.includes("--replay-candidates")) {
    // Fixed detector and preview samples cannot reproduce feedback into
    // subsequent camera crops. Keep this separate from delivered results.
    const replay = { ...session, observations: replayBallTracking(session.observations) };
    candidateReplay = {
      diagnosticOnly: true,
      moves: evaluateCameraCalibration(manifest, replay, centers).replay,
      ball: score(replay),
    };
  }
}
console.log(JSON.stringify({ ...result, ball, candidateReplay, overlay }, null, 2));

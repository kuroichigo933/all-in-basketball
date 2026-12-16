# Architecture

## Product paths

The live front-camera path is the primary product. The upload path is a development and validation harness that calls the same observation, tracking, and move-detection core.

```text
front camera preview (native FPS)
            |
       timestamped camera frames or preview snapshots (~15 FPS full inference)
            |
pose landmarks + pose-centred ball-model crop
            |
grayscale patch model + sports-ball detector + color and motion candidates
            |
pose/body distractor prior + online candidate fusion + <=500 ms prediction
            |
provenance-rich observations + rolling four-second history
            |
shared move detector + settled/deduplicated live events
            |
overlay, confidence, timestamp, and repetition count
```

Upload analysis substitutes paced decoded frames for camera frames. It otherwise uses the same `MotionObservation`, continuity, and `detectMoves` contracts.

## Browser vision pipeline

`app/(app)/ai-tracker/AITracker.tsx` owns camera lifecycle, video decoding, model execution, overlays, annotation, and JSON export. Camera access prefers `facingMode: "user"`. Preview frame rate, inference frame rate, UI rendering, and the move-event window are intentionally separate.

`lib/motion/liveCameraFrames.ts` reads the camera track directly where the browser supports it. It requests a two-frame buffer, translates microsecond source timestamps to the session clock, and releases each frame after synchronous use. The next full pose can verify one intervening ball-only sample. No camera frames are uploaded. When the direct reader is missing or stalls, the video element's frame callback supplies media timestamps to a fresh instance of the same clock. This keeps a slow model pass from taking a second snapshot of the same frame. If callbacks are unavailable or stop arriving, the tracker uses the animation-frame loop. Both fallback modes use live video snapshots. Session exports report the full-pass count for each path in `runtime.cameraSamples`.

When debug drawing is on and the browser supports video-frame callbacks, a separate canvas can realign the overlay circle to the current video. It requires a measured player and ball within 130 ms, a size-consistent nearby disk and a read-only appearance match. If color matching fails, a textured disk can be matched in the current image using the previous measured pixels, optionally from the more recent ball-only refresh. This requires a neutral reference or a high-confidence detection. The search covers up to two diameters vertically and rejects flat regions. The neutral temporal classifier remains a fallback. No callback position enters motion history, counters or exports. A missing match leaves the ordinary sampled overlay in place.

At each analyzed frame:

1. MediaPipe Pose Landmarker extracts one player's landmarks.
2. A square, pose-centred crop retains the full player and low bounce while making a small ball larger for the generic EfficientDet `sports ball` model.
3. A small local classifier scans grayscale 12x12 patches in a pose-sized region around the dribbling player. Its scale comes from shoulders, hips and torso measured in pixels. The model was trained on 76 calibration images and is experimental. It sees neither clip IDs nor frame coordinates. Color components include amber, and motion uses both the previous frame and a longer baseline. Circular edge proposals back up weak patch detections.
   A second experimental classifier (`ball-temporal-v1`) compares local brightness and absolute changes in the same 12×12 grid. It uses the preceding full frame only if the session has at least three independent object samples, the latest normally at most two seconds old, median chroma below 30 and a median box diameter of at least 20 pixels at analysis resolution. If the last six independent boxes each meet both conditions, the window extends to six seconds. This selects a classifier, never a position. Full passes require a 20–110 ms interval and normally a top score ≥0.97; marker refreshes require a recent measured position, a 20–60 ms interval and normally ≥0.85. A low-motion hold can use matching temporal patches (both ≥0.75) on full and hand-centered grids. A low bounce can use agreeing still and temporal marker readings (both ≥0.68) only near a recent, confident detection below both knees. Weak, missing or mismatched inputs fall back to single-frame patches. The marker cannot acquire a track, train appearance or count as a full pose.
   A third experimental classifier (`ball-triplet-v1`) uses normalized brightness plus signed differences from two previous full frames. After the hold and ordinary temporal searches fail, two 20–80 ms intervals permit a leg-area search with a minimum score of 0.995. The marker path can use a separate local grid below the knees within 45 ms of a full measurement, requiring a second patch at the same location. During a pickup, a fresh measured location and a low, visible wrist can favor a second temporal hit over a distant shoe. No wrist coordinates are used as measurements.
   The pose ranker is only a secondary cue when a patch is present. Agreement with independent model, motion and color proposals boosts identity. Patch classifiers and the object model use the `detected` source with separate detector IDs. No patch ID counts as an independent box. Detector scores and move confidences are ranking signals, not calibrated probabilities.
4. `applyPoseBallPrior` retains wrist-controlled and plausible low-bounce candidates while demoting shorts/body, knee/foot, below-foot, and unrelated-motion distractors. Generic-model candidates keep their model confidence.
5. Overlapping evidence from different detector families is fused before association. A learned box, orange component, and motion component often cover different pieces of the same blurred ball; the fused center is size-, identity-, and source-weighted while same-source or spatially separate candidates remain independent.
6. `OnlineBallTracker` scores candidate quality, limits speed, and predicts for at most about 500 ms during temporary loss. When multiple candidates meet the immediate identity threshold, proximity to the predicted path breaks near-ties (at most 0.05 score adjustment). Automatic acquisition or reacquisition requires two spatially coherent frames; user tap-to-lock intentionally bypasses that delay.
7. Candidate measurements are accepted only when the pose-centred crop confirms reliable player evidence. During temporary pose loss the tracker receives an empty update, allowing bounded prediction without acquiring background motion.

Every observation records the selected point, its confidence, whether it was measured, the raw measurement point, and its source (`detected`, `color`, `motion`, `interpolated`, or `missing`). Learned detections also record a detector ID. Predicted points never become measured anchors. A confirmation may carry a preceding full-model sighting in `acquisitionBox`. The live and replay paths use this only to check a visible wrist release in move history. Short-lived rebound and stationary hints can select current motion evidence; neither generates new observations from a prediction.

`BrowserBallDetector` is the model boundary. The primary pass uses the full-player pose crop. When it returns no learned ball and lower-body landmarks are reliable, the scheduler selects a tighter wrist/hip/knee dribble-zone crop for the next frame; its result is mapped back to full-frame coordinates. This adaptive pass raised learned-candidate frame coverage without adding a second call to already successful frames. `NEXT_PUBLIC_BASKETBALL_MODEL_URL` may select a MediaPipe-compatible one-class TFLite detector and `NEXT_PUBLIC_BASKETBALL_MODEL_LABELS` declares its labels. Initialization falls back to the generic EfficientDet sports-ball model on the same GPU/CPU delegate if the custom artifact fails, without changing the live or upload interfaces. A separate artifact verifier requires a versioned manifest, exact bytes and SHA-256, TFL3 container identifier, license/model-card evidence, exact MediaPipe runtime version, and evaluation/browser-smoke evidence before an artifact can be marked validated.

Move classification uses MediaPipe wrist depth normalized by hip width as an additional front-versus-shallow transfer cue. Depth never creates a move by itself: it gates an otherwise complete measured ball transfer, falls back to the 2D rule when z coordinates are unavailable, and abstains on ambiguous shallow crossover evidence rather than forcing a different class.

## Timing and event delivery

- Camera preview: device/native stream, normally around 30 FPS.
- Vision inference: timestamped frames at least 60 ms apart (normally 15 FPS on a 30 FPS stream), 63 ms animation fallback, minimum runtime target 10 FPS. Uploads target 100 ms.
- The debug canvas can refresh the marker between pose passes using the visible video frame. Confidence and performance readouts update at most four times a second. A green marker indicates model evidence, amber indicates a tentative color or motion measurement, and dashed amber indicates prediction.
- Temporal history: four seconds.
- Live event settling: 200 ms after the detected interval, with interval-based identity and a short emission guard to avoid duplicate counts.

Object crops only: where supported, a 24×24 scene sample every 500 ms sets bounded brightness gain (maximum 1.6×). Preview, pose, appearance and motion pixels stay unmodified. Two strong, nearly stationary circular edge sightings during acquisition can keep a matching edge over competing motion for up to 1.4 seconds. A short dropout is predicted only, never recorded as a fresh detection. A separate object box, hand pickup or timeout ends this preference. During diagonal descent, if the moving region breaks into tiny fragments with no larger detection, two nearby, distinct radial edges along the expected path can support association. This uses the original candidate coordinates and confidence.

Camera inference and `validate:moves -- --live` both call `LiveSession.update`. The rolling window fills only gaps bounded by measurements already received. The camera export preserves original inputs and the list of actually delivered events including `emittedAtMs`. Whole-clip analysis may use later evidence and emits additional classes. Recent browser exports are required for causal replay because historical exports may already contain gap fills.

For a transfer with reliable world landmarks, a short window checks for measured evidence on both sides and a low dribble, then combines wrist depth and metric knee separation with projected stance. Older exports retain the image-based rules.

Only crossover, between-the-legs, and behind-the-back are emitted as live MVP events. A stance-aware pose-transfer cue uses wrist ownership, the knee corridor, and normalized knee spread as provisional evidence for between-the-legs versus behind-the-back. It is still a heuristic, not a learned move classifier.

## Upload, annotation, and validation

Upload analysis advances with `requestVideoFrameCallback` at paced 100 ms slots. Exports contain sample coverage, skipped slots, gap statistics, and maximum decoded-frame offset. Tuning and evaluation reject incomplete or badly spaced exports.

Move-label annotation and ball-identity annotation are independent of detector output:

- Move labels store exact start/end intervals and can be edited or deleted while raw detections remain visible for comparison.
- Ball labels store a tight normalized box, a temporary full-occlusion state, or a true no-ball-in-scene state. Occlusions are reported separately as tracker prediction persistence and never counted as visible localization or absent-ball rejection. Versioned sidecars are separate from ignored detector observations; the UI imports/exports them, snaps times to 100 ms, and navigates predeclared schedules.
- `validation:ball-dataset` converts one or more calibration manifests into an ignored YOLO package for basketball-detector development. It refuses holdout export, rejects duplicate clip IDs, excludes occlusions, preserves true absent frames as empty negative labels, separates tiny partial positives for audit, and retains every source manifest. Its collection-readiness report blocks promotion when source-separated negatives, black/orange, player, lighting, or verified hard-negative coverage is missing; this report is not an accuracy metric.
- Exports preserve labels and predictions as separate fields.

`lib/motion/` contains pure tracking, move detection, sampling validation, event evaluation, and ball-identity evaluation. `scripts/tune-validation.ts` reads calibration clips only. `scripts/evaluate-validation.ts` reports controlled and five-class gates by split. `scripts/evaluate-ball-validation.ts` reports tracked and, when provenance is complete, raw-measurement identity metrics.

## Deployment boundary

The current implementation performs inference locally in the browser using MediaPipe Tasks. The live UI and normalized observation contract are designed so a future basketball-specific browser model or sampled-frame server service can replace the object detector without changing the camera experience. Full uncompressed 30 FPS server streaming is not part of the current design.

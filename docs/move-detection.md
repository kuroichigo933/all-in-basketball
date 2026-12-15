# Move Detection

## Shared detector contract

Live camera and uploaded-video benchmarks feed the same `MotionObservation[]` into `trackBallContinuity` and `detectMoves`. Coordinates are normalized to the source frame. Body-relative features use hip width where practical, while minimum screen-space travel prevents torso jitter or a shifting pose estimate from becoming a move.

Frames must meet pose and ball-confidence thresholds. Lateral moves require measured ball endpoints; a prediction-only crossing cannot create an event. Continuity fills only short, plausibly bounded gaps and keeps the original source provenance. New exports preserve MediaPipe metric world landmarks separately from image-normalized points; when present, controlling-wrist world depth vetoes front-body projections without changing legacy exports.

## Current rules

- **Crossover:** measured endpoints change sides across the player's hip centerline within the configured transition window, exceed body-relative and screen-space travel thresholds, remain near a wrist, and use wrist depth to reject shallow ambiguous transfers when MediaPipe depth is available. A second pose-supported path requires measured control to switch wrists across the centerline and persist; a wrist far in front of the hips supports crossover instead of a specific behind/through-leg label.
- **Between-the-legs:** a lateral transfer passes between the projected knees below the hips while normalized knee spread is wide; ambiguous stance requires sustained wrist control in the leg corridor. A pose-supported wrist handoff provides a fallback when measured trajectory endpoints are incomplete.
- **Behind-the-back:** a lateral transfer crosses in the hip/leg projection with wrist depth behind the crossover boundary and a narrower stance. The trajectory path also accepts crossings just below the projected knee line, which occurs when a frontal 2D pose projection places a behind-the-back bounce lower than the hips.
- **Hesitation:** visible approach motion is followed by a sustained low-travel interval near a wrist. A stationary hold alone is not sufficient.
- **In-and-out:** the ball moves inward, reverses to its original side, and finishes near the same-side wrist.

With at least four usable metric samples near a lateral candidate, the detector checks for measured ball travel on both sides of the hips and a low point. Median knee span in world and image space and wrist depth refine the candidate class. A narrow side-on view can still be ambiguous. The stance-aware transfer path is deliberately provisional. The ball remains a 2D detection, but metric pose landmarks now provide a controlling-wrist depth cue relative to shoulder width. They do not provide true ball depth. Conflicting between-the-legs and behind-the-back evidence near the same time causes abstention, and a more specific transfer suppresses a crossover fallback.

Confidence is a heuristic score assembled from observation quality and rule margins. It is not a calibrated probability. Evidence strings expose which conditions triggered a result.

## Live behavior

The live detector reads a rolling four-second history. `LiveSession` is shared with the `--live` benchmark. The last part of a clip can contain a real move that has not yet settled. Replay does not invent more samples to count it. `selectCompletedLiveMove` waits 400 ms for adjacent detector windows to settle, accepts events no more than one second old, identifies a physical repetition by interval timing, and prevents duplicate counts. Only crossover, between-the-legs, and behind-the-back are shown as live MVP move events.

Temporary ball loss does not immediately reset the session. The online tracker can predict for approximately 500 ms with decaying confidence, but predicted endpoints are not allowed to establish a completed lateral move.

The camera preview uses the browser's native frame rate, camera analysis uses an 80 ms minimum interval and benchmark frames target 100 ms spacing, and React tracking metrics update every 250 ms. Learned ball detection performs at most one cropped object-model pass per observation: after a primary crop miss, the next observation uses a tighter dribble-zone crop. Pixel candidates and the rolling tracker still run on every analyzed observation, so the scheduled retry does not reset temporal state.

## Tuning and evaluation

Thresholds are supplied through `MoveDetectionConfig`; the grid search does not modify detector logic. The legacy cohort chronologically alternates segments for regression-only calibration/holdout comparisons, but release evaluation requires a newly recorded source-disjoint holdout assembled with the calibration manifest. `npm run validation:tune` reads calibration labels only and writes the selected configuration. `validate:moves` uses promoted runtime defaults unless `--config` is explicitly supplied, and an explicit missing configuration is an error instead of a silent fallback. Sampling validation runs before any clip is scored.

Move evaluation reserves maximum-cardinality same-class matches before reporting cross-class substitutions, then minimizes event-center timing error. This prevents a broad or incorrect detection in a rapid sequence from consuming the only valid neighbor match. Explicit `boundaryExclusions` may remove only source-reviewed partial events at a segment edge; their centers must not contain expected labels, and excluded detections remain visible in diagnostics. Tuning, evaluation, and repeatability apply the same exclusions. `validate:moves -- --diagnostics` also includes matched events, suppressed raw candidates, and unmatched event evidence; diagnostics never modify labels.

See [benchmark results](benchmark-results.md) for current live-replay metrics and the archived whole-clip results.

The controlled gate requires both behind-the-back and between-the-legs to be represented, micro precision and recall of at least 0.95, a `holdout` split, and source IDs disjoint from calibration sources declared in the same assembled manifest. The current consumed two-class replay does not meet the numerical threshold, and shared source IDs independently keep the release gate blocked. A holdout-only manifest cannot prove independence, and a blocked holdout gate exits unsuccessfully. The five-class release gate remains blocked until new independent holdout labels exist for all five moves.

Synthetic tests verify rule mechanics but do not count as accuracy evidence. No 95% claim is warranted by the current results.

### Mixed three-move calibration cohort

The original first-84-second mixed manifest contained 30 crossover, 19 between-the-legs, and 22 behind-the-back CSV intervals. Independent decoded-frame review of all five segments first replaced stale rapid blocks, then a second discrepancy pass removed fixed-timer subdivisions without a separate completed transfer. The ignored adjudicated manifest contains 67 labels: 26 crossover, 22 between-the-legs, and 19 behind-the-back. Two partial end-of-segment intervals are explicitly excluded and reported separately. All clips remain calibration data because tracker, ranker, anatomy, threshold, diagnostics, and label-review choices used this source.

The earlier fixed A/B exports produced 67 TP, 2 FP, and 0 FN, but fresh current-pipeline exports did not reproduce that result. The previous whole-clip run preserved metric-vetoed front-body transfers as crossovers and produces 64 TP, 9 FP, and 3 FN: live-three precision 0.876712, recall 0.955224, and F1 0.914286. This is consumed calibration evidence and the 95% calibration gate currently fails on precision.

Runtime counting remains tied to complete observed transfers rather than fixed timer intervals. All six current rapid-label groups pass the transition-count audit on both replays. The broader full-clip audit still requests review because clip 000 has low usable motion coverage and some run-dependent track transitions lack a one-to-one label anchor; these are retained as diagnostics rather than auto-created labels.

Run `npm run validation:audit-labels -- --manifest <calibration-manifest> --observations-dirs <run-a>,<run-b> --ball-config <tracker-config> --transition-label-tolerance-ms 250` before tuning. The calibration-only audit has two independent checks: dense label groups are compared with confidence-qualified tracked-ball body-center transition counts, and the complete clip is checked with one-to-one transition-to-label matching. A broad label cannot hide several transitions. Low tracking coverage, unmatched labels, and uncovered transition timestamps are reported separately. These are review pointers, not ground truth: the upload annotation panel only seeks to the source frames and never creates, accepts, edits, or deletes a label automatically. Existing labels can be imported from CSV, analysis/sidecar JSON, or a validation manifest selected by clip ID, then exported as a move-label sidecar after manual source-frame review.

For rapid repetitions, set the decoded source FPS (the prepared validation segments are 30 FPS) and use the `-1 frame` / `+1 frame` controls. New marks snap to source-frame boundaries, the current timestamp and frame number remain visible, and each label has a direct review seek. Export is blocked if manual edits overlap, fall outside the clip, use an unsupported move, or reverse an interval. The exported sidecar records the review FPS but still identifies its labels as manual and prediction-independent.

Reviewed sidecars also record the loaded video duration. Apply one or more completed sidecars to a copy of a calibration manifest with `npm run validation:apply-reviewed-labels -- --manifest <source-manifest> --labels <clip-a-sidecar>,<clip-b-sidecar> --output validation/local/manifests/<reviewed-manifest>.json`. The command refuses holdout replacement, duplicate clip reviews, missing provenance, output outside `validation/local`, and overwriting the source manifest. Unreviewed clips are copied unchanged and reviewed clips carry their protocol, FPS, duration, and label count into the revised manifest.

Validation manifests reject duplicate clip IDs, duplicate source/segment pairs, invalid tolerances, unsupported moves, and overlapping or unsorted expected intervals. Before tuning or evaluation, analysis exports are also runtime-validated for schema, clip identity, sample ordering, confidence bounds, and normalized ball coordinates. Type assertions alone are not treated as evidence integrity.

The evaluator reports `liveThreeTotal` separately from global five-class output. Predictions of hesitation or in-and-out do not contaminate the live-three gate, while they remain visible in the global report. Diagnostic mode now evaluates the same post-filtered detector as normal mode instead of bypassing metric depth handling. See [benchmark results](benchmark-results.md) for the latest live-replay results. Calibration cannot substitute for a new untouched labeled recording.

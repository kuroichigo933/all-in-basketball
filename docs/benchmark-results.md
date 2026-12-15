# Benchmark Results

## Live MVP calibration | 2026-12-15

This section supersedes the archived results below. No source-independent holdout was used. Three local Edge runs (A/B/C) regenerated observations for ten calibration clips in color and on grayscale conversions. A fourth run (D) reprocessed all ten color clips with the final ranking and motion tie-break. All C/D exports passed sampling and schema validation. Runs A/B used the previous upload export format; C/D preserve online positions before future gap filling. A allowed up to half a slot of early sampling; B/C/D wait for the target frame within 1 ms or account for late frames. Changes reflect the whole pipeline.

| Visible ball positions (hits) | A baseline | B patch model | C browser | C final ranking replay | D final browser |
|---|---:|---:|---:|---:|---:|
| Original color schedule | 70/78 | 73/78 | 73/78 | 73/78 | 73/78 |
| Extra color checks | 103/154 | 133/154 | 136/154 | 141/154 | 141/154 |
| Original grayscale schedule | 64/78 | 70/78 | 70/78 | 71/78 | Not run |
| Extra grayscale checks | 81/154 | 123/154 | 126/154 | 126/154 | Not run |

Color D: original controlled 52/56, mixed 21/22, combined precision and recall 93.6%. Extra controlled 74/81, mixed 67/73, combined precision and recall 91.6%. Raw and tracked hit counts agree. One absent frame was rejected. All five full occlusions still returned measurements, suggesting distractor risk. Of the 13 extra misses, eight had a candidate within the scoring radius and five had none. Broad pose and conflicting-motion filters lost genuine transfers and were not retained. Replay uses saved proposals; it cannot reproduce changes to future crop or pixel priors after selection changes.

The original schedule overlaps patch training (76 eligible boxes) and ranker training. Additional approximate boxes were marked from offline frame sheets, without using predictions: whole seconds starting at 1s for controlled segments, half seconds starting at 0.5s every second for mixed. Only visible positions with a player were marked. The extra checks informed development but were not training inputs. Both use the same 1.25-radius criterion. Neither these checks nor grayscale conversions are independent validation. The dataset lacks actual black basketballs and sufficient no-ball examples.

| Live replay, final ranking | TP / FP / FN | Precision | Recall | F1 |
|---|---:|---:|---:|---:|
| Mixed color D, first 84s | 60 / 1 / 7 | 98.4% | 89.6% | 93.8% |
| Controlled color D, five calibration segments | 38 / 6 / 17 | 86.4% | 69.1% | 76.8% |
| Mixed grayscale C replay | 57 / 7 / 10 | 89.1% | 85.1% | 87.0% |
| Controlled grayscale C replay | 37 / 7 / 18 | 84.1% | 67.3% | 74.7% |

Mixed color crossover 26/0/0, between-the-legs 20/1/2, behind-the-back 14/0/5 (TP/FP/FN). The original A live-window baseline was 61/12/6 on mixed and 34/13/21 on controlled. Across color sets, extra calls fell from 25 to 7 and correct calls rose from 95 to 98. C final ranking replay scored 60/1/7 mixed and 37/5/18 controlled. The 400 ms settling delay means the final move in a segment may not be shown.

As a separate diagnostic, `--continuous` replays pre-association proposals through a single tracking session across adjacent, reviewed calibration clips. It preserves the supplied labels and boundary exclusions. It does not restore vision-model state across cuts, change the main scores, or affect release gates. On D's 841 samples from the mixed recording it scored 62/2/5 (96.9% precision, 92.5% recall). Two behind-the-back labels were classified as between-the-legs, at 63.0 and 76.6 seconds. The other misses began at 54.5, 66.0 and 69.1 seconds.

Source review needed: `between-legs-01-002` at 12.5–13.4 s and `mixed-moves-01-003` at 6.0–7.0 and 9.1–9.9 s appear to include same-side dribbles in transfer labels. The latter two correspond to 01:06–01:07 and 01:09.1–01:09.9 on the mixed recording. No labels, tolerances or exclusions were changed. Re-review complete runs before revising labels, separately from predictions.

Desktop Edge simulated camera: 88 → 201 → 322 samples at 12 FPS. The script checked portrait and landscape bounds, pause/resume, camera release, and export agreement with counters. This is not measured phone accuracy.

### Reproduce the calibration measurements

The commands below score the browser positions from D. Omit `--diagnostic-labels` to score original labels. Substitute `validation/manifest.json` and remove `--continuous` in the move command for the nonconsecutive controlled set. For final ranking replay on `dec-gray-c` or `dec-color-c`, add `--tracker-config validation/local/dec-runtime.json` for ball scoring or `--ball-config validation/local/dec-runtime.json` for moves. The local configuration contains `{}` to request current defaults. A failed live gate returns exit code 1 even when processing completed successfully.

```powershell
$run = 'validation/local/repeatability/dec-color-d'
$mixed = 'validation/local/manifests/mixed-moves-01-adjudicated-v2.json'
npm run validation:ball -- --manifest validation/manifest.json --additional-manifests $mixed --observation-dirs "$run,$run" --split calibration --diagnostic-labels validation/local/dec-check.json
npm run validate:moves -- --manifest $mixed --observations-dir $run --split calibration --live --continuous --diagnostics
npm run validation:ball-dataset -- --manifest validation/manifest.json --additional-manifests $mixed --output validation/local/ball-dataset/dec-train
python scripts/train-ball-patch.py --dataset validation/local/ball-dataset/dec-train --output validation/local/patch-rebuild.json
```

The patch trainer uses local FFmpeg, NumPy and CPU PyTorch. The browser loads only the JSON parameters. The optional custom TFLite detector remains separate. No video or per-frame clip labels are bundled.

## Archive: prior real move-validation cohort

The remainder of this document refers to earlier versions of the pipeline, not the current camera benchmark.

Two supplied HEVC recordings were converted locally into nine browser-compatible, 20-second-or-shorter 720p30 H.264 segments: four behind-the-back and five between-the-legs. Every complete visible repetition was labeled independently of detector predictions, yielding 125 move intervals after source review. Partial events crossing segment boundaries were excluded.

Segments alternate chronologically between `calibration` and `holdout`. All observation exports passed the 100 ms cadence checks: no skipped sample slots, 100% declared sample coverage, maximum sample gap 100 ms, and maximum decoded-frame offset no greater than 33.333 ms. The original holdout has now been consumed by regression checks and cannot support a future release claim.

The controlled recordings remain consumed regression data. A current-pipeline replay of the four former holdout clips produces:

| Metric | Calibration result |
|---|---:|
| Real segments in complete cohort | 9 |
| Independent move labels | 125 |
| Calibration labels | 55 |
| Holdout labels | 70, consumed regression data |
| Current consumed controlled TP / FP / FN | 65 / 12 / 5 |
| Current consumed controlled precision / recall / F1 | 0.844156 / 0.928571 / 0.884354 |
| Current between-the-legs precision / recall / F1 | 0.948718 / 0.925000 / 0.936709 |
| Current behind-the-back precision / recall / F1 | 0.736842 / 0.933333 / 0.823529 |
| Controlled 95% gate | Fails on current replay; release gate also blocked by source overlap |
| Five-class release gate | Blocked: three classes lack labeled holdout coverage |

The earlier configuration was selected from calibration only, but subsequent implementation work used the original holdout for regression checks. These labels are now explicitly treated as consumed. Future release evidence needs a new independent validation round.

Run the reproducible workflow with:

```bash
npm run validation:prepare -- --input <path> --id <source-id> --move <move-name>
npm run validation:tune -- --manifest validation/manifest.json
npm run validate:moves -- --manifest validation/manifest.json --split calibration
# The current holdout has already been evaluated once; do not tune against it.
```

## Mixed front-camera calibration video (first 84 seconds)

The first 84 seconds of the locally supplied `Video AI Movement Test.mov` were converted to five 8-bit H.264, 720p30, audio-free segments. The cleaned CSV contributes 71 non-overlapping repetitions: 30 crossover, 19 between-the-legs, and 22 behind-the-back. No labeled event crosses a segment boundary. The source, cleaned CSV, segments, manifest, observations, ball sidecars, and tuned configuration remain ignored under `validation/local/` or `validation/observations/`.

This entire source is a **calibration cohort**. Tracker changes and threshold selection used its labels, so none of its segments are valid untouched holdout evidence. A new recording is required for the live three-move release evaluation.

| Metric | Calibration result |
|---|---:|
| Segments / source-reviewed complete-event labels | 5 / 67 |
| Current pose / measured-ball / tracked-ball coverage | 0.916418 / 0.864774 / 0.899600 |
| Promoted in-scope mixed-calibration ball precision / recall / F1 | 0.954545 / 0.954545 / 0.954545 |
| Promoted mixed-calibration ball F1 spread | 0.000000 (passes 0.03 diagnostic) |
| Current live-three TP / FP / FN | 64 / 9 / 3 |
| Current live-three move precision / recall / F1 | 0.876712 / 0.955224 / 0.914286 |
| Current crossover precision / recall / F1 | 0.896552 / 1.000000 / 0.945455 |
| Current between-the-legs precision / recall / F1 | 0.777778 / 0.954545 / 0.857143 |
| Current behind-the-back precision / recall / F1 | 1.000000 / 0.894737 / 0.944444 |
| Live three-move 95% calibration gate | Failed on current regeneration |
| Five-class release gate | Blocked |
| Same-cohort 95% ball calibration target | Passed on both A/B exports |

The final ball-identity slice contains 22 in-scope visible boxes, one absent-ball negative, one full occlusion, and one `out-of-scope/no-player` annotation that retains its decoded-pixel ball box for audit. The live product contract requires one player in view, so that no-player frame is reported separately and is not silently scored as a tracker miss. Both promoted A/B replays produce 21 TP, 1 FP, 1 FN, and 1 TN: precision/recall/F1 are each 0.954545. Candidate-oracle recall is 21/22 (0.954545), and the occluded timestamp matched a measured candidate rather than a prediction.

The final tracker records complete pre-association candidate snapshots and applies a versioned 14-feature pose-relative candidate ranker trained from human calibration boxes. A 25-setting A/B search selected 0.75 ranker influence and a 0.85 immediate-recovery threshold. It rescues high-ranked candidates below the legacy raw-confidence floor and reports ranker-backed tracking confidence without changing raw provenance. The current mixed-source tracked ball F1 is 0.954545 on both exports; its sole occlusion label is measured, not prediction-carried.

The ranker fits 77/77 candidate-covered training frames and repeats 77/77 on the regenerated export, but leave-one-clip-out ranking is only 61/77. The ≥95% result is therefore an explicit same-cohort calibration milestone, not independent accuracy evidence. The next supplied video must remain untouched until this configuration is fixed.

A subsequent six-configuration search applied the same appearance evidence to distant two-frame challenger ranking. Both A/B exports retained challenger appearance weight 0, so this seam remains available for a future learned appearance model but is not promoted as an accuracy gain.

### Fixed-configuration repeatability

Browser exports can now target named ignored directories with `--output-dir`. `validation:repeatability` evaluates at least two distinct directories against one fixed saved move configuration, reports minimum/maximum/mean/spread for ball F1, candidate-oracle recall, and move F1, and fails its diagnostic when ball or move F1 spread exceeds 0.03 by default. This is a reproducibility diagnostic, not a release gate.

With `--tracker-config validation/local/ranker-confidence-a.json`, the current world-landmark export preserves ball precision/recall/F1 0.954545 and produces live-three move F1 0.914286. Across the world-landmark export and the two older appearance A/B exports, the selected runtime thresholds have minimum F1 0.914286 and spread 0.020966. The earlier 0.985294 move result was not reproduced after the current pipeline regeneration and must be treated as historical consumed evidence, not current stability or release evidence.

The original rapid CSV blocks imposed contiguous timer subdivisions. Independent source-frame adjudication removed subdivisions without a separate completed transfer; the detector does not synthesize timer-based repetitions to match a schedule.

Before adjudication, `validation:audit-labels` found five bad rapid blocks and then 21 full-clip review anchors. Independent source inspection now covers all five segments. A second discrepancy review removed fixed-timer subdivisions without a distinct completed transfer, yielding 67 manual labels. All six rapid groups pass on both fixed replays. The full-clip audit still reports run-dependent uncovered transitions, unmatched labels, two boundary anchors, and low usable motion coverage in clip 000; these remain explicit tracker/audit limitations.

The annotation panel supports exact 30 FPS frame stepping and frame-snapped event boundaries. Label exports are rejected until all intervals validate. The current exports additionally validate optional metric world landmarks, and malformed or non-finite world-depth data are rejected before tuning or evaluation.

Ten-FPS decoded review sheets were generated locally and inspected independently of move predictions. The five rapid blocks were replaced in ignored, provenance-bearing sidecars: counts changed from 22 to 17 crossover events, 4 to 3 late between-the-legs events, 6 to 4 early between-the-legs events, 8 to 6 late behind-the-back events, and 8 to 4 final behind-the-back events. The A/B audit now reports exact transition-count agreement for all five revised groups. Broader decoded review then exposed stale sparse CSV intervals and visually real transfers outside inherited labels, so full-clip adjudication remains required.

Reproduce the local workflow with:

```bash
npm run validation:prepare -- --input "validation/local/Video AI Movement Test.mov" --id mixed-moves-01 --move mixed --duration-seconds 84
npm run validation:import-mixed -- --csv validation/local/video-ai-movement-timestamps-clean.csv --source-id mixed-moves-01 --cohort controlled-front-camera-mixed-2026-07 --duration-seconds 84
npm run validation:import-mixed -- --csv validation/local/<new-holdout-labels>.csv --source-id <new-source-id> --cohort controlled-front-camera-holdout --duration-seconds <seconds> --split holdout
npm run validation:assemble -- --calibration validation/local/manifests/mixed-moves-01-adjudicated-v2.json --holdout validation/local/manifests/<new-source-id>.json --output validation/local/manifests/<independent-evaluation>.json
npm run validation:tune -- --manifest validation/local/manifests/mixed-moves-01.json --moves crossover,between-the-legs,behind-the-back --output validation/local/mixed-moves-01-tuned-config.json
npm run validation:tune -- --manifest validation/local/manifests/mixed-moves-01.json --observations-dirs validation/local/repeatability/adaptive-focus-a,validation/local/repeatability/adaptive-focus-b --moves crossover,between-the-legs,behind-the-back --output validation/local/repeat-robust-move-config.json
npm run validation:tune-ball -- --manifest validation/local/manifests/mixed-moves-01.json --observations-dirs validation/local/repeatability/adaptive-focus-a,validation/local/repeatability/adaptive-focus-b --output validation/local/repeat-robust-tuned.json
npm run validate:moves -- --manifest validation/local/manifests/mixed-moves-01.json --split calibration --config validation/local/mixed-moves-01-tuned-config.json
npm run validate:moves -- --manifest validation/local/manifests/mixed-moves-01.json --split calibration --observations-dir validation/local/repeatability/adaptive-focus-b --config validation/local/repeat-robust-move-config.json
npm run validation:ball -- --manifest validation/local/manifests/mixed-moves-01-adjudicated-v2.json --observation-dirs validation/local/repeatability/appearance-a --tracker-config validation/local/ranker-confidence-a.json --split calibration
npm run validation:ball -- --manifest validation/manifest.json --additional-manifests validation/local/manifests/mixed-moves-01.json --observation-dirs validation/local/candidate-training-sources,validation/local/repeatability/adaptive-focus-a --split calibration
npm run validation:tune-ball -- --manifest validation/manifest.json --additional-manifests validation/local/manifests/mixed-moves-01.json --observation-dirs-by-manifest validation/local/candidate-training-sources,validation/local/repeatability/adaptive-focus-a --output validation/local/combined-ball-tracker-tuned.json
npm run validation:tune-ball -- --manifest validation/manifest.json --additional-manifests validation/local/manifests/mixed-moves-01.json --observation-dirs-by-manifest validation/local/candidate-training-sources,validation/local/repeatability/adaptive-focus-a --tune-association --output validation/local/association-tuned-a.json
npm run validation:tune-ball -- --manifest validation/manifest.json --additional-manifests validation/local/manifests/mixed-moves-01.json --observation-dirs-by-manifest validation/local/repeatability/appearance-a,validation/local/repeatability/appearance-b --tune-appearance --output validation/local/appearance-tuned-b.json
npm run validation:tune-ball -- --manifest validation/manifest.json --additional-manifests validation/local/manifests/mixed-moves-01.json --observation-dirs-by-manifest validation/local/repeatability/appearance-a,validation/local/repeatability/appearance-b --tune-dynamics --minimum-move-f1 0.53 --output validation/local/dynamics-balanced-b.json
npm run validation:tune-ball -- --manifest validation/manifest.json --additional-manifests validation/local/manifests/mixed-moves-01.json --observation-dirs-by-manifest validation/local/repeatability/appearance-a,validation/local/repeatability/appearance-b --tune-challenger --minimum-move-f1 0.53 --output validation/local/challenger-balanced-b.json
python scripts/train-ball-candidate-ranker.py --dataset "validation/manifest.json=validation/local/repeatability/appearance-a" --dataset "validation/local/manifests/mixed-moves-01.json=validation/local/repeatability/appearance-a" --output lib/motion/models/calibrated-ball-candidate-ranker-v1.json
npm run validation:tune-ball -- --manifest validation/manifest.json --additional-manifests validation/local/manifests/mixed-moves-01.json --observation-dirs-by-manifest validation/local/repeatability/appearance-a,validation/local/repeatability/appearance-b --tune-ranker --output validation/local/ranker-confidence-b.json
npm run validation:tune -- --manifest validation/local/manifests/mixed-moves-01.json --observations-dirs validation/local/repeatability/appearance-a,validation/local/repeatability/appearance-b --ball-config validation/local/ranker-confidence-a.json --moves crossover,between-the-legs,behind-the-back --output validation/local/ranker-confidence-move-tuned.json
npm run validation:tune -- --manifest validation/local/manifests/mixed-moves-01.json --observations-dirs validation/local/repeatability/appearance-a,validation/local/repeatability/appearance-b --ball-config validation/local/ranker-confidence-a.json --moves crossover,between-the-legs,behind-the-back --output validation/local/ranker-anatomy-move-tuned.json
npm run validation:audit-labels -- --manifest validation/local/manifests/mixed-moves-01.json --observations-dirs validation/local/repeatability/appearance-a,validation/local/repeatability/appearance-b --ball-config validation/local/ranker-confidence-a.json
python scripts/export-validation-observations.py --output-dir validation/local/repeatability/run-a --force mixed-moves-01-000
npm run validation:repeatability -- --manifest validation/local/manifests/mixed-moves-01-adjudicated-v2.json --runs validation/local/repeatability/appearance-a,validation/local/repeatability/appearance-b --tracker-config validation/local/ranker-confidence-a.json
```

## Ball-identity slice

Coverage alone cannot show that the tracker selected the basketball rather than a hand, shorts, knee, foot, or moving shadow. The upload analyzer therefore supports independent tight ball boxes and explicit no-ball labels, and `validation:ball` measures localization in annotated ball radii. Labels live in tracked sidecars under `validation/labels/ball/`, while ignored observations may be regenerated freely. The evaluator fails incomplete protocols unless `--allow-incomplete` is explicitly supplied for diagnostics.

The predeclared representative calibration protocol is fully labeled at 60/60 frames: 56 visible basketball boxes and four full occlusions. Occluded frames are scored separately for temporal prediction persistence and do not enter visible localization or absent-ball confusion counts. No frame in this controlled footage is a true absent-ball negative.

The current default pipeline produced:

| Metric | Representative calibration result |
|---|---:|
| Visible labels localized by promoted replay | 55 / 56 |
| Promoted replay precision / recall / F1 | 0.982143 / 0.982143 / 0.982143 |
| Controlled labels before cross-detector center fusion | 54 / 56 |
| Combined controlled + mixed consumed labels | 76 / 78 (0.974359 precision / recall / F1) |
| Regenerated run-A raw precision / recall / F1 | 0.781818 / 0.767857 / 0.774775 |
| Occlusion track presence | 4 / 4 |
| Occlusion prediction persistence | 0 / 4 |
| Occlusion measured distractor locks | 4 / 4 |
| True absent-ball labels | 0 |

The original browser export concealed wrong-object tracking in 32 of the 56 visible adjudicated frames. Regenerated observations plus the calibrated ranker reduce the controlled errors to 2/56, and cross-detector center fusion reduces that to 1/56 by consolidating overlapping color and motion evidence for the same ball. The mixed source remains at 21/22. The combined 76/78 result is consumed same-cohort calibration data and still lacks black-ball and source-diverse absent-ball coverage.

The calibration labels can now be reproduced as a local YOLO detector package with `validation:ball-dataset`, including multiple calibration manifests without admitting holdout clips. The combined controlled-plus-mixed export contains 76 training-eligible positive frames, two tiny partial positives retained for audit, five excluded full occlusions, and one true absent-ball negative across three source IDs, two players, and two indoor setups. Its collection-readiness report still blocks on 20 total negatives from at least two sources, black-ball coverage, and verified hard-negative footage. It is a pipeline fixture, not a sufficient training or validation dataset, and readiness is deliberately separate from accuracy.

An EfficientDet-Lite2 diagnostic increased learned detections and reached tracked F1 0.428571 and raw F1 0.446429, but its maximum decoded-frame offset was 166.667 ms. The 50 ms cadence gate correctly rejects that export, so Lite2 was not adopted and its scores are not valid tuning evidence.

The older fixed seven-frame visible-ball diagnostic changed as follows and remains archived separately from the representative protocol:

| Metric | Earlier tracker | Current tracker |
|---|---:|---:|
| Tracked identity F1 | 14.3% | 71.4% |
| Current median center error | Not measured | 0.23 ball radii |

This older result is diagnostic history, not a release benchmark. The complete representative protocol improves coverage and now exercises four occlusions, but it still cannot measure false positives when no basketball is present, black balls, different players/backgrounds, or general-environment performance. The generic `sports ball` model detected the basketball only sparsely in the supplied recordings; most tracking evidence still comes from heuristic color/motion candidates.

Run ball identity evaluation with:

```bash
npm run validation:ball -- --manifest validation/manifest.json --split calibration
```

## Live browser diagnostics

The controlled generated-camera smoke test with appearance-aware association ran at 8.1-8.2 analyzed frames per second, reported 98% measured and 99% tracked coverage, and continued advancing and tracking in expanded front-camera view. A later isolated development smoke with the promoted dynamics settings varied from 4.6-5.8 FPS and reported 99% measured and tracked coverage. Both pass the functional expanded-view smoke, but the observed 4.6-8.2 FPS range fails the approximate 10 FPS target. A production-server diagnostic was excluded because missing local Supabase configuration caused middleware failures.

The current runtime removes the same-frame focused retry that could perform two synchronous object-model passes after a primary miss. It now alternates the primary and focused player crops across samples, performs at most one object pass per analyzed frame, skips object inference when no reliable player crop exists, and updates React metrics at 4 FPS independently of inference. The diagnostics display observed FPS, average/slowest inference milliseconds, and primary/focused/skipped pass counts. This is a structural optimization, not a new measured result; the 10 FPS gate remains failed until a representative phone rerun records at least 10 analyzed FPS without loss of ball-identity quality.

These are pipeline and coverage diagnostics only. A track existing in a frame does not prove that it belongs to the basketball. Identity accuracy requires independent ball boxes such as those evaluated above.

## Verification status

The latest batch preserves metric world-landmark export/validation, promotes the repeat-robust real-video thresholds into live defaults, reclassifies metric-vetoed front-body transfers as crossovers, and makes diagnostic evaluation use the same post-filtered detector as normal evaluation. Verification passes 212/212 tests, strict TypeScript, the production build, and a 300-observation/50-event synthetic runtime benchmark in 14.02 ms. All named browser observation exports used in the current report passed schema, identity, ordering, coordinate, world-landmark, and sampling-cadence gates. Synthetic detector runtime and unit fixtures are useful regressions but are not real-video accuracy evidence.

With the final source-adjudicated manifest and fresh world-landmark observations, the current runtime produces TP/FP/FN of 64/9/3. Live-three precision is 0.876712, recall is 0.955224, and F1 is 0.914286, so the same-source calibration gate still fails on precision. Preserving a front-body transfer after the world-depth BTL veto recovers both previously missed crossovers, while setup-return ambiguity and BTL/BTB separation remain. Two source-reviewed partial end-of-segment detections are excluded through validated manifest intervals and still appear in diagnostics.

Latest documented mixed calibration run: 2026-10-21. Results apply only to the controlled frontal-view recording used for calibration; there is no untouched mixed-video holdout.

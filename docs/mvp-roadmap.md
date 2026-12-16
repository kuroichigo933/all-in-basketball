# Live MVP Roadmap

This roadmap is ordered by product risk and validation value. The front-facing live camera remains the primary experience; upload work exists to measure and improve the same core logic.

## Completed foundation

- Front-camera request, live preview, 10 FPS local-inference target, expanded view, pose/ball/trajectory overlays, confidence display, event timestamps, and repetition counts.
- Shared rolling observation history and move detector for live and uploaded video.
- Timestamped camera sampling with one optional verified ball reading between full poses, video-element fallback and per-path diagnostics. Check both paths on phones before release.
- Multi-candidate ball acquisition: pose-centred object-model crop, top-K color and three-frame motion components, body/knee/foot distractor prior, velocity-aware tracking, provenance, and bounded temporary-loss prediction.
- Paced upload sampling with cadence diagnostics and evaluator rejection of unsafe exports.
- Independent move interval annotation plus independent ball-box/no-ball annotation.
- Local preparation of nine real clips, 125 independently labeled two-class repetitions, chronological calibration/holdout isolation, tuning, per-class reporting, and explicit controlled/five-class gates.
- Stance-aware provisional wrist-transfer evidence and live event settling/deduplication.
- Two-frame automatic acquisition/reacquisition, custom MediaPipe detector seam with generic fallback, and learned-detector provenance.
- Versioned ball-label sidecars, 100 ms snapping, import/export, representative schedule navigation, and incomplete-protocol failure.
- A complete predeclared 60-frame calibration protocol with 56 visible boxes and four separately scored full occlusions.
- Two coherent frames for automatic cold acquisition/reacquisition, plus a versioned custom-model artifact verifier.
- Export-time rejection of incomplete cadence and decoded-frame drift above 50 ms, matching evaluator checks.
- Multi-manifest calibration-only YOLO detector export with holdout isolation, duplicate-clip rejection, local-path confinement, provenance, occlusion/scope exclusion, difficult-partial auditing, and an explicit collection-readiness report. Regenerating the combined controlled-plus-mixed package yields 76 eligible positives, two difficult positives, five occlusions, one absent frame, and one audited no-player exclusion across three source IDs, two players, and two indoor setups. Readiness remains blocked by source-diverse negatives, black-ball coverage, and verified hard-negative footage.
- Upload annotation can generate a uniform 20-frame schedule from clip duration alone, before predictions are reviewed, to make new positive and absent-ball collection reproducible.
- Ball-label sidecars carry validated appearance, pseudonymous player, lighting, and hard-negative provenance; detector export rejects conflicts with optional manifest metadata.
- Pre-association candidate snapshots, candidate-oracle evaluation, deterministic tracker replay, a 3,072-configuration acquisition/challenger search, and a focused 60-configuration geometric association search. The earlier stage selected a 0.30 immediate-jump bound before appearance evidence was added.
- Named ignored browser exports and fixed-configuration repeatability diagnostics. On the final mixed slice, 22 visible labels are in live one-player scope, one no-player label is reported separately, and the promoted tracker reaches 0.954545 precision/recall/F1 on both exports. Candidate-oracle recall is 0.954545; the single mixed occlusion is measured rather than prediction-carried.
- Player-gated ball association rejects new measurements without reliable pose evidence while retaining bounded prediction through temporary pose loss. The mixed absent-ball label is now a true negative.
- Adaptive focused detector fallback schedules a tighter dribble-zone crop on the sample after a primary learned-detector miss, bounding object inference to one pass per analyzed frame. No-pose frames skip an object pass that cannot acquire a track, while pixel tracking still advances. Learned-candidate frame coverage reached 0.854438-0.860355 across two mixed runs before this scheduling change. Wrist-depth and leg-corridor evidence raised move F1; evaluation now separates selected-track F1, 0.954545 candidate-oracle recall, occlusion behavior, and explicit scope exclusions.
- Color-neutral appearance evidence now preserves component roundness, fill density, size plausibility, local contrast, and learned-box roundness in candidate snapshots. A focused 12-configuration A/B search selected 0.30 appearance, 0.15 size continuity, and 0.55 candidate quality on both runs, raising combined ball F1 to 0.746835-0.751592.
- A focused 16-configuration dynamics search now supports a minimum move-F1 constraint. Both A/B runs selected full measurement correction and 0.35 velocity correction under a 0.53 move-F1 floor, improving combined ball F1 to 0.772152-0.777070 without reducing aggregate move F1.
- Distant two-frame challenger ranking now accepts color-neutral appearance evidence, with a focused six-setting replay search. Both current A/B calibration exports selected weight 0, so runtime defaults remain unchanged until representative learned appearance evidence demonstrates a repeatable gain.
- A deterministic PyTorch training command produces a versioned, browser-safe 14-feature candidate ranker from human calibration boxes. A 25-setting A/B search selected 0.75 ranker influence and a 0.85 recovery threshold; low-confidence true candidates can bypass the legacy raw-confidence gate. Training and repeat ranking are 77/77, while leave-one-clip-out is only 61/77, so the artifact is explicitly calibration-only.
- Move tuning and evaluation accept `--ball-config`, ensuring thresholds are selected against replayed corrected ball tracks. Current consumed two-class precision/recall/F1 are 0.844156/0.928571/0.884354, while the earlier mixed live-three F1 was 0.914286. Neither move cohort meets the target, and source overlap prevents release evidence regardless.
- Named observation directories can be supplied directly to evaluation with `--observations-dir`; move and tracker tuning accept `--observations-dirs` for repeat-aware calibration without rewriting manifests or weakening local-path confinement.
- A calibration-only label-motion audit compares dense human label counts with tracked-ball body-center transitions independently of move predictions, then performs one-to-one coverage checks over each complete clip. All five mixed-video segments have manual sidecars; all six rapid-label groups pass on both fixed replays. Broader coverage anchors and clip-000 low coverage remain review diagnostics and are never auto-converted into labels.
- Rapid-event adjudication now supports configurable source FPS, exact single-frame stepping, frame-snapped marks, direct label seeks, and export-blocking interval validation. Manifest and observation runtime guards prevent malformed or wrong-clip evidence from entering tuning or evaluation.
- Reviewed move-label sidecars now bind manual protocol, source FPS, and video duration. They can only be applied to calibration clips in a new ignored manifest; source overwrite, holdout replacement, duplicate reviews, and output outside `validation/local` are rejected.
- Explicit source-reviewed boundary exclusions are runtime-validated, cannot contain an expected event center, apply identically to tuning/evaluation/repeatability, and remain visible in diagnostics. The evaluator now uses promoted defaults unless an explicit existing configuration is supplied.
- Release gates are split- and source-aware: calibration cannot pass the controlled or five-class release gates, shared calibration/holdout source IDs block release evaluation, holdout-only manifests cannot prove independence, and blocked holdout checks exit unsuccessfully. `validation:import-mixed -- --split holdout` plus `validation:assemble` creates a source-disjoint combined manifest without changing input assignments.
- Latest regression (EX): 331 TypeScript tests, seven Python training checks, strict type-check, the 300-observation/50-event smoke benchmark and the production build passed. The local runner can capture candidate histories and measure association on fixed camera samples. Compare full passes, verified history, past-only scores and delivered moves in [benchmark results](benchmark-results.md). There is no independent release pass.

## Priority 1 - establish ball identity, not just coverage

1. Add real, predeclared no-ball frames, black and orange balls, varied lighting/players, and hard body/shadow distractors. The first 60-frame orange-ball schedule is complete but has no absent-ball negatives.
2. Evaluate a licensed basketball-specific detector or train/export one for browser inference. Compare it on the fixed labels and a new source-independent video; the earlier 0.954545 calibration F1 came from a same-video candidate ranker.
3. Extend the current color-neutral shape/contrast evidence with basketball-specific texture or learned appearance, without suppressing black balls, held balls, or fast dribbles.
4. Improve measured occlusion entry and reacquisition: the five labeled occlusions are too sparse for a claim. The mixed 62 s occlusion now coasts in all 24 exact samples of the 29-run EQ replay; the original EP camera fallback measured the hip at that instant. Verify new occlusions separately. Nearest-frame matches can pick a visible neighboring frame; use the exact-frame audit as well.
5. Expand repeatability measurement beyond two runs and one controlled recording before treating the current diagnostic pass as general stability evidence.

Acceptance: a sufficiently varied, independently labeled calibration cohort reaches the chosen ball-identity target, including absent-ball negatives. High coverage alone does not satisfy this milestone.

## Priority 2 - preserve the controlled calibration milestone

1. Regenerate observations after each materially improved ball detector while preserving labels and split assignments.
2. Preserve complete source-visible events and remove only source-reviewed fixed-timer subdivisions that do not contain a distinct completed transfer.
3. Preserve metric world landmarks, front-body projection rejection, crossover recovery after a BTL depth veto, crossing-time stance refinement, and the low-confidence BTB floor. DP and DQ paired camera runs both delivered 60/1/7 on the 67 marks (F1 0.9375). The secondary review has only 61 eligible centers, below the 64 hits required. Resolve the seven discrepancies independently before further move tuning. Controlled calibration reached 38/2/17 on AP candidate replay and DY observation replay after retaining the confirmed opening release and checking both directions of profile bounces. Review same-hand subdivisions independently in the controlled clips, too.
4. Do not treat further fitting on these sources as generalization; use the next recording as untouched validation evidence.

Acceptance: controlled and mixed move targets remain unmet; source-independent release acceptance also requires new source-disjoint footage.

## Priority 3 - create the next independent validation round

The first controlled holdout was evaluated once with the saved calibration-selected configuration. It failed with precision 0.705882, recall 0.507042, and F1 0.590164; behind-the-back recall was 0.366667. Do not tune against these results.

After material detector improvements and calibration success, collect a new independent holdout and evaluate it once. Acceptance remains controlled micro precision and recall of at least 0.95.

Prepare the new source with `validation:prepare`, import its prediction-independent CSV using `validation:import-mixed -- --split holdout`, then combine it with the frozen calibration manifest using `validation:assemble`. Assembly refuses split reassignment, duplicate clip identity, shared source IDs, unsafe output paths, and overwriting an input manifest.

## Priority 4 - complete live three-move quality

- Collect and label real crossover footage in addition to between-the-legs and behind-the-back.
- Verify mobile front-camera behavior, sustained inference rate, thermal stability, expanded view, rotation/resizing, permission recovery, and temporary loss handling on representative phones.
- Calibrate confidence presentation so provisional cues are clearly distinct from verified repetitions.

Acceptance: all three live MVP moves have independent real calibration and holdout coverage on supported phones.

## Priority 5 - unblock the five-class release gate

Collect independent calibration and holdout clips for crossover, hesitation, and in-and-out, including negative and confusing near-move examples. Synthetic fixtures or generated videos may form a separately reported cohort but cannot replace real holdout data.

Acceptance: all five move classes have labeled holdout coverage and meet the release criteria. Until then, the five-class gate remains blocked and no global 95% claim may be made.

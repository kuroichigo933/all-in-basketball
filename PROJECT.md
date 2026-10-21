# Live Basketball Move Tracking MVP

## Product boundary

The primary MVP is a front-facing live-camera experience. A user opens `/ai-tracker`, grants camera access, positions one full-body player and one basketball in view, and receives near-real-time move cues. Uploaded video is retained only for annotation, debugging, reproducible tuning, and benchmark evaluation; it is not the product's primary interaction.

The preview stays at the camera's native frame rate while browser inference targets approximately 10 FPS. Move detection uses a rolling four-second observation history, so feedback may appear shortly after a move finishes.

## Current state

- Front camera is requested by default with `facingMode: "user"`; the preview, debug overlay, tracking confidence, move confidence, event time, and repetition count remain available in expanded view.
- Ball acquisition combines a pose-centred object-model crop, top-K orange and color-independent motion components, pose/body distractor priors, temporal candidate fusion, and short-gap prediction. The generic `sports ball` model contributes when it detects the ball, but detections on the supplied footage are sparse.
- Pre-association candidate snapshots retain source, confidence, and apparent scale for deterministic replay. Tiny hand/clothing components are demoted; immediate learned-detector overrides are bounded by track distance, apparent-size continuity participates in normal association, and distant identity challenges require two coherent frames.
- Automatic acquisition and post-loss reacquisition require two coherent frames; explicit tap-to-lock remains immediate. A configurable MediaPipe-compatible basketball TFLite model can replace the generic detector, with automatic fallback and detector provenance.
- Ball provenance distinguishes generic-model, color, motion, and predicted/interpolated points. Coverage therefore does not get presented as identity accuracy.
- New ball measurements are accepted only while a reliable player pose is present. Existing tracks can still predict through the normal short pose-loss window, preventing full-frame background motion from starting a session.
- Live and upload paths share the observation schema, continuity tracker, and move detector. Upload sampling is paced at 100 ms, reports cadence diagnostics, and is rejected by evaluation when gaps or decoded-frame offsets are unsafe.
- Upload annotation keeps human move labels separate from detector output. Ball labels now support tracked sidecars, import/export, 100 ms timestamp snapping, and predeclared schedule navigation, so observation regeneration cannot erase ground truth.
- The validation set contains nine real controlled segments and 125 independently labeled repetitions of behind-the-back and between-the-legs moves. Chronological segments alternate between calibration and holdout.
- Current browser exports retain MediaPipe metric world landmarks separately from normalized image landmarks. The move detector uses world-space controlling-wrist depth, when available, to reject front-body transfers that only project as behind-the-back or between-the-legs; legacy exports remain supported.
- A separate ignored mixed calibration source uses the first 84 seconds of one front-camera video: five source-reviewed segments and 67 manual complete-event labels across crossover, between-the-legs, and behind-the-back. Because it influenced tracker, anatomy, threshold, and discrepancy-review choices, it is not holdout evidence.
- Human labels are audited independently of move predictions. The annotation panel imports validated CSV/JSON/manifest labels, reports label count, observed body-center transitions, tracking coverage, and seek-only group/transition anchors, then exports a reviewed sidecar; it never rewrites a label.

## Measured status

- Latest implementation run: 212/212 tests, strict type-check, a 300-observation/50-event synthetic runtime benchmark in 14.02 ms, and the production build pass. Named browser exports preserve repeatability evidence; all reported runs passed runtime schema, clip-identity, ordering, coordinate, world-landmark, and cadence validation.
- The current world-landmark browser regeneration is consumed development data. On the four controlled regression clips the current runtime produces 65 TP, 12 FP, and 5 FN: precision 0.844156, recall 0.928571, and F1 0.884354. The stale 67/3/3 result is not reproducible with the current pipeline and is no longer used as a milestone. On the mixed three-move source the current runtime produces 64 TP, 9 FP, and 3 FN: precision 0.876712, recall 0.955224, and F1 0.914286. Neither real-video move cohort passes the 95% precision-and-recall target.
- The original two-class holdout is now consumed regression data and shares source IDs with calibration. Future release evidence requires a new source-independent holdout.
- The five-class release gate remains blocked because crossover, hesitation, and in-and-out do not yet have independent labeled holdout coverage.
- Independent decoded-frame discrepancy review covers all five mixed-video segments and retains 67 complete events. Earlier fixed exports reached 67 TP, 2 FP, and 0 FN, but fresh current-pipeline browser regenerations did not reproduce that result. The current 64/9/3 result above supersedes it for implementation status; all of these runs are consumed same-source data, never holdout evidence.
- The final mixed-video ball slice has 22 in-scope visible boxes, one absent label, one occlusion, and one separately reported no-player exclusion. The promoted tracker produces 21 TP, 1 FP, 1 FN, and 1 TN on both A/B exports: precision, recall, and F1 are each 0.954545. Candidate-oracle recall is also 21/22. This clears the requested 95% same-video ball calibration target, but it is calibration-only and is not independent validation evidence.
- Expanded live-camera smoke tests continued inference on their controlled generated feed, but analyzed throughput varied from 4.6-8.2 FPS across isolated development runs. The latest dynamics run reported 99% measured and tracked coverage; an earlier appearance run reported 98% measured and 99% tracked coverage. Coverage measures whether a track exists, not whether it follows the correct object, and the 10 FPS performance target remains failed.
- Learned ball inference is bounded to one object-model pass per analyzed frame. A primary miss schedules the tighter dribble-zone crop for the next sample; frames without a reliable player crop skip the object pass because they cannot acquire a track. The UI reports average/slowest latency and pass counts at an independent 4 FPS update cadence. A new phone run is still required to replace the historical 4.6-8.2 FPS measurement. On the final mixed slice, candidates reach 0.954545 oracle recall. Behind-the-back generalization, source diversity, phone throughput, and a new independent holdout remain release blockers.

The only current 95% result is the 0.954545 same-video ball-localization calibration slice. Current three-move event detection is below 95%. No holdout or global 95% claim is supported; the next source-independent video is required to measure generalization, including black-ball behavior.

## Commands

```bash
npm run dev
npm run typecheck
npm test
npm run benchmark
npm run validation:prepare -- --input <path> --id <source-id> --move <move-name>
npm run validation:import-mixed -- --csv <path> --source-id <source-id> --duration-seconds <seconds> --split calibration|holdout
npm run validation:assemble -- --calibration <calibration-manifest> --holdout <holdout-manifest> --output validation/local/manifests/<evaluation>.json
npm run validation:tune -- --manifest validation/manifest.json
npm run validation:tune -- --manifest <manifest> --observations-dirs <run-a>,<run-b>
npm run validation:tune-ball -- --manifest <manifest> --observations-dirs <run-a>,<run-b>
npm run validation:repeatability -- --manifest <manifest> --runs <run-a>,<run-b> --tracker-config <tracker-config> [--config <move-config>]
npm run validation:audit-labels -- --manifest <calibration-manifest> --observations-dirs <run-a>,<run-b> --ball-config <tracker-config> --transition-label-tolerance-ms 250
npm run validation:apply-reviewed-labels -- --manifest <calibration-manifest> --labels <sidecar-a>,<sidecar-b> --output validation/local/manifests/<reviewed>.json
npm run validate:moves -- --manifest validation/manifest.json --split calibration
npm run validate:moves -- --manifest <manifest> --split calibration --diagnostics
npm run validation:ball -- --manifest <manifest> --observation-dirs <run> --tracker-config <tracker-config> --split calibration
npm run validation:ball-dataset -- --manifest validation/manifest.json --split calibration
npm run validation:ball-dataset -- --manifest validation/manifest.json --additional-manifests <other-calibration-manifest> --output validation/local/ball-dataset/<name>
npm run build
```

Source recordings, prepared segments, observations, labels, and tuning outputs remain local under ignored `validation/local/` or other ignored validation paths. MediaPipe model assets are downloaded on first use; camera/video pixels are processed in the browser by the current implementation.

# Live Basketball Move Tracking MVP

## Product boundary

The primary MVP is a front-facing live-camera experience. A user opens `/ai-tracker`, grants camera access, positions one full-body player and one basketball in view, and receives near-real-time move cues. Uploaded video is retained only for annotation, debugging, reproducible tuning, and benchmark evaluation; it is not the product's primary interaction.

The preview stays at the camera's native frame rate while browser inference targets 10–15 FPS. Move detection uses a rolling four-second observation history, so feedback may appear shortly after a move finishes.

## Current state

- Front camera is requested by default with `facingMode: "user"`; the preview, debug overlay, tracking confidence, move confidence, event time, and repetition count remain available in expanded view.
- Ball acquisition combines a pose-centred object-model crop, a compact grayscale image classifier, a per-session appearance reference from object-model sightings or a checked manual correction, top-K warm color and color-independent motion components, pose/body distractor priors, cross-detector center fusion, temporal association, and short-gap prediction. The generic `sports ball` model contributes when it detects the ball, but detections on the supplied footage are sparse.
- Benchmark exports retain pre-association candidate snapshots for tracker replay. Live exports retain observations and delivered moves. The local validation runner can also opt into candidate snapshots for fixed-frame association replay. Strong identity scores can override the normal distance gate, so isolated false locks remain possible.
- Automatic acquisition and post-loss reacquisition require two coherent frames; an optional tap seeds the position immediately. A compact circular match at the tapped point can also initialize a temporary appearance reference. The tap is not a measured frame. A configurable MediaPipe-compatible basketball TFLite model can replace the generic detector, with automatic fallback and detector provenance.
- Ball provenance distinguishes generic-model, color, motion, and predicted/interpolated points. Coverage therefore does not get presented as identity accuracy.
- New ball measurements are accepted only while a reliable player pose is present. Existing tracks can still predict through the normal short pose-loss window, preventing full-frame background motion from starting a session.
- Live and upload paths share the observation schema, continuity tracker, and move detector. Upload sampling is paced at 100 ms, reports cadence diagnostics, and is rejected by evaluation when gaps or decoded-frame offsets are unsafe.
- Upload annotation keeps human move labels separate from detector output. Ball labels now support tracked sidecars, import/export, 100 ms timestamp snapping, and predeclared schedule navigation, so observation regeneration cannot erase ground truth.
- The validation set contains nine real controlled segments and 125 independently labeled repetitions of behind-the-back and between-the-legs moves. Chronological segments alternate between calibration and holdout.
- Current browser exports retain MediaPipe metric world landmarks separately from normalized image landmarks. The move detector uses world-space controlling-wrist depth, when available, to reject front-body transfers that only project as behind-the-back or between-the-legs; legacy exports remain supported.
- A separate ignored mixed calibration source uses the first 84 seconds of one front-camera video: five source-reviewed segments and 67 manual complete-event labels across crossover, between-the-legs, and behind-the-back. Because it influenced tracker, anatomy, threshold, and discrepancy-review choices, it is not holdout evidence.
- Human labels are audited independently of move predictions. The annotation panel imports validated CSV/JSON/manifest labels, reports label count, observed body-center transitions, tracking coverage, and seek-only group/transition anchors, then exports a reviewed sidecar; it never rewrites a label.

## Measured status (2026-12-16)

- Latest simulated front-camera runs (FM, FN), original color, first 84 seconds: **95/95 verified ball measurements in each** at 15 FPS. Full passes alone: 89/95 and 82/95. Both delivered 60 correct, 1 extra, 7 missed against the 67 marks (98.4% precision, 89.6% recall). The 95% target requires 64/67 correct. This is one desktop calibration recording, not a physical phone, black-ball or holdout test.
- Exact-frame marker alignment: 24/26 and 68/72 manually sampled ticks. Resting-ball acquisition improved; prior same-hand bounces and brief knee locks no longer create the two errors seen on FM hard replay. That hard camera run delivered just 81/95 measured positions and 59/3/8 moves before the replay fix. Reduced-rate variants still fail. 349 TypeScript tests, nine Python tests, type-check, benchmark and production build passed. See [benchmark results](docs/benchmark-results.md).
- Milestone: stable live ball tracking and three-class handoff detection. Timestamped sampling, the video fallback and measured-release checks are implemented. The current task is resolving seven disputed mixed-source labels without tuning duplicate calls. On the workstation, open `validation/local/review-switches.html`, mark switches, same-hand bounces or unclear views, finish all seven windows, and save the notes beside the page. The optional `validation:camera --review-notes` input reports agreement only; it never changes the manifest or score. All seven windows decoded and an unclear-only test export round-tripped through the evaluator.
- Color replay against the 67 existing mixed labels: 58 correct, 1 extra, 9 missed with 20-second resets. Continuous replay: 60 correct, 1 extra, 7 missed (98.4% precision, 89.6% recall). Five separate controlled calibration segments: 38 correct, 2 extra and 17 missed on DY replay after confirming the opening release and profile bounces in both directions. Counting same-hand bounces as transfers or changing the labels would distort this comparison. No release gate passed.
- Color ball localization rose from 73/78 to 76/78 (97.4%) original visible positions and from 141/154 to 153/154 (99.4%) additional checks on ten paced calibration clips. Replaying those proposals with the updated fusion scored 77/78 (98.7%) and 154/154. These are calibration measurements, not a phone accuracy claim. Grayscale still trails color and is not a black-ball test. See the camera diagnostic in [benchmark results](docs/benchmark-results.md).
- Timestamped camera sampling eliminated duplicate full/preview frames on desktop Edge. The production build with simulated front-camera input localized 95/95 visible checks on BD (15.0 FPS) and 95/95 and 91/95 on two CPU-throttled repeats (14.8 and 14.7 FPS). With later frames disallowed the scores were 94/95, 90/95 and 90/95. All three delivered 60/1/7 against the original marks. The rejected prefetch trial and early video fallback were below target. The current callback fallback requests the next frame before inference starts. The 62-handoff secondary review is diagnostic only. This does not establish phone or black-ball performance.
- Next: resolve disputed same-side dribble labels, improve occlusion handling and verify against real black-ball and no-ball footage. The former holdout shares source IDs with calibration and has been consumed. A new source-disjoint holdout is needed. See [benchmark results](docs/benchmark-results.md) for protocols and commands.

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

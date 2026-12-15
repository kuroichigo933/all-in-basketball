# Live Basketball Move Tracking MVP

## Product boundary

The primary MVP is a front-facing live-camera experience. A user opens `/ai-tracker`, grants camera access, positions one full-body player and one basketball in view, and receives near-real-time move cues. Uploaded video is retained only for annotation, debugging, reproducible tuning, and benchmark evaluation; it is not the product's primary interaction.

The preview stays at the camera's native frame rate while browser inference targets approximately 10 FPS. Move detection uses a rolling four-second observation history, so feedback may appear shortly after a move finishes.

## Current state

- Front camera is requested by default with `facingMode: "user"`; the preview, debug overlay, tracking confidence, move confidence, event time, and repetition count remain available in expanded view.
- Ball acquisition combines a pose-centred object-model crop, a compact grayscale image classifier, top-K warm color and color-independent motion components, pose/body distractor priors, cross-detector center fusion, temporal association, and short-gap prediction. The generic `sports ball` model contributes when it detects the ball, but detections on the supplied footage are sparse.
- Benchmark exports retain pre-association candidate snapshots for tracker replay. Live exports retain observations and delivered moves. Strong identity scores can override the normal distance gate, so isolated false locks remain possible.
- Automatic acquisition and post-loss reacquisition require two coherent frames; explicit tap-to-lock remains immediate. A configurable MediaPipe-compatible basketball TFLite model can replace the generic detector, with automatic fallback and detector provenance.
- Ball provenance distinguishes generic-model, color, motion, and predicted/interpolated points. Coverage therefore does not get presented as identity accuracy.
- New ball measurements are accepted only while a reliable player pose is present. Existing tracks can still predict through the normal short pose-loss window, preventing full-frame background motion from starting a session.
- Live and upload paths share the observation schema, continuity tracker, and move detector. Upload sampling is paced at 100 ms, reports cadence diagnostics, and is rejected by evaluation when gaps or decoded-frame offsets are unsafe.
- Upload annotation keeps human move labels separate from detector output. Ball labels now support tracked sidecars, import/export, 100 ms timestamp snapping, and predeclared schedule navigation, so observation regeneration cannot erase ground truth.
- The validation set contains nine real controlled segments and 125 independently labeled repetitions of behind-the-back and between-the-legs moves. Chronological segments alternate between calibration and holdout.
- Current browser exports retain MediaPipe metric world landmarks separately from normalized image landmarks. The move detector uses world-space controlling-wrist depth, when available, to reject front-body transfers that only project as behind-the-back or between-the-legs; legacy exports remain supported.
- A separate ignored mixed calibration source uses the first 84 seconds of one front-camera video: five source-reviewed segments and 67 manual complete-event labels across crossover, between-the-legs, and behind-the-back. Because it influenced tracker, anatomy, threshold, and discrepancy-review choices, it is not holdout evidence.
- Human labels are audited independently of move predictions. The annotation panel imports validated CSV/JSON/manifest labels, reports label count, observed body-center transitions, tracking coverage, and seek-only group/transition anchors, then exports a reviewed sidecar; it never rewrites a label.

## Measured status (2026-12-15)

- Color live replay of the first 84 seconds of the timestamped mixed recording: 60 correct, 1 extra and 7 missed (98.4% precision, 89.6% recall). An additional continuous replay without resetting between segments produced 62 correct, 2 extra and 5 missed. The five controlled calibration segments scored 38 correct, 6 extra and 17 missed. No release gate passed.
- Ball localization on ten calibration clips: 73/78 original visible positions (93.6%). On 154 additional manually reviewed positions, the final browser run localized 141 (91.6%), up from 103 (66.9%). Grayscale replay reached 126/154. Training and calibration use the same source videos. Grayscale is not a real black-ball test.
- Desktop Edge with a recorded camera input sustained 12 analyzed FPS through fullscreen, resize and pause/resume. This does not establish performance on a phone.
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

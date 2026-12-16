# Known Issues

## Ball identity is the main blocker

- The generic EfficientDet `sports ball` class detects the basketball only sparsely in the supplied recordings, especially when the ball is small, blurred, black, or occluded. A validated basketball-specific model is still needed for reliable identity.
- Top-K orange and color-independent motion candidates improve recall, but heuristics can still attach to hands, shorts, knees, shoes, shadows, or unrelated moving objects. Pose/body priors demote common distractors; they do not prove object identity.
- Online prediction bridges about 500 ms of loss. It can preserve the wrong identity after an incorrect association, so tracked coverage may remain high while localization is wrong.
- Two-frame automatic acquisition blocks one-frame distractors but cannot reject a stable body/shadow blob that remains coherent across frames. It also adds about 100 ms of automatic startup/recovery latency.
- A custom basketball detector can now be configured and its artifact contract can be verified, but no trained, licensed, representative artifact is included yet. Passing the verifier does not establish MediaPipe graph compatibility or accuracy, so the system continues to use the sparse generic detector by default.
- Tap-to-lock gives the tracker an initial point but does not create a persistent visual template. It is an acquisition aid, not a guarantee.
- The mixed calibration schedule contains 22 in-scope visible boxes, one absent frame, one occlusion and one no-player exclusion. The local grayscale patch model is a cue, not a validated standalone detector. No actual black basketball has been evaluated.
- Desaturated camera runs in the EN, EP and EQ series ranged from 89 to 92/95 in verified history, and 86–89/95 without later frames. Replaying preselected proposals can measure association changes but cannot reproduce new crops, marker search regions or browser timing. The full passes alone were below threshold. Small or partly hidden disks still attract false hand and leg readings. All five labeled occlusions produced measurements in CH at 10 Hz. Replaying the CL controlled and CH mixed proposals with CS reduced this to three, but an older grayscale replay still had five. Grayscale is not a substitute for a black basketball in color footage.
- A larger generic EfficientDet-Lite2 diagnostic was rejected because decoded frames drifted by as much as 166.667 ms against the 50 ms validation limit. Its slight localization change is not valid tuning evidence and it is not the default.
- Regenerating the combined calibration detector export yields 76 training-eligible positives, two difficult positives, one absent frame, five excluded occlusions, and one excluded no-player annotation across three source IDs, two players, and two indoor setups. It still lacks black-ball coverage, source-diverse negatives, and verified hard-negative footage, so it remains far too small and homogeneous for a production detector.
- All five occlusions on the AP color calibration run were predictions, but the AA grayscale run accepted measurements at all five. Rejecting all weak frames also discarded real partially visible balls. Coverage and high confidence do not prove identity.
- The original sparse labels overlap training. See [benchmark results](benchmark-results.md) for additional uniformly sampled local frame checks and the effect on the two color cohorts.

## Independent move accuracy is unverified

- The live replay misses behind-the-back and between-the-legs repetitions, especially side views and partially visible transfers. Some rapid annotations appear to count same-side dribbles. Review these against source frames before any further tuning. No labels were changed.
- The current holdout has already served its one evaluation. Further tuning must not use it; a materially changed detector needs a new independently collected validation round.
- Between-the-legs and behind-the-back are difficult to separate from one frontal 2D view. The provisional stance-aware transfer cue uses knee spread, but the ball itself has no depth estimate.
- Incorrect ball identity directly corrupts temporal move features. Further threshold tuning cannot compensate for a tracker following the player's body instead of the ball.
- Crossover, hesitation, and in-and-out lack independent labeled holdout clips. The five-class release gate is blocked regardless of synthetic-test performance.
- Previously reported scores used whole-clip predictions. Live replay now counts only the settled repetitions shown on screen. An event near a clip boundary may not settle in time.
- The original rapid CSV blocks used contiguous timer subdivisions. Source-frame review removed subdivisions without a separate completed transfer and retained the corrections in ignored, provenance-bearing sidecars.
- Desktop Edge with a simulated camera is not a mobile performance test. Orientation, pause/resume, expanded view, and counters are tested by scripts/test-live-camera.py. Phone throughput and thermal stability still need verification.
- Generic-model candidate confidence and location vary across browser regenerations. Replaying a fixed export cannot measure this variation.
- Public basketball datasets reviewed so far do not replace the required front-camera holdout. SpaceJam provides short single-player action clips but its footage access and applicable clip license still need verification; FineBasketball covers relevant dribble classes but no suitable licensed download was confirmed; BasketHAR is Apache-2.0 and includes synchronized video but uses coarser activity classes; BARD and PL-NBA are broadcast-game datasets rather than the one-player frontal setup. Any usable public footage must remain a separately sourced cohort with preserved licensing and may not be relabeled as independent evidence after tuning.

## Browser and data limitations

- MediaPipe model assets require network access on first load. WebAssembly/WebGL and GPU delegate support vary by browser/device; CPU fallback may be substantially slower.
- Browser camera access requires a secure context on a phone (HTTPS, except for browser-defined localhost exceptions) and user permission. `facingMode: "user"` is a preference; device/browser camera selection behavior can vary.
- Preview frame rate and inference rate are independent. Full analysis targets about 15 FPS with a 10 FPS runtime floor. The track reader and the new video-frame callback fallback both avoided duplicate full/marker pixels in desktop Edge color runs. The last-resort display-refresh loop can still reuse frames. Representative phone performance remains unverified.
- Paced upload analysis is deliberately slower than simple playback because every target slot waits for a decoded frame and inference. A 20-second clip has taken roughly 40 seconds on the development machine.
- Upload evaluation rejects missing slots, large gaps, and excessive decoded-frame offsets. This favors reliable benchmarks over fastest processing.
- Current real recordings are one controlled frontal-view cohort. They do not cover varied lighting, camera angle, clothing, backgrounds, multiple players, prolonged occlusion, or no-ball negatives.
- The authenticated `/ai-tracker` route requires configured Supabase credentials; there is no anonymous local demo route.
- `npm install` reports dependency advisories, including the pinned Next.js version. A framework/dependency upgrade needs a separate compatibility and security pass.

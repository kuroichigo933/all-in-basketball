# Known Issues

## Ball identity is the main blocker

- The generic EfficientDet `sports ball` class detects the basketball only sparsely in the supplied recordings, especially when the ball is small, blurred, black, or occluded. A validated basketball-specific model is still needed for reliable identity.
- Top-K orange and color-independent motion candidates improve recall, but heuristics can still attach to hands, shorts, knees, shoes, shadows, or unrelated moving objects. Pose/body priors demote common distractors; they do not prove object identity.
- Online prediction bridges about 500 ms of loss. It can preserve the wrong identity after an incorrect association, so tracked coverage may remain high while localization is wrong.
- Two-frame automatic acquisition blocks one-frame distractors but cannot reject a stable body/shadow blob that remains coherent across frames. It also adds about 100 ms of automatic startup/recovery latency.
- A custom basketball detector can now be configured and its artifact contract can be verified, but no trained, licensed, representative artifact is included yet. Passing the verifier does not establish MediaPipe graph compatibility or accuracy, so the system continues to use the sparse generic detector by default.
- Tap-to-lock gives the tracker an initial point but does not create a persistent visual template. It is an acquisition aid, not a guarantee.
- The final mixed schedule contains 22 in-scope visible boxes, one absent frame, one occlusion, and one separately reported no-player exclusion. The calibration ranker localizes 21/22 visible boxes on both A/B exports, but it was trained on this source. It has no black-ball footage and only one absent-ball negative.
- A larger generic EfficientDet-Lite2 diagnostic was rejected because decoded frames drifted by as much as 166.667 ms against the 50 ms validation limit. Its slight localization change is not valid tuning evidence and it is not the default.
- Regenerating the combined calibration detector export yields 76 training-eligible positives, two difficult positives, one absent frame, five excluded occlusions, and one excluded no-player annotation across three source IDs, two players, and two indoor setups. It still lacks black-ball coverage, source-diverse negatives, and verified hard-negative footage, so it remains far too small and homogeneous for a production detector.
- The promoted mixed calibration report reaches 0.954545 precision/recall/F1 on both exports; candidate-oracle recall is also 0.954545. Historical leave-one-clip-out candidate ranking was only 61/77, so the result is an intentionally overfit calibration milestone, not evidence of new-player, black-ball, or new-environment accuracy.
- Adaptive focused inference raises learned-candidate frame coverage to 0.854438-0.860355 and improves move output, but it does not fix the selected ball-identity spread. It adds a second model call only after a primary miss; sustained live-device inference and thermal behavior still require phone testing.
- The calibrated ranker uses candidate confidence, source, size, appearance, position, and pose-relative distances. It can rescue low-confidence true candidates and correct body locks, but a representative basketball-specific detector and substantially denser positive, negative, blur, black-ball, and occlusion labels are still required.

## Independent move accuracy is below the release gate

- The current world-landmark regeneration reaches consumed controlled precision 0.844156 and recall 0.928571; the earlier 0.957143 result is not reproducible with the current pipeline. Mixed live-three precision is 0.876712 and recall is 0.955224, so precision remains below target. Calibration and regression sources overlap, and new release evidence still needs another source.
- The current holdout has already served its one evaluation. Further tuning must not use it; a materially changed detector needs a new independently collected validation round.
- Between-the-legs and behind-the-back are difficult to separate from one frontal 2D view. The provisional stance-aware transfer cue uses knee spread, but the ball itself has no depth estimate.
- Incorrect ball identity directly corrupts temporal move features. Further threshold tuning cannot compensate for a tracker following the player's body instead of the ball.
- Crossover, hesitation, and in-and-out lack independent labeled holdout clips. The five-class release gate is blocked regardless of synthetic-test performance.
- The fully adjudicated mixed calibration source previously reached live-three F1 0.985294 on two fixed exports, but the fresh current-pipeline regeneration reaches 0.914286. MediaPipe candidate variation and setup-return ambiguity therefore invalidate the older figure as a current stability claim. No release gate is unblocked.
- The original rapid CSV blocks used contiguous timer subdivisions. Source-frame review removed subdivisions without a separate completed transfer and retained the corrections in ignored, provenance-bearing sidecars.
- Isolated development live smokes varied from 4.6-8.2 analyzed FPS versus the approximate 10 FPS target. Expanded-view inference continued, with 98-99% measured and 99% tracked coverage on the generated feed, but coverage is not ball-identity accuracy.
- Generic-model candidate confidence and location can vary across browser regenerations. The two final fixed replays have zero ball- and move-F1 spread under the same promoted tracker configuration, but more runs and more varied sources are needed before treating stability as established.
- Public basketball datasets reviewed so far do not replace the required front-camera holdout. SpaceJam provides short single-player action clips but its footage access and applicable clip license still need verification; FineBasketball covers relevant dribble classes but no suitable licensed download was confirmed; BasketHAR is Apache-2.0 and includes synchronized video but uses coarser activity classes; BARD and PL-NBA are broadcast-game datasets rather than the one-player frontal setup. Any usable public footage must remain a separately sourced cohort with preserved licensing and may not be relabeled as independent evidence after tuning.

## Browser and data limitations

- MediaPipe model assets require network access on first load. WebAssembly/WebGL and GPU delegate support vary by browser/device; CPU fallback may be substantially slower.
- Browser camera access requires a secure context on a phone (HTTPS, except for browser-defined localhost exceptions) and user permission. `facingMode: "user"` is a preference; device/browser camera selection behavior can vary.
- Preview frame rate and inference rate are independent. The preview can remain smooth while analyzed frames run near the 10 FPS target.
- Paced upload analysis is deliberately slower than simple playback because every target slot waits for a decoded frame and inference. A 20-second clip has taken roughly 40 seconds on the development machine.
- Upload evaluation rejects missing slots, large gaps, and excessive decoded-frame offsets. This favors reliable benchmarks over fastest processing.
- Current real recordings are one controlled frontal-view cohort. They do not cover varied lighting, camera angle, clothing, backgrounds, multiple players, prolonged occlusion, or no-ball negatives.
- The authenticated `/ai-tracker` route requires configured Supabase credentials; there is no anonymous local demo route.
- `npm install` reports dependency advisories, including the pinned Next.js version. A framework/dependency upgrade needs a separate compatibility and security pass.

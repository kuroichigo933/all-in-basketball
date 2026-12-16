# Benchmark Results

## Front camera and calibration update | 2026-12-15

**The 95% release target is not met.** All measurements below use development data. We kept the CSV, adjudicated 67-event manifest, controlled labels, boundary exclusions and evaluation tolerance unchanged.

### Timestamped camera replay

The camera script runs the same 84 seconds in Edge as a 30 Hz webcam. These are repeated development runs, not independent recordings. Full and verified columns count visible checks from the original 22 and supplemental 73 labels with the existing nearest-frame rule (60 ms, 1.25 radii). Verified adds only readings confirmed by the next pose. Exact includes only labels sampled on the actual frame. Reuse counts preview attempts that share pixels with full passes.

| Run | FPS | Reuse | Full | Verified | Exact verified | Delivered TP/FP/FN |
|---|---:|---:|---:|---:|---:|---:|
| AW, CPU-only trial | 9.3 | 49 | 66/95 | 74/95 | 41/41 | 60/1/7 |
| AX, GPU video snapshots | 14.2 | 308 | 84/95 | 92/95 | 75/75 | 60/1/7 |
| AY, camera timestamps | 15.0 | 0 | 86/95 | 95/95 | 94/94 | 60/1/7 |
| AZ, 2× CPU slowdown | 14.2 | 0 | 83/95 | 89/95 | 78/78 | 60/1/7 |
| BA, forced video fallback | 14.3 | 300 | 89/95 | 89/95 | 76/76 | 60/1/7 |
| BB, fast local match, 2× slowdown | 14.3 | 0 | 86/95 | 91/95 | 80/81 | 60/1/7 |
| BC, four-frame queue trial, 2× slowdown | 14.3 | 0 | 85/95 | 90/95 | 82/82 | 59/2/8 |
| BD, production | 15.0 | 0 | 82/95 | 95/95 | 93/93 | 60/1/7 |
| BE, production, 2× slowdown | 14.8 | 0 | 90/95 | 95/95 | 82/82 | 60/1/7 |
| BF, prefetch trial, 2× slowdown | 14.7 | 0 | 85/95 | 90/95 | 83/84 | 60/1/7 |
| BG, production repeat, 2× slowdown | 14.7 | 0 | 83/95 | 91/95 | 81/82 | 60/1/7 |
| BS, patch travel guard | 15.0 | 0 | 84/95 | 95/95 | 93/93 | 60/1/7 |
| BS grayscale, no marker updates | 15.0 | 0 | 77/95 | — | — | 60/1/7 |
| BT, local marker fallback | 15.0 | 0 | 81/95 | 94/95 | 93/94 | 60/1/7 |
| BT grayscale | 15.0 | 0 | 71/95 | 77/95 | 69/81 | 61/2/6 |
| BV grayscale, dense transfer checks | 14.9 | 0 | 71/95 | 76/95 | 64/70 | 60/4/7 |
| BZ, production color, patch excursion and weak-marker checks | 15.0 | 0 | 81/95 | 95/95 | 92/92 | 60/1/7 |
| CH, production color | 15.0 | 0 | 82/95 | 95/95 | 94/94 | 60/1/7 |
| CH grayscale, temporal patches | 14.9 | 0 | 85/95 | 88/95 | 83/88 | 60/1/7 |
| CL grayscale, minimum reference size and stance-aware reach | 14.9 | 0 | 77/95 | 88/95 | 81/84 | 60/1/7 |
| CS grayscale, motion and reception checks | 14.9 | 0 | 81/95 | 90/95 | 85/89 | 60/1/7 |
| CS color, same build | 15.0 | 0 | 82/95 | 95/95 | 93/93 | 60/1/7 |
| CV grayscale, first stationary cue | 14.9 | 0 | 81/95 | 88/95 | 85/89 | 60/1/7 |
| CW grayscale, paired weak boxes | 14.9 | 0 | 78/95 | 90/95 | 81/83 | 60/2/7 |
| CW color | 15.0 | 0 | 87/95 | 94/95 | 93/94 | 60/1/7 |
| DB grayscale, shrinking box and isolated motion checks | 14.9 | 0 | 80/95 | 90/95 | 84/87 | 60/1/7 |
| DB color | 15.0 | 0 | 89/95 | 94/95 | 94/95 | 60/1/7 |
| DD grayscale, local candidate export | 14.9 | 0 | 80/95 | 89/95 | 83/86 | 60/0/7 |
| DD color | 15.0 | 0 | 83/95 | 95/95 | 92/92 | 60/1/7 |
| DK grayscale, motion association | 15.0 | 0 | 80/95 | 92/95 | 84/85 | 60/1/7 |
| DK color | 15.0 | 0 | 85/95 | 94/95 | 91/92 | 60/1/7 |
| DM grayscale, weak box handling | 14.9 | 0 | 84/95 | 91/95 | 85/86 | 60/1/7 |
| DM color, default export | 15.0 | 0 | 83/95 | 95/95 | 94/94 | 60/1/7 |
| DP grayscale, motion fragment tie-break | 14.9 | 0 | 83/95 | 91/95 | 82/82 | 60/1/7 |
| DP color | 15.0 | 0 | 82/95 | 95/95 | 94/94 | 60/1/7 |
| DQ grayscale, two-frame acquisition | 14.9 | 0 | 87/95 | 90/95 | 85/89 | 60/1/7 |
| DQ color | 15.0 | 0 | 80/95 | 95/95 | 94/94 | 60/1/7 |
| DR grayscale, lateral patch correction | 14.9 | 0 | 87/95 | 89/95 | 81/84 | 60/2/7 |
| DR color | 15.0 | 0 | 82/95 | 95/95 | 93/93 | 60/1/7 |
| DR color, forced video fallback | 15.0 | 334 | 86/95 | 91/95 | 78/79 | 60/1/7 |
| DS grayscale, radial-pair guard | 14.9 | 0 | 88/95 | 89/95 | 86/90 | 60/1/7 |
| DS color, video callback trial | 14.3 | 0 | 87/95 | 88/95 | 51/51 | 60/1/7 |
| DT color, video callback before inference | 15.0 | 0 | 83/95 | 95/95 | 83/83 | 60/1/7 |
| DT grayscale, same fallback | 14.9 | 1 | 83/95 | 89/95 | 83/86 | 60/1/7 |
| DX grayscale, rebound motion | 14.9 | 0 | 83/95 | 90/95 | 86/89 | 60/1/7 |
| DX color | 15.0 | 0 | 81/95 | 95/95 | 94/94 | 60/1/7 |
| DX grayscale, callback fallback | 14.9 | 0 | 84/95 | 90/95 | 80/83 | 60/1/7 |
| EB grayscale, resting ball | 14.9 | 0 | 78/95 | 91/95 | 83/84 | 60/1/7 |
| EB color | 15.0 | 0 | 82/95 | 95/95 | 94/94 | 60/1/7 |
| EB grayscale, callback fallback | 14.8 | 0 | 86/95 | 91/95 | 84/84 | 60/1/7 |
| EE grayscale, speed check | 14.9 | 0 | 81/95 | 91/95 | 86/87 | 60/1/7 |
| EE color | 15.0 | 0 | 84/95 | 95/95 | 94/94 | 60/1/7 |
| EK grayscale, occlusion check | 14.9 | 0 | 80/95 | 90/95 | 84/85 | 60/1/7 |
| EK color | 15.0 | 0 | 82/95 | 95/95 | 93/93 | 60/1/7 |
| EN grayscale, two-hand hold | 14.9 | 0 | 82/95 | 91/95 | 81/82 | 60/1/7 |
| EN color | 15.0 | 0 | 83/95 | 95/95 | 93/93 | 60/1/7 |
| EP grayscale, portrait descent | 14.9 | 0 | 87/95 | 89/95 | 85/88 | 60/1/7 |
| EP grayscale, callback fallback | 14.9 | 0 | 89/95 | 92/95 | 82/82 | 60/1/7 |
| EP color | 15.0 | 0 | 82/95 | 95/95 | 94/94 | 60/1/7 |
| EQ grayscale, rising edge | 14.9 | 0 | 88/95 | 90/95 | 86/89 | 60/1/7 |
| EQ color | 15.0 | 0 | 83/95 | 95/95 | 92/92 | 60/1/7 |
| ES grayscale, floor contact | 14.9 | 0 | 89/95 | 91/95 | 86/88 | 60/1/7 |
| ET grayscale, signed differences | 14.9 | 0 | 88/95 | 90/95 | 86/87 | 60/1/7 |
| ET color | 15.0 | 0 | 81/95 | 95/95 | 93/93 | 60/1/7 |
| ET grayscale, callback fallback | 14.9 | 1 | 81/95 | 91/95 | 82/82 | 60/1/7 |
| EU grayscale, stationary texture | 14.9 | 0 | 82/95 | 91/95 | 86/86 | 60/1/7 |
| EU color | 15.0 | 0 | 89/95 | 94/95 | 94/95 | 60/1/7 |
| EV grayscale, floor-edge association | 14.9 | 0 | 80/95 | 92/95 | 85/86 | 60/1/7 |
| EV color | 15.0 | 0 | 81/95 | 95/95 | 94/94 | 60/1/7 |
| EW grayscale, local preview fallback | 14.8 | 0 | 84/95 | 91/95 | 85/86 | 60/1/7 |
| EX grayscale, pickup preference | 14.9 | 0 | 91/95 | 92/95 | 86/87 | 60/1/7 |
| EX color | 15.0 | 0 | 88/95 | 94/95 | 94/95 | 60/1/7 |
| EY grayscale | 14.9 | 0 | 82/95 | 91/95 | 87/88 | 60/1/7 |
| EY color | 15.0 | 0 | 84/95 | 95/95 | 93/93 | 60/1/7 |
| EZ color with overlay probe | 15.0 | 0 | 87/95 | 95/95 | 91/91 | 60/1/7 |

EY added a local search when a shoe won at pickup, limited stationary coasting and crossing-time wrist checks. All ten full grayscale pickup samples from source frames 356–374 were measurements at the ball. EY verified hits were all measurements; past-only 91/95 grayscale and 93/95 color. Both predicted at the exact 62 s occlusion. EZ added the 3D stance check below; 94/95 past-only, no exact hidden sample. All three passed camera controls and delivered 26/0/0 crossover, 18/1/4 between-the-legs and 16/0/3 behind-the-back vs the 67 marks. The original calibration score remains 98.4% precision, 89.6% recall. Controlled DY stayed 38/2/17.

Add `--cadence-stress` to `validation:camera` to drop one in three poses at each phase, with and without intermediate readings. Only complete pairs retain markers and acquisition boxes. This challenges move classification on saved observations; the vision models still ran on the full cadence. Across 13 older captures, the first three phases combined went from 2,411 true and 14 extra calls to 2,418 true and zero extra vs the **secondary**, non-blind 62-switch check. Stripping all intermediate readings gave the same totals. The new EY grayscale replay exposed another false crossover near 40.65 s. Comparing reach to the larger projected or 3D stance fixed it. All six replays on each EY/EZ session then scored 60/1/7 against 67 and 62/0/0 against the secondary review. Rechecking seven windows still suggests same-hand bounces, one switch counted twice near 51.55 s and a through-leg rather than rear pass around 63.35 s. No labels were changed.

EX picks a second temporal detection close to the last measurement when the leading candidate jumps several diameters away from a low reaching hand. Frame review showed a shoe winning at pickup in EW. In EX the six full grayscale samples at indices 360–370 stayed near the ball. No intermediate samples were available in that window in grayscale. All six color marker samples stayed near the pickup. The dense amber diagnostic found 23/1,021 comparable full positions outside 15 px in grayscale and 6/1,030 in color. Preview attempts: 941/966 and 1,035/1,039 hits, with 21 and four missing respectively.

EX manual ball results: **92/95 grayscale (96.8%) and 94/95 color (98.9%)**, all measured. Past-only: 90/95 and 94/95. The grayscale 83.5 s partial ball had 1.29 radii error, exceeding 1.25. Neither run sampled the exact 62 s occlusion. Both passed expanded view, overlay-off and camera release, with the same local backend/analytics errors. Median/p95 settling was 203/267 ms for both. Crossover 26/0/0, between-the-legs 18/1/4, behind-the-back 16/0/3. No gate passed. Repeated captures differ in frame timing; comparisons between rows do not isolate each code change.

EW uses the three-frame classifier for a short-range neutral preview check below the knees when the normal patch checks fail. It requires agreement with the two-frame result, a measured disk and a near-floor location. It cannot acquire a ball. At the existing confidence scaling, the fallback is capped at 0.204. Simulating eight older grayscale schedules on decoded frames suggested 60 additional preview matches to the weak amber diagnostic, plus three without a reliable reference. Browser samples vary; do not count those as manual hits.

Fresh EW grayscale: 91 measured hits (95.8%), 87 past-only, exact occlusion predicted, settling delay 204/268 ms median/p95. Against compact amber centers, 1,004/1,020 comparable full samples were measured hits, one predicted and 15 off by over 15 px. Preview: 902/923 hits, three wrong and 18 missing. The wrong preview readings at frames 363, 365 and 529 all exceeded the new fallback's confidence cap and therefore came from the existing path. Check the shoe at pickup and the first rising frame after a crossover. This was not a new color run. These changes have not resolved the seven disputed move marks.

EV fresh: **92/95 grayscale and 95/95 color**, all measured. Without later samples: 88 and 94. Both predicted through the exact 62 s occlusion. Median/p95 media-clock settling delay: 203/267 ms grayscale and 204/267 ms color. No preview reuse, page exceptions or camera regressions during expanded view, overlay-off or stop checks. Missing local Supabase configuration and analytics still produced HTTP 500/404 errors. These are desktop Edge results; the difference between full and verified positions is why the latter must not be interpreted as on-screen alignment on every frame.

EV prefers a single current moving edge over an isolated weak still patch on the shorts only after a measured descent and a recent near-floor marker. Switching the rule on/off across 37 fixed candidate replays reduced the **weak amber diagnostic** disagreements by 25 in 14 grayscale traces, with no changes to manual verified hits, exact hidden measurements or move counts. Other traces did not trigger the rule. The fresh EV runs agreed with 1,002/1,021 grayscale and 1,035/1,039 color comparable full-frame amber regions. On comparable preview attempts: 938 hits, two wrong and 30 missing grayscale; 1,023 hits, one wrong and three missing color. These figures are diagnostic only.

Both EV runs: crossover 26/0/0, between-the-legs 18/1/4 and behind-the-back 16/0/3. The 62-center secondary review matched all delivered calls but cannot supersede the 67 manual marks. A separate look at controlled calibration `between-legs-01-000` shows a hold near 12.5 s and two visible hand changes around 15.3 and 17.4 s not separately marked. This non-blind observation did not change the 38/2/17 controlled result.

ET added a three-frame leg-area search. All verified hits in these three runs were measurements. With later frames excluded: 90, 93 and 90 out of 95. Both timestamped paths predicted through the exact 62 s occlusion; the fallback did not sample it. A wider trial produced false occlusion measurements and an extra move in simulation and was rejected.

EU recovers a stationary, textured disk when a leg covers a small edge; two consistent object boxes and matching current pixels are required. The cue cannot renew itself. In the opening grayscale sequence, 10.5 and 11.5 s no longer jumped to the approaching player. Past-only scores: 89 grayscale and 94 color, all measured. The hidden instant was predicted in grayscale, unsampled in color. Median/p95 settling delay: 204/267 ms grayscale, 203/266 ms color. The five ET/EU runs all matched 62/62 secondary, non-blind handoff centers. None changed the score against the original labels.

ES fresh: 91/95 verified measured positions (95.8%), 89/95 past-only, 89/95 full. No prediction counted toward the 91. Two exact misses, and no exact sample at the occlusion. The 62 delivered calls had median 203.5 ms and p95 265 ms media-clock settling delay. At 60.5, 82 and 83.5 s no full-pass proposal hit the visible mark. Investigate partially obscured disks before tuning association again. Latest color capture is EQ; ES replayed its saved candidates without a change in color score. This is **not** a new color capture.

EQ fresh: 90 grayscale and 95 color measured positions; 87 and 92 past-only. The exact occlusion was unsampled in grayscale and predicted in color. Median media-clock time after move completion before emission was 203 ms grayscale and 204 ms color, p95 267 and 266 ms respectively. This is not wall-clock phone latency.

ES **fixed-candidate replay** of these 31 runs: 30 passed the 91/95 threshold for tracked positions, 27 for measured hits and 14 for past-only tracked positions. At 80.5 s a full detection and marker on opposite sides of a floor contact corroborated a rising component. EQ grayscale went to 91/95 measured in replay, not in its original capture. EP grayscale still had 90; EK grayscale and the EB/DT grayscale fallbacks needed a prediction each to reach 91. All 25 exact hidden samples were predictions; six runs lacked an exact sample. Every replay kept 60/1/7 on the 67 marks. Repetition across the same labeled footage measures sensitivity to capture timing, not generalization.

EN used two grids to check a low-motion ball between the hands. Grayscale stayed on the ball through the hold around 13.5 s. With later captures disallowed, EN scored 86/95 grayscale and 93/95 color. Both predicted through the exact 62 s occlusion. EP added a portrait descent check and low-bounce marker agreement. Its past-only scores were 88, 89 and 94 in table order. All five runs' verified hits were measurements. The EP grayscale callback returned a false measurement at 62 s. Timestamped grayscale did not sample that instant; color predicted. A full-screen check, running with debug overlays off, and camera release passed on desktop Edge. Missing local backend settings and analytics still produced HTTP 500 and 404 errors. No page exceptions.

EQ **fixed-candidate replay** of the 29 runs in the EN/EP and EM groups: 28 reached 91/95 tracked checks, 25 reached 91/95 measured checks, 13 reached 91/95 past-only checks. EP timestamped grayscale went from 89 to 90 measured hits; a moving region above the knee was correctly selected at 63.5 s. EP callback grayscale stayed at 92 measured, but predicted rather than measuring at 62 s. In all 24 replays sampling that exact hidden instant, there was no measurement. The other five have no exact evidence. All 29 retained 60/1/7 moves. These replays cannot change marker search windows or regenerate model outputs. At 10 Hz, CL/CH grayscale still had three false measurements across five marked occlusions, AP color none.

For a single one-to-one assignment use `ball.combined` and `candidateReplay.ball.combined` when `--diagnostic-labels` is supplied. Do not sum the three reports. Original and supplemental labels remain separate on disk. The combined schedule rejects overlapping timestamps, missing clip arrays and marks outside reviewed intervals. Neither the localization radius nor the 60 ms tolerance changed. One no-player interval has no indexed player crop at the absent-ball mark; 95/95 **visible** hits cannot establish correct rejection of a missing ball.

Fresh EK: the 62 s occlusion was sampled exactly in both runs and both coasted correctly. All 95 color and 90 grayscale hits were measurements. With later samples excluded: 93 and 88. Both delivered 60/1/7. The median delay between the detected end and counter emission (`emissionDelayMs`, including all 62 calls) was 203 ms color and 204 ms grayscale; p95 266 and 267 ms. This measures settling on the media clock, not processing, display or phone latency. Expanded view, overlay-off and camera release checks passed, with the same local backend and analytics errors.

EM fixed replay: at 13.5 s, declining a knee match during a two-handed hold raised EK grayscale to 91/95 tracked (81 full, 89 past-only). **90 were measured; one was predicted.** This is a tracking recovery, not a fresh detection. EK color replay remained at 95/95. The additional prediction did not alter move totals. Across 24 fixed replays (the 22 below plus EK color and grayscale), 24 reached 91 tracked hits with verified readings, 21 reached 91 measured hits and 11 reached 91 past-only tracked hits. These are three different questions about the **same recording**. Twenty sampled the exact hidden frame; all predicted. The other four had no exact sample. Every replay retained 60/1/7 against the manifest.

EK replay: 22 saved candidate traces (the 20 below plus both EE runs). The same score now reports `localized` and `pastOnlyLocalized` by measured, predicted and unknown provenance. `raw` scores the selected measurement before tracking; `occlusion` uses the normal tolerance and `exactOcclusion` requires the labeled frame itself. Preview points are current-image matches, not carried positions. We keep the original timestamp assignment, including predictions and misses.

All 22 replays retained 60/1/7 primary moves. Verified nearest hits were 94–95/95 on nine color traces, 91–94/95 on 13 grayscale traces. Two grayscale fallback traces needed one predicted position apiece to reach 91. Measured hits alone ranged from 90 to 94; past-only tracked hits from 85 to 91. Neither result supports a general 95% detection claim. The single full occlusion at 62 s was sampled exactly on ten grayscale traces: ten measurements in the original captures, ten predictions after replay. The other three were unsampled. Eight color traces sampled it and predicted, one was unsampled. At 10 Hz CL/CH still returned three measurements across five separate occlusion checks. A repeated instant is not ten independent occlusions.

EE fresh camera captures scored 89/95 grayscale and 94/95 color with later frames disallowed. Verified readings covered 86/87 and 94/94 exact-frame checks. The two runs delivered 26/0/0 crossover, 18/1/4 between-the-legs and 16/0/3 behind-the-back. Expanded view, disabled overlays and camera release passed, with no page exceptions. Missing local Supabase settings and the analytics script still produced HTTP errors. EF subsequently recovered one grayscale position at 80.4 s in fixed-candidate replay (82/95 full, 92/95 verified, 90/95 past-only). A low-identity object fragment no longer blocks a larger, stronger moving region following a descent. This is not an additional fresh camera score.

The EE **fixed-candidate replay**, not a new capture, used the six DX and EB runs plus DD, DK, DP, DQ and DR in both color and grayscale, DM and DS grayscale and both DT video fallbacks. The new speed check improved DX grayscale from 90 to 91, its fallback from 91 to 92 after the EB change, and DR grayscale from 90 to 91 at the 80.4 s label. On these 20 saved camera traces, verified nearest checks ranged from 91–94/95 in grayscale and 94–95/95 in color, with 60/1/7 primary moves on every replay. All matched 62 secondary review centers. Neither repeated samples from the same source nor the non-blind center review are release tests. At 10 Hz AP color replay retained 77/78 original and 154/154 supplemental locations, no measurements during five marked occlusions, 38/2/17 controlled moves and 58/1/9 segmented mixed moves. CL controlled + CH mixed grayscale retained 72/78 and 137/154, three measurements during five occlusions and 37/2/18 and 57/1/10 moves.

DX used lateral direction only to choose a new moving component on a rebound. EB added an opposing-edge check for a stationary ball. Both builds kept the 67-label score at 60/1/7 (98.4% precision, 89.6% recall). In table order, DX past-only verified scores were 88, 94 and 87 of 95; EB scored 87, 94 and 90. No phone or real black-ball footage was tested. A missed sample remains a miss, even where the very next frame clearly shows the ball.

At 10 Hz, carrying a confirmed first object box into move history recovered the opening release of `between-legs-01-004` on AP replay. On **five fresh DY controlled calibration clips**, 100% pose coverage, 98.3% raw ball coverage and 99.3% tracked coverage gave only 36/2/19 moves. Local video review showed actual near-to-far profile transfers around 1.1 and 10.9 s in `behind-back-01-002`. Checking a measured low bounce and repeated rear wrist reception, then merging overlapping confirmations, gave **38/2/17** (95.0% precision, 69.1% recall, F1 80.0%) in live replay of the same observations: 15/0/5 behind-the-back and 23/2/12 between-the-legs. Calibration only. The 12.5–13.4 s disputed same-hand bounces in `between-legs-01-002` are still counted as misses. Reproduce with `npm run validate:moves -- --manifest validation/manifest.json --observations-dir validation/local/repeatability/dec-color-dy --split calibration --live --diagnostics` on this workstation.

DT schedules the next video callback before inference. Desaturated and color replays used the same Edge webcam and no direct track reader. Color: 1,029 marker attempts, no shared frames, 1,008 verified, 91/95 past-only. Grayscale: 910 attempts, one shared frame, 854 verified, 85/95 past-only. The video element can advance between the callback and the draw; the shared marker at source frame 2359 is not a second independent reading. The evaluator gives the full pass priority at a shared frame. Both delivered 26/0/0 crossover, 18/1/4 between-the-legs and 16/0/3 behind-the-back, matching all 62 secondary centers but not the primary target. In a separate 31 s last-resort check without either frame API the animation loop kept tracking but shared 100/302 marker frames. No move or position score is claimed from this short check. Expanded view, overlay-off and camera release checks passed with the existing local backend and analytics errors and no page exceptions. A trial preserving horizontal travel at floor contact did not improve marked positions on 12 frozen camera sessions and was not retained.

DS: Two radial locks no longer split the handoff on the fresh grayscale run. Verified past-only 89/95, full passes alone 88/95 nearest. The initial color fallback experiment requested a callback after synchronous inference. It produced no duplicate pixels but made only 215 marker attempts, 211 verified. Past-only fell to 80/95. This version was not retained.

DR: In DQ grayscale at 63.5 s, a moving region was aligned horizontally with a lower patch but closer in height to the last measurement. Choosing it raised the verified replay from 90 to 91. Requiring lateral travel preserved two vertical bounces that the broader rule lost at 10 Hz (AA and K). Fresh DR grayscale, color and forced fallback past-only scores were 83, 93 and 90 out of 95. The fallback read 334 of its 1,079 marker frames on pixels also used for a full pass. The new rule did not trigger on DR grayscale: DQ and DR produced identical positions on those proposals. At 60.4 s a pair of radial detections jumped to the departing side and caused an extra between-the-legs event. Filtering that pair only after the catch returned DR grayscale to 60/1/7 on replay, without changing any of the four 10 Hz replay totals.

DQ: Both fresh runs acquired the stationary ball at the opening and matched all 62 non-blind review centers. Against the 67 primary marks, precision was 98.4%, recall 89.6% and F1 93.75% in each run. Verified grayscale scored 90/95, one below the 91-hit threshold, and color scored 95/95. Excluding captures later than the label gives 87/95 and 94/95 respectively; this does not measure display latency. Fixed-candidate replay reproduced the full, verified and movement counts. These desktop results do not test a real black basketball or a phone. The local runner reported backend and analytics errors (missing Supabase configuration and analytics script); authenticated use remains unverified.

DP prevented a weaker motion fragment less than half a ball diameter in size from winning on continuity against a separate, higher-ranked ball box. The two camera runs scored 86/95 grayscale and 94/95 color with later captures excluded. A cold-start miss remained around 10 s: the initial point was on a leg even though a round candidate near the stationary ball appeared before the object detection.

DQ retains one frame of alternate round candidates for second-frame confirmation. On saved DD, DK and DP color candidates the resulting replay verified 95, 94 and 95 hits out of 95 (past-only: 93, 92, 94). DD, DK, DM and DP grayscale replay verified 91, 94, 92 and 92 (past-only: 89, 87, 89, 86). The new acquisition rule recovered the opening miss on both DK and DP grayscale. All four 10 Hz candidate sets retained the results below. These repeated comparisons are for debugging, not generalization.

DM: the full camera pipeline scored 22/22 original + 69/73 supplemental on grayscale and 22/22 + 73/73 in color. Verified past-only scores were 88/95 and 94/95 respectively. Both retained all 62 secondary centers. The color run used the normal compact session export; the grayscale run included proposal snapshots. Neither run exercised an authenticated phone camera or tested an actual black basketball.

With weak object fragments excluded from the motion veto (DM), frozen DD and DK grayscale candidates replayed at 91/95 and 93/95, past-only 89/95 and 87/95. Color stayed at 95/95 and 94/95 (past-only 93/95 and 92/95). The four 10 Hz sets (CL controlled + CH mixed, AA gray, K gray, AP color) retained their pre-change localization, occlusion and move scores on saved proposals. The original + supplemental visible totals were respectively 72/78 + 137/154, 70/78 + 129/154, 71/78 + 131/154 and 77/78 + 154/154. This is replay, not new end-to-end evidence. No holdout clips entered tuning.

The DD grayscale full-pass audit showed five misses without a nearby proposal, ten with at least one, and none unsampled. Thirteen of these fifteen comparisons used a capture 33 ms after the label; the ball can move outside the allowed radius in that interval. On the two exact misses, 80.4 and 82.8 s, there were moving regions closer to the ball. DK handles two conflicts: a tiny high-ranked motion fragment against a larger region following the predicted path, and a distant static patch against a nearby rising edge. It requires a recent measured ball, no intervening marker and no strong object or temporal evidence. Scaling the travel check by elapsed time preserved the slower calibration scores.

DK replayed the frozen DD grayscale candidates at 91/95 verified, up from 89/95, and retained 95/95 on DD color. The DD grayscale run missed the 60.4 s handoff in the secondary review; 60/0/7 did not mean better performance. Both fresh DK camera runs matched all 62 non-blind review centers and scored 60/1/7 against the actual benchmark. Verified past-only: 86/95 grayscale and 92/95 color. No independent footage was added.

DB: Verified nearest and past-only color scores were both **94/95**. Grayscale scored **90/95** nearest and **87/95** past-only. The 1,278 color and 1,269 grayscale full passes yielded 1,103 and 971 verified intermediate positions. Both runs delivered 26/0/0 crossover, 18/1/4 between-the-legs and 16/0/3 behind-the-back. Grayscale remains below the 91-hit threshold. The one unsampled absent-ball label is not a negative test. Fullscreen, overlay-off and camera release assertions passed. The unrelated local backend and analytics errors remained.

In CW grayscale, a single sideways radial detection between two aligned ball patches caused an extra crossover at 64 s. Removing that jump only from the settled movement history removed the extra call on replay. All 19 saved sessions replayed at 60/1/7. DB also rejects an unexpectedly small, distant object box if two recent visual checks support the current track. The stationary cue supplied six DB grayscale full measurements during the opening, when the ball was on the ground. Local visual inspection also showed remaining partial-ball failures near the legs. Additional weak training crops (CU), signed brightness differences (CX), simulated partial occlusions (CY) and backward marker searches (CZ) did not consistently resolve them across frame schedules. None of these four experiments was promoted.

CS adds a guard against tiny motion fragments becoming the new ball, a one-sample coast on unsupported jumps from below the knees to a hip patch, and a receiving-side check before calling a rear-path candidate a crossover. These guards do not change the ball tolerance or the movement labels. During the gray camera test the tracker coasted four times. The 1,272 timestamped full passes yielded 1,125 indexed pose crops and 971 verified intermediate readings. Overall grayscale: 21/22 original + 69/73 supplemental, **90/95 (94.7%)**, one short of 91. Past-only: 87/95 verified, 80/95 full. This is a single calibration run. The 89 exact covered checks, 85 correct, are a subset; do not use 85/89 in place of the all-label result.

CS color had 1,279 timestamped passes, 1,135 indexed pose crops and 1,099 verified readings. Verified nearest 95/95, past-only 93/95. Full passes alone: nearest 82/95, past-only 78/95. Both CS runs had 26/0/0 crossover, 18/1/4 between-the-legs and 16/0/3 behind-the-back. All 62 secondary review centers matched; the original 67 marks remain authoritative. Both runs passed fullscreen, overlay-off and release checks, with the same local analytics/backend errors and no page exceptions.

CH color verified 1,098 intermediate readings; past-only verified history hit 94/95. No temporal patches were selected as full measurements. The original grayscale CH run used 463 temporal measurements, verified 958 intermediate readings and hit 85/95 past-only. CL grayscale verified 974 and hit 84/95 past-only. Both gray runs reached **92.6%** on the nearest-frame check vs 77–78 hits on two earlier saved replays. Exact coverage and which frames were sampled varied. Timing, expanded view, overlay-off, camera release and exported counter checks passed. As with BZ, local backend and analytics errors remained, with no page exceptions. Neither a physical phone nor a black ball was tested.

CH grayscale called the disputed handoff near 63.35 s a crossover, CH color and CL gray called it between-the-legs. All disagree with the existing behind-the-back mark. Only overriding a through-the-legs candidate on sufficient lateral travel relative to stance corrected the grayscale discrepancy against the secondary review. Using the transfer interval for borderline knee spacing with low wrist support also corrected a 53.4 s call in the slower gray benchmark. Replaying 14 camera traces (CH color and gray, CL gray, BZ, AZ, BC, BD, BE, BG, BS, BT, and BS/BT/BV grayscale) retained 60/1/7 against the manifest; all matched the 62 secondary centers. That non-blind review cannot pass a release gate.

BZ delivered 26/0/0 crossover, 18/1/4 between-the-legs and 16/0/3 behind-the-back against the fixed 67 labels. After boundary exclusions that's 98.4% precision, 89.6% recall. The 1,275 timestamped passes produced 1,133 indexed player crops. There were 1,126 distinct marker attempts and 1,097 readings verified by a subsequent pose. The past-only variant scored 92/95 (96.8%) on verified history and 78/95 on full passes alone. The nearest-frame result is not a measurement of every frame or display latency. Full-screen checks, overlay-off sampling and exported counter checks passed. The same local analytics and backend setup errors noted for BG remained.

BV gray delivered extra moves around 12.09, 12.50 and 44.96 s relative to the handoff review. Brief runs of patches jumped sideways before returning to the original track. BZ rejects two- or three-frame patch excursions bounded by consistent measured positions before checking single-frame reversals. It also rejects weak marker samples more than 0.06 frame widths outside both neighboring positions. Indexed evaluation now verifies samples against the same four-second history as the camera. Original measurements are retained.

BZ **replay** of saved BT and BV gray improved verified localization to 78/95 and 77/95 respectively. The 0.06 horizontal check recovered one visible position in each replay; tighter limits dropped real sightings. BT color stayed at 94/95. Ten sessions (AZ, BC, BD, BE, BG, BS, BT and the BS, BT, BV grayscale copies) replayed at 60/1/7, with no extra detections relative to the non-blind handoff review. Saved measurements cannot test resampling or phone performance.

BT used a local grayscale patch search when appearance was insufficient. On the desaturated camera, 807 of 1,102 attempts returned positions, 777 of which entered verified history. Past-only localization was 76/95, versus 93/95 in color. Restoring updates did not get grayscale to 95%. Full-pass sample timing varies across runs. Compare full vs verified on the same run, not only across builds.

BT gray contained two extra detections relative to the secondary handoff review (13.73 s and 49.43 s). One also matched a disputed manifest mark. Requiring two detector or color sightings on each side in dense, longer transfers removed both on replay, returning to **60/1/7** against the manifest, not a recall gain. Eight other camera replays retained 60/1/7. A less selective version lost a controlled move and was rejected. The final rule retained the controlled and segmented mixed scores on saved AA color/gray, AP color and K grayscale candidates.

BS used the same footage without changing labels. Color verified history scored 94/95 when only past captures were allowed. On the desaturated copy the full passes localized 62/72 exact samples; 1,106 marker attempts produced no updates. The run **failed** the overlay-off intermediate-history assertion. The full-frame index and delivered moves were still available. The test now saves the preview index before checking for updates.

BF's prefetch did not help and was removed. BG repeated BE with the same sampling logic. Its verified breakdown was 21/22 and 70/73. Past-only scoring gave 90/95, as on BE. No release claim follows from these results. As in AV, the production validation route logged local 404/500 errors including the Vercel Insights script and missing Supabase settings, but the camera checks completed without page exceptions. These tests did not exercise a physical phone or the authenticated route.

BD/BE used the two-frame queue and logged 1,276/1,258 timestamped full passes, zero fallback passes. The stricter `pastOnly` diagnostic disallows observations captured after the label while keeping the same matching tolerance. It scored 94/95 and 90/95 on verified history. It cannot measure display latency. The original absent label had no indexed player crop; there is no live negative-rejection result. Set `LIVE_CAMERA_CPU_SLOWDOWN=2`, `LIVE_CAMERA_VIDEO_ONLY=1` or `LIVE_CAMERA_ANIMATION_ONLY=1` separately before the browser command below to test throttling, video-frame callbacks or the last-resort animation loop respectively. Indexed validation reports every shared full/marker frame. The direct reader requires zero. The video-only regression budget is under 1% of marker attempts, separate from the localization score. Throttling the desktop CPU does not simulate a phone GPU.

BC incorrectly called the front crossover at 14.59 s between-the-legs. The release fell 1 ms before the estimated start. Including only a recent same-side measured release when checking travel corrected BC to 60/1/7 on replay. Nine other saved camera sessions retained 60/1/7. A larger queue did not improve distinct sampling and was not kept.

In a separate, non-blind local 10 Hz visual review, hand switches in `between-legs-01-002` from 11.9 s occurred around 12.1, 13.6, 15.05, 16.4, 17.7 and 19.0 s (16 marks). In `behind-back-01-002` from 14.5 s there were switches around 14.9, 16.0, 17.0, 18.0 and 19.05 s (10 marks). AP replay matched those 11 centers within 300 ms. In the first seven seconds of `between-legs-01-004`, it matched 11 of 12 reviewed centers. The initial release precedes acquisition. These checks do not replace the controlled score.

### Derived camera tiers and overlay alignment (FA)

All tiers use the same five mixed calibration segments, with frame stamps after image processing. Generate each using `python scripts/prepare-indexed-camera.py --tier hard "$root/hard.mjpeg" @clips` (see camera commands below). Easy is a JPEG transcode, medium is dimmer with reduced contrast and saturation, hard adds grayscale, horizontal blur and noise. These are not independent recordings or proof of black-ball performance. The playable MP4 copies have the counter masked and padding removed. Only use the indexed files for tests.

| Tier | FPS | Verified measured / 95 | Predicted hits | Moves TP/FP/FN | Overlay diagnostic |
|---|---:|---:|---:|---:|---:|
| Easy | 15.0 | 94 | 0 | 60/1/7 | 934/1187 |
| Medium | 15.0 | 91 | 0 | 60/1/7 | 919/1158 |
| Hard | 14.7 | 81 | 1 | 53/8/14 | 726/1125 |

FB: a display-only appearance search using the currently presented video improved easy alignment from 934/1187 (78.7%) to 1035/1113 (93.0%). On the shared-offset subset the current image aligned best (851/906 vs 694/906 at −1). Inference was 14.9 FPS, 93/95 measured hits (91/95 past-only), 60/1/7 delivered moves. No source frame was shared by the sampled full and intermediate passes; display-only pixels are excluded from both. This is not an independent accuracy test. Camera controls passed; the existing local Supabase configuration and analytics errors persisted.

Enable `LIVE_CAMERA_OVERLAY_AUDIT=1` for the indexed browser test, then add `--overlay` to the trajectory audit below. The optional sidecar records the last canvas circle and video frame at animation ticks while debug is enabled. It is not a hardware display latency measurement. At most one sample per distinct source frame counts. EZ color scored 828/1116 against the weak amber diagnostic. Of 892 positions with references at all nine offsets, 665 matched the current frame and 860 matched the preceding frame. All three tiers also aligned best one frame earlier. Hard had nine leg passes called rear transfers vs the non-blind switch review. Keep detector accuracy, rendered positions and reviewed move totals separate.

### Low-light camera iterations (FC–FF)

Same indexed source, diagnostic labels and evaluator. Measured counts exclude predicted hits; exact and past-only columns include them. Overlay is the weak same-frame check described above, not ball ground truth. No holdout was opened.

| Run | FPS | Full hits | Verified measured + predicted | Exact verified | Past only | Delivered TP/FP/FN | Overlay |
|---|---:|---:|---:|---:|---:|---:|---:|
| FC hard | 15.0 | 73 | 83 + 0 | 80/83 | 83 | 59/2/8 | 875/1139 |
| FC medium | 15.0 | 87 | 91 + 0 | 90/93 | 91 | 60/2/7 | 1050/1104 |
| FD hard | 15.0 | 72 | 83 + 0 | 79/84 | 82 | 59/2/8 | 899/1198 |
| FD medium | 15.0 | 85 | 91 + 0 | 89/92 | 91 | 60/1/7 | 1020/1109 |
| FE hard | 15.0 | 80 | 87 + 1 | 83/85 | 89 | 61/0/6 | 870/1189 |
| FF hard | 14.9 | 80 | 89 + 1 | 82/83 | 87 | 58/2/9 | 878/1221 |

FC added bounded exposure correction on the object crop, a display-only neutral patch refresh and sustained central wrist reach for low through-leg transfers. FD rejected a startup handoff from a leg to a stationary ball across a pose gap, guarded against a knee patch at the bottom of a vertical bounce, and allowed a measured catch after a below-knee motion spike. FD still called the leg pass at 46.2 s a crossover. Broadening the low-pass rule regressed rear transfers and was rejected. Both FC and FD returned a measurement on the sampled occlusion, not a correct rejection.

FE used six consecutive large neutral object sightings to allow temporal patch searches for up to six seconds since the last anchor. No coordinates are carried forward by this change. Hard delivered 26/0/0 crossover, 19/0/3 through-leg and 16/0/3 rear transfers; 100% precision, 91.0% recall on 67 marks (median/p95 emission delay 202/265 ms), 62/0/0 on the non-blind secondary review. The hidden frame was not sampled exactly. Hard overlay still lags and the improved hand-labeled score is not evidence of improved display alignment. All runs used simulated cameras; no physical phone or black ball was tested.

FF added brief support for freshly observed stationary edges at acquisition. The hard run still mistook a shoe for the ball at 40.65 and 51.55 s and recorded a measurement at the exact hidden frame. The full passes had 974/1025 measured hits against the weak amber reference, but overlay hit just 71.9%. Allowing a measured catch after a short below-knee motion spike and checking for unsupported releases at the floor improved **candidate replay**, not the original delivered result, to 60/1/7 (62/0/0 secondary). Broader below-knee rejection lost a controlled gray transfer and was discarded. Four of six dropped-pose FE replays had an extra startup handoff before the release check, none after. FF still misses at reduced cadence. The 13 prior camera exports retained all 806/806 secondary matches in each phase. Controlled color DY remained 38/2/17. No scores from this section qualify for release.

Checks: 343 TypeScript tests, nine Python tests, strict type-check, smoke benchmark (300 observations, 50 detections) and Next production build without migrations. The Edge tests passed camera controls, fullscreen and stop checks. Local Supabase configuration and Vercel analytics errors persisted; no camera page exceptions. Candidate and timing files remain under ignored validation storage.

### Exact-frame marker checks (FG–FN)

With the indexed camera test and overlay audit enabled, add `--overlay-frames validation/local/<run>.overlay.json` alongside `--frames` in `validation:camera`. This optional report uses the manual ball labels, including the supplemental schedule if supplied. It compares the visible circle with the box on the same source frame, with no time tolerance. A missing marker is a miss. An unaudited frame is reported under `unsampledMs` and not in the exact denominator. Different captures therefore have different denominators. It cannot prove that an interpolated point is a detection, and no display correction is used for move validation.

| Run | FPS | Verified measured / 95 | Delivered TP/FP/FN | Marker vs manual, exact | Marker vs weak centers |
|---|---:|---:|---:|---:|---:|
| FF hard baseline | 14.9 | 89 | 58/2/9 | 48/63 | 878/1221 |
| FG hard | 14.9 | 85 | 61/0/6 | 38/56 | 872/1220 |
| FH hard | 14.9 | 87 | 60/0/7 | 45/63 | 874/1165 |
| FI hard | 14.9 | 83 | 59/2/8 | 36/49 | 967/1168 |
| FJ hard | 15.0 | 87 | 60/1/7 | 58/69 | 977/1132 |
| FK easy | 15.0 | 94 | 60/1/7 | 44/49 | 1049/1105 |
| FK hard | 15.0 | 87 | 61/0/6 | 34/42 | 965/1097 |
| FL hard (rejected) | 15.0 | 86 | 60/1/7 | 31/40 | 1016/1137 |
| FM hard | 14.9 | 81 | 59/3/8 | 29/49 | 826/1175 |
| FM original color | 15.0 | 95 | 60/1/7 | 24/26 | 1053/1119 |
| FN original color | 15.0 | 95 | 60/1/7 | 68/72 | 1028/1079 |

The expanded vertical classifier search (FG) did not improve same-frame alignment and was discarded. FH used a small texture search. FI also used fresh ball-only pixels and permitted high-confidence detected disks when the neutral reference was unavailable. FJ added support for two distinct radial edge candidates on diagonal descent, and checked wrist reach and stance at low crossings. On exactly the same 52 hand-labeled frames, FJ hit 44 and FF hit 40. FJ easy exceeded the 300 ms source-clock limit and was rejected. The runs use the same footage; neither replay nor the exact subset replaces independent evaluation.

FK allowed a stationary alternative at initial acquisition when motion-only evidence conflicts with a knee. The runs were made separately without concurrent scoring. On shared manually labeled ticks, FK hard aligned on 21/28 versus FF hard 17/28. Weak-center alignment rose from 71.9% to 88.0%. Of 128 hard marker errors against weak centers, 73 were stale full-pass positions. The hard run had four missing markers as well. Weak centers are easier to find on unobstructed frames.

Easy/hard full passes alone scored 88/95 and 84/95, verified past-only 93/95 and 87/95. Neither verified score includes predicted hits. Median/p95 delivery delay was 202/265 ms for each. On the 67 original marks, both caught 26/26 crossovers and 16/19 behind-the-back moves. Easy caught 18/22 between-the-legs with one extra, hard 19/22 without extras. The 62-switch secondary review matched both runs, all six dropped-pose replay variants of each, and candidate replay on 17 valid tier captures. Those captures reuse one calibration source. They do not independently resolve the disputed labels.

Checks: 347 TypeScript and nine Python tests, strict type-check, 300-observation smoke benchmark, Next production build without migrations, fullscreen/rotation, UI and exported repetition agreement, camera release. Local authentication configuration and analytics errors persisted with no uncaught camera page exceptions.

FL hard tried a second visible-pixel search after slow full passes. It produced 86/95 verified measured hits, 60/1/7 moves, 31/40 exact manual marker hits, and 1016/1137 against the weak reference. It tied FK on 20/25 shared manual samples; large (>30 px) errors against weak centers increased from 49 to 70, while sampled frames also changed. The extra read was removed. The opening error traces showed a correctly acquired resting disk being replaced by a moving limb when a full model box arrived or the pose ranker changed its preference.

FM restored the presentation-only marker refresh and kept checking the resting disk through a matching object box and unrelated still patches. One interrupted attempt timed out waiting for the camera clock and produced no score. In the retry, the first 16 consecutive measurements after acquisition matched the resting ball, vs five in FK hard. That did not improve the end-to-end hard score: just 864 intermediate reads vs 1,109 in FK, 81 measured hits plus one prediction and a measurement at the one exact hidden frame. Hard full passes were 81/95, original color 89/95. Original color verified history hit all 95 at the exact frame and with later samples disallowed. Its displayed circle matched only 24 of the 26 manually labeled ticks sampled. The other 69 were not scored for display.

Local frame review showed the crossover near 20.7 s follows a separate same-hand bounce. Around 59.8 s the ball is caught on the left of the image while two weak still patches lock onto the knee on the right. FN stops the low-wrap release search at a measured wide return above the knees and filters that brief knee excursion only after a stronger measured catch. FM hard candidate replay changed to 60/1/7, matching 62/62 secondary handoffs, not the score delivered by the browser. Two of six reduced-cadence FM hard variants still have a false through-leg move at 59.93 s and a crossover instead of a rear transfer at 79.08 s. The original color run retained 60/1/7 in all six. Controlled DY stayed at 38/2/17. No holdout was used.

The previous synthetic clips were excluded: a changing ball silhouette, absent cross-hand transfers and an unusable close-up cannot supply reliable dribbling labels. Do not infer ground truth from a generation prompt or improve a release score by pooling variants of a recording.

FN repeated the original-color camera test. Verified measurements: 95/95 (no predicted hits); 94/95 past-only, 94/94 at the exact frame, 82/95 without intermediate observations. The hidden frame was predicted. The displayed circle matched 68/72 manually sampled ticks (94.4%), vs 1028/1079 (95.3%) on the weaker color diagnostic. Moves: 26/0/0 crossover, 18/1/4 between-the-legs, 16/0/3 behind-the-back, median/p95 delivery delay 204/267 ms. All six dropped-pose replays retained 60/1/7 against the marks. The three-move target requires at least 64/67 correct and at least 95% precision. This is not a pass. Checks: 349 TypeScript tests, nine Python tests, strict type-check, synthetic smoke (50 detections from 300 observations), Next build without migrations, Edge fullscreen/rotation, export and stop checks. No private media or local labels tracked.

### Signed three-frame patch training and camera jump diagnostic

The extra model (`ball-triplet-v1`, 432→48→24→1) uses normalized luminance and two signed differences at the same location, divided by 50 and clipped to ±2. It runs only after the neutral two-frame and hold checks fail, with recent independent boxes, two 20–80 ms intervals, a projected diameter of at least 20 px, and no hidden-ball veto. Only leg-area patches scoring at least 0.995 are offered; this threshold is not an accuracy estimate. The model cannot establish an independent object reference. At 10 Hz it is normally inactive.

Training: 1,544 weak amber crops from mixed calibration, with small visible fragments oversampled, three prior images available, and the same time exclusions as the two-frame training. All numerical weights reproduced on the training workstation. Inference uses no hue; grayscale on this same source is **not** a physical black-ball test.

```powershell
python scripts/train-temporal-ball-patch.py --dataset validation/local/manifests/mixed-moves-01-adjudicated-v2.json amber 10 --diagnostic-labels validation/local/dec-check.json --triplet --output validation/local/new-triplet.json
python scripts/audit-camera-trajectory.py --manifest validation/local/manifests/mixed-moves-01-adjudicated-v2.json validation/local/dec-camera-eugray.json validation/local/dec-camera-eu.json
```

The second command uses the corresponding indexed `.frames.json` and `.preview.json` sidecars. It compares exact source frames to compact amber regions in the original color clips, skipping the first 10 s. This diagnostic assumes the same camera recording, colors, size and framing as the amber profile. At 320 px analysis width, 2,069 of 2,520 frames yielded a region; for the 91 of 95 visible marks where it returned a center, the largest disagreement was 5.7 px. The diagnostic flags errors over 15 px, reports missing attempts separately, and never scores an unobserved frame as a hit. It favors visible unobstructed disks, overlaps training, and **cannot** establish accuracy or replace manual labels.

### Two-frame patch training and calibration

The browser ships a frozen experimental MLP (`ball-temporal-v1`, 288→32→16→1). It pairs a normalized 12×12 luminance patch with absolute luminance change, divided by 40 and clipped to 2. It does not see color, clip identity, pose labels, positions or move times. The single-frame model remains the fallback.

Training used **2,888 weak examples**, not 2,888 manually labeled frames. Compact warm-color regions supplied approximate centers in five controlled calibration segments (1,445) and five mixed segments (1,443). The training-only red and amber profiles assume the respective framing, scale and lighting of these local sources. We inspected sampled crops, skipped the first ten seconds of the mixed opening, and excluded ±3 frames around every original and supplemental ball label at 30 Hz. The preceding one to three frames cannot contain a scored instant. Adjacent images, backgrounds and players still overlap with evaluation. This is not a holdout. No new video, source CSV, crop cache or private sidecar belongs in Git.

From the repository root with NumPy, CPU PyTorch, ffmpeg and ffprobe available, and the private supplemental schedule present:

```powershell
python scripts/test-temporal-ball-patch.py
python scripts/train-temporal-ball-patch.py --dataset validation/manifest.json red 0 --dataset validation/local/manifests/mixed-moves-01-adjudicated-v2.json amber 10 --diagnostic-labels validation/local/dec-check.json --output validation/local/new-temporal.json
```

The output must be new and local; training does not overwrite the browser model. Dataset reconstruction matched all crop pixels and coordinates. The prototype had nondeterministic writes for duplicate hard-negative rows in a batch; the CLI now uses the last row deterministically. A retrain is a new candidate, not byte-identical to the frozen browser weights. Repeat the camera checks before replacing them.

At 10 Hz, CH grayscale (five controlled, five mixed) localized 72/78 original and 137/154 supplemental positions. Small-ball controlled moves scored 35/8/20. Repeating the five controlled segments with a 20-pixel minimum removed all 412 small-ball temporal proposals; CL had 35/4/20. Combining CL controlled with CH mixed gave 72/78 and 136/154, with five measurements during five labeled occlusions. CH mixed had 56/2/11 segmented and 59/1/8 continuous before the interval refinement, then 57/1/10 and 60/0/7. The latter missed a disputed handoff rather than correcting its class.

CS replay: ignore weak raw motion fragments below 0.012 normalized diameter and 0.2 confidence in fusion. Coast when the preceding measured ball was below the knees and the only patch jumps to the hip with no strong support. Do not reclassify a rear path as a crossover on wrist depth without a far-side measurement at or above knee height. A broader veto on weak readings lost six original hits and two controlled matches, so was rejected. Local frame review at 6.4–8.7 s in `between-legs-01-002` showed one transfer. With only the hip check replay also emitted an early crossover; with the reception check there was just one between-the-legs call.

On the CL controlled + CH mixed snapshots, CS replay scored **72/78 + 137/154**, three false measurements during five occlusions, **37/2/18** controlled, 57/1/10 mixed segmented. Saved AA and K grayscale controlled improved from 37/6/18 and 37/5/18 to 37/4/18 and 37/3/18, respectively; AA did not improve on occlusions and its large jumps increased from 14 to 20. AP color replay remained 77/78 + 154/154, no occlusion measurements, 37/2/18 controlled and 58/1/9 mixed segmented. These are tracker replays of saved proposals, not fresh frame extraction.

### Ball localization, 1.25-radius criterion

BS guards against isolated downward and lateral patch jumps. In replay of saved AA and K grayscale candidates, successive 100 ms position jumps over 0.25 normalized Euclidean units fell from 22 to 14 and 20 to 14 respectively. Review of the video confirmed shoe locks at 1.4 s in behind-back-01-000 and 6.3/6.5 s in behind-back-01-002, and a wrong-hand lock at 73.2 s in the mixed source. BS avoided those four locks. Some fast jumps are real switches; jump counts are not accuracy. No change to visible hits, measurements during occlusion or move counts on AA color/gray, K gray or AP color. All five hidden checks still returned measurements in gray.

Rejected calibration trials: adding model/color-agreement examples to patch training (BH/BI) reduced AA gray localization in offline simulation. Mirrored and shifted windows (BJ/BK) improved some grayscale checks but dropped AP color controlled move matches from 36 to 35 and increased extras from 2 to 4 in the same simulation. These comparisons regenerated patch candidates from resized frames while holding the other proposals fixed, not an end-to-end browser run. A stricter speed limit on all patches or motion blobs also lost valid handoffs.

| Browser run | Original color | Additional color | Original grayscale | Additional grayscale |
|---|---:|---:|---:|---:|
| D (earlier baseline) | 73/78 | 141/154 | — | — |
| E (three sightings) | 75/78 | 146/154 | 71/78 | 128/154 |
| F (reweighted center) | 74/78 | 145/154 | 71/78 | 126/154 |
| G (two agreeing sightings for early recovery) | 76/78 | 149/154 | — | — |
| K (local fragment and occlusion check) | 76/78 | 152/154 | 71/78 | 127/154 |
| AA (fresh browser, conditional patch search) | 75/78 | 152/154 | 70/78 | 128/154 |
| AB (replay of AA, moving-patch conflict rule) | 76/78 | 152/154 | 70/78 | 128/154 |
| AI (fresh browser, motion-supported fragments and size continuity) | 76/78 | 153/154 | — | — |
| AP (fresh browser, wrist, floor and pose checks) | 76/78 | 153/154 | — | — |
| AR (replay of AP, oversized motion rejection) | 76/78 | 154/154 | — | — |
| AU (replay of AP, raw fragment fusion) | 77/78 | 154/154 | — | — |

AU: extending fusion only for overlapping, high-confidence raw color and moving components recovered the 4.2 s sliver. No proposal hit the other sliver at 2.5 s. The same change recovered one original position on saved AA color, with no new occlusion measurements or change to the AA gray scores. Move results stayed at 37/2/18 controlled and 60/1/7 continuous mixed on AP. The gym replay stayed at 89/92 and 5/0/0. The 154 checks are supplemental development observations, not an independent test or a claim about every frame.

AR reranked saved AP proposals, ignoring a merged motion region over 1.4 times the session disk diameter when fusing overlapping centers. It recovered the point at 6.0 s in `behind-back-01-002` without new move errors in the calibration or gym replays. This is not a fresh end-to-end localization score. The two remaining original misses at 4.2 s in `behind-back-01-000` and 2.5 s in `behind-back-01-002` are partial occlusions with just 10 and 8 labeled horizontal pixels in a 1280-wide source, respectively. Neither the boxes nor the 1.25-radius cutoff changed.

AP: raw and tracked localization agreed. Behind-the-back was 20/22 original and 35/36 additional, between-the-legs 34/34 and 45/45, mixed 22/22 and 73/73. All five hidden instants were predictions; the single absent check had no track. All ten calibration clips and the separate public gym clip processed without cadence failures. The gym clip scored 89/92 visible positions and 5/0/0 moves. A separate 45-setting simulation of grayscale reference contrast, brightness and motion support on AA did not improve both label sets and move calls. The relaxed thresholds were not kept.

AI: 97.4% original and 99.4% additional checks, measured and tracked. The five mixed clips localized 22/22 original and 73/73 additional visible positions at the paced 10 Hz sample times. The five controlled clips scored 54/56 and 80/81. The two label sets are reported separately; they are not all unique frames. All five fully hidden instants were predictions rather than measurements, and the one absent-ball frame had no track. No cadence failures. Mixed moves scored 58/1/9 with resets and 60/1/7 continuously; controlled scored 35/4/20. The additional public gym clip scored 89/92 and 5/0/0. This is not 100% tracking of every frame.

The looser saturation trial (AF) introduced a false measurement on a hidden shin. Restricting weak motion-supported matches to the outside of the hips near hip height recovered the 44.5 s fragment in the AI browser run. Rejecting sudden color-region growth avoided a lock on wrist/clothing at 0.3 s in `between-legs-01-004`. A separate grayscale simulation tested 24 secondary patch-search settings on saved calibration poses. None improved localization while retaining move results on both groups, so the extra pass was not added.

AA processed all ten clips in color and grayscale without cadence failures. AB reranked those same proposals. A weak object box on the player's shorts at 17.5 s in `behind-back-01-000` no longer beat a separately moving ball patch. There was no change to the five hidden checks (one measurement in color, five in gray) or the one absent check (correctly rejected). A trial two-frame patch classifier on the same 76 eligible training frames was not retained: despite stronger localization in some settings, it increased false move calls.

G: 97.4% original, 96.8% extra. Controlled clips: 54/56 and 80/81. Mixed: 22/22 and 69/73. Raw and tracked hit counts agree. The one absent frame was rejected, but all five fully occluded frames returned measurements. The tiny negative sample and possible distractor locks limit interpretation. See the training overlap and additional-box protocol below. Grayscale conversions are not black-ball footage.

K: 97.4% original, 98.7% extra. Mixed color 22/22 and 72/73, controlled color 54/56 and 80/81, raw and tracked. Four of five hidden frames were now predicted, one still accepted a measurement; the single absent label was correctly rejected. Gray scored 91.0% and 82.5% with measurements at all five hidden frames. No processing failures in either group. The image patch model has seen calibration data. These are not independent test results.

S: replaying the same K proposals with the horizontal tie-break only for competing grayscale patches retained both color scores and 71/78 original gray, improving gray additional checks to 130/154 (84.4%). This is an association replay, not a fresh pixel run. Two experimental grayscale retrains and their combinations were not shipped: improvements in patch classification did not reliably survive end-to-end move replay.

### Moves in the first 84 seconds

AP: mixed continuous 60/1/7 (98.4% precision, 89.6% recall), segmented 58/1/9. Controlled calibration improved from 35/5/20 to 37/2/18 (94.87% precision, 67.27% recall) replaying the same AP observations. Behind-the-back scored 15/0/5, between-the-legs 22/2/13. Two profile bounces around 9.4 and 12.5 s in `behind-back-01-002` were recovered. Three carries/held balls stopped counting: 16.4 s in `behind-back-01-000`, 9.25 s in `between-legs-01-000`, and 10.35 s in `between-legs-01-002`. In the first between-the-legs clip, review the transfers around 15.3 and 17.4 s and the marked 12.5 s hold. They still count as two extra detections and a miss. The same rules on AA grayscale still produced 37/6/18.

Latest AA/AB: continuous scored 60/1/7, segmented 58/1/9 for both color and grayscale. The confirmed rear-wrist catch recovered one profile turn in `behind-back-01-002` without adding a false call. Controlled color moved from 34/4/21 to 35/4/20 (13/1/7 behind the back, 22/3/13 between the legs); gray moved from 36/6/19 to 37/6/18. The controlled marks also need review: from 14.5 to 19.5 seconds of that clip, the player alternates same-side bounces and behind-the-back switches, not a switch on every bounce.

The rules replayed on G and K, with segment resets, scored 58/1/9 (TP/FP/FN; 98.3% precision, 86.6% recall). Crossover 26/0/0, between-the-legs 17/1/5, behind-the-back 15/0/4. Continuous calibration replay scored 60/1/7 (98.4%, 89.6%). The five nonconsecutive controlled segments scored 34/4/21 (89.5%, 61.8%). Reducing duplicate calls also reduces credited hits where the existing labels count closely spaced same-side bounces. This is a regression against those labels, not a benchmark pass.

### Different player: low transfer at the knee

One local licensed development clip (Pexels 6070826) shows a different player, low dribbles in slow motion, a red shirt and a reflective indoor court. The video review used 92 estimated boxes at 100 ms intervals, five complete between-the-legs transfers and a partial opening transfer. These were recorded separately before inspecting this run's predictions. They are not human-adjudicated labels. Repeating the clip kept the simulated webcam active for the browser controls test. Only the first 9.133 s are scored; there are no extra independent players or negative frames.

| Run | Visible ball locations | Live moves TP/FP/FN |
|---|---:|---:|
| PXA, 10 Hz browser analysis | 88/92 | 2/1/3 |
| PXA, simulated camera | 88/92 | 2/4/3 |
| PXB, camera with release check | 88/92 | 5/0/0 |
| PXC, camera with weak-match check only for fresh references | 89/92 | 5/0/0 |
| PXD, camera with weak-match check throughout fallback | 90/92 | 5/0/0 |
| PXE, premature reader timeout | 85/92 | 5/0/0 |
| PXF, timeout measured after processing | 89/92 | 5/0/0 |

PXE's first inference took 377 ms and triggered fallback with 152 duplicated frames in 443 attempts. PXF ran at 14.8 Hz, with no duplicated pixels among 467 attempts. The counts above use the first 9.133 s for identity and move scoring. These historical diagnostics are excluded from release evidence. Check [Pexels' data-use restrictions](https://help.pexels.com/hc/en-us/articles/900005880463-What-are-the-Terms-and-Conditions) before further use. No new Pexels clips were collected.

Separately, visual inspection of [Basketball-Basic Types of Dribbling by Mart570](https://commons.wikimedia.org/wiki/File:Basketball-Basic_Types_of_Dribbling.webm) ([CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)) showed multiple cuts, cropped players, and background players. The local overview sheet is a scaled frame selection; the clip was not admitted as a frontal holdout.

The earlier timing matcher credited a call ending at 1.0 s for a transfer beginning at 1.3 s. Do not interpret the first score as two cleanly timed detections. The release check also produced 5/0/0 on the saved PXA browser observations. On PXD the full-pass and verified-history nearest-frame counts were both 90/92 (97.8%); exactly sampled labels were 44/44 and 78/78 respectively. The first position lacked a track and another lacked an observation within 60 ms. Startup, camera sampling phase and dependency on a single scene limit comparison across runs.

### Simulated front camera (desktop Edge, 30 FPS source)

Use the five labeled MP4s joined in order, not a second conversion. A small frame number in the top four rows lets the test read the source time on the actual pixel-analysis canvas. No clock offset is optimized against labels. The browser requests a webcam and does one inference per analyzed frame while preview continues. The script checks fullscreen, portrait/landscape resize, pause/resume, export/counter agreement and camera release.

Before sharing one capture across detectors, the pose and object passes could see earlier pixels than the color search: the indexed canvas was a median 58 ms ahead of the session timestamp on one run. After the change the median was 13 ms on I. This is an alignment diagnostic, not a latency guarantee. Anyone with the local data can reproduce the comparison as follows:

```powershell
# Start local dev with ENABLE_LOCAL_VALIDATION=true. Use a new output name if the Y4M already exists.
$root = 'validation/local'
$mixed = "$root/manifests/mixed-moves-01-adjudicated-v2.json"
$clips = (Get-ChildItem "$root/videos/mixed-moves-01/*.mp4" | Sort-Object Name).FullName
python scripts/prepare-indexed-camera.py "$root/camera-indexed.y4m" @clips
$env:LIVE_CAMERA_MIN_SECONDS = '85'
$env:LIVE_CAMERA_INDEXED = '1'
python scripts/test-live-camera.py "$root/camera-indexed.y4m" "$root/test-session.json"
npm run validation:camera -- --manifest $mixed --session "$root/test-session.json" --frames "$root/test-session.frames.json" --preview-frames "$root/test-session.preview.json" --diagnostic-labels "$root/dec-check.json" --review-centers "$root/dec-transfer-centers.json"
```

For a local diagnostic run only, set `$env:LIVE_CAMERA_CANDIDATES = '1'` before the Python command. This opts into `/validation-runner?candidates=1` and retains all ranked proposals in the session file. The normal camera export omits them. `selectionMissesMs` groups full-pass visible misses by source timestamp: `unsampled` (no eligible sample), `notProposed` (no nearby candidate), and `notSelected` (a nearby candidate existed but the final point missed). These groups use the original nearest-frame matching, do not include preview points, and never change the score. They are omitted if candidate history is incomplete. A nearby proposal alone does not prove identity across a handoff.

For these exports append `--replay-candidates` to the `validation:camera` command with `--frames`. This reruns association and live events and adds `candidateReplay` alongside the original `ball` and `delivered` scores. This is a fixed-input diagnostic: detector outputs, preview readings, frame selection and crop history remain those of the saved session. Always repeat in the browser before accepting a change.

Two new end-to-end runs before the midline jitter adjustment delivered the following results. These are the same source with different camera sampling instants, not two independent videos.

| Session | Exact visible hits / sampled labels | Nearest hits / all 95 visible | Existing marks TP/FP/FN | Precision / recall | Visual center audit TP/FP/FN |
|---|---:|---:|---:|---:|---:|
| I | 39/41 (8/8 original + 31/33 extra) | 82/95 | 60/1/7 | 98.4% / 89.6% | 62/0/0 |
| J | 42/44 (9/9 original + 33/35 extra) | 83/95 | 61/1/6 | 98.4% / 91.0% | 61/2/1 |

Both sustained 12.05 analyzed FPS, averaging 48–49 ms inference; maximum sample gaps 102 and 91 ms. No live frame errors. Both reported one HTTP 404 in the console. On J the center audit missed the 37.4 s crossover and found extra between-the-legs calls around 49.43 and 54.59 s. On both runs the extra ball check at 60.5 s missed. The subsequent midline jitter adjustment recovered the 37.4 s crossover in replay: J now scores 62/1/5 on existing marks and 62/2/0 on the center review. I is unchanged in replay. The two extra calls and ball misses remain follow-up targets. The nearest-frame hit rate is only 86–87%; exact matches alone cannot establish 95% live accuracy.

K delivered 40/41 exact and 84/95 nearest on the primary track and 61/1/6 on manifest events (62/1/0 center audit). L and M added the preview refresh and a broader one-frame reversal check. The latter removed extra calls in I/J/K replay, but the original marks penalize some removed calls. M also allowed one confirmed wrist transfer across a brief occlusion, recovering a controlled behind-the-back at 5.8 s lost during K development.

| Session | Primary exact | Primary nearest | With marker exact | With marker nearest | Existing marks TP/FP/FN | Center audit TP/FP/FN |
|---|---:|---:|---:|---:|---:|---:|
| L | 41/41 | 88/95 | 65/65 | 90/95 | 60/1/7 | 62/0/0 |
| M | 35/35 | 89/95 | 59/59 | 89/95 | 60/1/7 | 62/0/0 |
| N | 48/48 | 86/95 | 67/67 | 88/95 | 60/1/7 | 62/0/0 |
| O | 47/47 | 85/95 | 77/77 | 91/95 | 60/1/7 | 62/0/0 |
| P | 53/53 | 86/95 | 76/76 | 92/95 | 60/1/7 | 62/0/0 |
| S | 48/49 | 87/95 | 75/76 | 90/95 | 60/1/7 | 62/0/0 |
| T | 41/42 | 87/95 | 83/84 | 93/95 | 60/1/7 | 62/0/0 |
| U | 47/47 | 82/95 | 78/78 | 91/95 | 60/1/7 | 62/0/0 |
| V | 44/45 | 85/95 | 82/83 | 94/95 | 60/1/7 | 62/0/0 |
| W | 51/53 | 86/95 | 80/82 | 90/95 | 60/1/7 | 62/0/0 |
| X | 41/41 | 86/95 | 75/75 | 92/95 | 60/1/7 | 62/0/0 |
| Y | 43/44 | 86/95 | 77/78 | 93/95 | 60/1/7 | 62/0/0 |
| Z | 45/47 | 87/95 | 76/78 | 91/95 | 60/1/7 | 62/0/0 |
| AB | 53/54 | 88/95 | 75/76 | 91/95 | 60/1/7 | 62/0/0 |
| AC | 50/51 | 86/95 | 76/77 | 91/95 | 60/1/7 | 62/0/0 |
| AD | 43/44 | 84/95 | 77/78 | 93/95 | 60/1/7 | 62/0/0 |
| AH | 44/45 | 87/95 | 81/82 | 93/95 | 60/1/7 | 62/0/0 |
| AK | 54/54 | 85/95 | 83/83 | 93/95 | 60/1/7 | 62/0/0 |
| AL | 44/45 | 84/95 | 72/73 | 89/95 | 60/1/7 | 62/0/0 |
| AO | 47/47 | 83/95 | 88/88 | 93/95 | 60/1/7 | 62/0/0 |
| AQ | 31/31 | 71/95 | 34/34 | 71/95 | 60/1/7 | 62/0/0 |
| AR | 38/38 | 79/95 | 58/58 | 83/95 | 60/1/7 | 62/0/0 |
| AS | 40/40 | 80/95 | 57/57 | 84/95 | 60/1/7 | 62/0/0 |
| AT | 49/50 | 88/95 | 67/68 | 88/95 | 60/1/7 | 62/0/0 |
| AV (production build) | 38/38 | 85/95 | 69/69 | 91/95 | 60/1/7 | 62/0/0 |

AV ran the production bundle on the local validation route in desktop Edge with the AU fusion change. It sustained 14.1 FPS (50 ms mean, 141 ms maximum gap) through fullscreen, resize, overlay toggle, pause/resume and camera release. Verified history retained 999 of 1,002 attached readings and localized 22/22 original and 69/73 additional positions. Primary passes alone scored 21/22 and 64/73. One run over 95% is not a reliability guarantee. The browser reported a 404 and 500, including a failed Vercel Insights script request; middleware reported missing local Supabase settings. No camera frame or page exceptions occurred. This did not exercise the signed-in route or a physical phone.

AS/AT tested deferring one object-model pass on a strong appearance match following a slow frame. AS deferred 4 of 913 player frames (12.29 FPS, 163 ms maximum gap); AT deferred 198 of 1,072 with a lower contrast threshold (14.21 FPS, 148 ms maximum gap). AT verified 959 of 961 attached readings; 606 supplied distinct frames. Both had the same localization counts with verified history as with all marker updates. The 83.5 s exact-frame miss on AT was a patch detection. These variable-speed runs on one desktop do not establish a speedup on other devices. They precede the AU fusion change.

AQ failed the runtime floor at 8.8 FPS (105 ms mean, 231 ms maximum sample gap). Only 105 intermediate readings passed verification. AR checked the age of the captured image separately from completion time and rejected oversized motion in fusion. At 12.9 FPS (66 ms mean, 143 ms maximum gap), 917 readings passed verification, but only 479 added distinct source frames. The runs have different processing speeds and cannot establish a causal performance gain. All exact-sample hits do not imply full ball coverage.

AN still repeated preview indices despite a 34 ms minimum between preview captures. The earlier pixel-analysis order was discarded. AO restored the original order, required 50 ms between preview captures and kept the pose sanity checks. It sustained 15.0 FPS with 43 ms average full inference and a 117 ms maximum sample gap. No player crop was accepted until source frame 287, when the player had entered. Of 1,086 attached readings, 1,082 passed verification. Verified history scored 22/22 original and 71/73 extra with 1,975 distinct frames, versus 1,134 on full passes alone. The browser controls and camera release checks passed; no page errors, one console HTTP 404. This is a simulated camera, not a phone.

AK included the size check and floor rebound. At 15.08 full passes per second, 1,094 of 1,103 intermediate observations passed verification. AL included motion support at a visible outside wrist, and rejected vertically collapsed player poses. It ran at 14.53 FPS with 1,045 of 1,052 intermediate readings verified. Verified history matched the marker counts on both runs. Sometimes a marker captured late in one pass and the next full pass read the same source frame, missing a fast bounce. AM moved the pixel analysis earlier and rejected nearly horizontal poses, preventing an empty-court track. Its preview frame index repeated, so the camera evaluator rejected AM. No score is reported for it.

AD tried a slightly earlier preview read. It added the same 693 distinct verified frames as AC; the timing change was not retained. AH tested the motion-supported hip fragment recovery. At 15.07 full passes per second, 44 ms mean inference time and 104 ms maximum gap, AH verified 1,081 of 1,089 attached samples; 730 added distinct frames. The verified history localized 22/22 original and 71/73 additional positions, while full passes alone hit 19/22 and 68/73. AH preceded the size and floor changes. These are different sampling phases, not independent sources.

AC included the low-release, partial-start and distant appearance checks. The 85 s run sustained 15.09 analyzed FPS, with an 83 ms maximum gap. Verified history scored 21/22 original and 70/73 additional visible locations. Of 1,090 verified readings, 693 added distinct frames beyond full inference. On six previously saved camera sessions the move changes also preserved the same 60/1/7 and 62/0/0 results.

AB is a fresh 85 s simulated camera session with the moving-patch rule, fragment check and rear-wrist catch. At 15.09 FPS it averaged 46.7 ms per full pass, maximum sample gap 89 ms. The verified history retained 1,081 of 1,094 attached readings and localized 21/22 original and 70/73 additional marks (95.8% combined, 75/76 exact). The nearest-frame score on full passes alone was 92.6%. Four visible checks still failed, including the partly hidden ball at 44.5 s. No page errors or failed requests were recorded; the console reported one HTTP 404. Existing marks, visual center audit and replay had the same respective totals as Z.

S tested the horizontal patch tie-break. T/U also applied the local shadowed-fragment search to marker-only updates. With the same settings on the same source, T/U delivered 14.89/14.74 full passes per second (98/105 ms maximum gaps). With the marker enabled, both hit 21/22 original checks, plus 72/73 and 70/73 extra, respectively. The full tracking passes alone hit 87/95 and 82/95. T missed a partially occluded ball at 44.5 s on the exact source frame. Fullscreen, pause/resume, counter and camera release checks passed. This repeated calibration result does not establish 95% accuracy on an unseen source.

X skipped redundant patch and roundness searches on confident object boxes. Y also captured the intermediate image after pose when at least 26 ms had elapsed. Z added a check against motion-only reversals. Mean full-pass times were 48, 46 and 49 ms at about 14.9 FPS. With the stricter verified-history check the same 92, 93 and 91 positions localized, respectively. These are successive development settings, not independent repetitions of one configuration.

N raised the live rate and refreshed after full analysis. O/P sampled the marker image earlier, immediately after the two model passes where possible. O/P used identical settings on the same recording. At 14.78/14.88 full inferences per second, the longest gaps were 117/97 ms. The two runs supplied 1,873/1,904 distinct indexed player frames with updates, versus 1,143/1,169 without them. With refreshes, original checks were 20/22 and 21/22, extra checks 71/73 and 71/73. The combined 95.8% and 96.8% do not show that the main track or either source independently meets 95%. The lone absent instant lacked a matching player crop. The camera tests passed fullscreen, rotation, pause/resume and export checks, with one HTTP 404 per run and no page errors.

O/P each delivered 26 crossover, 19 between-the-legs and 17 behind-the-back calls. Against existing marks, crossover scored 26/0/0, between-the-legs 18/1/4 and behind-the-back 16/0/3; the final call was in an excluded boundary. Precision 98.4%, recall 89.6%. Do not substitute the secondary review for the supplied labels.

Starting with V, ball-only readings can refine the trajectory even with the overlay disabled. The browser test switched the overlay off for three seconds and verified that samples still reached the exported history. V/W sustained 14.78/14.72 FPS with 102/107 ms maximum gaps. Of 1,071/1,068 attached readings, 1,066/1,058 passed the next-pose checks. With verified readings the original and additional scores were 22/22 + 72/73 and 21/22 + 69/73, respectively, identical to the marker counts on these runs. W missed the 91/95 minimum. Both runs missed the partially occluded ball at 44.5 s.

The optional `--preview-frames` argument adds `withPreview` (all marker updates) and, when linked observations exist, `motionHistory` (only updates checked against the next measured pose). If both passes read the same source frame, the primary observation wins regardless of accuracy. The comparison measures sampled locations, not the duration of a stale marker on the display. Only verified updates can refine an existing crossing. No camera FPS, localization or center-audit result overrides the existing move marks.

The camera diagnostic reports **delivered** events separately from current-code **replay** of the same measured positions. It never affects the release gate. The optional review file maps each supported class to an increasing array of absolute event-center times in seconds. These were estimated from local 10 Hz source-frame sheets (no detection overlays) after seeing detector errors. This is a development audit, not a blind or independently adjudicated replacement for the manifest. It checks centers within 300 ms and includes the last transfer at 83.45 s, excluded by the segmented benchmark. It counts 26 crossovers, 19 between-the-legs and 17 behind-the-back.

On I, unmatched manifest labels began at 47.3, 50.4, 51.0, 54.5, 63.0, 66.0 and 69.1 seconds. Review the surrounding sequences: some include same-hand bounces or two labels around one switch. At 63.35 s the receiving wrist and wide stance suggest between-the-legs, while the manifest says behind-the-back. The controlled clip `between-legs-01-002` also has 16 marked events from 11.9 s onward but only about six visible switches. Resolve these discrepancies with independent annotation before interpreting the recall gap. At least 64 of 67 matches are needed for 95% recall. If the secondary review is correct, it contains just 61 eligible handoffs after exclusions, even before checking their class. Do not tune duplicate calls to close this gap.

When `--review-centers` is supplied, `labelAgreement` also compares the two sets of annotations without reading predictions. Here, 62 reviewed centers minus one excluded center gives 61 eligible. Of those, 60 agree with the manifest on class and time, one differs on class at 63.35 s, and six marks have no separate reviewed center (47.3, 50.4, 51.6, 54.5, 66.0 and 69.1 s). There are zero unmatched reviewed centers. All seven AB misses are therefore disputed. This is not a finding of perfect detection: neither set is an independent test.

For a second review on this workstation, open the ignored `validation/local/review-switches.html`, complete each window and save its export in the same local folder. Append `--review-notes validation/local/mixed-moves-01-review-notes.json` to the camera command. The optional `windowReviews` compares label centers inside each reviewed window, reports same-hand bounces separately and leaves agreement null for unclear windows. The original score is unchanged. Missing local files are not shipped with the repository.

Additional visual review used consecutive 30 FPS source frames without overlays. Times are absolute; left/right refer to the image, not the player's anatomical side. These are review notes, not revised labels.

| Window (s) | Source observations |
|---|---|
| 46.9–48.67 | Same-side bounce around 47.47, then one left-to-right passage near 48.0. |
| 50.2–52.5 | Two bounces on the left at approximately 50.53 and 51.03; one left-to-right passage near 51.57. Three marked intervals. |
| 54.1–55.87 | Left bounce around 54.6 and one passage around 55.13, not two switches. |
| 63.0–64.03 | Releasing wrist in front, ball passes between knees around 63.33 and emerges behind the receiving leg. Review class with a second annotator. |
| 65.7–67.47 | Same-side bounces at 66.0 and 66.5, then one behind-the-back transfer around 67.17. |
| 68.6–70.37 | One right-to-left transfer around 68.93; the player continues bouncing on the left through 69.9. |

The exact ball metric covers only labeled visible instants sampled with a player crop, not all camera frames. Nearest-frame scoring uses the standard 60 ms timestamp tolerance; a neighboring 30 FPS frame can differ by more than a ball radius during a fast handoff. Neither metric validates black basketballs, other players, unseen environments, or real phone performance.

## Earlier live MVP calibration (A–D) | 2026-12-15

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

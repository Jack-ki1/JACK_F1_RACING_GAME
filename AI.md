# Jack Race AI Architecture & Engineering Reference

This document details every AI, neural network, physics surrogate, strategy forecaster, and adaptive telemetry system currently implemented in **Jack Race**. All real-time inference loops run on zero-allocation pre-allocated `Float32Array` buffers in the browser alongside `requestIdleCallback`-deferred telemetry aggregation so frame times remain stable at 60+ FPS across desktop, tablet, and mobile devices.

---

## 1. Real-Time Execution & Performance Pipeline

| Stage | Cadence | Execution Target | Memory Strategy |
| :--- | :--- | :--- | :--- |
| **Neural Driver Policy & PINN Surrogate** | 120 Hz (`2` physics substeps / frame) | Synchronous inside `F1PhysicsController.stepSingle` & `AiFieldManager.step` | Zero heap allocation (`Float32Array` & scratch structs `_policyState`, `_surrogateIn`, `_surfaceQuery`, `_sharedIn`) |
| **Dynamic Track Surface Evolution** | 120 Hz (Player + 10 AI agents) | `TrackEvolutionField` ring buffer (`256` spatial bins) | Fixed `Float32Array` arrays (`rubber`, `marbles`, `wetness`) |
| **HUD, Standings, Strategy & Engineer Brief** | Idle / ~6–10 Hz | `RaceEngine.scheduleIdleAiTelemetry` via `window.requestIdleCallback` | Pre-allocated `cachedAiTelemetry` and `cachedEngineerSnap` objects |
| **Per-Circuit Persistent AI Learning** | Every 2s + lap/race end | `TrackLearningAnalyzer` via `requestIdleCallback` (`timeout: 1500ms`) | Incremental counters persisted in `localStorage` (`jackrace_ai_track_learn_v1`) |

Real per-step neural + surrogate evaluation latency is timed directly around `computeNeuralAutopilot` + `evaluatePhysicsSurrogate` and reported in telemetry as `aiInferenceMs` (typically `< 0.05 ms` on modern CPUs).

---

## 2. Autonomous Racing Policy Network (`src/engine/ai/neuralDriverPolicy.ts`)

Drives both the **10 era-matched AI grid opponents** (`AiFieldManager`) and the **in-race Robot AI takeover mode** (`physics.autopilot`, toggled via the HUD Robot AI button or `P` key).

### Network Topology
- **Architecture**: Multi-Layer Perceptron `[18 -> 32 -> 24 -> 4]` with `tanh` hidden activations and `Float32Array` weights (`W1`, `B1`, `W2`, `B2`, `W3`, `B3`).
- **Structured Domain Priors**: Seeded weights encode out-in-out apex anticipation (`W1[0]`), track-centering force (`W1[1]`), curvature-triggered braking (`W1[2]`), and overtake pull-out triggers (`W1[3]`).

### 18-Dimensional Input State Vector (`NeuralDriverState`)
1. `speedNorm`: longitudinal speed normalized to `95 m/s` (`~342 km/h`)
2. `lateralNorm`: lateral track offset normalized to track half-width (`±7.0 m`)
3. `headingErrRad`: angular heading error relative to spline forward tangent
4–8. `curv15`, `curv35`, `curv65`, `curv110`, `curv160`: `tanh`-scaled upcoming curvature lookahead at `15m`, `35m`, `65m`, `110m`, and `160m`
9. `grade`: longitudinal slope gradient (`tangent.y * 3.0`)
10. `tireWearNorm`: remaining tire rubber (`0..1`)
11. `ersNorm`: remaining MGU-K battery state of charge (`0..1`)
12. `frontGapNorm`: proximity to nearest car ahead (`0..50m`)
13. `frontRelLatNorm`: lateral alignment relative to car ahead
14. `frontClosingNorm`: closing velocity delta (`(mySpeed - frontSpeed) / 30`)
15. `rearGapNorm`: proximity to nearest chasing car behind (`0..40m`)
16. `leftClearNorm`: left-lane side-by-side clearance (`0..1`)
17. `rightClearNorm`: right-lane side-by-side clearance (`0..1`)
18. `drsAvailable`: binary flag for active straight-line DRS zone

### 4-Dimensional Continuous Action Output (`NeuralPolicyAction`) & Racecraft Logic
- **Racing Line Synthesis**: Computes an **out-in-out apex lateral target** (`-5.1m .. +5.1m`) from `curv35`, `curv65`, and `curv110`, modulated by the `apexAdherence` capability slider and blended with the MLP lateral residual (`_out[0]`).
- **MARL Overtake & Defensive Shift**: Pulls out of dirty air (`passSwing` modulated by `aggression`) toward whichever flank has higher `leftClearNorm` / `rightClearNorm` when closing inside `attackGapThreshold`; covers the inside defensive line when `rearGapNorm` drops before corner entry; clamps steering away from occupied side-by-side cars.
- **Braking & Corner Speed Envelope**: Computes corner speed cap `sqrt(26.5 / peakLookCurv)` scaled by `tireWearNorm`, `brakingPrecision`, `tireConservation`, and `neuralPaceScale`, outputting smooth `throttle`, `brake`, `steerCmd`, and straight-line `ersDeploy`.

---

## 3. Physics-Informed Neural Dynamics Surrogate (`src/engine/ai/neuralPhysicsSurrogate.ts`)

Approximates complex tire thermodynamics, aero wake turbulence, and ground-effect ride suction in microseconds without running full CFD or finite-element tire meshes.

### Network & Sub-Models
- **Architecture**: Compact `[10 -> 16 -> 12 -> 4]` `Float32Array` `tanh` MLP consuming speed, lateral slip, longitudinal G, wear, thermal delta, compound (`Soft` / `Medium` / `Hard`), weather (`Dry` / `Overcast` / `Wet`), traffic proximity, slope grade, and DRS state.
- **Tire Thermal Bell Curve (`updateTireThermals` & `getCompoundOptimalTempC`)**:
  - Models friction heating from lateral slip, heavy braking, and cornering energy minus airflow/wet cooling (`24°C–132°C`).
  - Operating windows: **Soft** (`86–108°C`, peak `97°C`), **Medium** (`82–104°C`, peak `93°C`), **Hard** (`78–100°C`, peak `89°C`).
  - **32% Wear Cliff**: Above `32%` wear life, grip degrades gradually (`0.94 -> 1.00`); below `32%`, a non-linear cliff penalty (`0.72 -> 0.94`) rapidly punishes worn rubber.
- **Era-Specific Dirty Air vs. Slipstream Tow**:
  - Following within `1.2m–28m` laterally aligned behind another car triggers **corner dirty-air front downforce loss** (up to `-24%`) scaled by era wake sensitivity (`2017 = 1.25x`, `2009 = 1.15x`, `2022 = 0.85x`, `2026 = 0.72x` active ground-effect era).
  - On straights, the same wake reduces aerodynamic drag (`slipstreamDragMult` down to `0.83`), generating up to `+18 km/h` slipstream tow velocity.
- **Ground-Effect Suction (`groundEffectGain`)**: Adds high-speed and downhill-compression floor suction (`2022` and `2026` Venturi eras receive a `1.04` baseline multiplier).

---

## 4. Dynamic Track Surface Evolution (`src/engine/ai/trackEvolution.ts`)

Maintains a **256-bin spatial ring** around the active circuit updated live by every pass of the player car and all 10 AI racers:
- **Racing-Groove Rubbering-In** (`|lateral| < 4.4m`): Builds dark rubber along the racing line (`0% -> 100%`), granting up to **+5.5% mechanical grip** in dry conditions.
- **Off-Line Marble Accumulation** (`4.2m <= |lateral| <= 7.2m`): Cars running on the groove shed rubber marbles outward, penalizing wide off-line overtakes by up to **-6.5% grip**.
- **Wet-to-Dry Groove Evolution**: In `Wet` races, tire passes displace surface water off the main racing groove (`avgDryness`), recovering up to **+8% dry-line grip** as laps progress.

---

## 5. AI Race Engineer & Pit Wall (`src/engine/ai/raceEngineer.ts`)

Forecasts tire cliff timing, pit windows, and answers natural-language strategy queries during races.
- **Sliding-Window Wear Regression (`updateWearForecast`)**: Samples remaining `tireWear` every `250m` of track distance, smoothing instantaneous wear-per-lap (`0.72` prior + `0.28` sample) to calculate exact **`lapsToCliff`** until the `32%` grip cliff.
- **Dynamic Pit Window & Priority Live Radio Briefs (`generateLiveBrief`)**: Surfaces prioritized real-time radio alerts (`BOX NOW` at `<=35%` wear, thermal overheating `>109°C`, high dirty-air wake loss `>=9%`, active Tow + DRS overtake windows, drying wet groove updates, and gap ahead).
- **Natural-Language Pit Wall Q&A (`answerPitWallQuery`)**: Parses player radio questions across 6 intent domains (`tire/cliff`, `pit/undercut/strategy`, `track/weather/rubber`, `gap/position`, `ers/drs/wake`, `coach/corner mistakes`) using live telemetry context.

---

## 6. Player Skill Modeling & Adaptive Co-Pilot (`src/engine/ai/driverCoach.ts`)

Real-time telemetry anomaly detector and skill-adaptive shared-control safety net:
- **Telemetry Anomaly Scoring (`analyzeTelemetry`)**: Continuously scores **Braking** (`30%`), **Racing Line** (`30%`), **Throttle Traction** (`22%`), and **Consistency** (`18%`) into a `0..100` `driverSkillScore`. Detects and flags:
  - Late-braking entry overspeed (`+km/h` over safe corner speed)
  - Front lockup spikes (`brake > 0.85` + `slipAmount > 0.32`)
  - Corner-exit wheelspin (`throttle > 0.82` + `slipAmount > 0.45`)
  - Missed apexes (`lineErr > 2.7m`) and clean high-carry exits
- **Shared-Control Co-Pilot (`computeSharedControlBlend`)**: When enabled in Pause Settings, scales maximum AI intervention inversely with player skill (**~54%** ceiling for Rookies down to **~10%** for Aces) and activates *only* when slip risk, off-track excursion, or yaw angle spikes—gently blending steering, feathering spin-inducing throttle, or stabilizing extreme barrier approaches without taking away normal driving feel.

---

## 7. Multi-Agent Era-Matched AI Field (`src/engine/aiField.ts`)

Simulates **10 independent AI rivals** (`AI_ROSTER`) running full spatial awareness and strategy:
- **Automatic Era & Spec Matching**: Calls `aiField.setEra(eraId)` whenever the player switches eras (`2026`, `2022`, `2017`, `2009`, `2004`), dressing the entire grid in matching era aerodynamics with 10 distinct liveries, helmet designs, aero sidepod/wing kits, and pace biases (`0.92x–1.03x`) scaled by selected difficulty (`Rookie`, `Pro`, `Ace`).
- **Autonomous Race Systems**: Each AI manages slipstream drafting, DRS activation, MGU-K harvest/deploy, tire wear, and a `2.3s` autonomous pit stop whenever wear drops below `45%` on races of 5+ laps.

---

## 8. Post-Race Learning & Hybrid Implementation System (`src/engine/ai/trackLearningAnalyzer.ts` & `src/components/TuneAiSection.tsx`)

Turns every human lap, Robot AI lap, and finished race into persistent circuit-specific setup and AI recommendations.

### How Post-Race AI Learning Works
1. **Per-Circuit Telemetry Accumulation (`TrackLearningAnalyzer`)**: Records peak speed, minimum corner speed, tire peak temperature, braking lockup duration (`lockupEvents`), corner slip spikes (`slipSpikes`), curb strike duration (`curbStrikes`), maximum dirty-air wake loss, peak slipstream gain, groove rubber percentage, and latest race outcome (`finishPos`, `bestLapMs`, `remainingTireWear`, `overtakes`, `driverSkillScore`).
2. **Fresh Post-Race Deltas**: At the end of every Grand Prix or Qualifying session (or when exiting/pausing after driving), `RaceEngine` commits `recordCompletedRace(...)` and increments `analysisVersion` in React state so **Tune AI** refreshes immediately with updated findings for that exact circuit.
3. **12-Point Engineering Report (`buildTrackAiAnalysisReport`)**: Combines circuit spline geometry (`longestStraightM`, `heavyBrakingZones`, `hairpinCorners`, `highSpeedSweepers`, `maxGradePct`) with post-race telemetry to output tailored recommendations across **Aerodynamics, Braking, Suspension, Gearbox, Differential, Powertrain & ERS, Tires & Strategy, Racecraft & Wake, Surface Evolution, Neural Policy Calibration, and Driver Coach Synergy**.

### Hybrid Implementation Controls (Manual Approval + Auto-Apply)
- **Global One-Tap Apply & Undo Rollback**: Click **"Apply Optimal AI & Setup"** in `TuneAiSection` to apply the complete optimal car setup (`CarTuningSetup`), all 6 AI capability sliders (`AiTuningCapabilities`), and optimal tire compound at once—with an **"Undo"** button backed by a captured `BaselineSnapshot` (`carSetup`, `aiTuning`, `copilotAssist`, `tireCompound`).
- **Per-Recommendation One-Tap Apply**: Inside the **Analysis (12)** list, every individual recommendation renders an executable `actionPatch` button (showing `Applied` once live state matches the recommendation), letting you apply only the specific wing, brake bias, ride height, diff lock, ERS, tire, or AI slider tweaks you want.
- **Auto-Apply After Races Toggle**: Controlled via `settings.autoApplyAiRecommendations`. When enabled, finishing a race automatically runs `buildTrackAiAnalysisReport` against the brand-new post-race telemetry and applies the optimal car setup, AI capability sliders, and tire compound immediately—or leave it off for deliberate hybrid review.

# Jack Race Simulation, AI & Engineering Architecture

This document accurately describes the simulation clock, reduced-order vehicle dynamics, era rulesets, heuristic AI planners, and telemetry coaching implemented in **Jack Race**. Note: Jack Race uses **deterministic analytical physics and hand-tuned heuristic controllers**—not trained neural network checkpoints or CFD surrogates.

---

## 1. Fixed-Step Execution Pipeline

| Stage | Cadence | Implementation | Notes |
| :--- | :--- | :--- | :--- |
| **Authoritative Simulation Clock** | Fixed `120 Hz` (`dt = 1/120 s`) | `src/simulation/SimulationClock.ts` | Bounded frame accumulator (`<= 0.1 s`, max `12` steps/frame); surfaces **Performance Mode** if frame delta exceeds budget instead of altering physics pace |
| **Shared Vehicle Solver** | `120 Hz` | `src/simulation/VehicleModel.ts`, `WheelContact.ts`, `TireModel.ts`, `Powertrain.ts`, `AeroModel.ts`, `CollisionWorld.ts` | Drives both Player and all 10 AI rivals through the same reduced-order 4-wheel model |
| **Race Control & Timing** | `120 Hz` | `src/simulation/RaceControl.ts`, `src/domain/timing.ts` | 5-light start + jump-start detection, track-limit warnings/penalties, pit limiter & box service, Yellow/VSC/SC/Blue flags, sector & theoretical-best timing |
| **Track Surface Evolution** | `120 Hz` | `src/engine/ai/trackEvolution.ts` | 256-bin spatial ring (`rubber`, `marbles`, `wetness`) updated by player and AI passes |
| **HUD & Telemetry Export** | Idle / ~10–15 Hz | `RaceEngine.scheduleIdleAiTelemetry` (`requestIdleCallback`), `ReplayRecorder.ts` | Zero per-tick heap churn in hot physics loops; captures replay frames at `25 Hz` |

---

## 2. Shared Reduced-Order Vehicle Model (`src/simulation/`)

Both human drivers and AI opponents operate strictly by issuing continuous control commands (`throttle`, `brake`, `steerCmd`, `ersDeploy`, `drsRequest`, `pitRequest`) to `stepVehicleDynamics`:

- **`WheelContact.ts`**: Computes 4-wheel contact vertical normal loads (static weight + speed/setup aero downforce + longitudinal pitch & lateral roll load transfer), combined-slip longitudinal/lateral tire forces, and curb/runoff/grass/gravel/puddle surface multipliers.
- **`TireModel.ts`**: Compound thermal operating windows (**Soft** `86–108°C`, **Medium** `82–104°C`, **Hard** `78–100°C`), rain/wet puddle crossover, and non-linear **32% wear cliff**.
- **`Powertrain.ts` & `src/domain/rulesets.ts`**: Data-driven era specifications:
  - `2026` (**Game Spec** — fictionalized interpretation): active low-drag/high-downforce wing modes, 350 kW MGU-K ERS + DRS zones.
  - `2022`: Venturi ground-effect baseline, 120 kW ERS + DRS.
  - `2017`: wide-track high-downforce aero + 120 kW ERS + DRS.
  - `2009`: KERS-only (`~6.7 s/lap` boost allowance, no DRS).
  - `2004`: lightweight V10 with grooved tires, **zero** ERS/KERS and **zero** DRS.
- **`AeroModel.ts`**: Front/rear wing & ride-height downforce, dirty-air downforce loss behind cars ahead, and straight-line slipstream drag reduction.
- **`CollisionWorld.ts`**: Multi-car impulse resolution and barrier impacts accumulating wing/floor damage and high-speed puncture risk.

---

## 3. Heuristic AI Planning & Racecraft (`src/ai/`)

- **`RacingLinePlanner.ts`**: Computes lookahead track curvature (`15 m`–`160 m`), braking target speed, apex entry/exit lateral offsets constrained inside legal track bounds (`±7.0 m`), and emergency recovery lines.
- **`RacecraftPlanner.ts`**: Evaluates side-by-side clearance, slipstream overtake opportunities, inside defensive positioning, yellow/SC caution speed caps, blue-flag yield behavior, and tire/fuel pit windows.
- **`DriverController.ts` & `DifficultyProfiles.ts`**: Converts planned targets into smooth actuator commands according to deterministic difficulty profiles (`Rookie`, `Pro`, `Ace`)—differing by reaction delay, pace ceiling, cornering risk, tire conservation, and mistake rate rather than hidden speed cheats.
- **Empirical Approximations (`src/engine/ai/empiricalPhysicsApproximation.ts`, `heuristicDriverPolicy.ts`)**: Deterministic heuristic policy and empirical tire/wake lookup curves replacing legacy synthetic-neural naming.

---

## 4. Coaching, Pit Wall & Post-Race Analysis (`src/engine/ai/`)

- **`driverCoach.ts`**: Evaluates braking precision, racing line error, throttle traction, and consistency into a `0..100` Driver Skill Score and optionally provides bounded **Adaptive Co-Pilot** stability assistance during oversteer/excursion events.
- **`raceEngineer.ts`**: Regresses remaining tire wear to predict **laps to 32% cliff**, surfaces live pit window alerts, and answers Pit Wall text queries across tire, strategy, track grip, gap, ERS/DRS, and driving-coach domains.
- **`trackLearningAnalyzer.ts`**: Accumulates per-circuit driving telemetry across sessions in `localStorage` and generates 12-item setup and AI capability recommendations (`buildTrackAiAnalysisReport`), with one-tap apply/undo and optional post-race auto-apply.

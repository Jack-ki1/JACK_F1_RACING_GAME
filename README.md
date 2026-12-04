# Jack Race

A fast, readable, browser-native 3D open-wheel racing game built with **React**, **TypeScript**, **Three.js**, and **Tailwind CSS**.

Built around a deterministic **120 Hz fixed-step simulation core** (`src/simulation/`), where player physics, 10 AI rivals, race control, track limits, pit strategy, telemetry replay, and UI all read from the same authoritative state.

---

## Key Features

- **Under-30-Second Quick Race & Focused Paddock:** Launch straight into a 3-lap Monza race from `HomePage` via **Quick Race**, or enter the 3-tab Paddock for full circuit, car era, strategy, and 3D showroom inspection.
- **Deterministic 120 Hz Fixed-Step Simulation & Shared AI Dynamics:** `SimulationClock` (`1/120 s` fixed step) drives both the player car and AI opponents through the same 4-wheel `VehicleModel`, `WheelContact`, `TireModel`, `Powertrain`, `AeroModel`, and `CollisionWorld`.
- **Enforced Era Rulesets (`src/domain/rulesets.ts`):**
  - `JR-26` (**2026 Game Spec**): Explicitly labeled game-spec active aero + 350 kW MGU-K hybrid + DRS.
  - `JR-22` (**2022–2025**): Ground-effect Venturi aero + ERS + DRS.
  - `JR-17` (**2017–2021**): Wide-track high-downforce aero + ERS + DRS.
  - `JR-09` (**2009–2013**): KERS-only (6.7 s/lap) without DRS, V8 audio synthesis.
  - `JR-04` (**2000–2005**): 600 kg V10 with grooved tires, no DRS, and no hybrid deployment.
- **30 Circuits (`25` GP + `5` Multi-Level Custom Venues):** Loads validated GeoJSON geometry + Open-Meteo Copernicus DEM elevation in a Web Worker (`TrackWorker.ts`) with **35 embedded offline fallback outlines** (`src/data/fallbackOutlines.ts`), spatial hash bridge disambiguation (`TrackSpatialIndex`), explicit source status badges (`ready | cached | procedural | unavailable`), and zero silent track swaps.
- **Race Control, Replay Telemetry & Local IndexedDB Persistence:** 5-light start sequence + reaction time/jump-start penalties, track-limit warnings, Yellow/VSC/SC/Blue flags, post-race telemetry scrubber with incident jumps & replay JSON export, and IndexedDB profile/ghost backup & restore.
- **Multi-Device Controls:** Keyboard, Gamepad API, Touch Control Buttons, Rotary On-Screen Steering Wheel, and calibrated Tilt/Gyro controls, plus `ModalShell` focus trapping, reduced-motion, and high-contrast HUD options.

---

## Local Development & Verification

```bash
# 1. Install dependencies (Node 20+)
npm ci

# 2. Start dev server (http://localhost:3000)
npm run dev

# 3. Run unit tests (simulation determinism, timing, tires, eras, AI, persistence)
npm test

# 4. Typecheck & build production bundle
npm run lint
npm run build
```

---

## Project Structure

```text
├── .github/workflows/ci.yml   # GitHub Actions npm test + lint + build CI
├── vercel.json                # Vercel Vite build, SPA rewrite, /models caching & headers
├── public/models/             # Bundled logo-free 2026 GLB mesh (car_model.glb)
├── NOTICE.md & LEGAL.md       # Asset provenance, non-affiliation & open-data licenses
├── AI.md                      # Fixed-step simulation, vehicle physics & planner reference
├── tests/                     # Node.js test runner specs (simulation, rules, track, persistence)
└── src/
    ├── app/                   # AppShell, phaseRouter, modalManager, onboardingStore
    ├── domain/                # Authoritative vehicle, track, timing, race state & era rulesets
    ├── simulation/            # 120 Hz clock, VehicleModel, WheelContact, TireModel, RaceControl, ReplayRecorder
    ├── ai/                    # RacingLinePlanner, RacecraftPlanner, DriverController, DifficultyProfiles
    ├── track/                 # TrackAssetSchema, TrackValidator, TrackSpatialIndex, TrackWorker, TrackLoader
    ├── rendering/             # Three.js CameraRig, CarRig, Effects, AudioBus, RaceRenderer
    ├── engine/                # RaceEngine coordinator, physics/AI/track adapters & Web Audio
    ├── persistence/           # Schema migrations, IndexedDB lapStore, settingsStore & JSON export/import
    └── ui/ & components/      # Persistent HUD, alerts, modal shell, calibration, paddock & showroom
```

---

## Legal & Open-Data Attribution

See [`NOTICE.md`](./NOTICE.md) and [`LEGAL.md`](./LEGAL.md) for license boundaries and attribution:
- **Circuit Geometry:** `bacinger/f1-circuits` (MIT) & OpenStreetMap contributors (ODbL 1.0).
- **Elevation:** Copernicus DEM GLO-90 via Open-Meteo (CC BY 4.0).
- **Code License:** [MIT License](./LICENSE).

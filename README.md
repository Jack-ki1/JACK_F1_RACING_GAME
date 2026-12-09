# Jack Race

A fast, readable, browser-native 3D open-wheel racing game built with **React**, **TypeScript**, **Three.js**, and **Tailwind CSS**.

Built around a deterministic **120 Hz fixed-step simulation core** (`src/simulation/`), where player physics, 10 rival cars, race control, track limits, pit strategy, telemetry replay, and UI all read from the same authoritative state.

---

## Key Features

- **Under-30-Second Quick Race & Paddock / 3D Garage:** Launch straight into a Monza session from `HomePage` via **Quick Race**, inspect and repair components in the interactive 3D **Garage**, or configure circuits, cars, weather, and laps in **Race Setup**.
- **Deterministic 120 Hz Fixed-Step Simulation & Shared Vehicle Dynamics:** `SimulationClock` (`1/120 s` fixed step) drives both the player car and rival cars through the same 4-wheel `VehicleModel`, `WheelContact`, `TireModel`, `Powertrain`, `AeroModel`, and `CollisionWorld`.
- **Car Classes (`src/data/cars.ts` & `src/domain/rulesets.ts`):**
  - `JR-26` (**Formula 1 2026**): Active front & rear low-drag aero, 350 kW MGU-K hybrid, and DRS.
  - `SF90-XX` (**Ferrari SF90 XX Stradale**): 4.0L twin-turbo V8 + tri-motor PHEV hypercar.
  - `GT3-RS` (**Porsche 911 GT3 RS**): High-revving naturally aspirated flat-6 track coupe with active DRS wing.
  - `MCL-750S` (**McLaren 750S**): Lightweight carbon-monocoque twin-turbo V8 supercar.
  - `VALKYRIE` (**Aston Martin Valkyrie**): Cosworth 6.5L NA V12 hypercar with extreme Venturi downforce.
- **2025–2026 Grand Prix & Multi-Level Custom Venues:** Loads validated GeoJSON geometry + Open-Meteo Copernicus DEM elevation in a Web Worker (`TrackWorker.ts`) with embedded offline fallback outlines (`src/data/fallbackOutlines.ts`) and spatial bridge disambiguation (`TrackSpatialIndex`).
- **Race Control, Replay Telemetry & Local IndexedDB Persistence:** 5-light start sequence + reaction time/jump-start penalties, track-limit warnings, Yellow/VSC/SC/Blue flags, post-race telemetry scrubber with incident jumps & replay JSON export, and IndexedDB profile/garage backup & restore.
- **Multi-Device Controls:** Keyboard, Gamepad API, Touch Control Buttons, Rotary On-Screen Steering Wheel, and calibrated Tilt/Gyro controls, plus `ModalShell` focus trapping, reduced-motion, and high-contrast HUD options.

---

## Local Development & Verification

```bash
# 1. Install dependencies (Node 20+)
npm ci

# 2. Start dev server (http://localhost:3000)
npm run dev

# 3. Run unit tests (simulation determinism, timing, tires, eras, rivals, persistence)
npm test

# 4. Typecheck & build production bundle
npm run lint
npm run build
```

---

## Project Structure

```text
├── .github/workflows/ci.yml   # GitHub Actions npm test + lint + build CI
├── vercel.json                # Vercel Vite build, asset-safe SPA rewrite, /draco & /models headers
├── public/draco/gltf/         # Self-hosted Three.js Draco WebAssembly GLB decoders
├── public/models/             # Bundled logo-free 2026 GLB mesh (car_model.glb)
├── NOTICE.md & LEGAL.md       # Asset provenance, non-affiliation & open-data licenses
├── tests/                     # Node.js test runner specs (simulation, rules, track, persistence)
└── src/
    ├── app/                   # AppShell, onboardingStore
    ├── domain/                # Authoritative vehicle, track, timing, race state & rulesets
    ├── simulation/            # 120 Hz clock, VehicleModel, WheelContact, TireModel, RaceControl, ReplayRecorder
    ├── rivals/                # RacingLinePlanner, RacecraftPlanner, RivalDriverController, DifficultyProfiles
    ├── track/                 # TrackAssetSchema, TrackValidator, TrackSpatialIndex, TrackWorker, TrackLoader
    ├── rendering/             # Three.js CameraRig, Effects, MaterialFactory, SceneEnvironment, TrackGeometryBuilder
    ├── engine/                # RaceEngine coordinator, track/terrain/foliage/car builders & Web Audio
    ├── persistence/           # Schema migrations, IndexedDB lapStore, garageStore, settingsStore & JSON export/import
    └── ui/ & components/      # Persistent HUD, alerts, modal shell, calibration, setup & 3D garage
```

---

## Legal & Open-Data Attribution

See [`NOTICE.md`](./NOTICE.md) and [`LEGAL.md`](./LEGAL.md) for license boundaries and attribution:
- **Circuit Geometry:** `bacinger/f1-circuits` (MIT) & OpenStreetMap contributors (ODbL 1.0).
- **Elevation:** Copernicus DEM GLO-90 via Open-Meteo (CC BY 4.0).
- **Code License:** [MIT License](./LICENSE).

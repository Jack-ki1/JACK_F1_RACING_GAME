# Jack Race

A fast, browser-native 3D open-wheel motorsport game built with **React**, **TypeScript**, **Three.js**, and **Tailwind CSS**.

Built around a deterministic **120 Hz fixed-step simulation core** (`src/simulation/`), where player physics, 10 rival cars, race control, track limits, pit strategy, telemetry replay, and UI all read from the same authoritative state.

---

## Key Features

- **Under-30-Second Quick Race & Paddock / 3D Garage:** Launch straight into a Monza session from `HomePage` via **Quick Race**, inspect and repair components in the interactive 3D **Garage**, or configure circuits, weather, and laps in **Race Setup**.
- **Deterministic 120 Hz Fixed-Step Simulation & Shared Vehicle Dynamics:** `SimulationClock` (`1/120 s` fixed step) drives both the player car and 10 rival cars through the same 4-wheel `VehicleModel`, `WheelContact`, `TireModel`, `Powertrain`, `AeroModel`, and `CollisionWorld`.
- **Active Car Class (`src/data/cars.ts` & `src/domain/rulesets.ts`):**
  - `JR-26` (**Open-Wheel 2026 (JR-26)**): Active front & rear low-drag aero, 350 kW MGU-K hybrid, and DRS. *(Additional GT/hypercar classes and custom fantasy venues are scoped behind feature flags in `src/domain/featureFlags.ts`.)*
- **25 Offline-Baked 2025–2026 Grand Prix Circuits (`public/tracks/`):** Loads pre-baked circuit coordinates & Copernicus DEM elevations offline (`TrackLoader.ts` + `TrackWorker.ts`) with optional `?liveTracks=1` live refresh and spatial bridge disambiguation (`TrackSpatialIndex`).
- **Race Control, Replay Telemetry & Local Persistence:** 5-light start sequence + reaction time/jump-start penalties, track-limit warnings, Yellow/VSC/SC/Blue flags, post-race telemetry scrubber with incident jumps & replay JSON export, and IndexedDB/localStorage backup & restore.
- **Multi-Device Controls & TV Mode:** Keyboard, Gamepad API (PlayStation/Xbox/Nintendo prompts & spatial D-pad UI navigation), Touch Control Buttons, Rotary On-Screen Steering Wheel, calibrated Tilt/Gyro controls, and **Phone-as-Controller (`/pad`)** via QR pairing (`PairingQrSvg` + WebRTC DataChannel over `/api/signal`).
- **Accessibility, Ghost & Weather/Night Dynamics:** Color-blind tire/flag symbols (`S`/`M`/`H` shapes), scalable HUD text (`85%–135%`), HUD density tiers (`Minimal`/`Standard`/`Broadcast`), spotter audio callouts & optional spoken radio (`speechSynthesis`), mobile/gamepad haptic rumble, deterministic **Daily Challenge Seeds** (`/?daily=YYYY-MM-DD`), 3D Best-Lap Ghost Car + minimap dot, quantized Dusk-to-Night lap lighting transitions, and WebGL visor raindrop lens refraction (`reduced-motion` aware).
- **Installable PWA & Honour-System Global Board:** Installable web app (`manifest.webmanifest`, `sw.js`, WakeLock while racing) with optional ephemeral **Unverified (Honour System)** lap board (`/api/leaderboard`).

---

## Local Development & Verification

```bash
# 1. Install dependencies (Node 20+)
npm ci

# 2. Start dev server (http://localhost:3000)
npm run dev

# 3. Run unit tests (simulation, timing, spatial nav, QR, daily seeds, ghost, collision spike)
npm test

# 4. Typecheck, check assets, build production bundle, and verify JS bundle budgets
npm run lint
npm run assets:check
npm run build
node scripts/check-budgets.mjs

# Optional diagnostic & feature flags in browser
# http://localhost:3000/?perf=1     Live FPS/draw-call overlay
# http://localhost:3000/?lab=1      Live handling & physics tuning lab
# http://localhost:3000/?gpu=1      WebGPU vs WebGL2 adapter diagnostic
# http://localhost:3000/?ownCar=1   Preview standalone MIT/CC0 JR-26X mesh
```

### Live-Hardware Verification Status (`[Unknown]`)
Automated tests cover headless simulation, persistence migrations, QR generation, signaling/leaderboard validation, and offline Spa collision triangle benchmarking. The following physical-hardware measurements remain **`[Unknown]`** until tested on dedicated consumer devices:
- `[Unknown]` **Physical TV + Phone Same-Wi-Fi WebRTC RTT & Gyro Pacing** (`/pad` tested via local/unit contracts; physical iOS Safari & Android Chrome Wi-Fi RTT unmeasured).
- `[Unknown]` **WebGPU vs WebGL2 Frame-Time Parity on Desktop/Mobile GPUs** (`src/rendering/webgpuSpike.ts` runs runtime feature detection cleanly; headless Linux lacks physical GPU adapter).
- `[Unknown]` **Mobile GPU Thermal Pacing & Installed PWA Offline Flight-Mode Smoke Test**.

---

## Project Structure

```text
├── .github/workflows/ci.yml        # GitHub Actions test, lint, build & budget CI
├── api/                            # Vercel serverless endpoints (signal.ts, leaderboard.ts)
├── docs/                           # CAR_COMMISSION_BRIEF.md & MULTIPLAYER_DESIGN.md
├── vercel.json                     # Vercel Vite build, /api/* & PWA pass-through, /pad SPA rewrite
├── public/basis/              # Self-hosted Three.js Basis KTX2 transcoder (JS + WASM)
├── public/draco/gltf/         # Self-hosted Three.js Draco WebAssembly decoders
├── public/models/             # Bundled car GLB & LOD manifest (car_model.glb, manifest.json)
├── public/tracks/             # 25 offline-baked GP circuit JSON + flagship GLB files
├── scripts/                   # Asset, icon, audio & bundle budget scripts
├── NOTICE.md & LEGAL.md       # Asset provenance, non-affiliation & open-data licenses
├── tests/                     # Node.js test runner specs
└── src/
    ├── app/                   # AppShell, onboardingStore
    ├── domain/                # Feature flags, rulesets, timing, weather, dailyChallenge
    ├── input/                 # Signaling contract & WebRTC phone controller host bridge
    ├── pwa/                   # Service worker registration, WakeLock, install & fullscreen hook
    ├── simulation/            # 120 Hz clock, VehicleModel, WheelContact, TireModel, RaceControl
    ├── rivals/                # RacingLinePlanner, RacecraftPlanner, RivalDriverController
    ├── track/                 # TrackAssetSchema, TrackValidator, TrackSpatialIndex, RoadMeshRaycastSpike
    ├── rendering/             # Three.js CameraRig, Effects, MaterialFactory, webgpuSpike
    ├── engine/                # RaceEngine coordinator, track/scenery/car builders & Web Audio
    ├── persistence/           # Schema migrations, IndexedDB stores & JSON export/import
    └── ui/ & components/      # Persistent HUD, spatial nav, QR pairing, /pad controller, setup & garage
```

---

## Legal & Open-Data Attribution

See [`NOTICE.md`](./NOTICE.md) and [`LEGAL.md`](./LEGAL.md) for license boundaries and attribution:
- **Circuit Geometry:** `bacinger/f1-circuits` (MIT) & OpenStreetMap contributors (ODbL 1.0).
- **Elevation:** Copernicus DEM GLO-90 via Open-Meteo (CC BY 4.0).
- **Basis Transcoder:** Three.js / Binomial Basis Universal transcoder (Apache-2.0 / MIT).
- **Code License:** [MIT License](./LICENSE).

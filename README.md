# jack race

An independent, browser-native 3D open-wheel motorsport racing simulator built with **React**, **TypeScript**, **Three.js**, and **Tailwind CSS**.

Combines a rigged studio-grade 3D open-wheel chassis (`/public/models/car_model.glb`) with procedural circuit geometry, real-world DEM elevation profiles, procedural surface textures, and synthesized multi-era Web Audio soundscapes.

---

## Key Features

- **Focused Introductory Home Screen (`HomePage`):** Explains the simulator and 3-step workflow clearly with a single entry point into the Paddock.
- **Studio-Rigged 3D Car (`car_model.glb`):** High-detail logo-free 2026 player chassis with articulated front suspension/steering, spinning brake discs with thermal glow, DRS rear-wing flap actuator, live steering-wheel shift LEDs & cockpit LCD telemetry screen, dynamic livery tinting, and uniform compound-colored tire sidewalls.
- **Decluttered Driving HUD:** Keeps only the top-left terrain/elevation view and on-screen controls visible by default, with all telemetry, lap timing, standings, and session controls tucked neatly into clickable top-row icons.
- **30 Circuits (2024–2026 Grand Prix & Multi-Level Custom):** Fetches 25 real-world 2024–2026 GeoJSON layouts from `bacinger/f1-circuits` with Copernicus DEM elevation via Open-Meteo, plus 5 multi-level overpass Custom circuits (`Skyline Helix`, `Volcano Caldera Ring`, `Grand Canyon Abyss`, `Sub-Zero Ice Serpent`, and `Quantum Möbius Loop`) with viaduct bridge decks and support piers.
- **Interactive 3D Era Garage & Engineering Explorer:** Inspect all 5 researched chassis eras (`2026`, `2022`, `2017`, `2009`, `2004`) and finishes in an orbitable 3D studio with exploded-view slider + leader lines, X-ray layer isolation, animated airflow streamlines, energy-flow pulses, and click-to-inspect component specs.
- **Rebuilt Track Surface & Trackside Realism:** Continuous `14 m` asphalt ribbon with safe hairpin geometry, elevation-locked terrain clearance, overpass viaduct decks & piers, grass runoff verges, corner-exit gravel traps, automatic `150 / 100 / 50 m` braking boards, parallel pit lane, apex curbs, barriers, grandstands, and trees.
- **Five Researched Open-Wheel Chassis Eras:**
  - `JR-26` (**2026 Era**): Logo-free rigged GLB studio chassis with narrower agile wheelbase, dual active aero wings, wheel wake deflectors, and `1.6L Hybrid` power unit.
  - `JR-22` (**2022–2025 Era**): Ground-effect Venturi floor tunnels, undercut sidepods, beam wing, and `18"` wheel covers.
  - `JR-17` (**2017–2021 Era**): Wide-track high-downforce stance with swept delta front wing, complex bargeboards, shark-fin T-wing, and chunky `13"` slicks.
  - `JR-09` (**2009–2013 Era**): Classic `4.8:1` narrow-and-tall rear wing, raised front nose with tall pylons, clean sidepods, KERS, and `18,000 RPM` V8 audio voice.
  - `JR-04` (**2000–2005 Era**): `600 kg` featherweight grooved-tire machine with spoon-droop nose, bargeboard chimneys, top-exit exhausts, and `19,000 RPM` V10 audio voice.
- **Three Race Modes:** Grand Prix (5-light start + 10 AI rivals + pit stops & tire wear), Qualifying (flying 1-lap shootout), and Time Trial (sector deltas + personal-best 3D ghost).
- **Multi-Device Controls & View Tuning:**
  - **Control Schemes:** Auto-Detect, Interactive Rotary Steering Wheel + Pedals, On-Screen Buttons, Custom Keyboard / TV D-Pad bindings, Gamepad API (Xbox / PlayStation / USB wheels), and Mobile Tilt/Gyro.
  - **View Areas:** 7 cameras (`Chase`, `T-cam`, `Cockpit`, `Hood`, `TV Pod`, `Top`, `Map`), adjustable FOV/distance/height/look-ahead, live rear-view mirror, and Smart TV overscan safe margins.

---

## Local Development

```bash
# 1. Install dependencies
bun install --frozen-lockfile

# 2. Start dev server (http://localhost:3000)
bun run dev

# 3. Typecheck & build for production
bun run lint
bun run build
```

---

## Deploying to Vercel & GitHub

### Vercel (Static Vite Deployment)
1. Push this repository to GitHub.
2. Import the repository in [Vercel](https://vercel.com/new) — `vercel.json` is pre-configured with Bun installation (`bun.lock`), Vite framework detection, SPA rewrites, immutable asset caching, and security headers.
3. Alternatively, deploy directly via the CLI:
   ```bash
   npx vercel --prod
   ```
No environment variables or backend secrets are required for client-side racing and open-data track loading.

### GitHub Actions CI
Every push and pull request to `main` or `master` automatically runs `.github/workflows/ci.yml` (`bun install --frozen-lockfile`, `bun run lint`, and `bun run build`).

---

## Project Structure

```text
├── .github/workflows/ci.yml   # GitHub Actions typecheck & build pipeline
├── vercel.json                # Vercel Vite build, SPA rewrite, /models caching & security headers
├── public/models/             # Rigged studio 3D player car asset (car_model.glb)
├── LEGAL.md                   # IP non-affiliation & open-data license attributions
├── LICENSE                    # MIT License
└── src/
    ├── components/            # HomePage, MenuOverlay, RacingHud, SettingsModal, OnScreenSteeringWheel, RaceResultsModal, EraShowroomSection
    ├── data/                  # 5-era chassis specs (cars.ts), circuit catalog (circuits.ts), fallback outlines
    ├── engine/                # RaceEngine, glbCarRig, f1CarBuilder, track/texture builders, physics, AI, Web Audio
    ├── services/              # Open-Meteo/GeoJSON track loader, localStorage lap & settings persistence
    └── types/                 # Shared TypeScript interfaces and racing domain types
```

---

## Legal & Open-Data Attribution

See [`LEGAL.md`](./LEGAL.md) for full non-affiliation details and license credits:
- **Circuit Geometry:** `bacinger/f1-circuits` (MIT) & OpenStreetMap contributors (ODbL).
- **Elevation:** Copernicus DEM GLO-90 via Open-Meteo (CC BY 4.0).
- **Code License:** [MIT License](./LICENSE).

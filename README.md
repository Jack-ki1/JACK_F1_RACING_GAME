# jack race

An independent, browser-native 3D open-wheel motorsport racing simulator built with **React**, **TypeScript**, **Three.js**, and **Tailwind CSS**.

Zero external 3D models (`.glb`/`.gltf`) or audio samples (`.mp3`/`.wav`) are required—every chassis, circuit ribbon, elevation curve, surface texture, and engine sound is generated procedurally in real time.

---

## Key Features

- **Focused Introductory Home Screen (`HomePage`):** Explains the simulator and 3-step workflow clearly with a single entry point into the Paddock.
- **31 Real-World Circuits (2020–2026):** Fetches real GeoJSON layouts from `bacinger/f1-circuits` (with built-in offline Monza fallback) and maps authentic elevation changes via the Open-Meteo Copernicus DEM API.
- **Interactive 3D Era Garage & Engineering Explorer:** Inspect all 5 chassis eras (`2026`, `2022`, `2017`, `2009`, `2004`) and car variants in an orbitable 3D studio with Z/X active aero flaps, exploded-view slider + leader lines, X-ray layer isolation, animated airflow streamlines, energy-flow pulses, and click-to-inspect component specs.
- **Rebuilt Track Surface & Trackside Realism:** Continuous `14 m` asphalt ribbon with safe hairpin geometry, elevation-locked terrain clearance, grass runoff verges, corner-exit gravel traps, automatic `150 / 100 / 50 m` braking boards, parallel pit lane, apex curbs, barriers, grandstands, and trees.
- **Five Multi-Year Open-Wheel Chassis Eras:**
  - `JR-26` (**2026 Era**): Narrower agile chassis, dual active front/rear wings, two-tone dorsal engine cowl, wheel wake deflectors, and `1.6L Hybrid` power unit.
  - `JR-22` (**2022–2025 Era**): Ground-effect Venturi floor tunnels, swept sidepods, and wheel covers.
  - `JR-17` (**2017–2021 Era**): Wide-track stance with chunky `13"` slicks and high downforce.
  - `JR-09` (**2009–2013 Era**): Classic `4.8:1` open-cockpit silhouette with KERS and an `18,000 RPM` V8 audio voice.
  - `JR-04` (**2000–2005 Era**): `600 kg` featherweight grooved-tire machine with a `19,000 RPM` V10 audio voice.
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
├── vercel.json                # Vercel Vite build, SPA rewrite & security headers
├── LEGAL.md                   # IP non-affiliation & open-data license attributions
├── LICENSE                    # MIT License
└── src/
    ├── components/            # HomePage, MenuOverlay, RacingHud, SettingsModal, DocsModal, OnScreenSteeringWheel
    ├── data/                  # 5-era chassis specs (cars.ts), 39 circuit catalog (circuits.ts), fallback outlines
    ├── engine/                # Three.js RaceEngine, procedural car/track/texture builders, physics, AI, Web Audio
    └── services/              # Open-Meteo/GeoJSON track loader, localStorage lap & settings persistence
```

---

## Legal & Open-Data Attribution

See [`LEGAL.md`](./LEGAL.md) for full non-affiliation details and license credits:
- **Circuit Geometry:** `bacinger/f1-circuits` (MIT) & OpenStreetMap contributors (ODbL).
- **Elevation:** Copernicus DEM GLO-90 via Open-Meteo (CC BY 4.0).
- **Code License:** [MIT License](./LICENSE).

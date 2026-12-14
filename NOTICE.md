# Third-Party Notices & Asset Provenance

This project separates first-party MIT application code from upstream open data and bundled binary assets. *This document is informational attribution only and does not constitute legal advice.*

## 1. Source Code
- **Jack Race Application & Simulation Source (`src/`, `tests/`, `scripts/`):** Licensed under the [MIT License](./LICENSE).

## 2. Circuit Geometry & Geographic Outlines
- **`bacinger/f1-circuits` (MIT License):** Real-world circuit GeoJSON coordinate datasets pre-baked into `public/tracks/<circuitId>.json` (`25` active Grand Prix circuits) and embedded offline circuit outlines (`src/data/fallbackOutlines.ts`).
- **OpenStreetMap Contributors (ODbL 1.0):** Upstream geographic road and track outlines used to generate the GeoJSON circuit geometries.

## 3. Elevation Data
- **Open-Meteo Elevation API / Copernicus DEM GLO-90 (CC BY 4.0):** Track elevation samples baked offline into `public/tracks/<circuitId>.json` via `scripts/bake-tracks.ts` (and optionally refreshed via `?liveTracks=1`). Where elevation API calls are unavailable, deterministic procedural elevation profiles are used cleanly.

## 4. Bundled 3D Assets, Adaptations & Transcoders
- **`/public/models/car_model.glb` (and generated LOD derivatives):** Derived from `"F1 2025 APX GP APX01"` by **ModelCloud** (`https://sketchfab.com/ModelCloud`, source: `https://sketchfab.com/3d-models/f1-2025-apx-gp-apx01-3e258a23a15f4cc5bd4a635359955473`), licensed under **CC-BY-NC-SA-4.0** (`http://creativecommons.org/licenses/by-nc-sa/4.0/`).
  - **ShareAlike Adaptation Notice:** Runtime and offline modifications made by this project — hiding the `APXGP_decals`, `APXGP_number`, and `APXGP_sw_decals` meshes, applying luminance-mapped custom livery tinting in `src/engine/glbCarRig.ts`, and generating simplified/KTX2/meshopt LODs via `scripts/optimize-car.mjs` — are **adaptations** distributed under **CC BY-NC-SA 4.0** (NonCommercial ShareAlike) alongside the original author credit. `src/engine/f1CarBuilder.ts` provides a clean MIT-licensed procedural chassis fallback so the GLB can be omitted cleanly in commercial or MIT-only builds.
- **`/public/basis/` (`basis_transcoder.js`, `basis_transcoder.wasm`) & `/public/draco/gltf/`:** Three.js / Binomial Basis Universal KTX2 transcoder and Google Draco decoder WebAssembly runtimes, licensed under **Apache-2.0 / MIT**.
- **First-Party PWA Icons & Assets (`public/icon.svg`, `public/pwa-*.png`, `public/apple-touch-icon.png`, `public/sw.js`, `public/manifest.webmanifest`):** Original MIT-licensed geometric crest assets generated via `scripts/generate-pwa-icons.mjs`.

## 5. Ephemeral Endpoints & Design Docs
- **`/api/signal` & `/api/leaderboard`:** First-party MIT serverless endpoints storing transient WebRTC handshakes and honour-system unverified lap entries in ephemeral memory only (no third-party analytics SDKs, cookies, or PII persistence).

## 6. Runtime Dependencies
- **Three.js** (`MIT`), **React / React DOM** (`MIT`), **Lucide React** (`ISC`), **Tailwind CSS** (`MIT`), **Vite** (`MIT`).

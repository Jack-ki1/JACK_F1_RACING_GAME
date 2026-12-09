# Third-Party Notices & Asset Provenance

This project separates first-party MIT application code from upstream open data and bundled binary assets.

## 1. Source Code
- **Jack Race Application & Simulation Source (`src/`, `tests/`):** Licensed under the [MIT License](./LICENSE).

## 2. Circuit Geometry & Geographic Outlines
- **`bacinger/f1-circuits` (MIT License):** Real-world circuit GeoJSON coordinate datasets and embedded offline circuit outlines (`src/data/fallbackOutlines.ts`, 35 outlines covering the 25 active Grand Prix catalog circuits plus historic entries).
- **OpenStreetMap Contributors (ODbL 1.0):** Upstream geographic road and track outlines used to generate the GeoJSON circuit geometries.

## 3. Elevation Data
- **Open-Meteo Elevation API / Copernicus DEM GLO-90 (CC BY 4.0):** Runtime track elevation sampling along circuit coordinates (`src/track/TrackLoader.ts`). When offline or rate-limited, cached IndexedDB/localStorage elevation or deterministic procedural elevation profiles are used and labeled `cached` or `procedural` in the UI.

## 4. Bundled 3D Assets
- **`/public/models/car_model.glb`:** Third-party 2026 open-wheel chassis model (`"F1 2025 APX GP APX01"` by **ModelCloud**, `https://sketchfab.com/ModelCloud`, source: `https://sketchfab.com/3d-models/f1-2025-apx-gp-apx01-3e258a23a15f4cc5bd4a635359955473`), licensed under **CC-BY-NC-SA-4.0** (`http://creativecommons.org/licenses/by-nc-sa/4.0/`). Loaded at runtime by `src/engine/glbCarRig.ts` for non-commercial use; `src/engine/f1CarBuilder.ts` and `src/engine/supercarBuilder.ts` provide clean MIT-licensed procedural chassis across all vehicle classes, meaning `public/models/car_model.glb` can be omitted cleanly for MIT-only or commercial distributions. All track geometry, PBR textures, skies, particles, and Web Audio synthesis are generated procedurally in first-party MIT code.

## 5. Runtime Dependencies
- **Three.js** (`MIT`), **React / React DOM** (`MIT`), **Lucide React** (`ISC`), **Tailwind CSS** (`MIT`), **Vite** (`MIT`).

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
- **`/public/models/car_model.glb`:** Logo-free procedural/open-wheel studio 2026 GLB mesh bundled in `public/models/` and loaded at runtime by `src/engine/glbCarRig.ts` (falling back to the procedural chassis builder `src/engine/f1CarBuilder.ts` if unavailable). All 2022, 2017, 2009, and 2004 chassis, plus all track geometry, PBR textures, skies, particles, and Web Audio synthesis are generated procedurally in code.

## 5. Runtime Dependencies
- **Three.js** (`MIT`), **React / React DOM** (`MIT`), **Lucide React** (`ISC`), **Tailwind CSS** (`MIT`), **Vite** (`MIT`).

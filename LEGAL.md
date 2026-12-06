# Legal Notice, Intellectual Property & Third-Party Attribution

## 1. Independent Simulator & Non-Affiliation
**Jack Race** is an independent, non-commercial, open-source 3D open-wheel motorsport game.

This project is **not** affiliated with, endorsed by, sponsored by, or connected to Formula One Licensing B.V., Formula One World Championship Limited, the Fédération Internationale de l'Automobile (FIA), any professional racing team or constructor, any driver, any circuit commercial rights holder, or any tire/automotive brand.

## 2. Original & Bundled Assets
All TypeScript source code, procedural chassis geometry (`2004`, `2009`, `2017`, `2022`, and procedural `2026` fallback), shaders, procedural surface textures, synthesized engine and environment audio, driver names, team names, chassis designations (`JR-26`, `JR-22`, `JR-17`, `JR-09`, `JR-04`), and paint liveries are original creations for this project.

The 2026 player chassis optionally loads [`public/models/car_model.glb`](./public/models/car_model.glb) (`"F1 2025 APX GP APX01"` by **ModelCloud**, licensed under **CC-BY-NC-SA-4.0**), falling back to the original procedural chassis builder in `src/engine/f1CarBuilder.ts` if unavailable. Because that GLB carries a **NonCommercial ShareAlike (CC-BY-NC-SA-4.0)** license, first-party MIT application code is separated from the bundled binary model; any commercial redistribution must remove `public/models/car_model.glb` and rely solely on the procedural chassis builder. See [`NOTICE.md`](./NOTICE.md) for full asset provenance.

## 3. Third-Party Open Data & Libraries Attribution

| Component | Source | License | Usage |
| :--- | :--- | :--- | :--- |
| 2026 Bundled GLB Chassis | [ModelCloud on Sketchfab](https://sketchfab.com/3d-models/f1-2025-apx-gp-apx01-3e258a23a15f4cc5bd4a635359955473) | CC BY-NC-SA 4.0 | Optional runtime 2026 chassis mesh (`public/models/car_model.glb`) with MIT procedural fallback |
| Circuit Centerline GeoJSON | [`bacinger/f1-circuits`](https://github.com/bacinger/f1-circuits) | MIT License | Real-world track centerline coordinates (`35` embedded offline outlines for offline fallback) |
| Map & Pit Context | [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors | ODbL 1.0 | Upstream geographic circuit geometry |
| Elevation Data | Copernicus DEM GLO-90 via [Open-Meteo](https://open-meteo.com/) | CC BY 4.0 | Real terrain/track elevation samples along circuit spline |
| 3D Rendering | [Three.js](https://threejs.org/) | MIT License | Procedural WebGL rendering & geometry |
| UI & Icons | [React](https://react.dev/), [Tailwind CSS](https://tailwindcss.com/), [Lucide](https://lucide.dev/) | MIT / ISC | Application interface and vector icons |

## 4. Reporting Concerns
If you believe any geographic coordinate, descriptive string, asset provenance entry, or open-data citation requires correction or removal, please open an issue or pull request on the repository so it can be resolved promptly.


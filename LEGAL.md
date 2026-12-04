# Legal Notice, Intellectual Property & Third-Party Attribution

## 1. Independent Simulator & Non-Affiliation
**Jack Race** is an independent, non-commercial, open-source 3D open-wheel motorsport game.

This project is **not** affiliated with, endorsed by, sponsored by, or connected to Formula One Licensing B.V., Formula One World Championship Limited, the Fédération Internationale de l'Automobile (FIA), any professional racing team or constructor, any driver, any circuit commercial rights holder, or any tire/automotive brand.

## 2. Original & Bundled Assets
All TypeScript source code, procedural chassis geometry (`2004`, `2009`, `2017`, `2022`), shaders, procedural surface textures, synthesized engine and environment audio, driver names, team names, chassis designations (`JR-26`, `JR-22`, `JR-17`, `JR-09`, `JR-04`), and paint liveries are original creations for this project.

The 2026 player chassis optionally loads the logo-free bundled binary asset [`public/models/car_model.glb`](./public/models/car_model.glb) (with procedural fallback in `src/engine/f1CarBuilder.ts`). No trademarked team badges, sponsor decals, or copyrighted broadcast graphics are included. See [`NOTICE.md`](./NOTICE.md) for full asset provenance.

## 3. Third-Party Open Data & Libraries Attribution

| Component | Source | License | Usage |
| :--- | :--- | :--- | :--- |
| Circuit Centerline GeoJSON | [`bacinger/f1-circuits`](https://github.com/bacinger/f1-circuits) | MIT License | Real-world track centerline coordinates (`35` embedded offline outlines for offline fallback) |
| Map & Pit Context | [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors | ODbL 1.0 | Upstream geographic circuit geometry |
| Elevation Data | Copernicus DEM GLO-90 via [Open-Meteo](https://open-meteo.com/) | CC BY 4.0 | Real terrain/track elevation samples along circuit spline |
| 3D Rendering | [Three.js](https://threejs.org/) | MIT License | Procedural WebGL rendering & geometry |
| UI & Icons | [React](https://react.dev/), [Tailwind CSS](https://tailwindcss.com/), [Lucide](https://lucide.dev/) | MIT / ISC | Application interface and vector icons |

## 4. Reporting Concerns
If you believe any geographic coordinate, descriptive string, asset provenance entry, or open-data citation requires correction or removal, please open an issue or pull request on the repository so it can be resolved promptly.

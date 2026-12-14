# Legal Notice, Intellectual Property & Third-Party Attribution

> **Disclaimer:** This document summarizes project licensing and third-party asset provenance for informational purposes only and **does not constitute legal advice**. Consult qualified legal counsel regarding commercial licensing or trademark questions before commercial distribution.

## 1. Independent Simulator & Non-Affiliation
**Jack Race** is an independent, non-commercial, open-source 3D open-wheel motorsport game.

This project is **not** affiliated with, endorsed by, sponsored by, or connected to Formula One Licensing B.V., Formula One World Championship Limited, the Fédération Internationale de l'Automobile (FIA), any film studio or fictional motorsport entity, any professional racing team or constructor, any driver, any circuit commercial rights holder, or any tire/automotive brand.

## 2. Original & Bundled Assets (CC BY-NC-SA 4.0 ShareAlike Notice)
All TypeScript source code, procedural chassis geometry (`src/engine/f1CarBuilder.ts`), shaders, procedural surface textures, synthesized engine and environment audio, driver names, team names, and paint liveries are original creations for this project.

The 2026 open-wheel chassis optionally loads [`public/models/car_model.glb`](./public/models/car_model.glb) (or LOD variants listed in [`public/models/manifest.json`](./public/models/manifest.json)), derived from `"F1 2025 APX GP APX01"` by **ModelCloud** under **CC-BY-NC-SA-4.0**, falling back to the MIT-licensed procedural chassis builder in `src/engine/f1CarBuilder.ts` if unavailable.
- Modifications applied by Jack Race — hiding the `APXGP_decals`, `APXGP_number`, and `APXGP_sw_decals` meshes, overriding the body paint via `getOrCreateTintedPaintTexture`, and optimizing/simplifying LODs via `scripts/optimize-car.mjs` — are **adaptations under the CC BY-NC-SA 4.0 ShareAlike clause** and remain subject to its non-commercial and ShareAlike terms.
- First-party MIT application code is separated from the bundled binary model; any commercial redistribution must remove `public/models/car_model.glb` and derived LOD GLBs and supply an original/CC0/CC-BY replacement mesh or rely solely on the procedural chassis builder. See [`NOTICE.md`](./NOTICE.md) for full asset provenance.

## 3. Third-Party Open Data & Libraries Attribution

| Component | Source | License | Usage |
| :--- | :--- | :--- | :--- |
| 2026 Bundled GLB Chassis (Adapted) | [ModelCloud on Sketchfab](https://sketchfab.com/3d-models/f1-2025-apx-gp-apx01-3e258a23a15f4cc5bd4a635359955473) | CC BY-NC-SA 4.0 | Optional runtime 2026 chassis mesh with decals hidden and custom livery tinting applied |
| Baked Track Datasets (`public/tracks/*.json`) | [`bacinger/f1-circuits`](https://github.com/bacinger/f1-circuits) | MIT License | Pre-baked offline circuit centerline coordinates (`25` active GP circuits) |
| Map & Pit Context | [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors | ODbL 1.0 | Upstream geographic circuit geometry |
| Elevation Data | Copernicus DEM GLO-90 via [Open-Meteo](https://open-meteo.com/) | CC BY 4.0 | Pre-baked elevation samples along circuit spline |
| KTX2 / Draco Decoders (`public/basis/`, `public/draco/`) | Three.js / Binomial / Google | Apache-2.0 / MIT | WebAssembly Basis Universal and lazy Draco mesh/texture decoding |
| 3D Rendering | [Three.js](https://threejs.org/) | MIT License | Procedural WebGL rendering & geometry |
| UI & Icons | [React](https://react.dev/), [Tailwind CSS](https://tailwindcss.com/), [Lucide](https://lucide.dev/) | MIT / ISC | Application interface and vector icons |

## 4. Ephemeral Serverless Endpoints & Privacy
- **`/api/signal`**: Relays anonymous WebRTC session descriptions and ICE candidates between TV/host and `/pad` controller browsers using short-lived 6-character room codes held in ephemeral memory (5-minute TTL). No cookies, accounts, or IP logs are persisted.
- **`/api/leaderboard`**: Stores user-submitted driver tags (`DRV`), lap times, and trace summaries in ephemeral memory as **Unverified (Honour System)** records. Client-side JS floating-point trigonometry can diverge across browsers; leaderboard times are never cryptographically attested.

## 5. Reporting Concerns
If you believe any geographic coordinate, descriptive string, asset provenance entry, or open-data citation requires correction or removal, please open an issue or pull request on the repository so it can be resolved promptly.

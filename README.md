# Jack Race

Jack Race is a browser racing game. You drive a real 2026 open-wheel mesh, a Ferrari F40, a Porsche 911 Turbo (930), a Lamborghini Countach, a Fiat Punto GT, or a BMW M3 (E30) on offline Grand Prix circuits. The simulation steps at 120 Hz. Rendering is Three.js. The interface is React and Tailwind.

This file is the project manual: how to run it, how the folders fit together, how a lap is simulated, and which third-party meshes and data are in the build. `AI_README.md` is the session log of what changed and what is still planned. Those two files are the only Markdown in the repository.

The game is an independent simulator. It is not affiliated with, endorsed by, or connected to Formula One, the FIA, any constructor, any driver, any circuit rights holder, or any car manufacturer. Car names below identify the meshes that are actually loaded.

---

## Run it

Node 20 or newer.

```bash
npm ci
npm run dev
```

Open `http://localhost:3000`. The dev server is Vite on port 3000, bound to `0.0.0.0`, so another device on the same network can open the host address and use `/pad` as a phone controller.

```bash
npm test
npm run lint
npm run build
npm run preview
```

`npm test` runs `tsx --test tests/*.test.ts`. `npm run lint` is `tsc --noEmit` plus the strict project. `npm run build` writes `dist/`. There is no Playwright package in `package.json`; browser end-to-end checks are not part of `npm test`.

Other scripts:

| Script | What it does |
| --- | --- |
| `npm run clean` | Deletes `dist/` |
| `npm run assets:check` | Confirms decoders, the car manifest, and track JSON exist |
| `npm run assets:car` | Optional compress of `car_model.glb` into LOD files. Needs `@gltf-transform/cli`, which is not a dependency |
| `npm run assets:own-car` | Regenerates the small debug chassis used only with `?ownCar=1` |
| `npm run assets:tracks` | Re-bakes track JSON |
| `npm run assets:audio` | Prepares synthesized audio assets |
| `node scripts/check-budgets.mjs` | Checks production JS size after a build |

### What you should see

The menu car is the shipped GLB for the selected era. A grey placeholder chassis is created first so the scene graph exists, then hidden until the GLB parses. If the file fails to load, the placeholder is shown and the console has a warning. That placeholder is not the car you are meant to race.

The 2026 car is `public/models/car_model.glb` (the APX open-wheel model, about 21 MB). It is the only 2026 candidate. The small generated shells `car_own_ip_lod0.glb`, `lod1`, and `lod2` load only when the URL contains `?ownCar=1`.

Road cars:

| Garage name | File | Author and license |
| --- | --- | --- |
| Ferrari F40 | `public/models/ferrari_f40.glb` | Black Snow, CC BY 4.0 |
| Porsche 911 Turbo (930) | `public/models/porsche_911.glb` | Karol Miklas, CC BY 4.0 |
| Lamborghini Countach LPI 800-4 | `public/models/lamborghini_countach.glb` | Lexyc16, CC BY-NC 4.0 |
| Fiat Punto GT | `public/models/fiat_punto.glb` | Karol Miklas, CC BY 4.0 |
| BMW M3 (E30) | `public/models/bmw_m3_e30.glb` | Lexyc16, CC BY-NC 4.0 |

The Countach, the E30, and the 2026 open-wheel mesh are non-commercial. Do not ship this build to an app store or sell it without replacing those files. The Porsche, the Ferrari F40, and the Punto GT allow commercial use if you keep the CC BY 4.0 credit. See the attribution section at the end.

The Countach keeps the internal era id `mclaren` so older saved setups still resolve. The garage label says Lamborghini. There is no Valkyrie mesh in `public/models/`, so that era is not in the picker. Selecting it in stored data resolves back to the 2026 car.

### Query flags

| URL | Effect |
| --- | --- |
| `?ownCar=1` | Loads the generated debug chassis instead of `car_model.glb` |
| `?perf=1` | FPS and draw-call overlay |
| `?lab=1` | Handling numbers you can edit while driving |
| `?gpu=1` | WebGPU versus WebGL adapter note |
| `?daily=YYYY-MM-DD` | Fixed daily-challenge seed |
| `?liveTracks=1` | Attempts a live track refresh instead of only the baked JSON |

### Controls

- Keyboard: accelerate, brake, steer, DRS, ERS, pause. The on-screen hint in the race lists the keys.
- Gamepad: standard mapping, with PlayStation, Xbox, and Nintendo prompt art.
- Touch: buttons along the bottom of the race view, plus an on-screen wheel.
- Tilt: optional gyro steering.
- Phone as a pad: the host shows a QR code. The phone opens `/pad` and sends inputs over a WebRTC data channel. `api/signal.ts` only relays the offer, answer, and ICE candidates for a short-lived room code.

The race HUD is the circuit map at the top left, the dash (ERS and lap) on that same row, pause, and the controls at the bottom.

---

## A lap, from click to render

```mermaid
flowchart TD
  click[Start race] --> app[App.tsx]
  app --> engine[RaceEngine]
  engine --> scene[SceneService]
  engine --> session[RaceSession]
  scene --> track[buildTrackScene]
  scene --> car[createGlbF1CarRig]
  track --> json[public/tracks circuit JSON]
  json --> design[TrackDesign samples]
  design --> ribbon[Asphalt, kerbs, verge, gravel, barriers]
  design --> terrain[Terrain height field]
  design --> props[Gantry, pits, trees, signs]
  car --> glb[public/models GLB]
  session --> clock[SimulationClock 120 Hz]
  clock --> vehicle[stepVehicleDynamics]
  vehicle --> tires[TireModel and WheelContact]
  vehicle --> walls[CollisionWorld]
  clock --> rivals[RivalField same solver]
  clock --> camera[CameraRig chase]
  camera --> webgl[WebGLRenderer]
```

`RaceEngine` is the session facade. It does not contain a second physics solver. `F1PhysicsController` in `src/engine/carPhysics.ts` reads garage condition and calls `stepVehicleDynamics` in `src/simulation/VehicleModel.ts`. Rivals use that same step through `src/engine/rivalField.ts`.

The car's Y is the track surface plus a small contact clearance. It is not a free rigid body. Walls are a 2D lateral envelope in `CollisionWorld.ts`: the car is pushed back onto the legal side of the wall, given a bounce, and the impact is written into garage wear.

Heading follows the track tangent. The parent chassis faces **+Z**. Loaded models are yawed so their nose matches that axis. Those yaws were measured from the files, not assumed:

- Porsche 911: headlights sit near z = +2.4 and tail lamps near z = -2.1, so the mount yaw is 0.
- Ferrari F40: `super_headlight` sits near z = +2.14 and `super_brakelight` near z = -2.11, so the mount yaw is 0.
- Countach: the white lamps sit near z = -4 and the red lamps near z = +4.5, so the mount yaw is 180 degrees. The era id for that file is `mclaren`.

After the yaw, the longest horizontal size is scaled to a real length: F40 about 4.36 m, 911 about 4.29 m, Countach about 4.87 m, Punto GT about 3.76 m, E30 M3 about 4.36 m. The 2026 car is scaled from the rig wheelbase in `src/data/rigs/jr26.json`, not from a guessed bounding box. The model is then dropped so the lowest point sits on the contact plane.

Wheel nodes that match tyre or rim materials are grouped into four corners so they can steer and spin. If a mesh has no separable wheels, the body still renders; the wheels stay part of the body.

---

## Folder structure

```text
JACK_F1_RACING_GAME_v2/
├── README.md                 This manual
├── AI_README.md              What changed, and what is next
├── package.json              React 19, Three.js 0.187, Vite 8, Tailwind 4
├── vite.config.ts
├── tsconfig.json
├── tsconfig.strict.json
├── vercel.json               Hosting, /api, and the /pad rewrite
├── api/
│   ├── signal.ts             WebRTC room relay, memory only, short TTL
│   └── leaderboard.ts        Honour-system lap posts, memory only
├── public/
│   ├── models/               car_model.glb, ferrari_f40.glb, porsche_911.glb,
│   │                         lamborghini_countach.glb, manifest.json,
│   │                         and the debug own-IP shells
│   ├── tracks/               One folder per circuit: track.json, some scene.glb bakes
│   ├── textures/             Track PBR scans used when present
│   ├── audio/                Prepared engine and ambience buffers
│   ├── draco/gltf/           Draco decoder for compressed GLBs
│   ├── basis/                KTX2 / Basis transcoder
│   ├── sw.js                 Service worker
│   └── manifest.webmanifest  Installable PWA
├── scripts/                  Asset checks, car optimize, track bake, budgets
├── tests/                    Node test runner specs
└── src/                      Application, simulation, and rendering
```

`public/tracks/*/scene.glb` on the flagship circuits is an older export of the same procedural builder (asphalt, kerbs, barriers, terrain rings). The game does not load those files. Every session rebuilds the circuit in `buildTrackScene`, so visual changes belong in `src/engine/trackMeshBuilder.ts`, `terrainBuilder.ts`, and the scenery builders.

### `src/` map

```mermaid
flowchart LR
  subgraph ui_layer [Interface]
    App[App.tsx]
    Hud[components and ui/hud]
  end
  subgraph session_layer [Session]
    RE[engine/RaceEngine.ts]
    SS[engine/services/SceneService.ts]
    RS[engine/services/RaceSession.ts]
  end
  subgraph sim_layer [Simulation]
    VM[simulation/VehicleModel.ts]
    CW[simulation/CollisionWorld.ts]
    RC[simulation/RaceControl.ts]
  end
  subgraph world_layer [World]
    TB[engine/trackMeshBuilder.ts]
    TR[engine/terrainBuilder.ts]
    GLB[engine/glbCarRig.ts]
  end
  App --> RE
  RE --> SS
  RE --> RS
  RS --> VM
  VM --> CW
  SS --> TB
  SS --> GLB
  TB --> TR
  Hud --> RE
```

### `src/engine`

The engine owns the Three.js scene and the session objects that talk to it.

| File | Role |
| --- | --- |
| `RaceEngine.ts` | Starts and stops sessions, selects the circuit, stores the qualifying order, asks the scene to load the GLB |
| `carPhysics.ts` | Session wrapper around the 120 Hz step. Applies garage wear to aero, power, grip, and brakes |
| `glbCarRig.ts` | Loads one GLB per era, hides ground cards, yaws the nose to +Z, scales to length, binds wheels |
| `f1CarBuilder.ts` | Procedural open-wheel placeholder. Hidden while a GLB is expected |
| `supercarBuilder.ts` | Procedural road-car placeholder. Same rule |
| `garageCarBuilder.ts` | Garage view of the same rigs. Placeholder stays hidden until the GLB attaches |
| `rivalField.ts` | Ten rivals. Same vehicle step. Loads the same GLB when the era has one |
| `terrainBuilder.ts` | Height field, biome colours, shoulder locked near the asphalt |
| `trackMeshBuilder.ts` | Asphalt ribbon, kerbs, gravel, grass verge, barriers, then calls pit and gantry |
| `skyAndLighting.ts` | Sky, sun, fog. Fog is light enough that the far barriers stay readable |
| `proceduralTextures.ts` | Canvas albedo for asphalt, red/white kerbs, grass, gravel, gantry sign |
| `audioEngine.ts` | Synthesized engine, tyre, and ambience. No licensed music |
| `deviceProfile.ts` | Phone, tablet, desktop. Phone pixel ratio is capped at 1 |
| `InputController.ts` | Keyboard, pad, touch, tilt |
| `particleSystem.ts` | Spray, smoke, debris |
| `SkidmarkTrailSystem.ts` | Skid ribbons |
| `planarReflection.ts` | Optional wet-road reflection |
| `perfStats.ts` | The `?perf=1` overlay |

`src/engine/services/`

| File | Role |
| --- | --- |
| `SceneService.ts` | Creates the scene, hides the placeholder car, swaps in the GLB, loads the circuit |
| `RaceSession.ts` | Grid, lights, laps, pit, flags. Applies `qualifyingOrderIds` when the start is not the menu attract mode |
| `RendererHost.ts` | WebGL renderer, size, pixel ratio |

`src/engine/track/`

| File | Role |
| --- | --- |
| `ribbonGeometry.ts` | Swept asphalt and barrier strips. Inner-corner vertices stay off the racing line |
| `pitAndGantryBuilder.ts` | Start line, silver gantry, pit building, light gantry |
| `environmentBuilder.ts` | Water, bridges, street skyline where the venue asks for them |

`src/engine/scenery/`

Grandstands, trees, fences, barriers dressing, and trackside boards. Sign bases sit on the terrain sample instead of floating at track height when the ground is just below the asphalt.

### `src/simulation`

This is the authoritative state. UI and rivals read it. They do not invent a second position.

| File | Role |
| --- | --- |
| `SimulationClock.ts` | Fixed 1/120 s steps, with a catch-up cap so a hitch does not simulate a minute |
| `VehicleModel.ts` | Longitudinal and lateral forces, ride height, the step the rest of the game calls |
| `WheelContact.ts` | Where each tyre meets the surface, including kerb lift |
| `TireModel.ts` | Slip, compound grip, temperature-style wear hooks |
| `Powertrain.ts` | Engine, hybrid deploy, gearing feel per era |
| `AeroModel.ts` | Downforce and drag, DRS when the ruleset allows it |
| `CollisionWorld.ts` | Wall face, bounce, damage threshold |
| `RaceControl.ts` | Flags, track limits, penalties |
| `RaceDirector.ts` | Yellow, VSC, safety car sequencing |
| `TrackEvolution.ts` | Rubber and wetness over a stint |
| `ReplayRecorder.ts` | Lap trace for the results scrubber |
| `HandlingTuning.ts` | Numbers the lab panel edits |
| `Rng.ts` | Seeded randomness. Documents that `Math.sin` is not identical across JS engines, so the leaderboard is unverified |

### `src/domain`

Rules and session policy, with no Three.js imports in the hot path where that can be avoided.

| File | Role |
| --- | --- |
| `featureFlags.ts` | `FEATURE_NON_F1_CARS` is on. Valkyrie is filtered out because it has no mesh. Fantasy circuits stay off |
| `carCatalog.ts` | Era id to ruleset id and rig id |
| `rulesets.ts` | DRS, ERS, mass, top speed, tyre list per era |
| `championship.ts` | Eight-round calendar. Interlagos is `br-1940`, which is the id in the circuit list |
| `vehicleState.ts` | The plain object the sim mutates |
| Weather, timing, daily challenge, and race-signal modules live beside these |

### `src/data`

| File | Role |
| --- | --- |
| `cars.ts` | Display names, dimensions, variants, and the physics scales the ruleset mirrors |
| `circuits.ts` | The 25 circuit records and liveries |
| `rigs/jr26.json` | Node names inside `car_model.glb`: `WHEEL_LF_128`, `FWING_22`, paint material `APXGP_paint` |
| `rigs/own_ip.json` | Contract for the debug chassis only |

### `src/track`

Loads and checks circuit JSON. `TrackLoader` reads `public/tracks/<id>/track.json` (centerline, elevations, corners, DRS zones, pit path). `TrackDesign.ts` turns that into per-sample width, curb type, and runoff. Corner salt changes the inside curb (`sausage`, `bevelled`, `positive_apex`) and the outside curb (`painted` or `negative_exit`) so two corners are not the same stripe. `TrackSpatialIndex` answers "which sample is nearest this XZ".

### `src/rivals`

`RacingLinePlanner` picks a line. `RacecraftPlanner` decides defend, attack, and pit. `RivalDriverController` turns that into throttle and steer for the shared vehicle step. Rivals are not a kinematic cheat on a spline.

### `src/rendering`

`CameraRig.ts` places four race cameras. Chase sits about 1.7 m behind the car. Nose sits just behind the body and looks down the nose. Deep is the same follow as Chase, three times further back. Overhead sits directly above the car and uses the car's forward as screen-up, so the nose points to the top of the frame. Shift, or the Boost button above Gas, holds full throttle and raises the speed cap. Portrait phones only stretch Chase a little. `CarAssetContract.ts` names the wheel pivots and LOD distances. `CarAssetValidator.ts` checks that a rig JSON's required nodes exist. Effects, material helpers, and a WebGPU spike live here too.

### `src/components`, `src/ui`, `src/app`

`App.tsx` is the mode switch: home, garage, race setup, race, results. Qualifying writes `setQualifyingOrder` before the race, and `selectCircuit` clears that order so a new track does not inherit the old grid.

`RacingHud.tsx` is the in-race chrome described above. `GarageSection.tsx` lists the visible eras from `getVisibleCarEras`. `RaceSetupPanel.tsx` is circuit, weather, laps, and car. The pad page is `pathname === '/pad'`.

`src/ui/hud` holds the dash pieces. `src/app` holds the shell and onboarding flags.

### `src/persistence`, `src/input`, `src/pwa`, `src/types`

Persistence is IndexedDB plus a localStorage backup: career, garage wear, settings, replays. Schema migrations live next to the stores. Export and import are JSON files the user downloads and drops back in.

`src/input` is the signaling contract and the WebRTC host used by the phone pad.

`src/pwa` registers the service worker, asks for a wake lock during a race, and handles install.

`src/types/racing.ts` is the shared unions. `CarEraId` is `'2026' | 'ferrari' | 'porsche' | 'mclaren' | 'fiat' | 'bmw' | 'valkyrie'`. Adding another id means updating every `Record<CarEraId, ...>`. The Countach reuses `mclaren` for that reason. `fiat` is the Punto GT. `bmw` is the E30 M3.

---

## Track, terrain, and environment

Circuits come from baked centerlines (`bacinger/f1-circuits`, MIT) with Copernicus elevations (CC BY 4.0 via Open-Meteo). The mesh is built at runtime.

What you should be able to tell apart from the car:

- Asphalt is a dark grey ribbon (`color` about `#8e969e`) with a worn racing groove in the shader.
- Kerbs are red and off-white sawtooth concrete from `proceduralTextures.ts`.
- The grass verge is a saturated green (`#2f7d34` / `#3e9442` / `#1b5c28` on parkland). It used to be multiplied by a near-white tint (`#eff3eb`), which washed the photograph of the grass out to a pale slab. That tint is now a green (`#3c8f3a`). Alpine is a cooler green. Desert and street keep sand and concrete.
- Gravel traps are a tan (`#c4a574`) so they do not read as more pale grass.
- The start gantry is silver, with the existing light strip and start-line decal. It was a near-black metal that disappeared against the barriers.
- The terrain shoulder within a few metres of the asphalt is locked to just under the road datum so the grass does not climb onto the tarmac or form a lip the car floats over.
- Signs and boards drop to the terrain height when the ground is slightly below the track.

Corner ribbons clamp vertices that would otherwise fold across the racing line on a tight radius. The wall sits outside the body, rebounds the car, and records damage once the impact is hard enough. That damage is what the garage scales into aero, power, grip, and brakes on the next outing.

Weather still drives the asphalt shader: wetness, puddles, dryness, and a low-strength reflection. Night multiplies the same materials. Those uniforms are already on the road mesh; they are the same idea as a "look" blend, applied per circuit rather than as a separate scene file.

---

## Cars in the garage

`FEATURE_NON_F1_CARS` in `src/domain/featureFlags.ts` is `true`. The picker shows:

1. Open-Wheel 2026 (JR-26) — `car_model.glb`
2. Ferrari F40 — `ferrari_f40.glb`
3. Porsche 911 Turbo (930) — `porsche_911.glb`
4. Lamborghini Countach LPI 800-4 — `lamborghini_countach.glb`

The first livery of each road car keeps the paint that shipped in the GLB. Another livery tints that paint. The 2026 car always accepts a livery, because its decals and numbers are designed to be replaced.

Class physics are still the ruleset attached to the era id (`hypercar-phev`, `gt3-na`, `supercar-v8`). Those numbers are game balance. They are not a claim that an F40 has a hybrid ERS system. The ruleset label in the UI matches the mesh.

Rivals in a road-car session load the same GLB. The parsed file is cached by URL so the player and the field do not download it twice.

---

## Race systems that are already in the sim

- Five-light start, jump-start check, and reaction time.
- Qualifying order is passed into `setupGrid` as `gridOrderIds`. The menu attract mode does not use that order.
- Track limits, warnings, and penalties through race control.
- DRS zones from the circuit JSON, when the era allows DRS.
- ERS deploy for eras whose ruleset has hybrid capacity. The 911 and the Countach rulesets have none.
- Pit lane path, tyre compounds, and wear.
- Yellow, virtual safety car, safety car, and blue flags.
- A ghost of the best lap, hidden when it sits on top of the player.
- A post-race trace with incident jumps.
- A championship calendar of eight rounds. The Brazil round id matches the circuit catalog.
- Daily seeds.
- An optional honour-system leaderboard. Times are not signed. Treat them as a local novelty.

---

## Ideas taken from other racing projects

Two public references shaped this pass. Nothing was copied as code or as a circuit mesh.

**Endurance Racing** at `https://endurance-racing.vercel.app/` (Anderson Mancini) is a Three.js endurance game: one deeply built circuit, a real scanned or authored mesh, a raycast vehicle, wet asphalt, and time-of-day looks as blends rather than separate games. The circuit model and the rain tech are not public source. What this project takes from that bar is the requirement that the car you drive is a real mesh, and that asphalt, grass, gravel, and the gantry must read as different materials from the cockpit. Wetness was already a shader on our asphalt. The gantry, verge tint, and gravel colour are the parts a driver can check without a replay.

**SceneView** (`github.com/sceneview/sceneview`, release `assets-v1`) hosts the road-car GLBs used here. Their credits file is the license source: Porsche 911 and Fiat Punto GT by Karol Miklas (CC BY 4.0), Ferrari F40 by Black Snow (CC BY 4.0), Countach LPI 800-4 and BMW M3 (E30) by Lexyc16 (CC BY-NC 4.0). SceneView itself is Apache 2.0. That license does not cover the models.

Other racing repositories were scanned for a freely licensed, non-AI, identifiable Porsche, Ferrari, and Lamborghini that could be vendored. Stylized CC0 packs were skipped because they are not those cars. Meshes with no clear license were not downloaded.

---

## Spatial frame

The world is Y-up and right-handed, matching Three.js.

- Track samples store a position, a tangent in the XZ plane, and a right vector. Asphalt, kerbs, walls, and the collision envelope all use that right vector. They do not each invent a perpendicular.
- The chase camera is placed from the car heading. It is not a second yaw integrated on its own.
- A loaded car is yawed once, in `ROAD_CAR_YAW` inside `glbCarRig.ts`, from a measured nose. There is no extra `rotation.y = Math.PI` on the Ferrari. An earlier path assumed a different Ferrari file whose nose pointed the other way. This F40 does not.
- Custom ribbon triangles are built so the top faces the sky. Materials that must be seen from both sides say so explicitly.

If a control feels reversed, fix the shared tangent or the single mount yaw. Do not add a second `atan2` in the camera.

---

## Build, test, and what is not verified here

```bash
npm test
npm run lint
npm run build
```

Unit tests cover the vehicle step, collisions, the championship id, camera height versus the T-cam, track design, and the JR-26 rig contract. They do not open a browser.

This workspace session did not drive a lap in a browser. After `npm run dev`, check four things yourself:

1. The menu car is the open-wheel GLB, not a smooth low-poly shell. The shell appears only with `?ownCar=1`, or if `car_model.glb` fails to parse.
2. Garage and race setup list Ferrari, Porsche, and Lambo, and each one is the photographic mesh.
3. The grass beside the asphalt is green, the gravel is tan, the road is dark, and the start gantry is a light metal bridge.
4. Hitting a wall kicks the car back in and the garage condition drops.

Phone layout, WebRTC on a real handset, and WebGPU timing are still unmeasured on hardware.

---

## Attribution and licenses

This section replaces the old `LEGAL.md` and `NOTICE.md`. It is a summary for people working on the repo. It is not legal advice.

### Code

Application source under `src/`, `tests/`, `scripts/`, and `api/` is MIT. See `LICENSE`.

The procedural chassis in `f1CarBuilder.ts` and `supercarBuilder.ts` is part of that MIT code. It is a fallback mesh, not the car shown when a GLB loads.

### Car meshes

| Asset | Source | License | Notes |
| --- | --- | --- | --- |
| `public/models/car_model.glb` | "F1 2025 APX GP APX01" by ModelCloud on Sketchfab | CC BY-NC-SA 4.0 | Decals can be hidden and paint tinted. Those edits stay under CC BY-NC-SA 4.0. Remove this file for a commercial build |
| `public/models/ferrari_f40.glb` | Ferrari F40 by Black Snow, via SceneView `assets-v1` | CC BY 4.0 | Credit Black Snow and link the license |
| `public/models/porsche_911.glb` | FREE 1975 Porsche 911 (930) Turbo by Karol Miklas, via SceneView `assets-v1` | CC BY 4.0 | Credit Karol Miklas |
| `public/models/lamborghini_countach.glb` | 2021 Lamborghini Countach LPI 800-4 by Lexyc16, via SceneView `assets-v1` | CC BY-NC 4.0 | Non-commercial. Do not put it on a store listing |
| `public/models/fiat_punto.glb` | 1995 Fiat Punto GT by Karol Miklas, via SceneView `assets-v1` | CC BY 4.0 | Credit Karol Miklas. Scaled to 3.76 m. Nose treated as +Z from the cabin bias |
| `public/models/bmw_m3_e30.glb` | 1986 BMW M3 (E30) by Lexyc16, via SceneView `assets-v1` | CC BY-NC 4.0 | Non-commercial. Scaled to 4.36 m. Nose is +Z |

SceneView's asset release is the download we used:

`https://github.com/sceneview/sceneview/releases/download/assets-v1/`

Their credits list is `assets/CREDITS.md` in that repository and `https://sceneview.dev/credits.html`.

The debug shells `car_own_ip_lod*.glb` are generated by `scripts/generate-own-car.mjs`. They are not shown unless `?ownCar=1`.

### Circuits, elevation, libraries

| Piece | Source | License |
| --- | --- | --- |
| Circuit centerlines in `public/tracks/` | `bacinger/f1-circuits` | MIT |
| Map context upstream of those lines | OpenStreetMap contributors | ODbL 1.0 |
| Elevation samples | Copernicus DEM GLO-90 via Open-Meteo | CC BY 4.0 |
| Three.js, React, Tailwind, Lucide | Their projects | MIT, and ISC for Lucide |
| Draco and Basis files in `public/draco` and `public/basis` | Three.js examples, Google Draco, Binomial Basis | Apache-2.0 / MIT |

### Server routes

`/api/signal` keeps WebRTC session descriptions in memory for a few minutes. It does not write accounts or IP logs.

`/api/leaderboard` stores a driver tag, a lap time, and a trace summary in memory. Anyone can post. Nothing is cryptographically attested. JavaScript trigonometry is not identical across browsers, so two honest clients can disagree by a small amount.

### Trademarks

Ferrari, Porsche, Lamborghini, Countach, 911, F40, and the circuit names are trademarks of their owners. They appear here because the meshes and the track geometry depict those objects. The presence of a mesh is not a brand partnership.

If a credit is wrong, replace the file and update the table above.

---

## Configuration reference

`public/models/manifest.json` lists LOD URLs. `lod0`, `lod1`, and `lod2` are null. `fallback` is `/models/car_model.glb`. The loader does not walk that manifest looking for a substitute chassis anymore. The 2026 URL is fixed. The manifest remains so `npm run assets:check` and a future compressed LOD pass still have a file to update.

`src/data/rigs/jr26.json` must keep matching `car_model.glb` node names. If you replace the 2026 mesh, update that JSON or the wheels will not steer. Road cars do not use that file. They bind wheels by material name (`tire`, `tyre`, `rim`) when those materials exist. The Countach file does not name its tyres, so its wheels stay on the body.

Garage wear is `loadGarageCondition` in the persistence layer, multiplied into downforce, power, grip, and brake force inside `carPhysics.ts`. Repairing a part in the garage changes the next session, not only the colour of a button.

---

## Troubleshooting

**I still see a smooth low-poly car.** The GLB failed. The console warning names the era. Confirm the file exists under `public/models/` and that the dev server was restarted after the files were added. `?ownCar=1` forces the debug shell on purpose.

**The road car faces the wrong way.** The mount yaw is `ROAD_CAR_YAW` in `src/engine/glbCarRig.ts`. Change that one number. Do not also rotate the mesh in the builder.

**The car is enormous or tiny.** Road cars scale from bounding-box length to the metres in `SUPERCAR_LENGTH_BY_ERA`. A new file in centimetres still works as long as the scale clamp (0.05 to 6) covers the ratio. A ground plane merged into the body will inflate the length. Flat meshes named `Plane` that are wider than 4 units are hidden before the box is measured.

**Grass still looks grey.** Venue overrides in circuit metadata can replace `vergeTint`. Desert and street venues are supposed to look like sand and concrete. Parkland and alpine use the greens in `getCircuitVenueProfile`.

**The start gantry is missing.** It is built for every circuit in `buildPitAndGantryComplex`, parented to sample 0, yawed with `atan2(tangent.x, tangent.z)`. If sample 0 is inside a wall or a tunnel entrance, the gantry is there and the camera may be past it within a second of the lights.

**Typecheck fails after a new era.** `CarEraId` is a union used as a key in rulesets, catalog, audio, and collision envelopes. A new id has to be added in all of those, or reuse an id the way the Countach reuses `mclaren`.

---

## Glossary

| Term | Meaning in this repo |
| --- | --- |
| Era | A `CarEraId`. One mesh, one ruleset, one garage row |
| Rig | The Three.js group plus wheel pivots the sim poses |
| Placeholder | The procedural chassis. Hidden when a GLB exists |
| Sample | One point on the centerline with tangent, right, width, and curb type |
| Verge | The grass or sand strip immediately outside the kerb |
| Envelope | The 2D shape `CollisionWorld` uses instead of mesh colliders |
| Honour system | The leaderboard. Self-reported times |
| Flagship `scene.glb` | An unused bake. Not the live track |

---

## File count and what not to delete

The live path is `src/` plus `public/models/*.glb`, `public/tracks/**/track.json`, `public/draco`, `public/basis`, `public/textures`, `public/audio`, and `public/sw.js`. Tests in `tests/` guard the sim. `scripts/generate-own-car.mjs` is how the debug shell is rebuilt; leave it even though the game ignores those GLBs by default.

Do not delete `car_model.glb` to "clean" the repo. That is the 2026 car. Do not point the 2026 loader at `car_own_ip_lod0.glb`. That is the shell this project was mistakenly showing whenever the real file was not the first successful load.

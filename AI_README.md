# AI README

Session log for Jack Race. The player-facing manual is `README.md`. This file records what was changed after the review, why the last pass still looked like nothing, and what is left.

## Why the last pass read as two percent

The previous code edits were real and the unit tests passed. They were also easy to miss from the cockpit.

The player group was created from the procedural builder first (`createVehicleRig` in `SceneService`). The 2026 GLB was supposed to replace it. If parsing or rig setup threw, the catch kept the procedural car and said nothing. The candidate list also appended `car_own_ip_lod*.glb`, so a failed load of the 21 MB file could settle on the generated shell. That shell is the "vibe coded" car. The file that should have been on screen the whole time is `public/models/car_model.glb`.

Track edits in that pass clamped ribbon vertices and locked the terrain shoulder. Those stop grass crossing the racing line. They do not change the colour of the ground. Parkland verge tint was `#eff3eb`, nearly white, multiplied onto the grass texture, so the surround stayed a pale slab. The start gantry material was `#16181c`, which disappears against the barriers. Flagship `public/tracks/*/scene.glb` files were never the live scene. They are an older bake of the same builder. Editing them would not have shown up.

## What this pass changed

### Cars

- `CAR_GLB_URLS` now points at four files:
  - `2026` → `/models/car_model.glb`
  - `ferrari` → `/models/ferrari_f40.glb`
  - `porsche` → `/models/porsche_911.glb`
  - `mclaren` → `/models/lamborghini_countach.glb` (garage name is the Countach; the id stayed `mclaren` so saved setups and `Record<CarEraId, …>` maps do not need a new union member)
- The 2026 loader returns only `car_model.glb`. `?ownCar=1` is the only way to get the generated shell.
- The placeholder rig is hidden as soon as the era has a GLB, in the race scene and in the garage. If the GLB throws, the placeholder is shown again and `console.warn` names the era.
- GLB parses are cached by URL so the player and the rival field share one download.
- Nose direction was measured from the files, then written as `ROAD_CAR_YAW`:
  - Porsche 911 and Ferrari F40 already face +Z (headlights at positive Z, tail lamps at negative Z). The old Ferrari path rotated 180 degrees for a different file. That rotation is gone.
  - The Countach faces -Z (white lamps at negative Z, red lamps at positive Z), so it yaws 180 degrees.
- Each road car is scaled to a real length (F40 4.36 m, 911 4.29 m, Countach 4.87 m). The clamp allows the Countach, whose raw bounds are about 9.8 m.
- Flat meshes named `Plane` that are wider than 4 units are hidden before the bounds are measured, so a ground card does not inflate the car.
- Tyre and rim materials are clustered into four corners when the file has them (the 911 and the F40). The Countach does not name its tyres, so those wheels stay on the body and still render.
- Paint detection matches the new materials (`F40_Skin`, `material`, `paint`, `coat`, `Material.002`). The first livery keeps the authored paint.
- `FEATURE_NON_F1_CARS` is true. Valkyrie is hidden because there is no mesh, and `resolveActiveCarEra('valkyrie')` returns `2026`.
- Display strings in `cars.ts` and `rulesets.ts` match the meshes. Physics tables were not rewritten; the ruleset text says the hybrid numbers are class balance.

The three road cars were downloaded from the SceneView `assets-v1` GitHub release after the credits page confirmed the licenses. Porsche and Ferrari F40 are CC BY 4.0. The Countach is CC BY-NC 4.0. The 2026 APX mesh remains CC BY-NC-SA 4.0. Credits are in `README.md`. `LEGAL.md`, `NOTICE.md`, `docs/*.md`, and `scripts/audio-sourcing.md` were removed so the repo has two Markdown files.

### Track, terrain, environment

- Parkland terrain colours are green (`#2f7d34`, `#3e9442`, `#1b5c28`) instead of olive-grey.
- Verge tint for parkland is `#3c8f3a` instead of `#eff3eb`. Alpine is a cooler green. Desert and street are unchanged.
- Asphalt material colour is `#8e969e` so the ribbon is darker than the grass.
- Gravel traps are tan (`#c4a574`) instead of near-white.
- The start gantry metal is silver (`#d5dbe3`) instead of near-black.

Earlier fixes that are still in the tree, from the pass before this one: ride height clearance, wall bounce plus garage damage, qualifying order wired into the grid, championship Brazil id `br-1940`, closer chase camera, phone pixel-ratio cap, HUD reduced to map, dash, pause, and bottom controls, sign bases dropped onto terrain, and the ghost hidden when it overlaps the player.

### Research that informed the pass

Endurance Racing (`https://endurance-racing.vercel.app/`) has no public source repo. The useful bar is a real car mesh, one readable surface language (asphalt versus grass versus gravel), and weather as a material blend. Those ideas were applied to the existing builder. Their Nürburgring model, Rapier vehicle, and rain tech were not copied.

SceneView's asset release is where the three road-car files came from. Other "free car" packs were skipped when they were stylized, AI-generated, or missing a license.

## Follow-up: cameras, venues, weather, tyres, paddock

Chase was still aiming several metres up the road, so the car stayed small. The other slots were a cockpit, a hood, and a distant TV cut, which do not show the car. The cycle is now Chase, Focus, Nose, and Apex. Chase is about 1.7 m behind with a 76–86 degree field of view. Focus, Nose, and Apex stay inside 3 m and still show the body. Home orbit distance is about 3.15 m.

Each of the 25 circuits has its own ground in `CIRCUIT_OVERRIDE_TUPLES`: biome, tree mix, ridge height, verge colour, and runoff. Monza is a flat royal park with grey gravel. Spa is dark Ardennes forest. Monaco is harbour rock and concrete. Zandvoort is dune sand. Interlagos keeps yellow runoff. Desert rounds (Bahrain, Qatar, Yas) are sand, not park grass. The paddock circuit card repeats that one-line character.

Weather grip now reaches the tyre model. Clear is full grip and a thin cloud deck. Overcast is 93%. Drizzle, rain, and heavy rain step down through 74%, 60%, and 46%, and slicks lose more on top of that (Soft keeps more of its wet grip than Hard). Sky cover follows the weather profile instead of forcing a dry cloud value.

The paddock no longer scrolls a circuit list or the setup column. Circuits are grouped into Europe, Americas, Asia-Pacific, and Middle East, with smaller cards so a region fits. Setup rows are shorter, the camera row is four buttons, and the brief heading is smaller so the column fits the screen.

## Follow-up: flat corners, Deep and Overhead, engine notes, boost

Every corner runoff is asphalt, with a gravel trap only on the inside of a slow corner. Grass starts outside that paved band. The green strip that sat on the kerb is gone. Corner banking is clamped to a small drainage crown, and the terrain beside the road rises much more slowly, so corners are flat instead of grass hills.

Cameras are Chase, Nose, Deep, and Overhead. Deep uses the chase offset times three. Overhead sits about 6.4 m above the car and uses the car's forward as screen-up.

Engine notes follow real pulse rates. The 2026 car is a high-rpm V6 turbo-hybrid with an electric whine. The F40 is a raspy flat-plane twin-turbo V8 with wastegate chatter on lift. The 911 Turbo (930) is a lower air-cooled flat-6 with the same chatter. The Countach is a smooth high V12 with no turbo. These are synthesized from those firing rates. Recorded exhaust audio was not copied.

Shift, and the Boost button above Gas, holds full throttle, skips the corner brake assist, and adds about 160 km/h to the speed cap with a much higher drive force.

## Follow-up: paddock fit, two cars, weather

The race setup sits in two columns inside a wider panel, so Daily, Car, Mode, laps, rivals, qualifying, season, handling, weather, time, tires, camera, and livery stay on screen together. The garage canvas fills the tab. The camera sits closer (about 2 m out, 30 degree field of view) and the repair dock is a short bar, so the body reads larger.

Two more licensed meshes are in the picker. Fiat Punto GT (`fiat`, CC BY 4.0, Karol Miklas) is a 1.4 turbo inline-4, scaled to 3.76 m, nose treated as +Z. BMW M3 E30 (`bmw`, CC BY-NC 4.0, Lexyc16) is a naturally aspirated S14 inline-4, scaled to 4.36 m, nose +Z. The E30 keeps its authored paint. Both have their own pulse-rate notes: turbo wastegate chatter for the Punto, a higher naturally aspirated four for the M3.

Weather skies are separate. Clear is bright and thin. Overcast is a flat grey with no rain. Drizzle is a cool grey with light fog and sparse streaks. Rain is darker with a denser curtain. Heavy rain is near-black, low sun, thick fog, and the full streak pool. Post-rain is a brighter broken cloud over a wet road with almost no drops. Grip numbers are unchanged.

## What is not done

A lap was not driven in a browser in this session. `npm test` and `tsc` are the checks that were run. The four things to look at after `npm run dev` are listed in `README.md`.

Still open, in the order that would change the game the most:

1. Confirm in the browser that `car_model.glb` appears, that the three road cars face +Z, and that the Countach scale looks like a car rather than a plaza. If the Countach wheels clip the road, ground it from the tyre contact instead of the whole bounding box.
2. Split or bind Countach wheels. The file has no tyre material names, so they do not spin. A follow-up can cluster small meshes that sit at the four corners.
3. Give the 911 and the F40 rulesets numbers that match those cars more closely. The current tables are still the old GT3 and SF90 balance, with labels corrected so the UI does not lie about the mesh.
4. Compress `car_model.glb` and the road cars. They are 7 to 21 MB each. `npm run assets:car` wants `@gltf-transform/cli`, which is not installed. A compressed LOD would cut the moment where the placeholder is hidden and the real car has not arrived.
5. One circuit built as a real environment mesh, in the sense Endurance Racing builds the Nürburgring, instead of only a better ribbon. The unused `scene.glb` bakes are not that mesh. They are the same generator.
6. A commercial build must drop `car_model.glb`, `lamborghini_countach.glb`, and `bmw_m3_e30.glb` or replace them with meshes whose licenses allow it.
7. Browser pass on phone width, wall impact into the garage, and qualifying grid order.
8. Valkyrie stays out of the picker until there is a licensed mesh. Do not put the procedural supercar back in that slot.

## Files touched in this pass

- `src/engine/glbCarRig.ts`
- `src/engine/services/SceneService.ts`
- `src/engine/garageCarBuilder.ts`
- `src/domain/featureFlags.ts`
- `src/domain/rulesets.ts`
- `src/data/cars.ts`
- `src/engine/terrainBuilder.ts`
- `src/engine/trackMeshBuilder.ts`
- `src/engine/track/pitAndGantryBuilder.ts`
- `public/models/ferrari_f40.glb`
- `public/models/porsche_911.glb`
- `public/models/lamborghini_countach.glb`
- `README.md`
- `AI_README.md`

Removed: `LEGAL.md`, `NOTICE.md`, `docs/TRACK_ENVIRONMENT_REBUILD.md`, `docs/CAR_COMMISSION_BRIEF.md`, `docs/MULTIPLAYER_DESIGN.md`, `scripts/audio-sourcing.md`. Their license and run notes are in `README.md`.

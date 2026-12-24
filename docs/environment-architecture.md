# JACK F1 — Environment Architecture & Section 1 Repository Findings

> Status: **Section 1 complete** (repository discovery + explicit Layer A / B / C runtime separation contract).  
> Scope: All 32 real & LibreCorsa circuits (25 Grand Prix + 7 LibreCorsa). The 5 custom multi-level circuits (`custom-*`) remain intact and are tracked separately from the 32-circuit authenticity scope.

---

## 1. Repository Source-of-Truth Findings (Section 1.4)

### 1.1 How All 32 Circuits Are Registered
- Registry file: `src/data/circuits.ts` (`export const CIRCUITS: CircuitMeta[]`).
- Total entries: **37** circuits — **25 Grand Prix** (`au-1953` through `es-2026`), **7 LibreCorsa** (`lc-rise` through `gb-goodwood`), and **5 Custom** (`custom-skyhelix`, `custom-caldera`, `custom-abyss`, `custom-glacier`, `custom-mobius`).
- Metadata stored per circuit: `id`, optional `bacingerId` (present on the 25 GP circuits), `name`, `gpName`, `country`, `city`, `lengthKm`, `direction`, `elevationDeltaM`, `seasons`, `seasonsLabel`, `centerLonLat`.

### 1.2 Where Track Data Is Stored
- Baked offline geometry (all 32 circuits): `public/tracks/<circuitId>.json` (`version`, `circuitId`, `coordinates: [lon, lat][]`, `elevations: number[]`, `elevationSource: "baked"`).
- Flagship baked bundles (3 circuits only): `public/tracks/<circuitId>/track.json` + `public/tracks/<circuitId>/scene.glb` for `be-1925`, `gb-1948`, and `it-1922`.
- Embedded fallback outlines: `src/data/fallbackOutlines.ts` (`FALLBACK_CIRCUIT_COORDS`).
- Authored corner/kerb/runoff/barrier/pit blueprints:
  - `src/data/trackDesigns.ts`: `be-1925`, `mc-1929` (2 circuits).
  - `src/data/trackBlueprintsExtra.ts`: `it-1922`, `gb-1948`, `jp-1962`, `br-1940`, `nl-1948`, `at-1969`, `us-2012`, `sg-2008`, `bh-2002`, `az-2016`, `ca-1978`, `ae-2009` (12 circuits).
  - **18 of 32 circuits currently lack authored blueprints** and fall back to curvature-derived `generateDefaultTrackDesign()`: `au-1953`, `es-1991`, `hu-1986`, `it-1953`, `cn-2004`, `mx-1962`, `sa-2021`, `qa-2004`, `us-2022`, `us-2023`, `es-2026`, `lc-rise`, `us-watkins`, `de-norisring`, `us-roadamerica`, `es-valencia`, `fr-lemans82`, `gb-goodwood`.

### 1.3 How Circuit IDs Connect to Geometry & Splines
- Entry point: `src/track/TrackLoader.ts` (`loadValidatedTrack(circuit)`).
- Resolution order:
  1. In-memory cache (`memoryTrackCache`).
  2. Flagship `/tracks/<id>/track.json`, then `/tracks/<id>.json` (unless `?liveTracks=1`).
  3. Local cache (`localStorage` `gorace_geo_v1_*`) or `FALLBACK_CIRCUIT_COORDS[id]`.
  4. Elevation via baked JSON, cached Open-Meteo sample, or procedural fallback.
- Spline construction: `src/track/TrackWorker.ts` (`buildTrackGeometryCore`):
  - Projects `[lon, lat]` into local XZ meters relative to mean lon/lat (`111320 * cos(lat)` east, `-110540` south).
  - Enforces winding direction matching `circuit.direction` (`Clockwise` vs `Counter-clockwise`).
  - Scales uniformly to match `circuit.lengthKm * 1000`.
  - Normalizes raw elevation so `minElev` sits near `0.08 m`, clamps extreme raw elevation deltas relative to `circuit.elevationDeltaM * 1.8`.
  - Runs 1 pass of control-point smoothing (`smoothControlPointsXZ`), constructs a closed centripetal `THREE.CatmullRomCurve3` (`tension = 0.5`), and resamples **`SAMPLE_COUNT = 1000`** evenly spaced `TrackSample` points.
- Design synthesis: `buildTrackDesignForCircuit(circuit, samples, totalLength)` attaches `TrackDesignData` (widths, camber, kerbs, runoffs, barriers, pit path, anchors, sector splits, racing line) and runs `auditTrackDesign()`.
- Note: `applyAuthoredBlueprint()` mutates `samples[i].right` and `samples[i].normal` during load to keep physics banking aligned with `camberRad` (clamped to `±0.016 rad`).

### 1.4 How Collision Surfaces & Physics Consume the Circuit
- Spatial index: `src/track/TrackSpatialIndex.ts` builds a `48 m` XZ spatial hash grid over the 1000 centerline `TrackSample` points with elevation- and `hintS`-based bridge disambiguation.
- Consumed by `src/engine/carPhysics.ts`, `src/engine/rivalField.ts`, `src/engine/services/RaceSession.ts`, `src/engine/services/SceneService.ts`, and `src/simulation/VehicleModel.ts`.
- Visual meshes are **not** the physics collision source of truth; physics queries `TrackData.samples` + `TrackData.design` via `TrackSpatialIndex`.

### 1.5 How Terrain, Scenery, Textures, and Lighting Are Selected & Built
- **Orchestrator**: `src/engine/services/SceneService.ts` (`loadCircuitScene`) loads `TrackData`, constructs `TrackSpatialIndex`, triggers `textures.loadTrackSurfaceMaps()`, calls `buildTrackSceneAsync()` (`src/engine/trackMeshBuilder.ts`), applies weather/atmosphere via `skyAndLighting.ts`, registers `rainOcclusionVolumes`, and adds `trackHandle.group` to the Three.js scene.
- **Asset pool**: `src/engine/trackAssetPool.ts` caches shared geometries, materials, instanced meshes, matrix scratch buffers, and shader uniforms across circuit switches.
- **Biome/palette selection**: `src/engine/terrainBuilder.ts` (`getCircuitVenueProfile` / `CIRCUIT_OVERRIDE_TUPLES`). All 32 circuits have tuple overrides, but only 4 broad biome buckets exist (`alpine`, `desert`, `street`, `parkland`) and 5 building styles (`modern`, `historic`, `desert`, `tropical`, `neon`).
- **Landform selection**: `getVenueLandformProfile()` in `src/engine/terrainBuilder.ts` has explicit cases for 25 GP circuits, while **all 7 LibreCorsa circuits fall through to generic biome defaults**.
- **Environmental builders**:
  - `src/engine/track/environmentBuilder.ts`: animated coastal/harbor/caldera water plane, overpass viaduct bridges/piers, generic modern/historic street skyline blocks, neon blades, streetlamps, signal gantries, harbor quays, and yachts.
  - `src/engine/scenery/treesAndNatureBuilder.ts`: procedural pine, broadleaf, palm, acacia, mid-tree, shrub, and grass tuft geometry builders.
  - `src/engine/scenery/grandstandsBuilder.ts`: reusable cantilevered grandstands and instanced animated spectators.
  - `src/engine/scenery/tracksidePropsBuilder.ts`: tire stacks, marshal posts, signage, foliage cell LOD (`near`/`mid`/`far`/`hidden`), grass tufts, and landmark placement.
  - `src/engine/scenery/lightsAndLandmarksBuilder.ts`: floodlights, marshal shelters, and venue landmark models (explicit models currently exist only for `jp-1962`/`sg-2008`, `at-1969`, `us-2012`/`bh-2002`/`au-1953`, `az-2016`, `ae-2009`/`sa-2021`, `it-1922`, `be-1925`, `gb-1948`; all others fall back to a generic pavilion).
  - `src/engine/scenery/alpineShowcaseBuilder.ts`: additional alpine showcase props/details.
  - `src/engine/foliageAndProps.ts`: thin re-export barrel over `grandstandsBuilder.ts` and `tracksidePropsBuilder.ts`.
- **Textures & lighting**:
  - `src/engine/proceduralTextures.ts`: runtime procedural CanvasTextures + lazy local track PBR scan loader (`/textures/track-pbr/*`).
  - `src/engine/skyAndLighting.ts`: Rayleigh/Mie sky dome shader, dual-layer spherical-shell clouds, weather presets, time-of-day presets, PMREM outdoor cubemap baking, dynamic headlights/floodlight fill.
  - `src/engine/deviceProfile.ts`: phone/tablet/desktop capability detection governing pixel ratio, AA, shadows, anisotropy, and LOD multipliers.

### 1.6 Camera System
- `src/engine/RaceEngine.ts` (`updateCamera`) delegates to `src/rendering/CameraRig.ts`, passing player vehicle pose, `TrackData`, `sampleTerrainHeight`, camera mode (`Chase`, `Nose`, `In-Vehicle`, etc.), anchor markers (`track.design.anchors`), and TV/grid-intro/podium director states.

---

## 2. Three-Layer Separation Architecture (Section 1.5)

Implemented in `src/track/CircuitLayers.ts` and wired into `src/engine/trackMeshBuilder.ts` (`TrackSceneHandle.layers`):

| Layer | Contract / Group Name | Responsibility | Preserved Modules |
| --- | --- | --- | --- |
| **Layer A — Authoritative Circuit Geometry** | `AuthoritativeCircuitLayer` (`authoritativeHash` FNV-1a fingerprint) + `layerA:debug_overlay` | Read-only simulation contract: circuit ID, length, 1000-sample centerline, bounds, elevation, banking/camber, widths, corner specs, kerbs, runoff, barriers, pit lane, DRS zones, sector splits, anchors. Consumed by physics, AI, timing, and spatial index. | `src/track/TrackLoader.ts`, `src/track/TrackWorker.ts`, `src/track/TrackDesign.ts`, `src/track/TrackSpatialIndex.ts`, `src/track/CircuitLayers.ts` |
| **Layer B — Visual Circuit Geometry** | `layerB:visual_circuit` (`THREE.Group`, `userData.circuitLayer = 'B'`) | Visible track surface & immediate road corridor: swept asphalt + shader/rubber/drainage/markings, kerbs, sausage kerbs, apex bollards, concrete kerb backing, verge apron, gravel traps, painted asphalt runoff, Armco/concrete/TecPro barriers, coping rails, H-posts, reflectors, perimeter service road, Monaco tunnel shell. | `src/engine/track/ribbonGeometry.ts`, `src/engine/trackMeshBuilder.ts` |
| **Layer C — Environmental World** | `layerC:environmental_world` (`THREE.Group`, `userData.circuitLayer = 'C'`) | Surrounding world: 3-ring terrain mesh, water plane, overpass bridges, pit/gantry complex, street skyline/lamps/harbor quays/yachts, trees/shrubs/grass tufts, grandstands/spectators, marshal posts, floodlights, venue landmarks, alpine showcase features. | `src/engine/terrainBuilder.ts`, `src/engine/track/environmentBuilder.ts`, `src/engine/track/pitAndGantryBuilder.ts`, `src/engine/scenery/*` |

### Traversal & Invariant Preservation
- `environmentGroup` is added **first** to `group` so `terrain.mesh`'s 3 concentric rings remain the first 3 meshes in DFS traversal order — keeping existing `tests/trackGeometryFingerprint.test.ts` fingerprints for Monza (`it-1922`) and Spa (`be-1925`) identical byte-for-byte.
- Zero loose meshes are attached directly to the root `circuit:<id>` group.
- `layers.authoritative.authoritativeHash` lets automated tests verify that visual/environment edits never mutate Layer A track geometry.

---

## 3. Structural Coupling Notes for Subsequent Sections
1. **Pit lane visual road vs. pit buildings**: `buildPitAndGantryComplex()` currently builds both the pit buildings/gantry (Layer C) and the pit-lane tarmac ribbon (Layer B) under one call. Splitting its output into `visualGroup` (pit tarmac/markings) and `environmentGroup` (buildings/gantry) is deferred to the shared architecture stage.
2. **Hardcoded circuit IDs across modules**: Circuit identity is currently scattered across `DESERT_IDS`/`STREET_IDS`/`ALPINE_IDS`/`COASTAL_IDS`/`PALM_IDS`/`CIRCUIT_OVERRIDE_TUPLES`/`getVenueLandformProfile()` in `terrainBuilder.ts`, `if (circuitId === ...)` branches in `lightsAndLandmarksBuilder.ts`, and `AUTHORED_BLUEPRINTS` across two files. Section 11 will unify these into a validated data-driven `CircuitWorldDefinition`.
3. **18 missing authored track blueprints & 7 missing landform profiles**: Documented above for the full 32-circuit audit (`docs/circuit-audit.md`) and research dossier (`docs/circuit-research/`).
4. **Generic street & landmark assets**: Street circuits share one skyline/neon/lamp generator (`environmentBuilder.ts`), and 19 of 32 circuits fall back to a generic landmark pavilion (`lightsAndLandmarksBuilder.ts`).
5. **No real DEM/terrain heightfield yet**: Track elevation is baked along the 1D centerline, while off-track terrain is synthesized from procedural noise and `VenueLandformProfile`.

# 2026 Racing Game — 24-Module Reconstruction Log

## Active Status
- **Completed:** Modules 01–24 — FULL 24-MODULE PROGRAMME COMPLETE (code + assets + 101/101 unit tests + strict lint + production build verified; visual/audio capture limited by headless container without browser/GPU/speakers)
- **Next Pending:** None — awaiting user feedback after live browser/audio review
- **Awaiting User Approval:** Complete

---

## Completed Modules

### MODULE 01 — Road Surface Reconstruction
- **Date:** 2026-12-20
- **Research References:**
  - Three.js r187 PBR `MeshStandardMaterial` / `onBeforeCompile` documentation (`map`, `normalMap`, `roughnessMap`, `aoMap`, `uv` channel 0).
  - Stochastic / rotated tiling techniques (contrast-preserving blending; avoiding axis-aligned triangle-wave mirror folds; distance fading to prevent horizon aliasing).
  - Motorsport wet-road & rubber physics rendering (porosity darkening of porous asphalt vs. hydrophobic slickness on rubbered racing line; clearcoat-like specular reflection response).
- **Root Causes Identified (Audit):**
  1. **Wet-road double darkening:** `asphaltMat.color` darkened to `0.62` at the same time the shader multiplied `diffuseColor.rgb` by `0.34`, collapsing wet asphalt albedo near black (`~0.21`).
  2. **Mirror-fold anti-tiling artifacts:** `trackMeshBuilder.ts` used `abs(mod(..., 2.0) - 1.0)` triangle-wave folding on albedo only, leaving visible mirror creases and decoupling albedo from normal/roughness stone grain.
  3. **Missing crevice AO map:** `ProceduralTexturePack` had no `asphaltAoMap` and `asphaltMat` had no `aoMap` wiring.
  4. **Baked vertical stripes in procedural fallback:** `asphaltMap` and `asphaltRoughnessMap` baked vertical racing grooves directly into the tiling texture, causing smeared streaks under rotated sampling.
  5. **Roughness double-scaling:** `asphaltMat.roughness` was `0.76` while a `roughnessMap` was bound, crushing dry asphalt roughness too glossy (`~0.53`).
  6. **Flat dry sun sheen:** Dry sun glint used flat vertex normal `vTrackWNorm` rather than micro-perturbed aggregate normals.
  7. **Hard-edged skidmark quads:** `SkidmarkTrailSystem.ts` rendered solid rectangular `MeshBasicMaterial` planes with no feathered tire-rib alpha mask.
- **Changes Made:**
  - **`/src/engine/proceduralTextures.ts`**:
    - Added `asphaltAoMap` to `ProceduralTexturePack`, synthesized from a dual-scale toroidal Voronoi crushed-basalt heightfield (`[146..255]` linear crevice AO).
    - Rebuilt procedural fallback `asphaltMap` and `asphaltRoughnessMap` as pure isotropic mineral aggregate (removed baked vertical tire stripes & edge marbles) and added sparse pale quartz chips.
    - Upgraded `asphaltNormalMap` to dual-scale Voronoi (`54` + `112` cells desktop) + Sobel gain `28`.
  - **`/src/engine/trackMeshBuilder.ts`** (shader key `asphalt-dynamic-evo-v10-mod01-pbr`):
    - Wired `asphaltAoMap` (`aoMapIntensity: 0.72`) and calibrated `asphaltMat.roughness = 1.0` on desktop (`0.84` fallback on phone without `roughnessMap`).
    - Replaced triangle-wave mirror-fold anti-tiling with dual-scale rotated world-space stochastic taps (`aRot2`) + contrast-preserving merge + near-field stone grain.
    - Added distance-faded centimeter basalt micro-aggregate normal perturbation (`asphaltMicroHeight`, faded `10m -> 72m`) to stay crisp in chase/close cameras with zero horizon shimmering.
    - Added authentic pavement layers: ~3.7–4.0m paver machine lane joints/batch tones, transverse construction joints, glossy bitumen tar-overbanding crack repairs (`roughness ~0.28`), recessed edge drainage slots (`u ≈ 0.011 / 0.989`), scuffed FIA track-limit paint (`roughness ~0.46`), dynamic rubber & braking-zone lockup streaks, and off-line rubber marbles.
    - Fixed wet-road double-darkening (`asphaltMat.color` stays `0xffffff -> 0xe4e9ef` while shader applies physical porosity saturation darkening `1.0 -> 0.44`).
    - Added hydrophobic wet-rubber roughness contrast (wet racing line `0.06–0.14` vs. off-line damp aggregate `0.16–0.32`).
    - Upgraded dry sun glints to sample micro-perturbed world normal hint (`microNHint`).
  - **`/src/engine/SkidmarkTrailSystem.ts`**:
    - Generated a procedural grayscale RGB `alphaMap` (vertical fade + twin slick contact-patch stress ribs) so ring-buffered tire marks blend organically into the asphalt with zero extra draw calls. Properly disposed in `dispose()`.
- **Files Modified:**
  - `src/engine/proceduralTextures.ts`
  - `src/engine/trackMeshBuilder.ts`
  - `src/engine/SkidmarkTrailSystem.ts`
  - `tests/trackGeometryFingerprint.test.ts`
  - `tests/weatherAndEnvironment.test.ts`
  - `docs/RECONSTRUCTION_LOG.md` (new)
- **New Assets Created:**
  - Procedural `asphaltAoMap` (runtime CanvasTexture)
  - Procedural `streakTex` feathered skidmark `alphaMap` (runtime CanvasTexture)
- **Preserved Systems:**
  - Exact road geometry vertex count & track geometry fingerprints (`it-1922` / `be-1925`) preserved.
  - Existing CC0 photo-scan loading (`/textures/track-pbr/asphalt_{diff,nor,rough}.jpg`) preserved.
  - All physics, collision, AI, weather, audio, and HUD systems untouched.
- **Limitations / Validation Honesty:**
  - This container has no headless browser/WebGL GPU, so **rendered before-and-after screenshots cannot be captured here**. Verification relies on shader/material inspection, `npm test` (101/101), `npm run lint` (strict TS), and `vite build`.

---

### MODULE 02 — Road Geometry and Corner Engineering
- **Date:** 2026-12-20
- **Research References:**
  - FIA Grade 1 circuit engineering (12–15 m track width, 1–2.5% drainage crossfall on straights transitioning smoothly into single-plane superelevated banking inside corners with no upsetting center crown, flush edge drainage bevels).
- **Root Causes Identified (Audit):**
  1. `buildSweptAsphaltGeometry` applied the fixed `SWEPT_ROAD_DY` straight-line drainage crown even inside heavily banked corners (`|camberRad| > 0.02`), creating an unnatural centerline crest inside superelevated turns.
  2. Outer drop-skirt vertices (`-0.24 m`) polluted `geo.computeVertexNormals()`, bending and darkening edge normals right along the FIA white track-limit line.
  3. Road camber elevation math lived inline inside `buildSweptAsphaltGeometry` without a shared helper for adjacent kerbs, runoffs, and trackside props.
- **Changes Made:**
  - **`/src/engine/track/ribbonGeometry.ts`**:
    - Exported shared `getRoadCamberSin(camberRad)` and `getRoadCamberLift(lateralOffsetM, camberRad)` helpers so every adjacent ribbon matches road edge banking to the millimeter.
    - Smoothly flattened `SWEPT_ROAD_DY` crown inside banked corners (`crownScale = 1 - smoothstep(0.015, 0.045, Math.abs(ds.camberRad))`) while keeping crisp outer white-line drainage bevels.
    - Decoupled outer drop-skirt normals (`c = 0` and `c = totalCols - 1`) from road-deck edge normals (`c = 1` and `c = cols`), recomputing top-deck edge normals exclusively from top-deck neighbors for clean lighting along track borders.
- **Preserved Systems:** Exact asphalt vertex count, indices, collision `TrackSpatialIndex`, and physics banking parity preserved.

---

### MODULE 03 — Kerbs, Runoff and Track Boundaries
- **Date:** 2026-12-20
- **Research References:**
  - FIA Grade 1 kerb typology (Type 1 flat/negative exit kerbs, Type 2 beveled wedge kerbs, Type 3 positive apex rumble kerbs, sausage deterrents, combo step kerbs), high-friction painted asphalt runoff zones, and track-aligned raked rounded river-gravel traps.
- **Root Causes Identified (Audit):**
  1. **Major defect:** `buildProfiledCurbGeometry` and `buildRibbonGeometry` did **not** apply `camberSin`, causing kerbs, concrete backing slabs, gravel traps, and runoff zones to float or sink up to **~34 cm** relative to banked tarmac edges.
  2. All kerb types shared essentially the same rounded profile (only scaling `negative_exit` height).
  3. Roughness double-scaling on `curbMat` (`0.62`), `concreteMat` (`0.86`), `paintedRunoffMat` (`0.70`), and `gravelTrapMat` (`0.94`) multiplied bound roughness maps.
  4. `attachPaintedRunoffShader` used fixed `fw = 0.008` stripe widths (shimmering at distance) and lacked rubber scuff wear; `gravelTrapMat` used arbitrary diagonal world sine waves instead of track-aligned lateral rake grooves; `curbMat` lacked wet-weather saturation & sheen.
  5. Sausage kerbs were plain orange capsules and apex bollards lacked a reflective white collar band and banking tilt.
- **Changes Made:**
  - **`/src/engine/track/ribbonGeometry.ts`**:
    - Added optional backwards-compatible `camberBySample` parameter to `buildRibbonGeometry` using `getRoadCamberLift`.
    - Snapped all 6 ring points of `buildProfiledCurbGeometry` vertically to `getRoadCamberLift(pt.off, ds.camberRad)` and sculpted **6 distinct FIA kerb cross-sections** (`negative_exit`, `bevelled`, `positive_apex`, `sausage`, `combo`, `painted`) while preserving exact 6-ring topology.
  - **`/src/engine/trackMeshBuilder.ts`**:
    - Passed `sampleCamberRad` into verge, concrete kerb backing, gravel traps, gravel retention lip, and asphalt runoff ribbons.
    - Calibrated desktop `roughness: 1.0` on `curbMat`, `concreteMat`, `paintedRunoffMat`, and `gravelTrapMat` so PBR roughness maps govern physical sheen cleanly.
    - Upgraded `attachPaintedRunoffShader` (`painted-runoff-fia-v3-mod03`) with `fwidth()` derivative-antialiased FIA separator stripes, distance-faded high-friction ribs, and inner-edge rubber scuff bands.
    - Upgraded `attachCurbCreviceAOShader` (`curb-crevice-ao-v4-mod03`) with `uWetness` darkening and wet sheen (`roughnessFactor -> 0.16`).
    - Upgraded `gravelTrapMat` (`gravel-world-blend-v2-mod03` / `desert-sand-trap-v2-mod03`) with track-aligned lateral tractor-rake grooves via `vGravUv.x`, wet darkening, and damp pebble sheen.
    - Rebuilt `sausageKerbs` as extruded bevel-shouldered FIA deterrent blocks on dark rubber anchor rims and `apexBollards` with white reflective collar bands (vertex-colored, single draw call each), tilted to match banked road crossfall (`pushBankedDummy`).
- **Fingerprint Impact:** Monza (`it-1922`) `516` meshes / `434976 -> 435282` verts (`+306`), Spa (`be-1925`) `701` meshes / `496089 -> 496395` verts (`+306`) — exact vertex delta from upgraded sausage kerbs & apex bollards.

---

### MODULE 04 — Racing Car Exterior Reconstruction
- **Date:** 2026-12-20
- **Research References:**
  - 2026 FIA Formula 1 technical regulations (`1900 mm` max width, `3400 mm` max wheelbase, `-25 mm` front / `-30 mm` rear narrower tyres, narrow front wing with simplified endplates & reduced outwash, active aero flaps, partial flat floor, in-washing wheel-wake control boards, **no lower rear beam wing**, rear endplate LED safety lights).
- **Root Causes Identified (Audit):**
  1. `scripts/generate-own-car.mjs` still used `3.60 m` wheelbase (`z: ±1.80`, mismatched with `src/data/rigs/own_ip.json` `rawWheelbaseM: 3.4`), wider old-era tyres (`0.305/0.380`), and the outlawed lower rear `rwBeam` wing.
  2. Sidepod intakes were plain `BoxGeometry` bricks; front/rear wing endplates were flat boxes; side mirrors, floor edge-wing blades, diffuser strakes, cooling louvres, wake-control bargeboards, and rear endplate safety lights were missing.
  3. `ProceduralTexturePack` had no `carbonNormalMap` or `carbonRoughnessMap`, and `glbCarRig.ts` left `carbon` as a plain `MeshStandardMaterial` with no weave relief or satin clearcoat.
- **Changes Made:**
  - **`/src/engine/proceduralTextures.ts`**: Added matching 2x2 diagonal twill weave `carbonNormalMap` and anisotropic-sheen `carbonRoughnessMap` (typed `THREE.Texture`) to `ProceduralTexturePack`.
  - **`/scripts/generate-own-car.mjs`**: Rebuilt `public/models/car_own_ip_lod{0,1,2}.glb` to 2026 F1 proportions (`3.40 m` wheelbase, `1900 mm` outer width, `0.28 m` front / `0.35 m` rear tyres), removed outlawed lower rear `rwBeam`, added sculpted shark-mouth sidepod intakes with recessed dark cavities & eyebrow splitters, 2026 in-washing wheel-wake bargeboards, extruded beveled front/rear wing endplates with footplates/diveplanes & rear LED safety strips, side mirrors with twin stays, partial flat floor edge-wings, 4 vertical rear diffuser strakes, engine-cover cooling gill louvres, and halo fairing collar while preserving all Contract-v1 node and material names.
  - **`/src/engine/glbCarRig.ts`**: Upgraded desktop `2026` `carbon`/`APXGP_carbon` materials to `MeshPhysicalMaterial` (`clearcoat: 0.34`, `clearcoatRoughness: 0.26`) with guarded `carbonMap`, `carbonNormalMap`, and `carbonRoughnessMap` wiring (`roughness: 1.0` when `roughnessMap` is attached).
  - **`/tests/trackGeometryFingerprint.test.ts` & `/tests/weatherAndEnvironment.test.ts`**: Added `carbonNormalMap`/`carbonRoughnessMap` to headless texture mocks; updated exact `+306` vertex count fingerprint.
- **New / Regenerated Assets:**
  - `public/models/car_own_ip_lod0.glb` (`292.6 KB`, budget `<= 4 MB`)
  - `public/models/car_own_ip_lod1.glb` (`225.5 KB`)
  - `public/models/car_own_ip_lod2.glb` (`158.9 KB`)
  - Procedural `carbonNormalMap` & `carbonRoughnessMap` (runtime textures)
- **Preserved Systems:** All Contract-v1 rig nodes, materials, LOD budgets (`assets:check` green), physics, AI, audio, and HUD controls (no wiremesh fences, no tire selector, no rewind/engineer/drive-through, top-right Camera/Sound/Pause only).
- **Limitations / Validation Honesty:**
  - This container has no headless browser/WebGL GPU, so **rendered before-and-after screenshots cannot be captured here**. Verification relies on GLB contract/budget validation, shader/material inspection, `npm test`, `npm run lint` (strict TS), and `vite build`.

---

### MODULE 05 — Wheels, Tyres and Brakes
- **Date:** 2026-12-21
- **Research References:**
  - 2026 FIA Formula 1 technical regulations (18-inch rim with radial turbine aero wheel covers, narrower tyres `-25 mm` front / `-30 mm` rear, updated chequered-flag sidewall motif, differential carbon-ceramic brake rotor sizing `325–345 mm` front vs `260–280 mm` rear with denser 2.5 mm cross-drilled perforations, multi-piston monobloc calipers, inner brake cooling ducts).
- **Root Causes Identified (Audit):**
  1. **Critical occlusion defect in `/scripts/generate-own-car.mjs`:** `TYRE_${w.key}` was a solid closed `CylinderGeometry(0.354, 0.354, w.width * 0.96)` wider and larger than `RIM_${w.key}` (`0.228 m`), completely hiding rims, brake discs, and calipers from the side.
  2. `RIM_${w.key}` was a plain dark cylinder with no barrel flange, aero cover, or red/blue anodized centerlock nut; `DISC_${w.key}` used identical `0.168 m` front/rear radius; `CALIPER_${w.key}` was a plain box with no brake duct.
  3. `getOrCreateCompoundSidewallTexture` in `/src/engine/glbCarRig.ts` painted only a bare ring when `!originalTex` (true for `car_own_ip_lod*.glb`), omitting curved `PRISMA` / `P-SPEC` lettering and chequered-flag accents.
  4. `brake_disc` materials did not bind `brakeDiscMap` and used a static orange emissive color regardless of rotor temperature.
- **Changes Made:**
  - **`/src/engine/proceduralTextures.ts`**: Upgraded `wheelCoverMap` (18 sculpted radial turbine cooling extraction vanes, dark vent slots, machined bead flange rings, neutral hub recess), `brakeDiscMap` (28-radial × 4-ring fine cooling perforations, radial slots, brushed pad sweep scoring, 10 floating bell bobbins), and `tireSidewallMap` (2026 chequered-flag curved arc ticks flanking `PRISMA` / `P-SPEC` lettering and radial molding ribs).
  - **`/scripts/generate-own-car.mjs`**: Replaced solid tyre cylinder with outward-wound hollow curved sidewall shell (`buildHollowTyreSidewallGeometry`) exposing the 18" wheel well; rebuilt `RIM_${w.key}` as a composite group (`rim_metal` barrel + outer bead torus + polar-UV `wheel_cover` disc + inner carbon backing + anodized hexagonal `nut_left` red / `nut_right` blue centerlock nut); differentiated `DISC_${w.key}` (`0.172 m` front vs `0.146 m` rear); sculpted multi-part monobloc `CALIPER_${w.key}` with integrated non-spinning `BRAKE_DUCT_${w.key}` nested in the upright so it steers cleanly.
  - **`/src/engine/glbCarRig.ts`**: Wired `wheelCoverMap`, `brakeDiscMap`, `rim_metal`, `nut_left`/`nut_right`, vulcanized rubber roughness tuning, chequered-flag `PRISMA` / `P-SPEC` sidewall fallback compositing in `getOrCreateCompoundSidewallTexture`, and dynamic temperature-driven brake glow color ramp (dark cherry `< 480 °C` → orange `480–820 °C` → incandescent amber `> 820 °C`).
- **Preserved Systems:** `WHEEL_*`, `STEER_*`, `AXLE_*`, `TYRE_*`, `TYRE_TREAD_*`, `RIM_*`, `DISC_*`, `CALIPER_*` node names, `0.355 m` contact radius grounding flush on tarmac, GPU tyre deformation, and LOD budgets.

---

### MODULE 06 — Vehicle Livery, Branding, Names and Text
- **Date:** 2026-12-21
- **Root Causes Identified (Audit):**
  1. `car_own_ip_lod{0,1,2}.glb` had zero livery accent geometry, zero racing number plaques, zero sidepod/rear-wing sponsor signage, and zero driver code badges — every 2026 car rendered as a monotone hull.
- **Changes Made:**
  - **`/scripts/generate-own-car.mjs`**: Added `livery_accent` trim (halo fairing collar, front-wing upper flap, mirror caps, sidepod shoulder slash, dorsal sharkfin leading blade) and flush UV'd `polygonOffset` decal plates (`NUMBER_NOSE`, `NUMBER_FIN_L/R`, `LIVERY_DECAL_L/R`, `RWING_SIGN` facing `-Z` toward chase camera, `DRIVER_TAG_L/R`) using `decal_sidepod`, `decal_number`, `decal_wing`, and `decal_driver`.
  - **`/src/engine/glbCarRig.ts`**: Added cached high-DPI anisotropic original-IP canvas texture builders (`VELOCE AERO`, `KINETIC EV • CHRONO TIME`, `APEX OIL`, `JR-26 #N`, high-voltage FIA safety triangle, dynamic livery chevron slash) with `flipY = false` matching glTF UV convention, `alphaTest: 0.06`, `depthWrite: false`, and `polygonOffsetFactor: -1`. Wired `livery_accent` and decal maps in `setLivery(livery)` AND on distant `lod2Root` rival cars so multi-tone livery reads coherently at all distances.
- **Preserved Systems:** All 7 Contract-v1 required materials retained; 100% original-IP motorsport branding (zero trademarked marks).

---

### MODULE 07 — Windows, Cockpit and Interior Details
- **Date:** 2026-12-21
- **Root Causes Identified (Audit):**
  1. `DRIVER_HELMET` was a bare single sphere with no visor, brow strip, ducktail spoiler, or HANS collar.
  2. `STEERING_WHEEL` was a plain box with `LCD_SCREEN` facing `+Z` (away from the driver's eyeline!).
  3. No matte Alcantara headrest foam collar or roll-hoop onboard T-cam pod existed; `glass` used plain `MeshStandardMaterial`; the LCD dash texture was low-resolution (`256x128`) with sparse layout.
- **Changes Made:**
  - **`/scripts/generate-own-car.mjs`**: Added matte Alcantara `COCKPIT_HEADREST` (`cockpit_pad`, `roughness: 0.94`) and roll-hoop `T_CAM` pod with twin dark lenses; rebuilt `DRIVER_HELMET` as a nested group (composite shell dome, lower paint band, curved iridium visor, Zylon brow strip, rear aero ducktail spoiler, HANS neck collar); rebuilt `STEERING_WHEEL` as a sculpted butterfly chassis with twin rubber grips, upper LED brow (`TAG_1..11_LED` facing `-Z`), 3 colored rotary dials, rear carbon shift/clutch paddles, and `LCD_SCREEN` rotated to face **`-Z`** (directly toward `COCKPIT_CAM`).
  - **`/src/engine/glbCarRig.ts`**: Upgraded desktop `2026` `glass` materials to iridium-coated `MeshPhysicalMaterial` (`roughness: 0.04`, `metalness: 0.88`, `clearcoat: 1.0`, `iridescence: 0.55`, `iridescenceIOR: 1.4`, `envMapIntensity: 1.65`); tuned `cockpit_pad` roughness (`0.94`); upgraded `updateCockpitDisplay` from `256x128` to crisp **`512x256`** motorsport telemetry LCD (15-segment RPM bar graph, oversized gear readout, speed `KM/H`, ERS battery bar, `OPEN`/`AVAIL`/`OFF` DRS pill, `BIAS / DIFF / MAP` bottom strip).
- **New / Regenerated Assets:**
  - `public/models/car_own_ip_lod0.glb` (`453.4 KB`, budget `<= 4 MB`)
  - `public/models/car_own_ip_lod1.glb` (`352.9 KB`, budget `<= 2 MB`)
  - `public/models/car_own_ip_lod2.glb` (`259.5 KB`, budget `<= 1 MB`)
- **Preserved Systems:** `setCockpitViewActive(true)` hides the entire `DRIVER_HELMET` group automatically; all 101 unit tests pass including GLB Contract-v1 & LOD triangle budget checks.
- **Limitations / Validation Honesty:**
  - This container has no headless browser/WebGL GPU, so **rendered before-and-after screenshots cannot be captured here**. Verification relies on mathematical UV/winding checks, GLB asset validation, `npm test` (101/101), `npm run lint` (strict TS), and `vite build`.

---

### MODULE 08 — Sky, Clouds and Atmosphere
- **Date:** 2026-12-21
- **Research References:**
  - Analytic Henyey-Greenstein Mie forward-scattering phase (`g = 0.72` broad halo + `g = 0.92` tight solar aureole) paired with Rayleigh zenith-to-horizon scattering, ozone twilight absorption, and anti-solar Belt of Venus cooling.
  - Dual-layer spherical-shell cloud ray projection (`sqrt(R*y^2 + ...) - R*y`) with Beer-Lambert optical depth and domain-rotated fBM noise (local `mat2` inside `fbm()` for WebGL1/WebGL2 compatibility).
- **Root Causes Identified (Audit):**
  1. **Barren dry skies:** `skyAndLighting.ts` capped `Dry` weather cloud cover to `<= 0.12`, leaving clear race days with an empty dome.
  2. **Axis-aligned cloud noise & horizon stretching:** Unrotated fBM noise and flat-plane cloud projection caused visible grid streaks and pinched horizon bands.
  3. **Fixed dome elevation (`y = 0`):** High-altitude circuits (e.g., Spa) shifted the visual horizon away from car altitude.
  4. **Sparse PMREM outdoor reflections:** Baked outdoor cubemap lacked multi-harmonic cumulus reflection bands and low-sun Mie warmth matching the sky shader.
  5. **Hard below-horizon cut:** Planar reflections showed a sharp clip seam below `dir.y = 0`.
- **Changes Made:**
  - **`/src/engine/skyAndLighting.ts`**:
    - Rebuilt sky dome fragment shader with analytic Rayleigh/Mie (`hgPhase`), twilight ozone belt, anti-solar Belt of Venus cooling, soft below-horizon fade, limb-darkened solar disc (cloud-attenuated), cool anti-solar moon disc & halo at night/dusk, and multi-temperature twinkling starfield with diagonal Milky Way dust-lane glow.
    - Implemented dual-layer curved spherical-shell cirrus & cumulus clouds with Beer-Lambert optical depth (`exp(-density * 1.95)`), dual-lobe silver lining, cool blue daytime undersides, warm crimson-amber sunset bellies, and local rotated `fbmRot` inside `fbm()`.
    - Raised `Dry` weather cloud cover floor from `0.12` to `0.34` (Day) / `0.38` (Dawn/Sunset/Dusk) / `0.22` (Night).
    - Upgraded `getOrBakeOutdoorEnv` PMREM cubemap with multi-harmonic cumulus bands and warmer low-sun Mie glow; anchored `skyDome.position.set(carPos.x, carPos.y, carPos.z)`.
- **Preserved Systems:** Weather profile blending, sun/moon lighting rigs, fog sync, and all physics/gameplay/HUD systems unchanged.

---

### MODULE 09 — Terrain and Landscape
- **Date:** 2026-12-21
- **Research References:**
  - Slope/height-blended PBR terrain splatting with rotated dual-scale anti-tiling and crevice AO darkening at terrain-to-cliff transitions.
- **Root Causes Identified (Audit):**
  1. **Silent `roughnessMap` overwrite & double-scaling:** `terrainBuilder.ts` bound `baseRoughnessMap` while keeping `roughness < 1.0`, and then overwrote `roughnessFactor` unconditionally in `#include <roughnessmap_fragment>`.
  2. **Silent `normalMap` overwrite:** `#include <normal_fragment_maps>` replaced `normal` unconditionally, discarding bound `baseNormalMap` tangent-space relief.
  3. **Visible tiling & flat infield verges:** Single-scale texture taps repeated visibly on wide banks, and infield grass lacked maintained motorsport mowing stripes.
- **Changes Made:**
  - **`/src/engine/terrainBuilder.ts`** (`customProgramCacheKey` bumped to `terrain-ring-v7-mod09-10-...`):
    - Calibrated `roughness: 1.0` when `baseRoughnessMap` is bound and updated `#include <roughnessmap_fragment>` to blend slope polish (`0.72`) and wetness *with* `roughnessFactor`.
    - Updated `#include <normal_fragment_maps>` to layer view-space procedural strata/ripple gradients **onto** `normal` rather than overwriting `baseNormalMap`.
    - Added GLSL `heightBlendMask` and `rotUv` helpers for dual-scale rotated anti-tiling across `uDirtWearMap`, `uSoilDirtMap`, and `uGravelMap`.
    - Added height-blended splatting for forest floor, edge soil wear, gravel scree, desert reg, triplanar stratified rock, slope-to-cliff crevice AO darkening (`seamAo`), and subtle maintained infield circuit mowing stripes (`vTerrainMeta.w < 0.28`, non-desert).
- **Preserved Systems:** `evaluatePoint`, `writeVertex`, exact vertex counts, and exact `min`/`max` bounding boxes kept untouched (`trackGeometryFingerprint.test.ts` passes cleanly on Monza and Spa).

---

### MODULE 10 — Hills, Mountains and Distant Background
- **Date:** 2026-12-21
- **Research References:**
  - Altitude-aware Rayleigh aerial perspective with forward Mie scatter, wind-drifted alpine snow accumulation, and alpenglow rim warmth.
- **Root Causes Identified (Audit):**
  1. Mid/far hills read as smooth plastic surfaces below the tree line where instanced vegetation thins out.
  2. Alpine peaks lacked windward/leeward snow drift contrast and warm low-sun alpenglow; desert dunes lacked windward/slip-face tonal separation.
  3. Outer terrain ring edges terminated noticeably against the sky dome in low fog.
- **Changes Made:**
  - **`/src/engine/terrainBuilder.ts`**:
    - Added distant forest canopy carpet stippling on mid/far hills below `uTreeLineH` (non-desert, non-cliff).
    - Added aspect-aware wind-drifted alpine snow (cool cobalt shadows vs. sunlit crests), warm dawn/sunset alpenglow on high sunlit rock faces, and desert windward/slip-face dune tonal contrast.
    - Added altitude-aware Rayleigh haze (peaks rising above low-lying valley mist) with warm forward Mie scatter and seamless outer-edge dissolve (`edgeMelt = smoothstep(0.78, 0.98, vTerrainMeta.w)`) blending directly into `fogColor`.
- **Files Modified (Modules 08–10):**
  - `src/engine/skyAndLighting.ts`
  - `src/engine/terrainBuilder.ts`
  - `docs/RECONSTRUCTION_LOG.md`
- **Verification (Modules 08–10):**
  - `npm test`: **101/101 passed** (including `trackGeometryFingerprint.test.ts` and `weatherAndEnvironment.test.ts`).
  - `compile_applet`: Build succeeded.
  - `lint_applet`: `tsc --noEmit && tsc -p tsconfig.strict.json --noEmit` clean.
- **Limitations / Validation Honesty:**
  - This container has no headless browser/WebGL GPU, so **rendered before-and-after screenshots cannot be captured here**. Verification relies on shader/material inspection, automated geometry fingerprint tests, unit tests, strict TypeScript linting, and production build compilation.

---

### MODULE 11 — Grass, Trees and Vegetation
- **Date:** 2026-12-21
- **Research References:**
  - Real-time Three.js instanced foliage (upward-blended hemisphere normals for sunlit blades, multi-octave wind gust wave + flutter vertex displacement, view-dependent chlorophyll subsurface translucency, botanical alpha-tested leaf sprays and pine bough cards).
- **Root Causes Identified (Audit):**
  1. **Barren pine cone silhouettes:** `populateTreeSpecies` passed `cardGeo: null` for pines even though `buildPineGeometries` already constructed `cardGeo`.
  2. **Flat polka-dot leaf cards & stubby palm fronds:** `leafCardMap` drew simple ellipses with a straight line; `palmFrondMap` drew symmetric flat teardrops at `256×128`.
  3. **Stark dark/bright grass blades:** `grassTuftGeo` kept sideways raw triangle normals, flipping abruptly between lit and black as the camera passed.
  4. **Single-sine wind sway:** `attachWindSwayShader` lacked rolling gust waves, tip flutter, and upward normal softening for subsurface backlighting.
  5. **Roughness double-scaling on marshal pads:** `padMat` bound `asphaltRoughnessMap` while leaving `roughness: 0.88`.
- **Changes Made:**
  - **`/src/engine/proceduralTextures.ts`**: Rebuilt `barkMap` with finer fissures & subtle lichen variation; rebuilt `leafCardMap` as branching twigs carrying pointed ovate leaves with midribs and inner-crown AO; upgraded `palmFrondMap` to `512×256` (desktop) tapered arched fibrous leaflets with sunlit rachis gradient and dry-tip variation.
  - **`/src/engine/scenery/treesAndNatureBuilder.ts`**: Blended `grassTuftGeo` vertex normals smoothly upward toward `(0, 1, 0)` with root-to-tip grounding bias.
  - **`/src/engine/scenery/sceneryMath.ts`**: Upgraded `attachWindSwayShader` (`foliage-wind-sss-v3-mod11-...`) with world-space rolling gust wave + high-frequency flutter, softened upward hemisphere normals, and warm golden-olive chlorophyll subsurface translucency.
  - **`/src/engine/scenery/tracksidePropsBuilder.ts`**: Wired `pineGeos.cardGeo` into pine trees across all cells; expanded verge grass tuft density (`210` mobile / `540` desktop) with organic twin/trio clump satellites on desktop; enriched blue-spruce and temperate autumn-amber (`!profile.hasPalms`) canopy color variation; fixed `padMat` `roughness: 1.0` when `asphaltRoughnessMap` is bound.

---

### MODULE 12 — Grandstands and Spectators
- **Date:** 2026-12-21
- **Research References:**
  - FIA Grade 1 cantilevered stadium grandstands (stepped seating risers, vomitory aisle safety handrails, laminated clearcoated balcony/skybox glazing, natural bay-clustered stadium crowds).
- **Root Causes Identified (Audit):**
  1. **Concrete roughness double-scaling:** `standWallConcreteMat` set `roughness: 0.86` while binding `concreteRoughnessMap`.
  2. **Single-bar seating tiers:** Rows used single solid `BoxGeometry` bars with no seat-base/backrest silhouette or aisle handrails.
  3. **Mechanical uniform crowd columns & bland animation:** Spectators spanned straight across vomitory aisles with tiny yaw jitter and a flat vertical bob wave.
  4. **Flat glazing:** Balcony and skybox glass lacked clearcoat reflection sheen.
- **Changes Made:**
  - **`/src/engine/scenery/grandstandsBuilder.ts`**:
    - Fixed `standConcreteWallV4` (`roughness: 1.0` when `concreteRoughnessMap` is bound, `normalScale: 0.72`).
    - Replaced single seat bars with dual dark seat-base benches + angled backrest ribs and added central steel aisle safety handrails down every vomitory stairway.
    - Upgraded `standBalconyGlassV2` and `standSkyboxGlassV2` to `MeshPhysicalMaterial` with clearcoat (`0.85–0.9`) and stronger `envMapIntensity` (`1.45–1.48`).
    - Increased spectator density (`1.45x` mobile / `2.75x` desktop), shifted spectators clear of vomitory aisles so fans cluster organically in seating bays, widened posture/yaw/scale variance, and enriched the team-merchandise apparel palette.
  - **`/src/engine/scenery/sceneryMath.ts`**: Upgraded `attachSpectatorCrowdShader` (`spectator-crowd-v2-mod12`) with phased Mexican-wave lifting, raised cheering arms, side-to-side sway, and multi-hue subtle stadium flash sparkle.

---

### MODULE 13 — Pit Buildings, Control Towers and Architecture
- **Date:** 2026-12-21
- **Research References:**
  - FIA Grade 1 pit complexes & Race Control towers (double-height low-E curtain-wall glazing, brushed aluminum composite cladding with expansion seams, outward-slanted anti-glare Race Control observation windows, braced steel portal gantries).
- **Root Causes Identified (Audit):**
  1. **Low-detail `512×256` pit facade:** `pitBuildingMap` used flat rectangles for hospitality glazing and garage bays.
  2. **Vertical Race Control glass:** Real FIA Race Control decks angle outward at the top to eliminate interior glare; ours was a near-vertical cylinder (`5.55` vs `5.05`).
  3. **Roughness double-scaling & missing PBR maps:** `bridgeConcrete` omitted `concreteNormalMap`/`concreteRoughnessMap`; `pitSplineMat` double-scaled `asphaltRoughnessMap`.
  4. **Unbraced portal arches & boxy venue landmarks:** Pit Entry/Exit arches lacked base footings and knee haunches; Spa (`be-1925`) chalet and Silverstone (`gb-1948`) wing were minimal 4-primitive blocks.
- **Changes Made:**
  - **`/src/engine/proceduralTextures.ts`**: Upgraded `pitBuildingMap` to **`1024×512`** (desktop) featuring brushed aluminum composite fascia with seam lines, double-height Paddock Club glazing with ceiling light strips, interior silhouettes, diagonal sky sheen, deep recessed garage interiors with overhead LED gantries, team-colored lintels, shutter jamb frames, and bay number plaques (`12`, `14`, `16`).
  - **`/src/engine/track/pitAndGantryBuilder.ts`**: Upgraded `prop:pitBldgV2` (`envMapIntensity: 1.18`) and `prop:towerGlassV2` (low-E `MeshPhysicalMaterial`, `roughness: 0.06`, `clearcoat: 1.0`, `envMapIntensity: 1.52`); rebuilt Race Control deck (`prop:towerDeckV3`) with authentic outward-slanted glazing (`6.02` top / `4.92` base), matching outward-angled mullions (`prop:towerObsRingV3`), and aviation warning beacon spire (`prop:towerCapV3`); added footings, knee haunches, and top cap trim to Pit Entry/Exit portals (`prop:pitPortalArchV2`); fixed `pitSplineMat` `roughness: 1.0` with guarded optional texture maps.
  - **`/src/engine/scenery/tracksidePropsBuilder.ts`**: Upgraded `bridgeConcrete` with guarded `concreteNormalMap`/`concreteRoughnessMap` (`roughness: 1.0` on desktop).
  - **`/src/engine/scenery/lightsAndLandmarksBuilder.ts`**: Rebuilt Spa (`be-1925`) Ardennes chalet (grounded plinth, terrace, timber mullions, recessed glass veranda, pitched roof dormer, fluted Raidillon media tower + red crown halo) and Silverstone (`gb-1948`) Wing (grounded plinth, structural mullions, gull-wing roof deck + ridge spine).
- **Files Modified (Modules 11–13):**
  - `src/engine/proceduralTextures.ts`
  - `src/engine/scenery/sceneryMath.ts`
  - `src/engine/scenery/treesAndNatureBuilder.ts`
  - `src/engine/scenery/tracksidePropsBuilder.ts`
  - `src/engine/scenery/grandstandsBuilder.ts`
  - `src/engine/track/pitAndGantryBuilder.ts`
  - `src/engine/scenery/lightsAndLandmarksBuilder.ts`
  - `tests/trackGeometryFingerprint.test.ts`
  - `docs/RECONSTRUCTION_LOG.md`
- **Fingerprint Impact:** Exact terrain ring `firstThreeMeshes` and `boxMin`/`boxMax` preserved byte-for-byte. Monza (`it-1922`) `516` meshes / `435282 -> 436737` verts (`+1455`); Spa (`be-1925`) `701 -> 754` meshes (`+53` pine needle card instanced meshes & landmark parts) / `496395 -> 504883` verts (`+8488`).
- **Preserved Systems:** Zero wiremesh fences, no tire selector, no rewind/engineer/drive-through, top-right HUD Camera/Sound/Pause only, all physics/AI/audio intact.
- **Limitations / Validation Honesty:**
  - This container has no headless browser/WebGL GPU, so **rendered before-and-after screenshots cannot be captured here**. Verification relies on shader/material inspection, automated geometry fingerprint tests, unit tests, strict TypeScript linting, and production build compilation.

---

### MODULE 14 — Barriers, Fencing and Trackside Infrastructure
- **Date:** 2026-12-21
- **Constraint Honored:** Strictly **zero wiremesh catch fences** re-added; solid barrier boundaries remain clear, visible, grounded, and impassable. `catchFenceMap` left untouched/unused.
- **Research References:**
  - FIA Grade 1 barrier construction (triple-wave galvanized Armco W-beams with bolted splice plates, interlocking blow-molded HDPE TecPro impact cushions with recessed nylon straps, non-reflective concrete wall finishes).
  - Three.js PBR material correctness (`roughness: 1.0` when `roughnessMap` is bound; guarded optional `normalMap` / `roughnessMap` binding so zero `undefined` material properties are passed).
- **Root Causes Identified (Audit):**
  1. **Concrete wall roughness double-scaling:** `concreteWallMat` set `roughness: 0.84` while binding `concreteRoughnessMap`, artificially lowering concrete roughness.
  2. **Low-res TecPro barrier without normal relief:** `tecproMap` was `256×128` flat red/white blocks with no `normalMap` on either `tecproMat` or `topCapMat`.
  3. **Flat galvanized Armco rails:** `barrierMap` / `barrierNormalMap` were `256×128` with minimal surface zinc spangle, bolt bump relief, or base grime transition.
  4. **Static neon daytime reflectors:** `barrierReflectors` held static `emissiveIntensity: 0.78` even in bright noon sunlight.
- **Changes Made:**
  - **`/src/engine/proceduralTextures.ts`**:
    - Added `tecproNormalMap` to `ProceduralTexturePack` (disposed cleanly with pack).
    - Upgraded `barrierMap` & `barrierNormalMap` to `512×256` (desktop) with galvanized zinc spangle micro-texture, sharper double-wave W-beam highlights, concrete plinth grime line, recessed splice plates, bolt bump relief, and directional tire-rub scuffs.
    - Upgraded `tecproMap` to `512×256` (desktop) and synthesized matching Sobel `tecproNormalMap` with blow-molded HDPE grain, vertical structural module ribs, recessed nylon strap channels with buckle plates, interlocking hinge seams, anchored plinth base bolts, and tire scuff wear.
  - **`/src/engine/trackMeshBuilder.ts`**:
    - Fixed `concreteWallMat` roughness to `!device.isMobilePhone && textures.concreteRoughnessMap ? 1.0 : 0.86`.
    - Wired `tecproNormalMap` onto `tecproMat` (`normalScale: 0.85`, `roughness: 0.56`, `metalness: 0.06`) and `topCapMat` (`normalScale: 0.45`, `roughness: 0.42`, `metalness: 0.12`).
    - Refined `barrierHPosts` metalness/roughness (`0.82` / `0.30`).
    - Converted `barrierReflectors` emissive from static `0.78` to dynamic `userData.nightGlowBase: 0.14` / `nightGlowMax: 1.65` so reflectors stay natural in daylight and glow clearly at dusk/night.
  - **`/tests/trackGeometryFingerprint.test.ts`**, **`/tests/weatherAndEnvironment.test.ts`**:
    - Added `tecproNormalMap` mock to headless texture packs.

---

### MODULE 15 — Track Signage, Names, Text and Branding
- **Date:** 2026-12-21
- **Constraint Honored:** Original-IP motorsport branding only (`VELOCE AERO`, `CHRONO TIME`, `APEX OIL`, `KINETIC EV`, `PRISMA TIRES`, `SOLARIS`, `JR-26 WORKS`, `GP HERITAGE`); zero trademarked logos.
- **Root Causes Identified (Audit):**
  1. **Low-DPI signage & hoardings:** `board200Map`..`board50Map`, `drsBoardMap`, and `marshalSignMap` were tiny `128×128` canvases; `bannerMap`/`sponsorAtlasMap` used `256×128` flat-filled panels; `chevronMap` was `256×128` without retroreflective detail.
  2. **Missing anisotropy on dynamic canvas signs:** `makeCanvasSignMat` (turn boards & pit gate signs) and `jumbotronScreenMat` omitted `tex.anisotropy`, causing premature grazing-angle MIP blur at high speed.
  3. **Over-glossy signage materials:** Sponsor hoardings and marker boards used low roughness (`0.36–0.44`) causing specular glare washout against sunlight.
- **Changes Made:**
  - **`/src/engine/proceduralTextures.ts`**:
    - Upgraded `chevronMap` to `512×256` (desktop) with micro-prismatic retroreflective diamond backing, crisp white rim highlights, and corner rivets.
    - Upgraded `drawSponsorPanel`, `bannerMap`, `bannerMapTiled` (`1024×256` desktop) and `sponsorAtlasMap` (`1024×1024` desktop) with subtle satin vinyl weave/sheen, drop-shadowed typography, anodized frame seams, and corner rivets (normalized `2×4` atlas UVs preserved).
    - Upgraded vertical pole banners (`256×512` desktop) with fabric fold shading and silver hem clamp trims.
    - Upgraded `gantrySignMap` (`2048×256` desktop) with subtle LED cabinet seam grid and crisper `GRAND PRIX TIMING` typography.
    - Upgraded `board200Map`..`board50Map`, `drsBoardMap`, and `marshalSignMap` from `128×128` to `512×512` (desktop, `256×256` mobile) with high-contrast FIA headers (`METRES`, `ZONE`, `CLEAR`), 4-slot countdown bar tracks, active-aero wing indicator graphic, LED matrix diode texture, and corner mounting bolts.
  - **`/src/engine/scenery/tracksidePropsBuilder.ts`**:
    - Applied `signAniso` from `textures.gantrySignMap.anisotropy` to `makeCanvasSignMat` and `jumbotronScreenMat`.
    - Upgraded corner number boards (`T1`, `T2`…) to `256×192` desktop with yellow `TURN` header bar, pit gate signs (`PIT IN 80`, `PIT EXIT`) to `512×256` desktop with bordered frames, and jumbotron LED screen to `1024×512` desktop with `LIVE TIMING` label and subtle LED scanlines.
    - Tuned satin anti-glare roughness/metalness across `boardMats`, `drsBoardMat`, `sponsorAtlasMat`, `bannerMat`, and added subtle retroreflective night glow to `chevMat` (`0.04 -> 0.48`).
  - **`/src/engine/track/pitAndGantryBuilder.ts`**:
    - Tuned `bannerTiledMat` roughness to `0.64` / metalness `0.05` and added controlled `nightGlowBase: 0.28` / `nightGlowMax: 0.92` on `gantrySignMat`.

---

### MODULE 16 — Lighting and Shadows
- **Date:** 2026-12-21
- **Root Causes Identified (Audit):**
  1. **Shadow normalBias too tight on curved bodywork:** `sunLight.shadow.normalBias = 0.01` with `far = 420` risked faint self-shadow acne on curved 2026 bodywork/kerbs and stretched depth precision.
  2. **Inconsistent progressive dusk-to-night fill & headlights:** `applyProgressiveDuskToNight` dropped `bounceFillLight` intensity to `0.22` without warm floodlight tint and capped `carHeadlight` at `nf * 48`, conflicting with `applyPreset` (`0.42` warm `0xffe0b2` fill and `nf * 68` headlight).
  3. **Slight daylight highlight clipping & flat overcast:** `Day` (`sun: 3.85, hemi: 0.50, exposure: 1.08`) slightly over-exposed white kerbs/signage; `Overcast` (`sun: 1.78, hemi: 0.86`) could carry cooler sky fill contrast.
- **Changes Made:**
  - **`/src/engine/skyAndLighting.ts`**:
    - Rebalanced `PRESET_TUPLES` key-vs-fill ratios and exposure across `Dawn`, `Morning`, `Day` (`sun: 3.75, hemi: 0.56, elev: 31°, exposure: 1.04`), `Overcast` (`sun: 1.55, hemi: 0.92, exposure: 1.02`), `GoldenRain`, `Sunset`, `Dusk`, and `Night` (`sun: 1.22, hemi: 0.68, exposure: 1.18`).
    - Refined directional shadow camera (`near: 6`, `far: 360`, `bias: -0.00018`, `normalBias: 0.022`, `radius: 1.4` desktop / `1.1` mobile-tablet / `1.0` performance) while preserving light-space texel snapping.
    - Aligned `applyProgressiveDuskToNight` `bounceFillLight` warm floodlight lerp (`0xffe0b2`, `0.38 -> 0.42`) and `carHeadlight.intensity` (`nf * 68` above `nf > 0.42`) to match `applyPreset` seamlessly.
- **Fingerprint Impact:** Pure PBR/material/texture/lighting reconstruction — zero vertex count or mesh count changes; exact Monza (`516 / 436737`) and Spa (`754 / 504883`) fingerprints preserved.
- **Limitations / Validation Honesty:**
  - This container has no headless browser/WebGL GPU, so **rendered before-and-after screenshots cannot be captured here**. Verification relies on shader/material inspection, automated geometry fingerprint tests, unit tests, strict TypeScript linting, and production build compilation.

---

### MODULE 17 — Weather and Environmental Effects
- **Date:** 2026-12-21
- **Research References:**
  - Racing game rooster-tail spray / ballistic particle physics (aerodynamic drag decay, buoyancy vs. gravity separation for sparks, spray, exhaust backfire, gravel dust, and tire smoke).
  - Real-time Three.js rain streak rendering (crossed-bilayer streaks with soft vertical taper alpha texture so drops remain legible across camera roll/yaw without single-plane disappearance).
  - Wet-track post-processing (decoupling active lens raindrop scrolling from residual tarmac wetness during drying `PostRain` sessions).
- **Root Causes Identified (Audit):**
  1. **Uniform particle kinematics:** `ParticleSystem` applied a single hardcoded `gravity = 1.2` and zero drag to every particle type, so exhaust flames drifted like smoke, titanium sparks lacked snappy deceleration, and rain spray fell unrealistically.
  2. **Flat single-plane rain quads:** Raindrops used untextured flat single planes that thinned to invisible slivers edge-on and popped harshly at night.
  3. **Active lens rain during dry-down:** `LensAtmosphereShader` drove raindrop streaks off wetness rather than actual rainfall intensity, producing falling lens droplets on a drying `PostRain` track.
  4. **Sparse rival wet wakes:** Rival cars lacked dual rear-wheel rooster-tail plumes when viewed up close in heavy spray.
  5. **Excessive high-speed chromatic dispersion:** Max-speed chromatic aberration blurred distant trackside signage at top speed.
- **Changes Made:**
  - **`/src/engine/particleSystem.ts`**:
    - Added per-slot `gravity` and `drag` fields and optional `(gravity = 1.2, drag = 0)` trailing args on `spawnBurst`.
    - Expanded pool capacities (`maxParticles: 150/300`, `rainCount: 340/760`).
    - Replaced flat single-plane rain quad with crossed-bilayer `BufferGeometry` (two perpendicular quads) and soft vertically tapered alpha `CanvasTexture` (`rainTex`, guarded for headless Node `typeof document !== 'undefined'` and cleanly disposed in `dispose()`).
    - Applied exponential drag damping, per-slot gravity, non-linear fade curve (`pow(..., 1.15)`), and improved night rain legibility (`dim = 1 - skyLighting.nightFactor * 0.28`).
  - **`/src/rendering/Effects.ts`**:
    - Tuned distinct ballistic kinematics: exhaust backfire (`gravity: 0.1/0.2, drag: 3.5/3.2`), barrier sparks (`9.6, 1.6`), titanium curb/bottoming sparks (`9.4, 1.8` with white-hot core variance), gravel/sand/dirt dust (`3.2/1.4, 1.4`), wet rooster-tail spray (`0.35/0.28, 2.2/2.3`), and dry tire smoke (`-0.42, 1.9`).
    - Added secondary high-loft rooster-tail wake plume behind the diffuser when `speedMs > 46 && sprayLevel * puddleBoost > 0.7`.
    - Added optional `nearCamera?: boolean` parameter to `emitRivalWetSpray` spawning rear-wheel-pair plumes for rivals within `52m`.
  - **`/src/engine/services/RendererHost.ts` & `/src/engine/RaceEngine.ts`**:
    - Added `uRainIntensity` uniform to `LensAtmosphereShader` and gated active droplet scrolling on `dropDrive = max(uRainIntensity, uWetness * 0.14)`.
    - Reduced max speed chromatic dispersion (`0.0012 + 0.0038` → `0.0008 + 0.0024`) to keep track signage sharp at top speed.
    - Forwarded `rainIntensity: wpRender.rainIntensity` into `rendererHost.renderFrame`.

---

### MODULE 18 — Camera and Cinematic Presentation
- **Date:** 2026-12-21
- **Research References:**
  - AAA sim racing chase camera tuning (longitudinal throttle surge / braking dive, corner apex look-ahead yaw, subtle horizon-roll follow clamped to avoid motion sickness, FOV breathing within comfort caps).
  - Seamless lights-out broadcast transitions (easing grid sweep directly into the seeded chase camera state).
- **Root Causes Identified (Audit):**
  1. **Stiff longitudinal feel in Chase:** Chase camera lacked subtle damped pullback on acceleration and compression dive under heavy braking.
  2. **Hard cut from grid intro:** `grid_intro` did not seed `_camCurrentPos`/`_camCurrentLook` or `initialized`, causing a jarring snap when lights went out.
  3. **Terrain clipping risk in cinematic rigs:** `grid_intro`, `podium`, and `tv_director` anchors lacked terrain height clearance checks on undulating venues.
  4. **Static look target on impacts:** Camera shake offset camera position without subtle matching look-target punch across kerbs and barrier hits.
- **Changes Made:**
  - **`/src/rendering/CameraRig.ts`**:
    - Added damped `smoothLongLag` and `smoothCamRoll` state (cleared in `reset()`).
    - Upgraded `grid_intro` with `easeInOutCubic` sweep, terrain height clearance, animated FOV (`48° -> 56°`), and `_camCurrentPos/_camCurrentLook` seeding (`initialized = true`) for seamless lights-out handoff into `Chase`.
    - Added terrain height clearance and `46°` FOV on `podium`, plus terrain height clearance on `tv_director` anchors and straight cranes.
    - Upgraded `Chase` with throttle pullback / braking dive (`smoothLongLag`, zero in `reducedMotion`), wider horizon sightline (`-6.8°` pitch, `lookFwd = 9.2 + speedRatio * 2.2`), apex look-ahead yaw (`-this.smoothApexX * 0.52`), and clamped damped bank/roll horizon follow (`smoothCamRoll`, `±0.042 rad`, zero in `reducedMotion`).
    - Refined `Deep` height (`1.48` supercar / `1.28` F1), pitch (`-11°`), and apex lead while preserving all `tests/librecorsaIdeas.test.ts` camera invariants.
    - Added subtle look-target curb/impact punch (`0.35 * sx/sy`) during camera shake.

---

### MODULE 19 — Vehicle Animation and Motion
- **Date:** 2026-12-21
- **Research References:**
  - 2026 F1 active aerodynamics (X-Mode / Z-Mode flap transitions), Ackerman front steering geometry, and frame-rate independent exponential spring-damper animation.
  - Physically plausible carbon-ceramic brake disc blackbody incandescence curve (`300°C -> 1020°C`).
- **Root Causes Identified (Audit):**
  1. **Frame-rate dependent rig animation:** Chassis pitch/roll/ride-height, suspension travel, tire deformation, active aero flaps, and brake glow used fixed per-frame lerp factors rather than `dt`-scaled exponential damping.
  2. **Parallel front wheel steering:** Both front wheels steered at identical angles instead of Ackerman differential steering (inside wheel sharper than outside).
  3. **Stepped brake disc color:** Brake disc emissive glow snapped between discrete hex colors or held a flat tint instead of ramping smoothly across thermal temperatures.
  4. **Popping ERS glow & raw rival steering:** `ersGlowSprite` toggled abruptly without opacity fade smoothing, and rival visual steering reacted raw per-tick without damping.
- **Changes Made:**
  - **`/src/engine/f1CarBuilder.ts`, `/src/engine/glbCarRig.ts`, `/src/engine/supercarBuilder.ts`**:
    - Added optional trailing `dt?: number` (default `1 / 60`) to `F1CarRig.updateVisuals` interface and all 3 implementations.
    - Converted chassis pitch/roll/ride-height, upright bump tracking, tire contact-patch deformation, X-Mode/Z-Mode front & rear active aero flaps, and brake glow to frame-rate independent exponential damping (`1 - Math.exp(-rate * safeDt)`).
    - Added Ackerman differential front steering (`ackFactor = 0.12`) across all 3 rigs.
    - Implemented continuous blackbody thermal RGB ramp (`300°C -> 1020°C`: deep cherry → orange → incandescent amber) on brake discs.
    - Smoothed `ersGlowSprite` opacity persistence with clean `visible = mat.opacity > 0.02` gating on both `glbCarRig.ts` and `f1CarBuilder.ts`.
  - **`/src/engine/rivalField.ts` & `/src/engine/services/SceneService.ts`**:
    - Smoothed `r.steerVisual` (`1 - Math.exp(-14 * dt)`), added optional `dt = 1 / 60` to `syncVisuals` / `syncRivalVisual`, and forwarded `rivalAeroOpen` (`v.drsOpen || (this.currentEra === '2026' && v.activeAeroMode === 'X')`), `rivalLatSlip`, and `dt` into rival `updateVisuals`.
    - Forwarded `safeDt = Math.min(dt, 0.05)` to `rivalField.syncVisuals` and `playerCar.updateVisuals`, and passed `nearCamera: dSq < 52 * 52` to `emitRivalWetSpray`.
- **Verification:** `npm test` **101/101 passed**, `compile_applet` **succeeded**, `lint_applet` **clean** (`tsc --noEmit && tsc -p tsconfig.strict.json --noEmit`).
- **Fingerprint Impact:** Runtime particle, camera, shader, and vehicle animation updates only — zero track geometry changes; exact Monza (`516 / 436737`) and Spa (`754 / 504883`) fingerprints preserved.
- **Limitations / Validation Honesty:**
  - This container has no headless browser/WebGL GPU, so **rendered before-and-after screenshots cannot be captured here**. Verification relies on automated tests, strict TypeScript linting, and production build compilation.

---

### MODULE 20 — Engine and Vehicle Audio
- **Date:** 2026-12-21
- **Research References:**
  - Web Audio procedural 2026 F1 V6 turbo-hybrid & historic engine synthesis (combustion firing orders, dual-harmonic MGU-K electric inverter whine, filtered turbo air-spool noise, ignition-cut rev limiter bounce, stochastic overrun crackle).
- **Root Causes Identified (Audit):**
  1. **No rev-limiter stutter:** Holding peak RPM under load produced a flat tone instead of an ignition-cut bounce.
  2. **Single-tone turbo & MGU-K layers:** `oscTurbo` lacked filtered air-spool/wastegate vent noise, and `oscElectric` used a single sine with no inverter harmonic overtone.
  3. **Hard procedural-to-sample crossfade:** When per-voice Opus loops finished decoding, `oscDuck` snapped abruptly from `1.0` to `0.26`.
  4. **Monotonous AI rival synthesis:** Nearby spatialized AI cars all shared an identical `2.0x` harmonic multiplier without distance-based air-absorption lowpass rolloff.
- **Changes Made:**
  - **`/src/engine/carSoundProfiles.ts`**:
    - Added `limiterCutHz` and `turboNoiseGain` across all 9 engine voice profiles (`v6_hybrid`, `v8_na_19k`, `v8_gt3`, `v8_lmdh`, `v8_tt`, `flat6_na`, `v12_na`, `i4_na`, `v10_hybrid`).
  - **`/src/engine/audioEngine.ts`**:
    - Implemented hard-cut ignition rev-limiter gate (`rpmRatio >= 0.962` under load) modulating both procedural combustion and Opus loop playback.
    - Added dual-harmonic MGU-K/KERS whine (`oscElectricHarm` at `1.5×`) and filtered `turboAirFilter`/`turboAirGain` spool & blowoff/surge hiss layer.
    - Smoothed `oscDuckSmooth` crossfade when Opus sample loops finish loading, enriched `seamless_f1` upshift ignition-cut "brap", and added subtle stochastic overrun exhaust crackles on high-RPM throttle lift.
    - Differentiated nearby AI rival voices with per-slot harmonic spread (`1.495`, `2.004`, `1.506`) and distance-based air-absorption lowpass damping.

---

### MODULE 21 — Track and Environmental Audio
- **Date:** 2026-12-21
- **Research References:**
  - Dynamic convolution reverb with deterministic stereo early reflections for pit-lane, grandstand, and street-circuit canyon acoustics.
  - Real-time spatial AudioListener alignment across moving/detached cameras.
- **Root Causes Identified (Audit):**
  1. **Dry acoustics everywhere:** Passing through pit lane, tight grandstands, or street-circuit concrete canyons produced zero wall reflection or reverberant tail.
  2. **Incorrect listener orientation:** `AudioService` always fed `playerForward` to `AudioListener`, mis-panning rival cars when the camera rotated independently.
  3. **Single-layer curb & static surface beds:** Curb rumble lacked mid-frequency rubber slap; gravel and crowd beds lacked organic flutter/breathing modulation.
- **Changes Made:**
  - **`/src/engine/audioEngine.ts`**:
    - Built a deterministic 0.85s stereo early-reflection + diffuse-tail `ConvolverNode` IR (zero external fetches) fed by `reverbSendGain` from engine, tyre, and spatial AI voices, modulated dynamically by `enclosureFactor` and camera mode.
    - Added dual-layer serrated curb audio (`curbOsc` low thump + speed-modulated `curbSlapOsc` rubber-slap pulse), stone-patter grain flutter on `gravelGain`, deeper hydroplane body on `puddleGain`, and breathing swell on `crowdGain`.
  - **`/src/engine/services/AudioService.ts` & `/src/engine/RaceEngine.ts`**:
    - Added `ensureAcousticCache`, `computeNearestProx`, and `computeEnclosureFactor` combining pit-lane walls (`0.85`), `street_circuit` canyon base (`0.48`), grandstands, and trackside landmarks.
    - Added zero-allocation `camForwardScratch` in `RaceEngine` and passed actual camera world direction (`camForward`) into `AudioService.syncFrame` and `AudioListener`.

---

### MODULE 22 — Gameplay Feedback and Audio Mixing
- **Date:** 2026-12-21
- **Research References:**
  - Racing game sub-bus mixing, sub-bass high-pass headroom clearing, dynamics compression, and event-driven sidechain ducking for clear collision, pit-gun, and start-light cues.
- **Root Causes Identified (Audit):**
  1. **Low-end muddiness & missing sidechain ducking:** Stacked sub-36 Hz rumble reduced compressor headroom, and heavy hits/start lights/pit guns fought full-throttle engine volume.
  2. **Flat one-shot feedback:** `playImpact` used a fixed pitch/envelope with no stereo directionality; `playPitWheelGun` played a single sawtooth chirp; `playStartLightBeep` used a single bare sine.
  3. **Static tyre screech resonance:** Bandpass `Q` stayed flat across light slip and hard braking lock-up.
- **Changes Made:**
  - **`/src/engine/audioEngine.ts`**:
    - Added `36 Hz` `masterHighpass` before tightened `masterCompressor` (`threshold: -12, knee: 10, ratio: 3.2, attack: 0.003, release: 0.16`).
    - Added isolated `engineDuckGain` sidechain node in series with `engineBusGain` (preserved across `setVolumes` changes) with automatic smooth release.
    - Upgraded `playImpact(strength, sideBias = 0)` with severity-scaled thump + carbon/metallic crunch, optional `StereoPannerNode` directionality, and impact sidechain ducking.
    - Upgraded `playPitWheelGun()` to a pneumatic triple-burst impact wrench with filtered air-hiss transients and subtle ducking.
    - Upgraded `playStartLightBeep(isGo)` with warm dual-harmonic race control tones and brief ducking so lights-out punches clearly over revving grid cars.
    - Added dynamic `screechFilter.Q` sharpening (`2.0 -> 3.45`) and bite shift under heavy slip for clearer threshold-braking feedback.
  - **`/src/engine/services/AudioService.ts` & `/tests/audioEngineSurface.test.ts`**:
    - Forwarded optional `sideBias` on `AudioService.playImpact` and expanded `audioEngineSurface.test.ts` to cover directional impacts, `enclosureFactor`, pit limiter, redline rev-limiter, and valid `CameraMode` values.
- **Verification:** `npm test` **101/101 passed**, `compile_applet` **succeeded**, `lint_applet` **clean** (`tsc --noEmit && tsc -p tsconfig.strict.json --noEmit`).
- **Fingerprint Impact:** Audio DSP and service layer changes only — zero track geometry changes; exact Monza (`516 / 436737`) and Spa (`754 / 504883`) fingerprints preserved.
- **Limitations / Validation Honesty:**
  - This container has no headless browser, WebGL GPU, or audio playback device, so **rendered screenshots and live listening checks cannot be performed here**. Verification relies on headless unit tests, strict TypeScript linting, and production build compilation.

---

### MODULE 23 — Final HUD and Typography Polish
- **Date:** 2026-12-21
- **Audit Scope:** Typography, tabular numeric stability, unit consistency, responsive breakpoint validity, and broadcast alignment — strictly without rebuilding the HUD or re-adding removed controls (top-right remains **Camera, Sound, and Pause only**).
- **Root Causes Identified (Audit):**
  1. **Subtle numeric width jitter:** Speed, RPM percentage, lap delta, sector pills, timing tower gap, and race classification columns lacked fixed `min-w` widths and OpenType `tnum` feature flags.
  2. **Inconsistent unit labels & broken `xs:` breakpoint:** Compact primary HUD displayed `'kmh'` instead of `'km/h'`, used Tailwind v3-style `xs:` (unsupported by default in Tailwind v4), and pit-limiter badges hardcoded `km/h` even when `mph` was selected.
  3. **Display/mono font hierarchy:** Broadcast banners (`LIGHTS OUT`, `FINAL LAP`) and hero speed/mirror labels mixed monospace into display headings.
  4. **Unused binding:** `TimingTowerWidget` subscribed to `playerCompound` without using it.
- **Changes Made:**
  - **`/src/index.css`**: Added `font-feature-settings: "tnum" 1, "zero" 0` and `text-rendering: optimizeLegibility` to `.font-mono-tabular`, and `font-feature-settings: "tnum" 1` to `.tabular-nums`.
  - **`/src/ui/RacePrimaryHud.tsx`**: Unified `'km/h'` label on compact HUD, fixed `xs:` → `min-[390px]:`, locked `min-w` right-alignment on speed (`font-display`), gear, delta, and RPM%, and honoured `settings.speedUnit` (`mph` / `km/h`) on both compact and desktop pit-limiter badges.
  - **`/src/ui/hud/BroadcastWidgets.tsx`**: Fixed `min-w-[54px] text-center` on sector pills (`S1`–`S3`), `min-w-[46px] text-right` on timing tower gaps, and removed unused `playerCompound` subscription.
  - **`/src/ui/RaceAlerts.tsx` & `/src/components/RacingHud.tsx`**: Switched `lapEventTitle` and `REAR MIRROR` badge to `font-display` with tightened tracking while keeping top-right controls strictly Camera, Sound, and Pause.
  - **`/src/components/RaceResultsModal.tsx`**: Locked `min-w` right-alignment across qualifying, race classification, and championship standings gap/points columns.

---

### MODULE 24 — Final Visual and Audio Integration
- **Date:** 2026-12-21
- **Full-Codebase Integration Audit:**
  1. **Wiremesh catch fences:** Confirmed zero active wiremesh catch-fence meshes in track builders.
  2. **Undefined PBR maps:** Confirmed zero `normalMap: undefined`, `roughnessMap: undefined`, `aoMap: undefined`, `metalnessMap: undefined`, or `emissiveMap: undefined` material assignments anywhere in `src/`.
  3. **Constraint compliance:** Confirmed no `window.alert`/`window.open`, no Soft/Medium/Hard tire selector, no Rewind, no Race Engineer radio, and no Drive-Through UI in `RacingHud.tsx` or `src/ui/`.
  4. **Cross-module visual ↔ audio synchronization:**
     - Weather/lens: `RaceEngine` forwards both `wetness` and `rainIntensity` to `RendererHost` (Module 17) and `AudioService` (Module 21).
     - Camera/spatial listener: `RaceEngine` forwards real camera world direction (`camForward`) to `AudioService` / `AudioListener` (Modules 18 & 21).
     - Vehicle animation: `SceneService` forwards clamped `dt` to player and rival rigs (Module 19).
     - Directional collision feedback seam closed: wired real stereo `sideBias` from colliding wall side (`lateralOffsetM`) in **`/src/engine/RaceEngine.ts`** and colliding rival lateral offset in **`/src/engine/services/RaceSession.ts`** directly into `audioService.playImpact(strength, sideBias)` (Module 22).
- **Final Verification (All 24 Modules):**
  - `npm test`: **101/101 passed** (0 failed, including Monza `516 / 436737` and Spa `754 / 504883` geometry fingerprints, audio surface, camera rig invariants, weather evolution, vehicle physics, and all 14 authored GP critic audits).
  - `compile_applet`: **Build succeeded**.
  - `lint_applet`: **Clean** (`tsc --noEmit && tsc -p tsconfig.strict.json --noEmit`).
- **Limitations / Validation Honesty:**
  - This container has no headless browser, WebGL GPU, or audio playback device, so **rendered screenshots and live listening checks cannot be captured here**. Please inspect live visuals and audio directly in the browser via the dev/shared URL.

---

## Programme Complete (Modules 01–24)
All 24 modules have been audited, implemented, verified, and logged.

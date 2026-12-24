# Section 5 — Existing Geometry Audit of All 32 Circuits

> **Scope:** Programmatic and structural audit of the existing runtime track geometry for all **32 target circuits** (25 Grand Prix + 7 LibreCorsa). The 5 `custom-*` extreme circuits (`custom-skyhelix`, `custom-caldera`, `custom-abyss`, `custom-glacier`, `custom-mobius`) are explicitly out of scope.
> **Source of truth:** Live runtime output of `loadValidatedTrack()` + `buildTrackGeometryCore()` + `buildTrackDesignForCircuit()` + `validateTrackSamples()` + `auditTrackDesign()`, captured reproducibly in `docs/circuit-geometry-audit.json` via `npx tsx scripts/audit-circuit-geometry.ts`.
> **Zero runtime mutations:** No Layer A coordinates, elevations, physics, or rendering files were modified during Section 5. All findings below feed Sections 6–12.

---

## Executive Summary

| Metric | Value | Notes |
| --- | --- | --- |
| Circuits Audited | **32 / 32** | 25 GP + 7 LibreCorsa; 5 custom circuits excluded |
| Severity Distribution | **P0: 5** · **P1: 23** · **P2: 4** · **P3: 0** | Zero circuits are currently defect-free |
| Derived-Curvature Sign Inversion | **18 / 32** | ALL 18 non-authored circuits have inverted kerbs, gravel, and racing lines |
| Raw GeoJSON Winding Reversed | **2 / 32** | `sg-2008`, `es-valencia` reversed by `TrackWorker.ts` |
| Elevation Silently Squashed | **3 / 32** | `ca-1978`, `us-2023`, `gb-goodwood` clamped by `elevScale < 1` |
| False-Positive `bridgeMask` Triggers | **8 / 32** | 8 non-overpass tracks + over-triggered `jp-1962` (86 samples) |
| Overlapping Carriageways | **1 / 32** | `az-2016` (10.3 m center-to-center vs 12.4 m width) |
| Wrong / Mangled Raw Splines | **2 / 32** | `es-valencia`, `gb-goodwood` (0.7456× and 0.7760× scale distortion) |
| Banking Frame vs Design Mismatch | **32 / 32** | Sample `right.y` bank (~2.6–5.44°) vs `camberRad` (0.69–0.92°) |
| Authored Blueprint Corner Drift | **13 / 14** | Only `bh-2002` achieves 5/5 turn-direction & window alignment |
| Tunnel Geometry Present / Missing | **1 present / 2 missing** | Only `mc-1929` has a flat grey box; `ae-2009` & `es-2026` missing |
| Fallback Pit Lanes | **18 / 32** | All 18 derived-curvature tracks use generic fallback pit paths |
| Mean / Max Centroid Offset | **178.1 m / 782.8 m** | Worst: `sa-2021` (782.8 m from `centerLonLat`) |
| Average Track Critic Score | **92.5 / 100** | Inflated: even mangled `es-valencia` & `gb-goodwood` score **89/100** |

---

## Systemic Engine Defects Discovered (Root Causes)

Eight systemic defects affect groups of circuits simultaneously and must be fixed structurally (not patched per track):

1. **P1 — Curvature Sign Inversion (`src/track/TrackWorker.ts:207` vs `src/track/TrackDesign.ts:207–208`)**
   - `TrackWorker.ts` computes heading via `Math.atan2(tangent.x, tangent.z)` in right-handed `(x = East, y = Up, z = South)`. Turning **right** yields **negative** curvature (`curvature < 0`).
   - `TrackWorker.ts:224` correctly negates it when banking (`-smoothedCurvatures[i] * bankStrength`), dropping the inside edge.
   - **Bug:** `TrackDesign.ts:207–208` assumes the opposite sign (`isRightTurn = sample.curvature > 0.0022`). Because `trackMeshBuilder.ts:1083–1086, 1298–1315` places `curbLeft*`/`runoffLeft*` at `-right` (true left) and `curbRight*`/`runoffRight*` at `+right` (true right) with no compensating flip, **all 18 derived-curvature circuits** render inside apex kerbs, sausage kerbs, apex bollards, and inside gravel traps on the **outside** of corners, push `racingLineLatM` toward the outside edge, and invert `CornerZoneSpec.direction`.
   - **Fix target:** Flip sign test in `TrackDesign.ts:207–208` (`isRightTurn = sample.curvature < -0.0022`) and `domSign` in `generateDefaultTrackDesign` (line 353), plus audit `racingLineLatM` and `camberRad` signs.

2. **P0 — Two Wrong / Mangled Raw Track Splines (`public/tracks/es-valencia.json`, `public/tracks/gb-goodwood.json`)**
   - `es-valencia.json`: raw perimeter **5.372 km** vs official **4.005 km** (`scaleFactor = 0.7456`, −25.4% compression), **0.0 m flat elevation** (`5.0..5.0 m`), reversed winding, and **27 detected corners** (real Ricardo Tormo has 14).
   - `gb-goodwood.json`: raw perimeter **4.908 km** vs official **3.809 km** (`scaleFactor = 0.7760`, −22.4% compression), skinny **406.4 m × 1488.4 m** footprint (3.7:1 ratio, extending far north up onto the South Downs hillclimb), **98.5 m raw elevation**, and **18 detected corners** (real Goodwood has 7 on a flat RAF Westhampnett airfield).
   - **Fix target:** Replace both raw Layer A splines with verified real-world geometry before any Layer C reconstruction.

3. **P1 — False-Positive Viaduct `bridgeMask` Heuristic (`src/engine/trackMeshBuilder.ts:734–756`)**
   - Any track sample with another non-adjacent sample within **68 m XZ** and **> 6.0 m lower** triggers `rawBridgeMask[i] = true` (dilated ±5 samples), pulling terrain down beneath hillside roads.
   - Triggers on **9 circuits**: `mc-1929` (**393/1000 samples = 39.3% of the entire lap!**), `br-1940` (**103**), `jp-1962` (**86** — far wider than the actual figure-8 bridge crossing), `at-1969` (**49** — default startup circuit!), `hu-1986` (**17**), `it-1953` (**15**), `es-2026` (**15**), `be-1925` (**2**), and `lc-rise` (**2**).
   - **Fix target:** Replace the 68 m proximity rule with true XZ segment intersection detection (plus tight corridor margin and minimum clearance) gated by explicit per-circuit overpass metadata.

4. **P1 — Banking Architecture Split (`TrackWorker.ts:216–225` vs `TrackDesign.ts:263` & `trackMeshBuilder.ts:852,1128`)**
   - **32 / 32 circuits** have conflicting banking values: `TrackWorker.ts` bakes up to `±5.44°` (`0.095 rad`) procedural banking into `TrackSample.right.y` on **every** circuit (even flat street circuits), while `TrackDesign.camberRad` caps at `0.69°` (derived) / `0.92°` (authored) for visual ribbon lift and kerb placement.
   - Real steep bankings are completely missing: **`nl-1948`** (18° Hugenholtzbocht, 18–19° Arie Luyendykbocht), **`es-2026`** (~13.5° La Monumental), and **`sa-2021`** (12° T13 hairpin).
   - **Fix target:** Unify banking into a single authoritative signed crossfall profile per corner (zero fake banking on flat street tracks; true steep angles where real).

5. **P0 — Silent Elevation Squashing (`src/track/TrackWorker.ts:140–142`)**
   - Whenever `rawDelta > max(elevationDeltaM, 3) * 1.8`, `TrackWorker` silently scales raw elevations down to `elevationDeltaM`.
   - Affects **3 circuits**: `gb-goodwood` (**0.1219×**, `98.5 m → 12.0 m`), `ca-1978` (**0.4251×**, `9.4 m → 4.0 m`), and `us-2023` (**0.4499×**, `17.8 m → 8.0 m`). Because inverse/world consumers that read `public/tracks/<id>.json` directly do not apply this squash, elevation baselines diverge silently.
   - **Fix target:** Clean source DEM elevations offline during baking instead of silently compressing them at runtime.

6. **P1 — Venue Archetype Misclassification & Dead IDs (`src/track/TrackDesign.ts:138–150`)**
   - `inferVenueArchetype()` classifies **20 / 32** circuits as `technical_parkland`, including `de-norisring` (street), `us-2022` (street/stadium), `es-valencia` (stadium bowl), `nl-1948` (coastal dunes), `fr-lemans82` (1982 high-speed public highway), `gb-goodwood` (historic airfield), and `lc-rise` (East African savanna).
   - Contains **2 dead legacy IDs** (`bh-2004`, `qa-2021`) that do not exist in `CIRCUITS`.
   - **Fix target:** Drive road widths, kerbs, runoffs, and barriers from Section 6/8 per-circuit biome/venue profiles.

7. **P2 — Authored Blueprint Corner Drift (`src/data/trackDesigns.ts`, `src/data/trackBlueprintsExtra.ts`)**
   - **13 / 14** authored circuits have at least one corner whose `specDirection` disagrees with actual spline curvature sign (using true `dot(dTangent, right)`) or whose `[startT, endT]` window sits on a dead straight (`FLAT`: `R > 500 m`). Only **`bh-2002`** scores 5/5.
   - Notable `FLAT` misalignments: `br-1940` (`T4_DESCIDA_LAGO`, `R=6472 m`), `it-1922` (`T8_10_ASCARI`, `R=6595 m`), `at-1969` (`T4_SCHLOSSGOLD`, `R=1272 m`), `be-1925` (`T5_7_LES_COMBES`, `R=∞`), `ae-2009` (`T5_HAIRPIN`, `R=1984 m`), `us-2012` (`T12_HAIRPIN`, `R=3169 m`), `az-2016` (`T3_NINETY`, `R=1663 m`).
   - **Fix target:** Snap every authored corner window to true spline curvature peaks and verify turn signs automatically in CI.

8. **P2 — Track Critic Blind Spots (`src/track/TrackValidator.ts:203–367`)**
   - `auditTrackDesign()` scores internal sample hygiene only and averages **92.5 / 100** across all 32 tracks — awarding **89 / 100** to both mangled `es-valencia` and `gb-goodwood`, and **93 / 100** to overlapping `az-2016` and grade-spiked `at-1969`.
   - **Fix target:** Add external reference checks (length ratio, centroid drift, winding parity, curvature sign consistency, overpass clearance bounds, carriageway overlap).

---

## Section 5.1 — Layout-Version Validation

Per Section 5.1, no circuit IDs or lengths were silently modified. All mismatches between `CircuitMeta`, raw `public/tracks/<id>.json`, and official configurations are logged below:

| ID | Selected Version | Meta km | Official km | Δ (m) | Raw km | Scale | Flagship `track.json` Match | Raw Winding Reversed? |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| `au-1953` | 2022+ Albert Park GP (14 turns) | 5.278 | 5.278 | 0.0 | 5.273 | 1.0009× | — | No |
| `es-1991` | 2023+ layout (no final chicane) | 4.655 | 4.657 | -2.0 | 4.664 | 0.9980× | — | No |
| `ca-1978` | Current GP (14 turns) | 4.361 | 4.361 | 0.0 | 4.365 | 0.9991× | — | No |
| `hu-1986` | Current GP (14 turns) | 4.381 | 4.381 | 0.0 | 4.376 | 1.0011× | — | No |
| `it-1953` | 2025 configuration (19 turns) | 4.909 | 4.909 | 0.0 | 4.898 | 1.0022× | — | No |
| `br-1940` | Current GP (15 turns) | 4.309 | 4.309 | 0.0 | 4.298 | 1.0026× | — | No |
| `mc-1929` | Current GP (19 turns) | 3.337 | 3.337 | 0.0 | 3.324 | 1.0038× | — | No |
| `it-1922` | Modern GP (11 turns, separate from historic banking) | 5.793 | 5.793 | 0.0 | 5.786 | 1.0011× | Yes (identical coords/elev) | No |
| `at-1969` | at-1969 Red Bull Ring GP (10 turns) | 4.318 | 4.318 | 0.0 | 4.302 | 1.0037× | — | No |
| `gb-1948` | Arena GP (2011+ Wing pit) | 5.891 | 5.891 | 0.0 | 5.878 | 1.0023× | Yes (identical coords/elev) | No |
| `be-1925` | Modern GP (19 turns) | 7.004 | 7.004 | 0.0 | 6.978 | 1.0037× | Yes (identical coords/elev) | No |
| `jp-1962` | Current GP Figure-8 (18 turns) | 5.807 | 5.807 | 0.0 | 5.812 | 0.9992× | — | No |
| `bh-2002` | Grand Prix layout (15 turns) | 5.412 | 5.412 | 0.0 | 5.418 | 0.9988× | — | No |
| `cn-2004` | Current GP (16 turns) | 5.451 | 5.451 | 0.0 | 5.448 | 1.0006× | — | No |
| `sg-2008` | 2026 19-turn layout (no Bay Grandstand chicane) | 4.940 | 4.927 | +13.0 | 4.943 | 0.9995× | — | **YES (REVERSED)** |
| `ae-2009` | 2021+ revised layout (16 turns) | 5.281 | 5.281 | 0.0 | 5.293 | 0.9978× | — | No |
| `us-2012` | Current GP (20 turns) | 5.513 | 5.513 | 0.0 | 5.520 | 0.9988× | — | No |
| `mx-1962` | Current GP with Estadio GNP Seguros (17 turns) | 4.304 | 4.304 | 0.0 | 4.302 | 1.0004× | — | No |
| `az-2016` | Current GP (20 turns) | 6.003 | 6.003 | 0.0 | 5.986 | 1.0028× | — | No |
| `sa-2021` | Current GP (27 turns) | 6.174 | 6.174 | 0.0 | 6.196 | 0.9964× | — | No |
| `qa-2004` | Current GP (16 turns) | 5.419 | 5.419 | 0.0 | 5.421 | 0.9997× | — | No |
| `nl-1948` | 2020+ banked GP (14 turns) | 4.259 | 4.259 | 0.0 | 4.255 | 1.0008× | — | No |
| `us-2022` | Current GP (19 turns) | 5.412 | 5.412 | 0.0 | 5.415 | 0.9994× | — | No |
| `us-2023` | Current GP (17 turns) | 6.201 | 6.201 | 0.0 | 6.221 | 0.9968× | — | No |
| `es-2026` | 2026 Madring official design (22 turns) | 5.474 | 5.414 | +60.0 | 5.430 | 1.0080× | — | No |
| `lc-rise` | Preserved RISE Motordrome game layout | 5.895 | 5.895 | 0.0 | 5.878 | 1.0029× | — | No |
| `us-watkins` | Full Grand Prix Boot (11 turns) | 5.430 | 5.420 | +10.0 | 5.473 | 0.9921× | — | No |
| `de-norisring` | DTM / Street configuration (4–8 segments) | 2.300 | 2.300 | 0.0 | 2.144 | 1.0726× | — | No |
| `us-roadamerica` | Full Road Course (14 turns) | 6.515 | 6.515 | 0.0 | 6.448 | 1.0104× | — | No |
| `es-valencia` | Circuit Ricardo Tormo GP (14 turns) | 4.005 | 4.005 | 0.0 | 5.372 | 0.7456× | — | **YES (REVERSED)** |
| `fr-lemans82` | 1982 historical (no Mulsanne chicanes) | 13.600 | 13.626 | -26.0 | 13.641 | 0.9970× | — | No |
| `gb-goodwood` | 1948–66 historic airfield (with 1952 Chicane) | 3.809 | 3.809 | 0.0 | 4.908 | 0.7760× | — | No |

**Key Section 5.1 Notes:**
- **Dead IDs in `TrackDesign.ts:146`:** `bh-2004` and `qa-2021` remain in `inferVenueArchetype()` with no matching circuit entries.
- **Length metadata drifts (`> 5 m`):** `es-2026` (+60.0 m: 5.474 vs 5.414 km official 2026), `fr-lemans82` (−26.0 m: 13.600 vs 13.626 km), `sg-2008` (+13.0 m: 4.940 vs 4.927 km current FIA 19-turn), `us-watkins` (+10.0 m: 5.430 vs 5.420 km).
- **Flagship overrides (`public/tracks/{be-1925,gb-1948,it-1922}/track.json`):** Loaded preferentially by `TrackLoader.ts:101,115`. All three match their flat `public/tracks/<id>.json` coordinates and elevations identically today, plus add pre-baked `roadHeightSamples200`, `corners`, `pitPath`, and `anchors`.
- **Winding reversals:** `sg-2008` raw JSON is stored **clockwise** (backwards) and rescued to counter-clockwise (`sfBearing = 352.5°`, matching Marina Bay pit straight heading nearly due North). `es-valencia` raw JSON is also reversed at load time.
- **Preserved special versions:** `it-1953` retains 2025 config; `sg-2008` retains 19-turn silhouette (no Bay chicane); `fr-lemans82` preserves unbroken 1982 Mulsanne Straight (no chicanes); `lc-rise` preserves its game layout separately from Bugesera, Rwanda geography.

---

## Section 5.2 — Spatial Alignment & Coordinate Transform Specification

All 32 real circuits derive from geographically referenced `(lon, lat, elev)` coordinates in `public/tracks/<id>.json` projected into a **local right-handed Y-up tangent plane** centered at the coordinate mean `(meanLon, meanLat)` inside `src/track/TrackWorker.ts:98–154`:

### Forward Transform (`WGS84 → Game World`)
```text
x = (lon - meanLon) * 111320 * Math.cos(meanLat * PI / 180) * scaleFactor
y = (elev - minRawElev) * elevScaleApplied + 0.08
z = -(lat - meanLat) * 110540 * scaleFactor
```
- **Axes & Handedness:** `+x` = East, `+y` = Up, `-z` = North (`+z` = South).
- **Cross product:** `right = normalize(tangent × up)` → `+right` is true starboard (right side), `-right` is true port (left side).
- **Pre-spline winding guard:** If `signedArea = Σ (x_{i+1} − x_i)(z_{i+1} + z_i) < 0` disagrees with `CircuitMeta.direction === "Clockwise"`, `TrackWorker` reverses indices `[1..n−1]` around index `0` **before** spline fitting.
- **Do NOT anchor Layer C props to `Y = 0` or `centerLonLat`:** Track base elevation is shifted so `minRawElev → y = +0.08 m`, while horizontal origin is `(meanLon, meanLat)` — which deviates from `CircuitMeta.centerLonLat` by **178.1 m on average** and up to **782.8 m (`sa-2021`)**.

### Inverse Transform (`Game World → WGS84`)
```text
lon  = meanLon + x / (111320 * Math.cos(meanLat * PI / 180) * scaleFactor)
lat  = meanLat - z / (110540 * scaleFactor)
elev = minRawElev + (y - 0.08) / elevScaleApplied
```

### Spatial Alignment Table (All 32 Circuits)

| ID | `centerLonLat` | GeoJSON Mean `(lon, lat)` | Centroid Offset (m) | `cosLat` | `scaleFactor` | `minRawElev` (m) | `elevScale` | S/F Bearing (°) | Span X×Z (m) |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `au-1953` | 144.9700, -37.8460 | 144.9704, -37.8459 | 34.1 | 0.7897 | 1.0009 | 2.7 | 1.0000 | 315.0 | 1450 × 1766 |
| `es-1991` | 2.2590, 41.5690 | 2.2574, 41.5690 | 137.5 | 0.7482 | 0.9980 | 116.3 | 1.0000 | 212.4 | 961 × 1168 |
| `ca-1978` | -73.5250, 45.5060 | -73.5264, 45.5044 | 209.9 | 0.7009 | 0.9991 | 5.8 | 0.4251 | 168.0 | 624 × 1910 |
| `hu-1986` | 19.2500, 47.5830 | 19.2508, 47.5827 | 70.0 | 0.6745 | 1.0011 | 210.1 | 1.0000 | 308.3 | 1076 × 1209 |
| `it-1953` | 11.7130, 44.3410 | 11.7126, 44.3409 | 35.6 | 0.7152 | 1.0022 | 36.4 | 1.0000 | 273.5 | 1845 × 947 |
| `br-1940` | -46.6980, -23.7020 | -46.6980, -23.7009 | 118.3 | 0.9157 | 1.0026 | 743.0 | 1.0000 | 165.8 | 666 × 1047 |
| `mc-1929` | 7.4290, 43.7370 | 7.4253, 43.7371 | 298.5 | 0.7225 | 1.0038 | 3.3 | 1.0000 | 344.0 | 740 × 973 |
| `it-1922` | 9.2900, 45.6210 | 9.2866, 45.6234 | 378.0 | 0.6994 | 1.0011 | 181.5 | 1.0000 | 5.8 | 1263 × 2165 |
| `at-1969` | 14.7610, 47.2230 | 14.7620, 47.2234 | 88.8 | 0.6791 | 1.0037 | 684.5 | 1.0000 | 255.0 | 1258 × 787 |
| `gb-1948` | -1.0170, 52.0720 | -1.0164, 52.0718 | 50.7 | 0.6147 | 1.0023 | 145.8 | 1.0000 | 85.0 | 1032 × 1710 |
| `be-1925` | 5.9710, 50.4360 | 5.9687, 50.4347 | 222.6 | 0.6370 | 1.0037 | 6.1 | 1.0000 | 330.1 | 1281 × 2062 |
| `jp-1962` | 136.5340, 34.8440 | 136.5328, 34.8446 | 129.4 | 0.8207 | 0.9992 | 2.4 | 1.0000 | 140.3 | 1965 × 1041 |
| `bh-2002` | 50.5120, 26.0310 | 50.5142, 26.0322 | 255.1 | 0.8985 | 0.9988 | 9.1 | 1.0000 | 2.6 | 811 × 1194 |
| `cn-2004` | 121.2210, 31.3400 | 121.2193, 31.3402 | 163.1 | 0.8541 | 1.0006 | 3.1 | 1.0000 | 256.5 | 1229 × 1069 |
| `sg-2008` | 103.8590, 1.2910 | 103.8580, 1.2907 | 121.5 | 0.9997 | 0.9995 | 5.6 | 1.0000 | 352.5 | 1432 × 922 |
| `ae-2009` | 54.6010, 24.4710 | 54.6056, 24.4693 | 499.5 | 0.9102 | 0.9978 | 2.6 | 1.0000 | 82.1 | 809 × 1712 |
| `us-2012` | -97.6330, 30.1350 | -97.6347, 30.1352 | 169.3 | 0.8648 | 0.9988 | 154.3 | 1.0000 | 128.1 | 1829 × 1041 |
| `mx-1962` | -99.0910, 19.4020 | -99.0897, 19.4027 | 156.3 | 0.9432 | 1.0004 | 2228.6 | 1.0000 | 98.1 | 1445 × 1036 |
| `az-2016` | 49.8420, 40.3690 | 49.8408, 40.3689 | 105.6 | 0.7619 | 1.0028 | -22.2 | 1.0000 | 67.1 | 2063 × 1506 |
| `sa-2021` | 39.1040, 21.6320 | 39.1027, 21.6389 | 782.8 | 0.9295 | 0.9964 | 1.4 | 1.0000 | 341.2 | 589 × 2735 |
| `qa-2004` | 51.4540, 25.4900 | 51.4543, 25.4918 | 199.2 | 0.9026 | 0.9997 | 10.3 | 1.0000 | 331.0 | 1253 × 1468 |
| `nl-1948` | 4.5410, 52.3890 | 4.5456, 52.3877 | 341.6 | 0.6103 | 1.0008 | 3.8 | 1.0000 | 22.7 | 974 × 824 |
| `us-2022` | -80.2390, 25.9580 | -80.2378, 25.9576 | 131.8 | 0.8991 | 0.9994 | 0.3 | 1.0000 | 121.7 | 1498 × 590 |
| `us-2023` | -115.1680, 36.1160 | -115.1658, 36.1165 | 208.9 | 0.8078 | 0.9968 | 629.1 | 0.4499 | 41.8 | 1173 × 1943 |
| `es-2026` | -3.6200, 40.4710 | -3.6215, 40.4728 | 238.2 | 0.7607 | 1.0080 | 674.2 | 1.0000 | 260.0 | 1141 × 1825 |
| `lc-rise` | 30.2210, -2.1712 | 30.2199, -2.1715 | 125.9 | 0.9993 | 1.0029 | 8.4 | 1.0000 | 282.8 | 1774 × 1054 |
| `us-watkins` | -76.9270, 42.3370 | -76.9273, 42.3364 | 68.7 | 0.7392 | 0.9921 | 5.0 | 1.0000 | 4.9 | 701 × 1746 |
| `de-norisring` | 11.1240, 49.4310 | 11.1239, 49.4308 | 17.4 | 0.6504 | 1.0726 | 5.0 | 1.0000 | 90.4 | 1051 × 213 |
| `us-roadamerica` | -87.9920, 43.7980 | -87.9910, 43.7981 | 82.1 | 0.7218 | 1.0104 | 5.0 | 1.0000 | 180.4 | 1074 × 1537 |
| `es-valencia` | -0.6290, 39.4860 | -0.6290, 39.4858 | 16.7 | 0.7718 | 0.7456 | 5.0 | 1.0000 | 152.6 | 1413 × 675 |
| `fr-lemans82` | 0.2080, 47.9370 | 0.2072, 47.9358 | 142.7 | 0.6700 | 0.9970 | 5.0 | 1.0000 | 358.9 | 2748 × 5406 |
| `gb-goodwood` | -0.7580, 50.8590 | -0.7579, 50.8581 | 100.9 | 0.6312 | 0.7760 | 5.0 | 0.1219 | 278.6 | 406 × 1488 |

---

## Complete 32-Circuit × 13-Item Geometry Inspection Matrix

Legend for each of the 13 Section 5 inspection items:
1. **Centreline** (`pts / avg spacing m / seam gap`) · 2. **Road Width** (`avg m / archetype`) · 3. **Corner Radii** (`min R m / count vs official`) · 4. **Corner Direction** (`winding / curb sign / authored matches`) · 5. **Elevation** (`rawΔ → runΔ / max grade %`) · 6. **Banking** (`sample° vs design°`) · 7. **Road Edge** · 8. **Kerbs** · 9. **Runoff** · 10. **Pit Lane** · 11. **Overpasses** (`crossings / bridgeMask hits`) · 12. **Tunnels** · 13. **Structures** (`BP/LF/LM/GLB/Critic`).

| ID | Sev | 1. Centreline | 2. Width (m) | 3. MinR / Turns | 4. Direction | 5. Elev Δ / Grade | 6. Bank S/D° | 7. Edge | 8. Kerbs | 9. Runoff | 10. Pit | 11. Overpass / BM | 12. Tunnel | 13. Struct / Critic |
| --- | :-: | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `au-1953` | **P1** | 145p / 36.4m / g3.77m | 14.69 (techni) | R19.1 / 20:14 | **INV** | 4.2→4.2m / 2.1% | 5.44/0.69° | **Inv** | **Inv** (6) | 2.62-7.2m**!** | FB:R (5) | 0x / BM:0 | — | -Ls- / 89 |
| `es-1991` | **P1** | 149p / 31.3m / g4.08m | 14.83 (techni) | R29.1 / 13:14 | **INV** | 30.6→30.6m / 11.4% | 5.44/0.69° | **Inv** | **Inv** (6) | 2.62-7.2m**!** | FB:L (5) | 0x / BM:0 | — | -L-- / 89 |
| `ca-1978` | **P0** | 101p / 43.2m / g4.41m | 14.58 (techni) | R17.4 / 5:14 | 3/5 | 9.4→4m / 3.3% | 5.28/0.92° | Auth | OK (7) | 2.62-7.6m | AU:R (5) | 0x / BM:0 | — | BL-- / 100 |
| `hu-1986` | **P1** | 140p / 31.3m / g3.6m | 14.8 (techni) | R22.4 / 16:14 | **INV** | 24.2→24.2m / 12.1% | 5.44/0.69° | **Inv** | **Inv** (6) | 2.62-7.2m**!** | FB:R (5) | 0x / BM:17**!** | — | -L-- / 89 |
| `it-1953` | **P1** | 83p / 59m / g3.49m | 14.63 (techni) | R17.6 / 17:19 | **INV** | 32.2→32.2m / 19.5% | 5.44/0.69° | **Inv** | **Inv** (6) | 2.62-7.2m**!** | FB:L (5) | 0x / BM:15**!** | — | -L-- / 89 |
| `br-1940` | **P1** | 170p / 25.3m / g5.25m | 15.18 (techni) | R20.6 / 6:15 | 2/6 | 40→39.9m / 13.5% | 5.44/0.92° | Auth | OK (7) | 2.62-7.4m | AU:L (5) | 0x / BM:103**!** | — | BL-- / 100 |
| `mc-1929` | **P1** | 159p / 20.9m / g3.23m | 11.95 (street) | R10.7 / 10:19 | 5/10 | 48.3→48.3m / 25% | 5.42/0.92° | Auth | OK (6) | 1.97-6.2m | AU:R (5) | 0x / BM:393**!** | Box 212.4m | BL-- / 86 |
| `it-1922` | **P2** | 124p / 46.7m / g7.19m | 15.79 (perman) | R19.4 / 7:11 | 4/7 | 15.8→15.8m / 9.4% | 5.44/0.92° | Auth | OK (7) | 2.62-8.4m | AU:R (5) | 0x / BM:0 | — | BLMG / 100 |
| `at-1969` | **P1** | 80p / 53.8m / g3.49m | 15.8 (perman) | R14.1 / 5:10 | 4/5 | 58.5→58.5m / 36% | 5.42/0.92° | Auth | OK (6) | 2.62-7.8m | AU:R (5) | 0x / BM:49**!** | — | BLM- / 93 |
| `gb-1948` | **P2** | 134p / 43.9m / g5.73m | 15.81 (perman) | R24.7 / 7:18 | 4/7 | 9→9m / 3.1% | 5.44/0.92° | Auth | OK (7) | 2.62-8.6m | AU:R (5) | 0x / BM:0 | — | BLMG / 100 |
| `be-1925` | **P1** | 152p / 45.9m / g6.79m | 15.42 (perman) | R18.8 / 9:19 | 7/9 | 72.1→72.1m / 15% | 5.39/0.92° | Auth | OK (7) | 2.62-8.4m | AU:R (5) | 0x / BM:2**!** | — | BLMG / 100 |
| `jp-1962` | **P1** | 171p / 34m / g5.4m | 14.94 (techni) | R21.6 / 7:18 | 6/7 | 28.3→28.3m / 9.6% | 5.24/0.92° | Auth | OK (7) | 2.62-8.4m | AU:L (5) | 1x / BM:86 | — | BLs- / 100 |
| `bh-2002` | **P2** | 93p / 58.3m / g5.51m | 16.3 (desert) | R15 / 5:15 | 5/5 | 15.5→15.4m / 13.8% | 5.42/0.92° | Auth | OK (7) | 2.62-8.2m | AU:R (5) | 0x / BM:0 | — | BLs- / 100 |
| `cn-2004` | **P1** | 140p / 38.9m / g3.43m | 14.79 (techni) | R15.6 / 12:16 | **INV** | 6.2→6.2m / 3.5% | 5.44/0.69° | **Inv** | **Inv** (6) | 2.62-7.2m**!** | FB:R (5) | 0x / BM:0 | — | -L-- / 89 |
| `sg-2008` | **P1** | 115p / 43m / g4.4m | 12.51 (street) | R15.6 / 5:19 | 1/5+REV | 9.2→9.2m / 15.1% | 4.87/0.92° | Auth | OK (6) | 1.97-6.2m | AU:L (5) | 0x / BM:0 | — | BLs- / 100 |
| `ae-2009` | **P1** | 132p / 40.1m / g4.85m | 15.5 (desert) | R16.6 / 5:16 | 4/5 | 9.8→9.7m / 4.5% | 5.44/0.92° | Auth | OK (7) | 2.62-7.8m | AU:L (5) | 0x / BM:0 | **MISS** | BLs- / 100 |
| `us-2012` | **P2** | 170p / 32.5m / g4.85m | 15.76 (techni) | R15.4 / 6:20 | 3/6 | 14.1→14.1m / 14.7% | 5.39/0.92° | Auth | OK (7) | 2.62-8m | AU:R (5) | 0x / BM:0 | — | BLs- / 93 |
| `mx-1962` | **P1** | 100p / 43m / g4.84m | 14.68 (techni) | R14.3 / 17:17 | **INV** | 4.3→4.2m / 2.7% | 5.44/0.69° | **Inv** | **Inv** (6) | 2.62-7.2m**!** | FB:L (5) | 0x / BM:0 | — | -L-- / 89 |
| `az-2016` | **P0** | 85p / 70.4m / g5.78m | 12.58 (street) | R20.7 / 5:20 | 3/5 | 27.4→27.4m / 10.7% | 2.6/0.92° | Auth | OK (5) | 1.97-6.2m | AU:L (5) | 0x / BM:0 | — | BLM- / 93 |
| `sa-2021` | **P1** | 151p / 41m / g7.48m | 14.77 (desert) | R24.8 / 21:27 | **INV** | 2.1→2.1m / 1.3% | 5.44/0.69° | **Inv** | **Inv** (6) | 2.62-7.2m**!** | FB:L (5) | 0x / BM:0 | — | -Ls- / 89 |
| `qa-2004` | **P1** | 106p / 51.1m / g4.35m | 14.77 (desert) | R29.6 / 14:16 | **INV** | 3.8→3.8m / 1.8% | 5.44/0.69° | **Inv** | **Inv** (6) | 2.62-7.2m**!** | FB:R (5) | 0x / BM:0 | — | -L-- / 89 |
| `nl-1948` | **P1** | 118p / 36.1m / g5.51m | 14.04 (techni) | R19.5 / 6:14 | 5/6 | 5.4→5.4m / 2.9% | 5.44/0.92° | Auth | OK (7) | 2.62-7.2m | AU:R (5) | 0x / BM:0 | — | BL-- / 100 |
| `us-2022` | **P1** | 102p / 53.1m / g5.27m | 14.76 (techni) | R19.3 / 15:19 | **INV** | 2.8→2.8m / 0.7% | 5.44/0.69° | **Inv** | **Inv** (6) | 2.62-7.2m**!** | FB:R (5) | 0x / BM:0 | — | -L-- / 89 |
| `us-2023` | **P0** | 99p / 62.8m / g4.77m | 11.95 (street) | R23.6 / 13:17 | **INV** | 17.8→8m / 3.4% | 5.44/0.69° | **Inv** | **Inv** (5) | 1.97-2.4m**!** | FB:L (5) | 0x / BM:0 | — | -L-- / 82 |
| `es-2026` | **P1** | 115p / 47.2m / g4.31m | 14.86 (techni) | R18.8 / 26:22 | **INV** | 20.1→20.1m / 10.8% | 5.44/0.69° | **Inv** | **Inv** (6) | 2.62-7.2m**!** | FB:R (5) | 0x / BM:15**!** | **MISS** | -L-- / 89 |
| `lc-rise` | **P1** | 180p / 32.7m / g5.71m | 14.77 (techni) | R25.3 / 17:game | **INV** | 77.5→77.2m / 17.4% | 5.44/0.69° | **Inv** | **Inv** (6) | 2.62-7.2m**!** | FB:L (5) | 0x / BM:2**!** | — | ---- / 89 |
| `us-watkins` | **P1** | 180p / 30.4m / g5.28m | 14.77 (techni) | R41.6 / 14:11 | **INV** | 44.5→44.4m / 10.4% | 5.44/0.69° | **Inv** | **Inv** (6) | 2.62-7.2m**!** | FB:R (5) | 0x / BM:0 | — | ---- / 89 |
| `de-norisring` | **P1** | 80p / 26.8m / g2.21m | 14.65 (techni) | R9.2 / 8:4! | **INV** | 0.5→0.5m / 0.6% | 5.44/0.69° | **Inv** | **Inv** (6) | 2.62-7.2m**!** | FB:L (5) | 0x / BM:0 | — | ---- / 89 |
| `us-roadamerica` | **P1** | 180p / 35.8m / g6.35m | 14.64 (techni) | R39.6 / 12:14 | **INV** | 53.6→53.6m / 11.6% | 5.44/0.69° | **Inv** | **Inv** (6) | 2.62-7.2m**!** | FB:L (5) | 0x / BM:0 | — | ---- / 89 |
| `es-valencia` | **P0** | 180p / 29.8m / g4.03m | 14.86 (techni) | R14.1 / 27:14 | **INV**+REV | 0→0m / 0% | 5.44/0.69° | **Inv** | **Inv** (6) | 2.62-7.2m**!** | FB:R (5) | 0x / BM:0 | — | ---- / 89 |
| `fr-lemans82` | **P1** | 180p / 75.8m / g13.48m | 14.45 (techni) | R49.4 / 13:38 | **INV** | 38.1→37.6m / 6.3% | 5.23/0.69° | **Inv** | **Inv** (6) | 2.62-7.2m**!** | FB:R (5) | 0x / BM:0 | — | ---- / 89 |
| `gb-goodwood` | **P0** | 164p / 29.9m / g3.68m | 14.75 (techni) | R11 / 18:7 | **INV** | 98.5→12m / 1.7% | 5.44/0.69° | **Inv** | **Inv** (6) | 2.62-7.2m**!** | FB:R (5) | 0x / BM:0 | — | ---- / 89 |

*(Structures key: `B` = Authored Blueprint, `L` = Landform Profile, `M` = Dedicated Landmark Branch, `s` = Shared Landmark Branch, `G` = Flagship `scene.glb`, followed by Track Critic score / 100.)*

---

## Individual Circuit Geometry Error Cards (All 32)

### `au-1953` — Albert Park (Melbourne, Australia) · Severity: **P1**

- **Version / Silhouette:** 2022+ Albert Park GP (14 turns) — Authentic lakeside loop.
- **Active Defect Codes (2):** `P1_DERIVED_CURVATURE_SIGN_INVERTED`, `P2_FALLBACK_PIT_LANE`.
- **Centreline & Alignment:** `145` pts (`36.4 m/pt`), raw `5.273 km` → runtime `5.264 km` (`scale=1.0009`), seam gap `3.77 m`, S/F bearing `315°`, centroid offset `34.1 m`, bbox `1450.2×1765.6 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `14.69 m` (`14.3–15.8 m`, archetype `technical_parkland`), kerbs [bevelled, negative_exit, none, painted, positive_apex, sausage], runoff `2.62–7.2 m` [asphalt, gravel], barriers [armco, tecpro] (min clearance `2.62 m`).
- **Elevation & Banking:** Raw `2.7..6.9 m` (`Δ4.2 m`, official `5 m`), `elevScale=1`, runtime `Δ4.2 m`, peak grade `2.1%` at `t=0.203`. Sample bank `5.44°` vs design `0.69°` — Flat park road camber.
- **Pit / Overpass / Tunnel:** Pit `fallback` (right, 5 nodes, S=`4921.9→236.9 m`). XZ crossings: `0`, `bridgeMask`: `0` samples. Tunnel: none expected.
- **Derived Curvature Bug:** Uses `derived-curvature` design — **all inside/outside kerbs, gravel traps, and racing-line apex offsets are inverted** due to `TrackDesign.ts:207–208`.

### `es-1991` — Barcelona-Catalunya (Barcelona, Spain) · Severity: **P1**

- **Version / Silhouette:** 2023+ layout (no final chicane) — Authentic Montmeló layout.
- **Active Defect Codes (2):** `P1_DERIVED_CURVATURE_SIGN_INVERTED`, `P2_FALLBACK_PIT_LANE`.
- **Centreline & Alignment:** `149` pts (`31.3 m/pt`), raw `4.664 km` → runtime `4.644 km` (`scale=0.998`), seam gap `4.08 m`, S/F bearing `212.4°`, centroid offset `137.5 m`, bbox `960.7×1168 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `14.83 m` (`14.3–15.8 m`, archetype `technical_parkland`), kerbs [bevelled, negative_exit, none, painted, positive_apex, sausage], runoff `2.62–7.2 m` [asphalt, gravel], barriers [armco, tecpro] (min clearance `2.62 m`).
- **Elevation & Banking:** Raw `116.3..146.9 m` (`Δ30.6 m`, official `31 m`), `elevScale=1`, runtime `Δ30.6 m`, peak grade `11.4%` at `t=0.205`. Sample bank `5.44°` vs design `0.69°` — Mild natural banking.
- **Pit / Overpass / Tunnel:** Pit `fallback` (left, 5 nodes, S=`4342.1→209 m`). XZ crossings: `0`, `bridgeMask`: `0` samples. Tunnel: none expected.
- **Derived Curvature Bug:** Uses `derived-curvature` design — **all inside/outside kerbs, gravel traps, and racing-line apex offsets are inverted** due to `TrackDesign.ts:207–208`.

### `ca-1978` — Gilles-Villeneuve (Montreal, Canada) · Severity: **P0**

- **Version / Silhouette:** Current GP (14 turns) — Authentic Île Notre-Dame hairpin loop.
- **Active Defect Codes (3):** `P0_ELEVATION_SQUASHED`, `P2_SPAWN_BLOCKED`, `P2_AUTHORED_CORNER_DRIFT`.
- **Centreline & Alignment:** `101` pts (`43.2 m/pt`), raw `4.365 km` → runtime `4.343 km` (`scale=0.9991`), seam gap `4.41 m`, S/F bearing `168°`, centroid offset `209.9 m`, bbox `623.8×1910.3 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `14.58 m` (`14–16.1 m`, archetype `technical_parkland`), kerbs [bevelled, combo, negative_exit, none, painted, positive_apex, sausage], runoff `2.62–7.6 m` [asphalt, gravel], barriers [armco, concrete_wall, tecpro] (min clearance `1.72 m`).
- **Elevation & Banking:** Raw `5.8..15.2 m` (`Δ9.4 m`, official `4 m`), `elevScale=0.4251`, runtime `Δ4 m`, peak grade `3.3%` at `t=0.518`. Sample bank `5.28°` vs design `0.92°` — Flat island road camber.
- **Pit / Overpass / Tunnel:** Pit `authored` (right, 5 nodes, S=`3960.8→251.9 m`). XZ crossings: `0`, `bridgeMask`: `0` samples. Tunnel: none expected.
- **Authored Corner Drift (3/5 clean):** `T3_4_CHICANE` (DIR_FLIP, spec=R vs real=L @t=0.226); `T6_7_CHICANE` (DIR_FLIP, spec=L vs real=R @t=0.36).
- **Validator Warnings:** `SPAWN_BLOCKED`.

### `hu-1986` — Hungaroring (Budapest, Hungary) · Severity: **P1**

- **Version / Silhouette:** Current GP (14 turns) — Authentic Mogyoród bowl.
- **Active Defect Codes (3):** `P1_DERIVED_CURVATURE_SIGN_INVERTED`, `P1_FALSE_BRIDGE_MASK`, `P2_FALLBACK_PIT_LANE`.
- **Centreline & Alignment:** `140` pts (`31.3 m/pt`), raw `4.376 km` → runtime `4.369 km` (`scale=1.0011`), seam gap `3.6 m`, S/F bearing `308.3°`, centroid offset `70 m`, bbox `1075.6×1208.6 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `14.8 m` (`14.3–15.8 m`, archetype `technical_parkland`), kerbs [bevelled, negative_exit, none, painted, positive_apex, sausage], runoff `2.62–7.2 m` [asphalt, gravel], barriers [armco, tecpro] (min clearance `2.62 m`).
- **Elevation & Banking:** Raw `210.1..234.3 m` (`Δ24.2 m`, official `34.3 m`), `elevScale=1`, runtime `Δ24.2 m`, peak grade `12.1%` at `t=0.08`. Sample bank `5.44°` vs design `0.69°` — Natural hillside cambers.
- **Pit / Overpass / Tunnel:** Pit `fallback` (right, 5 nodes, S=`4084.6→196.6 m`). XZ crossings: `0`, `bridgeMask`: `17` samples **(false positive)**. Tunnel: none expected.
- **Derived Curvature Bug:** Uses `derived-curvature` design — **all inside/outside kerbs, gravel traps, and racing-line apex offsets are inverted** due to `TrackDesign.ts:207–208`.

### `it-1953` — Imola (Imola, Italy) · Severity: **P1**

- **Version / Silhouette:** 2025 configuration (19 turns) — Authentic Santerno valley layout.
- **Active Defect Codes (4):** `P1_DERIVED_CURVATURE_SIGN_INVERTED`, `P1_FALSE_BRIDGE_MASK`, `P2_SPARSE_SPLINE`, `P2_FALLBACK_PIT_LANE`.
- **Centreline & Alignment:** `83` pts (`59 m/pt`), raw `4.898 km` → runtime `4.888 km` (`scale=1.0022`), seam gap `3.49 m`, S/F bearing `273.5°`, centroid offset `35.6 m`, bbox `1844.6×946.6 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `14.63 m` (`14.3–15.8 m`, archetype `technical_parkland`), kerbs [bevelled, negative_exit, none, painted, positive_apex, sausage], runoff `2.62–7.2 m` [asphalt, gravel], barriers [armco, tecpro] (min clearance `2.62 m`).
- **Elevation & Banking:** Raw `36.4..68.7 m` (`Δ32.2 m`, official `34 m`), `elevScale=1`, runtime `Δ32.2 m`, peak grade `19.5%` at `t=0.844`. Sample bank `5.44°` vs design `0.69°` — Natural valley cambers.
- **Pit / Overpass / Tunnel:** Pit `fallback` (left, 5 nodes, S=`4570.3→220 m`). XZ crossings: `0`, `bridgeMask`: `15` samples **(false positive)**. Tunnel: none expected.
- **Derived Curvature Bug:** Uses `derived-curvature` design — **all inside/outside kerbs, gravel traps, and racing-line apex offsets are inverted** due to `TrackDesign.ts:207–208`.

### `br-1940` — Interlagos (São Paulo, Brazil) · Severity: **P1**

- **Version / Silhouette:** Current GP (15 turns) — Authentic Interlagos bowl.
- **Active Defect Codes (2):** `P1_FALSE_BRIDGE_MASK`, `P2_AUTHORED_CORNER_DRIFT`.
- **Centreline & Alignment:** `170` pts (`25.3 m/pt`), raw `4.298 km` → runtime `4.301 km` (`scale=1.0026`), seam gap `5.25 m`, S/F bearing `165.8°`, centroid offset `118.3 m`, bbox `666×1047 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `15.18 m` (`14.6–16.7 m`, archetype `technical_parkland`), kerbs [bevelled, combo, negative_exit, none, painted, positive_apex, sausage], runoff `2.62–7.4 m` [asphalt, gravel], barriers [armco, tecpro] (min clearance `1.42 m`).
- **Elevation & Banking:** Raw `743..783 m` (`Δ40 m`, official `43 m`), `elevScale=1`, runtime `Δ39.9 m`, peak grade `13.5%` at `t=0.674`. Sample bank `5.44°` vs design `0.92°` — Notable banking at Curva do Sol / Subida dos Boxes.
- **Pit / Overpass / Tunnel:** Pit `authored` (left, 5 nodes, S=`3922.7→249.5 m`). XZ crossings: `0`, `bridgeMask`: `103` samples **(false positive)**. Tunnel: none expected.
- **Authored Corner Drift (2/6 clean):** `T1_2_SENNA_S` (DIR_FLIP, spec=L vs real=R @t=0.097); `T4_DESCIDA_LAGO` (FLAT, R=6471.9 m); `T6_FERRADURA` (DIR_FLIP, spec=R vs real=L @t=0.373); `T8_PINHEIRINHO` (DIR_FLIP, spec=L vs real=R @t=0.536).

### `mc-1929` — Monaco (Monte Carlo, Monaco) · Severity: **P1**

- **Version / Silhouette:** Current GP (19 turns) — Authentic Monte Carlo harbour loop.
- **Active Defect Codes (6):** `P1_FALSE_BRIDGE_MASK`, `P2_TUNNEL_SHORT_BOX`, `P1_EXCESSIVE_GRADE`, `P2_SPAWN_BLOCKED`, `P2_AUTHORED_CORNER_DRIFT`, `P2_CENTROID_OFFSET_HIGH`.
- **Centreline & Alignment:** `159` pts (`20.9 m/pt`), raw `3.324 km` → runtime `3.318 km` (`scale=1.0038`), seam gap `3.23 m`, S/F bearing `344°`, centroid offset `298.5 m`, bbox `739.5×972.5 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `11.95 m` (`11.5–12.9 m`, archetype `street_circuit`), kerbs [bevelled, combo, none, painted, positive_apex, sausage], runoff `1.97–6.2 m` [street_apron], barriers [armco, concrete_wall, tecpro] (min clearance `1.3 m`).
- **Elevation & Banking:** Raw `3.3..51.6 m` (`Δ48.3 m`, official `42 m`), `elevScale=1`, runtime `Δ48.3 m`, peak grade `25%` at `t=0.444`. Sample bank `5.42°` vs design `0.92°` — Street crown / slight cambers.
- **Pit / Overpass / Tunnel:** Pit `authored` (right, 5 nodes, S=`3145.9→146 m`). XZ crossings: `0`, `bridgeMask`: `393` samples **(false positive)**. Tunnel: `T9_TUNNEL` box (`212.4 m`, t=`0.548..0.612`, y=`0.8..2.6 m`).
- **Close Pass Alert:** `t=0.086` vs `t=0.134` are **`13.7 m`** apart (`ΔY=14.8 m`, road width avg `11.9 m`) — tight clearance.
- **Authored Corner Drift (5/10 clean):** `T3_MASSENET` (DIR_FLIP, spec=L vs real=R @t=0.27); `T8_PORTIER` (DIR_FLIP, spec=R vs real=L @t=0.492); `T10_NOUVELLE_CHICANE` (DIR_FLIP, spec=L vs real=R @t=0.636); `T12_TABAC` (DIR_FLIP, spec=L vs real=R @t=0.766); `T17_RASCASSE` (DIR_FLIP, spec=R vs real=L @t=0.942).
- **Validator Warnings:** `EXCESSIVE_GRADE`, `SPAWN_BLOCKED`.

### `it-1922` — Monza (Monza, Italy) · Severity: **P2**

- **Version / Silhouette:** Modern GP (11 turns, separate from historic banking) — Authentic Parco di Monza layout.
- **Active Defect Codes (2):** `P2_AUTHORED_CORNER_DRIFT`, `P2_CENTROID_OFFSET_HIGH`.
- **Centreline & Alignment:** `124` pts (`46.7 m/pt`), raw `5.786 km` → runtime `5.786 km` (`scale=1.0011`), seam gap `7.19 m`, S/F bearing `5.8°`, centroid offset `378 m`, bbox `1262.8×2165.2 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `15.79 m` (`14.9–17 m`, archetype `permanent_high_speed`), kerbs [bevelled, combo, negative_exit, none, painted, positive_apex, sausage], runoff `2.62–8.4 m` [asphalt, gravel], barriers [armco, tecpro] (min clearance `1.57 m`).
- **Elevation & Banking:** Raw `181.5..197.3 m` (`Δ15.8 m`, official `21 m`), `elevScale=1`, runtime `Δ15.8 m`, peak grade `9.4%` at `t=0.63`. Sample bank `5.44°` vs design `0.92°` — Modern track flat; historic oval banking is separate.
- **Pit / Overpass / Tunnel:** Pit `authored` (right, 5 nodes, S=`5276.5→335.6 m`). XZ crossings: `0`, `bridgeMask`: `0` samples. Tunnel: none expected.
- **Authored Corner Drift (4/7 clean):** `T4_5_ROGGIA` (DIR_FLIP, spec=L vs real=R @t=0.395); `T7_LESMO_2` (DIR_FLIP, spec=R vs real=L @t=0.509); `T8_10_ASCARI` (FLAT, R=6594.5 m).

### `at-1969` — Red Bull Ring (Spielberg, Austria) · Severity: **P1**

- **Version / Silhouette:** at-1969 Red Bull Ring GP (10 turns) — Authentic Spielberg footprint (sparse 80 pts).
- **Active Defect Codes (4):** `P1_FALSE_BRIDGE_MASK`, `P1_EXCESSIVE_GRADE`, `P2_AUTHORED_CORNER_DRIFT`, `P2_SPARSE_SPLINE`.
- **Centreline & Alignment:** `80` pts (`53.8 m/pt`), raw `4.302 km` → runtime `4.306 km` (`scale=1.0037`), seam gap `3.49 m`, S/F bearing `255°`, centroid offset `88.8 m`, bbox `1257.5×787.1 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `15.8 m` (`15–17.1 m`, archetype `permanent_high_speed`), kerbs [bevelled, negative_exit, none, painted, positive_apex, sausage], runoff `2.62–7.8 m` [asphalt, gravel], barriers [armco, tecpro] (min clearance `1.52 m`).
- **Elevation & Banking:** Raw `684.5..743 m` (`Δ58.5 m`, official `65 m`), `elevScale=1`, runtime `Δ58.5 m`, peak grade `36%` at `t=0.293`. Sample bank `5.42°` vs design `0.92°` — Natural alpine cambers.
- **Pit / Overpass / Tunnel:** Pit `authored` (right, 5 nodes, S=`3927.4→249.8 m`). XZ crossings: `0`, `bridgeMask`: `49` samples **(false positive)**. Tunnel: none expected.
- **Authored Corner Drift (4/5 clean):** `T4_SCHLOSSGOLD` (FLAT, R=1271.5 m).
- **Validator Warnings:** `EXCESSIVE_GRADE`.

### `gb-1948` — Silverstone (Silverstone, United Kingdom) · Severity: **P2**

- **Version / Silhouette:** Arena GP (2011+ Wing pit) — Authentic Silverstone Arena layout.
- **Active Defect Codes (1):** `P2_AUTHORED_CORNER_DRIFT`.
- **Centreline & Alignment:** `134` pts (`43.9 m/pt`), raw `5.878 km` → runtime `5.865 km` (`scale=1.0023`), seam gap `5.73 m`, S/F bearing `85°`, centroid offset `50.7 m`, bbox `1031.7×1710.1 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `15.81 m` (`15.2–17.3 m`, archetype `permanent_high_speed`), kerbs [bevelled, combo, negative_exit, none, painted, positive_apex, sausage], runoff `2.62–8.6 m` [asphalt, gravel], barriers [armco, tecpro] (min clearance `1.42 m`).
- **Elevation & Banking:** Raw `145.8..154.9 m` (`Δ9 m`, official `15 m`), `elevScale=1`, runtime `Δ9 m`, peak grade `3.1%` at `t=0.499`. Sample bank `5.44°` vs design `0.92°` — Mostly flat airfield; subtle drainage crown.
- **Pit / Overpass / Tunnel:** Pit `authored` (right, 5 nodes, S=`5349→340.2 m`). XZ crossings: `0`, `bridgeMask`: `0` samples. Tunnel: none expected.
- **Authored Corner Drift (4/7 clean):** `T6_BROOKLANDS_LUFFIELD` (DIR_FLIP, spec=L vs real=R @t=0.375); `T10_14_MAGGOTTS_BECKETTS` (DIR_FLIP, spec=L vs real=R @t=0.588); `T15_STOWE` (DIR_FLIP, spec=R vs real=L @t=0.73).

### `be-1925` — Spa-Francorchamps (Spa-Francorchamps, Belgium) · Severity: **P1**

- **Version / Silhouette:** Modern GP (19 turns) — Authentic Spa-Francorchamps loop.
- **Active Defect Codes (3):** `P1_FALSE_BRIDGE_MASK`, `P2_SPAWN_BLOCKED`, `P2_AUTHORED_CORNER_DRIFT`.
- **Centreline & Alignment:** `152` pts (`45.9 m/pt`), raw `6.978 km` → runtime `6.985 km` (`scale=1.0037`), seam gap `6.79 m`, S/F bearing `330.1°`, centroid offset `222.6 m`, bbox `1280.9×2062 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `15.42 m` (`14.8–16.9 m`, archetype `permanent_high_speed`), kerbs [bevelled, combo, negative_exit, none, painted, positive_apex, sausage], runoff `2.62–8.4 m` [asphalt, gravel], barriers [armco, tecpro] (min clearance `1.62 m`).
- **Elevation & Banking:** Raw `6.1..78.2 m` (`Δ72.1 m`, official `102 m`), `elevScale=1`, runtime `Δ72.1 m`, peak grade `15%` at `t=0.952`. Sample bank `5.39°` vs design `0.92°` — Natural Ardennes elevation camber.
- **Pit / Overpass / Tunnel:** Pit `authored` (right, 5 nodes, S=`6321.1→475 m`). XZ crossings: `0`, `bridgeMask`: `2` samples **(false positive)**. Tunnel: none expected.
- **Authored Corner Drift (7/9 clean):** `T5_7_LES_COMBES` (FLAT, R=9999 m); `T18_BUS_STOP` (DIR_FLIP, spec=R vs real=L @t=0.952).
- **Validator Warnings:** `SPAWN_BLOCKED`.

### `jp-1962` — Suzuka (Suzuka, Japan) · Severity: **P1**

- **Version / Silhouette:** Current GP Figure-8 (18 turns) — Authentic figure-8 crossing (22.5 m clearance exaggerated ~3x).
- **Active Defect Codes (2):** `P1_OVERPASS_CLEARANCE_EXAGGERATED`, `P2_AUTHORED_CORNER_DRIFT`.
- **Centreline & Alignment:** `171` pts (`34 m/pt`), raw `5.812 km` → runtime `5.786 km` (`scale=0.9992`), seam gap `5.4 m`, S/F bearing `140.3°`, centroid offset `129.4 m`, bbox `1965.1×1041.4 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `14.94 m` (`14.4–16.5 m`, archetype `technical_parkland`), kerbs [bevelled, combo, negative_exit, none, painted, positive_apex, sausage], runoff `2.62–8.4 m` [asphalt, gravel], barriers [armco, tecpro] (min clearance `1.52 m`).
- **Elevation & Banking:** Raw `2.4..30.7 m` (`Δ28.3 m`, official `40 m`), `elevScale=1`, runtime `Δ28.3 m`, peak grade `9.6%` at `t=0.465`. Sample bank `5.24°` vs design `0.92°` — Mild corner cambers.
- **Pit / Overpass / Tunnel:** Pit `authored` (left, 5 nodes, S=`5277.2→335.6 m`). XZ crossings: `1` (clearance `22.54 m` at t=0.396/0.804), `bridgeMask`: `86` samples. Tunnel: none expected.
- **Close Pass Alert:** `t=0.398` vs `t=0.808` are **`7.7 m`** apart (`ΔY=22.5 m`, road width avg `14.4 m`) — tight clearance.
- **Authored Corner Drift (6/7 clean):** `T11_HAIRPIN` (DIR_FLIP, spec=L vs real=R @t=0.509).

### `bh-2002` — Bahrain (Sakhir, Bahrain) · Severity: **P2**

- **Version / Silhouette:** Grand Prix layout (15 turns) — Authentic Sakhir GP layout.
- **Active Defect Codes (2):** `P2_CENTROID_OFFSET_HIGH`, `P2_SPARSE_SPLINE`.
- **Centreline & Alignment:** `93` pts (`58.3 m/pt`), raw `5.418 km` → runtime `5.386 km` (`scale=0.9988`), seam gap `5.51 m`, S/F bearing `2.6°`, centroid offset `255.1 m`, bbox `811.3×1194.3 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `16.3 m` (`15.5–17.6 m`, archetype `desert_modern`), kerbs [bevelled, combo, negative_exit, none, painted, positive_apex, sausage], runoff `2.62–8.2 m` [asphalt, gravel], barriers [armco, tecpro] (min clearance `0.97 m`).
- **Elevation & Banking:** Raw `9.1..24.5 m` (`Δ15.5 m`, official `18 m`), `elevScale=1`, runtime `Δ15.4 m`, peak grade `13.8%` at `t=0.881`. Sample bank `5.42°` vs design `0.92°` — Standard FIA ~1.5–3° camber.
- **Pit / Overpass / Tunnel:** Pit `authored` (right, 5 nodes, S=`4912.4→312.4 m`). XZ crossings: `0`, `bridgeMask`: `0` samples. Tunnel: none expected.

### `cn-2004` — Shanghai (Shanghai, China) · Severity: **P1**

- **Version / Silhouette:** Current GP (16 turns) — Authentic Shanghai Shang-character layout.
- **Active Defect Codes (2):** `P1_DERIVED_CURVATURE_SIGN_INVERTED`, `P2_FALLBACK_PIT_LANE`.
- **Centreline & Alignment:** `140` pts (`38.9 m/pt`), raw `5.448 km` → runtime `5.422 km` (`scale=1.0006`), seam gap `3.43 m`, S/F bearing `256.5°`, centroid offset `163.1 m`, bbox `1228.5×1069.2 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `14.79 m` (`14.3–15.8 m`, archetype `technical_parkland`), kerbs [bevelled, negative_exit, none, painted, positive_apex, sausage], runoff `2.62–7.2 m` [asphalt, gravel], barriers [armco, tecpro] (min clearance `2.62 m`).
- **Elevation & Banking:** Raw `3.1..9.3 m` (`Δ6.2 m`, official `9 m`), `elevScale=1`, runtime `Δ6.2 m`, peak grade `3.5%` at `t=0.075`. Sample bank `5.44°` vs design `0.69°` — Mild spiral banking on T1–T2.
- **Pit / Overpass / Tunnel:** Pit `fallback` (right, 5 nodes, S=`5069.4→244 m`). XZ crossings: `0`, `bridgeMask`: `0` samples. Tunnel: none expected.
- **Derived Curvature Bug:** Uses `derived-curvature` design — **all inside/outside kerbs, gravel traps, and racing-line apex offsets are inverted** due to `TrackDesign.ts:207–208`.

### `sg-2008` — Marina Bay (Singapore, Singapore) · Severity: **P1**

- **Version / Silhouette:** 2026 19-turn layout (no Bay Grandstand chicane) — Authentic 19-turn silhouette (raw JSON wound backwards).
- **Active Defect Codes (3):** `P1_RAW_WINDING_REVERSED`, `P2_AUTHORED_CORNER_DRIFT`, `P2_META_LENGTH_DRIFT`.
- **Centreline & Alignment:** `115` pts (`43 m/pt`), raw `4.943 km` → runtime `4.911 km` (`scale=0.9995`), seam gap `4.4 m`, S/F bearing `352.5°`, centroid offset `121.5 m`, bbox `1431.5×921.7 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `12.51 m` (`12.2–13.3 m`, archetype `street_circuit`), kerbs [bevelled, combo, none, painted, positive_apex, sausage], runoff `1.97–6.2 m` [street_apron], barriers [concrete_wall, tecpro] (min clearance `1.22 m`).
- **Elevation & Banking:** Raw `5.6..14.8 m` (`Δ9.2 m`, official `7 m`), `elevScale=1`, runtime `Δ9.2 m`, peak grade `15.1%` at `t=0.382`. Sample bank `4.87°` vs design `0.92°` — Flat urban street camber.
- **Pit / Overpass / Tunnel:** Pit `authored` (left, 5 nodes, S=`4478.8→284.8 m`). XZ crossings: `0`, `bridgeMask`: `0` samples. Tunnel: none expected.
- **Authored Corner Drift (1/5 clean):** `T7_MEMORIAL` (DIR_FLIP, spec=L vs real=R @t=0.263); `T10_SLING` (DIR_FLIP, spec=R vs real=L @t=0.423); `T13_ANDERSON_BRIDGE` (DIR_FLIP, spec=L vs real=R @t=0.54); `T16_17_PROMENADE` (DIR_FLIP, spec=R vs real=L @t=0.757).

### `ae-2009` — Yas Marina (Abu Dhabi, United Arab Emirates) · Severity: **P1**

- **Version / Silhouette:** 2021+ revised layout (16 turns) — Authentic Yas Marina 2021+ layout.
- **Active Defect Codes (3):** `P1_MISSING_TUNNEL_GEOM`, `P2_AUTHORED_CORNER_DRIFT`, `P2_CENTROID_OFFSET_HIGH`.
- **Centreline & Alignment:** `132` pts (`40.1 m/pt`), raw `5.293 km` → runtime `5.264 km` (`scale=0.9978`), seam gap `4.85 m`, S/F bearing `82.1°`, centroid offset `499.5 m`, bbox `808.5×1711.8 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `15.5 m` (`15–17.1 m`, archetype `desert_modern`), kerbs [bevelled, combo, negative_exit, none, painted, positive_apex, sausage], runoff `2.62–7.8 m` [asphalt, gravel, street_apron], barriers [armco, tecpro] (min clearance `1.22 m`).
- **Elevation & Banking:** Raw `2.6..12.4 m` (`Δ9.8 m`, official `10 m`), `elevScale=1`, runtime `Δ9.7 m`, peak grade `4.5%` at `t=0.096`. Sample bank `5.44°` vs design `0.92°` — Mild Marsa/T9 sweep camber (pit exit has tunnel).
- **Pit / Overpass / Tunnel:** Pit `authored` (left, 5 nodes, S=`4800.4→305.3 m`). XZ crossings: `0`, `bridgeMask`: `0` samples. Tunnel: **MISSING real tunnel geometry**.
- **Authored Corner Drift (4/5 clean):** `T5_HAIRPIN` (FLAT, R=1983.9 m).

### `us-2012` — Circuit of the Americas (Austin, United States) · Severity: **P2**

- **Version / Silhouette:** Current GP (20 turns) — Authentic COTA layout.
- **Active Defect Codes (1):** `P2_AUTHORED_CORNER_DRIFT`.
- **Centreline & Alignment:** `170` pts (`32.5 m/pt`), raw `5.52 km` → runtime `5.498 km` (`scale=0.9988`), seam gap `4.85 m`, S/F bearing `128.1°`, centroid offset `169.3 m`, bbox `1828.6×1040.9 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `15.76 m` (`15.2–17.4 m`, archetype `technical_parkland`), kerbs [bevelled, combo, negative_exit, none, painted, positive_apex, sausage], runoff `2.62–8 m` [asphalt, gravel], barriers [armco, tecpro] (min clearance `1.12 m`).
- **Elevation & Banking:** Raw `154.3..168.5 m` (`Δ14.1 m`, official `41 m`), `elevScale=1`, runtime `Δ14.1 m`, peak grade `14.7%` at `t=0.916`. Sample bank `5.39°` vs design `0.92°` — Natural rolling camber.
- **Pit / Overpass / Tunnel:** Pit `authored` (right, 5 nodes, S=`5014.2→318.9 m`). XZ crossings: `0`, `bridgeMask`: `0` samples. Tunnel: none expected.
- **Authored Corner Drift (3/6 clean):** `T3_6_ESSES` (DIR_FLIP, spec=R vs real=L @t=0.254); `T12_HAIRPIN` (FLAT, R=3168.8 m); `T16_18_CAROUSEL` (DIR_FLIP, spec=R vs real=L @t=0.722).

### `mx-1962` — Hermanos Rodríguez (Mexico City, Mexico) · Severity: **P1**

- **Version / Silhouette:** Current GP with Estadio GNP Seguros (17 turns) — Authentic Hermanos Rodríguez layout.
- **Active Defect Codes (2):** `P1_DERIVED_CURVATURE_SIGN_INVERTED`, `P2_FALLBACK_PIT_LANE`.
- **Centreline & Alignment:** `100` pts (`43 m/pt`), raw `4.302 km` → runtime `4.289 km` (`scale=1.0004`), seam gap `4.84 m`, S/F bearing `98.1°`, centroid offset `156.3 m`, bbox `1445.4×1035.9 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `14.68 m` (`14.3–15.8 m`, archetype `technical_parkland`), kerbs [bevelled, negative_exit, none, painted, positive_apex, sausage], runoff `2.62–7.2 m` [asphalt, gravel], barriers [armco, tecpro] (min clearance `2.62 m`).
- **Elevation & Banking:** Raw `2228.6..2232.8 m` (`Δ4.3 m`, official `5 m`), `elevScale=1`, runtime `Δ4.2 m`, peak grade `2.7%` at `t=0.895`. Sample bank `5.44°` vs design `0.69°` — Flat high-altitude parkland.
- **Pit / Overpass / Tunnel:** Pit `fallback` (left, 5 nodes, S=`4009.8→193 m`). XZ crossings: `0`, `bridgeMask`: `0` samples. Tunnel: none expected.
- **Derived Curvature Bug:** Uses `derived-curvature` design — **all inside/outside kerbs, gravel traps, and racing-line apex offsets are inverted** due to `TrackDesign.ts:207–208`.

### `az-2016` — Baku City Circuit (Baku, Azerbaijan) · Severity: **P0**

- **Version / Silhouette:** Current GP (20 turns) — Authentic Baku layout (opposing straight clips at 10.3 m).
- **Active Defect Codes (3):** `P0_CARRIAGEWAY_OVERLAP`, `P2_AUTHORED_CORNER_DRIFT`, `P2_SPARSE_SPLINE`.
- **Centreline & Alignment:** `85` pts (`70.4 m/pt`), raw `5.986 km` → runtime `5.958 km` (`scale=1.0028`), seam gap `5.78 m`, S/F bearing `67.1°`, centroid offset `105.6 m`, bbox `2062.6×1505.7 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `12.58 m` (`9.7–13.5 m`, archetype `street_circuit`), kerbs [bevelled, none, painted, positive_apex, sausage], runoff `1.97–6.2 m` [street_apron], barriers [concrete_wall, tecpro] (min clearance `1.1 m`).
- **Elevation & Banking:** Raw `-22.2..5.2 m` (`Δ27.4 m`, official `27 m`), `elevScale=1`, runtime `Δ27.4 m`, peak grade `10.7%` at `t=0.661`. Sample bank `2.6°` vs design `0.92°` — Flat street crown; uphill castle climb.
- **Pit / Overpass / Tunnel:** Pit `authored` (left, 5 nodes, S=`5433.3→345.5 m`). XZ crossings: `0`, `bridgeMask`: `0` samples. Tunnel: none expected.
- **Close Pass Alert:** `t=0.35` vs `t=0.81` are **`10.3 m`** apart (`ΔY=0.7 m`, road width avg `12.4 m`) — **OVERLAPS / CLIPS CARRIAGEWAY**.
- **Authored Corner Drift (3/5 clean):** `T3_NINETY` (FLAT, R=1663.4 m); `T16_STRAIGHT_ENTRY` (DIR_FLIP, spec=L vs real=R @t=0.761).

### `sa-2021` — Jeddah Corniche (Jeddah, Saudi Arabia) · Severity: **P1**

- **Version / Silhouette:** Current GP (27 turns) — Authentic Corniche ribbon.
- **Active Defect Codes (3):** `P1_DERIVED_CURVATURE_SIGN_INVERTED`, `P2_CENTROID_OFFSET_HIGH`, `P2_FALLBACK_PIT_LANE`.
- **Centreline & Alignment:** `151` pts (`41 m/pt`), raw `6.196 km` → runtime `6.14 km` (`scale=0.9964`), seam gap `7.48 m`, S/F bearing `341.2°`, centroid offset `782.8 m`, bbox `588.6×2735.1 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `14.77 m` (`14.3–15.8 m`, archetype `desert_modern`), kerbs [bevelled, negative_exit, none, painted, positive_apex, sausage], runoff `2.62–7.2 m` [asphalt, gravel], barriers [armco, tecpro] (min clearance `2.62 m`).
- **Elevation & Banking:** Raw `1.4..3.6 m` (`Δ2.1 m`, official `4 m`), `elevScale=1`, runtime `Δ2.1 m`, peak grade `1.3%` at `t=0.073`. Sample bank `5.44°` vs design `0.69°` — 12° banked Turn 13 hairpin missing.
- **Pit / Overpass / Tunnel:** Pit `fallback` (left, 5 nodes, S=`5741.2→276.3 m`). XZ crossings: `0`, `bridgeMask`: `0` samples. Tunnel: none expected.
- **Derived Curvature Bug:** Uses `derived-curvature` design — **all inside/outside kerbs, gravel traps, and racing-line apex offsets are inverted** due to `TrackDesign.ts:207–208`.

### `qa-2004` — Lusail (Lusail, Qatar) · Severity: **P1**

- **Version / Silhouette:** Current GP (16 turns) — Authentic Lusail layout.
- **Active Defect Codes (3):** `P1_DERIVED_CURVATURE_SIGN_INVERTED`, `P2_SPARSE_SPLINE`, `P2_FALLBACK_PIT_LANE`.
- **Centreline & Alignment:** `106` pts (`51.1 m/pt`), raw `5.421 km` → runtime `5.391 km` (`scale=0.9997`), seam gap `4.35 m`, S/F bearing `331°`, centroid offset `199.2 m`, bbox `1253.1×1468.4 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `14.77 m` (`14.3–15.8 m`, archetype `desert_modern`), kerbs [bevelled, negative_exit, none, painted, positive_apex, sausage], runoff `2.62–7.2 m` [asphalt, gravel], barriers [armco, tecpro] (min clearance `2.62 m`).
- **Elevation & Banking:** Raw `10.3..14.1 m` (`Δ3.8 m`, official `6 m`), `elevScale=1`, runtime `Δ3.8 m`, peak grade `1.8%` at `t=0.354`. Sample bank `5.44°` vs design `0.69°` — Standard flat desert camber.
- **Pit / Overpass / Tunnel:** Pit `fallback` (right, 5 nodes, S=`5040.2→242.6 m`). XZ crossings: `0`, `bridgeMask`: `0` samples. Tunnel: none expected.
- **Derived Curvature Bug:** Uses `derived-curvature` design — **all inside/outside kerbs, gravel traps, and racing-line apex offsets are inverted** due to `TrackDesign.ts:207–208`.

### `nl-1948` — Zandvoort (Zandvoort, Netherlands) · Severity: **P1**

- **Version / Silhouette:** 2020+ banked GP (14 turns) — Authentic Zandvoort dune loop.
- **Active Defect Codes (3):** `P2_AUTHORED_CORNER_DRIFT`, `P2_CENTROID_OFFSET_HIGH`, `P1_REAL_BANKING_MISSING`.
- **Centreline & Alignment:** `118` pts (`36.1 m/pt`), raw `4.255 km` → runtime `4.227 km` (`scale=1.0008`), seam gap `5.51 m`, S/F bearing `22.7°`, centroid offset `341.6 m`, bbox `973.6×824 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `14.04 m` (`13.7–15.8 m`, archetype `technical_parkland`), kerbs [bevelled, combo, negative_exit, none, painted, positive_apex, sausage], runoff `2.62–7.2 m` [asphalt, gravel], barriers [armco, safer, tecpro] (min clearance `1.87 m`).
- **Elevation & Banking:** Raw `3.8..9.2 m` (`Δ5.4 m`, official `18 m`), `elevScale=1`, runtime `Δ5.4 m`, peak grade `2.9%` at `t=0.116`. Sample bank `5.44°` vs design `0.92°` — CRITICAL: 18° Hugenholtzbocht & 18–19° Arie Luyendykbocht missing (capped at 5.44°).
- **Pit / Overpass / Tunnel:** Pit `authored` (right, 5 nodes, S=`3855.3→245.2 m`). XZ crossings: `0`, `bridgeMask`: `0` samples. Tunnel: none expected.
- **Authored Corner Drift (5/6 clean):** `T11_12_CHICANE` (DIR_FLIP, spec=L vs real=R @t=0.744).

### `us-2022` — Miami (Miami, United States) · Severity: **P1**

- **Version / Silhouette:** Current GP (19 turns) — Authentic Hard Rock Stadium loop.
- **Active Defect Codes (3):** `P1_DERIVED_CURVATURE_SIGN_INVERTED`, `P2_SPARSE_SPLINE`, `P2_FALLBACK_PIT_LANE`.
- **Centreline & Alignment:** `102` pts (`53.1 m/pt`), raw `5.415 km` → runtime `5.367 km` (`scale=0.9994`), seam gap `5.27 m`, S/F bearing `121.7°`, centroid offset `131.8 m`, bbox `1498×590.3 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `14.76 m` (`14.3–15.8 m`, archetype `technical_parkland`), kerbs [bevelled, negative_exit, none, painted, positive_apex, sausage], runoff `2.62–7.2 m` [asphalt, gravel], barriers [armco, tecpro] (min clearance `2.62 m`).
- **Elevation & Banking:** Raw `0.3..3.1 m` (`Δ2.8 m`, official `4 m`), `elevScale=1`, runtime `Δ2.8 m`, peak grade `0.7%` at `t=0.554`. Sample bank `5.44°` vs design `0.69°` — Flat parking-lot street crown.
- **Pit / Overpass / Tunnel:** Pit `fallback` (right, 5 nodes, S=`5017.7→241.5 m`). XZ crossings: `0`, `bridgeMask`: `0` samples. Tunnel: none expected.
- **Derived Curvature Bug:** Uses `derived-curvature` design — **all inside/outside kerbs, gravel traps, and racing-line apex offsets are inverted** due to `TrackDesign.ts:207–208`.

### `us-2023` — Las Vegas Strip (Las Vegas, United States) · Severity: **P0**

- **Version / Silhouette:** Current GP (17 turns) — Authentic Las Vegas Strip loop.
- **Active Defect Codes (4):** `P0_ELEVATION_SQUASHED`, `P1_DERIVED_CURVATURE_SIGN_INVERTED`, `P2_SPARSE_SPLINE`, `P2_FALLBACK_PIT_LANE`.
- **Centreline & Alignment:** `99` pts (`62.8 m/pt`), raw `6.221 km` → runtime `6.165 km` (`scale=0.9968`), seam gap `4.77 m`, S/F bearing `41.8°`, centroid offset `208.9 m`, bbox `1173.2×1942.6 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `11.95 m` (`11.8–12.5 m`, archetype `street_circuit`), kerbs [bevelled, none, painted, positive_apex, sausage], runoff `1.97–2.4 m` [street_apron], barriers [concrete_wall, tecpro] (min clearance `1.97 m`).
- **Elevation & Banking:** Raw `629.1..646.9 m` (`Δ17.8 m`, official `8 m`), `elevScale=0.4499`, runtime `Δ8 m`, peak grade `3.4%` at `t=0.96`. Sample bank `5.44°` vs design `0.69°` — Flat urban boulevard camber.
- **Pit / Overpass / Tunnel:** Pit `fallback` (left, 5 nodes, S=`5764.7→277.4 m`). XZ crossings: `0`, `bridgeMask`: `0` samples. Tunnel: none expected.
- **Derived Curvature Bug:** Uses `derived-curvature` design — **all inside/outside kerbs, gravel traps, and racing-line apex offsets are inverted** due to `TrackDesign.ts:207–208`.

### `es-2026` — Madring (Madrid, Spain) · Severity: **P1**

- **Version / Silhouette:** 2026 Madring official design (22 turns) — Authentic Madring IFEMA/Valdebebas shape.
- **Active Defect Codes (6):** `P1_DERIVED_CURVATURE_SIGN_INVERTED`, `P1_FALSE_BRIDGE_MASK`, `P1_MISSING_TUNNEL_GEOM`, `P2_META_LENGTH_DRIFT`, `P1_REAL_BANKING_MISSING`, `P2_FALLBACK_PIT_LANE`.
- **Centreline & Alignment:** `115` pts (`47.2 m/pt`), raw `5.43 km` → runtime `5.406 km` (`scale=1.008`), seam gap `4.31 m`, S/F bearing `260°`, centroid offset `238.2 m`, bbox `1140.5×1824.5 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `14.86 m` (`14.3–15.8 m`, archetype `technical_parkland`), kerbs [bevelled, negative_exit, none, painted, positive_apex, sausage], runoff `2.62–7.2 m` [asphalt, gravel], barriers [armco, tecpro] (min clearance `2.62 m`).
- **Elevation & Banking:** Raw `674.2..694.3 m` (`Δ20.1 m`, official `16 m`), `elevScale=1`, runtime `Δ20.1 m`, peak grade `10.8%` at `t=0.239`. Sample bank `5.44°` vs design `0.69°` — CRITICAL: ~13.5° La Monumental banking missing (capped at 5.44°).
- **Pit / Overpass / Tunnel:** Pit `fallback` (right, 5 nodes, S=`5054.7→243.3 m`). XZ crossings: `0`, `bridgeMask`: `15` samples **(false positive)**. Tunnel: **MISSING real tunnel geometry**.
- **Derived Curvature Bug:** Uses `derived-curvature` design — **all inside/outside kerbs, gravel traps, and racing-line apex offsets are inverted** due to `TrackDesign.ts:207–208`.

### `lc-rise` — RISE Motordrome (Bugesera, Rwanda) · Severity: **P1**

- **Version / Silhouette:** Preserved RISE Motordrome game layout — Authentic preserved game layout.
- **Active Defect Codes (3):** `P1_DERIVED_CURVATURE_SIGN_INVERTED`, `P1_FALSE_BRIDGE_MASK`, `P2_FALLBACK_PIT_LANE`.
- **Centreline & Alignment:** `180` pts (`32.7 m/pt`), raw `5.878 km` → runtime `5.841 km` (`scale=1.0029`), seam gap `5.71 m`, S/F bearing `282.8°`, centroid offset `125.9 m`, bbox `1774×1053.8 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `14.77 m` (`14.3–15.8 m`, archetype `technical_parkland`), kerbs [bevelled, negative_exit, none, painted, positive_apex, sausage], runoff `2.62–7.2 m` [asphalt, gravel], barriers [armco, tecpro] (min clearance `2.62 m`).
- **Elevation & Banking:** Raw `8.4..85.9 m` (`Δ77.5 m`, official `78 m`), `elevScale=1`, runtime `Δ77.2 m`, peak grade `17.4%` at `t=0.938`. Sample bank `5.44°` vs design `0.69°` — Game-authored / procedural banking (no real layout).
- **Pit / Overpass / Tunnel:** Pit `fallback` (left, 5 nodes, S=`5461.2→262.8 m`). XZ crossings: `0`, `bridgeMask`: `2` samples **(false positive)**. Tunnel: none expected.
- **Derived Curvature Bug:** Uses `derived-curvature` design — **all inside/outside kerbs, gravel traps, and racing-line apex offsets are inverted** due to `TrackDesign.ts:207–208`.

### `us-watkins` — Watkins Glen International (Watkins Glen, United States) · Severity: **P1**

- **Version / Silhouette:** Full Grand Prix Boot (11 turns) — Authentic Watkins Glen Boot silhouette.
- **Active Defect Codes (3):** `P1_DERIVED_CURVATURE_SIGN_INVERTED`, `P2_META_LENGTH_DRIFT`, `P2_FALLBACK_PIT_LANE`.
- **Centreline & Alignment:** `180` pts (`30.4 m/pt`), raw `5.473 km` → runtime `5.397 km` (`scale=0.9921`), seam gap `5.28 m`, S/F bearing `4.9°`, centroid offset `68.7 m`, bbox `701.2×1745.8 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `14.77 m` (`14.3–15.8 m`, archetype `technical_parkland`), kerbs [bevelled, negative_exit, none, painted, positive_apex, sausage], runoff `2.62–7.2 m` [asphalt, gravel], barriers [armco, tecpro] (min clearance `2.62 m`).
- **Elevation & Banking:** Raw `5..49.5 m` (`Δ44.5 m`, official `42 m`), `elevScale=1`, runtime `Δ44.4 m`, peak grade `10.4%` at `t=0.159`. Sample bank `5.44°` vs design `0.69°` — Mild Finger Lakes cambers.
- **Pit / Overpass / Tunnel:** Pit `fallback` (right, 5 nodes, S=`5046.1→242.9 m`). XZ crossings: `0`, `bridgeMask`: `0` samples. Tunnel: none expected.
- **Derived Curvature Bug:** Uses `derived-curvature` design — **all inside/outside kerbs, gravel traps, and racing-line apex offsets are inverted** due to `TrackDesign.ts:207–208`.

### `de-norisring` — Norisring (Nuremberg, Germany) · Severity: **P1**

- **Version / Silhouette:** DTM / Street configuration (4–8 segments) — Authentic Dutzendteich street rectangle (stretched +7.3%).
- **Active Defect Codes (3):** `P1_DERIVED_CURVATURE_SIGN_INVERTED`, `P2_TIGHT_RADIUS`, `P2_FALLBACK_PIT_LANE`.
- **Centreline & Alignment:** `80` pts (`26.8 m/pt`), raw `2.144 km` → runtime `2.264 km` (`scale=1.0726`), seam gap `2.21 m`, S/F bearing `90.4°`, centroid offset `17.4 m`, bbox `1050.6×213.3 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `14.65 m` (`14.3–15.8 m`, archetype `technical_parkland`), kerbs [bevelled, negative_exit, none, painted, positive_apex, sausage], runoff `2.62–7.2 m` [asphalt, gravel], barriers [armco, tecpro] (min clearance `2.62 m`).
- **Elevation & Banking:** Raw `5..5.5 m` (`Δ0.5 m`, official `8 m`), `elevScale=1`, runtime `Δ0.5 m`, peak grade `0.6%` at `t=0.07`. Sample bank `5.44°` vs design `0.69°` — Flat urban street road.
- **Pit / Overpass / Tunnel:** Pit `fallback` (left, 5 nodes, S=`2116.9→101.9 m`). XZ crossings: `0`, `bridgeMask`: `0` samples. Tunnel: none expected.
- **Close Pass Alert:** `t=0.058` vs `t=0.392` are **`22.1 m`** apart (`ΔY=0 m`, road width avg `14.7 m`) — tight clearance.
- **Derived Curvature Bug:** Uses `derived-curvature` design — **all inside/outside kerbs, gravel traps, and racing-line apex offsets are inverted** due to `TrackDesign.ts:207–208`.
- **Validator Warnings:** `TIGHT_RADIUS`.

### `us-roadamerica` — Road America (Elkhart Lake, United States) · Severity: **P1**

- **Version / Silhouette:** Full Road Course (14 turns) — Authentic Elkhart Lake silhouette.
- **Active Defect Codes (2):** `P1_DERIVED_CURVATURE_SIGN_INVERTED`, `P2_FALLBACK_PIT_LANE`.
- **Centreline & Alignment:** `180` pts (`35.8 m/pt`), raw `6.448 km` → runtime `6.473 km` (`scale=1.0104`), seam gap `6.35 m`, S/F bearing `180.4°`, centroid offset `82.1 m`, bbox `1074.4×1536.6 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `14.64 m` (`14.3–15.8 m`, archetype `technical_parkland`), kerbs [bevelled, negative_exit, none, painted, positive_apex, sausage], runoff `2.62–7.2 m` [asphalt, gravel], barriers [armco, tecpro] (min clearance `2.62 m`).
- **Elevation & Banking:** Raw `5..58.6 m` (`Δ53.6 m`, official `53 m`), `elevScale=1`, runtime `Δ53.6 m`, peak grade `11.6%` at `t=0.946`. Sample bank `5.44°` vs design `0.69°` — Natural moraine cambers.
- **Pit / Overpass / Tunnel:** Pit `fallback` (left, 5 nodes, S=`6052.3→291.3 m`). XZ crossings: `0`, `bridgeMask`: `0` samples. Tunnel: none expected.
- **Derived Curvature Bug:** Uses `derived-curvature` design — **all inside/outside kerbs, gravel traps, and racing-line apex offsets are inverted** due to `TrackDesign.ts:207–208`.

### `es-valencia` — Valencia Ricardo Tormo (Cheste, Spain) · Severity: **P0**

- **Version / Silhouette:** Circuit Ricardo Tormo GP (14 turns) — CRITICAL: WRONG/MANGLED SPLINE (5.372 km raw vs 4.005 km, 27 corners, 0 m flat, reversed).
- **Active Defect Codes (5):** `P0_WRONG_SPLINE_SCALE`, `P0_FLAT_ELEVATION`, `P1_DERIVED_CURVATURE_SIGN_INVERTED`, `P1_RAW_WINDING_REVERSED`, `P2_FALLBACK_PIT_LANE`.
- **Centreline & Alignment:** `180` pts (`29.8 m/pt`), raw `5.372 km` → runtime `3.948 km` (`scale=0.7456`), seam gap `4.03 m`, S/F bearing `152.6°`, centroid offset `16.7 m`, bbox `1413.4×674.8 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `14.86 m` (`14.3–15.8 m`, archetype `technical_parkland`), kerbs [bevelled, negative_exit, none, painted, positive_apex, sausage], runoff `2.62–7.2 m` [asphalt, gravel], barriers [armco, tecpro] (min clearance `2.62 m`).
- **Elevation & Banking:** Raw `5..5 m` (`Δ0 m`, official `24 m`), `elevScale=1`, runtime `Δ0 m`, peak grade `0%` at `t=0`. Sample bank `5.44°` vs design `0.69°` — Mild stadium bowl cambers.
- **Pit / Overpass / Tunnel:** Pit `fallback` (right, 5 nodes, S=`3691.7→177.7 m`). XZ crossings: `0`, `bridgeMask`: `0` samples. Tunnel: none expected.
- **Derived Curvature Bug:** Uses `derived-curvature` design — **all inside/outside kerbs, gravel traps, and racing-line apex offsets are inverted** due to `TrackDesign.ts:207–208`.

### `fr-lemans82` — Circuit de la Sarthe '82 (Le Mans, France) · Severity: **P1**

- **Version / Silhouette:** 1982 historical (no Mulsanne chicanes) — Authentic 1982 unbroken Mulsanne silhouette (sparse 75.8 m/pt).
- **Active Defect Codes (4):** `P1_DERIVED_CURVATURE_SIGN_INVERTED`, `P2_META_LENGTH_DRIFT`, `P2_SPARSE_SPLINE`, `P2_FALLBACK_PIT_LANE`.
- **Centreline & Alignment:** `180` pts (`75.8 m/pt`), raw `13.641 km` → runtime `13.5 km` (`scale=0.997`), seam gap `13.48 m`, S/F bearing `358.9°`, centroid offset `142.7 m`, bbox `2748.2×5406.4 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `14.45 m` (`14.3–15.8 m`, archetype `technical_parkland`), kerbs [bevelled, negative_exit, none, painted, positive_apex, sausage], runoff `2.62–7.2 m` [asphalt, gravel], barriers [armco, tecpro] (min clearance `2.62 m`).
- **Elevation & Banking:** Raw `5..43.1 m` (`Δ38.1 m`, official `36 m`), `elevScale=1`, runtime `Δ37.6 m`, peak grade `6.3%` at `t=0.088`. Sample bank `5.23°` vs design `0.69°` — Crown public highway roads.
- **Pit / Overpass / Tunnel:** Pit `fallback` (right, 5 nodes, S=`12622.7→607.5 m`). XZ crossings: `0`, `bridgeMask`: `0` samples. Tunnel: none expected.
- **Derived Curvature Bug:** Uses `derived-curvature` design — **all inside/outside kerbs, gravel traps, and racing-line apex offsets are inverted** due to `TrackDesign.ts:207–208`.

### `gb-goodwood` — Goodwood Circuit (Chichester, United Kingdom) · Severity: **P0**

- **Version / Silhouette:** 1948–66 historic airfield (with 1952 Chicane) — CRITICAL: WRONG/MANGLED SPLINE (4.908 km raw vs 3.809 km, 406x1488 m skinny, 98.5 m hill).
- **Active Defect Codes (5):** `P0_WRONG_SPLINE_SCALE`, `P0_ELEVATION_SQUASHED`, `P1_DERIVED_CURVATURE_SIGN_INVERTED`, `P2_SPAWN_BLOCKED`, `P2_FALLBACK_PIT_LANE`.
- **Centreline & Alignment:** `164` pts (`29.9 m/pt`), raw `4.908 km` → runtime `3.78 km` (`scale=0.776`), seam gap `3.68 m`, S/F bearing `278.6°`, centroid offset `100.9 m`, bbox `406.4×1488.4 m`.
- **Width / Kerbs / Runoff / Barriers:** Avg `14.75 m` (`14.3–15.8 m`, archetype `technical_parkland`), kerbs [bevelled, negative_exit, none, painted, positive_apex, sausage], runoff `2.62–7.2 m` [asphalt, gravel], barriers [armco, tecpro] (min clearance `2.62 m`).
- **Elevation & Banking:** Raw `5..103.5 m` (`Δ98.5 m`, official `12 m`), `elevScale=0.1219`, runtime `Δ12 m`, peak grade `1.7%` at `t=0.296`. Sample bank `5.44°` vs design `0.69°` — Flat WW2 perimeter airfield track.
- **Pit / Overpass / Tunnel:** Pit `fallback` (right, 5 nodes, S=`3533.9→170.1 m`). XZ crossings: `0`, `bridgeMask`: `0` samples. Tunnel: none expected.
- **Derived Curvature Bug:** Uses `derived-curvature` design — **all inside/outside kerbs, gravel traps, and racing-line apex offsets are inverted** due to `TrackDesign.ts:207–208`.
- **Validator Warnings:** `SPAWN_BLOCKED`.

---

## Prioritized Remediation Queue (Feeding Sections 6–12)

1. **Fix `TrackDesign.ts:207–208, 353` curvature sign** — immediately fixes inverted kerbs, gravel traps, bollards, and apex lines on all 18 derived-curvature circuits.
2. **Replace `public/tracks/es-valencia.json` and `public/tracks/gb-goodwood.json`** — restore real 4.005 km Ricardo Tormo & 3.809 km flat RAF Westhampnett Goodwood splines (and eliminate the 98.5 m phantom hill and 25% length squash).
3. **Resolve `az-2016` overlapping opposing straight** (`10.3 m` center-to-center vs `12.4 m` width at `t=0.350/0.810`) by tightening urban Neftchilar Avenue carriageway/median widths or adjusting the spline.
4. **Replace `trackMeshBuilder.ts:734–756` 68 m `bridgeMask` heuristic** with true overpass crossing detection so `mc-1929` (393 hits), `br-1940` (103), `at-1969` (49), and `jp-1962` (86) stop collapsing terrain under real hillsides.
5. **Unify banking (`TrackWorker.ts` + `TrackDesign.ts`)** — remove fake street-circuit banking, sync visual `camberRad` with `TrackSample.right.y`, and model real steep banking for `nl-1948` (18–19°), `es-2026` (~13.5°), and `sa-2021` (12°).
6. **Fix elevation spikes & silent squashing** — clean DEM spikes on `at-1969` (36.0% grade at `t=0.293`), `mc-1929` (25.0% at `t=0.444`), and fix `ca-1978` / `us-2023` / `gb-goodwood` baking so `elevScale === 1.0`.
7. **Build/upgrade tunnels & overpass clearance** — lower `jp-1962` bridge clearance from 22.5 m to ~7 m, expand/curve `mc-1929` tunnel from 212 m box to ~330 m concrete Riviera arch, and add `ae-2009` pit-exit + `es-2026` motorway tunnels.
8. **Re-align authored corner windows & add real-world Critic checks** — fix all 13 drifted authored blueprints (starting with `sg-2008`, `br-1940`, `mc-1929`, `at-1969`), remove dead IDs `bh-2004`/`qa-2021`, and extend `auditTrackDesign()` to catch scale, winding, overlap, and curvature-sign defects.

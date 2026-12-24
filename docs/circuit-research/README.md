# JACK F1 — 32-Circuit Environmental Research Dossier Index

> **Project Phase:** Section 2 (Individual Circuit Research) & Section 4 (Research Dossier)  
> **Scope:** Exactly **32 circuits** (`25` Grand Prix + `7` LibreCorsa). The 5 `custom-*` circuits (`custom-skyhelix`, `custom-caldera`, `custom-abyss`, `custom-glacier`, `custom-mobius`) are outside this scope.  
> **Layer Policy:** Research and dossiers govern **Layers B & C** only. No Layer A (`public/tracks/<id>.json`), physics, or gameplay code was altered during Section 2.

---

## 1. Honest Research & Media Verification Disclosure

Per **Sections 2.1, 2.3, 4.1(10), 4.2, and 18** of the project specification:

1. **No fabricated duration or fake media claims:** This research was executed in a text-only automated engineering session via structured `search_web` queries and direct repository inspection — **not** 640 wall-clock minutes of human browsing.
2. **Image / Video Inspection Limitation:** Direct pixel inspection of aerial/satellite photos, drone footage, onboard videos, and archival race film is **not available** in this environment. Every single dossier (`docs/circuit-research/<id>.md`) explicitly logs `0 image pixels inspected / 0 video frames watched` under Sections 7 & 10 so later visual passes can perform real screenshot/onboard cross-checks.
3. **Citation Integrity:** Only domains and links genuinely returned by `search_web` during this session are recorded; no URLs were invented. Where earlier search redirect tokens were summarized across compaction or omitted to avoid base64 transcription typos, verified source domains are recorded transparently.
4. **Source Quality Priority:** Official circuit sites, Formula 1 / FIA notes, municipal/ecological datasets (e.g., `landsrl.com` for Parco di Monza flora, `madrid.es`/`valdebebas.es` for Valdebebas native flora, `goodwood.com`/`southdowns.gov.uk` for chalk downland flora, `lands.rw`/`ramsar.org`/`rema.gov.rw` for Bugesera wetlands), Wikipedia, and established motorsport references.

---

## 2. Master 32-Circuit Inventory & Repo Readiness Matrix

Legend: **BP** = Authored blueprint (`trackDesigns.ts` / `trackBlueprintsExtra.ts`) · **LF** = Explicit `case` in `getVenueLandformProfile()` (`terrainBuilder.ts`) · **LM** = Explicit branch in `lightsAndLandmarksBuilder.ts` · **GLB** = `public/tracks/<id>/scene.glb` present.

| # | Dossier | Circuit | Country | Config / Era Lock | Real / Repo Length | Dir | Meta Δ | Baked Elev (Δ) | Pts | BP | LF | LM | GLB |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 01 | [`au-1953.md`](./au-1953.md) | Albert Park | Australia | 2022+ 14T parkland lake | 5.278 / 5.278 km | CW | 5m | 2.7..6.9 (`4.2m`) | 145 | N | Y | Y | N |
| 02 | [`es-1991.md`](./es-1991.md) | Barcelona-Catalunya | Spain | Modern 14T (no final chicane) | 4.657 / **4.655 km** | CW | 31m | 116.3..146.9 (`30.6m`) | 149 | N | Y | N | N |
| 03 | [`ca-1978.md`](./ca-1978.md) | Gilles-Villeneuve | Canada | Modern 14T island | 4.361 / 4.361 km | CW | 4m | 5.8..15.2 (**`9.4m`**) | 101 | Y | Y | N | N |
| 04 | [`hu-1986.md`](./hu-1986.md) | Hungaroring | Hungary | 2025–26 renovated 14T | 4.381 / 4.381 km | CW | 35m | 210.1..234.3 (**`24.2m`**) | 140 | N | Y | N | N |
| 05 | [`it-1953.md`](./it-1953.md) | Imola | Italy | **2025** 19T config | 4.909 / 4.909 km | CCW | 34m | 36.4..68.7 (`32.2m`) | **83** | N | Y | N | N |
| 06 | [`br-1940.md`](./br-1940.md) | Interlagos | Brazil | Modern 15T plateau bowl | 4.309 / 4.309 km | CCW | 43m | 743.0..783.0 (`40.0m`) | 170 | Y | Y | N | N |
| 07 | [`mc-1929.md`](./mc-1929.md) | Monaco | Monaco | Modern 19T harbour/tunnel | 3.337 / 3.337 km | CW | 42m | 3.3..51.6 (**`48.3m`**) | 159 | Y | Y | N | N |
| 08 | [`it-1922.md`](./it-1922.md) | Monza | Italy | Modern 11T + 1955 oval | 5.793 / 5.793 km | CW | 21m | 181.4..197.3 (`15.8m`) | 124 | Y | Y | Y | **Y** |
| 09 | [`at-1969.md`](./at-1969.md) | **Red Bull Ring** ★ | Austria | Default startup · 10T Alpine | 4.318 / 4.318 km | CW | 65m | 684.5..743.0 (`58.5m`) | **80** | Y | Y | Y | N |
| 10 | [`gb-1948.md`](./gb-1948.md) | Silverstone | UK | Modern Arena 18T + Wing | 5.891 / 5.891 km | CW | 15m | 145.8..154.8 (`9.0m`) | 134 | Y | Y | Y | **Y** |
| 11 | [`be-1925.md`](./be-1925.md) | Spa-Francorchamps | Belgium | Modern 19T Ardennes | 7.004 / 7.004 km | CW | 102m | 6.1..78.2 (**`72.1m`**) | 152 | Y | Y | Y | **Y** |
| 12 | [`jp-1962.md`](./jp-1962.md) | Suzuka | Japan | Figure-8 18T crossover | 5.807 / 5.807 km | Fig-8 | 40m | 2.4..30.7 (**`28.3m`**) | 171 | Y | Y | Y | N |
| 13 | [`bh-2002.md`](./bh-2002.md) | Bahrain | Bahrain | Modern 15T night desert | 5.412 / 5.412 km | CW | 18m | 9.1..24.5 (`15.5m`) | 93 | Y | Y | Y | N |
| 14 | [`cn-2004.md`](./cn-2004.md) | Shanghai | China | Modern 16T “上” spiral | 5.451 / 5.451 km | CW | 9m | 3.1..9.3 (`6.2m`) | 140 | N | Y | N | N |
| 15 | [`sg-2008.md`](./sg-2008.md) | Marina Bay | Singapore | **2026** 19T (no Float Plat.) | **4.927** / 4.940 km | CCW | 7m | 5.6..14.8 (`9.2m`) | 115 | Y | Y | Y | N |
| 16 | [`ae-2009.md`](./ae-2009.md) | Yas Marina | UAE | Post-2021 16T marina/hotel | 5.281 / 5.281 km | CCW | 10m | 2.6..12.4 (`9.8m`) | 132 | Y | Y | Y | N |
| 17 | [`us-2012.md`](./us-2012.md) | COTA | USA | Modern 20T hill-country | 5.513 / 5.513 km | CCW | 41m | 154.3..168.5 (**`14.1m`**) | 170 | Y | Y | Y | N |
| 18 | [`mx-1962.md`](./mx-1962.md) | Hermanos Rodríguez | Mexico | 17T + Estadio GNP Seguros | 4.304 / 4.304 km | CW | 5m | 2228.6..2232.8 (`4.3m`) | 100 | N | Y | N | N |
| 19 | [`az-2016.md`](./az-2016.md) | Baku City Circuit | Azerbaijan | 20T Old City + Caspian | 6.003 / 6.003 km | CCW | 27m | -22.2..5.2 (`27.4m`) | **85** | Y | Y | Y | N |
| 20 | [`sa-2021.md`](./sa-2021.md) | Jeddah Corniche | Saudi Arabia | 27T Red Sea night street | 6.174 / 6.174 km | CCW | 4m | 1.4..3.5 (`2.1m`) | 151 | N | Y | Y | N |
| 21 | [`qa-2004.md`](./qa-2004.md) | Lusail | Qatar | 16T flat night + 402m pits | 5.419 / 5.419 km | CW | 6m | 10.3..14.1 (`3.8m`) | 106 | N | Y | N | N |
| 22 | [`nl-1948.md`](./nl-1948.md) | Zandvoort | Netherlands | 14T **18° banked** dunes | 4.259 / 4.259 km | CW | 18m | 3.8..9.2 (**`5.4m`**) | 118 | Y | Y | N | N |
| 23 | [`us-2022.md`](./us-2022.md) | Miami | USA | 19T Stadium + faux marina | 5.412 / 5.412 km | CCW | 4m | 0.3..3.1 (`2.8m`) | 102 | N | Y | N | N |
| 24 | [`us-2023.md`](./us-2023.md) | Las Vegas Strip | USA | 17T cold neon night Strip | 6.201 / 6.201 km | CCW | 8m | 629.1..646.9 (**`17.8m`**) | 99 | N | Y | N | N |
| 25 | [`es-2026.md`](./es-2026.md) | Madring | Spain | **2026** 22T IFEMA/Valdebebas | **5.414** / 5.474 km | CW | 16m | 674.2..694.3 (`20.1m`) | 115 | N | Y | N | N |
| 26 | [`lc-rise.md`](./lc-rise.md) | RISE Motordrome | Rwanda | **Game layout** · Bugesera world | 5.895 km (game) | CCW | 78m | 8.4..85.9 (`77.5m`) | 180 | N | **N** | N | N |
| 27 | [`us-watkins.md`](./us-watkins.md) | Watkins Glen | USA | Full 11T Boot · blue Armco | 5.42 / 5.43 km | CW | 42m | 5.0..49.5 (`44.5m`) | 180 | N | **N** | N | N |
| 28 | [`de-norisring.md`](./de-norisring.md) | Norisring | Germany | 8T DTM temporary street | 2.300 / 2.300 km | CCW | 8m | 5.0..5.5 (**`0.5m`**) | **80** | N | **N** | N | N |
| 29 | [`us-roadamerica.md`](./us-roadamerica.md) | Road America | USA | 14T Kettle Moraine park | 6.515 / 6.515 km | CW | 53m | 5.0..58.6 (`53.6m`) | 180 | N | **N** | N | N |
| 30 | [`es-valencia.md`](./es-valencia.md) | Valencia Ricardo Tormo | Spain | 14T **360° stadium bowl** | 4.005 / 4.005 km | CCW | 24m | 5.0..5.0 (**`0.0m`**) | 180 | N | **N** | N | N |
| 31 | [`fr-lemans82.md`](./fr-lemans82.md) | Circuit de la Sarthe '82 | France | **1982 NO Mulsanne chicanes** | 13.626 / 13.6 km | CW | 36m | 5.0..43.1 (`38.1m`) | **180** | N | **N** | N | N |
| 32 | [`gb-goodwood.md`](./gb-goodwood.md) | Goodwood Circuit | UK | **Historic 1948–66** airfield | 3.809 / 3.809 km | CW | 12m | 5.0..103.5 (**`98.5m`**) | 164 | N | **N** | N | N |

---

## 3. Critical Repo-vs-Real-World Discrepancies Discovered

### Severe Baked Elevation Defects (`public/tracks/<id>.json`)
1. **`gb-goodwood` (CRITICAL #1):** Baked **`5.0..103.5 m` (`Δ98.5 m`)** vs flat WW2 airfield real/metadata **`~10–12 m`** (**8.2× exaggerated — steeper than Spa!**).
2. **`es-valencia` (CRITICAL #2):** Baked **`5.0..5.0 m` (`Δ0.0 m`)** — **completely flat** vs real `~12–19 m` (metadata `24 m`).
3. **`be-1925` (Spa):** Baked `Δ72.1 m` vs real/metadata **`102 m`** (**−29.9 m** Raidillon/Ardennes shortfall).
4. **`us-2012` (COTA):** Baked `Δ14.1 m` vs real/metadata **`41 m`** (**−26.9 m / −66%** Turn 1 climb shortfall!).
5. **`nl-1948` (Zandvoort):** Baked `Δ5.4 m` vs real/metadata **`18 m`** (**−12.6 m / −70%** dune rollercoaster shortfall!).
6. **`jp-1962` (Suzuka):** Baked `Δ28.3 m` vs real/metadata **`40 m`** (**−11.7 m** shortfall).
7. **`hu-1986` (Hungaroring):** Baked `Δ24.2 m` vs real `34.3 m` / metadata `35 m` (**−10.1 m** shortfall).
8. **`us-2023` (Las Vegas):** Baked `Δ17.8 m` vs real/metadata `8 m` (**+9.8 m**, >2× exaggerated).
9. **`de-norisring`:** Baked `Δ0.5 m` vs metadata `8 m` (though real Norisring genuinely feels nearly flat).
10. **`mc-1929` (Monaco):** Baked `Δ48.3 m` vs real/metadata `42 m` (+6.3 m).
11. **`ca-1978` (Montreal):** Baked `Δ9.4 m` vs real/metadata `4 m` (+5.4 m, >2× exaggerated).

### Length & Coordinate-Baseline Warnings
- **Length metadata deltas:** `es-2026` (`5.474 km` repo vs **`5.414 km`** final 2026 official, `60 m`), `sg-2008` (`4.940 km` repo vs **`4.927 km`** current FIA, `13 m`), `us-watkins` (`5.43` vs `5.42 km`), `es-1991` (`4.655` vs `4.657 km`), `fr-lemans82` (`13.6` vs `13.626 km`).
- **Extreme baseline altitudes (do NOT anchor Layer C props or water to `Y = 0`!):**
  - `mx-1962`: **`2228.6..2232.8 m`**
  - `br-1940`: **`743.0..783.0 m`**
  - `at-1969`: **`684.5..743.0 m`**
  - `es-2026`: **`674.2..694.3 m`**
  - `us-2023`: **`629.1..646.9 m`**
  - `az-2016`: **`-22.2..5.2 m` (sub-sea-level Caspian Sea!)**
- **Sparse spline sampling:** `fr-lemans82` (`180` pts over `13.6 km` ≈ **75.5 m/pt**), `at-1969` (`80` pts), `de-norisring` (`80` pts), `it-1953` (`83` pts), `az-2016` (`85` pts).

### Missing Coverage & Shared Landmark Branch Risks
- **Missing explicit landform profiles (`LF: N` — 7/32):** All 7 LibreCorsa tracks (`lc-rise`, `us-watkins`, `de-norisring`, `us-roadamerica`, `es-valencia`, `fr-lemans82`, `gb-goodwood`).
- **Missing authored blueprints (`BP: N` — 18/32):** `au-1953`, `es-1991`, `hu-1986`, `it-1953`, `cn-2004`, `mx-1962`, `sa-2021`, `qa-2004`, `us-2022`, `us-2023`, `es-2026`, plus all 7 LibreCorsa circuits.
- **Missing bespoke landmark branches (`LM: N` — 20/32):** Only **12/32** circuits have explicit `lightsAndLandmarksBuilder.ts` checks (`au-1953`, `it-1922`, `at-1969`, `gb-1948`, `be-1925`, `jp-1962`, `bh-2002`, `sg-2008`, `ae-2009`, `us-2012`, `az-2016`, `sa-2021`).
- **Shared landmark `if` branches needing decoupling:**
  - `jp-1962 || sg-2008` (`lightsAndLandmarksBuilder.ts:164`)
  - `us-2012 || bh-2002 || au-1953` (`lightsAndLandmarksBuilder.ts:227`)
  - `ae-2009 || sa-2021` (`lightsAndLandmarksBuilder.ts:277`)
- **Flagship GLB audit needed (3/32):** `be-1925`, `gb-1948`, `it-1922` already contain `public/tracks/<id>/scene.glb`.

---

## 4. Cross-Circuit Identity Separation Guide (Anti-Generic Checklist)

| Confusable Pair / Group | Mandatory Distinct Identity |
|---|---|
| `bh-2002` vs `qa-2004` | **Bahrain:** rolling ochre dunes + Sakhir Tower + white Arabian tent roofs + red/white kerbs. **Lusail:** dead-flat *hamada* table-top + **bright green astroturf verge** + **402 m maroon-louver pit slab** + uniform shadow-free light grid. |
| `sg-2008` vs `us-2023` vs `ae-2009` vs `sa-2021` | **Singapore:** humid white light canyon + rain trees + Marina Bay Sands + Esplanade durian domes. **Las Vegas:** dry cold multi-hue neon + **The Sphere** + Strip resorts in true geographic order. **Yas Marina:** twilight gold-violet + **W Hotel LED gridshell bridge** + turquoise `Yas Blue` runoffs + yachts. **Jeddah:** razor-tight emerald/white coastal walls + Red Sea lagoon + **Al-Rahmah Floating Mosque**. |
| `es-1991` vs `es-2026` vs `es-valencia` | **Barcelona:** dry hillside pelouse + telemetry totem + red/yellow Catalan kerbs. **Madring:** white **IFEMA halls**, covered paddock, motorway tunnels, **13.5° *La Monumental***. **Valencia:** **continuous colorful 360° stadium bowl** + olive/citrus orchards. |
| `us-watkins` vs `us-roadamerica` | **Watkins Glen:** **powder-blue Armco** + Boot + Finger Lakes subtle early-autumn maples/hemlocks. **Road America:** **silver/white Armco** + **4 iconic sponsor crossover bridges** + tall Wisconsin pines/oaks + huge picnic lawns. |
| `gb-1948` vs `gb-goodwood` | **Silverstone:** modern **The Wing**, Arena grandstands, motorsport campus, modern red/white runoffs. **Goodwood:** **1948–66 living museum** — red-brick/timber pits, BRG/cream bunting stands, grass banks, zero modern glass palaces. |
| `fr-lemans82` vs modern Le Mans | **Strictly 1982:** **NO Mulsanne chicanes** (unbroken 6 km D338), low rustic 1982 pits, galvanized double-rail Armco, unlit night road, Sarthe pines & roadside cafés. |
| `mc-1929` vs `us-2022` | **Monaco:** genuine **Port Hercule** Mediterranean superyachts + Belle Époque Casino + Louis II Tunnel. **Miami:** land-locked parking-lot **Hard Rock Stadium** + **dry-land faux vinyl turquoise yacht deck**! |
| `lc-rise` vs generic "Africa" | Real **Bugesera, Rwanda** deep iron-oxide **red *ferralsol* soil**, *Acacia polyacantha* uplands, emerald ***papyrus* valley wetlands**, shallow Lake Rweru/Cyohoha water, sleek modern terracotta/louvered architecture — preserving the **game layout**. |

---

## 5. Section 4.3 Research Completion Gate Summary

- **Dossiers created:** `32 / 32` (`docs/circuit-research/<id>.md`)
- **Required 10-section structure (Section 4.1):** Verified programmatically across all 32 files (0 missing/empty sections, 0 broken flags, 0 stale drafting notes).
- **Grounded layout, corners, elevation, geography, vegetation/species, architecture, infrastructure, and visual identity:** `32 / 32` text-researched and repo-audited.
- **Direct visual image/video frame inspection:** `0 / 32` (text-only container constraint documented transparently in every dossier).
- **Ready to proceed to next project section (Audit / Visual Pass / Layer B & C Implementation):** **Yes**, with the caveat that aerial/onboard screenshot alignment should be performed when browser/image tools are run in later stages.

# Circuit Research Dossier — Norisring (`de-norisring`)

> **Research Status:** Grounded text & repo audit complete (visual/video frame inspection limited — see Sections 7 & 10)  
> **Layer Policy:** Preserve Layer A (`public/tracks/de-norisring.json`) authoritative geometry; upgrade Layers B & C only.

## 1. Circuit Identification

| Field | Value |
|---|---|
| **Name** | Norisring |
| **ID** | `de-norisring` |
| **Series / Category** | LibreCorsa · Street (`seasonsLabel: LibreCorsa · Street`) |
| **Country** | Germany |
| **Location** | Dutzendteich / Zeppelinfeld parklands, Nuremberg (*Nürnberg*), Bavaria (`centerLonLat`: `11.124, 49.431`) |
| **Official Length (Real)** | **2.300 km** (1.429 miles — classic post-1972 layout; *named "Noris" after Nuremberg's Latin name to distinguish from Nürburgring!*) |
| **Repo Length (`src/data/circuits.ts`)** | `2.3 km` |
| **Direction** | **Counter-clockwise** |
| **Selected Configuration** | Classic **8-turn temporary DTM urban street circuit** (largely unchanged since 1972) |
| **Historical / Current Version** | Historic **German "Monaco" temporary street circuit** running straight along public roads beside **Dutzendteich Lake** and the imposing historic limestone **Steintribüne (Zeppelintribüne)**! |
| **Repo Coverage** | `public/tracks/de-norisring.json` (`80` pts, `elevationSource: baked`) · Authored Blueprint: **No** · **Landform Profile (`terrainBuilder.ts`): NO** · Bespoke Landmark (`lightsAndLandmarksBuilder.ts`): **No** · Flagship `scene.glb`: **No** |

## 2. Layout Research

- **Track Map Notes:** Ultra-short, frenetic **2.3 km flat parkland street sprint** — **DO NOT build a generic permanent racing circuit!** Defined purely by **long flat-out public-road straights framed by massive mature park trees, concrete temporary street barriers, lakefront park edge, brutal 180° braking hairpins, and the looming monumental limestone *Steintribüne* grandstand!**
- **Corner Count:** **8 turns** (counter-clockwise).
- **Corner Sequence & Key Names:**
  - **Main Straight (*Steintribüne* Straight):** Iconic wide **public-road concrete/asphalt avenue** thundering right past the towering **historic stone *Steintribüne* (Zeppelintribüne)**!
  - **Turns 1–3 (Grundig-Kehre — Primary Overtaking Anchor!):** Signature brutal **180° tight right-hand braking hairpin** (named after Nuremberg electronics icon Grundig) where touring cars dive three-wide onto heavy concrete/kerb blocks!
  - **Turns 4–5 (Schöller-S):** Iconic fast, **razor-tight, wall-lined right-left chicane complex** threaded at high commitment millimeters from unforgiving concrete barriers (*"Wall of Nuremberg"*!).
  - **Turns 6–8 (Dutzendteich-Kehre):** Wide sweeping-to-tight **180° hairpin looping close beside Dutzendteich Lake parkland**, catapulting cars straight back onto the **Steintribüne** boulevard!
- **Straights:** Long public-avenue **Steintribüne Main Straight**, fast parallel back-park straight between Grundig & Schöller-S, short Dutzendteich acceleration run.
- **Chicanes:** **Schöller-S** (razor-tight concrete-walled chicane!).
- **Hairpins:** **Grundig-Kehre** & **Dutzendteich-Kehre** (brutal stop-start double-hairpin rhythm!).
- **Pit-Lane Configuration:** Compact **temporary urban paddock & pit lane** tucked tightly on the **Steintribüne** boulevard edge alongside temporary team tents/garages (**no colossal permanent glass F1 pit complex!**).
- **Banking:** Flat public boulevard pavement (subtle road-crown bumps & slab joints!).
- **Elevation:** Real-world **nearly dead flat urban lakeside parkland** (very subtle ~2–8 m gentle road grade drift). **Repo Discrepancy:** metadata lists `elevationDeltaM: 8m`, while baked `public/tracks/de-norisring.json` is almost completely flat **`5.0 m .. 5.5 m` (`Δ0.5 m` — ~7.5 m flatter than metadata, though authentically flat in visual character!)**.

## 3. Geographical Analysis

- **Terrain:** Flat **urban Bavarian municipal park basin** inside the historic **Dutzendteich / former rally-grounds complex** southeast of central Nuremberg.
- **Hills / Valleys:** Flat parkland floor — all monumental visual verticality comes **strictly from the towering pale limestone *Steintribüne* monument, mature leafy park trees, temporary grandstands, and Nuremberg's distant urban skyline!**
- **Coastline / Lakes / Rivers:** **Dutzendteich Lake** (calm reflective tree-fringed municipal park lake) hugs the northern/eastern edge of the track perimeter directly behind the Dutzendteich hairpin!
- **Nearby Settlements:** Historic **Bavarian city of Nuremberg (*Nürnberg*)** — red clay-tiled pitched-roof apartments, park pavilions, distant sports stadium (**Max-Morlock-Stadion**), and subtle light industrial/commercial skyline beyond park woods.
- **Natural Landmarks:** Tree-lined lake edges of **Dutzendteich**, sweeping open grassy municipal park lawns inside the historic stone parade ground!

## 4. Vegetation Analysis

- **Dominant Tree Species:** Mature **Central European urban municipal park trees** — broad leafy **European linden (*Tilia*), oak (*Quercus*), maple (*Acer*), horse chestnut, and lakeside weeping willows** lining the public roads & lake shore!
- **Grass:** Classic **lush midsummer Bavarian park lawn turf** across the flat central field and lakeside picnic banks (softly speckled with spectator footpaths).
- **Shrubs / Ground Cover:** Trimmed municipal park hedges, leafy shoreline reeds bordering **Dutzendteich Lake**.
- **Density & Distribution:** **Signature shady tree-lined public avenue feel** flanking Grundig, back straight, and Dutzendteich hairpin — contrasting starkly against the **vast open stone-paved parade esplanade directly in front of the *Steintribüne*!**
- **Seasonal Characteristics:** Peak **early-July Bavarian summer DTM window**: rich saturated dark-green leafy canopies, bright warm German sunshine, pale sunlit limestone glare off the Steintribüne!

## 5. Architecture Analysis

- **Steintribüne / Zeppelintribüne (Monumental Historic Centerpiece!):** Imposing **massive 1930s pale weathered limestone/granite tiered stone grandstand** lining the entire length of the **main straight** (**historically built as part of the former 1930s rally grounds — treated strictly as a sober historic architectural landmark & modern racing spectator venue, stripped of any Nazi-era insignia or propaganda imagery!**).
- **Temporary Street Grandstands:** Classic modular **white/red/blue German aluminium temporary grandstands** packed tightly around **Grundig-Kehre, Schöller-S, and Dutzendteich-Kehre**!
- **Temporary Paddock & Race Infrastructure:** Compact **white hospitality marquees, temporary pit garage tents, steel pedestrian crossover truss bridges, and pop-up advertising portals** (**zero permanent glassy F1 palace buildings!**).
- **Distant Historic Urban Context:** Classic **Nuremberg red-tiled rooftops**, historic park beer-garden/lakehouse pavilions, and distant floodlight towers of **Max-Morlock-Stadion**!

## 6. Trackside Infrastructure

- **Barriers:** Continuous **temporary concrete Jersey walls & steel street barriers** tightly flanking EVERY meter of public road (**"German Monaco"** zero-runoff street feel!), padded heavily with tire stacks/TecPro at Grundig, Schöller-S, and Dutzendteich hairpins.
- **Fencing:** Tall continuous temporary catch fencing mounted directly onto concrete street walls separating densely packed park crowds from the track!
- **Kerbs:** Low bolt-down **red-and-white / black-and-white German temporary street kerbs** heavily attacked at Schöller-S!
- **Runoff:** Minimal street-circuit escape pockets — **zero wide permanent gravel traps!**
- **Drainage:** Public Bavarian municipal concrete curb gutters, manhole covers & avenue storm drains.
- **Signage:** Bold classic German touring-car style **temporary sponsor gantries**, overhead steel footbridges, braking boards (`150/100/50m`), crisp *"NORISRING"* finish banners.
- **Lighting:** Bright daytime street event — standard park streetlamps lining public avenues only (**no night stadium floodlight towers**).
- **Marshal Posts:** Compact temporary yellow/white booths perched right behind street catch fencing.

## 7. Visual Research

- **Text & Official Web Sources Referenced (verified domains from session `search_web`):**
  - `wikipedia.org` — **2.300 km**, **8 corners**, unchanged since 1972, nearly flat, **Zeppelintribüne** architectural history (*historically Albert Speer design; modern civic monument*)
  - `snaplap.net` — Crown jewel of DTM, historic 1930s grounds setting
  - `racetrackworld.com` — **Schöller-S**, **Grundig-Kehre**, **Steintribüne**, **Dutzendteich Lake**, mature park trees
  - `racingcircuits.info` — Unique surreal historic street-circuit backdrop
  - `motorsportguides.com` — *"Noris"* Latin name origin for Nuremberg, *"German Monaco"* waterside concrete walls
  - `youtube.com` — Historical context listing (note: video frames not inspected)
- **Visual / Media Collection Gaps (Honest Log):**
  - Aerial / satellite references targeted (5–10): **0 image pixels inspected** (text-only container).
  - Trackside / vegetation / architecture / corner photos targeted (14+): **0 image pixels inspected**.
  - Onboard / broadcast videos: **Not watched directly in this container**.

## 8. Reconstruction Proposal

- **Layer A (Unchanged):** Keep `public/tracks/de-norisring.json` (`80` pts, `2.3 km` CCW, `5.0–5.5 m`, `Δ0.5 m`) untouched. Note `Δ7.5 m` metadata mismatch vs `8 m`, though Norisring genuinely drives almost dead flat!
- **Layer B (Visual Circuit):** **Worn pale-grey municipal concrete-slab & patched urban asphalt** (subtle slab seam contrast on the Steintribüne main straight!), **tight continuous concrete street walls**, **low bolt-on red-white kerbs**, and **manhole/storm-drain surface detail**!
- **Layer C — Terrain & Lake (NEW `case 'de-norisring'` in `terrainBuilder.ts`!):** Dead-flat **Bavarian urban parkland floor** hugging a **calm reflective tree-lined *Dutzendteich Lake*** immediately outside the Dutzendteich hairpin!
- **Layer C — Vegetation:** Dense leafy **linden/oak/maple/horse-chestnut park avenues** hugging back straight & lake banks, contrasting cleanly against the **open stone-paved Steintribüne esplanade**!
- **Layer C — Architecture (New bespoke `de-norisring` branch — currently `LM: N`!):**
  - Sober, historically accurate **pale weathered limestone *Steintribüne* tiered stone grandstand** spanning the main straight (**strictly zero political/hate symbols — modern civic monument presentation only!**).
  - **Temporary white aluminium pit-tent garages**, hospitality marquees, **steel temporary grandstands** ringing Grundig & Schöller-S, **temporary truss sponsor footbridges**, and distant Nuremberg red-tiled rooftops!
- **Environmental Lighting:** Warm bright **early-July Bavarian afternoon sun** glancing warmly off weathered pale limestone steps and sparkling calm **Dutzendteich Lake** reflections behind dark leafy boulevard trees!

## 9. Implementation Considerations

- **Existing Modules to Modify:**
  - `src/engine/terrainBuilder.ts` — **Add explicit `case 'de-norisring':` landform profile** (**currently missing `LF: N`!**) with flat urban park floor + **calm tree-fringed Dutzendteich Lake** basin!
  - `src/engine/scenery/lightsAndLandmarksBuilder.ts` — Add bespoke `de-norisring` branch (**currently missing `LM: N`!**) featuring the **weathered limestone *Steintribüne* tiered monument**, temporary white pit marquees, sponsor truss footbridges, and Nuremberg distant rooftops!
  - `src/engine/scenery/treesAndNatureBuilder.ts` — Lush mature avenue broadleaves lining public roads & lakeside willows.
  - `src/engine/scenery/tracksidePropsBuilder.ts` — Dense temporary street-circuit advertising gantries, tire walls & steel street barriers (**NO permanent F1 glass pit building!**).
- **New Assets Needed:** Weathered limestone tiered *Steintribüne* stone grandstand shell, **temporary white paddock tent/garage module**, urban concrete/asphalt slab-joint texture, lakeside park railing.
- **Integration Risks:** **Tone & Content Sensitivity** — represent the *Steintribüne* strictly as an unadorned **weathered historic civic stone grandstand** stripped of any Nazi-era emblems/flags (accurate to modern-day DTM racing!). Also keep `de-norisring` **100% temporary street-circuit**, never swapping in a permanent F1 pit complex!
- **Performance Considerations:** Ultra-compact `2.3 km` footprint makes Norisring very light — ideal for crisp high-density street banners, trees, and lake reflection polish!

## 10. Uncertainties

- **Baked Elevation Metadata Note:** Repo metadata lists `8 m` vs baked `5.0..5.5 m` (`Δ0.5 m`).
- **Landform (`LF: N`), Blueprint (`BP: N`), and Landmark (`LM: N`) are all currently missing** from the repo.
- Exact modern conservation scaffolding/restoration state of the limestone *Steintribüne* varies year-to-year and could not be visually verified from current DTM aerial imagery in this text-only container.
- Visual/video inspection limitation recorded honestly: **0 images / 0 video frames watched** in this text-only container.

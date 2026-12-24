# Circuit Research Dossier — RISE Motordrome (`lc-rise`)

> **CRITICAL DISTINCTION:** **RISE Motordrome is a game/fictional circuit layout** — preserve `public/tracks/lc-rise.json` exactly! Do **NOT** equate it with or overwrite it using a proposed real-world Bugesera F1 facility design. Use real **Bugesera District, Rwanda** geography, soil, lakes, wetlands, and flora strictly for Layer C world authenticity — **zero stereotypical African safari tropes!**  
> **Research Status:** Grounded text & repo audit complete (visual/video frame inspection limited — see Sections 7 & 10)  
> **Layer Policy:** Preserve Layer A (`public/tracks/lc-rise.json`) authoritative geometry; upgrade Layers B & C only.

## 1. Circuit Identification

| Field | Value |
|---|---|
| **Name** | RISE Motordrome |
| **ID** | `lc-rise` |
| **Series / Category** | LibreCorsa · Africa (`seasonsLabel: LibreCorsa · Africa`) |
| **Country** | Rwanda |
| **Location** | Bugesera District, Eastern Province, southeastern Rwanda (`centerLonLat`: `30.221, -2.1712`) |
| **Circuit Length (Game)** | `5.895 km` (`src/data/circuits.ts`) |
| **Direction** | **Counter-clockwise** |
| **Selected Configuration** | **Game circuit layout** (`public/tracks/lc-rise.json`, `180` pts) — preserve game layout verbatim! |
| **Historical / Current Version** | Original LibreCorsa game circuit set in real **Bugesera District, Rwanda** geography (do **NOT** confuse with real-world proposed Rwanda F1 layouts!) |
| **Repo Coverage** | `public/tracks/lc-rise.json` (`180` pts, `elevationSource: baked`) · Authored Blueprint: **No** · **Landform Profile (`terrainBuilder.ts`): NO** · Bespoke Landmark (`lightsAndLandmarksBuilder.ts`): **No** · Flagship `scene.glb`: **No** |

## 2. Layout Research

- **Track Map Notes:** High-resolution **180-point game layout** (`5.895 km` CCW) featuring **sweeping, dramatically undulating elevation (`Δ77.5 m`!)** carving across broad hills and valley depressions reminiscent of a modern East African highland circuit. **Because RISE Motordrome is a game circuit, no real-world corner names exist** — do NOT fabricate real FIA names or replace its spline with proposed Bugesera F1 plans!
- **Corner Count:** Game layout spline (`180` points in `public/tracks/lc-rise.json`); exact apex count must be derived directly from Layer A curvature analysis during Stage 1/3 audit rather than invented from outside sources.
- **Corner Sequence & Sections:** Preserve every straight, climbing crest, dipping valley hairpin, and sweeping curve verbatim as authored in `public/tracks/lc-rise.json`.
- **Pit-Lane Configuration:** Straight game pit lane anchored at `trackStart`/`pitLaneRange` inside `src/engine/trackMeshBuilder.ts` — keep Layer A unchanged.
- **Banking:** As authored in `public/tracks/lc-rise.json` (do not alter physics banking).
- **Elevation:** Game metadata `elevationDeltaM: 78m`; baked `public/tracks/lc-rise.json` spans **`8.4 m .. 85.9 m` (`Δ77.5 m`) — exact match between metadata and baked game terrain!** *(Real-world Bugesera plateau sits at ~1,300–1,450 m ASL with gentler rolling hills — game uses local elevation baseline `~8.4 m` with exaggerated dramatic vertical relief suitable for thrilling gameplay!)*

## 3. Geographical Analysis (Real Bugesera District, Rwanda!)

- **Terrain (Real-World Grounding):** Unlike steep mountainous northwestern Rwanda (*Virunga volcanoes*), **Bugesera District** sits inside a **southeastern tectonic depression** characterized by **low, rounded undulating hills** (most real slopes 0–30%) separated by **broad flat valley floors and marshy wetland basins**.
- **Soils & Earth Color (SIGNATURE VISUAL IDENTITY!):** Dominated by heavily weathered tropical **ferralsols** — visually striking **deep iron-oxide *red and reddish-brown earth*** exposed along road cuts, embankments, and terraced agricultural fields! **This warm terracotta-red soil contrasting vividly against dark tarmac, olive-green savanna grass, and emerald papyrus swamps is Bugesera's unmistakable signature!**
- **Hills / Valleys:** Gently sculpted rounded hilltops rising smoothly out of broad flat wetland depressions — distant low layered East African hills fading warmly into golden-blue atmospheric haze.
- **Coastline / Lakes / Rivers:** **Rich network of shallow transboundary lakes and marshes** (*Rweru-Bugesera Wetland Complex*, **Lake Rweru**, **Lake Cyohoha North/South**, linked hydrologically to Akanyaru & Nyabarongo river basins!).
- **Nearby Settlements & Land Use:** **Real Rwandan rural agricultural patchwork** — terraced smallholder crop plots (beans, maize, cassava, banana groves), clean red-brick/metal-roofed Rwandan rural villages & community compounds tucked along ridgelines (**zero stereotypical mud-hut clichés!**), modern paved rural highway arteries leading north toward Kigali / Bugesera International Airport.
- **Natural Landmarks:** Winding glistening valley-floor **wetland channels & shallow open lakes**, broad undulating red-earth ridges, sweeping high-altitude East African sky!

## 4. Vegetation Analysis (Authentic Bugesera Ecology!)

- **Dominant Tree Species (Verified Regional Flora — NO Serengeti clichés!):**
  - **Drought-resilient *Acacia* woodlands** — specifically native **`Acacia polyacantha`** (flat-to-spreading layered thorny crowns adapted to dry Bugesera spells!).
  - **Scattered local shade trees & agroforestry plantings** (grevillea/eucalyptus farm boundary rows, **banana/plantain** homestead patches around distant rural ridges).
- **Wetlands & Papyrus Swamps (SIGNATURE VALLEY FEATURE!):**
  - **Papyrus (*Cyperus papyrus*)** dense feathery umbrella-topped emerald marshland thickets lining valley depressions and shallow lake margins!
  - **Reeds (*Phragmites*)** and aquatic macrophytes framing calm dark-reflective wetland water edges!
- **Grass:** **Seasonal tropical savanna grass variation** — **warm olive-tan dry grass patches** on sun-exposed red-earth hill crests transitioning cleanly into **lush emerald-green grasses** descending toward valley wetlands!
- **Shrubs / Ground Cover:** Drought-adapted native savanna shrubs, rich **deep red ferralsol exposed soil embankments** along road cuts & terraced dirt paths, crisp bare drainage swales.
- **Density & Distribution:** **Open rolling red-earth & golden-olive savanna hillsides** punctuated by **clustered *Acacia* groves** on uplands, dropping steeply into **dense emerald *papyrus* wetland belts** hugging distant valley lakes!
- **Seasonal Characteristics:** Warm **semi-arid tropical savanna climate** (one of Rwanda's driest, warmest regions — dramatic contrast between sun-warmed red earth, golden grass crests, deep blue-white equatorial clouds, and crisp emerald wetlands!).

## 5. Architecture Analysis

- **Circuit Architecture (Contemporary Modern African Motorsport Identity):** Respectful, sleek **contemporary East African architectural language** — **clean modern steel-and-glass pit building & paddock** incorporating warm **terracotta/red-earth precast concrete, perforated geometric brise-soleil sun-shading louvers, cantilevered white canopy roofs, and volcanic-stone accents** echoing modern Rwandan design (e.g. Kigali Convention / modern East African civic aesthetics — **NO sci-fi clichés, NO huts!**).
- **Grandstands:** Sleek **shaded contemporary tiered grandstands** protecting spectators from strong equatorial sun using clean dark-steel & warm ochre/terracotta louver canopies.
- **Perimeter Context:** Subtle distant **clean modern Rwandan brick/corrugated-iron rural ridge settlements**, terraced smallholder agricultural strips, sleek paved access roads (avoiding generic European barns or desert Dubai skyscrapers!).

## 6. Trackside Infrastructure

- **Barriers:** Continuous permanent steel Armco guardrails and concrete retaining walls along the `5.895 km` racing loop, padded with modern TecPro stacks at heavy-braking zones.
- **Fencing:** Tall continuous permanent FIA Grade-1 style catch fencing separating grassy/red-earth spectator embankments from runoff areas.
- **Kerbs:** Crisp modern painted **bold East-African palette kerbs** (e.g., vibrant **sky-blue / yellow / green Rwandan accents** OR classic red-white paired with subtle warm terracotta verge transition!).
- **Runoff:** Clean modern **painted asphalt runoff strips & pale-red/buff gravel traps** blending organically into exposed **deep red ferralsol embankments**!
- **Drainage:** Heavy-duty **tropical storm drainage channels** engineered to handle erratic intense East African downpours across steep `Δ77.5 m` slopes.
- **Signage:** Clean contemporary *"RISE MOTORDROME"* gantry branding, crisp metric braking boards, understated paddock wayfinding.
- **Lighting:** Bright equatorial **daylight circuit** (crisp angled afternoon light casting warm golden glow across red-earth banks and *Acacia* silhouettes!).
- **Marshal Posts:** Compact crisp shaded white/orange modern booths spaced along the undulating perimeter.

## 7. Visual Research

- **Text & Official Web Sources Referenced (verified domains from session `search_web` — real Bugesera geography):**
  - `researchgate.net` — Bugesera Eastern Province location, **ferralsol deep red soils**, warm/dry savanna climate & climate variability
  - `lands.rw` — Official Rwanda Land Management topographic profile (**gentle low rounded hills 0–30% slopes**)
  - `ramsar.org` — Regional tectonic depression linking Rwanda & Burundi wetlands
  - `jrsbiodiversity.org` — **Lake Rweru** transboundary shallow lake & biodiversity
  - `programmeppi.org` — **`Acacia polyacantha` woodlands**, ***Phragmites* reeds**, wetland rehabilitation
  - `wikipedia.org` — **Lake Cyohoha (North & South)** narrow branching lake system
  - `chm-cbd.net` / `rema.gov.rw` — **Rweru-Bugesera Wetland Complex**, dominant **`Cyperus papyrus`** marshes
  - `worldatlas.com` — Hydrological link to Akanyaru & Nyabarongo river basins
  - `mineduc.gov.rw` — Regional geography context
- **Visual / Media Collection Gaps (Honest Log):**
  - Aerial / satellite references targeted (5–10): **0 image pixels inspected** (text-only container).
  - Trackside / vegetation / architecture / corner photos targeted (14+): **0 image pixels inspected**.
  - Onboard / broadcast videos: **Not applicable / none inspected** (RISE Motordrome is a game circuit; real Bugesera imagery could not be viewed directly in this text-only container).

## 8. Reconstruction Proposal

- **Layer A (Unchanged):** Keep `public/tracks/lc-rise.json` (`180` pts, `5.895 km` CCW, **`8.4–85.9 m`**, `Δ77.5 m`) **100% intact**!
- **Layer B (Visual Circuit):** Crisp dark fine asphalt contrasting **dramatically** against **deep terracotta-red ferralsol soil road cuts**, **clean pale-buff gravel traps**, **crisp modern painted kerbs**, and heavy tropical storm drain edges!
- **Layer C — Terrain & Wetlands (NEW `case 'lc-rise'` in `terrainBuilder.ts`!):**
  - **Currently falls back to default terrain (`LF: N`)!** Add a dedicated `case 'lc-rise'` landform profile featuring **low rounded rolling hills painted with realistic deep iron-oxide red/reddish-brown *ferralsol* earth strata**!
  - Embed **winding shallow wetland depressions & glistening open lake pools** (referencing **Lake Rweru / Lake Cyohoha**) down in low outer valley basins!
- **Layer C — Vegetation:** Replace generic European pine/oak trees with:
  - Layered umbrella-crowned **`Acacia polyacantha`** savanna woodland clusters across dry upland hills!
  - Dense feathery emerald **`Cyperus papyrus` & *Phragmites* reed belts** lining valley wetland water shores!
  - **Warm golden-olive savanna grass** transitioning cleanly into rich emerald marsh grass & neat distant terraced farm strips!
- **Layer C — Architecture (New bespoke `lc-rise` branch — currently `LM: N`!):** Sleek **contemporary East African terracotta-concrete & steel shaded pit complex**, perforated brise-soleil grandstands, clean modern control tower, and distant neat Rwandan hillside village rooftops!
- **Environmental Lighting:** Warm **high-altitude equatorial golden-hour/afternoon sunlight** — vivid crisp contrast between **deep red Rwandan soil, olive-gold savanna, emerald papyrus wetlands, dark asphalt, and towering clean equatorial blue-white skies!** (Could easily become JACK F1's single most visually unforgettable circuit!)

## 9. Implementation Considerations

- **Existing Modules to Modify:**
  - `src/engine/terrainBuilder.ts` — **Add explicit `case 'lc-rise':` landform profile** (**currently missing `LF: N`!**) with **ferralsol red-earth soil strata**, broad rounded valley depressions, and shallow **wetland lake planes**.
  - `src/engine/scenery/lightsAndLandmarksBuilder.ts` — Add bespoke `lc-rise` branch (**currently missing `LM: N`!**) featuring contemporary **East African terracotta/louvered pit building**, shaded grandstands, and neat terraced rural horizon context.
  - `src/engine/scenery/treesAndNatureBuilder.ts` — Build **`Acacia polyacantha`** flat-topped canopy + **`Cyperus papyrus`** lakeside marsh clump variants + seasonal olive-gold savanna grass palette!
- **New Assets Needed:** Layered **`Acacia`** savanna tree mesh, feathery **`papyrus`** wetland cluster billboarding, deep red **ferralsol earth/cut-bank PBR texture**, contemporary **brise-soleil shaded pit/grandstand** modular facade.
- **Integration Risks:** **Critical spec rule** — **NEVER replace or equate `lc-rise` with real-world proposed Bugesera F1 circuit blueprints!** Preserve every curve & elevation sample of `public/tracks/lc-rise.json`.
- **Performance Considerations:** `papyrus` marsh clusters pack into dense low-poly crossed-alpha strips strictly hugging valley water planes to keep frame rates high!

## 10. Uncertainties

- **Game Circuit Status:** Exact real-world corner names/FIA standards do not exist for **RISE Motordrome**; corner breakdown must be generated programmatically from `public/tracks/lc-rise.json` curvature during Stage 3.
- **Real vs Game Elevation Scale:** Real Bugesera terrain sits around ~1,300–1,450 m ASL with gentler slopes; the game layout uses `8.4..85.9 m` (`Δ77.5 m`) — preserve the game's dramatic vertical feel while dressing it authentically in Bugesera's geography.
- **Landform (`LF: N`), Blueprint (`BP: N`), and Landmark (`LM: N`) are all currently missing** — highest greenfield payoff of any LibreCorsa track!
- Visual/video inspection limitation recorded honestly: **0 images / 0 video frames watched** in this text-only container.

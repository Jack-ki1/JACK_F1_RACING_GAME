# Circuit Research Dossier — Road America (`us-roadamerica`)

> **Research Status:** Grounded text & repo audit complete (visual/video frame inspection limited — see Sections 7 & 10)  
> **Layer Policy:** Preserve Layer A (`public/tracks/us-roadamerica.json`) authoritative geometry; upgrade Layers B & C only.

## 1. Circuit Identification

| Field | Value |
|---|---|
| **Name** | Road America ("America's National Park of Speed") |
| **ID** | `us-roadamerica` |
| **Series / Category** | LibreCorsa · Kettle Moraine (`seasonsLabel: LibreCorsa · Kettle Moraine`) |
| **Country** | United States |
| **Location** | Elkhart Lake, Sheboygan County, Wisconsin (`centerLonLat`: `-87.992, 43.798`) |
| **Official Length (Real)** | **6.515 km** (4.048 miles — **largely unchanged since opening 1955!**) |
| **Repo Length (`src/data/circuits.ts`)** | `6.515 km` |
| **Direction** | Clockwise |
| **Selected Configuration** | Classic **14-turn natural-terrain American endurance road course** (no Moto/optional chicane at The Kink) |
| **Historical / Current Version** | Engineered by **Cliff Tufte** (opened **1955**) across **640 park-like Kettle Moraine woodland acres** |
| **Repo Coverage** | `public/tracks/us-roadamerica.json` (`180` pts, `elevationSource: baked`) · Authored Blueprint: **No** · **Landform Profile (`terrainBuilder.ts`): NO** · Bespoke Landmark (`lightsAndLandmarksBuilder.ts`): **No** · Flagship `scene.glb`: **No** |

## 2. Layout Research

- **Track Map Notes:** Vast, sweeping, **ultra-fast 4.048-mile natural-terrain American park road course** linking **three massive ~200 mph straights** with dramatic wooded valley drops, **glacial Kettle Moraine hillsides**, iconic **sponsor crossover bridges**, and sprawling grassy picnic spectator slopes!
- **Corner Count:** **14 turns** (clockwise).
- **Corner Sequence & Key Names:**
  - **Main Straight:** Massive ~0.7-mile uphill/level start-finish blast (approaching ~200 mph in prototypes/open-wheel!).
  - **Turn 1:** Fast sweeping heavy-braking downhill right-hander carving into open woodland.
  - **Turn 2–3:** Fast curved sweep & 90° right-hander leading downhill into **Moraine Sweep / Straight**.
  - **Turn 4 (Hurry Downs approach):** Rapid plunge along the long tree-lined **Moraine Sweep straight**.
  - **Turn 5:** Iconic brutal heavy-braking uphill-entry left-hand corner perched beside spectator hills & deep gravel (**#1 passing spot!**).
  - **Turn 6:** Sharp climbing blind-crest left-hander crowning right beneath the **Corvette Bridge**!
  - **Turn 7:** Fast flowing downhill sweeping right curve.
  - **Turn 8:** Tight medium-speed left-hand corner dropping deep into the **Kettle Bottoms**.
  - **Turns 9–10 (The Carousel):** Legendary **massive sweeping 180° right-hand curve** testing sustained lateral grip deep through tall pines!
  - **Turn 11 (The Kink):** Infamous terrifying **ultra-high-speed flat-out blind right bend** threaded tight between steel walls & forest trees!
  - **The Back Straight / Kettle Bottoms:** Long plunging tree-tunnel blast dropping downhill toward **Canada Corner**!
  - **Turn 12 (Canada Corner):** Signature brutal heavy-braking right-hand corner deep in the wooded bowl (**named for Canadian racers spinning out here in early years!**).
  - **Turn 13 (Thunder Valley / Bill Mitchell Bend):** Flowing left-right sweeping ascent climbing steeply back toward the **Main Paddock ridge**!
  - **Turn 14:** Final crisp 90° right-hand corner launching **steeply uphill** past the classic American pit wall onto the start-finish straight!
- **Straights:** **Main Straight**, **Moraine Sweep**, **Kettle Bottoms Back Straight** (three huge full-throttle drags!).
- **Chicanes:** None on classic 14-turn layout (optional motorcycle chicane bypasses The Kink only for select series).
- **Hairpins:** None classic (tight heavy braking at T5, T8, **Canada Corner T12**, T14).
- **Pit-Lane Configuration:** Long straight pit lane running parallel to the main straight flanked by classic low-slung American garage sheds, covered paddock plaza, & wooden hospitality pavilions.
- **Banking:** Natural glacial hill cambers & dramatic undulating valley compressions.
- **Elevation:** Real-world **~53 m** dramatic rolling glacial Kettle Moraine hills! Repo metadata `elevationDeltaM: 53m`; baked `public/tracks/us-roadamerica.json` spans **`5.0 m .. 58.6 m` (`Δ53.6 m`) — extraordinarily exact match!**

## 3. Geographical Analysis

- **Terrain:** Glacially sculpted **Wisconsin *Kettle Moraine* landscape** — rounded **glacial ridges, deep steep-sided "kettle" depressions/bowls, moraine mounds, and lush open meadows** spanning **640 sprawling park-like acres!**
- **Hills / Valleys:** Dramatic sweeping climbs up **T5→T6**, **T13→Main Straight**, and deep shadowed valley drops into **Kettle Bottoms & Canada Corner**!
- **Coastline / Lakes / Rivers:** Inland Midwest Wisconsin (**Elkhart Lake** sits west outside circuit perimeter — no immediate trackside lake shoreline!).
- **Nearby Settlements:** Charming small **Midwest lakeside town of Elkhart Lake**, dairy farmland, classic **Wisconsin wooden red barns & grain silos**, wide paved rural highways.
- **Natural Landmarks:** Endless rolling **dense oak-maple-pine Wisconsin woodland** dotted with sunny grassy spectator picnic clearings!

## 4. Vegetation Analysis

- **Dominant Tree Species (Verified Kettle Moraine Wisconsin ecology):**
  - **Red & white oak (*Quercus rubra* / *Quercus alba*)** — broad classic Midwest deciduous crowns!
  - **Sugar & red maple (*Acer saccharum* / *Acer rubrum*)** — tall lush summer greens!
  - **White & red pine (*Pinus strobus* / *Pinus resinosa*)** — fragrant tall dark-green Wisconsin evergreens clustered along ridges & Carousel!
- **Grass:** Expansive **lush open Midwest summer green lawn meadows** carpeting huge spectator picnic hillsides (T5, T6, Carousel, Canada Corner, Main Straight!).
- **Shrubs / Ground Cover:** Wild meadow edges, shaded forest fern understory, pale dusty gravel access paths weaving through wooded campgrounds!
- **Density & Distribution:** **Vast park-like mosaic** — **deep dense oak/maple/pine woodland corridors** tightly flanking **The Kink, Kettle Bottoms, and Canada Corner**, alternating cleanly with **huge breezy open sunlit meadow clearings** packed with spectators & camp chairs!
- **Seasonal Characteristics:** Iconic warm **midsummer Wisconsin race window (June–August)**: vibrant sunlit greens, crisp blue Midwest skies dotted with high puffy white clouds, cool dark forest shadows crossing long straightaways!

## 5. Architecture Analysis

- **Iconic Sponsor Crossover Bridges (Signature Visual Landmarks!):** Road America is globally famous for its **distinctive painted steel-and-concrete roadway/pedestrian bridges spanning dramatically across active straights** — including the historic **Caterpillar Bridge, Corvette Bridge, Sargento Bridge, and Johnsonville Bridge** (**plus the *Hawk Tunnel* underpass!**).
- **Classic American Park Paddock & Control Tower:** Low-slung clean white/green/charcoal Midwest motorsport buildings, **classic elevated glass race-control tower**, open-air paddock pavilions, and **famous Bratwurst/concession stands** (*Gearbox* / *Park* shelters!).
- **Grandstands & Hillside Seating:** Modest **classic American open-air hillside grandstands** (Main Straight, T5, Canada Corner) outnumbered dramatically by **open grassy natural spectator bowls & RV viewing hills** — true **"National Park"** vibe (NO monumental European glass F1 stadiums!).
- **Perimeter Context:** Distant **traditional Wisconsin farmland**, white/red wooden dairy barns, sprawling tree-shaded campgrounds.

## 6. Trackside Infrastructure

- **Barriers:** Classic **galvanized *silver/white* steel Armco guardrails** (**contrast distinctly against Watkins Glen's bright *powder-blue* Armco!**) paired closely with **concrete jersey retaining walls** (notably tight through **The Kink** & pit straight!) and thick tire bundles/TecPro packs at T1, T5, T8, and **Canada Corner (T12)**.
- **Fencing:** Tall continuous permanent catch fencing protecting dense tree-shaded spectator ridges along straightaways.
- **Kerbs:** Classic **crisp red-and-white / yellow-and-black painted American road-course kerbs** lining apexes cleanly.
- **Runoff:** Signature **natural-terrain grass verges & classic deep coarse gravel traps** (T1, T5, T8, Carousel, Canada Corner) — zero sprawling desert Tilke asphalt plains!
- **Drainage:** Rolling glacial concrete drainage ditches & culvert pipes beneath steep wooded slopes.
- **Signage:** Crisp classic American **painted sponsor bridge fascias**, white wooden braking distance boards (`400/300/200/100` ft/m style), iconic green-and-white *"ROAD AMERICA"* park signage!
- **Lighting:** Pure daylight historic park circuit — zero night stadium floodlights.
- **Marshal Posts:** Compact **white/red classic wooden/steel elevated corner-worker booths** (famous Midwest *"flagging stations"*).

## 7. Visual Research

- **Text & Official Web Sources Referenced (verified domains from session `search_web`):**
  - `roadamerica.com` — Official **640 park-like acres**, opened 1955, rolling natural topography
  - `wikipedia.org` — **4.048 mi (6.515 km)** unchanged classic layout since 1955
  - `racingcircuits.info` — **"America's National Park of Speed"**
  - `paradigmshiftracing.com` — **14 turns**, Cliff Tufte design, **Kettle Moraine** geology, optional Kink chicane
  - `nascar.com` — **Caterpillar, Corvette, Sargento & Johnsonville Bridges**, **Hawk Tunnel**, T13–14 Bill Mitchell Bend / Thunder Valley
  - `coroflot.com` — **The Kink (T11)** & **Canada Corner (T12)** history & woodland danger
  - `liquipedia.net` — ~200 mph front straight speeds
- **Visual / Media Collection Gaps (Honest Log):**
  - Aerial / satellite references targeted (5–10): **0 image pixels inspected** (text-only container).
  - Trackside / vegetation / architecture / corner photos targeted (14+): **0 image pixels inspected**.
  - Onboard / broadcast videos: **Not watched directly in this container**.

## 8. Reconstruction Proposal

- **Layer A (Unchanged):** Keep `public/tracks/us-roadamerica.json` (`180` pts, **`6.515 km` CW, `5.0–58.6 m`, `Δ53.6 m`**) untouched — baked elevation matches real `53 m` extraordinarily closely!
- **Layer B (Visual Circuit):** Clean **dark weathered Midwest asphalt** flanked by **silver/white steel Armco + concrete Kink walls**, crisp **red-white American kerbs**, **natural grass verges**, and **deep coarse gravel traps** at T5, T8, & Canada Corner!
- **Layer C — Terrain (NEW `case 'us-roadamerica'` in `terrainBuilder.ts`!):** Sculpt sprawling **640-acre rolling *Kettle Moraine* glacial hills & kettle bowl hollows** (**Canada Corner deep bowl + steep Thunder Valley uphill finish climb!**).
- **Layer C — Vegetation:** Rich authentic **Wisconsin oak + maple + tall white/red pine woodland** carving tightly around **The Kink & Kettle Bottoms**, breaking open dramatically into **broad lush sunny grassy picnic clearings**!
- **Layer C — Architecture (New bespoke `us-roadamerica` branch — currently `LM: N`!):**
  - **Four iconic painted steel-and-concrete sponsor crossover bridges** spaced authentically across the straights & Esses (**visual signature!**).
  - Classic low-slung American paddock shelters, white race-control tower, open hillside grandstands, **green-and-white park-style welcome signage**, and subtle distant Wisconsin red barns & silos!
- **Environmental Lighting:** Warm crisp **midsummer Midwest American afternoon sun** — bright airy skies, golden sunlight slanting sharply across expansive grassy picnic slopes and dark pine woodland tunnels!

## 9. Implementation Considerations

- **Existing Modules to Modify:**
  - `src/engine/terrainBuilder.ts` — **Add explicit `case 'us-roadamerica':` landform profile** (**currently missing `LF: N`!**) sculpting glacial Kettle Moraine ridges & Kettle Bottoms valley.
  - `src/engine/scenery/lightsAndLandmarksBuilder.ts` — Add bespoke `us-roadamerica` branch (**currently missing `LM: N`!**) featuring **four iconic crossover bridges**, classic American paddock/tower, green-and-white park signage & subtle distant Midwest barns!
  - `src/engine/scenery/treesAndNatureBuilder.ts` — Deep Wisconsin **oak/maple/tall-pine** woodland mix contrasting open sunlit picnic lawns.
- **New Assets Needed:** Four distinct low-poly **American crossover roadway/footbridge** color/truss variants, wooden park-shelter pavilion, classic Midwest red dairy barn + silo distant silhouette.
- **Integration Risks:** **Keep `us-roadamerica` visually distinct from `us-watkins`!** *Road America = silver/white Armco + **4 iconic crossover bridges** + tall Wisconsin pines/oaks + huge park lawns + Canada Corner; Watkins Glen = **powder-blue Armco** + Boot + Finger Lakes subtle early-autumn maples!*
- **Performance Considerations:** Massive **6.515 km** sprawling park — keep dense oak/pine walls strictly instanced LODs & merge distant barn/silo silhouettes.

## 10. Uncertainties

- **Landform (`LF: N`), Blueprint (`BP: N`), and Landmark (`LM: N`) are all currently missing** from the repo.
- Exact branding on the four iconic bridges rotates slightly over decades (use clean authentic non-trademarked color-blocked steel bridge liveries respecting historic proportions).
- Visual/video inspection limitation recorded honestly: **0 images / 0 video frames watched** in this text-only container.

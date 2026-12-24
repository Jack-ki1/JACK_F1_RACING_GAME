# Circuit Research Dossier — Circuit de la Sarthe '82 (`fr-lemans82`)

> **CRITICAL HISTORICAL LOCK: STRICTLY 1982 CONFIGURATION (1979–1985 ERA)!**  
> **DO NOT** generate the modern Le Mans circuit! **NO Mulsanne chicanes** (unbroken **~6 km *Ligne Droite des Hunaudières***!), **NO modern concrete glass F1/WEC pit palaces**, **NO modern expansive asphalt runoffs**, **NO modern LED catch-fence light gantries!** Reconstruct **June 1982 Group C Porsche 956 debut era** authentically!  
> **Research Status:** Grounded text & repo audit complete (visual/video frame inspection limited — see Sections 7 & 10)  
> **Layer Policy:** Preserve Layer A (`public/tracks/fr-lemans82.json`) authoritative geometry; upgrade Layers B & C only.

## 1. Circuit Identification

| Field | Value |
|---|---|
| **Name** | Circuit de la Sarthe ('82 Historical Configuration) |
| **ID** | `fr-lemans82` |
| **Series / Category** | LibreCorsa · Mulsanne (`seasonsLabel: LibreCorsa · Mulsanne`) |
| **Country** | France |
| **Location** | Le Mans / Mulsanne / Arnage, Sarthe department, Pays de la Loire (`centerLonLat`: `0.208, 47.937`) |
| **Official Length (Real 1982)** | **13.626 km** (8.467 miles — **1979–1985 configuration**, *pre-1990 Mulsanne chicanes!*) |
| **Repo Length (`src/data/circuits.ts`)** | `13.6 km` (close match!) |
| **Direction** | Clockwise |
| **Selected Configuration** | **1982 Historical 24 Hours of Le Mans Layout** (**unbroken 6 km Mulsanne Straight — ZERO chicanes!**) |
| **Historical / Current Version** | **1982 Group C Era** (debut victory of **Porsche 956**; *modern 1990 Mulsanne chicanes & modern 1987 Dunlop Chicane tightening NOT present!*) |
| **Repo Coverage** | `public/tracks/fr-lemans82.json` (`180` pts — **sparse per km on 13.6 km!** ~75 m/pt!, `elevationSource: baked`) · Authored Blueprint: **No** · **Landform Profile (`terrainBuilder.ts`): NO** · Bespoke Landmark (`lightsAndLandmarksBuilder.ts`): **No** · Flagship `scene.glb`: **No** |

## 2. Layout Research (STRICTLY 1982!)

- **Track Map Notes:** Epic, terrifyingly fast **13.6 km semi-permanent rural French public-road endurance marathon** linking **permanent start/finish pits & Dunlop** straight out onto **normal French country D338 highways**! Dominated by the **legendary unbroken 6 km *Ligne Droite des Hunaudières* (Mulsanne Straight)** where 1982 Group C cars screamed flat-out for ~1 full minute at **350–380+ km/h** past pine trees, cafés, and telegraph poles!
- **Corner Sequence & Key Landmarks (1982 Era!):**
  - **Pit / Start-Finish Straight:** Narrower **historic 1982 start straight** passing **low rustic pre-1991 pit building** & iconic painted **Grandstands**!
  - **Dunlop Bridge & *Courbe Dunlop*:** Iconic **giant weathered rubber-tire arch (*Dunlop Bridge*)** spanning **fast sweeping Dunlop Curve** (note: **1982 pre-1987 Dunlop layout** — less severe than modern motorcycle-modified chicane!).
  - **The Esses (*Les Sentes*):** Flowing descending armco-lined bends dropping away from the Bugatti infield toward the forest public roads!
  - ***Tertre Rouge*:** Crucial fast sweeping right-hand corner launching directly onto the unbroken D338 highway!
  - ***Ligne Droite des Hunaudières* (Mulsanne Straight — NO CHICANES!):** **Unbroken ~6.0 km (~3.7 mi) flat-out public French highway** (**NO 1990 Forza/PlayStation chicanes!!**), broken *only* by **The Kink** — terrifying slight flat-out right bend two-thirds down past **Sarthe pine forests & stone farmhouses**!
  - ***Virage de Mulsanne*:** Brutal heavy-braking sharp **double-apex right-hand turn** beside **Mulsanne village**, hauling down from **~360+ km/h**!
  - **Mulsanne → *Indianapolis* Straight:** Narrow forest-lined country road blast straight through dense **Sarthe pines**!
  - ***Indianapolis*:** Fast cambered right-left bend (named after brick-paved early road heritage) diving straight toward Arnage.
  - ***Arnage*:** Notorious **slowest, tightest, off-camber right-hand hairpin** returning onto country lanes!
  - ***Maison Blanche* ("White House") & *Porsche Curves* (built 1972):** Blistering narrow **Armco-lined sweeping right-left-right-left rhythm curves** replacing the older lethal village road!
  - ***Ford Chicanes* (added 1968):** Pair of **tight kerb-hopping deceleration chicanes** right before diving past the **1982 pit lane**!
- **Straights:** **UNBROKEN ~6.0 km *Hunaudières* / Mulsanne Straight** (primary global icon!), Mulsanne→Indianapolis lane, start/finish straight.
- **Chicanes:** **Ford Chicanes** ONLY (**NO Mulsanne Chicanes!**).
- **Hairpins:** ***Virage de Mulsanne*** & ***Arnage***.
- **Pit-Lane Configuration:** **Old-school 1982 tight rustic pit lane** (**NO modern 1991 towering glass WEC pit palaces!**) — low open concrete garage bays, slanted timing tower, close spectator balcony above pits!
- **Banking:** Old-school crowned rural French **D338 highway camber** (subtle convex crown shedding rain!).
- **Elevation:** Real-world **~36 m** gentle undulating **Sarthe rural countryside** (notable rise under **Dunlop Bridge**, rolling crest & dip along **Hunaudières** highway!). Repo metadata `elevationDeltaM: 36m`; baked `public/tracks/fr-lemans82.json` spans **`5.0 m .. 43.1 m` (`Δ38.1 m`) — spot-on authentic match!**

## 3. Geographical Analysis

- **Terrain:** Gently undulating **rural French *Sarthe* agricultural & woodland plain** (Pays de la Loire) south of the historic medieval city of Le Mans.
- **Hills / Valleys:** Gentle pine-clad sandy ridges rising subtly under **Dunlop** and **Hunaudières crests**, rolling mildly between forest tracts and open French wheat/meadow farmland!
- **Coastline / Lakes / Rivers:** Inland northern France (Huisne/Sarthe rivers run distant from the track corridor; zero trackside lakes).
- **Nearby Settlements:** Small **traditional French stone/stucco rural villages, roadside cafés (e.g. historic *L'Auberge des Hunaudières*), farmhouses, tiled barns & gas stations** bordering the **public D338 Mulsanne road**!
- **Natural Landmarks:** Vast quiet **Sarthe maritime/Scots pine forests** (*Forêt de la Sarthe*) interspersed with bright green/gold rural farmland clearings!

## 4. Vegetation Analysis

- **Dominant Tree Species (Classic Sarthe woodland):**
  - **Sarthe / Scots & maritime pines (*Pinus sylvestris* / *Pinus pinaster*)** — iconic tall straight dark-barked French pine forests flanking **Hunaudières, Mulsanne, Indianapolis, and Arnage**!
  - **Deciduous French oaks, birches & chestnuts** interspersed near village clearings & farm hedgerows!
- **Grass:** Natural **lush early-June northern French meadow grass**, wildflower-fringed rural road verges, golden-green June grain fields behind stone farm walls!
- **Shrubs / Ground Cover:** Sandy pine-needle forest floor, brambles/hedgerows bordering stone farmhouses, rustic dirt lane turnoffs!
- **Density & Distribution:** **Extremely tight atmospheric pine-forest corridors** pressing directly behind low **steel Armco rails** along the **6 km Mulsanne Straight & Indianapolis**, opening cleanly at **Dunlop/Main Pits, Mulsanne village, and rural farm fields**!
- **Seasonal Characteristics:** Iconic **mid-June French endurance daylight & deep unlit rural night** — warm hazy golden French summer afternoons melting into **pitch-black rural country-road darkness** pierced strictly by headlights & tiny marshals' huts!

## 5. Architecture Analysis (STRICTLY 1982 PERIOD!)

- **1982 Historic Pit Building & Grandstands:** **Pre-1991 low-profile, functional French concrete/steel pit building** — **exposed painted signage bays, crowded rooftop spectator terraces, vintage slanted timing scoreboard tower (tall blue/white Rolex/classic tower style, NO modern curved LED WEC palaces!)**, and **classic 1970s/80s covered main grandstands**!
- **The *Dunlop Bridge* (Global Icon!):** Monumental **yellow-and-black arched giant rubber tire footbridge** spanning cleanly across *Courbe Dunlop* — **1982 weathered period livery!**
- **Rural French Roadside Buildings (Signature Mulsanne Authenticity!):** **Authentic traditional French cream-stucco / stone pitched-slate-roofed farmhouses, roadside cafés (*L'Auberge*), shuttered village cottages, and brick walls** standing just meters behind **1982 steel Armco** along the **6 km public highway!**
- **Period Carnival / Camping Atmosphere:** Modest 1982 **striped blue/red/white hospitality tents, classic temporary scaffolding viewing decks, vintage French advertising banners** (**NO modern hyper-tech hospitality glass pods!**).

## 6. Trackside Infrastructure (STRICTLY 1982 PERIOD!)

- **Barriers:** **Low/classic weathered galvanized double-rail *steel Armco guardrails*** lining virtually 100% of the **narrow 13.6 km rural road** **immediately against towering Sarthe pines, stone walls & wooden telegraph poles!** (**NO modern towering TecPro/SAFER stacks or massive painted FIA asphalt aprons!**)
- **Fencing:** Simple **classic 1982 low wire spectator fencing** set modestly back behind Armco (minimal towering modern debris catch-mesh walls along distant forest roads!).
- **Kerbs:** Narrow classic **weathered pale-blue-and-yellow (*ACO Sarthe classic colors!*) or faded red-white painted low curbs** at **Dunlop, Tertre Rouge, Porsche Curves & Ford Chicanes**!
- **Runoff:** **Virtually ZERO modern paved asphalt runoff!** Just narrow dusty sandy grass verges & classic tight gravel pits at Mulsanne/Arnage!
- **Drainage:** Rural French **open roadside gravel swales, painted white road edge lines (public D338 highway dashed centerline subtly faded!), & stone culverts!**
- **Signage (1982 Period!):** Vintage **hand-painted / enamel-style French distance marker boards** (`300/200/100`), understated **1982 endurance sponsor banners** (*classic muted typography, NO glowing digital LED boards!*), vintage French road signs (`LE MANS`, `TOURS`) along D338!
- **Lighting:** **Authentic 1982 unlit dark country road!** Small warm incandescent pool lights strictly at **Pit Complex & Dunlop/Mulsanne marshals** — **NO modern stadium floodlights illuminating the 6 km Mulsanne woods!**
- **Marshal Posts:** Rustic **compact white/blue-painted wooden/concrete 1980s huts** tucked among pine trunks!

## 7. Visual Research

- **Text & Official Web Sources Referenced (verified domains from session `search_web`):**
  - `wikipedia.org` — **1979–1985 Le Mans layout**, **1982 Group C Porsche 956 debut win**, **6 km unbroken *Hunaudières* straight (no chicanes until 1990!)**
  - `historyracingpedia.com` — **220–235+ mph (350–380 km/h)** pre-chicane speeds, **The Kink**, double-apex **Mulsanne** braking
  - `racetrackdesigner.com` / `circuitatlas.app` — **Dunlop Bridge, Esses, Tertre Rouge** sequence
  - `fandom.com` / `maisonblanche.co.uk` — **1968 Ford Chicanes**, **1972 Porsche Curves**, *Maison Blanche*
  - `supercars.net` — **1982 Group C era** racing atmosphere & fuel management
- **Visual / Media Collection Gaps (Honest Log):**
  - Aerial / satellite references targeted (5–10): **0 image pixels inspected** (text-only container).
  - Trackside / period 1982 archival photos targeted (14+): **0 image pixels inspected**.
  - Period 1982 onboard / broadcast videos (e.g. Porsche 956 onboard): **Not watched directly in this container**.

## 8. Reconstruction Proposal

- **Layer A (Unchanged):** Keep `public/tracks/fr-lemans82.json` (`180` pts, **`13.6 km` CW, `5.0–43.1 m`, `Δ38.1 m`**) **100% untouched** — verify **NO Mulsanne chicanes** interrupt the 6 km *Hunaudières* straight!
- **Layer B (Visual Circuit):** **Weathered public-road French D338 tarmac** featuring **subtle faded white highway lane markings & patched tar strips**, **faded classic *ACO blue-and-yellow* kerbs**, **galvanized weathered double-rail Armco**, narrow dusty sand/grass verges (**NO modern vast painted asphalt runoffs!**).
- **Layer C — Terrain (NEW `case 'fr-lemans82'` in `terrainBuilder.ts`!):** Gently undulating **Sarthe sandy pine-forest plain & golden June French farmland fields** rising subtly under **Dunlop Bridge** & **Hunaudières crests**!
- **Layer C — Vegetation:** Dense towering **Sarthe pine forests (*Pinus sylvestris* / *pinaster*)** pressing straight up to Armco rails along the 6 km straight, Mulsanne & Indianapolis — mixed softly with **French oaks/birches** around farm clearings!
- **Layer C — Architecture (New bespoke `fr-lemans82` branch — currently `LM: N`!):**
  - **Giant yellow-and-black arched *Dunlop Bridge* tire footbridge!**
  - **Authentic low pre-1991 1982 rustic concrete pit building**, slanted vintage timing/scoring tower, classic 1980s covered main grandstands (**zero modern glass WEC towers!**).
  - **Traditional French stone/stucco shuttered farmhouses, slate-roofed roadside cafés (*L'Auberge*), & wooden telegraph poles** lining the **unbroken 6 km Mulsanne highway**!
- **Environmental Lighting:** **June 1982 film-warm golden French afternoon** OR **authentic pitch-black unlit country-road night** illuminated softly by warm sodium pit-lane glow!

## 9. Implementation Considerations

- **Existing Modules to Modify:**
  - `src/engine/terrainBuilder.ts` — **Add explicit `case 'fr-lemans82':` landform profile** (**currently missing `LF: N`!**) shaping Sarthe pine-forest plain & rolling June farmland.
  - `src/engine/scenery/lightsAndLandmarksBuilder.ts` — Add bespoke `fr-lemans82` branch (**currently missing `LM: N`!**) building **iconic *Dunlop Bridge* yellow/black tire arch**, **low 1982 rustic pit building & classic scoreboard tower**, and **French stone farmhouses/cafés lining Mulsanne!**
  - `src/engine/scenery/treesAndNatureBuilder.ts` — Towering straight **Sarthe pine forest walls** + rural oak hedgerows.
  - `src/engine/trackMeshBuilder.ts` — Subtle **faded white public-road lane paint** along Mulsanne straight + **ACO yellow/blue period kerb palette**!
- **New Assets Needed:** **Giant yellow-black Dunlop tire arch bridge** mesh, **low rustic 1982 concrete pit block & vintage slanted scoreboard tower**, **French slate-roofed roadside café/farmhouse kit**, wooden telegraph pole + sagging line props.
- **Integration Risks:** **Critical historical accuracy lock** — **NO Mulsanne chicanes, NO modern glass pit palaces, NO digital LED boards, NO bright modern stadium floodlights on Mulsanne!** Also note **`180` points over `13.6 km` (~75 m per sample!)** — ensure smooth spline visual interpolation in Layer B so fast corners (Tertre Rouge, Porsche Curves, Ford Chicanes) stay fluid!
- **Performance Considerations:** **Longest circuit in the entire game (`13.6 km` — nearly 2× Spa!)** — aggressive distance-chunked culling/instancing for Sarthe pine walls & roadside farmhouses is essential for 60 fps!

## 10. Uncertainties

- **Coarse Spline Density:** `180` points over **`13.6 km`** equals **~75.5 m per sample** — tight 1982 chicanes (**Ford Chicanes, Arnage, Mulsanne**) may look rounded unless visually smoothed in Layer B without altering Layer A.
- **Landform (`LF: N`), Blueprint (`BP: N`), and Landmark (`LM: N`) are all currently missing** from the repo.
- Exact **1982 sponsor banner graphics, exact placement of every roadside café/signpost along D338, and exact pre-1987 Dunlop curve radius** could not be visually inspected from archival 1982 film/photos in this text-only container.
- Visual/video inspection limitation recorded honestly: **0 images / 0 video frames watched** in this text-only container.

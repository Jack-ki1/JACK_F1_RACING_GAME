# Circuit Research Dossier — Watkins Glen International (`us-watkins`)

> **Research Status:** Grounded text & repo audit complete (visual/video frame inspection limited — see Sections 7 & 10)  
> **Layer Policy:** Preserve Layer A (`public/tracks/us-watkins.json`) authoritative geometry; upgrade Layers B & C only.

## 1. Circuit Identification

| Field | Value |
|---|---|
| **Name** | Watkins Glen International ("The Glen") |
| **ID** | `us-watkins` |
| **Series / Category** | LibreCorsa · Finger Lakes (`seasonsLabel: LibreCorsa · Finger Lakes`) |
| **Country** | United States |
| **Location** | Dix / Watkins Glen, southern tip of Seneca Lake, Finger Lakes region, New York (`centerLonLat`: `-76.927, 42.337`) |
| **Official Length (Real)** | **5.42 km** (3.40 mi full Grand Prix "Long Course" with Boot; *NASCAR short course is 2.45 mi / 3.94 km*) |
| **Repo Length (`src/data/circuits.ts`)** | `5.43 km` (**~10 m minor match** to full 3.4-mi Long Course!) |
| **Direction** | Clockwise |
| **Selected Configuration** | **Full 11-turn Grand Prix Long Course ("The Boot")** |
| **Historical / Current Version** | Historic American road-racing shrine (hosted US F1 GP 1961–1980; modern repaved classic IMSA endurance venue retaining **iconic blue Armco barriers**) |
| **Repo Coverage** | `public/tracks/us-watkins.json` (`180` pts, `elevationSource: baked`) · Authored Blueprint: **No** · **Landform Profile (`terrainBuilder.ts`): NO** · Bespoke Landmark (`lightsAndLandmarksBuilder.ts`): **No** · Flagship `scene.glb`: **No** |

## 2. Layout Research

- **Track Map Notes:** Classic **"superspeedway of road courses"** — blistering high-speed flowing wide American road course sculpted cleanly into rolling **Finger Lakes hardwood woodland**, defined immediately by **its iconic *bright powder-blue* steel Armco guardrails**, climbing high-G **Esses**, tight **Inner Loop**, and plunging undulating **Boot** loop!
- **Corner Count:** **11 official turns** (full Grand Prix Long Course with Boot).
- **Corner Sequence & Key Names:**
  - **Turn 1 ("The Ninety"):** Wide **descending heavy-braking right-hander** off the main straight; prime start-lap & race overtaking zone!
  - **Turns 2–4 (The Esses):** Signature **legendary high-speed sweeping uphill sequence** threading aggressively between **blue Armco walls and overhanging forest canopy**!
  - **Backstretch:** Long fast uphill straightaway launching toward the Inner Loop.
  - **Inner Loop ("Bus Stop"):** Tight heavy-braking right-left-right-left kerb-hopping chicane inserted before the Outer Loop.
  - **Turn 5 (Outer Loop):** Wide sweeping long high-speed right-hander leading downhill into **The Boot**!
  - **The Boot Extension (Turns 6–9 — Signature Long-Course Icon!):**
    - **Turn 6 (The Chute / Boot entry):** Steep plunging downhill left/right transition.
    - **Turn 7 (The Heel):** Fast sweeping right-hand turn entering the far wooded tip.
    - **Turn 8 (The Toe):** Tight slow hairpin/sweeper at the bottom of the forest valley!
    - **Turn 9 (The Lace / Boot exit):** Steep climbing uphill left-right winding sequence roaring back onto the main loop!
  - **Turn 10:** Fast wide sweeping left-hand curve beneath grandstands.
  - **Turn 11:** Sweeping uphill right-hander catapulting past historic grandstands onto the start-finish straight!
- **Straights:** Front start/finish straight, long fast **Backstretch**, short Chute exit.
- **Chicanes:** Inner Loop ("Bus Stop").
- **Hairpins:** Turn 8 (**The Toe**).
- **Pit-Lane Configuration:** Straight pit lane inside main straight flanked by classic low-slung American garage buildings & covered race control tower.
- **Banking:** Natural rolling road cambers & subtle corner banking (Turn 1 bowl, Turn 5 Outer Loop, Turn 10).
- **Elevation:** Real-world **~35–43 m (115–141 ft)** vertical rollercoaster lap variation (plateau base sits at **~320–350 m ASL** above Seneca Lake; some broader references cite up to ~50 m!). Repo metadata `elevationDeltaM: 42m`; baked `public/tracks/us-watkins.json` spans **`5.0 m .. 49.5 m` (`Δ44.5 m`) — great match to true rollercoaster relief!**

## 3. Geographical Analysis

- **Terrain:** Glacially carved **Finger Lakes upland plateau** (~320–350 m ASL) towering steeply above the deep narrow glacial trench of **Seneca Lake** to the east/northeast.
- **Hills / Valleys:** Sweeping **rolling wooded ridges & deep glacial gullies**, highlighted by steep drops entering **The Boot** and dramatic uphill climbs through **The Esses**!
- **Coastline / Lakes / Rivers:** **Seneca Lake** sits down in the valley north/east (subtle distant lake glimpse beyond ridge trees — NOT immediately trackside!).
- **Nearby Settlements:** Small historic village of **Watkins Glen** down by the lake, scattered New York farms, wooden barns, vast grassy/wooded weekend RV camping fields surrounding the track perimeter!
- **Natural Landmarks:** Endless rolling **upstate New York Finger Lakes hardwood hills** receding into pale cool blue horizons!

## 4. Vegetation Analysis

- **Dominant Tree Species (Verified Finger Lakes hardwood ecology):**
  - **Sugar & red maple (*Acer saccharum* / *Acer rubrum*)** — tall lush broad canopies (brilliant green in summer, **spectacular burnt orange/crimson/gold highlights in early autumn!**).
  - **American beech (*Fagus grandifolia*)** — smooth silver-barked tall deciduous stands.
  - **Eastern hemlock (*Tsuga canadensis*)** — dark evergreen conifers mixed along cool damp shaded gullies inside **The Boot**!
- **Grass:** Rich **cool damp upstate New York meadow turf** carpeting infields, camping hills, and wide open sightline clearings around T1, T10, and T11!
- **Shrubs / Ground Cover:** Dense forest understory ferns, hillside wildflowers, gravel service roads weaving between wooded RV campsites.
- **Density & Distribution:** **Thick layered hardwood + hemlock forest walls** enveloping **The Boot, Outer Loop, and Backstretch**, opening broadly around **Front Straight, Turn 1, Esses hill, and Turns 10–11 grandstands**.
- **Seasonal Characteristics:** Iconic summer IMSA endurance lush green OR crisp **late-September / early-October Finger Lakes autumn foliage** (subtle amber/crimson/gold maple crowns contrasting breathtakingly against **powder-blue Armco walls!**).

## 5. Architecture Analysis

- **Classic American Pit Building & Control Tower:** Clean traditional white/red-trim low-slung American pit garages, **towering vertical glass race control / media tower**, and paddock garage bays packed closely with vintage/endurance transporters.
- **Historic Grandstands:** Iconic **covered aluminium & steel American grandstands** wrapping **Turn 1 (*Argetsinger* / Turn 1 Stands), Main Straight (*Frontstretch*), Turn 10 (*Seneca*), Turn 11 (*Ninety* / *Jackie Stewart*)**, plus sprawling **trackside hillside RV camping decks**!
- **Pedestrian Crossover Bridges:** Classic bold white/blue **steel truss sponsor bridges** spanning the **Frontstretch, Esses exit, and Turn 10**!
- **Perimeter Context:** Low-rise white metal trackside tech sheds, **traditional red-painted upstate NY barns** in distant farmland clearings.

## 6. Trackside Infrastructure

- **Barriers (GLOBAL VISUAL SIGNATURE!):** **Unmistakable bright *THE GLEN* powder-blue/cyan-blue painted double/triple-rail steel Armco guardrails** running tightly around nearly the ENTIRE 5.42 km lap (**NO generic silver rails!** — instant track identification!).
- **Fencing:** Tall permanent steel catch fencing mounted directly behind close blue Armco walls along grandstands and bridges.
- **Kerbs:** Classic **bright yellow-and-blue / red-white-blue American painted kerbs** (distinctive high-contrast apex curbing inside Inner Loop Bus Stop & Esses!).
- **Runoff:** Signature **old-school narrow grass verges & tight paved asphalt runoff strips** framed immediately by unforgiving blue Armco — minimal European desert gravel expanse!
- **Drainage:** Upstate NY asphalt crown ditches & hillside rock culverts clearing heavy rain runoff.
- **Signage:** Bold classic blue/white/red *"WATKINS GLEN INTERNATIONAL"* gantry bridges, distance markers, crisp numbered corner boards.
- **Lighting:** Daylight historic road course — no night stadium floodlight towers.
- **Marshal Posts:** Compact white/blue flagged wooden/steel booths tucked directly behind blue Armco guardrails.

## 7. Visual Research

- **Text & Official Web Sources Referenced (verified domains from session `search_web`):**
  - `theglen.com` — Official **11-turn full Grand Prix circuit**
  - `wikipedia.org` — Watkins Glen history (1961–1980 US GP, IMSA 6 Hours), Seneca Lake / Dix NY
  - `nascar.com` — **115–141 ft (~35–43 m) elevation**, T1 plunging right, climbing Esses, Inner Loop Bus Stop
  - `f1-fansite.com` — Finger Lakes forest, 100–164 ft (~30–50 m) elevation notes
  - `driver61.com` / `wikimedia.org` / `supercars.net` — **Boot sub-sections: Heel, Toe, Chute, Outer Loop**
  - `locktonmotorsports.com` — Track elevation profile details
  - `maplogs.com` / `racingarchives.org` — **~320–350 m ASL plateau base** above Seneca Lake
- **Visual / Media Collection Gaps (Honest Log):**
  - Aerial / satellite references targeted (5–10): **0 image pixels inspected** (text-only container).
  - Trackside / vegetation / architecture / corner photos targeted (14+): **0 image pixels inspected**.
  - Onboard / broadcast videos: **Not watched directly in this container**.

## 8. Reconstruction Proposal

- **Layer A (Unchanged):** Keep `public/tracks/us-watkins.json` (`180` pts, `5.43 km` CW, `5.0–49.5 m`, `Δ44.5 m`) untouched.
- **Layer B (Visual Circuit):** Sleek **dark smooth repaved American tarmac** bordered **tightly by unmistakable bright *powder-blue* painted steel Armco guardrails**, crisp **blue-and-yellow / red-white-blue kerbs**, and narrow green grass verges!
- **Layer C — Terrain (NEW `case 'us-watkins'` in `terrainBuilder.ts`!):** Sculpt classic rolling **Finger Lakes upland hardwood hills & deep Boot valley gullies** with distant cool-blue ridge layers (plus optional subtle valley-bottom shimmer glimpse of **Seneca Lake** far north/east!).
- **Layer C — Vegetation:** Dense rich mix of **maple (*Acer*), American beech (*Fagus grandifolia*), and dark eastern hemlock (*Tsuga canadensis*)** — add subtle **warm amber/gold/crimson early-autumn maple accents** contrasting starkly against **bright powder-blue Armco walls!**
- **Layer C — Architecture (New bespoke `us-watkins` branch — currently `LM: N`!):** Traditional white/blue American pit garages & vertical control tower, classic covered grandstands wrapping T1/T10/T11, **white/blue steel truss sponsor footbridges**, subtle hillside RV/camper clusters, and distant red New York farm barns.
- **Environmental Lighting:** Crisp clear **early-autumn upstate New York sunlight** — rich golden afternoon slant lighting up maple canopies and glinting cleanly down **blue Armco ribbons**!

## 9. Implementation Considerations

- **Existing Modules to Modify:**
  - `src/engine/terrainBuilder.ts` — **Add explicit `case 'us-watkins':` landform profile** (**currently missing `LF: N`!**) sculpting dramatic rolling Finger Lakes woodland ridges & Boot gullies.
  - `src/engine/trackMeshBuilder.ts` — Support **track-specific bright powder-blue Armco guardrail tint** inside Layer B for `us-watkins` (huge instant authenticity payoff!).
  - `src/engine/scenery/treesAndNatureBuilder.ts` — Maple + beech + dark hemlock mixed forest palette (with optional subtle early-autumn amber/crimson crowns!).
  - `src/engine/scenery/lightsAndLandmarksBuilder.ts` — Add bespoke `us-watkins` branch (**currently missing `LM: N`!**) for American control tower, truss crossover bridges & classic paddock.
- **New Assets Needed:** Powder-blue Armco rail PBR material variant, American truss pedestrian bridge, maple/beech/hemlock multi-hue crown scatter, classic red farm barn backdrop prop.
- **Integration Risks:** **Keep `us-watkins` visually distinct from `us-roadamerica`!** *Watkins Glen = bright **powder-blue Armco** + tight Inner Loop/Boot + maple/hemlock Finger Lakes subtle autumn hues; Road America = **white/silver Armco** + huge sprawling Kettle Moraine pine/oak Wisconsin meadows + famous **Canada Corner & Kink** + multi-sponsor bridges!*
- **Performance Considerations:** Dense 5.43 km forest wall uses instanced maple/hemlock LOD clusters with low-poly ridgeline cards behind foreground canopy.

## 10. Uncertainties

- **Landform (`LF: N`), Blueprint (`BP: N`), and Landmark (`LM: N`) are all currently missing** from the repo.
- Repo lists `5.43 km` vs real `5.42 km` (negligible 10 m rounding).
- Exact placement of RV camping terraces & specific current sponsor logos on truss bridges could not be visually inspected from recent aerial/onboard frames in this text-only container.
- Visual/video inspection limitation recorded honestly: **0 images / 0 video frames watched** in this text-only container.

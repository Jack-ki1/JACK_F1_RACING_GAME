# Circuit Research Dossier — Goodwood Motor Circuit (`gb-goodwood`)

> **CRITICAL HISTORICAL LOCK: STRICT 1948–1966 PERIOD AUTHENTICITY ("LIVING MUSEUM"!)**  
> **DO NOT** populate Goodwood with **modern Formula 1 glass hospitality palaces, futuristic carbon-steel towers, massive blue asphalt runoff plains, digital LED boards, or tall night stadium floodlights!** Every building, pit box, grass bank, and sign must honor **1950s–60s British Goodwood Estate & Revival heritage!**  
> **Research Status:** Grounded text & repo audit complete (visual/video frame inspection limited — see Sections 7 & 10)  
> **Layer Policy:** Preserve Layer A (`public/tracks/gb-goodwood.json`) authoritative geometry; upgrade Layers B & C only.

## 1. Circuit Identification

| Field | Value |
|---|---|
| **Name** | Goodwood Motor Circuit |
| **ID** | `gb-goodwood` |
| **Series / Category** | LibreCorsa · Classic Airfield (`seasonsLabel: LibreCorsa · Classic Airfield`) |
| **Country** | United Kingdom |
| **Location** | Goodwood Estate, Chichester, West Sussex, England (`centerLonLat`: `-0.758, 50.859`) |
| **Official Length (Real)** | **3.809 km** (2.367 miles — **virtually unchanged since opening 1948 + 1952 Chicane!**) |
| **Repo Length (`src/data/circuits.ts`)** | `3.809 km` |
| **Direction** | Clockwise |
| **Selected Configuration** | Historic **7-named-section classic airfield road course** (with **1952 Chicane** preceding start-finish!) |
| **Historical / Current Version** | Built on **WWII RAF Westhampnett perimeter track (est. 1941)**; racing began **Sept 18, 1948**; preserved authentically today for **Goodwood Revival & Members' Meeting**! |
| **Repo Coverage** | `public/tracks/gb-goodwood.json` (`164` pts, `elevationSource: baked`) · Authored Blueprint: **No** · **Landform Profile (`terrainBuilder.ts`): NO** · Bespoke Landmark (`lightsAndLandmarksBuilder.ts`): **No** · Flagship `scene.glb`: **No** |

## 2. Layout Research

- **Track Map Notes:** Fast, sweeping, **deceptively exposed 3.809 km former WWII fighter-airfield perimeter track** wrapped closely in **grassy earth safety banks, vintage red-brick & timber pits, low period white-painted picket rails, and towering historic South Downs trees** — **NO modern gravel seas or glass stadiums!**
- **Corner Count:** **7 iconic historic named sections** (counting Chicane sub-turns separately ~9–11 steering events).
- **Corner Sequence & Key Names (Clockwise):**
  - **Main Straight (*Pit Straight*):** Fast classic run straight past the **Grade-II listed red-brick & cream timber period pits** & historic whitewashed control tower!
  - **Madgwick:** Medium-high-speed sweeping right-hand curve coming immediately off the main straight (vital rhythm opener!).
  - **Fordwater:** Blistering **fast sweeping flat-out right-hand bend** dipping gently beside open grassy airfield!
  - **St Mary's:** Iconic **technical multi-apex right-left undulating complex** bordered closely by grassy banks & mature woodland trees!
  - **Lavant Straight:** Long fast flat-out blast stretching along the western estate edge (>150 mph in historic racers!).
  - **Lavant Corner:** Tight right-angle heavy-braking right-hand corner (prime overtaking spot!).
  - **Woodcote:** Legendary **high-commitment sweeping final right-hand curve** demanding classic bravery!
  - **The Chicane (added 1952):** Tight slow **brick-wall-flanked left-right-left slowdown sequence** right in front of historic pits & spectators before crossing the finish line!
- **Straights:** Pit Straight, fast **Lavant Straight**, sweeping Fordwater→St Mary's run.
- **Chicanes:** **The Chicane** (added 1952 right beside iconic brick wall!).
- **Hairpins:** None classic (tight braking at Lavant & Chicane).
- **Pit-Lane Configuration:** **Iconic intimate Grade-II listed historic red-brick & white-timber period pit boxes** positioned close to the grass edge with traditional hand-painted signboards (**NO massive glass F1 garages!**).
- **Banking:** Flat WWII airfield perimeter camber with gentle classic crown undulations at St Mary's!
- **Elevation (SEVERE REPO DEFECT!!):** Real-world former airfield sits nearly flat on the **Sussex coastal plain** with **subtle ~10–12 m undulations**! **Repo metadata correctly states `elevationDeltaM: 12m`, YET `public/tracks/gb-goodwood.json` bakes an INSANELY EXAGGERATED `5.0 m .. 103.5 m` (`Δ98.5 m` — MORE THAN 8× REAL HEIGHT, HIGHER THAN SPA-FRANCORCHAMPS!!)**!

## 3. Geographical Analysis

- **Terrain:** **Flat-to-gently-undulating *West Sussex coastal plain*** tucked immediately south of the **rolling *South Downs National Park* chalk escarpment**!
- **Hills / Valleys:** **Flat airfield core** (containing **active grassy Chichester/Goodwood Aerodrome inside the track loop!** — small vintage aircraft occasionally park in center grass!). Distant **smooth pale-green chalk ridge of the *South Downs* (including *The Trundle* hillfort!)** rises softly far to the north!
- **Coastline / Lakes / Rivers:** Inland coastal plain (~8–10 km north of English Channel coast — no sea directly visible at ground level!).
- **Nearby Settlements:** Classic **Goodwood Estate** stone/brick cottages, **historic *Goodwood House* parkland** north toward the Downs, quaint West Sussex hedgerow villages (*Westhampnett*, *Chichester*).
- **Natural Landmarks:** Iconic smooth sweeping **chalk hills of the *South Downs*** gently framing the northern horizon!

## 4. Vegetation Analysis

- **Dominant Tree Species (Verified Goodwood Estate & South Downs ecology):**
  - **European beech (*Fagus sylvatica*)** — iconic mature **South Downs chalk-ridge beech hangers & park avenues**!
  - **Pedunculate oak (*Quercus robur*)** — ancient veteran Estate oaks framing fields!
  - **Hawthorn (*Crataegus monogyna*)** — classic trimmed Sussex field hedgerows & scrub edges (with blackthorn, hazel, dogwood)!
  - **Sweet chestnut & London plane** heritage estate specimens!
- **Grass:** Rich **damp pale-emerald *chalk grassland* turf** across the entire flat active **grass airfield infield**, track verges, and gentle grassy earth banking (**wildflowers & soft neutral-chalk turf!**).
- **Shrubs / Ground Cover:** Traditional clipped green Sussex hedgerows, weathered white timber fencing, wild rough airfield grass borders.
- **Density & Distribution:** **Ultra-open breezy historic grass airfield center**, framed loosely around the outer perimeter by **mature veteran beech/oak clumps & neat hawthorn hedgerows**, opening north toward smooth pale-green **South Downs chalk ridges**!
- **Seasonal Characteristics:** Signature **crisp early-September *Goodwood Revival* late-summer light** — gentle pale-blue southern English sky with soft puffy clouds, warm golden low sun raking long shadows across red-brick pits & grassy earth banks!

## 5. Architecture Analysis (STRICTLY HISTORIC BRITISH ESTATE!)

- **Historic Grade-II Red-Brick & Timber Pit Lane (Global Icon!):** Intimate single/two-storey **warm red-brick arches, white-painted timber roof beams, slate roofs, vintage painted team bay fascias & period clock/scoreboard** (**NO modern glass boxes!**).
- **Iconic *Jackie Stewart / Woodcote / Lavant / Madgwick* Period Pavilions & Grandstands:** Charming **traditional painted cream-and-green wood-and-corrugated-iron/steel *1950s–60s British racecourse grandstands*** (**canvas awnings, scalloped bunting, period pitched roofs!**).
- **Historic Airfield Control Tower (*RAF Westhampnett*):** Modest whitewashed brick **WWII airfield control tower** with crisp green-trimmed upper observation windows!
- **Goodwood Chicane Brick Wall:** Iconic weathered **low red-brick garden-style chicane wall** lining the 1952 chicane exit!
- **Estate Context:** Distant parked **vintage grass-strip propeller aircraft / timber airfield hangars** inside the flat grassy center infield!

## 6. Trackside Infrastructure (STRICTLY 1950s–60s HERITAGE!)

- **Barriers (Unmistakable Historic Identity!):** **Classic *grassed earthen safety banks*** backed by **vintage white-painted wooden posts, rustic tire walls, traditional woven *straw-bale / heritage timber* accents, and subtle low heritage steel rails** (**ZERO massive modern concrete urban canyon walls!**).
- **Fencing:** Low understated vintage wire/picket spectator fencing atop grassy banks (**NO towering modern Abu Dhabi catch-fence cages!**).
- **Kerbs:** Very low **subtle weathered painted *white-edge / classic minimal vintage concrete* kerbs** (flush old-school road edges!).
- **Runoff:** **Soft lush damp English grass verges** straight off the asphalt edge leading gently into sloped earthen banks!
- **Drainage:** Minimal flat rural grassy airfield soakaways & old concrete drain grates.
- **Signage (Period 1950s–60s!):** **Hand-painted heritage cream-and-British-Racing-Green (*BRG*) wooden corner boards** (`MADGWICK`, `FORDWATER`, `ST MARY'S`, `LAVANT`, `WOODCOTE`, `CHICANE`), understated vintage enamel sponsor placards (**NO glowing digital LED ribbons!**).
- **Lighting:** Pure **soft English late-summer daylight** — ZERO stadium floodlights!
- **Marshal Posts:** Charming tiny **white-painted wooden hut boxes** topped with traditional bunting flags!

## 7. Visual Research

- **Text & Official Web Sources Referenced (verified domains from session `search_web`):**
  - `wikipedia.org` — **RAF Westhampnett (1941)**, opened **Sept 18, 1948**, **1952 Chicane**, Woodcote & historic racing
  - `galaperformance.co.uk` — **~2.4 mi (3.8 km)** CW, Revival & Members' Meeting heritage
  - `dg-edge.com` — **~10 m (33 ft) flat elevation change**
  - `motorsportmagazine.com` — Historic road-course feel, Tony Gaze & 9th Duke of Richmond origins, 1952 Chicane
  - `saloneevents.co.uk` — **Fordwater, St Mary's, Lavant Straight (>150 mph)**
  - `goodwood.com` / `southdowns.gov.uk` / `sussexwildlifetrust.org.uk` / `jncc.gov.uk` — **Verified Goodwood Estate & South Downs ecology**: **chalk grassland (*The Trundle*), beech (*Fagus sylvatica*), pedunculate oak (*Quercus robur*), hawthorn (*Crataegus monogyna*)**, historic airfield rough turf!
- **Visual / Media Collection Gaps (Honest Log):**
  - Aerial / satellite references targeted (5–10): **0 image pixels inspected** (text-only container).
  - Trackside / Revival archival photos targeted (14+): **0 image pixels inspected**.
  - Onboard / broadcast videos: **Not watched directly in this container**.

## 8. Reconstruction Proposal

- **Layer A (Unchanged):** Keep `public/tracks/gb-goodwood.json` (`164` pts, `3.809 km` CW, **`5.0..103.5 m`!**) untouched during Section 2! **HOWEVER, FLAG THE EXTREME `Δ98.5 m` BAKED ELEVATION BUG (`103.5 m` vs real `10–12 m`!) AS THE #1 MOST URGENT LAYER A DEFECT IN THE ENTIRE 32-CIRCUIT PROJECT!**
- **Layer B (Visual Circuit):** Classic **weathered pale-grey fine British tarmac** with **subtle minimal flush white edge lines/vintage kerbs**, **lush green grass verges** right outside tarmac, **low weathered red-brick wall flanking the 1952 Chicane**, and **traditional earthen safety banks!**
- **Layer C — Terrain (NEW `case 'gb-goodwood'` in `terrainBuilder.ts`!):** Flat breezy **active grass airfield center** framed softly far to the north by smooth pale-green **rolling chalk hills of the *South Downs* (*The Trundle*)**!
- **Layer C — Vegetation:** Heritage **veteran pedunculate oaks + beech hangers + clipped Sussex hawthorn hedgerows** bordering perimeter fields (**zero pine plantations, zero desert palms, zero tropical flora!**).
- **Layer C — Architecture (New bespoke `gb-goodwood` branch — currently `LM: N`!):**
  - **Intimate Grade-II listed red-brick, slate-roof & cream-timber period pit boxes!**
  - **Classic 1950s cream-and-British-Racing-Green (*BRG*) pitched-roof grandstands with scalloped awning bunting!**
  - **Modest whitewashed WWII RAF Westhampnett control tower & distant timber airfield hangars** inside the grass infield!
- **Environmental Lighting:** Crisp warm **early-September southern English *Goodwood Revival* late-afternoon light** — soft painterly sky, warm amber glow across historic red brick & lush chalk-downland turf!

## 9. Implementation Considerations

- **Existing Modules to Modify:**
  - `src/engine/terrainBuilder.ts` — **Add explicit `case 'gb-goodwood':` landform profile** (**currently missing `LF: N`!**) shaping **flat grassy airfield core + gentle distant northern South Downs chalk ridge!**
  - `src/engine/scenery/lightsAndLandmarksBuilder.ts` — Add bespoke `gb-goodwood` branch (**currently missing `LM: N`!**) featuring **red-brick/timber historic pits, BRG/cream 1950s grandstands, WWII control tower, Chicane red-brick wall, and timber infield hangars!**
  - `src/engine/scenery/treesAndNatureBuilder.ts` — Veteran oak + beech clumps + Sussex hawthorn hedgerows!
  - `src/engine/trackMeshBuilder.ts` — Period minimal kerbs, grassed earthen banks & vintage white rail barriers (**suppress modern F1 LED gantries/glass pits completely!**).
- **New Assets Needed:** **Red-brick & cream-timber Grade-II pit lane block**, **1950s cream-and-BRG pitched grandstand with bunting**, **whitewashed WWII control tower**, **timber airfield hangar**, **hand-painted BRG/cream corner boards**, **low brick Chicane wall**.
- **Integration Risks:** **#1 MOST SEVERE REPO DEFECT:** `public/tracks/gb-goodwood.json` bakes **`5.0..103.5 m` (`Δ98.5 m`)** on a **flat WWII airfield (`~10–12 m` real!)** — driving it feels like climbing a mountain! **Strongly escalate for approved Layer A elevation re-bake in Stage 3!**
- **Performance Considerations:** Ultra-compact `3.809 km` airfield footprint keeps draw budget super light for crisp historic red-brick/bunting textures and mature oak silhouettes!

## 10. Uncertainties

- **#1 CRITICAL Baked Elevation Defect:** Metadata states **`12 m`** (matching real ~10–12 m flat WWII airfield), yet `public/tracks/gb-goodwood.json` bakes **`5.0..103.5 m` (`Δ98.5 m` — 8.2× higher than reality, steeper than Spa!)**.
- **Landform (`LF: N`), Blueprint (`BP: N`), and Landmark (`LM: N`) are all currently missing** from the repo.
- Exact corner-by-corner heritage sponsor paint/bunting details vary between Members' Meeting and Goodwood Revival weekends and could not be visually verified from archival photos/videos in this text-only container.
- Visual/video inspection limitation recorded honestly: **0 images / 0 video frames watched** in this text-only container.

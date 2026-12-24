# Circuit Research Dossier — Valencia Ricardo Tormo (`es-valencia`)

> **Research Status:** Grounded text & repo audit complete (visual/video frame inspection limited — see Sections 7 & 10)  
> **Layer Policy:** Preserve Layer A (`public/tracks/es-valencia.json`) authoritative geometry; upgrade Layers B & C only.

## 1. Circuit Identification

| Field | Value |
|---|---|
| **Name** | Circuit de la Comunitat Valenciana Ricardo Tormo |
| **ID** | `es-valencia` |
| **Series / Category** | LibreCorsa · Stadium Bowl (`seasonsLabel: LibreCorsa · Stadium Bowl`) |
| **Country** | Spain |
| **Location** | Cheste, Hoya de Buñol (~20 km west of Valencia) (`centerLonLat`: `-0.629, 39.486`) |
| **Official Length (Real)** | **4.005 km** (2.489 miles) |
| **Repo Length (`src/data/circuits.ts`)** | `4.005 km` |
| **Direction** | **Counter-clockwise** |
| **Selected Configuration** | Full **14-turn Grand Prix circuit** (5 right / 9 left; opened September 1999) |
| **Historical / Current Version** | Purpose-built **motorsport "stadium theatre"** named after Valencian two-time 50cc World Champion **Ricardo Tormo** (famous MotoGP season-finale amphitheater!) |
| **Repo Coverage** | `public/tracks/es-valencia.json` (`180` pts, `elevationSource: baked`) · Authored Blueprint: **No** · **Landform Profile (`terrainBuilder.ts`): NO** · Bespoke Landmark (`lightsAndLandmarksBuilder.ts`): **No** · Flagship `scene.glb`: **No** |

## 2. Layout Research

- **Track Map Notes:** Compact, intensely twisting **anti-clockwise Spanish motorsport *stadium bowl*** — explicitly engineered as a **360° spectator theatre** where **towering continuous curved concrete-and-steel grandstands wrap almost entirely around the perimeter** so fans can see nearly the entire lap simultaneously!
- **Corner Count:** **14 turns** (counter-clockwise: **9 left-hand, 5 right-hand**).
- **Corner Sequence & Key Names:**
  - **Main Straight (~876 m):** Long fast straight framed tightly by the **Main/Box Grandstand wall & towering curved stadium rim**!
  - **Turn 1 (*Curva Jorge Martínez Aspar*):** Fast sweeping left-hand curve off the main straight.
  - **Turn 2 (*Curva Michael Doohan*):** Tight slow left-hand braking hairpin (#1 overtaking point!).
  - **Turn 3:** Accelerating slight left bend curving past outer gravel.
  - **Turn 4 (*Curva Nico Terol*):** Tricky first right-hand corner after long string of lefts.
  - **Turn 5:** Continuing right-hand sweep climbing subtly along the dry hillside rim.
  - **Turn 6 (*Curva Ángel Nieto*):** Slow tight left-hand hairpin/choke anchor inside the bowl.
  - **Turn 7 (*Curva de la Afición* — "Corner of the Fans"):** Dramatic tight corner grazing **closest to the colossal towering fan grandstands**!
  - **Turn 8 (*Curva Bernat Martínez*):** Technical off-camber corner entering the slow infield complex.
  - **Turns 9–10:** Tight twisting left-right infield rhythm bends.
  - **Turn 11 (*Curva Adrián Campos*):** Flowing left-hand corner honoring late Valencian F1 driver & team boss.
  - **Turns 12–13:** Fast sweeping left-hand double curve whipping back beneath the stadium tiers!
  - **Turn 14:** Final sharp tight left-hand exit corner launching onto the 876 m straight!
- **Straights:** **~876 m Main Straight** (short connecting straights between bowl hairpins).
- **Chicanes:** T9–10 tight infield complex.
- **Hairpins:** Doohan (T2), Ángel Nieto (T6), T14 final exit hairpin.
- **Pit-Lane Configuration:** Straight pit lane inside the main straight backed by crisp sleek **modern white/blue/grey Valencian pit building & paddock plaza**.
- **Banking:** Subtle natural stadium bowl camber (flat-to-gentle undulations).
- **Elevation:** Real-world **modest ~12–19 m bowl undulation** (repo metadata `elevationDeltaM: 24m`). **CRITICAL Repo Defect:** baked `public/tracks/es-valencia.json` is **COMPLETELY DEAD FLAT (`5.0 m .. 5.0 m`, `Δ0.0 m`!!)** — **100% of Valencia's subtle bowl elevation variation is missing in Layer A!**

## 3. Geographical Analysis

- **Terrain:** Dry **inland Mediterranean plateau & low limestone valley** (*Hoya de Buñol*, Cheste) just west of Valencia city & the Mediterranean coast.
- **Hills / Valleys:** Gently rising **dry rocky terracotta/ochre Spanish hills** backing the stadium bowl on the outer north/west perimeter, giving crisp sunlit backdrop ridges behind towering concrete grandstand walls!
- **Coastline / Lakes / Rivers:** Inland dry interior basin (Mediterranean coast sits ~25 km east beyond flat agricultural plains).
- **Nearby Settlements:** Small whitewashed/terracotta **Valencian hill town of Cheste**, rural **orange/citrus orchard plots**, scattered **olive farms**, industrial logistics corridors along the A-3 highway.
- **Natural Landmarks:** Sun-baked pale ochre **Sierra / interior Valencian limestone ridges** framing the outer rim behind the giant stadium bowl!

## 4. Vegetation Analysis

- **Dominant Tree Species (Verified dry interior Valencian Mediterranean ecology):**
  - **Aleppo pine (*Pinus halepensis*)** — scattered dark-green resinous pines dotting dry outer ridges!
  - **Olive groves (*Olea europaea*)** — silvery-green gnarled orchard rows across surrounding rural valleys!
  - **Orange / citrus orchards (*Citrus × sinensis*)** — classic bright-green compact rounded orchard trees framing lower agricultural plains outside the stadium!
- **Grass:** Sparse **dry straw-gold / muted olive Mediterranean turf** (nearly zero lush bright-green northern European lawn outside narrow infield strips!).
- **Shrubs / Ground Cover:** Drought-tough aromatic **Mediterranean scrub (rosemary, thyme, gorse)**, exposed pale **cream-ochre calcareous soil & gravel** ringing the stadium exterior!
- **Density & Distribution:** **Open stark sunlit concrete/gravel inside the towering stadium bowl**, bordered externally by **dry scrub hills, olive groves, pine pockets, and geometric citrus orchards**.
- **Seasonal Characteristics:** Iconic warm crisp **Valencian autumn sunshine (November MotoGP finale!)**: vivid low golden Iberian sun, clear azure skies, long sharp architectural shadows sweeping dramatically across the giant horseshoe stadium bowl!

## 5. Architecture Analysis

- **360° Stadium Bowl Grandstand Amphitheater (GLOBAL SIGNATURE ICON!):** Unlike spread-out road courses, **Circuit Ricardo Tormo is literally a *colossal open-air motorsport coliseum***! **Continuous towering horseshoe-curved concrete-and-steel grandstands** (painted boldly in **iconic *Valencian yellow, blue, red & orange* seating color bands!** — capacity **~120,000–150,000**) wrap tightly around almost the entire 4.005 km bowl!
- **Pit Building & Paddock:** Crisp modern **sleek white-and-blue rectangular pit garage block** with glazed upper hospitality boxes, Valencia crest panels, and compact flat **race control tower**.
- **Perimeter Context:** Vast dry pale-gravel spectator parking aprons, subtle **terracotta-roofed Cheste rural farmhouses**, low white Mediterranean warehouse sheds.

## 6. Trackside Infrastructure

- **Barriers:** Continuous steel Armco guardrails and concrete retaining walls backing **wide classic MotoGP gravel traps**, paired with air-fence/TecPro safety zones.
- **Fencing:** Tall continuous permanent catch fencing tightly fronting **every towering continuous stadium grandstand band**!
- **Kerbs:** Iconic **bold *blue, yellow & white* / *red-white* painted Spanish kerbs** echoing **Comunitat Valenciana regional colors** (**distinct from Barcelona's red-yellow & Jerez/Madring palettes!**).
- **Runoff:** Signature **very wide pale-buff/tan MotoGP gravel traps** ringing every corner outside crisp asphalt aprons!
- **Drainage:** Dry-climate Mediterranean concrete slot drains & hillside channel gutters.
- **Signage:** Bold yellow/blue/red *"CIRCUIT RICARDO TORMO"* overhead start-finish gantry, crisp corner nameboards (*Aspar*, *Doohan*, *Nieto*, *Afición*, *Campos*).
- **Lighting:** Bright pure **Mediterranean daylight venue** — zero night stadium floodlights!
- **Marshal Posts:** Compact clean white/orange permanent booths integrated cleanly along gravel edges.

## 7. Visual Research

- **Text & Official Web Sources Referenced (verified domains from session `search_web`):**
  - `circuitricardotormo.com` — Official corner names (**Aspar, Doohan, Terol, Nieto, Afición, Bernat Martínez**)
  - `circuitatlas.app` — **Turn 11 Adrián Campos**, complete named corner sequence, elevation notes
  - `wikipedia.org` — **4.005 km**, opened Sept 1999, **876 m main straight**, Ricardo Tormo heritage
  - `racingcircuits.info` — Purpose-built **"motorsport theatre"** in Hoya de Buñol, Cheste
  - `motogpvalencia.com` — **120,000–150,000 stadium seating**, panoramic all-track views
  - `cuoresportivo.com` — Anti-clockwise, 12–13 m uniform width, technical agility layout
  - `tech3racing.fr` — **14 turns (5R/9L)**
  - `51gt3.com` — Modest ~12–19 m real elevation change
  - `racetrack.events` — Continuous **horseshoe stadium bowl** configuration
  - `mapcarta.com` — Dry interior Valencian agricultural setting
- **Visual / Media Collection Gaps (Honest Log):**
  - Aerial / satellite references targeted (5–10): **0 image pixels inspected** (text-only container).
  - Trackside / vegetation / architecture / corner photos targeted (14+): **0 image pixels inspected**.
  - Onboard / broadcast videos: **Not watched directly in this container**.

## 8. Reconstruction Proposal

- **Layer A (Unchanged):** Keep `public/tracks/es-valencia.json` (`180` pts, `4.005 km` CCW, **`5.0..5.0 m`!**) untouched in Section 2. **FLAG `Δ0.0 m` COMPLETELY FLAT baked defect vs real `~12–19 m` (metadata `24 m`) as a top Stage 3 elevation-fix candidate!**
- **Layer B (Visual Circuit):** Clean warm-grey **dry Iberian tarmac** framed by **bold Valencian blue/yellow/red kerbs** and **wide pale-buff MotoGP gravel traps**!
- **Layer C — Terrain (NEW `case 'es-valencia'` in `terrainBuilder.ts`!):** Even while Layer A remains flat, **dramatically sculpt the *outer stadium rim & surrounding Cheste hills*!** Build **pale ochre/terracotta limestone ridges** rising gracefully *behind* the towering curved grandstands so the venue visually reads as a **colossal Mediterranean amphitheater bowl** (**NOT a flat featureless green disc!**).
- **Layer C — Vegetation:** Strictly authentic **dry Valencian flora** outside the stadium bowl — scattered **Aleppo pines**, silvery **olive-grove rows**, compact **orange-citrus orchard grids**, and low **aromatic Mediterranean scrub** on golden-ochre dry ground!
- **Layer C — Architecture (New bespoke `es-valencia` branch — currently `LM: N`!):**
  - **COLOSSAL 360° continuous curved *stadium bowl* grandstands** wrapping almost the entire outer lap painted in **vibrant alternating *Valencian yellow, blue, red & orange* seating bands!**
  - Sleek white/blue **modern pit building & race-control tower** along the 876 m straight.
  - Distant whitewashed/terracotta **Cheste village hilltop roofs**!
- **Environmental Lighting:** Crisp warm **Valencian November golden-blue afternoon sunlight** — dramatic crisp grandstand shadows slicing across the pale gravel stadium floor!

## 9. Implementation Considerations

- **Existing Modules to Modify:**
  - `src/engine/terrainBuilder.ts` — **Add explicit `case 'es-valencia':` landform profile** (**currently missing `LF: N`!**) surrounding the dead-flat inner floor with **pale ochre dry Valencian Mediterranean hills & orchard plains**!
  - `src/engine/scenery/lightsAndLandmarksBuilder.ts` — Add bespoke `es-valencia` branch (**currently missing `LM: N`!**) building the **signature continuous 360° curved colorful stadium bowl grandstand amphitheater**!
  - `src/engine/scenery/treesAndNatureBuilder.ts` — Aleppo pine + silvery olive grove + citrus orchard grid clusters strictly **outside** the stadium rim.
  - `src/engine/trackMeshBuilder.ts` — Valencian yellow/blue/red kerb tint + wide pale MotoGP gravel runoff!
- **New Assets Needed:** **Curved modular colorful stadium-bowl grandstand tier arc**, sleek white-blue Valencia pit complex, silvery olive-grove & citrus orchard instanced clusters.
- **Integration Risks:** **Critical Layer A defect:** `public/tracks/es-valencia.json` has **`5.0..5.0 m` (`Δ0.0 m`)** — completely zero vertical elevation! Escalate for optional approved Layer A re-bake (`~12–19 m` real bowl relief) in Stage 3. Ensure `es-valencia` looks **completely unmistakable from `es-1991` (Barcelona) and `es-2026` (Madring)** via its **colossal continuous colorful 360° stadium bowl!**
- **Performance Considerations:** Continuous curved stadium tiers MUST be merged into batched colored seating segments (`InstancedMesh`/single multi-band vertex-colored mesh) so 360° wrap runs butter-smooth!

## 10. Uncertainties

- **CRITICAL Baked Elevation Defect:** `public/tracks/es-valencia.json` is **completely flat (`5.0..5.0 m`, `Δ0.0 m`)** compared to real-world `~12–19 m` and repo metadata `24 m`!
- **Landform (`LF: N`), Blueprint (`BP: N`), and Landmark (`LM: N`) are all currently missing** from the repo.
- Exact grandstand sector seating stripe colors (yellow/blue/red/orange blocks) could not be visually verified from current aerial photos in this text-only container.
- Visual/video inspection limitation recorded honestly: **0 images / 0 video frames watched** in this text-only container.

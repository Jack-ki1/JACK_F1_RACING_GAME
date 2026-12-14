# Own-IP Open-Wheel 2026 Chassis Specification & Sourcing Brief (`P3-1`)

> **Disclaimer:** This document is a technical engineering and licensing sourcing guide and **does not constitute legal advice**. Consult qualified legal counsel before commercial distribution.

## 1. Why Replace the Bundled GLB Before Any Commercial Release
The optional bundled mesh (`public/models/car_model.glb`, derived from `"F1 2025 APX GP APX01"` by ModelCloud) is licensed under **CC-BY-NC-SA 4.0**. Even with `APXGP_decals` / `APXGP_number` hidden at runtime, the ShareAlike (`SA`) and NonCommercial (`NC`) terms prohibit commercial distribution and require derivative adaptations to remain under CC BY-NC-SA 4.0.

Jack Race ships `scripts/generate-own-car.mjs` + `src/data/rigs/own_ip.json` as an immediate zero-NC/SA MIT-licensed Contract-v1 GLB baseline, plus this specification for upgrading to a bespoke artist-crafted hero mesh.

---

## 2. Blender / Artist Commission Technical Brief

### Physical Dimensions & Coordinate Space (Must match `src/domain/rulesets.ts` & `CollisionWorld.ts`)
- **Units:** Meters (`1 unit = 1 m`), `+Z` forward, `+Y` up, `+X` left/right symmetric.
- **Origin:** Ground plane (`Y = 0.0`) at the geometric center of the wheelbase (`Z = 0.0`).
- **Wheelbase:** `3.60 m` (front axle `Z = +1.80 m`, rear axle `Z = -1.80 m`).
- **Track width:** `1.62 m` (wheel centers `X = ±0.81 m`).
- **Overall envelope:** `<= 1.90 m` width × `<= 5.20 m` length (`CollisionWorld` OBB half-extents).
- **Tyre radius / width:** `0.355 m` outer radius; `0.305 m` front width, `0.380 m` rear width.

### Car Asset Contract v1 Required Nodes
Validated automatically by `validateCarAsset(gltf.scene, getCarRigConfig('own_ip'))` in `src/rendering/CarAssetValidator.ts`:
- `CAR_ROOT`
- `WHEEL_FL`, `WHEEL_FR`, `WHEEL_RL`, `WHEEL_RR` (pivot at hub center; spins on `+X`)
- `STEER_FL`, `STEER_FR` (front kingpin yaw pivots)
- `TYRE_FL`, `TYRE_FR`, `TYRE_RL`, `TYRE_RR`
- `DISC_FL`, `DISC_FR`, `DISC_RL`, `DISC_RR`
- `CALIPER_FL`, `CALIPER_FR`, `CALIPER_RL`, `CALIPER_RR` (non-spinning upright caliper)
- `FWING`, `RWING`, `DRS_FLAP` (pivot along rear wing upper slot hinge), `HALO`
- `COCKPIT_CAM`, `CHASE_ANCHOR`, `EXHAUST_L`, `EXHAUST_R`
- `STEERING_WHEEL`, `LCD_SCREEN` (UV-mapped flat plane for telemetry texture), `LIGHT_REAR` (rain/ERS rear strobe)

### Required Materials & PBR Texture Budget
- **Required named materials:** `paint` (single UV livery mask channel for tinting), `carbon`, `tyre_side`, `tyre_tread`, `glass`, `emissive`, plus `brake_disc`.
- **Textures:** `<= 2048×2048` max for LOD0 (`<= 1024×1024` for LOD1/LOD2), packed via KTX2 (UASTC normals/ORM, ETC1S baseColor) + meshopt geometry compression.
- **Original Identity:** Completely fictional aero details and sponsor-free clean UV zones. Zero FIA, Formula 1, Pirelli, or real constructor trademarks.

### Required LOD Deliverables
| Asset | Triangle Budget | GLB File Size Budget | Intended Use |
|---|---|---|---|
| `car_own_ip_lod0.glb` | `<= 80,000` tris | `<= 4.0 MB` (target `<= 2.5 MB`) | Player car + Garage |
| `car_own_ip_lod1.glb` | `~25,000` tris | `<= 1.2 MB` | Rivals `<= 40 m` |
| `car_own_ip_lod2.glb` | `~6,000` tris | `<= 400 KB` | Rivals `> 40 m` |

---

## 3. Sourcing Options Compared

| Option | Upfront Cost | Timeline | Legal Clarity | Recommended When |
|---|---|---|---|---|
| **(a) Self-author in Blender** | `$0` (software free/GPL) | 40–80 hours | **Full original copyright** (you own 100% of copyright; license under MIT/CC0) | You want complete creative control and zero cash outlay |
| **(b) Commission a 3D vehicle artist** | `$400–$1,800` USD (typical indie contract for game-ready sub-80k F1 + 3 LODs + UVs) | 1–3 weeks | **Strong if written work-for-hire / full IP assignment** transferring all rights + disallowing real marques | Best balance of visual quality, schedule, and commercial cleanliness |
| **(c) Adapt CC0 / CC-BY commercial-allowed public model** | `$0` (or store fee) | 1–2 weeks vetting + rigging | **Conditional:** Must verify original uploader holds rights (not ripped from Codemasters/EA F1 or Assetto Corsa mods!) and check exact license | Only if provenance is crystal clear and non-ripped |

### Vetting Rules for Option (c) Public Library Candidates
When browsing public repositories (e.g., **Poly Pizza**, **Blendswap**, **Sketchfab** filtered strictly to Downloadable + CC0 or CC-BY 4.0):
1. **Hard Reject Licenses:** Reject any model tagged **CC-BY-NC**, **CC-BY-SA**, **CC-BY-NC-SA**, **Editorial**, or custom "non-commercial only" terms.
2. **Permissible Licenses:** Accept only **CC0 1.0 Universal (Public Domain)** or **CC-BY 4.0** (commercial use allowed with attribution in `NOTICE.md` / `LEGAL.md`), provided the model contains **no third-party copyrighted logos, real team liveries, or ripped game geometry**.
3. **Inspection Checklist:** Open in Blender -> verify non-ripped quad/tri topology -> strip/replace all decals with fictional Jack Race UV zones -> rename nodes to Contract v1 -> run `validateCarAsset`.

**Recommendation:** Use the generated MIT/CC0 `car_own_ip_lod{0,1,2}.glb` now to guarantee commercial IP cleanliness in CI, then pursue **Option (b) Commission** (or **Option (a)** in Blender) when commissioning high-detail hero art.

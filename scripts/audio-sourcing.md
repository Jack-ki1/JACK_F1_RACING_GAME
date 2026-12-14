# Audio Asset Sourcing Guide (`public/audio/`)

All shipped or drop-in audio assets in `public/audio/` must be **CC0 / Public Domain** or **original recordings** (`Opus` `.opus` or `Vorbis` `.ogg`, **<= 6.0 MB total across all files**) and recorded with exact source and license in `NOTICE.md`.

When `public/audio/manifest.json` maps any key below to `/audio/<filename>.opus`, `ProceduralAudioEngine` automatically loads, decodes, and cross-fades it with the procedural synthesizer fallback.

## Required / Recommended Sample Keys & Specs

1. **Player Engine Bands (Seamless Loops, Mono, 48 kHz, -6 dBFS normalized, 1.5–3.0 s)**:
   - `engine_idle_on`, `engine_low_on`, `engine_mid_on`, `engine_high_on`, `engine_limiter_on`
   - `engine_idle_off`, `engine_low_off`, `engine_mid_off`, `engine_high_off`, `engine_limiter_off`
   - Optional era variants: `<key>_v12_na`, `<key>_v8_tt`, `<key>_flat6_na`
   - Pitch anchor: center RPM of each band so ±15% `playbackRate` covers gear sweeps without artifacts.

2. **Turbo / MGU-K & Mechanical One-Shots (Mono, 48 kHz)**:
   - `turbo_whine` (seamless loop, 1.5 s, subtle high-frequency compressor/ERS whine)
   - `drs_click` (one-shot, <= 0.15 s, crisp mechanical actuator snap)
   - `gear_upshift`, `gear_downshift` (one-shots, <= 0.15 s)

3. **Tyres & Surface Interactions (Seamless Loops, Mono, 48 kHz, 2.0 s)**:
   - `tyre_asphalt` (dry rubber scrub & carcass squeal loop)
   - `tyre_gravel` (loose pebble spray & crunch loop)
   - `tyre_wet` (standing-water tire hiss loop)
   - `curb_rumble` (sawtooth rumble strip transient loop)

4. **Ambience & Pit/Race Audio (Seamless Loops / Short One-Shots)**:
   - `wind_rush` (seamless broadband airflow loop, stereo)
   - `crowd_bed` (seamless grandstand crowd ambiance loop, stereo)
   - `pit_limiter` (short clean 880 Hz / pit-speed indicator pulse)
   - `radio_static` (short 0.18 s walkie-talkie squelch open/close one-shot)
   - `rival_loop` (seamless open-wheel flyby engine loop for `PannerNode` Doppler spatial voices)

## Encoding & Budget Check
Encode WAV masters to compact Opus loops (~64–96 kbps mono):
```bash
ffmpeg -i source.wav -c:a libopus -b:a 80k -vbr on public/audio/engine_mid_on.opus
```
Then run:
```bash
npm run assets:audio
npm run assets:check
```

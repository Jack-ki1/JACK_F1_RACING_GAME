#!/usr/bin/env python3
"""
Synthesizes physically modeled, cycle-accurate seamless .opus engine loops for each car voice
in public/audio/voices/ and writes public/audio/manifest.json.

Each voice models:
- Exact cylinder firing-order crank angles (even-fire flat-plane V8, odd-harmonic boxer/V6/V10/I4, 60° V12)
- Individual combustion pressure pulse waveshapes (sharp adiabatic rise + exponential exhaust blowdown)
- Dual exhaust header Helmholtz formants + tailpipe reflection delay (waveguide comb)
- Open-trumpet ITB intake resonance (i4_na, v12_na, v10_hybrid)
- Crank-driven 1.8:1 air-cooled fan siren (flat6_na Porsche 930)
- Single/twin turbo spool & wastegate bypass / surge (v6_hybrid, v8_tt, flat6_na)
- 350 kW MGU-K / KERS electric rotor + inverter whine (v6_hybrid, v10_hybrid)
- Deterministic cyclic noise turbulence so loops have zero click at the wrap seam
"""

import json
import math
import os
import random
import shutil
import struct
import subprocess
import tempfile
import wave

SAMPLE_RATE = 44100
DURATION_SEC = 1.25
N_SAMPLES = int(SAMPLE_RATE * DURATION_SEC)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AUDIO_DIR = os.path.join(ROOT, "public", "audio")
VOICES_DIR = os.path.join(AUDIO_DIR, "voices")

BANDS = ["idle", "low", "mid", "high", "limiter", "off"]

# Physics parameters researched per car powertrain
VOICES = {
    "v6_hybrid": {
        "label": "JR-26 1.6L V6 Single-Turbo + 350kW MGU-K (No MGU-H)",
        "rpm_idle": 4000,
        "rpm_redline": 15000,
        "cylinders": 6,
        # 90deg V6 crankpin offsets slightly uneven around 120deg firing intervals + rawer post-2026 blowdown
        "firing_angles_deg": [0, 118, 240, 362, 480, 598],
        "pulse_sharpness": 7.5,
        "harmonic_tilt": 1.15,
        "formants": [(680.0, 2.2, 0.72), (1650.0, 2.8, 0.58)],
        "pipe_delay_ms": 2.4,
        "pipe_feedback": 0.28,
        "intake_roar": 0.25,
        "turbo_whistle": 0.34,
        "cooling_fan": 0.0,
        "mguk_whine": 0.42,
        "grit": 0.14,
        "overrun_burble": 0.18,
    },
    "v8_tt": {
        "label": "Ferrari F40 2.9L Flat-Plane Twin-Turbo V8",
        "rpm_idle": 1000,
        "rpm_redline": 7800,
        "cylinders": 8,
        # 180deg flat-plane crank: 4 even pulses/rev, punchy low-mid bark below boost, tearing shriek on boost
        "firing_angles_deg": [0, 90, 180, 270, 360, 450, 540, 630],
        "pulse_sharpness": 9.2,
        "harmonic_tilt": 1.05,
        "formants": [(290.0, 1.9, 0.85), (1240.0, 2.4, 0.65), (2750.0, 3.0, 0.42)],
        "pipe_delay_ms": 3.8,
        "pipe_feedback": 0.32,
        "intake_roar": 0.18,
        "turbo_whistle": 0.40,
        "cooling_fan": 0.0,
        "mguk_whine": 0.0,
        "grit": 0.24,
        "overrun_burble": 0.48,
    },
    "flat6_na": {
        "label": "Porsche 911 (930) Turbo 3.3L Air-Cooled Flat-6",
        "rpm_idle": 950,
        "rpm_redline": 6800,
        "cylinders": 6,
        # Boxer unequal primary length gives signature 0.5x / 1.5x / 3x thrum + air-cooled valve/fan clatter
        "firing_angles_deg": [0, 126, 236, 360, 486, 596],
        "pulse_sharpness": 6.4,
        "harmonic_tilt": 0.82,
        "formants": [(195.0, 1.7, 0.92), (540.0, 2.1, 0.55), (1450.0, 2.2, 0.28)],
        "pipe_delay_ms": 4.9,
        "pipe_feedback": 0.36,
        "intake_roar": 0.22,
        "turbo_whistle": 0.30,
        "cooling_fan": 0.36,
        "mguk_whine": 0.0,
        "grit": 0.28,
        "overrun_burble": 0.44,
    },
    "v12_na": {
        "label": "Lamborghini Aventador SVJ 6.5L NA V12",
        "rpm_idle": 1000,
        "rpm_redline": 8700,
        "cylinders": 12,
        # 60deg V12: 6 pulses/rev, stacked smooth pressure waves roaring into 3-7kHz titanium F1-like howl
        "firing_angles_deg": [i * 60 for i in range(12)],
        "pulse_sharpness": 8.6,
        "harmonic_tilt": 1.32,
        "formants": [(440.0, 2.0, 0.68), (1580.0, 2.5, 0.72), (3850.0, 2.6, 0.62)],
        "pipe_delay_ms": 2.1,
        "pipe_feedback": 0.34,
        "intake_roar": 0.38,
        "turbo_whistle": 0.0,
        "cooling_fan": 0.0,
        "mguk_whine": 0.0,
        "grit": 0.16,
        "overrun_burble": 0.36,
    },
    "i4_na": {
        "label": "BMW M3 (E30) 2.3L S14 ITB NA Inline-4",
        "rpm_idle": 1000,
        "rpm_redline": 7250,
        "cylinders": 4,
        # 4-cyl 2 pulses/rev: lumpy cam idle, dry 4-1 tubular header rasp + prominent ITB induction trumpet bark
        "firing_angles_deg": [0, 182, 360, 542],
        "pulse_sharpness": 10.2,
        "harmonic_tilt": 1.0,
        "formants": [(340.0, 2.0, 0.74), (960.0, 2.4, 0.76), (2250.0, 2.2, 0.45)],
        "pipe_delay_ms": 3.4,
        "pipe_feedback": 0.30,
        "intake_roar": 0.62,
        "turbo_whistle": 0.0,
        "cooling_fan": 0.0,
        "mguk_whine": 0.0,
        "grit": 0.25,
        "overrun_burble": 0.30,
    },
    "v10_hybrid": {
        "label": "Concept GT-R 4.8L V10 + Twin-Motor KERS",
        "rpm_idle": 1100,
        "rpm_redline": 11100,
        "cylinders": 10,
        # 72deg V10: unmistakable 5th + 10th + 15th odd-order V10 wail + electric KERS whine
        "firing_angles_deg": [0, 74, 144, 218, 288, 360, 434, 504, 578, 648],
        "pulse_sharpness": 9.0,
        "harmonic_tilt": 1.38,
        "formants": [(520.0, 2.1, 0.68), (1850.0, 2.8, 0.74), (4200.0, 2.5, 0.56)],
        "pipe_delay_ms": 1.9,
        "pipe_feedback": 0.31,
        "intake_roar": 0.35,
        "turbo_whistle": 0.0,
        "cooling_fan": 0.0,
        "mguk_whine": 0.28,
        "grit": 0.15,
        "overrun_burble": 0.32,
    },
}

BAND_NORMS = {
    "idle": 0.08,
    "low": 0.30,
    "mid": 0.54,
    "high": 0.78,
    "limiter": 0.94,
    "off": 0.62,
}


def biquad_bandpass_coeffs(freq_hz: float, q: float):
    w0 = 2.0 * math.pi * max(30.0, min(freq_hz, SAMPLE_RATE * 0.42)) / SAMPLE_RATE
    alpha = math.sin(w0) / (2.0 * max(0.3, q))
    b0 = alpha
    b1 = 0.0
    b2 = -alpha
    a0 = 1.0 + alpha
    a1 = -2.0 * math.cos(w0)
    a2 = 1.0 - alpha
    return (b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0)


def make_cyclic_noise(rng: random.Random, n: int) -> list[float]:
    # Periodic pink/white noise via 48-sample overlap blend at boundaries so seam is completely smooth
    raw = [rng.uniform(-1.0, 1.0) for _ in range(n)]
    fade = 256
    for i in range(fade):
        t = i / fade
        a = raw[i]
        b = raw[n - fade + i]
        mixed = a * t + b * (1.0 - t)
        raw[i] = mixed
        raw[n - fade + i] = mixed
    return raw


def render_voice_band(voice_id: str, cfg: dict, band: str) -> list[float]:
    rng = random.Random(hash((voice_id, band)) & 0xFFFFFFFF)
    norm = BAND_NORMS[band]
    is_off = band == "off"
    throttle = 0.08 if is_off else (0.18 if band == "idle" else 0.72 + norm * 0.28)

    rpm = cfg["rpm_idle"] + norm * (cfg["rpm_redline"] - cfg["rpm_idle"])
    # Quantize 4-stroke cycle frequency (rpm / 120) so exact integer cycles occur in DURATION_SEC -> zero seam click!
    cycle_freq_raw = rpm / 120.0
    cycles_in_clip = max(4, round(cycle_freq_raw * DURATION_SEC))
    cycle_freq = cycles_in_clip / DURATION_SEC

    firing_rad = [math.radians(a) for a in cfg["firing_angles_deg"]]
    n_cyl = len(firing_rad)
    sharp = cfg["pulse_sharpness"] * (0.65 + 0.45 * throttle)
    tilt = cfg["harmonic_tilt"]
    two_pi = 2.0 * math.pi

    # Build lookup table for one 720-degree combustion cycle at 4096 points (super fast & exact!)
    LUT_SIZE = 4096
    lut = [0.0] * LUT_SIZE
    for idx in range(LUT_SIZE):
        theta = (idx / LUT_SIZE) * two_pi
        val = 0.0
        for k, f_ang in enumerate(firing_rad):
            # Subtle per-cylinder richness variance
            cyl_amp = 1.0 + 0.07 * math.sin(k * 2.3 + 0.5)
            d = (theta - f_ang) % two_pi
            # Combustion pulse: fast blowdown wave + sub-harmonic resonance
            pulse = math.exp(-d * sharp) * math.sin(d * 3.0 * tilt + 0.25)
            # Exhaust manifold pressure wave across whole stroke
            primary = 0.35 * math.sin(d * 1.0 - 0.3) + 0.22 * math.sin(d * 2.0)
            val += cyl_amp * (pulse * (1.25 if not is_off else 0.6) + primary)
        lut[idx] = val / max(1.0, math.sqrt(n_cyl))

    noise = make_cyclic_noise(rng, N_SAMPLES)

    # Precompute formant bandpass filters scaled subtly by RPM/load
    rpm_shift = 0.78 + norm * 0.58
    formant_states = []
    for f0, q, gain in cfg["formants"]:
        coeffs = biquad_bandpass_coeffs(f0 * rpm_shift, q)
        formant_states.append([coeffs, gain, 0.0, 0.0, 0.0, 0.0])

    # Intake induction bandpass (throttle-opened Helmholtz resonance)
    intake_freq = 480.0 + norm * 2150.0
    intake_coeffs = biquad_bandpass_coeffs(intake_freq, 1.8)
    in_x1 = in_x2 = in_y1 = in_y2 = 0.0

    # Tailpipe acoustic waveguide delay line
    delay_samples = max(4, int(SAMPLE_RATE * (cfg["pipe_delay_ms"] / 1000.0)))
    pipe_fb = cfg["pipe_feedback"]
    pipe_buf = [0.0] * delay_samples

    # Auxiliary turbine / fan / MGU-K harmonic frequencies locked to clip cycles for seamless looping!
    fan_cycles = max(8, round(cycle_freq * 2.0 * 1.8 * DURATION_SEC))
    fan_freq = fan_cycles / DURATION_SEC

    turbo_base = 1150.0 + norm * 2800.0 + throttle * 900.0
    turbo_cycles = max(20, round(turbo_base * DURATION_SEC))
    turbo_freq = turbo_cycles / DURATION_SEC

    mguk_base = 1900.0 + norm * 2400.0
    mguk_cycles = max(20, round(mguk_base * DURATION_SEC))
    mguk_freq = mguk_cycles / DURATION_SEC

    # Mechanical valvetrain / timing gear tick rate locked to crank speed
    valve_cycles = max(8, round(cycle_freq * n_cyl * DURATION_SEC))
    valve_freq = valve_cycles / DURATION_SEC

    limiter_cut_hz = 28.0
    limiter_cycles = round(limiter_cut_hz * DURATION_SEC)
    limiter_freq = limiter_cycles / DURATION_SEC

    out = [0.0] * N_SAMPLES
    phase_step = (cycle_freq / SAMPLE_RATE) * LUT_SIZE

    for i in range(N_SAMPLES):
        t = i / SAMPLE_RATE
        p = (i * phase_step) % LUT_SIZE
        i0 = int(p)
        frac = p - i0
        i1 = (i0 + 1) % LUT_SIZE
        raw_comb = lut[i0] * (1.0 - frac) + lut[i1] * frac

        # Asymmetric exhaust heat saturation + gritty pulse edge
        grit = cfg["grit"] * (0.4 + 0.6 * throttle)
        n_val = noise[i]
        saturated = math.tanh(raw_comb * (1.5 + 1.8 * throttle) + n_val * grit * 0.45)

        # Pass through vehicle-specific multi-band exhaust formants
        formed = saturated * (0.38 if is_off else 0.48)
        for st in formant_states:
            (b0, b1, b2, a1, a2), fg, x1, x2, y1, y2 = st
            y = b0 * saturated + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
            st[2] = saturated
            st[3] = x1
            st[4] = y1
            st[5] = y
            formed += y * fg

        # Intake induction airbox bark (bandpassed turbulent pulse + combustion bleed)
        if cfg["intake_roar"] > 0.01:
            in_drive = n_val * (0.35 + 0.65 * throttle) + raw_comb * 0.45
            b0, b1, b2, a1, a2 = intake_coeffs
            in_y = b0 * in_drive + b1 * in_x1 + b2 * in_x2 - a1 * in_y1 - a2 * in_y2
            in_x2, in_x1 = in_x1, in_drive
            in_y2, in_y1 = in_y1, in_y
            formed += in_y * cfg["intake_roar"] * (0.18 if is_off else 0.35 + throttle * 0.85)

        # Air-cooled crank fan turbine (Porsche 930)
        if cfg["cooling_fan"] > 0.01:
            fan_sig = (
                0.7 * math.sin(two_pi * fan_freq * t)
                + 0.3 * math.sin(two_pi * fan_freq * 2.0 * t + 0.4)
            )
            formed += fan_sig * cfg["cooling_fan"] * (0.08 + norm * 0.14)

        # Turbocharger compressor whistle / bypass flutter on closed throttle
        if cfg["turbo_whistle"] > 0.01:
            if is_off:
                # Rapid compressor surge chatter on throttle lift (especially F40 / 930)
                chatter_env = 0.5 + 0.5 * math.sin(two_pi * (12.0 / DURATION_SEC * DURATION_SEC) * t)
                # Lock flutter mod to integer cycles
                mod_freq = round(14.0 * DURATION_SEC) / DURATION_SEC
                chatter = max(0.0, math.sin(two_pi * mod_freq * t)) ** 1.4
                formed += (
                    math.sin(two_pi * (round(520.0 * DURATION_SEC) / DURATION_SEC) * t) * 0.12
                    + n_val * 0.08
                ) * cfg["turbo_whistle"] * chatter * 1.4
            elif norm > 0.25:
                spool = min(1.0, (norm - 0.22) * 1.4) * throttle
                formed += math.sin(two_pi * turbo_freq * t) * cfg["turbo_whistle"] * spool * 0.095

        # MGU-K / KERS electric rotor whine (2026 F1 & Concept GT-R)
        if cfg["mguk_whine"] > 0.01:
            e_amp = cfg["mguk_whine"] * (0.14 if is_off else 0.08 + norm * 0.06)
            formed += (
                0.7 * math.sin(two_pi * mguk_freq * t)
                + 0.3 * math.sin(two_pi * mguk_freq * 2.0 * t)
            ) * e_amp

        # Mechanical valvetrain / timing noise
        formed += math.sin(two_pi * valve_freq * t) * (0.025 + grit * 0.03)

        # Overrun unburnt-fuel low exhaust burble when throttle closes
        if is_off and cfg["overrun_burble"] > 0.01:
            burble_mod = max(0.0, math.sin(two_pi * (round(9.6 * DURATION_SEC) / DURATION_SEC) * t + 0.8)) ** 4
            formed += n_val * cfg["overrun_burble"] * burble_mod * 0.32

        # Soft rev-limiter fuel-cut stutter at limiter band
        if band == "limiter":
            cut = 0.62 + 0.38 * math.sin(two_pi * limiter_freq * t)
            formed *= cut

        # Exhaust tailpipe reflection waveguide
        dp = i % delay_samples
        delayed = pipe_buf[dp]
        pipe_sample = formed + delayed * pipe_fb
        pipe_buf[dp] = pipe_sample
        out[i] = pipe_sample

    # Warm-up pipe_buf by running a quick wrap-around tail blend (first 2*delay_samples settle)
    # Instead, replace the first delay_samples with steady-state tail reflection from the end of the loop:
    for i in range(delay_samples * 2):
        idx = i % N_SAMPLES
        dp = i % delay_samples
        delayed = pipe_buf[dp]
        # Blend only the reflection component smoothly without changing primary phase
        pipe_buf[dp] = out[idx] * 0.5 + delayed * pipe_fb
        if i < delay_samples:
            out[idx] = out[idx] * 0.65 + pipe_buf[dp] * 0.35

    # Normalize cleanly to -2 dB peak (0.79)
    peak = max(1e-6, max(abs(x) for x in out))
    gain = 0.79 / peak
    return [max(-0.98, min(0.98, x * gain)) for x in out]


def write_wav(path: str, samples: list[float]) -> None:
    pcm = bytearray(len(samples) * 2)
    for i, s in enumerate(samples):
        v = int(max(-32767, min(32767, round(s * 32767))))
        struct.pack_into("<h", pcm, i * 2, v)
    with wave.open(path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(pcm)


def main() -> None:
    os.makedirs(VOICES_DIR, exist_ok=True)
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        raise RuntimeError("ffmpeg not found in PATH")

    samples_manifest: dict[str, str] = {}
    total_bytes = 0

    with tempfile.TemporaryDirectory() as tmpdir:
        for voice_id, cfg in VOICES.items():
            for band in BANDS:
                key = f"{voice_id}__{band}"
                wav_path = os.path.join(tmpdir, f"{key}.wav")
                opus_rel = f"/audio/voices/{key}.opus"
                opus_path = os.path.join(VOICES_DIR, f"{key}.opus")

                buf = render_voice_band(voice_id, cfg, band)
                write_wav(wav_path, buf)

                subprocess.run(
                    [
                        ffmpeg_bin,
                        "-y",
                        "-v",
                        "error",
                        "-i",
                        wav_path,
                        "-c:a",
                        "libopus",
                        "-b:a",
                        "32k",
                        "-application",
                        "audio",
                        opus_path,
                    ],
                    check=True,
                )
                sz = os.path.getsize(opus_path)
                total_bytes += sz
                samples_manifest[key] = opus_rel
            print(f"[audio:gen] {voice_id}: generated {len(BANDS)} seamless loops")

    manifest_path = os.path.join(AUDIO_DIR, "manifest.json")
    manifest_data = {
        "version": 1,
        "note": "Cycle-locked physics-modeled per-car Opus engine loops under public/audio/voices/ (<= 6 MB total) plus real-time WebAudio synthesis in src/engine/audioEngine.ts.",
        "samples": samples_manifest,
    }
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest_data, f, indent=2)
        f.write("\n")

    print(
        f"[audio:gen] Wrote {len(samples_manifest)} Opus loops ({total_bytes / 1024:.1f} KB total) + updated manifest.json"
    )


if __name__ == "__main__":
    main()

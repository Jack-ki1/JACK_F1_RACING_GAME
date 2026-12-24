import { EngineAudioVoice } from '../types/racing';

export type WastegateStyle = 'none' | 'surge_flutter' | 'blowoff_whoosh';
export type ShiftAcousticStyle = 'seamless_f1' | 'gated_manual' | 'isr_single_clutch';

export interface CarSoundProfile {
  voice: EngineAudioVoice;
  label: string;
  // Fundamental firing frequency (cyl/2 * RPM/60)
  idleHz: number;
  redlineHz: number;
  // Secondary cylinder-bank ratio & slight stereo/phase detune
  bankRatio: number;
  bankGain: number;
  subRatio: number;
  subGain: number;
  // Dual exhaust manifold / Helmholtz formants
  lowpassBaseHz: number;
  lowpassSlopeHz: number;
  formant1Hz: number;
  formant1SlopeHz: number;
  formant1Q: number;
  formant1Gain: number;
  formant2Hz: number;
  formant2SlopeHz: number;
  formant2Q: number;
  formant2Gain: number;
  // Open-trumpet ITB / plenum induction roar
  intakeGain: number;
  intakeBandHz: number;
  intakeBandSlopeHz: number;
  // Forced induction + wastegate character
  hasTurbo: boolean;
  turboGain: number;
  turboBaseHz: number;
  turboSpanHz: number;
  wastegateStyle: WastegateStyle;
  // Crank-driven cooling fan (Porsche 930)
  coolingFanRatio: number;
  coolingFanGain: number;
  // Hybrid electric MGU-K / KERS inverter & rotor whine
  electricWhineBaseHz: number;
  electricWhineSpanHz: number;
  electricDeployGain: number;
  electricRegenGain: number;
  // Straight-cut dogbox / transmission whine
  gearboxWhineGain: number;
  gearboxBaseHz: number;
  gearboxSpanHz: number;
  // Shift & overrun character
  shiftStyle: ShiftAcousticStyle;
  overrunGain: number;
  overallGain: number;
  // Soft/hard ignition-cut rev limiter bounce rate (Hz) and turbo compressor air-spool gain
  limiterCutHz: number;
  turboNoiseGain: number;
  // Physically derived 24-harmonic Fourier weights from firing intervals & cylinder bank layout
  harmonics: readonly number[];
}

function buildFiringHarmonics(
  firingAnglesDeg: readonly number[],
  sharpness: number,
  tilt: number,
  maxOrder = 24
): number[] {
  // Compute normalized Fourier series magnitudes of one 720-degree combustion pulse train
  const numSteps = 512;
  const wave = new Float64Array(numSteps);
  const twoPi = Math.PI * 2;
  const anglesRad = firingAnglesDeg.map((d) => (d * Math.PI) / 180);

  for (let i = 0; i < numSteps; i++) {
    const theta = (i / numSteps) * twoPi;
    let sum = 0;
    for (let k = 0; k < anglesRad.length; k++) {
      const d = (theta - anglesRad[k] + twoPi) % twoPi;
      const pulse = Math.exp(-d * sharpness) * Math.sin(d * 2.8 * tilt + 0.3);
      const waveStroke = 0.28 * Math.sin(d - 0.25) + 0.16 * Math.sin(d * 2);
      sum += pulse + waveStroke;
    }
    wave[i] = sum;
  }

  const out: number[] = [];
  let maxMag = 1e-6;
  for (let n = 1; n <= maxOrder; n++) {
    let re = 0;
    let im = 0;
    for (let i = 0; i < numSteps; i++) {
      const phase = (twoPi * n * i) / numSteps;
      re += wave[i] * Math.cos(phase);
      im -= wave[i] * Math.sin(phase);
    }
    const mag = Math.sqrt(re * re + im * im) / (1 + n * (0.14 / tilt));
    out.push(mag);
    if (mag > maxMag) maxMag = mag;
  }
  return out.map((m) => Number((m / maxMag).toFixed(4)));
}

export const CAR_SOUND_PROFILES: Record<EngineAudioVoice, CarSoundProfile> = {
  // 1. 2026 F1 1.6L 90° V6 Single-Turbo + 350 kW MGU-K (NO MGU-H -> rawer exhaust + prominent electric whine)
  v6_hybrid: {
    voice: 'v6_hybrid',
    label: '2026 1.6L V6 Turbo-Hybrid (350 kW MGU-K)',
    idleHz: 155,
    redlineHz: 745,
    bankRatio: 1.503,
    bankGain: 0.42,
    subRatio: 0.5,
    subGain: 0.28,
    lowpassBaseHz: 560,
    lowpassSlopeHz: 2800,
    formant1Hz: 460,
    formant1SlopeHz: 880,
    formant1Q: 2.2,
    formant1Gain: 0.44,
    formant2Hz: 1320,
    formant2SlopeHz: 1450,
    formant2Q: 2.6,
    formant2Gain: 0.34,
    intakeGain: 0.14,
    intakeBandHz: 950,
    intakeBandSlopeHz: 1550,
    hasTurbo: true,
    turboGain: 0.055,
    turboBaseHz: 1650,
    turboSpanHz: 3100,
    wastegateStyle: 'none',
    coolingFanRatio: 0,
    coolingFanGain: 0,
    electricWhineBaseHz: 1950,
    electricWhineSpanHz: 2450,
    electricDeployGain: 0.058,
    electricRegenGain: 0.048,
    gearboxWhineGain: 0.018,
    gearboxBaseHz: 1120,
    gearboxSpanHz: 2600,
    shiftStyle: 'seamless_f1',
    overrunGain: 0.22,
    overallGain: 1.0,
    limiterCutHz: 18.5,
    turboNoiseGain: 0.042,
    harmonics: buildFiringHarmonics([0, 118, 240, 362, 480, 598], 7.5, 1.15),
  },

  // 1b. LC07 2.4L Naturally Aspirated 19,000 RPM F1 V8 (pure high-order harmonic scream)
  v8_na_19k: {
    voice: 'v8_na_19k',
    label: 'LC07 2.4L NA V8 (19,000 RPM)',
    idleHz: 145,
    redlineHz: 1266,
    bankRatio: 1.997,
    bankGain: 0.46,
    subRatio: 0.5,
    subGain: 0.20,
    lowpassBaseHz: 680,
    lowpassSlopeHz: 4200,
    formant1Hz: 560,
    formant1SlopeHz: 1550,
    formant1Q: 2.4,
    formant1Gain: 0.48,
    formant2Hz: 1980,
    formant2SlopeHz: 2950,
    formant2Q: 2.9,
    formant2Gain: 0.56,
    intakeGain: 0.34,
    intakeBandHz: 1120,
    intakeBandSlopeHz: 2600,
    hasTurbo: false,
    turboGain: 0,
    turboBaseHz: 0,
    turboSpanHz: 0,
    wastegateStyle: 'none',
    coolingFanRatio: 0,
    coolingFanGain: 0,
    electricWhineBaseHz: 0,
    electricWhineSpanHz: 0,
    electricDeployGain: 0,
    electricRegenGain: 0,
    gearboxWhineGain: 0.018,
    gearboxBaseHz: 1180,
    gearboxSpanHz: 2700,
    shiftStyle: 'seamless_f1',
    overrunGain: 0.44,
    overallGain: 1.06,
    limiterCutHz: 22.0,
    turboNoiseGain: 0,
    harmonics: buildFiringHarmonics([0, 90, 180, 270, 360, 450, 540, 630], 9.8, 1.44),
  },

  // 1c. GT3 Evo 6.2L Crossplane V8 (deep uneven-bank NASCAR/AMG GT3 bark)
  v8_gt3: {
    voice: 'v8_gt3',
    label: 'GT3 Evo 6.2L Crossplane V8',
    idleHz: 48,
    redlineHz: 547,
    bankRatio: 1.502,
    bankGain: 0.58,
    subRatio: 0.5,
    subGain: 0.42,
    lowpassBaseHz: 280,
    lowpassSlopeHz: 2150,
    formant1Hz: 210,
    formant1SlopeHz: 690,
    formant1Q: 1.9,
    formant1Gain: 0.64,
    formant2Hz: 840,
    formant2SlopeHz: 1550,
    formant2Q: 2.2,
    formant2Gain: 0.42,
    intakeGain: 0.24,
    intakeBandHz: 620,
    intakeBandSlopeHz: 1350,
    hasTurbo: false,
    turboGain: 0,
    turboBaseHz: 0,
    turboSpanHz: 0,
    wastegateStyle: 'none',
    coolingFanRatio: 0,
    coolingFanGain: 0,
    electricWhineBaseHz: 0,
    electricWhineSpanHz: 0,
    electricDeployGain: 0,
    electricRegenGain: 0,
    gearboxWhineGain: 0.022,
    gearboxBaseHz: 1020,
    gearboxSpanHz: 2350,
    shiftStyle: 'isr_single_clutch',
    overrunGain: 0.52,
    overallGain: 1.15,
    limiterCutHz: 14.5,
    turboNoiseGain: 0,
    harmonics: buildFiringHarmonics([0, 90, 270, 360, 450, 540, 630, 710], 8.2, 0.94),
  },

  // 1d. LC-LMDh 4.0L Twin-Turbo V8 + 50 kW MGU-K Hybrid Prototype
  v8_lmdh: {
    voice: 'v8_lmdh',
    label: 'LC-LMDh 4.0L Twin-Turbo V8 Hybrid',
    idleHz: 72,
    redlineHz: 586,
    bankRatio: 2.003,
    bankGain: 0.50,
    subRatio: 0.5,
    subGain: 0.34,
    lowpassBaseHz: 390,
    lowpassSlopeHz: 2550,
    formant1Hz: 320,
    formant1SlopeHz: 840,
    formant1Q: 2.0,
    formant1Gain: 0.54,
    formant2Hz: 1220,
    formant2SlopeHz: 1850,
    formant2Q: 2.4,
    formant2Gain: 0.44,
    intakeGain: 0.16,
    intakeBandHz: 780,
    intakeBandSlopeHz: 1450,
    hasTurbo: true,
    turboGain: 0.052,
    turboBaseHz: 1480,
    turboSpanHz: 2700,
    wastegateStyle: 'blowoff_whoosh',
    coolingFanRatio: 0,
    coolingFanGain: 0,
    electricWhineBaseHz: 1750,
    electricWhineSpanHz: 2100,
    electricDeployGain: 0.044,
    electricRegenGain: 0.036,
    gearboxWhineGain: 0.019,
    gearboxBaseHz: 1080,
    gearboxSpanHz: 2450,
    shiftStyle: 'seamless_f1',
    overrunGain: 0.40,
    overallGain: 1.10,
    limiterCutHz: 16.5,
    turboNoiseGain: 0.046,
    harmonics: buildFiringHarmonics([0, 90, 180, 270, 360, 450, 540, 630], 8.8, 1.10),
  },

  // 2. Ferrari F40 2.9L Tipo F120A Twin-Turbo Flat-Plane V8 (twin external wastegates + compressor surge chatter)
  v8_tt: {
    voice: 'v8_tt',
    label: 'Ferrari F40 2.9L Twin-Turbo Flat-Plane V8',
    idleHz: 67,
    redlineHz: 518,
    bankRatio: 2.006,
    bankGain: 0.52,
    subRatio: 0.5,
    subGain: 0.36,
    lowpassBaseHz: 320,
    lowpassSlopeHz: 2350,
    formant1Hz: 270,
    formant1SlopeHz: 780,
    formant1Q: 2.0,
    formant1Gain: 0.62,
    formant2Hz: 1180,
    formant2SlopeHz: 1750,
    formant2Q: 2.4,
    formant2Gain: 0.45,
    intakeGain: 0.18,
    intakeBandHz: 720,
    intakeBandSlopeHz: 1300,
    hasTurbo: true,
    turboGain: 0.068,
    turboBaseHz: 1350,
    turboSpanHz: 2900,
    wastegateStyle: 'surge_flutter',
    coolingFanRatio: 0,
    coolingFanGain: 0,
    electricWhineBaseHz: 0,
    electricWhineSpanHz: 0,
    electricDeployGain: 0,
    electricRegenGain: 0,
    gearboxWhineGain: 0.009,
    gearboxBaseHz: 940,
    gearboxSpanHz: 1900,
    shiftStyle: 'gated_manual',
    overrunGain: 0.48,
    overallGain: 1.18,
    limiterCutHz: 14.0,
    turboNoiseGain: 0.064,
    harmonics: buildFiringHarmonics([0, 90, 180, 270, 360, 450, 540, 630], 9.2, 1.05),
  },

  // 3. Porsche 911 (930) Turbo 3.3L Air-Cooled Flat-6 (boxer beat + 1.8:1 cooling fan + single KKK turbo)
  flat6_na: {
    voice: 'flat6_na',
    label: 'Porsche 911 (930) 3.3L Air-Cooled Turbo Flat-6',
    idleHz: 46,
    redlineHz: 340,
    bankRatio: 1.508,
    bankGain: 0.56,
    subRatio: 0.5,
    subGain: 0.44,
    lowpassBaseHz: 240,
    lowpassSlopeHz: 1450,
    formant1Hz: 185,
    formant1SlopeHz: 540,
    formant1Q: 1.8,
    formant1Gain: 0.58,
    formant2Hz: 580,
    formant2SlopeHz: 920,
    formant2Q: 2.1,
    formant2Gain: 0.30,
    intakeGain: 0.16,
    intakeBandHz: 520,
    intakeBandSlopeHz: 950,
    hasTurbo: true,
    turboGain: 0.052,
    turboBaseHz: 1200,
    turboSpanHz: 2400,
    wastegateStyle: 'blowoff_whoosh',
    coolingFanRatio: 1.8,
    coolingFanGain: 0.044,
    electricWhineBaseHz: 0,
    electricWhineSpanHz: 0,
    electricDeployGain: 0,
    electricRegenGain: 0,
    gearboxWhineGain: 0.004,
    gearboxBaseHz: 860,
    gearboxSpanHz: 1400,
    shiftStyle: 'gated_manual',
    overrunGain: 0.42,
    overallGain: 1.14,
    limiterCutHz: 12.5,
    turboNoiseGain: 0.048,
    harmonics: buildFiringHarmonics([0, 126, 236, 360, 486, 596], 6.4, 0.82),
  },

  // 4. Lamborghini Aventador SVJ 6.5L NA V12 (8,700 RPM -> 870 Hz shriek + titanium exhaust howl + ISR crack)
  v12_na: {
    voice: 'v12_na',
    label: 'Lamborghini Aventador SVJ 6.5L NA V12',
    idleHz: 88,
    redlineHz: 870,
    bankRatio: 1.998,
    bankGain: 0.48,
    subRatio: 0.5,
    subGain: 0.25,
    lowpassBaseHz: 620,
    lowpassSlopeHz: 3600,
    formant1Hz: 420,
    formant1SlopeHz: 1200,
    formant1Q: 2.1,
    formant1Gain: 0.48,
    formant2Hz: 1620,
    formant2SlopeHz: 2450,
    formant2Q: 2.6,
    formant2Gain: 0.52,
    intakeGain: 0.28,
    intakeBandHz: 880,
    intakeBandSlopeHz: 2200,
    hasTurbo: false,
    turboGain: 0,
    turboBaseHz: 0,
    turboSpanHz: 0,
    wastegateStyle: 'none',
    coolingFanRatio: 0,
    coolingFanGain: 0,
    electricWhineBaseHz: 0,
    electricWhineSpanHz: 0,
    electricDeployGain: 0,
    electricRegenGain: 0,
    gearboxWhineGain: 0.012,
    gearboxBaseHz: 1050,
    gearboxSpanHz: 2200,
    shiftStyle: 'isr_single_clutch',
    overrunGain: 0.55,
    overallGain: 1.08,
    limiterCutHz: 19.5,
    turboNoiseGain: 0,
    harmonics: buildFiringHarmonics(
      Array.from({ length: 12 }, (_, i) => i * 60),
      8.6,
      1.32
    ),
  },

  // 5. BMW M3 (E30) 2.3L S14B23 NA I4 (lumpy cam + dry 4-into-1 rasp + massive ITB trumpet roar)
  i4_na: {
    voice: 'i4_na',
    label: 'BMW M3 (E30) 2.3L S14 ITB Inline-4',
    idleHz: 36,
    redlineHz: 242,
    bankRatio: 2.004,
    bankGain: 0.46,
    subRatio: 0.5,
    subGain: 0.34,
    lowpassBaseHz: 380,
    lowpassSlopeHz: 2200,
    formant1Hz: 360,
    formant1SlopeHz: 780,
    formant1Q: 2.1,
    formant1Gain: 0.52,
    formant2Hz: 960,
    formant2SlopeHz: 1450,
    formant2Q: 2.4,
    formant2Gain: 0.46,
    intakeGain: 0.48,
    intakeBandHz: 560,
    intakeBandSlopeHz: 1850,
    hasTurbo: false,
    turboGain: 0,
    turboBaseHz: 0,
    turboSpanHz: 0,
    wastegateStyle: 'none',
    coolingFanRatio: 0,
    coolingFanGain: 0,
    electricWhineBaseHz: 0,
    electricWhineSpanHz: 0,
    electricDeployGain: 0,
    electricRegenGain: 0,
    gearboxWhineGain: 0.005,
    gearboxBaseHz: 820,
    gearboxSpanHz: 1500,
    shiftStyle: 'gated_manual',
    overrunGain: 0.34,
    overallGain: 1.12,
    limiterCutHz: 15.0,
    turboNoiseGain: 0,
    harmonics: buildFiringHarmonics([0, 182, 360, 542], 10.2, 1.0),
  },

  // 6. Concept GT-R 4.8L V10 + Twin-Motor KERS (11,100 RPM -> 925 Hz piercing V10 scream + KERS)
  v10_hybrid: {
    voice: 'v10_hybrid',
    label: 'Concept GT-R 4.8L V10 + KERS',
    idleHz: 78,
    redlineHz: 925,
    bankRatio: 1.498,
    bankGain: 0.48,
    subRatio: 0.5,
    subGain: 0.24,
    lowpassBaseHz: 640,
    lowpassSlopeHz: 3800,
    formant1Hz: 520,
    formant1SlopeHz: 1350,
    formant1Q: 2.2,
    formant1Gain: 0.46,
    formant2Hz: 1850,
    formant2SlopeHz: 2650,
    formant2Q: 2.7,
    formant2Gain: 0.54,
    intakeGain: 0.26,
    intakeBandHz: 980,
    intakeBandSlopeHz: 2300,
    hasTurbo: false,
    turboGain: 0,
    turboBaseHz: 0,
    turboSpanHz: 0,
    wastegateStyle: 'none',
    coolingFanRatio: 0,
    coolingFanGain: 0,
    electricWhineBaseHz: 1850,
    electricWhineSpanHz: 2300,
    electricDeployGain: 0.042,
    electricRegenGain: 0.032,
    gearboxWhineGain: 0.016,
    gearboxBaseHz: 1100,
    gearboxSpanHz: 2500,
    shiftStyle: 'seamless_f1',
    overrunGain: 0.36,
    overallGain: 1.06,
    limiterCutHz: 20.5,
    turboNoiseGain: 0,
    harmonics: buildFiringHarmonics([0, 74, 144, 218, 288, 360, 434, 504, 578, 648], 9.0, 1.38),
  },
};

export function getCarSoundProfile(voice: EngineAudioVoice): CarSoundProfile {
  return CAR_SOUND_PROFILES[voice] ?? CAR_SOUND_PROFILES.v6_hybrid;
}

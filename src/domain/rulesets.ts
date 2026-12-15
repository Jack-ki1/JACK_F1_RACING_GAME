import { CarEraId, EngineAudioVoice, TireCompound } from '../types/racing';

export interface EraRuleset {
  eraId: CarEraId;
  code: string;
  label: string;
  regulationNote: string;
  isGameFiction: boolean;
  // Powertrain & Hybrid Rules
  hasHybridErs: boolean;
  hasKersOnly: boolean;
  ersMaxCapacity: number; // 0..100 normalized energy store
  ersMaxPowerKw: number;
  icePowerKw: number;
  rpmLimit: number;
  harvestPerBrakeSec: number;
  deployPerSec: number;
  ersHudLabel: 'ERS' | 'KERS' | 'N/A';
  // Aero & DRS Rules
  hasDrsZones: boolean;
  hasActiveFrontWing: boolean;
  drsDetectionGapSec: number;
  drsDragReduction: number;
  drsDownforceRetention: number;
  groundEffectGain: number;
  wakeLossSensitivity: number;
  // Chassis & Tires
  massKg: number;
  wheelbaseM: number;
  trackWidthM: number;
  hasGroovedTires: boolean;
  allowedCompounds: readonly TireCompound[];
  wearRateMultiplier: number;
  coldTirePenalty: number;
  maxSpeedKmh: number;
  aeroDragCoeff: number;
  downforceScale: number;
  steerGain: number;
  accelScale: number;
  audioVoice: EngineAudioVoice;
}

export const ERA_RULESETS: Record<CarEraId, EraRuleset> = {
  '2026': {
    eraId: '2026',
    code: 'JR-26',
    label: 'Open-Wheel 2026 Active-Aero Hybrid',
    regulationNote:
      'Active front/rear low-drag aero on DRS zones + 350 kW MGU-K electrical deployment.',
    isGameFiction: false,
    hasHybridErs: true,
    hasKersOnly: false,
    ersMaxCapacity: 100,
    ersMaxPowerKw: 350,
    icePowerKw: 400,
    rpmLimit: 15000,
    harvestPerBrakeSec: 28,
    deployPerSec: 17.5,
    ersHudLabel: 'ERS',
    hasDrsZones: true,
    hasActiveFrontWing: true,
    drsDetectionGapSec: 1.0,
    drsDragReduction: 0.27,
    drsDownforceRetention: 0.84,
    groundEffectGain: 1.045,
    wakeLossSensitivity: 0.72,
    massKg: 768,
    wheelbaseM: 3.38,
    trackWidthM: 0.84,
    hasGroovedTires: false,
    allowedCompounds: ['Soft', 'Medium', 'Hard'],
    wearRateMultiplier: 1.0,
    coldTirePenalty: 0.14,
    maxSpeedKmh: 356,
    aeroDragCoeff: 0.00046,
    downforceScale: 0.98,
    steerGain: 1.07,
    accelScale: 1.08,
    audioVoice: 'v6_hybrid',
  },
  ferrari: {
    eraId: 'ferrari',
    code: 'F40',
    label: 'Ferrari F40',
    regulationNote:
      'Shipped mesh is the Ferrari F40 (CC BY 4.0, Black Snow). Twin-turbo V8 coupe. Hybrid deploy values below are the class balance, not the road car\'s brochure.',
    isGameFiction: false,
    hasHybridErs: true,
    hasKersOnly: false,
    ersMaxCapacity: 90,
    ersMaxPowerKw: 171,
    icePowerKw: 586,
    rpmLimit: 8000,
    harvestPerBrakeSec: 22,
    deployPerSec: 15.0,
    ersHudLabel: 'ERS',
    hasDrsZones: true,
    hasActiveFrontWing: true,
    drsDetectionGapSec: 1.0,
    drsDragReduction: 0.17,
    drsDownforceRetention: 0.91,
    groundEffectGain: 0.96,
    wakeLossSensitivity: 0.65,
    massKg: 1560,
    wheelbaseM: 2.65,
    trackWidthM: 0.84,
    hasGroovedTires: false,
    allowedCompounds: ['Soft', 'Medium', 'Hard'],
    wearRateMultiplier: 0.88,
    coldTirePenalty: 0.11,
    maxSpeedKmh: 320,
    aeroDragCoeff: 0.00055,
    downforceScale: 0.68,
    steerGain: 0.98,
    accelScale: 0.96,
    audioVoice: 'v8_tt',
  },
  porsche: {
    eraId: 'porsche',
    code: '911',
    label: 'Porsche 911 Turbo (930)',
    regulationNote:
      'Shipped mesh is the 1975 Porsche 911 (930) Turbo by Karol Miklas (CC BY 4.0). Class balance still uses the GT3-na ruleset id.',
    isGameFiction: false,
    hasHybridErs: false,
    hasKersOnly: false,
    ersMaxCapacity: 0,
    ersMaxPowerKw: 0,
    icePowerKw: 386,
    rpmLimit: 9000,
    harvestPerBrakeSec: 0,
    deployPerSec: 0,
    ersHudLabel: 'N/A',
    hasDrsZones: true,
    hasActiveFrontWing: true,
    drsDetectionGapSec: 1.0,
    drsDragReduction: 0.22,
    drsDownforceRetention: 0.86,
    groundEffectGain: 0.98,
    wakeLossSensitivity: 0.68,
    massKg: 1450,
    wheelbaseM: 2.46,
    trackWidthM: 0.82,
    hasGroovedTires: false,
    allowedCompounds: ['Soft', 'Medium', 'Hard'],
    wearRateMultiplier: 0.84,
    coldTirePenalty: 0.10,
    maxSpeedKmh: 296,
    aeroDragCoeff: 0.00058,
    downforceScale: 0.82,
    steerGain: 1.06,
    accelScale: 0.84,
    audioVoice: 'flat6_na',
  },
  mclaren: {
    eraId: 'mclaren',
    code: 'COUNTACH',
    label: 'Lamborghini Countach LPI 800-4',
    regulationNote:
      'Shipped mesh is the 2021 Countach LPI 800-4 by Lexyc16 (CC BY-NC 4.0, non-commercial). Era id remains mclaren.',
    isGameFiction: false,
    hasHybridErs: false,
    hasKersOnly: false,
    ersMaxCapacity: 0,
    ersMaxPowerKw: 0,
    icePowerKw: 552,
    rpmLimit: 8500,
    harvestPerBrakeSec: 0,
    deployPerSec: 0,
    ersHudLabel: 'N/A',
    hasDrsZones: true,
    hasActiveFrontWing: false,
    drsDetectionGapSec: 1.0,
    drsDragReduction: 0.18,
    drsDownforceRetention: 0.90,
    groundEffectGain: 0.95,
    wakeLossSensitivity: 0.62,
    massKg: 1389,
    wheelbaseM: 2.67,
    trackWidthM: 0.83,
    hasGroovedTires: false,
    allowedCompounds: ['Soft', 'Medium', 'Hard'],
    wearRateMultiplier: 0.86,
    coldTirePenalty: 0.11,
    maxSpeedKmh: 332,
    aeroDragCoeff: 0.00051,
    downforceScale: 0.64,
    steerGain: 1.05,
    accelScale: 0.92,
    audioVoice: 'v8_tt',
  },
  fiat: {
    eraId: 'fiat',
    code: 'PUNTO',
    label: 'Fiat Punto GT',
    regulationNote:
      'Shipped mesh is the 1995 Fiat Punto GT by Karol Miklas (CC BY 4.0). 1.4 turbo inline-4. No hybrid.',
    isGameFiction: false,
    hasHybridErs: false,
    hasKersOnly: false,
    ersMaxCapacity: 0,
    ersMaxPowerKw: 0,
    icePowerKw: 100,
    rpmLimit: 6500,
    harvestPerBrakeSec: 0,
    deployPerSec: 0,
    ersHudLabel: 'N/A',
    hasDrsZones: false,
    hasActiveFrontWing: false,
    drsDetectionGapSec: 1.0,
    drsDragReduction: 0,
    drsDownforceRetention: 1,
    groundEffectGain: 0.82,
    wakeLossSensitivity: 0.4,
    massKg: 1040,
    wheelbaseM: 2.45,
    trackWidthM: 0.71,
    hasGroovedTires: false,
    allowedCompounds: ['Soft', 'Medium', 'Hard'],
    wearRateMultiplier: 0.72,
    coldTirePenalty: 0.08,
    maxSpeedKmh: 205,
    aeroDragCoeff: 0.00074,
    downforceScale: 0.32,
    steerGain: 1.14,
    accelScale: 0.7,
    audioVoice: 'i4_turbo',
  },
  bmw: {
    eraId: 'bmw',
    code: 'E30',
    label: 'BMW M3 (E30)',
    regulationNote:
      'Shipped mesh is the 1986 BMW M3 (E30) by Lexyc16 (CC BY-NC 4.0, non-commercial). S14 naturally aspirated inline-4.',
    isGameFiction: false,
    hasHybridErs: false,
    hasKersOnly: false,
    ersMaxCapacity: 0,
    ersMaxPowerKw: 0,
    icePowerKw: 147,
    rpmLimit: 7250,
    harvestPerBrakeSec: 0,
    deployPerSec: 0,
    ersHudLabel: 'N/A',
    hasDrsZones: false,
    hasActiveFrontWing: false,
    drsDetectionGapSec: 1.0,
    drsDragReduction: 0,
    drsDownforceRetention: 1,
    groundEffectGain: 0.86,
    wakeLossSensitivity: 0.48,
    massKg: 1200,
    wheelbaseM: 2.56,
    trackWidthM: 0.76,
    hasGroovedTires: false,
    allowedCompounds: ['Soft', 'Medium', 'Hard'],
    wearRateMultiplier: 0.78,
    coldTirePenalty: 0.09,
    maxSpeedKmh: 235,
    aeroDragCoeff: 0.00066,
    downforceScale: 0.4,
    steerGain: 1.1,
    accelScale: 0.78,
    audioVoice: 'i4_na',
  },
  valkyrie: {
    eraId: 'valkyrie',
    code: 'AM-VLK',
    label: 'Aston Martin Valkyrie',
    regulationNote:
      '11,100 RPM 6.5L Cosworth NA V12 + 119 kW Rimac KERS (1,160 hp) and full-length Venturi floor tunnels.',
    isGameFiction: false,
    hasHybridErs: false,
    hasKersOnly: true,
    ersMaxCapacity: 80,
    ersMaxPowerKw: 119,
    icePowerKw: 746,
    rpmLimit: 11100,
    harvestPerBrakeSec: 20,
    deployPerSec: 12.5,
    ersHudLabel: 'KERS',
    hasDrsZones: true,
    hasActiveFrontWing: true,
    drsDetectionGapSec: 1.0,
    drsDragReduction: 0.24,
    drsDownforceRetention: 0.86,
    groundEffectGain: 1.05,
    wakeLossSensitivity: 0.78,
    massKg: 1355,
    wheelbaseM: 2.77,
    trackWidthM: 0.86,
    hasGroovedTires: false,
    allowedCompounds: ['Soft', 'Medium', 'Hard'],
    wearRateMultiplier: 0.94,
    coldTirePenalty: 0.13,
    maxSpeedKmh: 354,
    aeroDragCoeff: 0.00048,
    downforceScale: 0.92,
    steerGain: 1.04,
    accelScale: 1.03,
    audioVoice: 'v12_na',
  },
};

export function getEraRuleset(eraId: CarEraId): EraRuleset {
  return ERA_RULESETS[eraId] ?? ERA_RULESETS['2026'];
}

export function isDrsAllowedForEra(eraId: CarEraId): boolean {
  return getEraRuleset(eraId).hasDrsZones;
}

export function isErsAllowedForEra(eraId: CarEraId): boolean {
  const r = getEraRuleset(eraId);
  return r.hasHybridErs || r.hasKersOnly;
}

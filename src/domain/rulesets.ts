import { CarEraId, TireCompound } from '../types/racing';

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
  hasActiveFrontWing: boolean; // JR-26 concept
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
  audioVoice: 'v6_hybrid' | 'v8_scream' | 'v10_classic';
}

export const ERA_RULESETS: Record<CarEraId, EraRuleset> = {
  '2026': {
    eraId: '2026',
    code: 'JR-26',
    label: '2026 Active-Aero Hybrid (Game Spec)',
    regulationNote:
      'Game-fiction active aero (synchronized front/rear low-drag mode on DRS/X-straights) + 350 kW MGU-K hybrid.',
    isGameFiction: true,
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
    downforceScale: 0.96,
    steerGain: 1.07,
    accelScale: 1.08,
    audioVoice: 'v6_hybrid',
  },
  '2022': {
    eraId: '2022',
    code: 'JR-22',
    label: '2022–2025 Ground-Effect Era',
    regulationNote:
      'Full Venturi underfloor tunnels, rear DRS zones within 1.0s detection, and 120 kW MGU-K + MGU-H hybrid.',
    isGameFiction: false,
    hasHybridErs: true,
    hasKersOnly: false,
    ersMaxCapacity: 100,
    ersMaxPowerKw: 120,
    icePowerKw: 615,
    rpmLimit: 15000,
    harvestPerBrakeSec: 24,
    deployPerSec: 14.0,
    ersHudLabel: 'ERS',
    hasDrsZones: true,
    hasActiveFrontWing: false,
    drsDetectionGapSec: 1.0,
    drsDragReduction: 0.22,
    drsDownforceRetention: 0.88,
    groundEffectGain: 1.075,
    wakeLossSensitivity: 0.85,
    massKg: 798,
    wheelbaseM: 3.55,
    trackWidthM: 0.89,
    hasGroovedTires: false,
    allowedCompounds: ['Soft', 'Medium', 'Hard'],
    wearRateMultiplier: 0.96,
    coldTirePenalty: 0.15,
    maxSpeedKmh: 344,
    aeroDragCoeff: 0.00051,
    downforceScale: 1.12,
    steerGain: 0.98,
    accelScale: 1.0,
    audioVoice: 'v6_hybrid',
  },
  '2017': {
    eraId: '2017',
    code: 'JR-17',
    label: '2017–2021 Wide-Track Hybrid',
    regulationNote:
      'Peak overbody downforce with delta front wing, wide slicks, rear DRS zones, and sensitive dirty-air wake.',
    isGameFiction: false,
    hasHybridErs: true,
    hasKersOnly: false,
    ersMaxCapacity: 100,
    ersMaxPowerKw: 120,
    icePowerKw: 625,
    rpmLimit: 15000,
    harvestPerBrakeSec: 23,
    deployPerSec: 14.0,
    ersHudLabel: 'ERS',
    hasDrsZones: true,
    hasActiveFrontWing: false,
    drsDetectionGapSec: 1.0,
    drsDragReduction: 0.21,
    drsDownforceRetention: 0.89,
    groundEffectGain: 1.0,
    wakeLossSensitivity: 1.25,
    massKg: 746,
    wheelbaseM: 3.5,
    trackWidthM: 0.92,
    hasGroovedTires: false,
    allowedCompounds: ['Soft', 'Medium', 'Hard'],
    wearRateMultiplier: 1.04,
    coldTirePenalty: 0.14,
    maxSpeedKmh: 340,
    aeroDragCoeff: 0.00054,
    downforceScale: 1.16,
    steerGain: 1.02,
    accelScale: 1.03,
    audioVoice: 'v6_hybrid',
  },
  '2009': {
    eraId: '2009',
    code: 'JR-09',
    label: '2009 Double-Diffuser V8 + KERS',
    regulationNote:
      '18,000 RPM 2.4L V8 with 60 kW KERS lap boost only — no modern DRS rear-wing zones.',
    isGameFiction: false,
    hasHybridErs: false,
    hasKersOnly: true,
    ersMaxCapacity: 75,
    ersMaxPowerKw: 60,
    icePowerKw: 560,
    rpmLimit: 18000,
    harvestPerBrakeSec: 18,
    deployPerSec: 11.5, // ~6.5s boost per lap
    ersHudLabel: 'KERS',
    hasDrsZones: false,
    hasActiveFrontWing: false,
    drsDetectionGapSec: 0,
    drsDragReduction: 0,
    drsDownforceRetention: 1.0,
    groundEffectGain: 1.0,
    wakeLossSensitivity: 1.15,
    massKg: 640,
    wheelbaseM: 3.25,
    trackWidthM: 0.83,
    hasGroovedTires: false,
    allowedCompounds: ['Soft', 'Medium', 'Hard'],
    wearRateMultiplier: 1.08,
    coldTirePenalty: 0.12,
    maxSpeedKmh: 334,
    aeroDragCoeff: 0.00052,
    downforceScale: 0.98,
    steerGain: 1.08,
    accelScale: 0.99,
    audioVoice: 'v8_scream',
  },
  '2004': {
    eraId: '2004',
    code: 'JR-04',
    label: '2000–2005 Screamer V10',
    regulationNote:
      'Pure 600 kg naturally aspirated 19,000 RPM V10 on grooved tires — zero hybrid/KERS and zero DRS.',
    isGameFiction: false,
    hasHybridErs: false,
    hasKersOnly: false,
    ersMaxCapacity: 0,
    ersMaxPowerKw: 0,
    icePowerKw: 675,
    rpmLimit: 19000,
    harvestPerBrakeSec: 0,
    deployPerSec: 0,
    ersHudLabel: 'N/A',
    hasDrsZones: false,
    hasActiveFrontWing: false,
    drsDetectionGapSec: 0,
    drsDragReduction: 0,
    drsDownforceRetention: 1.0,
    groundEffectGain: 1.0,
    wakeLossSensitivity: 1.12,
    massKg: 600,
    wheelbaseM: 3.08,
    trackWidthM: 0.81,
    hasGroovedTires: true,
    allowedCompounds: ['Soft', 'Medium', 'Hard'],
    wearRateMultiplier: 0.92,
    coldTirePenalty: 0.11,
    maxSpeedKmh: 346,
    aeroDragCoeff: 0.00049,
    downforceScale: 0.94,
    steerGain: 1.14,
    accelScale: 1.05,
    audioVoice: 'v10_classic',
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

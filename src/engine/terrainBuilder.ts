import * as THREE from 'three';
import { CustomTrackTheme, TrackData } from '../types/racing';
import { getDeviceProfile } from './deviceProfile';
import { ProceduralTexturePack } from './proceduralTextures';

export type VenueBiome = 'alpine' | 'desert' | 'street' | 'parkland';

export type VenueBuildingStyle = 'modern' | 'historic' | 'desert' | 'tropical' | 'neon';

export interface VenueProfile {
  biome: VenueBiome;
  buildingStyle: VenueBuildingStyle;
  hasWater: boolean;
  hasPalms: boolean;
  hasPines: boolean;
  hasBroadleaf: boolean;
  ridgeScale: number;
  treeLineOffset: number;
  snowLineOffset: number;
  snowStrength: number;
  customTheme?: CustomTrackTheme;
  cVerge: string;
  cMid: string;
  cLush: string;
  cRock: string;
  cRidge: string;
  waterColor: number;
  waterEmissive: number;
  waterEmissiveIntensity: number;
  vergeTint: number;
  runoffTint: number;
}

const DESERT_IDS = new Set(['bh-2002', 'qa-2004', 'ae-2009', 'sa-2021']);
const STREET_IDS = new Set(['mc-1929', 'sg-2008', 'az-2016', 'us-2023', 'us-2022', 'es-2026']);
const ALPINE_IDS = new Set([
  'be-1925',
  'at-1969',
  'it-1922',
  'it-1953',
  'jp-1962',
  'br-1940',
]);
const COASTAL_IDS = new Set([
  'au-1953',
  'ca-1978',
  'mc-1929',
  'ae-2009',
  'sa-2021',
  'nl-1948',
  'sg-2008',
  'cn-2004',
  'br-1940',
  'az-2016',
  'us-2022',
]);
const PALM_IDS = new Set([
  'bh-2002',
  'qa-2004',
  'ae-2009',
  'sa-2021',
  'mc-1929',
  'sg-2008',
  'us-2022',
  'au-1953',
]);

interface CircuitOverride {
  biome?: VenueBiome;
  buildingStyle?: VenueBuildingStyle;
  hasWater?: boolean;
  hasPalms?: boolean;
  hasPines?: boolean;
  hasBroadleaf?: boolean;
  ridgeScale?: number;
  treeLineOffset?: number;
  snowLineOffset?: number;
  snowStrength?: number;
  cVerge: string;
  cMid: string;
  cLush: string;
  cRock: string;
  cRidge: string;
  waterColor?: number;
  vergeTint: number;
  runoffTint?: number;
}

const REAL_CIRCUIT_OVERRIDES: Record<string, CircuitOverride> = {
  'au-1953': {
    biome: 'parkland',
    buildingStyle: 'modern',
    hasWater: true,
    hasPalms: true,
    hasPines: false,
    hasBroadleaf: true,
    ridgeScale: 0.36,
    treeLineOffset: 165,
    cVerge: '#6b7544',
    cMid: '#787b45',
    cLush: '#385226',
    cRock: '#8a8272',
    cRidge: '#6a6858',
    waterColor: 0x105572,
    vergeTint: 0xdfe4c8,
    runoffTint: 0xdbeafe,
  },
  'es-1991': {
    biome: 'parkland',
    buildingStyle: 'modern',
    hasPines: true,
    hasBroadleaf: true,
    ridgeScale: 1.06,
    treeLineOffset: 180,
    cVerge: '#84784c',
    cMid: '#827e4c',
    cLush: '#425529',
    cRock: '#9c8a72',
    cRidge: '#7c6d59',
    vergeTint: 0xdfd4b6,
    runoffTint: 0xfecaca,
  },
  'ca-1978': {
    biome: 'parkland',
    buildingStyle: 'modern',
    hasWater: true,
    hasPines: true,
    hasBroadleaf: true,
    ridgeScale: 0.38,
    treeLineOffset: 170,
    cVerge: '#54683d',
    cMid: '#4c6d36',
    cLush: '#294c24',
    cRock: '#6f757b',
    cRidge: '#555e66',
    waterColor: 0x0d4c68,
    vergeTint: 0xdbe6d5,
    runoffTint: 0xe2e8f0,
  },
  'hu-1986': {
    biome: 'parkland',
    buildingStyle: 'historic',
    hasPines: true,
    hasBroadleaf: true,
    ridgeScale: 0.92,
    treeLineOffset: 175,
    cVerge: '#867b4c',
    cMid: '#827f4e',
    cLush: '#425426',
    cRock: '#93846c',
    cRidge: '#746a56',
    vergeTint: 0xded5b0,
    runoffTint: 0xe2e8f0,
  },
  'it-1953': {
    biome: 'alpine',
    buildingStyle: 'historic',
    hasPines: true,
    hasBroadleaf: true,
    ridgeScale: 1.04,
    treeLineOffset: 175,
    snowLineOffset: 9999,
    snowStrength: 0,
    cVerge: '#647340',
    cMid: '#587038',
    cLush: '#2e4e24',
    cRock: '#857e72',
    cRidge: '#67685c',
    vergeTint: 0xe2ebd5,
    runoffTint: 0xdcfce7,
  },
  'br-1940': {
    biome: 'alpine',
    buildingStyle: 'historic',
    hasWater: true,
    hasPines: true,
    hasBroadleaf: true,
    ridgeScale: 0.96,
    treeLineOffset: 175,
    snowLineOffset: 9999,
    snowStrength: 0,
    cVerge: '#5f6c3d',
    cMid: '#4c6d32',
    cLush: '#264b20',
    cRock: '#756b60',
    cRidge: '#585b4d',
    waterColor: 0x104c5a,
    vergeTint: 0xd9e4cb,
    runoffTint: 0xfef08a,
  },
  'mc-1929': {
    biome: 'street',
    buildingStyle: 'historic',
    hasWater: true,
    hasPalms: true,
    hasPines: true,
    hasBroadleaf: true,
    ridgeScale: 1.18,
    treeLineOffset: 135,
    cVerge: '#444b52',
    cMid: '#5c6a4a',
    cLush: '#385230',
    cRock: '#b6ad9c',
    cRidge: '#988f7e',
    waterColor: 0x0a5e7e,
    vergeTint: 0x868d94,
    runoffTint: 0xfecaca,
  },
  'it-1922': {
    biome: 'parkland',
    buildingStyle: 'historic',
    hasPines: true,
    hasBroadleaf: true,
    ridgeScale: 0.42,
    treeLineOffset: 195,
    cVerge: '#626d3c',
    cMid: '#767a44',
    cLush: '#344c22',
    cRock: '#7c7b70',
    cRidge: '#626557',
    vergeTint: 0xdfe6cc,
    runoffTint: 0xdcfce7,
  },
  'at-1969': {
    biome: 'alpine',
    buildingStyle: 'modern',
    hasPines: true,
    hasBroadleaf: true,
    ridgeScale: 1.58,
    treeLineOffset: 145,
    snowLineOffset: 245,
    snowStrength: 0.72,
    cVerge: '#546938',
    cMid: '#48682f',
    cLush: '#23451c',
    cRock: '#6e747a',
    cRidge: '#575e66',
    vergeTint: 0xdcebd2,
    runoffTint: 0xe0f2fe,
  },
  'gb-1948': {
    biome: 'parkland',
    buildingStyle: 'modern',
    hasPines: true,
    hasBroadleaf: true,
    ridgeScale: 0.44,
    treeLineOffset: 195,
    cVerge: '#6b7240',
    cMid: '#7e7d4a',
    cLush: '#3d5426',
    cRock: '#807e76',
    cRidge: '#66675a',
    vergeTint: 0xe2e6cc,
    runoffTint: 0xe2e8f0,
  },
  'be-1925': {
    biome: 'alpine',
    buildingStyle: 'historic',
    hasPines: true,
    hasBroadleaf: true,
    ridgeScale: 1.54,
    treeLineOffset: 150,
    snowLineOffset: 310,
    snowStrength: 0.25,
    cVerge: '#3e542e',
    cMid: '#2f4e25',
    cLush: '#1a3616',
    cRock: '#595f64',
    cRidge: '#444b50',
    vergeTint: 0xcfdcc6,
    runoffTint: 0xfef08a,
  },
  'jp-1962': {
    biome: 'alpine',
    buildingStyle: 'modern',
    hasPines: true,
    hasBroadleaf: true,
    ridgeScale: 1.06,
    treeLineOffset: 165,
    snowLineOffset: 285,
    snowStrength: 0.35,
    cVerge: '#4c5f36',
    cMid: '#3b5c2c',
    cLush: '#213f1c',
    cRock: '#65696f',
    cRidge: '#4e545c',
    vergeTint: 0xdce6d4,
    runoffTint: 0xdbeafe,
  },
  'bh-2002': {
    biome: 'desert',
    buildingStyle: 'desert',
    hasPalms: true,
    ridgeScale: 0.72,
    treeLineOffset: 75,
    cVerge: '#ad9169',
    cMid: '#c6a779',
    cLush: '#9e7d50',
    cRock: '#866b4c',
    cRidge: '#735a3e',
    vergeTint: 0xceb896,
    runoffTint: 0xfef3c7,
  },
  'cn-2004': {
    biome: 'parkland',
    buildingStyle: 'modern',
    hasWater: true,
    hasPines: true,
    hasBroadleaf: true,
    ridgeScale: 0.44,
    treeLineOffset: 180,
    cVerge: '#556542',
    cMid: '#486238',
    cLush: '#2d4824',
    cRock: '#6a6f74',
    cRidge: '#52595b',
    waterColor: 0x165263,
    vergeTint: 0xd6decb,
    runoffTint: 0xfecaca,
  },
  'sg-2008': {
    biome: 'street',
    buildingStyle: 'tropical',
    hasWater: true,
    hasPalms: true,
    hasBroadleaf: true,
    ridgeScale: 0.45,
    treeLineOffset: 160,
    cVerge: '#344149',
    cMid: '#3a5738',
    cLush: '#1e4022',
    cRock: '#59636e',
    cRidge: '#414c58',
    waterColor: 0x0a4966,
    vergeTint: 0x67727c,
    runoffTint: 0xe2e8f0,
  },
  'ae-2009': {
    biome: 'desert',
    buildingStyle: 'desert',
    hasWater: true,
    hasPalms: true,
    ridgeScale: 0.56,
    treeLineOffset: 80,
    cVerge: '#a9916d',
    cMid: '#c7af88',
    cLush: '#9d8259',
    cRock: '#8b7355',
    cRidge: '#756046',
    waterColor: 0x0b6d85,
    vergeTint: 0xcab698,
    runoffTint: 0xbae6fd,
  },
  'us-2012': {
    biome: 'parkland',
    buildingStyle: 'modern',
    hasPines: false,
    hasBroadleaf: true,
    ridgeScale: 0.92,
    treeLineOffset: 160,
    cVerge: '#847e4f',
    cMid: '#767543',
    cLush: '#49582a',
    cRock: '#b6a88a',
    cRidge: '#978a70',
    vergeTint: 0xd9cfa8,
    runoffTint: 0xbfdbfe,
  },
  'mx-1962': {
    biome: 'parkland',
    buildingStyle: 'modern',
    hasPines: true,
    hasBroadleaf: true,
    ridgeScale: 1.12,
    treeLineOffset: 170,
    snowLineOffset: 295,
    snowStrength: 0.35,
    cVerge: '#726b49',
    cMid: '#5f683a',
    cLush: '#3a4f28',
    cRock: '#7a7068',
    cRidge: '#5e5854',
    vergeTint: 0xd4cbb0,
    runoffTint: 0xdcfce7,
  },
  'az-2016': {
    biome: 'street',
    buildingStyle: 'historic',
    hasWater: true,
    hasBroadleaf: true,
    ridgeScale: 0.62,
    treeLineOffset: 150,
    cVerge: '#54534e',
    cMid: '#6e6553',
    cLush: '#4a4e37',
    cRock: '#b8a27c',
    cRidge: '#988564',
    waterColor: 0x0f4964,
    vergeTint: 0x8e8678,
    runoffTint: 0xe2e8f0,
  },
  'sa-2021': {
    biome: 'street',
    buildingStyle: 'tropical',
    hasWater: true,
    hasPalms: true,
    ridgeScale: 0.42,
    treeLineOffset: 90,
    cVerge: '#7a7568',
    cMid: '#baa786',
    cLush: '#968362',
    cRock: '#8d7d66',
    cRidge: '#736552',
    waterColor: 0x0b6c88,
    vergeTint: 0x9b9282,
    runoffTint: 0xd1fae5,
  },
  'qa-2004': {
    biome: 'desert',
    buildingStyle: 'desert',
    hasPalms: true,
    ridgeScale: 0.6,
    treeLineOffset: 75,
    cVerge: '#a88d65',
    cMid: '#bfa274',
    cLush: '#97784d',
    cRock: '#826749',
    cRidge: '#6d553a',
    vergeTint: 0xc9b28d,
    runoffTint: 0xfde68a,
  },
  'nl-1948': {
    biome: 'parkland',
    buildingStyle: 'historic',
    hasWater: true,
    hasPines: false,
    hasBroadleaf: true,
    ridgeScale: 0.72,
    treeLineOffset: 95,
    cVerge: '#948d5d',
    cMid: '#9f9962',
    cLush: '#627644',
    cRock: '#bca579',
    cRidge: '#c5ad80',
    waterColor: 0x164a63,
    vergeTint: 0xd6c8a2,
    runoffTint: 0xfed7aa,
  },
  'us-2022': {
    biome: 'street',
    buildingStyle: 'tropical',
    hasWater: true,
    hasPalms: true,
    hasBroadleaf: true,
    ridgeScale: 0.3,
    treeLineOffset: 170,
    cVerge: '#445448',
    cMid: '#486b42',
    cLush: '#2a4d29',
    cRock: '#7a807e',
    cRidge: '#5d6664',
    waterColor: 0x0e6e86,
    vergeTint: 0x8aa296,
    runoffTint: 0xa5f3fc,
  },
  'us-2023': {
    biome: 'street',
    buildingStyle: 'neon',
    hasPines: false,
    hasBroadleaf: false,
    ridgeScale: 0.88,
    treeLineOffset: 120,
    cVerge: '#48454b',
    cMid: '#947c64',
    cLush: '#6f5c4a',
    cRock: '#856c5c',
    cRidge: '#6b554a',
    vergeTint: 0x76707a,
    runoffTint: 0xf5d0fe,
  },
  'es-2026': {
    biome: 'street',
    buildingStyle: 'modern',
    hasPines: true,
    hasBroadleaf: true,
    ridgeScale: 0.78,
    treeLineOffset: 165,
    cVerge: '#6b6750',
    cMid: '#766f46',
    cLush: '#4a542f',
    cRock: '#8d8272',
    cRidge: '#70675a',
    vergeTint: 0x9b9582,
    runoffTint: 0xfecaca,
  },
};

export function getCircuitVenueProfile(circuit: TrackData['circuit']): VenueProfile {
  const customTheme = circuit.customTheme;
  if (customTheme === 'orbital') {
    return {
      biome: 'street',
      buildingStyle: 'neon',
      hasWater: true,
      hasPalms: false,
      hasPines: true,
      hasBroadleaf: false,
      ridgeScale: 1.55,
      treeLineOffset: 150,
      snowLineOffset: 290,
      snowStrength: 0.2,
      customTheme,
      cVerge: '#475569',
      cMid: '#334155',
      cLush: '#1e293b',
      cRock: '#64748b',
      cRidge: '#475569',
      waterColor: 0x0f3b5c,
      waterEmissive: 0x000000,
      waterEmissiveIntensity: 0,
      vergeTint: 0x7a8594,
      runoffTint: 0x7dd3fc,
    };
  }
  if (customTheme === 'caldera') {
    return {
      biome: 'desert',
      buildingStyle: 'desert',
      hasWater: true,
      hasPalms: false,
      hasPines: false,
      hasBroadleaf: false,
      ridgeScale: 1.85,
      treeLineOffset: 90,
      snowLineOffset: 9999,
      snowStrength: 0,
      customTheme,
      cVerge: '#3f3b38',
      cMid: '#292524',
      cLush: '#451a14',
      cRock: '#57534e',
      cRidge: '#3c2a24',
      waterColor: 0x3a0f08,
      waterEmissive: 0xea580c,
      waterEmissiveIntensity: 0.45,
      vergeTint: 0x827871,
      runoffTint: 0xfdba74,
    };
  }
  if (customTheme === 'canyon') {
    return {
      biome: 'desert',
      buildingStyle: 'desert',
      hasWater: false,
      hasPalms: false,
      hasPines: false,
      hasBroadleaf: false,
      ridgeScale: 1.75,
      treeLineOffset: 120,
      snowLineOffset: 9999,
      snowStrength: 0,
      customTheme,
      cVerge: '#a86942',
      cMid: '#bd693e',
      cLush: '#8f4726',
      cRock: '#7c3f26',
      cRidge: '#6a3520',
      waterColor: 0x0e4f6e,
      waterEmissive: 0x000000,
      waterEmissiveIntensity: 0,
      vergeTint: 0xc29874,
      runoffTint: 0xfed7aa,
    };
  }
  if (customTheme === 'glacier') {
    return {
      biome: 'alpine',
      buildingStyle: 'modern',
      hasWater: true,
      hasPalms: false,
      hasPines: true,
      hasBroadleaf: false,
      ridgeScale: 1.65,
      treeLineOffset: 110,
      snowLineOffset: 95,
      snowStrength: 0.85,
      customTheme,
      cVerge: '#94a3b8',
      cMid: '#cbd5e1',
      cLush: '#64748b',
      cRock: '#475569',
      cRidge: '#526072',
      waterColor: 0x5fa8d3,
      waterEmissive: 0x000000,
      waterEmissiveIntensity: 0,
      vergeTint: 0xdbe4ef,
      runoffTint: 0xbae6fd,
    };
  }
  if (customTheme === 'quantum') {
    return {
      biome: 'street',
      buildingStyle: 'neon',
      hasWater: false,
      hasPalms: false,
      hasPines: true,
      hasBroadleaf: false,
      ridgeScale: 1.45,
      treeLineOffset: 160,
      snowLineOffset: 9999,
      snowStrength: 0,
      customTheme,
      cVerge: '#272b3b',
      cMid: '#1a1e2e',
      cLush: '#141726',
      cRock: '#3b4261',
      cRidge: '#2c344f',
      waterColor: 0x0e4f6e,
      waterEmissive: 0x000000,
      waterEmissiveIntensity: 0,
      vergeTint: 0x566074,
      runoffTint: 0xc4b5fd,
    };
  }

  const circuitId = circuit.id;
  const ov = REAL_CIRCUIT_OVERRIDES[circuitId];
  const biome: VenueBiome =
    ov?.biome ??
    (DESERT_IDS.has(circuitId)
      ? 'desert'
      : STREET_IDS.has(circuitId)
        ? 'street'
        : ALPINE_IDS.has(circuitId)
          ? 'alpine'
          : 'parkland');

  return {
    biome,
    buildingStyle: ov?.buildingStyle ?? (biome === 'desert' ? 'desert' : biome === 'street' ? 'modern' : 'historic'),
    hasWater: ov?.hasWater ?? COASTAL_IDS.has(circuitId),
    hasPalms: ov?.hasPalms ?? PALM_IDS.has(circuitId),
    hasPines: ov?.hasPines ?? (biome === 'alpine' || biome === 'parkland'),
    hasBroadleaf: ov?.hasBroadleaf ?? (biome === 'parkland' || biome === 'alpine' || biome === 'street'),
    ridgeScale: ov?.ridgeScale ?? (biome === 'alpine' ? 1.45 : biome === 'desert' ? 0.78 : biome === 'street' ? 0.65 : 0.92),
    treeLineOffset: ov?.treeLineOffset ?? (biome === 'alpine' ? 145 : biome === 'desert' ? 65 : 185),
    snowLineOffset: ov?.snowLineOffset ?? (biome === 'alpine' ? 275 : 9999),
    snowStrength: ov?.snowStrength ?? (biome === 'alpine' ? 0.55 : 0),
    cVerge: ov?.cVerge ?? (biome === 'desert' ? '#9f8764' : biome === 'street' ? '#363d46' : '#666f3f'),
    cMid: ov?.cMid ?? (biome === 'desert' ? '#b59a70' : biome === 'street' ? '#414c57' : '#7b7a48'),
    cLush: ov?.cLush ?? (biome === 'desert' ? '#95774d' : biome === 'street' ? '#334632' : '#3a4e24'),
    cRock: ov?.cRock ?? (biome === 'desert' ? '#7a6144' : '#747269'),
    cRidge: ov?.cRidge ?? (biome === 'desert' ? '#6b533a' : biome === 'alpine' ? '#565b62' : '#5e5f53'),
    waterColor: ov?.waterColor ?? (circuitId === 'ae-2009' ? 0x0c637a : circuitId === 'nl-1948' ? 0x164a63 : 0x0b425e),
    waterEmissive: 0x000000,
    waterEmissiveIntensity: 0,
    vergeTint: ov?.vergeTint ?? (biome === 'desert' ? 0xb8a586 : biome === 'street' ? 0x626a73 : 0xeff3eb),
    runoffTint: ov?.runoffTint ?? 0xffffff,
  };
}

export interface VenueLandformProfile {
  valleyAngleRad: number;
  valleyStrength: number;
  ridgeAzimuthRad: number;
  ridgeAsymmetry: number;
  cliffStrataBias: number;
  harborCutBias: number;
  terraceUrbanSteps: number;
}

export function getVenueLandformProfile(
  circuit: TrackData['circuit'],
  profile: VenueProfile
): VenueLandformProfile {
  switch (circuit.id) {
    case 'be-1925':
      return {
        valleyAngleRad: Math.PI * 0.24,
        valleyStrength: 1.4,
        ridgeAzimuthRad: -Math.PI * 0.42,
        ridgeAsymmetry: 0.46,
        cliffStrataBias: 0.4,
        harborCutBias: 0,
        terraceUrbanSteps: 0,
      };
    case 'mc-1929':
      return {
        valleyAngleRad: Math.PI * 0.45,
        valleyStrength: 0.45,
        ridgeAzimuthRad: -Math.PI * 0.55,
        ridgeAsymmetry: 0.75,
        cliffStrataBias: 0.92,
        harborCutBias: 1.55,
        terraceUrbanSteps: 1,
      };
    case 'nl-1948':
      return {
        valleyAngleRad: 0.0,
        valleyStrength: 0.3,
        ridgeAzimuthRad: Math.PI * 0.1,
        ridgeAsymmetry: 0.54,
        cliffStrataBias: 0.14,
        harborCutBias: 1.4,
        terraceUrbanSteps: 0,
      };
    case 'at-1969':
      return {
        valleyAngleRad: Math.PI * 0.14,
        valleyStrength: 1.2,
        ridgeAzimuthRad: -Math.PI * 0.48,
        ridgeAsymmetry: 0.62,
        cliffStrataBias: 0.45,
        harborCutBias: 0,
        terraceUrbanSteps: 0,
      };
    case 'jp-1962':
      return {
        valleyAngleRad: -Math.PI * 0.28,
        valleyStrength: 0.85,
        ridgeAzimuthRad: -Math.PI * 0.18,
        ridgeAsymmetry: 0.38,
        cliffStrataBias: 0.45,
        harborCutBias: 0,
        terraceUrbanSteps: 0.25,
      };
    case 'br-1940':
      return {
        valleyAngleRad: Math.PI * 0.32,
        valleyStrength: 0.8,
        ridgeAzimuthRad: Math.PI * 0.42,
        ridgeAsymmetry: 0.26,
        cliffStrataBias: 0.24,
        harborCutBias: 1.1,
        terraceUrbanSteps: 0.35,
      };
    case 'us-2012':
      return {
        valleyAngleRad: Math.PI * 0.1,
        valleyStrength: 0.58,
        ridgeAzimuthRad: -Math.PI * 0.65,
        ridgeAsymmetry: 0.48,
        cliffStrataBias: 0.42,
        harborCutBias: 0,
        terraceUrbanSteps: 0,
      };
    case 'hu-1986':
      return {
        valleyAngleRad: Math.PI * 0.18,
        valleyStrength: 0.95,
        ridgeAzimuthRad: Math.PI * 0.52,
        ridgeAsymmetry: 0.34,
        cliffStrataBias: 0.2,
        harborCutBias: 0,
        terraceUrbanSteps: 0,
      };
    case 'es-1991':
      return {
        valleyAngleRad: -Math.PI * 0.22,
        valleyStrength: 0.62,
        ridgeAzimuthRad: -Math.PI * 0.38,
        ridgeAsymmetry: 0.46,
        cliffStrataBias: 0.48,
        harborCutBias: 0,
        terraceUrbanSteps: 0.15,
      };
    case 'it-1953':
      return {
        valleyAngleRad: Math.PI * 0.08,
        valleyStrength: 0.88,
        ridgeAzimuthRad: Math.PI * 0.72,
        ridgeAsymmetry: 0.36,
        cliffStrataBias: 0.28,
        harborCutBias: 0,
        terraceUrbanSteps: 0.15,
      };
    case 'mx-1962':
      return {
        valleyAngleRad: Math.PI * 0.26,
        valleyStrength: 0.72,
        ridgeAzimuthRad: Math.PI * 0.34,
        ridgeAsymmetry: 0.42,
        cliffStrataBias: 0.45,
        harborCutBias: 0,
        terraceUrbanSteps: 0.25,
      };
    case 'gb-1948':
    case 'it-1922':
      return {
        valleyAngleRad: Math.PI * 0.15,
        valleyStrength: 0.2,
        ridgeAzimuthRad: Math.PI * 0.2,
        ridgeAsymmetry: 0.1,
        cliffStrataBias: 0.08,
        harborCutBias: 0,
        terraceUrbanSteps: 0,
      };
    case 'au-1953':
    case 'cn-2004':
    case 'us-2022':
      return {
        valleyAngleRad: Math.PI * 0.22,
        valleyStrength: 0.24,
        ridgeAzimuthRad: -Math.PI * 0.4,
        ridgeAsymmetry: 0.14,
        cliffStrataBias: 0.12,
        harborCutBias: 1.25,
        terraceUrbanSteps: profile.biome === 'street' ? 0.35 : 0,
      };
    case 'bh-2002':
    case 'qa-2004':
      return {
        valleyAngleRad: -Math.PI * 0.15,
        valleyStrength: 0.38,
        ridgeAzimuthRad: Math.PI * 0.45,
        ridgeAsymmetry: 0.38,
        cliffStrataBias: 0.62,
        harborCutBias: 0,
        terraceUrbanSteps: 0,
      };
    case 'sa-2021':
    case 'az-2016':
    case 'ae-2009':
    case 'sg-2008':
    case 'ca-1978':
      return {
        valleyAngleRad: Math.PI * 0.35,
        valleyStrength: 0.22,
        ridgeAzimuthRad: -Math.PI * 0.45,
        ridgeAsymmetry: 0.24,
        cliffStrataBias: circuit.id === 'az-2016' ? 0.48 : 0.16,
        harborCutBias: 1.38,
        terraceUrbanSteps: profile.biome === 'street' ? 0.45 : 0,
      };
    case 'us-2023':
    case 'es-2026':
      return {
        valleyAngleRad: Math.PI * 0.32,
        valleyStrength: 0.36,
        ridgeAzimuthRad: -Math.PI * 0.52,
        ridgeAsymmetry: 0.38,
        cliffStrataBias: 0.36,
        harborCutBias: 0,
        terraceUrbanSteps: 0.4,
      };
  }
  if (profile.biome === 'alpine') {
    return {
      valleyAngleRad: Math.PI * 0.18,
      valleyStrength: 0.9,
      ridgeAzimuthRad: -Math.PI * 0.3,
      ridgeAsymmetry: 0.34,
      cliffStrataBias: 0.5,
      harborCutBias: 0,
      terraceUrbanSteps: 0,
    };
  }
  if (profile.biome === 'street') {
    return {
      valleyAngleRad: Math.PI * 0.35,
      valleyStrength: 0.25,
      ridgeAzimuthRad: -Math.PI * 0.5,
      ridgeAsymmetry: 0.28,
      cliffStrataBias: 0.2,
      harborCutBias: profile.hasWater ? 1.15 : 0,
      terraceUrbanSteps: 0.5,
    };
  }
  return {
    valleyAngleRad: Math.PI * 0.12,
    valleyStrength: 0.45,
    ridgeAzimuthRad: Math.PI * 0.22,
    ridgeAsymmetry: 0.18,
    cliffStrataBias: profile.biome === 'desert' ? 0.6 : 0.15,
    harborCutBias: profile.hasWater ? 1.0 : 0,
    terraceUrbanSteps: 0,
  };
}


// Fast deterministic 2D hash & value noise (zero allocations)
function hash2(ix: number, iz: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function noise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm2D(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise2D(x * freq, z * freq);
    norm += amp;
    freq *= 2.04;
    amp *= 0.5;
  }
  return sum / norm;
}

function ridgedFbm2D(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.55;
  let freq = 1;
  let weight = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = noise2D(x * freq, z * freq);
    let signal = 1 - Math.abs(n * 2 - 1);
    signal *= signal;
    signal *= weight;
    weight = Math.max(0.2, Math.min(1, signal * 1.8));
    sum += signal * amp;
    norm += amp;
    freq *= 2.12;
    amp *= 0.5;
  }
  return sum / norm;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

interface SpatialGrid {
  minX: number;
  minZ: number;
  cellSize: number;
  cols: number;
  rows: number;
  cells: number[][];
}

function buildTrackSpatialGrid(samples: TrackData['samples'], bounds: TrackData['bounds']): SpatialGrid {
  const pad = 260;
  const cellSize = 56;
  const minX = bounds.minX - pad;
  const minZ = bounds.minZ - pad;
  const maxX = bounds.maxX + pad;
  const maxZ = bounds.maxZ + pad;
  const cols = Math.max(1, Math.ceil((maxX - minX) / cellSize));
  const rows = Math.max(1, Math.ceil((maxZ - minZ) / cellSize));
  const cells: number[][] = Array.from({ length: cols * rows }, () => []);

  for (let i = 0; i < samples.length; i++) {
    const p = samples[i].position;
    const cx = Math.max(0, Math.min(cols - 1, Math.floor((p.x - minX) / cellSize)));
    const cz = Math.max(0, Math.min(rows - 1, Math.floor((p.z - minZ) / cellSize)));
    cells[cz * cols + cx].push(i);
  }
  return { minX, minZ, cellSize, cols, rows, cells };
}

export interface TerrainSystemHandle {
  mesh: THREE.Object3D;
  material: THREE.MeshStandardMaterial;
  sampleHeight: (x: number, z: number) => number;
  sampleTrackDistance: (x: number, z: number) => number;
  setWetMode: (wet: boolean) => void;
  updateAtmosphere: (
    horizonColor: THREE.Color,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    nightFactor: number,
    cloudCover?: number
  ) => void;
  updateTime?: (timeSec: number) => void;
  dispose: () => void;
}

export function buildTerrainSystem(
  track: TrackData,
  profile: VenueProfile,
  textures: ProceduralTexturePack,
  bridgeMask: boolean[]
): TerrainSystemHandle {
  const device = getDeviceProfile();
  const samples = track.samples;
  const n = samples.length;
  const designSamples = track.design?.samples;
  const grid = buildTrackSpatialGrid(samples, track.bounds);
  const landform = getVenueLandformProfile(track.circuit, profile);

  const cx = track.bounds.centerX;
  const cz = track.bounds.centerZ;
  const trackRadius = Math.max(240, track.bounds.radius);

  // Waterfront basin anchor (mirrors trackMeshBuilder coastal water placement)
  const hasCoastalBay =
    profile.hasWater && profile.customTheme !== 'caldera' && profile.customTheme !== 'glacier';
  const waterCx = cx + trackRadius * (track.circuit.id === 'mc-1929' ? 1.18 : 1.48);
  const waterCz = cz - trackRadius * (track.circuit.id === 'mc-1929' ? -0.15 : 0.45);
  const waterY = track.minElevationM - 1.25;

  // Deterministic per-circuit noise offset so every venue has distinct geology
  let seedOffset = 0;
  for (let i = 0; i < track.circuit.id.length; i++) {
    seedOffset += track.circuit.id.charCodeAt(i) * (i + 1) * 1.37;
  }
  const ox = (seedOffset % 200) * 1.7;
  const oz = ((seedOffset * 1.31) % 200) * 1.9;
  const valCos = Math.cos(landform.valleyAngleRad);
  const valSin = Math.sin(landform.valleyAngleRad);
  const rdgCos = Math.cos(landform.ridgeAzimuthRad);
  const rdgSin = Math.sin(landform.ridgeAzimuthRad);

  const queryTrack = (vx: number, vz: number) => {
    const cellX = Math.floor((vx - grid.minX) / grid.cellSize);
    const cellZ = Math.floor((vz - grid.minZ) / grid.cellSize);

    let bestDistSq = 195 * 195;
    let bestY = track.minElevationM;
    let bestIdx = 0;
    let bestBridge = false;

    if (cellX >= -3 && cellX < grid.cols + 3 && cellZ >= -3 && cellZ < grid.rows + 3) {
      const rStartX = Math.max(0, cellX - 3);
      const rEndX = Math.min(grid.cols - 1, cellX + 3);
      const rStartZ = Math.max(0, cellZ - 3);
      const rEndZ = Math.min(grid.rows - 1, cellZ + 3);

      for (let gz = rStartZ; gz <= rEndZ; gz++) {
        const rowOff = gz * grid.cols;
        for (let gx = rStartX; gx <= rEndX; gx++) {
          const bucket = grid.cells[rowOff + gx];
          for (let k = 0; k < bucket.length; k++) {
            const idx = bucket[k];
            const s = samples[idx];
            const sp = s.position;
            const dx = vx - sp.x;
            const dz = vz - sp.z;
            const d2 = dx * dx + dz * dz;
            if (d2 < bestDistSq) {
              bestDistSq = d2;
              bestY = sp.y;
              bestIdx = idx;
              bestBridge = bridgeMask[idx] ?? false;
            }
          }
        }
      }
    }

    // Continuous piecewise-linear spline segment projection (eliminates discrete sample scalloping along straights & corners)
    let contDist = 195;
    let contDatumY = bestY;
    let contLat = 0;
    let contBankY = 0;
    let segIdxA = bestIdx;

    if (bestDistSq < 195 * 195) {
      const base = samples[bestIdx];
      const nextIdx = (bestIdx + 1) % n;
      const prevIdx = (bestIdx - 1 + n) % n;
      const next = samples[nextIdx];
      const prev = samples[prevIdx];

      const fwdDx = next.position.x - base.position.x;
      const fwdDz = next.position.z - base.position.z;
      const fwdDot = (vx - base.position.x) * fwdDx + (vz - base.position.z) * fwdDz;

      let p0 = base;
      let p1 = next;
      let segT = 0;
      if (fwdDot >= 0) {
        const lenSq = fwdDx * fwdDx + fwdDz * fwdDz || 1;
        segT = Math.max(0, Math.min(1, fwdDot / lenSq));
        segIdxA = bestIdx;
      } else {
        const bckDx = base.position.x - prev.position.x;
        const bckDz = base.position.z - prev.position.z;
        const lenSq = bckDx * bckDx + bckDz * bckDz || 1;
        segT = Math.max(0, Math.min(1, ((vx - prev.position.x) * bckDx + (vz - prev.position.z) * bckDz) / lenSq));
        p0 = prev;
        p1 = base;
        segIdxA = prevIdx;
      }

      const cxS = p0.position.x + (p1.position.x - p0.position.x) * segT;
      const czS = p0.position.z + (p1.position.z - p0.position.z) * segT;
      contDatumY = p0.position.y + (p1.position.y - p0.position.y) * segT;

      const rx = p0.right.x + (p1.right.x - p0.right.x) * segT;
      const ry = p0.right.y + (p1.right.y - p0.right.y) * segT;
      const rz = p0.right.z + (p1.right.z - p0.right.z) * segT;
      const rLen = Math.hypot(rx, ry, rz) || 1;
      const rnx = rx / rLen;
      contBankY = ry / rLen;
      const rnz = rz / rLen;

      const dpx = vx - cxS;
      const dpz = vz - czS;
      contDist = Math.hypot(dpx, dpz);
      contLat = dpx * rnx + dpz * rnz;
    }

    // Pull terrain cleanly down beneath genuine non-contiguous overpass/bridge crossings
    let datumY = contDatumY;
    if (bestBridge && cellX >= -3 && cellX < grid.cols + 3 && cellZ >= -3 && cellZ < grid.rows + 3) {
      const rStartX = Math.max(0, cellX - 2);
      const rEndX = Math.min(grid.cols - 1, cellX + 2);
      const rStartZ = Math.max(0, cellZ - 2);
      const rEndZ = Math.min(grid.rows - 1, cellZ + 2);
      const minSep = Math.max(12, Math.floor(n * 0.05));
      for (let gz = rStartZ; gz <= rEndZ; gz++) {
        const rowOff = gz * grid.cols;
        for (let gx = rStartX; gx <= rEndX; gx++) {
          const bucket = grid.cells[rowOff + gx];
          for (let k = 0; k < bucket.length; k++) {
            const idx = bucket[k];
            const diff = Math.min(Math.abs(idx - bestIdx), n - Math.abs(idx - bestIdx));
            if (diff < minSep) continue;
            const sp = samples[idx].position;
            const dx = vx - sp.x;
            const dz = vz - sp.z;
            if (dx * dx + dz * dz < 68 * 68 && contDatumY - sp.y > 4.0 && sp.y < datumY) {
              datumY = sp.y;
            }
          }
        }
      }
    }

    const ds = designSamples?.[segIdxA];
    const sideRunoffW = ds
      ? (contLat < 0 ? ds.halfWidthLeftM + ds.runoffLeftWidthM : ds.halfWidthRightM + ds.runoffRightWidthM) + 2.6
      : 16.8;

    return { dist: Math.min(195, contDist), datumY, bestIdx, isBridge: bestBridge, bestLat: contLat, bestBankY: contBankY, sideRunoffW };
  };

  interface EvalPoint {
    y: number;
    dist: number;
    dirtWear: number;
    patchNoise: number;
    mountainElevation: number;
    relRadius: number;
    cavityOccl: number;
  }

  // Evaluate sculpted geological terrain height + metadata at any world (x, z)
  const evaluatePoint = (vx: number, vz: number, detailOctaves = 4, isHorizonRing = false): EvalPoint => {
    const q = queryTrack(vx, vz);
    const dist = q.dist;
    const bankClamp = Math.max(-q.sideRunoffW, Math.min(q.sideRunoffW, q.bestLat));
    const bankOffset = q.bestBankY * bankClamp * 0.94;
    const roadDatum = q.datumY + bankOffset - 0.34;

    const relX = vx - cx;
    const relZ = vz - cz;

    // Domain warp coordinates for natural geological folding & carved erosion gullies
    const wx = vx * 0.0014 + ox;
    const wz = vz * 0.0014 + oz;
    const warpX = (fbm2D(wx * 1.4 + 3.1, wz * 1.4 + 1.7, 2) - 0.5) * 0.72;
    const warpZ = (fbm2D(wx * 1.4 + 8.4, wz * 1.4 + 5.2, 2) - 0.5) * 0.72;

    const rFbm = ridgedFbm2D(wx * 1.35 + warpX, wz * 1.35 + warpZ, detailOctaves);
    const mFbm = fbm2D(wx * 2.2 - warpZ, wz * 2.2 + warpX, Math.max(2, detailOctaves - 1));
    const gullyRaw = Math.abs(fbm2D(wx * 3.2 + warpX * 1.2, wz * 3.2 - warpZ * 1.2, 3) - 0.5) * 2.0;
    const erosionCut = Math.pow(gullyRaw, 0.78);
    const fineDetail =
      !isHorizonRing && detailOctaves >= 3 ? (fbm2D(vx * 0.022 + ox, vz * 0.022 + oz, 2) - 0.5) * 2.4 : 0;

    const distFromCenter = Math.hypot(relX, relZ);
    const relRadius = distFromCenter / trackRadius;

    // Venue-specific macro river valley & directional ridge asymmetry
    const valleyCoord = (relX * valCos - relZ * valSin) / trackRadius;
    const valleyCarve = Math.exp(-valleyCoord * valleyCoord * 3.4) * landform.valleyStrength * 18.0;
    const ridgeProj = (relX * rdgCos + relZ * rdgSin) / Math.max(1, distFromCenter);
    const directionalBias = 1.0 + Math.max(-0.52, ridgeProj) * landform.ridgeAsymmetry;

    // Sweeping wind-carved sand dunes & rocky limestone mesas for desert circuits (Bahrain, Qatar, Abu Dhabi, Jeddah)
    let desertForm = 0;
    if (profile.biome === 'desert' && !profile.customTheme) {
      const duneCoord = (vx * 0.0095 + vz * 0.0052) + (mFbm - 0.5) * 2.4;
      const duneWave = Math.sin(duneCoord) * 0.5 + 0.5;
      const barchan = Math.pow(duneWave, 1.45) * 9.5;
      const mesaMask = smoothstep(0.62, 0.76, fbm2D(wx * 2.9 + 5.1, wz * 2.9 - 2.3, 3));
      desertForm = (barchan + mesaMask * 22.0) * smoothstep(0.85, 1.55, relRadius);
    }

    // Near-track rolling meadow undulations & natural drainage swales
    const nearHills =
      (mFbm - 0.45) * (15 + track.elevationDeltaM * 0.36) +
      (rFbm - 0.36) * 10 * profile.ridgeScale +
      fineDetail +
      desertForm -
      valleyCarve * smoothstep(0.6, 2.2, relRadius);

    // Multi-tiered geological mountain ranges with smooth sweeping ridgelines (prevents low-poly triangular cones)
    const tier1 = smoothstep(1.06, 1.85, relRadius);
    const tier2 = smoothstep(1.65, 2.85, relRadius);
    const tier3 = smoothstep(2.55, 4.15, relRadius);

    const broadRidge = fbm2D(wx * 0.62 + warpX * 0.8, wz * 0.62 + warpZ * 0.8, 3);
    const ridgeShape = ridgedFbm2D(wx * 0.78 + warpX, wz * 0.78 + warpZ, Math.min(3, detailOctaves));
    const peakShape = fbm2D(wx * 0.42 - warpZ * 0.7, wz * 0.42 + warpX * 0.7, 3);
    const smoothPeak = broadRidge * 0.55 + Math.pow(ridgeShape, 0.85) * 0.45;

    let mountainElevation =
      (tier1 * (12 + smoothPeak * 38 * (0.45 + 0.55 * erosionCut)) * profile.ridgeScale +
        tier2 * (22 + smoothPeak * 92 * (0.5 + 0.5 * erosionCut) + mFbm * 22) * profile.ridgeScale +
        tier3 * (38 + peakShape * 165 + smoothPeak * 64) * profile.ridgeScale) *
      directionalBias;

    // Urban cliffside stepping (Monaco Tête de Chien escarpment & coastal hillside terraces)
    if (landform.terraceUrbanSteps > 0 && mountainElevation > 18) {
      const stepH = 18;
      const stepped = Math.floor(mountainElevation / stepH) * stepH + (mountainElevation % stepH) * 0.52;
      const escarpBlend = smoothstep(0.15, 0.75, ridgeProj);
      mountainElevation = mountainElevation * (1 - escarpBlend * 0.55) + stepped * (escarpBlend * 0.55);
    }

    // Custom Canyon & Caldera dramatic terrain shaping
    if (profile.customTheme === 'canyon') {
      const mesaRaw = fbm2D(wx * 1.8 + warpX, wz * 1.8 + warpZ, 3);
      const terraced = Math.floor(mesaRaw * 5.0) / 5.0 + (mesaRaw % 0.2) * 0.35;
      mountainElevation += tier1 * terraced * 145;
    } else if (profile.customTheme === 'caldera') {
      const rimFactor = Math.exp(-Math.pow((relRadius - 1.55) / 0.55, 2));
      mountainElevation += rimFactor * 165 + tier2 * 140 * ridgeShape;
    }

    // Coastal bay depression on waterfront circuits so harbor stays open while inland rises into hills
    let waterMask = 0;
    if (hasCoastalBay) {
      const dWater = Math.hypot(vx - waterCx, vz - waterCz);
      const baySpan = trackRadius * (1.35 + landform.harborCutBias * 0.14);
      waterMask = 1 - smoothstep(trackRadius * 0.58, baySpan, dWater);
      mountainElevation *= 1 - waterMask * 0.94;
    }

    // Horizon outer taper beyond 4100m so outer mesh sits cleanly inside horizon fog
    const maxEdge = Math.max(trackRadius * 4.85, 4800);
    const horizonTaper = 1 - smoothstep(maxEdge * 0.82, maxEdge * 0.99, distFromCenter);
    mountainElevation *= horizonTaper;

    // Sculpted blend between road prism, graded shoulder swale, and surrounding geology
    const baseTerrain = track.minElevationM + nearHills + mountainElevation;
    const naturalY = hasCoastalBay ? baseTerrain * (1 - waterMask) + (waterY - 2.4) * waterMask : baseTerrain;

    const shoulderLock = Math.max(14.2, q.sideRunoffW - 0.45);
    let finalY: number;
    if (dist <= shoulderLock) {
      finalY = roadDatum;
    } else if (dist < 175) {
      const swaleDist = shoulderLock + 2.4;
      const swale = -0.14 * Math.exp(-Math.pow((dist - swaleDist) / 2.8, 2));
      const delta = naturalY - roadDatum;
      if (q.isBridge) {
        const bridgeBlend = smoothstep(shoulderLock, 74, dist);
        finalY = roadDatum * (1 - bridgeBlend) + Math.min(naturalY, roadDatum + 4) * bridgeBlend;
      } else if (delta > 0) {
        const cutDist = Math.max(0, dist - swaleDist);
        const maxCutRise = cutDist * 0.68 + Math.sin(Math.min(cutDist, 32) * 0.14) * 0.75;
        const cutBlend = smoothstep(shoulderLock, shoulderLock + 26, dist);
        finalY = roadDatum + swale + Math.min(delta, maxCutRise) * cutBlend;
      } else {
        const fillDist = Math.max(0, dist - (shoulderLock + 0.6));
        const maxDrop = fillDist * 0.48;
        const fillBlend = smoothstep(shoulderLock, shoulderLock + 24, dist);
        finalY = roadDatum + swale + Math.max(delta, -maxDrop) * fillBlend;
      }
    } else {
      finalY = naturalY;
    }

    // Keep trackside start/finish pit & grandstand pads gently graded so buildings sit naturally
    if (dist < 56 && (q.bestIdx < 28 || q.bestIdx > n - 28)) {
      const padBlend = 1 - smoothstep(18, 56, dist);
      finalY = finalY * (1 - padBlend * 0.85) + roadDatum * (padBlend * 0.85);
    }

    // Kerb/runoff dirt & rubber wear factor (strongest just outside runoff edge 13..28m)
    const dirtWear =
      dist < 29
        ? (1 - smoothstep(13.2, 28.5, dist)) * (0.52 + 0.48 * noise2D(vx * 0.095, vz * 0.095))
        : 0;

    return {
      y: finalY,
      dist,
      dirtWear,
      patchNoise: fbm2D(vx * 0.017 + 4.2, vz * 0.017 - 2.7, 3),
      mountainElevation,
      relRadius,
      cavityOccl: Math.max(0.76, Math.min(1.04, 0.84 + erosionCut * 0.2)),
    };
  };

  // Helper to bake vertex attributes for any evaluated vertex index
  const cVerge = new THREE.Color(profile.cVerge);
  const cMid = new THREE.Color(profile.cMid);
  const cLush = new THREE.Color(profile.cLush);
  const cRock = new THREE.Color(profile.cRock);
  const cRidge = new THREE.Color(profile.cRidge);
  const tmpCol = new THREE.Color();

  const writeVertex = (
    ptr: number,
    wx: number,
    wz: number,
    yOverride: number | null,
    res: EvalPoint,
    positions: Float32Array,
    uvs: Float32Array,
    colors: Float32Array,
    terrainMeta: Float32Array
  ) => {
    const yVal = yOverride !== null ? yOverride : res.y;
    positions[ptr * 3] = wx;
    positions[ptr * 3 + 1] = yVal;
    positions[ptr * 3 + 2] = wz;

    uvs[ptr * 2] = wx * 0.045;
    uvs[ptr * 2 + 1] = wz * 0.045;

    tmpCol.copy(cMid);
    if (res.dist < 34) {
      tmpCol.lerp(cVerge, (1 - smoothstep(14, 34, res.dist)) * 0.75);
    } else if (res.patchNoise > 0.46) {
      tmpCol.lerp(cLush, Math.min(0.78, (res.patchNoise - 0.46) * 1.75));
    }
    if (res.mountainElevation > 22) {
      tmpCol.lerp(cRidge, Math.min(0.84, (res.mountainElevation - 22) / 108));
    }
    if (res.mountainElevation > 88) {
      tmpCol.lerp(cRock, Math.min(0.82, (res.mountainElevation - 88) / 150));
    }
    tmpCol.multiplyScalar(res.cavityOccl);

    colors[ptr * 3] = tmpCol.r;
    colors[ptr * 3 + 1] = tmpCol.g;
    colors[ptr * 3 + 2] = tmpCol.b;

    terrainMeta[ptr * 4] = res.dirtWear;
    terrainMeta[ptr * 4 + 1] = yVal - track.minElevationM;
    terrainMeta[ptr * 4 + 2] = res.patchNoise + landform.cliffStrataBias * 0.14;
    terrainMeta[ptr * 4 + 3] = Math.min(1, res.relRadius / 4.5);
  };

  // Ring extents:
  // Ring 1: Near corridor (-nearSpan..nearSpan), dense (~4.5m..8m cells)
  // Ring 2: Mid landform annulus (nearSpan..midSpan) with dropped seam skirt
  // Ring 3: Far horizon clipmap ring (midSpan..farSpan) with dropped seam skirt & zero micro-bump
  const nearSpan = Math.max(trackRadius + 185, 650);
  const midSpan = Math.max(trackRadius * 2.15, 2000);
  const farSpan = Math.max(trackRadius * 4.85, 4800);

  // ── Ring 1: High-Detail Near Track Corridor Mesh (~5.5m cells desktop, ~9.5m mobile) ─
  const nearSegs = device.isMobileOrTablet ? 124 : 216;
  const nearCount = (nearSegs + 1) * (nearSegs + 1);
  const nearPos = new Float32Array(nearCount * 3);
  const nearUv = new Float32Array(nearCount * 2);
  const nearCol = new Float32Array(nearCount * 3);
  const nearMeta = new Float32Array(nearCount * 4);

  let ptr = 0;
  for (let iz = 0; iz <= nearSegs; iz++) {
    const vzNorm = (iz / nearSegs) * 2 - 1;
    const wz = cz + vzNorm * nearSpan;
    for (let ix = 0; ix <= nearSegs; ix++) {
      const uxNorm = (ix / nearSegs) * 2 - 1;
      const wx = cx + uxNorm * nearSpan;
      const res = evaluatePoint(wx, wz, 4);
      writeVertex(ptr++, wx, wz, null, res, nearPos, nearUv, nearCol, nearMeta);
    }
  }
  const nearIndices = new Uint32Array(nearSegs * nearSegs * 6);
  let iPtr = 0;
  const rowStride = nearSegs + 1;
  for (let iz = 0; iz < nearSegs; iz++) {
    for (let ix = 0; ix < nearSegs; ix++) {
      const a = iz * rowStride + ix;
      const b = a + 1;
      const c = a + rowStride;
      const d = c + 1;
      nearIndices[iPtr++] = a;
      nearIndices[iPtr++] = c;
      nearIndices[iPtr++] = b;
      nearIndices[iPtr++] = b;
      nearIndices[iPtr++] = c;
      nearIndices[iPtr++] = d;
    }
  }
  const nearGeo = new THREE.BufferGeometry();
  nearGeo.setAttribute('position', new THREE.BufferAttribute(nearPos, 3));
  nearGeo.setAttribute('uv', new THREE.BufferAttribute(nearUv, 2));
  nearGeo.setAttribute('color', new THREE.BufferAttribute(nearCol, 3));
  nearGeo.setAttribute('aTerrainMeta', new THREE.BufferAttribute(nearMeta, 4));
  nearGeo.setIndex(new THREE.BufferAttribute(nearIndices, 1));
  nearGeo.computeVertexNormals();

  // Helper: Square-Annulus Ring Grid with downward seam skirt (eliminates T-junction holes between rings)
  const buildAnnulusRingGeometry = (
    innerHalf: number,
    outerHalf: number,
    sideSegs: number,
    radialSegs: number,
    skirtDropM: number,
    detailOctaves: number,
    isHorizonRing = false
  ) => {
    const perimVerts = sideSegs * 4;
    const totalRadialRows = radialSegs + 2; // row 0 = skirt, row 1 = innerHalf, row radialSegs+1 = outerHalf
    const ringStride = perimVerts + 1; // close UV/vertex loop cleanly
    const vCount = totalRadialRows * ringStride;

    const rPos = new Float32Array(vCount * 3);
    const rUv = new Float32Array(vCount * 2);
    const rCol = new Float32Array(vCount * 3);
    const rMeta = new Float32Array(vCount * 4);

    const perimDir = (pIdx: number): [number, number] => {
      const wrap = pIdx % perimVerts;
      const side = Math.floor(wrap / sideSegs);
      const t = (wrap % sideSegs) / sideSegs;
      if (side === 0) return [-1 + 2 * t, -1];
      if (side === 1) return [1, -1 + 2 * t];
      if (side === 2) return [1 - 2 * t, 1];
      return [-1, 1 - 2 * t];
    };

    for (let r = 0; r < totalRadialRows; r++) {
      const isSkirt = r === 0;
      const frac = isSkirt ? 0 : (r - 1) / radialSegs;
      const easedFrac = frac * 0.45 + frac * frac * 0.55;
      const radiusSpan = innerHalf + easedFrac * (outerHalf - innerHalf);

      for (let p = 0; p < ringStride; p++) {
        const [dx, dz] = perimDir(p);
        const wx = cx + dx * radiusSpan;
        const wz = cz + dz * radiusSpan;
        const res = evaluatePoint(wx, wz, detailOctaves, isHorizonRing);
        const yOverride = isSkirt ? res.y - skirtDropM : null;
        const idx = r * ringStride + p;
        writeVertex(idx, wx, wz, yOverride, res, rPos, rUv, rCol, rMeta);
      }
    }

    const triCount = (totalRadialRows - 1) * perimVerts * 2;
    const rIndices = new Uint32Array(triCount * 3);
    let idxPtr = 0;
    for (let r = 0; r < totalRadialRows - 1; r++) {
      for (let p = 0; p < perimVerts; p++) {
        const a = r * ringStride + p;
        const b = a + 1;
        const c = a + ringStride;
        const d = c + 1;
        // Clockwise perimeter + radial outward => +Y upward face normal
        rIndices[idxPtr++] = a;
        rIndices[idxPtr++] = b;
        rIndices[idxPtr++] = c;
        rIndices[idxPtr++] = b;
        rIndices[idxPtr++] = d;
        rIndices[idxPtr++] = c;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(rUv, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(rCol, 3));
    geo.setAttribute('aTerrainMeta', new THREE.BufferAttribute(rMeta, 4));
    geo.setIndex(new THREE.BufferAttribute(rIndices, 1));
    geo.computeVertexNormals();

    // Match seam normals between inner perimeter (row 1) and skirt bottom (row 0)
    const normAttr = geo.attributes.normal as THREE.BufferAttribute;
    for (let p = 0; p < ringStride; p++) {
      const innerIdx = ringStride + p;
      normAttr.setXYZ(p, normAttr.getX(innerIdx), normAttr.getY(innerIdx), normAttr.getZ(innerIdx));
    }
    normAttr.needsUpdate = true;
    return geo;
  };

  // ── Ring 2: Mid Landform Annulus (higher tessellation eliminates jagged pyramid silhouettes) ─
  const midSideSegs = device.isMobileOrTablet ? 26 : 44;
  const midRadialSegs = device.isMobileOrTablet ? 18 : 28;
  const midGeo = buildAnnulusRingGeometry(nearSpan, midSpan, midSideSegs, midRadialSegs, 5.5, 3, false);

  // ── Ring 3: Far Horizon Clipmap Ring ────────────────────────────────────────
  const farSideSegs = device.isMobileOrTablet ? 20 : 36;
  const farRadialSegs = device.isMobileOrTablet ? 12 : 20;
  const farGeo = buildAnnulusRingGeometry(midSpan, farSpan, farSideSegs, farRadialSegs, 14.0, 2, true);

  const useMineralBase =
    profile.customTheme === 'glacier' ||
    profile.customTheme === 'orbital' ||
    profile.customTheme === 'quantum' ||
    profile.customTheme === 'caldera';
  const baseMap = useMineralBase
    ? textures.gravelMap
    : profile.biome === 'desert'
      ? textures.sandMap
      : textures.grassMap;

  const sharedUniforms = {
    uDirtWearMap: { value: textures.dirtWearMap },
    uSoilDirtMap: { value: textures.soilDirtMap },
    uRockCliffMap: { value: textures.rockCliffMap },
    uGravelMap: { value: textures.gravelMap },
    uHorizonColor: { value: new THREE.Color('#bdd8ee') },
    uSunDir: { value: new THREE.Vector3(0.5, 0.7, 0.5).normalize() },
    uSunColor: { value: new THREE.Color('#fff4dc') },
    uTreeLineH: { value: profile.treeLineOffset },
    uSnowLineH: { value: profile.snowLineOffset },
    uSnowStrength: { value: profile.snowStrength },
    uCliffTint: { value: new THREE.Color(profile.cRock) },
    uRidgeTint: { value: new THREE.Color(profile.cRidge) },
    uIsDesert: { value: profile.biome === 'desert' ? 1.0 : 0.0 },
    uNightFactor: { value: 0 },
    uWetness: { value: 0 },
    uTime: { value: 0 },
    uCloudCover: { value: 0.25 },
    uWaterLevelY: { value: waterY },
    uHasWater: { value: profile.hasWater ? 1.0 : 0.0 },
  };

  const createRingMaterial = (microBumpScale: number, farAerialBoost: number, keyTag: string) => {
    const matOpts: THREE.MeshStandardMaterialParameters = {
      map: baseMap,
      vertexColors: true,
      roughness: profile.customTheme === 'glacier' ? 0.8 : 0.92,
      metalness: 0.0,
      envMapIntensity: 0.62,
    };
    if (microBumpScale > 0.3 && !device.isMobilePhone) {
      matOpts.normalMap = textures.terrainNormalMap;
      matOpts.normalScale = new THREE.Vector2(0.52, 0.52);
    }
    const mat = new THREE.MeshStandardMaterial(matOpts);
    mat.customProgramCacheKey = () => `terrain-ring-v4-${keyTag}-${microBumpScale > 0 ? 'mb' : 'nom'}`;

    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, sharedUniforms, {
        uMicroBumpScale: { value: microBumpScale },
        uFarAerialBoost: { value: farAerialBoost },
      });

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
attribute vec4 aTerrainMeta;
varying vec4 vTerrainMeta;
varying vec3 vTerrainWPos;
varying vec3 vTerrainWNorm;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
vTerrainMeta = aTerrainMeta;
vTerrainWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vTerrainWNorm = normalize(mat3(modelMatrix) * objectNormal);`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform sampler2D uDirtWearMap;
uniform sampler2D uSoilDirtMap;
uniform sampler2D uRockCliffMap;
uniform sampler2D uGravelMap;
uniform vec3 uHorizonColor;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uTreeLineH;
uniform float uSnowLineH;
uniform float uSnowStrength;
uniform vec3 uCliffTint;
uniform vec3 uRidgeTint;
uniform float uIsDesert;
uniform float uNightFactor;
uniform float uWetness;
uniform float uTime;
uniform float uCloudCover;
uniform float uWaterLevelY;
uniform float uHasWater;
uniform float uMicroBumpScale;
uniform float uFarAerialBoost;
varying vec4 vTerrainMeta;
varying vec3 vTerrainWPos;
varying vec3 vTerrainWNorm;

float tHash2(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float tNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(tHash2(i), tHash2(i + vec2(1.0, 0.0)), u.x),
    mix(tHash2(i + vec2(0.0, 1.0)), tHash2(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float tDetailHeight(vec2 xz, float yCoord, float slopeFactor, float mobileFast) {
  if (mobileFast > 0.5) {
    return tNoise(xz * 0.65) * 0.75;
  }
  float h = tNoise(xz * 0.42) * 0.52 + tNoise(xz * 1.15) * 0.28 + tNoise(xz * 3.1) * 0.14;
  float strata = sin(yCoord * 1.65 + tNoise(xz * 0.12) * 3.8) * 0.5 + 0.5;
  return mix(h, h * 0.45 + strata * 0.65, slopeFactor);
}

float terrainCloudShadow(vec2 xz, float t, float cover) {
  vec2 wind = xz * 0.0042 + vec2(t * 0.011, -t * 0.007);
  float c1 = tNoise(wind);
  float c2 = tNoise(wind * 2.15 + vec2(4.2, 1.7));
  float density = c1 * 0.65 + c2 * 0.35;
  float thresh = mix(0.76, 0.34, clamp(cover, 0.0, 1.0));
  return smoothstep(thresh, thresh + 0.22, density);
}`
        )
        .replace(
          '#include <map_fragment>',
          `
#ifdef USE_MAP
  // Stochastic 3-scale rotated ground sampling (zero grid tiling)
  vec2 uvA = vTerrainWPos.xz * 0.052;
  vec2 uvB = vec2(vTerrainWPos.x * 0.015 - vTerrainWPos.z * 0.012, vTerrainWPos.x * 0.012 + vTerrainWPos.z * 0.015);
  vec2 uvC = vec2(vTerrainWPos.x * 0.17 + vTerrainWPos.z * 0.075, -vTerrainWPos.x * 0.075 + vTerrainWPos.z * 0.17);
  float macroMix = tNoise(vTerrainWPos.xz * 0.0085);
  vec4 texA = texture2D(map, uvA);
  vec4 texB = texture2D(map, uvB);
  vec4 texC = texture2D(map, uvC);
  vec4 sampledBase = mix(mix(texA, texB, 0.34 + macroMix * 0.28), texC, 0.22);

  // Macro biome variation: sunlit golden-olive grass hillsides vs shaded woodland hollows
  float dryMacro = smoothstep(0.42, 0.80, tNoise(vTerrainWPos.xz * 0.0052 + vec2(3.7, 1.9)));
  float forestFloor = smoothstep(0.55, 0.86, tNoise(vTerrainWPos.xz * 0.009 + vec2(11.3, 6.1)));
  sampledBase.rgb = mix(sampledBase.rgb, sampledBase.rgb * vec3(1.14, 1.05, 0.86), dryMacro * 0.44);

  // Patchy dirt, loam soil & rubber wear near kerbs and runoff edges + trackside mowed fairway striping
  vec4 dirtSample = texture2D(uDirtWearMap, vTerrainWPos.xz * 0.075);
  vec4 soilSample = texture2D(uSoilDirtMap, vTerrainWPos.xz * 0.088);
  float wearMask = clamp(vTerrainMeta.x, 0.0, 1.0);
  vec3 absN = abs(normalize(vTerrainWNorm));
  float slope = 1.0 - clamp(absN.y, 0.0, 1.0);
  float flatMask = 1.0 - smoothstep(0.06, 0.24, slope);
  float fairwayBand = smoothstep(0.03, 0.26, wearMask) * (1.0 - smoothstep(0.48, 0.86, wearMask)) * flatMask;
  float mowStripe = sin((vTerrainWPos.x + vTerrainWPos.z) * 0.34) * 0.042;
  sampledBase.rgb *= (1.0 + mowStripe * fairwayBand);
  if (uIsDesert < 0.5) {
    sampledBase = mix(sampledBase, soilSample * 1.16, forestFloor * 0.32 * (1.0 - slope));
  }
  vec4 edgeSoilMix = mix(soilSample * 1.2, dirtSample * 1.24, smoothstep(0.35, 0.9, wearMask));
  sampledBase = mix(sampledBase, edgeSoilMix, wearMask * 0.80);
  sampledBase.rgb *= mix(1.0, 0.86, smoothstep(0.55, 0.98, wearMask));

  // Mid-slope gravel & desert stony reg apron transition before steep cliffs
  float screeMask = smoothstep(0.07, 0.2, slope) * (1.0 - smoothstep(0.24, 0.44, slope));
  vec4 gravelSample = texture2D(uGravelMap, vTerrainWPos.xz * 0.09);
  if (uIsDesert > 0.5) {
    float desertReg = smoothstep(0.32, 0.72, tNoise(vTerrainWPos.xz * 0.012 + vec2(2.1, 8.7)));
    sampledBase.rgb = mix(sampledBase.rgb, gravelSample.rgb * vec3(1.08, 0.96, 0.78), clamp(screeMask * 0.75 + desertReg * 0.42, 0.0, 0.82));
  } else {
    sampledBase.rgb = mix(sampledBase.rgb, gravelSample.rgb * 0.96, screeMask * 0.65);
  }

  // Triplanar geological stratified rock on steep slopes & road cuttings
  vec3 triW = pow(absN, vec3(3.5));
  triW /= max(0.0001, triW.x + triW.y + triW.z);
  vec4 rockX = texture2D(uRockCliffMap, vTerrainWPos.zy * vec2(0.032, 0.052));
  vec4 rockY = texture2D(uRockCliffMap, vTerrainWPos.xz * 0.036);
  vec4 rockZ = texture2D(uRockCliffMap, vTerrainWPos.xy * vec2(0.032, 0.052));
  vec4 rockTri = rockX * triW.x + rockY * triW.y + rockZ * triW.z;

  float cliffMask = smoothstep(0.14, 0.36, slope + (vTerrainMeta.z - 0.5) * 0.09);
  vec4 cliffCol = vec4(rockTri.rgb * uCliffTint * 1.85, 1.0);
  sampledBase = mix(sampledBase, cliffCol, cliffMask);

  // Elevation-based alpine tree line -> rocky ridges
  float elev = vTerrainMeta.y;
  float treeLineMask = smoothstep(uTreeLineH * 0.72, uTreeLineH * 1.25, elev);
  vec4 ridgeCol = vec4(rockTri.rgb * uRidgeTint * 1.68, 1.0);
  sampledBase = mix(sampledBase, ridgeCol, treeLineMask * 0.78);

  // High-altitude alpine frost/snow on flatter upper ridge facets
  if (uSnowStrength > 0.01) {
    float snowHeight = smoothstep(uSnowLineH * 0.82, uSnowLineH * 1.25, elev);
    float snowSlope = smoothstep(0.56, 0.82, absN.y);
    float snowMask = snowHeight * snowSlope * uSnowStrength;
    sampledBase.rgb = mix(sampledBase.rgb, vec3(0.92, 0.95, 0.99), snowMask);
  }

  // Wet shoreline soil darkening near coastal/lake water & rain moisture darkening
  if (uHasWater > 0.5) {
    float wetShore = 1.0 - smoothstep(-0.2, 2.2, vTerrainWPos.y - uWaterLevelY);
    sampledBase.rgb *= mix(1.0, 0.54, wetShore);
  }
  if (uWetness > 0.01) {
    sampledBase.rgb *= mix(1.0, 0.68, uWetness * (1.0 - slope * 0.35));
  }

  // Soft drifting cloud shadows shared with track asphalt
  float tCloud = terrainCloudShadow(vTerrainWPos.xz, uTime, uCloudCover);
  sampledBase.rgb *= (1.0 - tCloud * 0.25 * (1.0 - uNightFactor * 0.85));

  diffuseColor *= sampledBase;
#endif
`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
if (uMicroBumpScale > 0.01) {
  float tDist = length(cameraPosition - vTerrainWPos);
  float bumpFade = (1.0 - smoothstep(120.0, 920.0, tDist)) * uMicroBumpScale;
  if (bumpFade > 0.01) {
    float sSlope = smoothstep(0.10, 0.36, 1.0 - clamp(abs(vTerrainWNorm.y), 0.0, 1.0));
    float mobileFast = uMicroBumpScale < 0.6 ? 1.0 : 0.0;
    float eps = mobileFast > 0.5 ? 0.52 : 0.38;
    float h0 = tDetailHeight(vTerrainWPos.xz, vTerrainWPos.y, sSlope, mobileFast);
    float hx = tDetailHeight(vTerrainWPos.xz + vec2(eps, 0.0), vTerrainWPos.y, sSlope, mobileFast);
    float hz = tDetailHeight(vTerrainWPos.xz + vec2(0.0, eps), vTerrainWPos.y, sSlope, mobileFast);
    float bumpAmp = mix(0.62, 1.38, sSlope) * bumpFade;
    vec3 wGrad = vec3((hx - h0) / eps, 0.0, (hz - h0) / eps);
    vec3 surfGrad = wGrad - vTerrainWNorm * dot(vTerrainWNorm, wGrad);
    vec3 perturbedWorldN = normalize(vTerrainWNorm - surfGrad * bumpAmp);
    normal = normalize((viewMatrix * vec4(perturbedWorldN, 0.0)).xyz);
  }
}`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
float tSlope = 1.0 - clamp(abs(vTerrainWNorm.y), 0.0, 1.0);
roughnessFactor = mix(0.94, 0.72, smoothstep(0.14, 0.42, tSlope));
if (uWetness > 0.01) {
  float damp = tNoise(vTerrainWPos.xz * 0.14);
  roughnessFactor = mix(roughnessFactor, 0.62 + damp * 0.26, uWetness * (1.0 - tSlope * 0.45) * 0.75);
}`
        )
        .replace(
          '#include <fog_fragment>',
          `// Physically grounded Rayleigh-style horizon aerial perspective + sun-scatter haze
#ifdef USE_FOG
  float camDist = length(cameraPosition - vTerrainWPos);
  float aerial = clamp(smoothstep(520.0, 3400.0, camDist) * (0.52 + uFarAerialBoost * 0.26), 0.0, 0.86);
  vec3 viewRay = normalize(vTerrainWPos - cameraPosition);
  float sunAlign = pow(max(dot(viewRay, uSunDir), 0.0), 4.0);
  vec3 aerialTint = mix(
    mix(fogColor, fogColor * 0.86 + vec3(0.07, 0.13, 0.22), 0.45 * (1.0 - uNightFactor)),
    uSunColor * 0.75 + fogColor * 0.25,
    sunAlign * 0.34 * (1.0 - uNightFactor)
  );
  gl_FragColor.rgb = mix(gl_FragColor.rgb, aerialTint, aerial);
#endif
#include <fog_fragment>`
        );
    };
    return mat;
  };

  // Near ring gets lightweight micro-relief even on mobile so trackside hills feel sculpted; mid & far stay optimized
  const nearMat = createRingMaterial(device.isMobileOrTablet ? 0.46 : 1.0, 0.0, 'near');
  const midMat = createRingMaterial(device.isMobileOrTablet ? 0.0 : 0.42, 0.25, 'mid');
  const farMat = createRingMaterial(0.0, 1.0, 'far');

  const nearMesh = new THREE.Mesh(nearGeo, nearMat);
  nearMesh.name = 'terrainRingNear';
  nearMesh.receiveShadow = true;
  nearMesh.castShadow = false;

  const midMesh = new THREE.Mesh(midGeo, midMat);
  midMesh.name = 'terrainRingMid';
  midMesh.receiveShadow = !device.isMobileOrTablet;
  midMesh.castShadow = false;

  const farMesh = new THREE.Mesh(farGeo, farMat);
  farMesh.name = 'terrainRingFar';
  farMesh.receiveShadow = false;
  farMesh.castShadow = false;

  const terrainGroup = new THREE.Group();
  terrainGroup.name = 'terrainRingSystem';
  terrainGroup.add(nearMesh, midMesh, farMesh);

  return {
    mesh: terrainGroup,
    material: nearMat,
    sampleHeight: (x: number, z: number) => evaluatePoint(x, z, 3).y,
    sampleTrackDistance: (x: number, z: number) => queryTrack(x, z).dist,
    setWetMode: (wet: boolean) => {
      sharedUniforms.uWetness.value = wet ? 1.0 : 0.0;
    },
    updateAtmosphere: (horizonColor, sunDir, sunColor, nightFactor, cloudCover = 0.25) => {
      sharedUniforms.uHorizonColor.value.copy(horizonColor);
      sharedUniforms.uSunDir.value.copy(sunDir);
      sharedUniforms.uSunColor.value.copy(sunColor);
      sharedUniforms.uNightFactor.value = nightFactor;
      sharedUniforms.uCloudCover.value = cloudCover;
    },
    updateTime: (timeSec: number) => {
      sharedUniforms.uTime.value = timeSec;
    },
    dispose: () => {
      nearGeo.dispose();
      midGeo.dispose();
      farGeo.dispose();
      nearMat.dispose();
      midMat.dispose();
      farMat.dispose();
    },
  };
}


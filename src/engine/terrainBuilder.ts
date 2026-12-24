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

// Bitflags for flora/water: 1=water, 2=palms, 4=pines, 8=broadleaf
type CircuitTuple = [
  VenueBiome,
  VenueBuildingStyle,
  number, // flags: 1=water,2=palms,4=pines,8=broadleaf
  number, // ridgeScale
  number, // treeLineOffset
  string, // cVerge
  string, // cMid
  string, // cLush
  string, // cRock
  string, // cRidge
  number, // vergeTint
  number, // runoffTint
  number?, // waterColor
  number?, // snowLineOffset
  number?, // snowStrength
];

const CIRCUIT_OVERRIDE_TUPLES: Record<string, CircuitTuple> = {
  // Albert Park: flat lake park, eucalyptus, city beyond the water.
  'au-1953': ['parkland', 'modern', 11, 0.22, 210, '#3f7a38', '#2f6830', '#1d4e24', '#7d7568', '#5c6858', 0x3f7a38, 0xb7c4c8, 0x14667a],
  // Catalunya: dry Mediterranean scrub and pale soil hills.
  'es-1991': ['parkland', 'historic', 8, 0.95, 150, '#8a7340', '#c4a56a', '#6a7034', '#b08968', '#8c6a48', 0x8a7340, 0xd2b48c],
  // Île Notre-Dame: flat, St Lawrence on both sides, park green.
  'ca-1978': ['parkland', 'modern', 9, 0.18, 190, '#3a6e34', '#2c5c2c', '#1c4a22', '#6a737a', '#4e585e', 0x3a6e34, 0xc5ced4, 0x0c4a62],
  // Hungaroring: dusty valley grass, low wooded hills.
  'hu-1986': ['parkland', 'historic', 8, 0.72, 160, '#8d8444', '#b7a15a', '#667030', '#9a8464', '#74644c', 0x8d8444, 0xd8c89a],
  // Imola: Santerno park, river, gentle Apennine shoulder.
  'it-1953': ['parkland', 'historic', 13, 0.62, 170, '#3e6b32', '#4a7a3c', '#245428', '#8a8074', '#5e6858', 0x3e6b32, 0xc8d4b8, 0x1a5a48, 9999, 0],
  // Interlagos: subtropical green, lakes, yellow runoff.
  'br-1940': ['parkland', 'historic', 9, 0.82, 165, '#2f7a32', '#3d8a38', '#1b5c22', '#6e6458', '#4a5244', 0x2f7a32, 0xe6c84a, 0x0e4e58, 9999, 0],
  // Monaco: harbour, cliff rock, concrete instead of lawn.
  'mc-1929': ['street', 'historic', 3, 1.2, 40, '#6a7278', '#8e9894', '#3d4a3c', '#c4b5a0', '#8a7e70', 0x6a7278, 0x9aa3ab, 0x0a5878],
  // Monza: royal park woodland berms, rolling infield embankments, distant Lombard Prealps silhouette.
  'it-1922': ['parkland', 'historic', 8, 0.56, 210, '#2c6726', '#3a7a30', '#184418', '#787266', '#4f5852', 0x2c6726, 0xc4b49a],
  // Spielberg: bright alpine meadow under snow-capped granite peaks.
  'at-1969': ['alpine', 'modern', 12, 1.38, 128, '#5aa246', '#69b856', '#2c6826', '#6d7a89', '#4e5968', 0x5aa246, 0xd5e4c8, undefined, 145, 0.96],
  // Silverstone: flat airfield, hedgerows, pale runoff.
  'gb-1948': ['parkland', 'modern', 8, 0.16, 220, '#5d7a48', '#6e8a52', '#3a5428', '#8a8880', '#6a6a62', 0x5d7a48, 0xc5c9c0],
  // Spa: dark Ardennes forest, elevation, pines.
  'be-1925': ['alpine', 'historic', 12, 1.75, 120, '#1e4a28', '#163c20', '#0e2c14', '#4a5458', '#343c40', 0x1e4a28, 0x8a9a48, undefined, 280, 0.4],
  // Suzuka: cedar and pine hills around the figure-eight.
  'jp-1962': ['alpine', 'modern', 12, 1.05, 150, '#2f6a38', '#245830', '#163c1c', '#5e6468', '#454c52', 0x2f6a38, 0xb7c8b0, undefined, 9999, 0],
  // Sakhir: open desert, a few palms, sand traps.
  'bh-2002': ['desert', 'desert', 2, 0.48, 70, '#c4a06a', '#d4b484', '#a88448', '#8a6844', '#6e5236', 0xc4a06a, 0xe6d2a4],
  // Shanghai: wetland lake and a low modern skyline.
  'cn-2004': ['parkland', 'modern', 9, 0.28, 185, '#4a7a48', '#3a6840', '#245434', '#6a7074', '#4e5658', 0x4a7a48, 0xc8d0c4, 0x165868],
  // Marina Bay: tropical street, harbour, little lawn.
  'sg-2008': ['street', 'tropical', 11, 0.26, 150, '#2a6840', '#1e5030', '#143820', '#5a646c', '#3a444c', 0x2a6840, 0x8a949c, 0x0a4460],
  // Yas Marina: desert meeting the marina.
  'ae-2009': ['desert', 'desert', 3, 0.36, 75, '#c2a878', '#d8c4a0', '#a89060', '#8a7358', '#6e5c44', 0xc2a878, 0xd8c8a8, 0x0b6880],
  // COTA: Texas hill country, limestone, dry grass.
  'us-2012': ['parkland', 'modern', 8, 0.98, 145, '#a89458', '#c4b07a', '#6a6830', '#d2c4a4', '#a89878', 0xa89458, 0xe4d8bc],
  // Mexico City: volcanic basin, dry grass, stadium rock.
  'mx-1962': ['parkland', 'modern', 8, 1.15, 155, '#7a6a40', '#8a7848', '#4a5830', '#6b5344', '#4a3c34', 0x7a6a40, 0xd4c8a8, undefined, 9999, 0],
  // Baku: old-city stone and the Caspian.
  'az-2016': ['street', 'historic', 1, 0.68, 80, '#8a8070', '#a89880', '#5a5840', '#cbb892', '#9a8464', 0x8a8070, 0xc8c0b0, 0x0e4c68],
  // Jeddah corniche: sea walls, low palms, night street.
  'sa-2021': ['street', 'tropical', 3, 0.22, 70, '#6a6458', '#8a8070', '#4a5040', '#8a7c68', '#5e564c', 0x6a6458, 0xb8c4c0, 0x0b647c],
  // Lusail: desert floodlit sand.
  'qa-2004': ['desert', 'desert', 2, 0.42, 65, '#c9b28d', '#d8c4a0', '#a88858', '#8a6c48', '#6a5238', 0xc9b28d, 0xe8d4a8],
  // Zandvoort: North Sea dunes, sand, marram grass.
  'nl-1948': ['parkland', 'historic', 9, 0.48, 80, '#d7c07a', '#e4d09a', '#8a9a48', '#e8d7a8', '#c4b48a', 0xd7c07a, 0xe8d7a0, 0x1a5870],
  // Miami: marina, palms, saturated lawn.
  'us-2022': ['street', 'tropical', 11, 0.18, 175, '#3d8a55', '#2f7044', '#1c5830', '#7a8884', '#5a6a66', 0x3d8a55, 0xb7e0ea, 0x0e6e88],
  // Neon street metropolis: rain-slick boulevard framed by dark misty snow-dusted peaks and street trees.
  'us-2023': ['street', 'neon', 8, 1.05, 110, '#444c54', '#38414a', '#26382b', '#6d7886', '#4a5564', 0x4b5563, 0x6a6468, undefined, 145, 0.75],
  // Madrid IFEMA: urban park edges and dry Castilian grass.
  'es-2026': ['street', 'modern', 8, 0.32, 140, '#7a7348', '#8a8040', '#4a5428', '#8a8070', '#6a6458', 0x7a7348, 0xc8c0b0],
  // RISE Motordrome (Bugesera, Rwanda): sunlit terracotta earth ridges and lush savanna hills.
  'lc-rise': ['parkland', 'modern', 10, 0.96, 155, '#72883e', '#9c844c', '#295d28', '#9e6847', '#6d5646', 0x8a683a, 0xd8a878, 0x165e68],
  // Watkins Glen: upstate NY finger lakes forest and rolling hills.
  'us-watkins': ['parkland', 'historic', 12, 0.88, 150, '#3a6e32', '#2e5a28', '#1e461d', '#6e747a', '#4f555c', 0x3a6e32, 0xc4ccd0],
  // Norisring: Nuremberg street stone, trees, and Dutzendteich lake.
  'de-norisring': ['street', 'historic', 9, 0.24, 175, '#526840', '#425636', '#2a4224', '#7a766e', '#5c5850', 0x526840, 0xb8bec2, 0x155268],
  // Road America: Kettle Moraine pine & broadleaf woods with steep valleys.
  'us-roadamerica': ['alpine', 'historic', 12, 1.12, 140, '#3e7434', '#2e5d28', '#1a421a', '#70746c', '#52564e', 0x3e7434, 0xd0c6b0],
  // Valencia Ricardo Tormo: dry terracotta stadium bowl and Mediterranean scrub.
  'es-valencia': ['parkland', 'modern', 8, 0.56, 165, '#967c46', '#c29e68', '#686e34', '#a88664', '#866646', 0x967c46, 0xdec49e],
  // Circuit de la Sarthe '82: Sarthe pines, chateaux woodland, flat fast verges.
  'fr-lemans82': ['parkland', 'historic', 12, 0.34, 185, '#3b6a30', '#2b5624', '#1b4018', '#767064', '#58544a', 0x3b6a30, 0xc8c0a8],
  // Goodwood: Sussex Downs chalk grassland and classic parkland hedgerows.
  'gb-goodwood': ['parkland', 'historic', 8, 0.28, 210, '#5a7b44', '#6d8d50', '#385828', '#969488', '#727066', 0x5a7b44, 0xd2d6cc],
};

function unpackCircuitOverride(id: string): CircuitOverride | undefined {
  const t = CIRCUIT_OVERRIDE_TUPLES[id];
  if (!t) return undefined;
  const f = t[2];
  return {
    biome: t[0],
    buildingStyle: t[1],
    hasWater: (f & 1) !== 0,
    hasPalms: (f & 2) !== 0,
    hasPines: (f & 4) !== 0,
    hasBroadleaf: (f & 8) !== 0,
    ridgeScale: t[3],
    treeLineOffset: t[4],
    cVerge: t[5],
    cMid: t[6],
    cLush: t[7],
    cRock: t[8],
    cRidge: t[9],
    vergeTint: t[10],
    runoffTint: t[11],
    waterColor: t[12],
    snowLineOffset: t[13],
    snowStrength: t[14],
  };
}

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
  const ov = unpackCircuitOverride(circuitId);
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
    cVerge: ov?.cVerge ?? (biome === 'desert' ? '#9f8764' : biome === 'street' ? '#363d46' : biome === 'alpine' ? '#569447' : '#2f7d34'),
    cMid: ov?.cMid ?? (biome === 'desert' ? '#b59a70' : biome === 'street' ? '#414c57' : biome === 'alpine' ? '#689c54' : '#3e9442'),
    cLush: ov?.cLush ?? (biome === 'desert' ? '#95774d' : biome === 'street' ? '#245c32' : biome === 'alpine' ? '#3d6844' : '#1b5c28'),
    cRock: ov?.cRock ?? (biome === 'desert' ? '#7a6144' : '#747269'),
    cRidge: ov?.cRidge ?? (biome === 'desert' ? '#6b533a' : biome === 'alpine' ? '#565b62' : '#5e5f53'),
    waterColor: ov?.waterColor ?? (circuitId === 'ae-2009' ? 0x0c637a : circuitId === 'nl-1948' ? 0x164a63 : 0x0b425e),
    waterEmissive: 0x000000,
    waterEmissiveIntensity: 0,
    vergeTint: ov?.vergeTint ?? (biome === 'desert' ? 0xb8a586 : biome === 'street' ? 0x626a73 : biome === 'alpine' ? 0x64a34c : 0x3c8f3a),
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
        valleyStrength: 1.28,
        // Aligned straight down the start/finish tangent (-0.966, +0.260) so towering peaks fill the hero sightline
        ridgeAzimuthRad: Math.PI * 0.89,
        ridgeAsymmetry: 0.72,
        cliffStrataBias: 0.48,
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
      return {
        valleyAngleRad: Math.PI * 0.15,
        valleyStrength: 0.2,
        ridgeAzimuthRad: Math.PI * 0.2,
        ridgeAsymmetry: 0.1,
        cliffStrataBias: 0.08,
        harborCutBias: 0,
        terraceUrbanSteps: 0,
      };
    case 'it-1922':
      return {
        valleyAngleRad: Math.PI * 0.08,
        valleyStrength: 0.42,
        ridgeAzimuthRad: -Math.PI * 0.48,
        ridgeAsymmetry: 0.68,
        cliffStrataBias: 0.24,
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

    // Sculpted off-track clearance factor so infields & spectator embankments frame corners closely behind barriers
    const offTrackRelief = smoothstep(18, 86, dist);

    // Sweeping wind-carved sand dunes & rocky limestone mesas for desert circuits (Bahrain, Qatar, Abu Dhabi, Jeddah)
    let desertForm = 0;
    if (profile.biome === 'desert' && !profile.customTheme) {
      const duneCoord = (vx * 0.0115 + vz * 0.0064) + (mFbm - 0.5) * 2.6;
      const duneWave = Math.sin(duneCoord) * 0.5 + 0.5;
      const duneCrest = 1.0 - Math.abs(duneWave * 2.0 - 1.0);
      const barchan = Math.pow(duneWave, 1.35) * 13.5 + Math.pow(duneCrest, 2.2) * 4.5;
      const secDune = Math.pow(Math.sin(vx * 0.0058 - vz * 0.0085 + mFbm * 1.9) * 0.5 + 0.5, 1.5) * 7.2;
      const mesaNoise = fbm2D(wx * 2.7 + 5.1, wz * 2.7 - 2.3, 3);
      const mesaRaw = smoothstep(0.56, 0.74, mesaNoise);
      const mesaTerrace = Math.floor(mesaRaw * 3.0) / 3.0 + (mesaRaw % 0.333) * 0.45;
      const desertProximity = smoothstep(0.32, 1.08, relRadius) * offTrackRelief;
      desertForm = (barchan + secDune + mesaTerrace * 28.0) * desertProximity;
    }

    // Sculpted Parco di Monza rolling spectator embankments & woodland mounds behind trackside barriers
    let monzaParkBerm = 0;
    if (track.circuit.id === 'it-1922') {
      const sFrac = q.bestIdx / n;
      const inGrandstandPad = q.bestIdx < 30 || q.bestIdx > n - 30;
      if (!inGrandstandPad) {
        const bermBand = smoothstep(22, 46, dist) * (1 - smoothstep(95, 165, dist));
        const cornerBoost = 0.55 + 0.45 * Math.sin(sFrac * Math.PI * 10 + 0.7);
        const parkWave = fbm2D(vx * 0.011 + 2.3, vz * 0.011 - 4.1, 3);
        const slopeMound = Math.max(0, parkWave - 0.28) * 14.5 * cornerBoost;
        monzaParkBerm = bermBand * (3.6 + slopeMound);
      }
    }

    // Near-track rolling meadow undulations, amphitheater banks & natural drainage swales
    const nearHills =
      (mFbm - 0.44) * (18 + track.elevationDeltaM * 0.38) +
      (rFbm - 0.34) * 14 * profile.ridgeScale +
      fineDetail +
      desertForm +
      monzaParkBerm -
      valleyCarve * smoothstep(0.55, 2.05, relRadius);

    // Multi-tiered geological mountain ranges framing both mid-ground and distant horizon
    const tier1 = smoothstep(0.68, 1.48, relRadius) * offTrackRelief;
    const tier2 = smoothstep(1.45, 2.65, relRadius);
    const tier3 = smoothstep(2.40, 4.05, relRadius);

    const broadRidge = fbm2D(wx * 0.62 + warpX * 0.8, wz * 0.62 + warpZ * 0.8, 3);
    const ridgeShape = ridgedFbm2D(wx * 0.78 + warpX, wz * 0.78 + warpZ, Math.min(3, detailOctaves));
    const peakShape = fbm2D(wx * 0.42 - warpZ * 0.7, wz * 0.42 + warpX * 0.7, 3);
    const isAlpineHero = track.circuit.id === 'at-1969';
    const smoothPeak =
      isAlpineHero
        ? broadRidge * 0.30 + Math.pow(ridgeShape, 0.68) * 0.70
        : profile.biome === 'alpine'
          ? broadRidge * 0.42 + Math.pow(ridgeShape, 0.82) * 0.58
          : broadRidge * 0.55 + Math.pow(ridgeShape, 0.85) * 0.45;

    let mountainElevation =
      (tier1 * (14 + smoothPeak * 44 * (0.45 + 0.55 * erosionCut)) * profile.ridgeScale +
        tier2 * (26 + smoothPeak * 96 * (0.5 + 0.5 * erosionCut) + mFbm * 24) * profile.ridgeScale +
        tier3 * (42 + peakShape * (isAlpineHero ? 145 : 168) + smoothPeak * (isAlpineHero ? 76 : 68)) * profile.ridgeScale) *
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

    const shoulderLock = Math.max(18.5, q.sideRunoffW + 4.5);
    let finalY: number;
    if (dist <= shoulderLock) {
      // Keep the racing corridor and its runoff safely below the asphalt ribbon and kerbs
      finalY = roadDatum - 0.14;
    } else if (dist < 175) {
      const swaleDist = shoulderLock + 2.2;
      const swale = -0.16 * Math.exp(-Math.pow((dist - swaleDist) / 2.6, 2));
      const delta = naturalY - roadDatum;
      if (q.isBridge) {
        const bridgeBlend = smoothstep(shoulderLock, 74, dist);
        finalY = roadDatum * (1 - bridgeBlend) + Math.min(naturalY, roadDatum + 4) * bridgeBlend;
      } else if (delta > 0) {
        const cutDist = Math.max(0, dist - swaleDist);
        const maxCutRise = cutDist * 0.21 + Math.sin(Math.min(cutDist, 24) * 0.12) * 0.26;
        const cutBlend = smoothstep(shoulderLock, shoulderLock + 20, dist);
        finalY = roadDatum + swale + Math.min(delta, maxCutRise) * cutBlend;
      } else {
        const fillDist = Math.max(0, dist - (shoulderLock + 0.6));
        const maxDrop = fillDist * 0.48;
        const fillBlend = smoothstep(shoulderLock, shoulderLock + 20, dist);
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
  const nearSegs = device.isMobilePhone ? 72 : device.isMobileOrTablet ? 96 : 180;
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
  const baseNormalMap = useMineralBase
    ? textures.gravelNormalMap
    : profile.biome === 'desert'
      ? textures.sandNormalMap
      : textures.grassNormalMap;
  const baseRoughnessMap = useMineralBase
    ? textures.gravelRoughnessMap
    : profile.biome === 'desert'
      ? undefined
      : textures.grassRoughnessMap;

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
    const hasRoughMap = Boolean(microBumpScale > 0.3 && !device.isMobilePhone && baseRoughnessMap);
    const matOpts: THREE.MeshStandardMaterialParameters = {
      map: baseMap,
      vertexColors: true,
      roughness: hasRoughMap ? 1.0 : profile.customTheme === 'glacier' ? 0.8 : 0.92,
      metalness: 0.0,
      envMapIntensity: 0.62,
    };
    if (microBumpScale > 0.3 && !device.isMobilePhone) {
      if (baseNormalMap) {
        matOpts.normalMap = baseNormalMap;
        matOpts.normalScale = new THREE.Vector2(
          profile.biome === 'desert' ? 0.68 : useMineralBase ? 0.72 : 0.62,
          profile.biome === 'desert' ? 0.68 : useMineralBase ? 0.72 : 0.62
        );
      }
      if (baseRoughnessMap) matOpts.roughnessMap = baseRoughnessMap;
    }
    const mat = new THREE.MeshStandardMaterial(matOpts);
    mat.customProgramCacheKey = () =>
      `terrain-ring-v7-mod09-10-${keyTag}-${profile.biome === 'desert' ? 'sand' : 'std'}-${microBumpScale > 0 ? 'mb' : 'nom'}`;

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
  float h = tNoise(xz * 0.42) * 0.50 + tNoise(xz * 1.18) * 0.28 + tNoise(xz * 3.4) * 0.14;
  float ripple = sin(xz.x * 1.35 + xz.y * 0.52 + tNoise(xz * 0.14) * 3.2) * 0.5 + 0.5;
  float strataWarp = tNoise(xz * 0.12) * 3.8 + tNoise(xz * 0.45) * 0.9;
  float strata = (sin(yCoord * 1.65 + strataWarp) * 0.5 + 0.5) * 0.72 + (sin(yCoord * 4.3 + strataWarp * 1.6) * 0.5 + 0.5) * 0.28;
  float baseH = mix(h, h * 0.58 + ripple * 0.42, uIsDesert * 0.65);
  return mix(baseH, h * 0.42 + strata * 0.70, slopeFactor);
}

float terrainCloudShadow(vec2 xz, float t, float cover) {
  vec2 wind = xz * 0.0042 + vec2(t * 0.011, -t * 0.007);
  float c1 = tNoise(wind);
  float c2 = tNoise(wind * 2.15 + vec2(4.2, 1.7));
  float density = c1 * 0.65 + c2 * 0.35;
  float thresh = mix(0.76, 0.34, clamp(cover, 0.0, 1.0));
  return smoothstep(thresh, thresh + 0.22, density);
}

float heightBlendMask(float hA, float hB, float mask, float sharpness) {
  float m = clamp(mask, 0.0, 1.0);
  if (m <= 0.001) return 0.0;
  if (m >= 0.999) return 1.0;
  float diff = (hB + m) - (hA + (1.0 - m));
  return clamp(0.5 + diff * sharpness, 0.0, 1.0);
}

vec2 rotUv(vec2 xz, float scale, float cs, float sn) {
  vec2 p = xz * scale;
  return vec2(p.x * cs - p.y * sn, p.x * sn + p.y * cs);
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

  // Macro biome variation: sunlit golden-olive grass hillsides, wildflower/clover flecking & shaded woodland hollows
  float dryMacro = smoothstep(0.40, 0.80, tNoise(vTerrainWPos.xz * 0.0052 + vec2(3.7, 1.9)));
  float forestFloor = smoothstep(0.54, 0.86, tNoise(vTerrainWPos.xz * 0.009 + vec2(11.3, 6.1)));
  float cloverSpec = smoothstep(0.76, 0.94, tNoise(vTerrainWPos.xz * 0.46 + vec2(5.1, 2.3)));
  sampledBase.rgb = mix(sampledBase.rgb, sampledBase.rgb * vec3(1.15, 1.05, 0.84), dryMacro * 0.46);
  if (uIsDesert < 0.5) {
    sampledBase.rgb = mix(sampledBase.rgb, sampledBase.rgb * vec3(1.10, 1.08, 0.78), cloverSpec * 0.26);
  }

  vec3 worldN = normalize(vTerrainWNorm);
  vec3 absN = abs(worldN);
  float slope = 1.0 - clamp(absN.y, 0.0, 1.0);
  float flatMask = 1.0 - smoothstep(0.06, 0.24, slope);
  float baseLuma = dot(sampledBase.rgb, vec3(0.299, 0.587, 0.114));

  // Subtle maintained infield circuit mowing stripes near track corridor (fades organically into wild meadow)
  if (uIsDesert < 0.5 && vTerrainMeta.w < 0.28) {
    float infieldFade = (1.0 - smoothstep(0.10, 0.28, vTerrainMeta.w)) * flatMask;
    float distFade = 1.0 - smoothstep(75.0, 260.0, length(cameraPosition - vTerrainWPos));
    float mowWave = sin((vTerrainWPos.x * 0.72 + vTerrainWPos.z * 0.69) * 0.55) * 0.5 + 0.5;
    sampledBase.rgb *= mix(1.0, 0.94 + mowWave * 0.12, infieldFade * distFade * 0.62);
  }

  // Anti-tiled dual-rotated patchy dirt, loam soil & rubber wear near kerbs and runoff edges
  vec4 dirtSample = mix(
    texture2D(uDirtWearMap, rotUv(vTerrainWPos.xz, 0.074, 0.866, 0.5)),
    texture2D(uDirtWearMap, rotUv(vTerrainWPos.xz, 0.031, -0.5, 0.866)),
    0.38
  );
  vec4 soilSample = mix(
    texture2D(uSoilDirtMap, rotUv(vTerrainWPos.xz, 0.086, 0.94, -0.34)),
    texture2D(uSoilDirtMap, rotUv(vTerrainWPos.xz, 0.036, 0.34, 0.94)),
    0.36
  );
  float wearMask = clamp(vTerrainMeta.x, 0.0, 1.0);
  if (uIsDesert < 0.5) {
    float ffBlend = heightBlendMask(baseLuma, dot(soilSample.rgb, vec3(0.3, 0.59, 0.11)), forestFloor * 0.38 * (1.0 - slope), 2.8);
    sampledBase = mix(sampledBase, soilSample * 1.16, ffBlend * 0.42);
  }
  vec4 edgeSoilMix = mix(soilSample * 1.18, dirtSample * 1.22, smoothstep(0.35, 0.9, wearMask));
  float wearHBlend = heightBlendMask(baseLuma, dot(edgeSoilMix.rgb, vec3(0.3, 0.59, 0.11)), wearMask * (uIsDesert > 0.5 ? 0.72 : 0.84), 3.4);
  sampledBase = mix(sampledBase, edgeSoilMix, wearHBlend);
  sampledBase.rgb *= mix(1.0, 0.83, smoothstep(0.55, 0.98, wearMask));

  // Mid-slope gravel & desert stony reg apron transition + windward/slip-face dune shading
  float screeMask = smoothstep(0.07, 0.20, slope) * (1.0 - smoothstep(0.24, 0.45, slope));
  vec4 gravelSample = mix(
    texture2D(uGravelMap, rotUv(vTerrainWPos.xz, 0.088, 0.80, 0.60)),
    texture2D(uGravelMap, rotUv(vTerrainWPos.xz, 0.034, -0.60, 0.80)),
    0.40
  );
  float gravLuma = dot(gravelSample.rgb, vec3(0.3, 0.59, 0.11));
  if (uIsDesert > 0.5) {
    float desertReg = smoothstep(0.32, 0.72, tNoise(vTerrainWPos.xz * 0.012 + vec2(2.1, 8.7)));
    float duneRipple = sin(vTerrainWPos.x * 1.15 + vTerrainWPos.z * 0.65 + tNoise(vTerrainWPos.xz * 0.08) * 3.0) * 0.055;
    float windAspect = dot(worldN.xz, normalize(vec2(0.82, 0.57)));
    sampledBase.rgb *= (1.0 + duneRipple * flatMask);
    // Warm sunlit dune flank vs deeper ochre wind-carved slip-face
    sampledBase.rgb = mix(sampledBase.rgb * vec3(0.90, 0.80, 0.68), sampledBase.rgb * vec3(1.09, 1.04, 0.95), smoothstep(-0.35, 0.35, windAspect));
    float regBlend = heightBlendMask(baseLuma, gravLuma, clamp(screeMask * 0.78 + desertReg * 0.36, 0.0, 0.85), 3.0);
    sampledBase.rgb = mix(sampledBase.rgb, gravelSample.rgb * vec3(1.08, 0.96, 0.78), regBlend * 0.82);
  } else {
    float screeBlend = heightBlendMask(baseLuma, gravLuma, screeMask * 0.72, 3.2);
    sampledBase.rgb = mix(sampledBase.rgb, gravelSample.rgb * 0.96, screeBlend * 0.76);
  }

  // Triplanar geological stratified rock on steep slopes & road cuttings + upward ledge moss & micro-AO
  vec3 triW = pow(absN, vec3(3.5));
  triW /= max(0.0001, triW.x + triW.y + triW.z);
  vec4 rockX = texture2D(uRockCliffMap, vTerrainWPos.zy * vec2(0.032, 0.052));
  vec4 rockY = texture2D(uRockCliffMap, vTerrainWPos.xz * 0.036);
  vec4 rockZ = texture2D(uRockCliffMap, vTerrainWPos.xy * vec2(0.032, 0.052));
  vec4 rockTri = rockX * triW.x + rockY * triW.y + rockZ * triW.z;
  float rockLuma = dot(rockTri.rgb, vec3(0.3, 0.59, 0.11));

  float cliffRaw = smoothstep(0.12, 0.36, slope + (vTerrainMeta.z - 0.5) * 0.12);
  float cliffMask = heightBlendMask(baseLuma * 0.85, rockLuma * 1.15, cliffRaw, 3.8);
  float strataArg = vTerrainWPos.y * 0.82 + tNoise(vTerrainWPos.xz * 0.024) * 2.4;
  float strataBand = uIsDesert > 0.5
    ? (0.82 + 0.26 * sin(strataArg) - 0.06 * smoothstep(0.68, 0.98, sin(strataArg * 2.7)))
    : (0.90 + 0.10 * sin(strataArg * 0.82) - 0.06 * smoothstep(0.65, 0.98, sin(strataArg * 2.3)));
  vec3 rockCol = rockTri.rgb * uCliffTint * 1.88 * strataBand;
  if (uIsDesert < 0.5) {
    float mossLedge = smoothstep(0.28, 0.72, absN.y) * smoothstep(0.45, 0.82, tNoise(vTerrainWPos.xz * 0.065));
    rockCol = mix(rockCol, vec3(0.24, 0.31, 0.17), mossLedge * 0.44);
  }
  // Subtle crevice AO darkening along slope-to-cliff transition seam
  float seamAo = 1.0 - smoothstep(0.15, 0.45, cliffRaw) * (1.0 - smoothstep(0.45, 0.85, cliffRaw)) * 0.18;
  sampledBase = mix(sampledBase, vec4(rockCol, 1.0), cliffMask);
  sampledBase.rgb *= seamAo;

  // Module 10: Distant forest canopy carpet stippling on mid/far hills below tree line (eliminates smooth plastic hills)
  float elev = vTerrainMeta.y;
  float treeLineMask = smoothstep(uTreeLineH * 0.72, uTreeLineH * 1.25, elev);
  if (uIsDesert < 0.5) {
    float hillBand = smoothstep(0.18, 0.42, vTerrainMeta.w) * (1.0 - treeLineMask * 0.92) * (1.0 - cliffMask * 0.85);
    if (hillBand > 0.02) {
      float canopyMacro = tNoise(vTerrainWPos.xz * 0.028 + vec2(3.1, 7.4));
      float canopyMicro = tNoise(vTerrainWPos.xz * 0.115 - vec2(5.2, 2.1));
      float crownDensity = smoothstep(0.30, 0.78, canopyMacro * 0.62 + canopyMicro * 0.38);
      vec3 deepPine = vec3(0.11, 0.21, 0.12);
      vec3 warmOlive = vec3(0.20, 0.30, 0.14);
      vec3 canopyTint = mix(deepPine, warmOlive, canopyMicro * 0.85);
      sampledBase.rgb = mix(sampledBase.rgb, canopyTint * (0.88 + crownDensity * 0.44), hillBand * (0.34 + crownDensity * 0.40));
    }
  }

  // Elevation-based alpine tree line -> crisp cool granite/limestone ridges
  vec4 ridgeCol = vec4(rockTri.rgb * uRidgeTint * 1.92, 1.0);
  sampledBase = mix(sampledBase, ridgeCol, treeLineMask * 0.78);

  // Module 10: Couloir-aware alpine snowdrifts + cool cobalt shadow tint + warm dawn/sunset alpenglow
  float sunFacing = clamp(dot(worldN, uSunDir) * 0.5 + 0.5, 0.0, 1.0);
  float lowSunGlow = pow(1.0 - clamp(uSunDir.y, 0.0, 1.0), 2.1) * (1.0 - smoothstep(0.68, 0.96, uNightFactor));
  if (uSnowStrength > 0.01) {
    float driftBroad = tNoise(vTerrainWPos.xz * 0.014 + vec2(1.4, 5.8));
    float couloirStreak = tNoise(vTerrainWPos.xz * 0.048 - vec2(4.2, 2.7));
    float windDrift = driftBroad * 0.26 + couloirStreak * 0.22 + dot(worldN.xz, vec2(-0.62, 0.78)) * 0.14;
    float snowHeight = smoothstep(uSnowLineH * 0.74, uSnowLineH * 1.18, elev + windDrift * 44.0);
    // Allow snowdrifts to cling inside high rocky gullies & ridges while steep sheer faces reveal blue-slate rock
    float snowSlope = smoothstep(0.32, 0.72, absN.y + windDrift * 0.42);
    float snowMask = snowHeight * snowSlope * uSnowStrength;
    vec3 coolShadowSnow = vec3(0.62, 0.76, 0.96);
    vec3 sunlitSnow = mix(vec3(0.98, 0.99, 1.0), vec3(1.0, 0.76, 0.62), lowSunGlow * 0.55);
    vec3 snowCol = mix(coolShadowSnow, sunlitSnow, smoothstep(0.26, 0.80, sunFacing));
    sampledBase.rgb = mix(sampledBase.rgb, snowCol, snowMask);
  }
  // Subtle warm alpenglow on elevated sunlit rock faces during golden hour / dawn / dusk
  if (lowSunGlow > 0.04 && elev > 42.0) {
    float ridgeGlow = smoothstep(42.0, 185.0, elev) * smoothstep(0.45, 0.92, sunFacing) * lowSunGlow;
    sampledBase.rgb += uSunColor * vec3(1.05, 0.68, 0.52) * ridgeGlow * 0.26;
  }

  // Wet shoreline soil darkening near coastal/lake water & rain moisture darkening
  if (uHasWater > 0.5) {
    float wetShore = 1.0 - smoothstep(-0.2, 2.2, vTerrainWPos.y - uWaterLevelY);
    sampledBase.rgb *= mix(1.0, 0.52, wetShore);
  }
  if (uWetness > 0.01) {
    sampledBase.rgb *= mix(1.0, 0.64, uWetness * (1.0 - slope * 0.35));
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
    float bumpAmp = mix(0.54, 1.26, sSlope) * bumpFade;
    vec3 wGrad = vec3((hx - h0) / eps, 0.0, (hz - h0) / eps);
    vec3 surfGrad = wGrad - vTerrainWNorm * dot(vTerrainWNorm, wGrad);
    vec3 viewSurfGrad = (viewMatrix * vec4(surfGrad, 0.0)).xyz;
    // Preserve bound baseNormalMap micro detail by layering procedural strata/ripple perturbation cleanly
    normal = normalize(normal - viewSurfGrad * bumpAmp);
  }
}`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
float tSlope = 1.0 - clamp(abs(vTerrainWNorm.y), 0.0, 1.0);
// Preserve baseRoughnessMap variation instead of overwriting roughnessFactor unconditionally
float targetRockRough = mix(roughnessFactor, 0.72, smoothstep(0.14, 0.42, tSlope));
roughnessFactor = clamp(mix(roughnessFactor, targetRockRough, 0.85), 0.18, 0.98);
if (uWetness > 0.01) {
  float damp = tNoise(vTerrainWPos.xz * 0.14);
  roughnessFactor = mix(roughnessFactor, 0.56 + damp * 0.28, uWetness * (1.0 - tSlope * 0.42) * 0.76);
}`
        )
        .replace(
          '#include <fog_fragment>',
          `// Altitude-aware Rayleigh aerial perspective, dense valley mist, warm Mie sun-scatter & seamless outer horizon dissolve
#ifdef USE_FOG
  float camDist = length(cameraPosition - vTerrainWPos);
  float valleyMist = exp(-max(0.0, vTerrainMeta.y - 6.0) * 0.018) * smoothstep(280.0, 2100.0, camDist) * (0.22 + uCloudCover * 0.34 + uWetness * 0.22) * (1.0 - uNightFactor * 0.68);
  // Tall distant alpine peaks remain slightly prouder above low-lying valley haze
  float peakClearance = 1.0 - smoothstep(65.0, 260.0, vTerrainMeta.y) * 0.22;
  float edgeMelt = smoothstep(0.78, 0.98, vTerrainMeta.w);
  float aerial = clamp(smoothstep(480.0, 3250.0, camDist) * (0.52 + uFarAerialBoost * 0.30) * peakClearance + valleyMist, 0.0, 0.90);
  aerial = max(aerial, edgeMelt);
  vec3 viewRay = normalize(vTerrainWPos - cameraPosition);
  float sunAlign = pow(max(dot(viewRay, uSunDir), 0.0), 4.0);
  vec3 coolRayleigh = mix(fogColor, fogColor * 0.82 + vec3(0.08, 0.17, 0.30), 0.54 * (1.0 - uNightFactor));
  vec3 aerialTint = mix(
    coolRayleigh,
    uSunColor * 0.76 + fogColor * 0.24,
    sunAlign * 0.40 * (1.0 - uNightFactor)
  );
  // Dissolve outermost edge directly into exact fogColor/horizon sky color with zero silhouette seam
  aerialTint = mix(aerialTint, fogColor, edgeMelt * 0.85);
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
    sampleHeight: (x: number, z: number) => evaluatePoint(x, z, 4).y,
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


import * as THREE from 'three';
import { CustomTrackTheme, TrackData } from '../types/racing';
import { getDeviceProfile } from './deviceProfile';
import { ProceduralTexturePack } from './proceduralTextures';

export type VenueBiome = 'alpine' | 'desert' | 'street' | 'parkland';

export interface VenueProfile {
  biome: VenueBiome;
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

export function getCircuitVenueProfile(circuit: TrackData['circuit']): VenueProfile {
  const customTheme = circuit.customTheme;
  if (customTheme === 'orbital') {
    return {
      biome: 'street',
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
    };
  }
  if (customTheme === 'caldera') {
    return {
      biome: 'desert',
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
    };
  }
  if (customTheme === 'canyon') {
    return {
      biome: 'desert',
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
    };
  }
  if (customTheme === 'glacier') {
    return {
      biome: 'alpine',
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
    };
  }
  if (customTheme === 'quantum') {
    return {
      biome: 'street',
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
    };
  }

  const circuitId = circuit.id;
  const biome: VenueBiome = DESERT_IDS.has(circuitId)
    ? 'desert'
    : STREET_IDS.has(circuitId)
      ? 'street'
      : ALPINE_IDS.has(circuitId)
        ? 'alpine'
        : 'parkland';

  return {
    biome,
    hasWater: COASTAL_IDS.has(circuitId),
    hasPalms: PALM_IDS.has(circuitId),
    hasPines: biome === 'alpine' || biome === 'parkland' || circuitId === 'ca-1978' || circuitId === 'us-2023',
    hasBroadleaf: biome === 'parkland' || biome === 'alpine' || biome === 'street',
    ridgeScale: biome === 'alpine' ? 1.48 : biome === 'desert' ? 0.78 : biome === 'street' ? 0.65 : 0.96,
    treeLineOffset: biome === 'alpine' ? 140 : biome === 'desert' ? 60 : 185,
    snowLineOffset: biome === 'alpine' ? 275 : 9999,
    snowStrength: biome === 'alpine' ? 0.68 : 0,
    cVerge: biome === 'desert' ? '#9f8764' : biome === 'street' ? '#363d46' : '#4a5a36',
    cMid:
      biome === 'desert'
        ? '#b59a70'
        : biome === 'street'
          ? '#414c57'
          : biome === 'alpine'
            ? '#3c582c'
            : '#426031',
    cLush: biome === 'desert' ? '#95774d' : biome === 'street' ? '#334632' : '#263f1e',
    cRock: biome === 'desert' ? '#7a6144' : '#5b6067',
    cRidge: biome === 'desert' ? '#6b533a' : biome === 'alpine' ? '#4d525a' : '#4a5047',
    waterColor: 0x0b425e,
    waterEmissive: 0x000000,
    waterEmissiveIntensity: 0,
    vergeTint: biome === 'desert' ? 0xb8a586 : biome === 'street' ? 0x626a73 : 0xeff3eb,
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
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  sampleHeight: (x: number, z: number) => number;
  sampleTrackDistance: (x: number, z: number) => number;
  setWetMode: (wet: boolean) => void;
  updateAtmosphere: (
    horizonColor: THREE.Color,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    nightFactor: number
  ) => void;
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
  const grid = buildTrackSpatialGrid(samples, track.bounds);

  const cx = track.bounds.centerX;
  const cz = track.bounds.centerZ;
  const trackRadius = Math.max(240, track.bounds.radius);

  // Waterfront basin anchor (mirrors trackMeshBuilder coastal water placement)
  const hasCoastalBay =
    profile.hasWater && profile.customTheme !== 'caldera' && profile.customTheme !== 'glacier';
  const waterCx = cx + trackRadius * 1.48;
  const waterCz = cz - trackRadius * 0.45;
  const waterY = track.minElevationM - 1.25;

  // Deterministic per-circuit noise offset so every venue has distinct geology
  let seedOffset = 0;
  for (let i = 0; i < track.circuit.id.length; i++) {
    seedOffset += track.circuit.id.charCodeAt(i) * (i + 1) * 1.37;
  }
  const ox = (seedOffset % 200) * 1.7;
  const oz = ((seedOffset * 1.31) % 200) * 1.9;

  const queryTrack = (vx: number, vz: number) => {
    const cellX = Math.floor((vx - grid.minX) / grid.cellSize);
    const cellZ = Math.floor((vz - grid.minZ) / grid.cellSize);

    let bestDistSq = 195 * 195;
    let bestY = track.minElevationM;
    let bestIdx = 0;
    let bestBridge = false;
    let bestLat = 0;
    let bestBankY = 0;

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
              bestLat = dx * s.right.x + dz * s.right.z;
              bestBankY = s.right.y;
            }
          }
        }
      }
    }

    // Only pull terrain down beneath genuine non-contiguous overpass/bridge crossings (never nearby hills)
    let datumY = bestY;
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
            if (dx * dx + dz * dz < 68 * 68 && bestY - sp.y > 4.0 && sp.y < datumY) {
              datumY = sp.y;
            }
          }
        }
      }
    }

    const dist = bestDistSq >= 195 * 195 ? 195 : Math.sqrt(bestDistSq);
    return { dist, datumY, bestIdx, isBridge: bestBridge, bestLat, bestBankY };
  };

  // Evaluate sculpted geological terrain height + metadata at any world (x, z)
  const evaluatePoint = (vx: number, vz: number) => {
    const q = queryTrack(vx, vz);
    const dist = q.dist;
    const bankDrop = Math.min(0, q.bestBankY * Math.max(-14.5, Math.min(14.5, q.bestLat)));
    const roadDatum = q.datumY + bankDrop - 0.48;

    // Domain warp coordinates for natural geological folding & carved erosion gullies
    const wx = vx * 0.0014 + ox;
    const wz = vz * 0.0014 + oz;
    const warpX = (fbm2D(wx * 1.4 + 3.1, wz * 1.4 + 1.7, 2) - 0.5) * 0.72;
    const warpZ = (fbm2D(wx * 1.4 + 8.4, wz * 1.4 + 5.2, 2) - 0.5) * 0.72;

    const rFbm = ridgedFbm2D(wx * 1.65 + warpX, wz * 1.65 + warpZ, 4);
    const mFbm = fbm2D(wx * 2.5 - warpZ, wz * 2.5 + warpX, 3);
    const gullyRaw = Math.abs(fbm2D(wx * 3.8 + warpX * 1.4, wz * 3.8 - warpZ * 1.4, 3) - 0.5) * 2.0;
    const erosionCut = Math.pow(gullyRaw, 0.72);
    const fineDetail = (fbm2D(vx * 0.022 + ox, vz * 0.022 + oz, 2) - 0.5) * 2.6;

    const distFromCenter = Math.hypot(vx - cx, vz - cz);
    const relRadius = distFromCenter / trackRadius;

    // Near-track rolling meadow undulations & natural drainage swales
    const nearHills =
      (mFbm - 0.45) * (17 + track.elevationDeltaM * 0.4) +
      (rFbm - 0.36) * 13 * profile.ridgeScale +
      fineDetail;

    // Multi-tiered geological mountain ranges with carved river/erosion valleys
    const tier1 = smoothstep(1.06, 1.82, relRadius);
    const tier2 = smoothstep(1.62, 2.8, relRadius);
    const tier3 = smoothstep(2.6, 4.1, relRadius);

    const ridgeShape = ridgedFbm2D(wx * 1.2 + warpX * 1.3, wz * 1.2 + warpZ * 1.3, 4);
    const peakShape = ridgedFbm2D(wx * 0.7 - warpZ, wz * 0.7 + warpX, 4);

    let mountainElevation =
      tier1 * (14 + ridgeShape * 48 * erosionCut) * profile.ridgeScale +
      tier2 * (26 + ridgeShape * 124 * (0.45 + 0.55 * erosionCut) + mFbm * 28) * profile.ridgeScale +
      tier3 * (46 + peakShape * 255 + ridgeShape * 82) * profile.ridgeScale;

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
      waterMask = 1 - smoothstep(trackRadius * 0.62, trackRadius * 1.42, dWater);
      mountainElevation *= 1 - waterMask * 0.92;
    }

    // Horizon outer taper beyond 4100m so outer mesh sits cleanly inside horizon fog
    const maxEdge = Math.max(trackRadius * 4.85, 4600);
    const horizonTaper = 1 - smoothstep(maxEdge * 0.82, maxEdge * 0.99, distFromCenter);
    mountainElevation *= horizonTaper;

    // Sculpted blend between road prism, graded shoulder swale, and surrounding geology
    const baseTerrain = track.minElevationM + nearHills + mountainElevation;
    const naturalY = hasCoastalBay ? baseTerrain * (1 - waterMask) + (waterY - 2.4) * waterMask : baseTerrain;

    let finalY: number;
    if (dist <= 16.8) {
      // Directly under track, runoff & outer verge skirt: lock cleanly below road/banked edge datum
      finalY = roadDatum;
    } else if (dist < 170) {
      const swale = -0.14 * Math.exp(-Math.pow((dist - 18.8) / 2.1, 2));
      const delta = naturalY - roadDatum;
      if (q.isBridge) {
        const bridgeBlend = smoothstep(16.8, 76, dist);
        finalY = roadDatum * (1 - bridgeBlend) + Math.min(naturalY, roadDatum + 4) * bridgeBlend;
      } else if (delta > 0) {
        // Hillside cutting: 16.8m graded shoulder + drainage swale, then terraced rocky cut slope
        const cutDist = Math.max(0, dist - 18.8);
        const maxCutRise = cutDist * 0.78 + Math.sin(Math.min(cutDist, 28) * 0.16) * 0.95;
        const cutBlend = smoothstep(16.8, 38, dist);
        finalY = roadDatum + swale + Math.min(delta, maxCutRise) * cutBlend;
      } else {
        const fillDist = Math.max(0, dist - 17.5);
        const maxDrop = fillDist * 0.58;
        const fillBlend = smoothstep(16.8, 36, dist);
        finalY = roadDatum + swale + Math.max(delta, -maxDrop) * fillBlend;
      }
    } else {
      finalY = naturalY;
    }

    // Keep trackside start/finish pit & grandstand pads gently graded so buildings sit naturally
    if (dist < 56 && Math.abs(q.bestIdx - 0) < 28) {
      const padBlend = 1 - smoothstep(18, 56, dist);
      finalY = finalY * (1 - padBlend * 0.85) + roadDatum * (padBlend * 0.85);
    }

    // Kerb/runoff dirt & rubber wear factor (strongest just outside runoff edge 13..28m)
    const dirtWear =
      dist < 29
        ? (1 - smoothstep(13.8, 28.5, dist)) * (0.52 + 0.48 * noise2D(vx * 0.095, vz * 0.095))
        : 0;

    return {
      y: finalY,
      dist,
      dirtWear,
      patchNoise: fbm2D(vx * 0.017 + 4.2, vz * 0.017 - 2.7, 3),
      mountainElevation,
      relRadius,
      cavityOccl: Math.max(0.45, Math.min(1.0, 0.72 + erosionCut * 0.34)),
    };
  };

  // Higher-density adaptive-resolution mesh (~4-6m resolution right around circuit, extending to mountain horizon)
  const segs = device.isMobileOrTablet ? 144 : 256;
  const innerSpan = Math.max(trackRadius + 165, 580);
  const maxExtent = Math.max(trackRadius * 4.85, 4600);

  const warpAxis = (u: number): number => {
    const s = Math.sign(u);
    const a = Math.abs(u);
    const split = 0.6;
    if (a <= split) {
      return s * (a / split) * innerSpan;
    }
    const t = (a - split) / (1 - split);
    const ramp = t * 0.24 + t * t * 0.76;
    return s * (innerSpan + ramp * (maxExtent - innerSpan));
  };

  const count = (segs + 1) * (segs + 1);
  const positions = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const colors = new Float32Array(count * 3);
  const terrainMeta = new Float32Array(count * 4);

  const cVerge = new THREE.Color(profile.cVerge);
  const cMid = new THREE.Color(profile.cMid);
  const cLush = new THREE.Color(profile.cLush);
  const cRock = new THREE.Color(profile.cRock);
  const cRidge = new THREE.Color(profile.cRidge);
  const tmpCol = new THREE.Color();

  let ptr = 0;
  for (let iz = 0; iz <= segs; iz++) {
    const vzNorm = (iz / segs) * 2 - 1;
    const wz = cz + warpAxis(vzNorm);
    for (let ix = 0; ix <= segs; ix++) {
      const uxNorm = (ix / segs) * 2 - 1;
      const wx = cx + warpAxis(uxNorm);

      const res = evaluatePoint(wx, wz);

      positions[ptr * 3] = wx;
      positions[ptr * 3 + 1] = res.y;
      positions[ptr * 3 + 2] = wz;

      uvs[ptr * 2] = wx * 0.045;
      uvs[ptr * 2 + 1] = wz * 0.045;

      // Rich organic vertex biome coloring + valley cavity darkening
      tmpCol.copy(cMid);
      if (res.dist < 34) {
        tmpCol.lerp(cVerge, (1 - smoothstep(14, 34, res.dist)) * 0.75);
      } else if (res.patchNoise > 0.46) {
        tmpCol.lerp(cLush, Math.min(0.78, (res.patchNoise - 0.46) * 1.75));
      }
      if (res.mountainElevation > 22) {
        const ridgeBlend = Math.min(0.84, (res.mountainElevation - 22) / 108);
        tmpCol.lerp(cRidge, ridgeBlend);
      }
      if (res.mountainElevation > 88) {
        tmpCol.lerp(cRock, Math.min(0.82, (res.mountainElevation - 88) / 150));
      }
      tmpCol.multiplyScalar(res.cavityOccl);

      colors[ptr * 3] = tmpCol.r;
      colors[ptr * 3 + 1] = tmpCol.g;
      colors[ptr * 3 + 2] = tmpCol.b;

      terrainMeta[ptr * 4] = res.dirtWear;
      terrainMeta[ptr * 4 + 1] = res.y - track.minElevationM;
      terrainMeta[ptr * 4 + 2] = res.patchNoise;
      terrainMeta[ptr * 4 + 3] = Math.min(1, res.relRadius / 4.5);

      ptr++;
    }
  }

  const indices = new Uint32Array(segs * segs * 6);
  let iPtr = 0;
  const rowStride = segs + 1;
  for (let iz = 0; iz < segs; iz++) {
    for (let ix = 0; ix < segs; ix++) {
      const a = iz * rowStride + ix;
      const b = a + 1;
      const c = a + rowStride;
      const d = c + 1;
      indices[iPtr++] = a;
      indices[iPtr++] = c;
      indices[iPtr++] = b;
      indices[iPtr++] = b;
      indices[iPtr++] = c;
      indices[iPtr++] = d;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aTerrainMeta', new THREE.BufferAttribute(terrainMeta, 4));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();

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

  const uniforms = {
    uDirtWearMap: { value: textures.dirtWearMap },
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
    uNightFactor: { value: 0 },
    uWetness: { value: 0 },
    uWaterLevelY: { value: waterY },
    uHasWater: { value: profile.hasWater ? 1.0 : 0.0 },
  };

  const material = new THREE.MeshStandardMaterial({
    map: baseMap,
    vertexColors: true,
    roughness: profile.customTheme === 'glacier' ? 0.8 : 0.92,
    metalness: 0.0,
    envMapIntensity: 0.58,
  });

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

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
uniform float uNightFactor;
uniform float uWetness;
uniform float uWaterLevelY;
uniform float uHasWater;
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

float tDetailHeight(vec2 xz, float yCoord, float slopeFactor) {
  float h = tNoise(xz * 0.42) * 0.52 + tNoise(xz * 1.15) * 0.28 + tNoise(xz * 3.1) * 0.14;
  float strata = sin(yCoord * 1.65 + tNoise(xz * 0.12) * 3.8) * 0.5 + 0.5;
  return mix(h, h * 0.45 + strata * 0.65, slopeFactor);
}`
      )
      .replace(
        '#include <map_fragment>',
        `
#ifdef USE_MAP
  // Stochastic 3-scale rotated ground sampling (zero grid tiling)
  vec2 uvA = vTerrainWPos.xz * 0.048;
  vec2 uvB = vec2(vTerrainWPos.x * 0.013 - vTerrainWPos.z * 0.011, vTerrainWPos.x * 0.011 + vTerrainWPos.z * 0.013);
  vec2 uvC = vec2(vTerrainWPos.x * 0.16 + vTerrainWPos.z * 0.07, -vTerrainWPos.x * 0.07 + vTerrainWPos.z * 0.16);
  float macroMix = tNoise(vTerrainWPos.xz * 0.0085);
  vec4 texA = texture2D(map, uvA);
  vec4 texB = texture2D(map, uvB);
  vec4 texC = texture2D(map, uvC);
  vec4 sampledBase = mix(mix(texA, texB, 0.34 + macroMix * 0.28), texC, 0.22);

  // Subtle macro biome tint variation (sun-baked ochre patches vs cooler shaded hollows)
  float dryMacro = smoothstep(0.46, 0.82, tNoise(vTerrainWPos.xz * 0.0052 + vec2(3.7, 1.9)));
  sampledBase.rgb = mix(sampledBase.rgb, sampledBase.rgb * vec3(1.08, 1.02, 0.88), dryMacro * 0.36);

  // Patchy dirt & rubber wear near kerbs and runoff edges
  vec4 dirtSample = texture2D(uDirtWearMap, vTerrainWPos.xz * 0.072);
  float wearMask = clamp(vTerrainMeta.x, 0.0, 1.0);
  sampledBase = mix(sampledBase, dirtSample * 1.18, wearMask * 0.88);

  // Mid-slope gravel & talus scree apron transition before steep cliffs
  vec3 absN = abs(normalize(vTerrainWNorm));
  float slope = 1.0 - clamp(absN.y, 0.0, 1.0);
  float screeMask = smoothstep(0.08, 0.22, slope) * (1.0 - smoothstep(0.24, 0.44, slope));
  vec4 gravelSample = texture2D(uGravelMap, vTerrainWPos.xz * 0.085);
  sampledBase.rgb = mix(sampledBase.rgb, gravelSample.rgb * 0.92, screeMask * 0.65);

  // Triplanar geological stratified rock on steep slopes & road cuttings
  vec3 triW = pow(absN, vec3(3.5));
  triW /= max(0.0001, triW.x + triW.y + triW.z);
  vec4 rockX = texture2D(uRockCliffMap, vTerrainWPos.zy * vec2(0.032, 0.052));
  vec4 rockY = texture2D(uRockCliffMap, vTerrainWPos.xz * 0.036);
  vec4 rockZ = texture2D(uRockCliffMap, vTerrainWPos.xy * vec2(0.032, 0.052));
  vec4 rockTri = rockX * triW.x + rockY * triW.y + rockZ * triW.z;

  float cliffMask = smoothstep(0.14, 0.36, slope + (vTerrainMeta.z - 0.5) * 0.09);
  vec4 cliffCol = vec4(rockTri.rgb * uCliffTint * 1.72, 1.0);
  sampledBase = mix(sampledBase, cliffCol, cliffMask);

  // Elevation-based alpine tree line -> rocky ridges
  float elev = vTerrainMeta.y;
  float treeLineMask = smoothstep(uTreeLineH * 0.72, uTreeLineH * 1.25, elev);
  vec4 ridgeCol = vec4(rockTri.rgb * uRidgeTint * 1.52, 1.0);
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

  diffuseColor *= sampledBase;
#endif
`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  // Procedural world-space micro-bump normal perturbation so every hill & rock face catches sunlight crisply
  float tDist = length(cameraPosition - vTerrainWPos);
  float bumpFade = 1.0 - smoothstep(140.0, 1400.0, tDist);
  if (bumpFade > 0.01) {
    float sSlope = smoothstep(0.10, 0.36, 1.0 - clamp(abs(vTerrainWNorm.y), 0.0, 1.0));
    float eps = 0.38;
    float h0 = tDetailHeight(vTerrainWPos.xz, vTerrainWPos.y, sSlope);
    float hx = tDetailHeight(vTerrainWPos.xz + vec2(eps, 0.0), vTerrainWPos.y, sSlope);
    float hz = tDetailHeight(vTerrainWPos.xz + vec2(0.0, eps), vTerrainWPos.y, sSlope);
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
roughnessFactor = mix(roughnessFactor, 0.78, smoothstep(0.14, 0.42, tSlope));
if (uWetness > 0.01) {
  float damp = tNoise(vTerrainWPos.xz * 0.14);
  roughnessFactor = mix(roughnessFactor, 0.24 + damp * 0.26, uWetness * (1.0 - tSlope * 0.45) * 0.75);
}`
      )
      .replace(
        '#include <fog_fragment>',
        `// Physically grounded Rayleigh-style horizon aerial perspective + sun-scatter haze
#ifdef USE_FOG
  float camDist = length(cameraPosition - vTerrainWPos);
  float aerial = smoothstep(550.0, 3500.0, camDist) * 0.56;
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

  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.castShadow = false;

  return {
    mesh,
    material,
    sampleHeight: (x: number, z: number) => evaluatePoint(x, z).y,
    sampleTrackDistance: (x: number, z: number) => queryTrack(x, z).dist,
    setWetMode: (wet: boolean) => {
      uniforms.uWetness.value = wet ? 1.0 : 0.0;
    },
    updateAtmosphere: (horizonColor, sunDir, sunColor, nightFactor) => {
      uniforms.uHorizonColor.value.copy(horizonColor);
      uniforms.uSunDir.value.copy(sunDir);
      uniforms.uSunColor.value.copy(sunColor);
      uniforms.uNightFactor.value = nightFactor;
    },
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}

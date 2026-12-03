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
    cVerge: biome === 'desert' ? '#b39d78' : biome === 'street' ? '#3d454f' : '#5f6f42',
    cMid:
      biome === 'desert'
        ? '#c7b085'
        : biome === 'street'
          ? '#4a5562'
          : biome === 'alpine'
            ? '#476833'
            : '#52763a',
    cLush: biome === 'desert' ? '#ab8d60' : biome === 'street' ? '#3d513c' : '#314f26',
    cRock: biome === 'desert' ? '#8f7554' : '#65696e',
    cRidge: biome === 'desert' ? '#7d6346' : biome === 'alpine' ? '#585c62' : '#575d52',
    waterColor: 0x0e4f6e,
    waterEmissive: 0x000000,
    waterEmissiveIntensity: 0,
    vergeTint: biome === 'desert' ? 0xc2b294 : biome === 'street' ? 0x646b73 : 0xffffff,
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
    let minLowerY = Infinity;
    let bestIdx = 0;
    let bestBridge = false;
    let bestLat = 0;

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
            }
            if (d2 < 78 * 78 && sp.y < minLowerY) {
              minLowerY = sp.y;
            }
          }
        }
      }
    }

    const dist = bestDistSq >= 195 * 195 ? 195 : Math.sqrt(bestDistSq);
    const datumY = minLowerY < Infinity ? minLowerY : bestY;
    return { dist, datumY, bestIdx, isBridge: bestBridge, bestLat };
  };

  // Evaluate sculpted geological terrain height + metadata at any world (x, z)
  const evaluatePoint = (vx: number, vz: number) => {
    const q = queryTrack(vx, vz);
    const dist = q.dist;
    const roadDatum = q.datumY - 0.38;

    // Domain warp coordinates for natural geological folding
    const wx = vx * 0.0014 + ox;
    const wz = vz * 0.0014 + oz;
    const warpX = (fbm2D(wx * 1.4 + 3.1, wz * 1.4 + 1.7, 2) - 0.5) * 0.65;
    const warpZ = (fbm2D(wx * 1.4 + 8.4, wz * 1.4 + 5.2, 2) - 0.5) * 0.65;

    const rFbm = ridgedFbm2D(wx * 1.55 + warpX, wz * 1.55 + warpZ, 4);
    const mFbm = fbm2D(wx * 2.4 - warpZ, wz * 2.4 + warpX, 3);
    const fineDetail = (fbm2D(vx * 0.015 + ox, vz * 0.015 + oz, 2) - 0.5) * 3.2;

    const distFromCenter = Math.hypot(vx - cx, vz - cz);
    const relRadius = distFromCenter / trackRadius;

    // Near-track natural rolling hills & valley contours (creates cuttings & embankments!)
    const nearHills =
      (mFbm - 0.44) * (18 + track.elevationDeltaM * 0.42) +
      (rFbm - 0.35) * 14 * profile.ridgeScale +
      fineDetail;

    // Multi-tiered geological mountain ranges
    const tier1 = smoothstep(1.08, 1.85, relRadius); // Foothills & valley spurs
    const tier2 = smoothstep(1.65, 2.85, relRadius); // Mid-range eroded ridges
    const tier3 = smoothstep(2.65, 4.15, relRadius); // High alpine/distant massifs

    const ridgeShape = ridgedFbm2D(wx * 1.15 + warpX * 1.3, wz * 1.15 + warpZ * 1.3, 4);
    const peakShape = ridgedFbm2D(wx * 0.68 - warpZ, wz * 0.68 + warpX, 4);

    let mountainElevation =
      tier1 * (16 + ridgeShape * 46) * profile.ridgeScale +
      tier2 * (28 + ridgeShape * 118 + mFbm * 32) * profile.ridgeScale +
      tier3 * (44 + peakShape * 245 + ridgeShape * 75) * profile.ridgeScale;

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

    // Sculpted blend between road prism, cuttings/embankments, and surrounding geology
    const baseTerrain = track.minElevationM + nearHills + mountainElevation;
    const naturalY = hasCoastalBay ? baseTerrain * (1 - waterMask) + (waterY - 2.4) * waterMask : baseTerrain;

    let finalY: number;
    if (dist <= 13.8) {
      // Directly under track & runoff apron: lock cleanly below road datum
      finalY = roadDatum;
    } else if (dist < 165) {
      // Sculpted embankment / cutting transition
      const delta = naturalY - roadDatum;
      if (q.isBridge) {
        // Under overpass bridges, gently drop terrain to lower valley/road level
        const bridgeBlend = smoothstep(14, 72, dist);
        finalY = roadDatum * (1 - bridgeBlend) + Math.min(naturalY, roadDatum + 4) * bridgeBlend;
      } else if (delta > 0) {
        // Hillside cutting: 14-19m flat shoulder/drainage, then angled rocky cut slope with subtle bench
        const cutDist = Math.max(0, dist - 17.5);
        const maxCutRise = cutDist * 0.82 + Math.sin(Math.min(cutDist, 28) * 0.14) * 1.2;
        const cutBlend = smoothstep(13.8, 34, dist);
        finalY = roadDatum + Math.min(delta, maxCutRise) * cutBlend;
      } else {
        // Valley fill embankment: smooth shoulder drop into lower valley
        const fillDist = Math.max(0, dist - 15.5);
        const maxDrop = fillDist * 0.62;
        const fillBlend = smoothstep(13.8, 32, dist);
        finalY = roadDatum + Math.max(delta, -maxDrop) * fillBlend;
      }
    } else {
      finalY = naturalY;
    }

    // Keep trackside start/finish pit & grandstand pads gently graded so buildings sit naturally
    if (dist < 54 && Math.abs(q.bestIdx - 0) < 28) {
      const padBlend = 1 - smoothstep(18, 54, dist);
      finalY = finalY * (1 - padBlend * 0.82) + roadDatum * (padBlend * 0.82);
    }

    // Kerb/runoff dirt & rubber wear factor (strongest just outside runoff edge 13..24m)
    const dirtWear =
      dist < 28
        ? (1 - smoothstep(13.5, 27.5, dist)) * (0.55 + 0.45 * noise2D(vx * 0.09, vz * 0.09))
        : 0;

    return {
      y: finalY,
      dist,
      dirtWear,
      patchNoise: fbm2D(vx * 0.018 + 4.2, vz * 0.018 - 2.7, 2),
      mountainElevation,
      relRadius,
    };
  };

  // Build single continuous adaptive-resolution mesh (dense near track, wide out to mountain horizon)
  const segs = device.isMobileOrTablet ? 116 : 176;
  const innerSpan = Math.max(trackRadius + 185, 740);
  const maxExtent = Math.max(trackRadius * 4.85, 4600);

  const warpAxis = (u: number): number => {
    const s = Math.sign(u);
    const a = Math.abs(u);
    const split = 0.56;
    if (a <= split) {
      return s * (a / split) * innerSpan;
    }
    const t = (a - split) / (1 - split);
    // C1-smooth cubic ramp from innerSpan to maxExtent
    const ramp = t * 0.28 + t * t * 0.72;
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

      // World-space planar UVs (scale 0.045 => ~22m tile)
      uvs[ptr * 2] = wx * 0.045;
      uvs[ptr * 2 + 1] = wz * 0.045;

      // Organic vertex biome coloring
      tmpCol.copy(cMid);
      if (res.dist < 32) {
        tmpCol.lerp(cVerge, (1 - smoothstep(14, 32, res.dist)) * 0.72);
      } else if (res.patchNoise > 0.48) {
        tmpCol.lerp(cLush, Math.min(0.72, (res.patchNoise - 0.48) * 1.65));
      }
      if (res.mountainElevation > 24) {
        const ridgeBlend = Math.min(0.82, (res.mountainElevation - 24) / 110);
        tmpCol.lerp(cRidge, ridgeBlend);
      }
      if (res.mountainElevation > 95) {
        tmpCol.lerp(cRock, Math.min(0.78, (res.mountainElevation - 95) / 160));
      }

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
      // Counter-clockwise winding facing +Y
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
    uHorizonColor: { value: new THREE.Color('#c8e1f5') },
    uSunDir: { value: new THREE.Vector3(0.5, 0.7, 0.5).normalize() },
    uSunColor: { value: new THREE.Color('#fff4dc') },
    uTreeLineH: { value: profile.treeLineOffset },
    uSnowLineH: { value: profile.snowLineOffset },
    uSnowStrength: { value: profile.snowStrength },
    uCliffTint: { value: new THREE.Color(profile.cRock) },
    uRidgeTint: { value: new THREE.Color(profile.cRidge) },
    uNightFactor: { value: 0 },
  };

  const material = new THREE.MeshStandardMaterial({
    map: baseMap,
    vertexColors: true,
    roughness: profile.customTheme === 'glacier' ? 0.84 : 0.94,
    metalness: 0.0,
    envMapIntensity: 0.65,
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
uniform vec3 uHorizonColor;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uTreeLineH;
uniform float uSnowLineH;
uniform float uSnowStrength;
uniform vec3 uCliffTint;
uniform vec3 uRidgeTint;
uniform float uNightFactor;
varying vec4 vTerrainMeta;
varying vec3 vTerrainWPos;
varying vec3 vTerrainWNorm;`
      )
      .replace(
        '#include <map_fragment>',
        `
#ifdef USE_MAP
  // Dual-scale rotated world-space ground sampling (zero grid tiling)
  vec2 uvA = vTerrainWPos.xz * 0.042;
  vec2 uvB = vec2(vTerrainWPos.x * 0.011 - vTerrainWPos.z * 0.009, vTerrainWPos.x * 0.009 + vTerrainWPos.z * 0.011);
  vec4 texA = texture2D(map, uvA);
  vec4 texB = texture2D(map, uvB);
  vec4 sampledBase = mix(texA, texB, 0.38);

  // Patchy dirt & rubber wear near kerbs and runoff edges
  vec4 dirtSample = texture2D(uDirtWearMap, vTerrainWPos.xz * 0.065);
  float wearMask = clamp(vTerrainMeta.x, 0.0, 1.0);
  sampledBase = mix(sampledBase, dirtSample * 1.15, wearMask * 0.85);

  // Triplanar geological stratified rock on steep slopes & road cuttings
  vec3 absN = abs(normalize(vTerrainWNorm));
  vec3 triW = pow(absN, vec3(3.0));
  triW /= max(0.0001, triW.x + triW.y + triW.z);
  vec4 rockX = texture2D(uRockCliffMap, vTerrainWPos.zy * vec2(0.028, 0.045));
  vec4 rockY = texture2D(uRockCliffMap, vTerrainWPos.xz * 0.032);
  vec4 rockZ = texture2D(uRockCliffMap, vTerrainWPos.xy * vec2(0.028, 0.045));
  vec4 rockTri = rockX * triW.x + rockY * triW.y + rockZ * triW.z;

  float slope = 1.0 - clamp(absN.y, 0.0, 1.0);
  float cliffMask = smoothstep(0.14, 0.38, slope + (vTerrainMeta.z - 0.5) * 0.08);
  vec4 cliffCol = vec4(rockTri.rgb * uCliffTint * 1.75, 1.0);
  sampledBase = mix(sampledBase, cliffCol, cliffMask);

  // Elevation-based alpine tree line -> rocky grey-brown ridges
  float elev = vTerrainMeta.y;
  float treeLineMask = smoothstep(uTreeLineH * 0.72, uTreeLineH * 1.25, elev);
  vec4 ridgeCol = vec4(rockTri.rgb * uRidgeTint * 1.55, 1.0);
  sampledBase = mix(sampledBase, ridgeCol, treeLineMask * 0.78);

  // High-altitude alpine frost/snow on flatter upper ridge facets
  if (uSnowStrength > 0.01) {
    float snowHeight = smoothstep(uSnowLineH * 0.82, uSnowLineH * 1.25, elev);
    float snowSlope = smoothstep(0.58, 0.82, absN.y);
    float snowMask = snowHeight * snowSlope * uSnowStrength;
    sampledBase.rgb = mix(sampledBase.rgb, vec3(0.92, 0.95, 0.99), snowMask);
  }

  diffuseColor *= sampledBase;
#endif
`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
float tSlope = 1.0 - clamp(abs(vTerrainWNorm.y), 0.0, 1.0);
roughnessFactor = mix(roughnessFactor, 0.84, smoothstep(0.16, 0.42, tSlope));`
      )
      .replace(
        '#include <fog_fragment>',
        `// Subtle aerial perspective depth haze on distant mountain ridges so horizon blends seamlessly
#ifdef USE_FOG
  float camDist = length(cameraPosition - vTerrainWPos);
  float aerial = smoothstep(900.0, 3600.0, camDist) * 0.42;
  vec3 aerialTint = mix(fogColor, fogColor * 0.90 + vec3(0.06, 0.11, 0.18), 0.35 * (1.0 - uNightFactor));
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

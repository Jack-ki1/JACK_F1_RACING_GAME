import * as THREE from 'three';
import { CustomTrackTheme, TrackData } from '../types/racing';
import { ProceduralTexturePack } from './proceduralTextures';

export interface TrackSceneHandle {
  group: THREE.Group;
  floodlightLampMaterial: THREE.MeshStandardMaterial;
  startLightMaterials: THREE.MeshStandardMaterial[];
  setNightModeFactor: (factor: number) => void;
  setWetMode: (wet: boolean) => void;
  setStartLights: (litCount: number) => void;
  dispose: () => void;
}

export const TRACK_HALF_WIDTH = 7.0;
export const RUNOFF_HALF_WIDTH = 12.6;

type VenueBiome = 'alpine' | 'desert' | 'street' | 'parkland';

interface VenueProfile {
  biome: VenueBiome;
  hasWater: boolean;
  hasPalms: boolean;
  ridgeScale: number;
  customTheme?: CustomTrackTheme;
  cVerge: string;
  cMid: string;
  cLush: string;
  cRock: string;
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
const COASTAL_IDS = new Set(['au-1953', 'ca-1978', 'mc-1929', 'ae-2009', 'sa-2021', 'nl-1948', 'sg-2008']);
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

function getCircuitVenueProfile(circuit: TrackData['circuit']): VenueProfile {
  const customTheme = circuit.customTheme;
  if (customTheme === 'orbital') {
    return {
      biome: 'street',
      hasWater: true,
      hasPalms: false,
      ridgeScale: 1.55,
      customTheme,
      cVerge: '#475569',
      cMid: '#334155',
      cLush: '#1e293b',
      cRock: '#64748b',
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
      ridgeScale: 1.75,
      customTheme,
      cVerge: '#3f3b38',
      cMid: '#292524',
      cLush: '#451a14',
      cRock: '#57534e',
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
      ridgeScale: 1.65,
      customTheme,
      cVerge: '#b47449',
      cMid: '#c26d42',
      cLush: '#9a4f2c',
      cRock: '#7c3f26',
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
      ridgeScale: 1.5,
      customTheme,
      cVerge: '#cbd5e1',
      cMid: '#e2e8f0',
      cLush: '#94a3b8',
      cRock: '#64748b',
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
      ridgeScale: 1.4,
      customTheme,
      cVerge: '#272b3b',
      cMid: '#1a1e2e',
      cLush: '#141726',
      cRock: '#3b4261',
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
    ridgeScale: biome === 'alpine' ? 1.35 : biome === 'desert' ? 0.65 : biome === 'street' ? 0.45 : 0.85,
    cVerge: biome === 'desert' ? '#baa682' : biome === 'street' ? '#3a4149' : '#657546',
    cMid:
      biome === 'desert'
        ? '#ceb88e'
        : biome === 'street'
          ? '#48525e'
          : biome === 'alpine'
            ? '#4b6e35'
            : '#587e3c',
    cLush: biome === 'desert' ? '#b39567' : biome === 'street' ? '#3f533e' : '#335228',
    cRock: biome === 'desert' ? '#9e8462' : '#646b73',
    waterColor: 0x0e4f6e,
    waterEmissive: 0x000000,
    waterEmissiveIntensity: 0,
    vergeTint: biome === 'desert' ? 0xc2b294 : biome === 'street' ? 0x646b73 : 0xffffff,
  };
}

/**
 * Clamps inner-corner lateral offset on tight hairpins so adjacent vertices never cross
 * and invert triangles.
 */
function safeLateralOffset(offset: number, curvature: number, minInnerOffset = 1.5): number {
  if (offset * curvature < -0.72) {
    const maxSafe = Math.max(minInnerOffset, 0.72 / Math.max(0.001, Math.abs(curvature)));
    return Math.sign(offset) * Math.min(Math.abs(offset), maxSafe);
  }
  return offset;
}

const _tmpPL = new THREE.Vector3();
const _tmpPR = new THREE.Vector3();
const _tmpC0 = new THREE.Vector3();
const _tmpC1 = new THREE.Vector3();
const _tmpIn0 = new THREE.Vector3();
const _tmpOut0 = new THREE.Vector3();
const _tmpIn1 = new THREE.Vector3();
const _tmpOut1 = new THREE.Vector3();

function buildRibbonGeometry(
  samples: TrackData['samples'],
  offsetLeft: number,
  offsetRight: number,
  yOffset: number,
  uRepeatAlongLength: number,
  mask?: boolean[],
  clampInner = true,
  yOuterDelta = 0
): THREE.BufferGeometry {
  const n = samples.length;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const leftDelta = Math.abs(offsetLeft) > Math.abs(offsetRight) ? yOuterDelta : 0;
  const rightDelta = Math.abs(offsetRight) > Math.abs(offsetLeft) ? yOuterDelta : 0;

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const effL = clampInner ? safeLateralOffset(offsetLeft, s.curvature, 0.8) : offsetLeft;
    const effR = clampInner ? safeLateralOffset(offsetRight, s.curvature, 0.8) : offsetRight;

    _tmpPL.copy(s.position).addScaledVector(s.right, effL);
    _tmpPR.copy(s.position).addScaledVector(s.right, effR);
    _tmpPL.y += yOffset + leftDelta;
    _tmpPR.y += yOffset + rightDelta;

    positions.push(_tmpPL.x, _tmpPL.y, _tmpPL.z);
    positions.push(_tmpPR.x, _tmpPR.y, _tmpPR.z);

    normals.push(s.normal.x, s.normal.y, s.normal.z);
    normals.push(s.normal.x, s.normal.y, s.normal.z);

    const v = (i / n) * uRepeatAlongLength;
    uvs.push(0, v);
    uvs.push(1, v);
  }

  for (let i = 0; i < n; i++) {
    if (mask && (!mask[i] || !mask[(i + 1) % n])) continue;
    const a = i * 2;
    const b = i * 2 + 1;
    const c = (i + 1) * 2;
    const d = (i + 1) * 2 + 1;
    indices.push(a, b, c);
    indices.push(b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildWallStripGeometry(
  samples: TrackData['samples'],
  lateralOffset: number,
  height: number,
  thickness: number,
  mask: boolean[],
  vScale: number,
  yBase = 0
): THREE.BufferGeometry {
  const n = samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const halfT = thickness * 0.5;
  const innerSign = lateralOffset > 0 ? -halfT : halfT;
  const outerSign = lateralOffset > 0 ? halfT : -halfT;
  let vertCount = 0;

  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue;
    const s0 = samples[i];
    const s1 = samples[(i + 1) % n];

    const off0 = safeLateralOffset(lateralOffset, s0.curvature, 3.0);
    const off1 = safeLateralOffset(lateralOffset, s1.curvature, 3.0);

    _tmpC0.copy(s0.position).addScaledVector(s0.right, off0);
    _tmpC1.copy(s1.position).addScaledVector(s1.right, off1);

    _tmpIn0.copy(_tmpC0).addScaledVector(s0.right, innerSign);
    _tmpOut0.copy(_tmpC0).addScaledVector(s0.right, outerSign);
    _tmpIn1.copy(_tmpC1).addScaledVector(s1.right, innerSign);
    _tmpOut1.copy(_tmpC1).addScaledVector(s1.right, outerSign);

    const base = vertCount;
    const v0 = (i / n) * vScale;
    const v1 = ((i + 1) / n) * vScale;
    const yBot0 = _tmpIn0.y + yBase - 0.14;
    const yBot1 = _tmpIn1.y + yBase - 0.14;
    const yTop0 = _tmpIn0.y + yBase + height;
    const yTop1 = _tmpIn1.y + yBase + height;

    positions.push(
      _tmpIn0.x, yBot0, _tmpIn0.z,
      _tmpIn1.x, yBot1, _tmpIn1.z,
      _tmpIn1.x, yTop1, _tmpIn1.z,
      _tmpIn0.x, yTop0, _tmpIn0.z,
      _tmpOut1.x, yBot1, _tmpOut1.z,
      _tmpOut0.x, yBot0, _tmpOut0.z,
      _tmpOut0.x, yTop0, _tmpOut0.z,
      _tmpOut1.x, yTop1, _tmpOut1.z,
      _tmpIn0.x, yTop0, _tmpIn0.z,
      _tmpIn1.x, yTop1, _tmpIn1.z,
      _tmpOut1.x, yTop1, _tmpOut1.z,
      _tmpOut0.x, yTop0, _tmpOut0.z
    );

    uvs.push(
      v0, 0, v1, 0, v1, 1, v0, 1,
      v1, 0, v0, 0, v0, 1, v1, 1,
      v0, 0, v1, 0, v1, 0.2, v0, 0.2
    );

    indices.push(
      base + 0, base + 1, base + 2, base + 0, base + 2, base + 3,
      base + 4, base + 5, base + 6, base + 4, base + 6, base + 7,
      base + 8, base + 9, base + 10, base + 8, base + 10, base + 11
    );

    vertCount += 12;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function isOffsetClearOfTrack(
  samples: TrackData['samples'],
  idx: number,
  lateralOffset: number,
  minClearance: number
): boolean {
  const s = samples[idx];
  const eff = safeLateralOffset(lateralOffset, s.curvature, 3.0);
  const px = s.position.x + s.right.x * eff;
  const py = s.position.y;
  const pz = s.position.z + s.right.z * eff;

  const n = samples.length;
  const minDistSq = minClearance * minClearance;
  for (let j = 0; j < n; j += 2) {
    const diff = Math.min(Math.abs(j - idx), n - Math.abs(j - idx));
    if (diff < 12) continue;
    const other = samples[j];
    if (Math.abs(other.position.y - py) > 4.0) continue;
    const dx = other.position.x - px;
    const dz = other.position.z - pz;
    if (dx * dx + dz * dz < minDistSq) return false;
  }
  return true;
}

export function buildTrackScene(
  track: TrackData,
  textures: ProceduralTexturePack
): TrackSceneHandle {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const profile = getCircuitVenueProfile(track.circuit);

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const samples = track.samples;
  const n = samples.length;

  // 1. Vertex-Colored Multi-Biome Terrain + Distant Mountain Horizon Ridges
  const extent = Math.max(track.bounds.radius * 4.6, 2500);
  const segs = 96;
  const terrainGeo = trackGeo(new THREE.PlaneGeometry(extent * 2, extent * 2, segs, segs));
  terrainGeo.rotateX(-Math.PI / 2);
  terrainGeo.translate(track.bounds.centerX, 0, track.bounds.centerZ);

  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const vColors = new Float32Array(posAttr.count * 3);
  const stride = Math.max(4, Math.floor(n / 180));
  const tmpCol = new THREE.Color();
  const cVerge = new THREE.Color(profile.cVerge);
  const cMid = new THREE.Color(profile.cMid);
  const cLush = new THREE.Color(profile.cLush);
  const cRock = new THREE.Color(profile.cRock);

  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    let bestDistSq = 250 * 250;
    let bestY = 0;
    let minNearbyY = Infinity;
    for (let j = 0; j < n; j += stride) {
      const sp = samples[j].position;
      const dx = sp.x - vx;
      if (dx > 250 || dx < -250) continue;
      const dz = sp.z - vz;
      if (dz > 250 || dz < -250) continue;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestY = sp.y;
      }
      if (d2 < 75 * 75 && sp.y < minNearbyY) {
        minNearbyY = sp.y;
      }
    }
    const dist = Math.sqrt(bestDistSq);
    const datumY = minNearbyY < Infinity ? minNearbyY : bestY;
    const blend = Math.max(0, Math.min(1, 1 - (dist - 32) / 160));
    const smoothBlend = blend * blend * (3 - 2 * blend);

    const distFromCenter = Math.hypot(vx - track.bounds.centerX, vz - track.bounds.centerZ);
    const ridgeZone = Math.max(0, (distFromCenter - track.bounds.radius * 1.42) / (track.bounds.radius * 2.15));
    const mountainRidge =
      ridgeZone *
      ridgeZone *
      profile.ridgeScale *
      (84 +
        Math.sin(vx * 0.0042) * Math.cos(vz * 0.0038) * 42 +
        Math.sin(vx * 0.011 + vz * 0.009) * 20);

    const farRoll =
      Math.sin(vx * 0.0055) * Math.cos(vz * 0.0055) * 3.1 +
      mountainRidge;

    const roadDatum = datumY - 0.56;
    const terrainH = roadDatum * smoothBlend + (farRoll - 0.5) * (1 - smoothBlend);
    const finalY = dist < 44 ? Math.min(terrainH, datumY - 0.44) : terrainH;
    posAttr.setY(i, finalY);

    // Organic vertex biome tinting (eliminates flat grass carpet tiling)
    const patchNoise =
      Math.sin(vx * 0.023 + vz * 0.017) * 0.5 +
      Math.cos(vx * 0.051 - vz * 0.044) * 0.5;
    tmpCol.copy(cMid);
    if (dist < 48) {
      tmpCol.lerp(cVerge, Math.max(0, 1 - (dist - 16) / 32) * 0.65);
    } else if (patchNoise > 0) {
      tmpCol.lerp(cLush, Math.min(0.65, patchNoise * 0.55));
    }
    if (mountainRidge > 26) {
      tmpCol.lerp(cRock, Math.min(0.82, (mountainRidge - 26) / 72));
    }
    vColors[i * 3] = tmpCol.r;
    vColors[i * 3 + 1] = tmpCol.g;
    vColors[i * 3 + 2] = tmpCol.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(vColors, 3));
  terrainGeo.computeVertexNormals();

  const useMineralTexture =
    profile.customTheme === 'glacier' ||
    profile.customTheme === 'orbital' ||
    profile.customTheme === 'quantum' ||
    profile.customTheme === 'caldera';
  const terrainMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: useMineralTexture
        ? textures.gravelMap
        : profile.biome === 'desert'
          ? textures.sandMap
          : textures.grassMap,
      vertexColors: true,
      roughness: profile.customTheme === 'glacier' ? 0.85 : 0.94,
      metalness: 0.0,
    })
  );
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // 1a-water. Shimmering Coastal Lake / Harbor / Caldera Plane on Waterfront Venues
  if (profile.hasWater) {
    const waterSize = track.bounds.radius * 3.2;
    const waterGeo = trackGeo(new THREE.PlaneGeometry(waterSize, waterSize));
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: profile.waterColor,
        emissive: profile.waterEmissive,
        emissiveIntensity: profile.waterEmissiveIntensity,
        roughness: profile.customTheme === 'caldera' ? 0.35 : 0.14,
        metalness: profile.customTheme === 'caldera' ? 0.18 : 0.42,
        envMapIntensity: 1.4,
      })
    );
    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.position.set(
      profile.customTheme === 'caldera' || profile.customTheme === 'glacier'
        ? track.bounds.centerX
        : track.bounds.centerX + track.bounds.radius * 1.48,
      track.minElevationM - 1.2,
      profile.customTheme === 'caldera' || profile.customTheme === 'glacier'
        ? track.bounds.centerZ
        : track.bounds.centerZ - track.bounds.radius * 0.45
    );
    waterMesh.receiveShadow = true;
    group.add(waterMesh);
  }

  // 1b. Continuous Astroturf + Asphalt Verge Runoff Apron Skirt
  const vergeRepeat = track.totalLength / 10;
  const leftVergeGeo = trackGeo(
    buildRibbonGeometry(samples, -RUNOFF_HALF_WIDTH - 1.5, -TRACK_HALF_WIDTH + 0.15, -0.024, vergeRepeat)
  );
  const rightVergeGeo = trackGeo(
    buildRibbonGeometry(samples, TRACK_HALF_WIDTH - 0.15, RUNOFF_HALF_WIDTH + 1.5, -0.024, vergeRepeat)
  );
  const vergeMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.vergeMap,
      color: profile.vergeTint,
      roughness: 0.9,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    })
  );
  const leftVerge = new THREE.Mesh(leftVergeGeo, vergeMat);
  const rightVerge = new THREE.Mesh(rightVergeGeo, vergeMat);
  leftVerge.receiveShadow = true;
  rightVerge.receiveShadow = true;
  group.add(leftVerge, rightVerge);

  // 2. Asphalt Track Ribbon (14m wide with micro-grain normal map & specular clearcoat)
  const vRepeatAsphalt = track.totalLength / 14;
  const asphaltGeo = trackGeo(
    buildRibbonGeometry(samples, -TRACK_HALF_WIDTH, TRACK_HALF_WIDTH, 0.02, vRepeatAsphalt)
  );
  const asphaltMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.asphaltMap,
      normalMap: textures.asphaltNormalMap,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughnessMap: textures.asphaltRoughnessMap,
      roughness: 0.78,
      metalness: 0.06,
      envMapIntensity: 1.0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  const asphaltMesh = new THREE.Mesh(asphaltGeo, asphaltMat);
  asphaltMesh.receiveShadow = true;
  group.add(asphaltMesh);

  // 3. Raised 3D Sawtooth Apex Curbs + Painted Runoff Aprons + Gravel Traps
  const leftCurbMask = new Array<boolean>(n).fill(false);
  const rightCurbMask = new Array<boolean>(n).fill(false);
  const leftGravelMask = new Array<boolean>(n).fill(false);
  const rightGravelMask = new Array<boolean>(n).fill(false);

  const curbThresh = 0.0038;
  const gravelThresh = 0.0066;
  for (let i = 0; i < n; i++) {
    const k = samples[i].curvature;
    if (k > curbThresh) {
      leftCurbMask[i] = true;
      if (k > gravelThresh) rightGravelMask[i] = true;
    } else if (k < -curbThresh) {
      rightCurbMask[i] = true;
      if (k < -gravelThresh) leftGravelMask[i] = true;
    }
  }

  const dilate = (mask: boolean[], radius: number) => {
    const out = [...mask];
    for (let i = 0; i < n; i++) {
      if (mask[i]) {
        for (let d = -radius; d <= radius; d++) {
          out[(i + d + n) % n] = true;
        }
      }
    }
    return out;
  };
  const leftCurbFinal = dilate(leftCurbMask, 2);
  const rightCurbFinal = dilate(rightCurbMask, 2);
  const leftGravelFinal = dilate(leftGravelMask, 3);
  const rightGravelFinal = dilate(rightGravelMask, 3);

  const curbMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.curbMap,
      roughness: 0.62,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );

  const curbRepeat = track.totalLength / 3.4;
  const leftCurbGeo = trackGeo(
    buildRibbonGeometry(
      samples,
      -TRACK_HALF_WIDTH - 1.05,
      -TRACK_HALF_WIDTH + 0.25,
      0.038,
      curbRepeat,
      leftCurbFinal,
      true,
      0.032
    )
  );
  const rightCurbGeo = trackGeo(
    buildRibbonGeometry(
      samples,
      TRACK_HALF_WIDTH - 0.25,
      TRACK_HALF_WIDTH + 1.05,
      0.038,
      curbRepeat,
      rightCurbFinal,
      true,
      0.032
    )
  );
  const leftCurbMesh = new THREE.Mesh(leftCurbGeo, curbMat);
  const rightCurbMesh = new THREE.Mesh(rightCurbGeo, curbMat);
  leftCurbMesh.receiveShadow = true;
  rightCurbMesh.receiveShadow = true;
  group.add(leftCurbMesh, rightCurbMesh);

  // Corner Runoff Aprons: High-grip Painted Asphalt (Desert/Street/Parkland) or Raked Gravel Traps (Alpine)
  const usePaintedRunoff = profile.biome === 'desert' || profile.biome === 'street';
  const runoffMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: usePaintedRunoff ? textures.paintedRunoffMap : textures.gravelMap,
      roughness: usePaintedRunoff ? 0.72 : 0.96,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  const gravelRepeat = track.totalLength / 6;
  const leftGravelGeo = trackGeo(
    buildRibbonGeometry(
      samples,
      -RUNOFF_HALF_WIDTH + 0.35,
      -TRACK_HALF_WIDTH - 1.15,
      0.0,
      gravelRepeat,
      leftGravelFinal
    )
  );
  const rightGravelGeo = trackGeo(
    buildRibbonGeometry(
      samples,
      TRACK_HALF_WIDTH + 1.15,
      RUNOFF_HALF_WIDTH - 0.35,
      0.0,
      gravelRepeat,
      rightGravelFinal
    )
  );
  const leftGravelMesh = new THREE.Mesh(leftGravelGeo, runoffMat);
  const rightGravelMesh = new THREE.Mesh(rightGravelGeo, runoffMat);
  leftGravelMesh.receiveShadow = true;
  rightGravelMesh.receiveShadow = true;
  group.add(leftGravelMesh, rightGravelMesh);

  // 4. Galvanized Steel Armco Barriers + Red/White Tecpro Impact Zones + Catch Fencing + Tire Barriers
  const leftBarrierMask = new Array<boolean>(n);
  const rightBarrierMask = new Array<boolean>(n);
  const leftTecproMask = new Array<boolean>(n);
  const rightTecproMask = new Array<boolean>(n);

  for (let i = 0; i < n; i++) {
    const clearL = isOffsetClearOfTrack(samples, i, -RUNOFF_HALF_WIDTH, TRACK_HALF_WIDTH + 3.4);
    const clearR = isOffsetClearOfTrack(samples, i, RUNOFF_HALF_WIDTH, TRACK_HALF_WIDTH + 3.4);
    leftBarrierMask[i] = clearL && !leftGravelFinal[i];
    rightBarrierMask[i] = clearR && !rightGravelFinal[i];
    leftTecproMask[i] = clearL && leftGravelFinal[i];
    rightTecproMask[i] = clearR && rightGravelFinal[i];
  }

  const barrierMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.barrierMap,
      roughness: 0.44,
      metalness: 0.48,
    })
  );
  const tecproMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.tecproMap,
      roughness: 0.54,
      metalness: 0.08,
    })
  );
  const fenceMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.catchFenceMap,
      transparent: true,
      alphaTest: 0.25,
      side: THREE.DoubleSide,
      roughness: 0.5,
      metalness: 0.65,
    })
  );

  const barrierRepeat = track.totalLength / 6;
  const leftBarrierGeo = trackGeo(
    buildWallStripGeometry(samples, -RUNOFF_HALF_WIDTH, 1.05, 0.34, leftBarrierMask, barrierRepeat)
  );
  const rightBarrierGeo = trackGeo(
    buildWallStripGeometry(samples, RUNOFF_HALF_WIDTH, 1.05, 0.34, rightBarrierMask, barrierRepeat)
  );
  const leftTecproGeo = trackGeo(
    buildWallStripGeometry(samples, -RUNOFF_HALF_WIDTH, 1.25, 0.72, leftTecproMask, barrierRepeat)
  );
  const rightTecproGeo = trackGeo(
    buildWallStripGeometry(samples, RUNOFF_HALF_WIDTH, 1.25, 0.72, rightTecproMask, barrierRepeat)
  );

  const leftBarrierMesh = new THREE.Mesh(leftBarrierGeo, barrierMat);
  const rightBarrierMesh = new THREE.Mesh(rightBarrierGeo, barrierMat);
  const leftTecproMesh = new THREE.Mesh(leftTecproGeo, tecproMat);
  const rightTecproMesh = new THREE.Mesh(rightTecproGeo, tecproMat);
  [leftBarrierMesh, rightBarrierMesh, leftTecproMesh, rightTecproMesh].forEach((m) => {
    m.castShadow = true;
    m.receiveShadow = true;
  });
  group.add(leftBarrierMesh, rightBarrierMesh, leftTecproMesh, rightTecproMesh);

  // Catch Fencing & Steel Posts mounted above barriers
  const leftFenceMask = leftBarrierMask.map((b, i) => b || leftTecproMask[i]);
  const rightFenceMask = rightBarrierMask.map((b, i) => b || rightTecproMask[i]);
  const fenceRepeat = track.totalLength / 3.2;
  const leftFenceGeo = trackGeo(
    buildWallStripGeometry(samples, -RUNOFF_HALF_WIDTH - 0.12, 2.25, 0.04, leftFenceMask, fenceRepeat, 1.08)
  );
  const rightFenceGeo = trackGeo(
    buildWallStripGeometry(samples, RUNOFF_HALF_WIDTH + 0.12, 2.25, 0.04, rightFenceMask, fenceRepeat, 1.08)
  );
  const leftFenceMesh = new THREE.Mesh(leftFenceGeo, fenceMat);
  const rightFenceMesh = new THREE.Mesh(rightFenceGeo, fenceMat);
  group.add(leftFenceMesh, rightFenceMesh);

  // Instanced Catch Fence Support Posts + Digital Marshal LED Panels
  const postPositions: THREE.Matrix4[] = [];
  const marshalPanelTransforms: THREE.Matrix4[] = [];
  const tireStackTransforms: THREE.Matrix4[] = [];
  const fPostDummy = new THREE.Object3D();
  const postStep = Math.max(4, Math.floor(n / 130));
  for (let i = 0; i < n; i += postStep) {
    const s = samples[i];
    const yaw = Math.atan2(s.tangent.x, s.tangent.z);
    for (const side of [-1, 1]) {
      const mask = side < 0 ? leftFenceMask : rightFenceMask;
      if (!mask[i]) continue;
      const off = safeLateralOffset(side * (RUNOFF_HALF_WIDTH + 0.15), s.curvature, 3.0);
      fPostDummy.position.set(
        s.position.x + s.right.x * off,
        s.position.y + 1.65,
        s.position.z + s.right.z * off
      );
      fPostDummy.rotation.set(0, yaw, side * -0.14);
      fPostDummy.scale.set(1, 1, 1);
      fPostDummy.updateMatrix();
      postPositions.push(fPostDummy.matrix.clone());

      // Periodic LED Marshal Flag Panels
      if (i % (postStep * 6) === 0 && side === 1) {
        fPostDummy.position.set(
          s.position.x + s.right.x * (off - side * 0.35),
          s.position.y + 2.45,
          s.position.z + s.right.z * (off - side * 0.35)
        );
        fPostDummy.rotation.set(0, yaw, 0);
        fPostDummy.scale.set(1, 1, 1);
        fPostDummy.updateMatrix();
        marshalPanelTransforms.push(fPostDummy.matrix.clone());
      }
    }

    // Tire Barrier Stacks along heavy Tecpro impact zones
    for (const side of [-1, 1]) {
      const tMask = side < 0 ? leftTecproMask : rightTecproMask;
      if (tMask[i]) {
        const tOff = safeLateralOffset(side * (RUNOFF_HALF_WIDTH - 0.65), s.curvature, 3.0);
        fPostDummy.position.set(
          s.position.x + s.right.x * tOff,
          s.position.y + 0.45,
          s.position.z + s.right.z * tOff
        );
        fPostDummy.rotation.set(0, yaw, 0);
        fPostDummy.scale.set(1, 1, 1);
        fPostDummy.updateMatrix();
        tireStackTransforms.push(fPostDummy.matrix.clone());
      }
    }
  }
  if (postPositions.length > 0) {
    const fPostGeo = trackGeo(new THREE.BoxGeometry(0.11, 3.3, 0.11));
    const fPostMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.78, roughness: 0.36 }));
    const fPosts = new THREE.InstancedMesh(fPostGeo, fPostMat, postPositions.length);
    postPositions.forEach((m, idx) => fPosts.setMatrixAt(idx, m));
    fPosts.instanceMatrix.needsUpdate = true;
    fPosts.computeBoundingSphere();
    group.add(fPosts);
  }
  if (marshalPanelTransforms.length > 0) {
    const mpGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.9, 1.1));
    const mpMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x052e16,
        emissive: 0x10b981,
        emissiveIntensity: 1.25,
        roughness: 0.3,
      })
    );
    const panels = new THREE.InstancedMesh(mpGeo, mpMat, marshalPanelTransforms.length);
    marshalPanelTransforms.forEach((m, idx) => panels.setMatrixAt(idx, m));
    panels.instanceMatrix.needsUpdate = true;
    panels.computeBoundingSphere();
    group.add(panels);
  }
  if (tireStackTransforms.length > 0) {
    const tireWallGeo = trackGeo(new THREE.CylinderGeometry(0.45, 0.45, 0.92, 12));
    const tireWallMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x181a1e, roughness: 0.88 }));
    const tireStacks = new THREE.InstancedMesh(tireWallGeo, tireWallMat, tireStackTransforms.length);
    tireStackTransforms.forEach((m, idx) => tireStacks.setMatrixAt(idx, m));
    tireStacks.instanceMatrix.needsUpdate = true;
    tireStacks.computeBoundingSphere();
    group.add(tireStacks);
  }

  // 4b. Braking Distance Marker Boards (150m, 100m, 50m) + Corner Chevron Boards + DRS Zone Signs
  const segLen = track.totalLength / n;
  const boardGeo = trackGeo(new THREE.BoxGeometry(1.18, 1.18, 0.14));
  const boardMats = [
    trackMat(new THREE.MeshStandardMaterial({ map: textures.board150Map, roughness: 0.4 })),
    trackMat(new THREE.MeshStandardMaterial({ map: textures.board100Map, roughness: 0.4 })),
    trackMat(new THREE.MeshStandardMaterial({ map: textures.board50Map, roughness: 0.4 })),
  ];
  const drsBoardMat = trackMat(new THREE.MeshStandardMaterial({ map: textures.drsBoardMap, roughness: 0.4 }));
  const postGeo = trackGeo(new THREE.BoxGeometry(0.12, 1.65, 0.12));
  const postMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.4 }));
  const chevGeo = trackGeo(new THREE.BoxGeometry(3.2, 1.4, 0.16));
  const chevMat = trackMat(new THREE.MeshStandardMaterial({ map: textures.chevronMap, roughness: 0.45 }));

  let lastBrakeZoneIdx = -999;
  for (let i = 10; i < n - 10; i++) {
    const prevC = Math.abs(samples[(i - 4 + n) % n].curvature);
    const currC = Math.abs(samples[i].curvature);
    if (currC > 0.0105 && prevC <= 0.007 && i - lastBrakeZoneIdx > Math.round(180 / segLen)) {
      lastBrakeZoneIdx = i;
      const side = samples[i].curvature > 0 ? 1 : -1;
      const offsets = [
        { distM: 135, matIdx: 0 },
        { distM: 90, matIdx: 1 },
        { distM: 45, matIdx: 2 },
      ];
      for (const b of offsets) {
        const bIdx = (i - Math.round(b.distM / segLen) + n) % n;
        const off = side * (RUNOFF_HALF_WIDTH - 0.85);
        if (!isOffsetClearOfTrack(samples, bIdx, off, TRACK_HALF_WIDTH + 3)) continue;
        const bs = samples[bIdx];
        const bx = bs.position.x + bs.right.x * off;
        const bz = bs.position.z + bs.right.z * off;
        const yaw = Math.atan2(bs.tangent.x, bs.tangent.z);

        const boardMesh = new THREE.Mesh(boardGeo, boardMats[b.matIdx]);
        boardMesh.position.set(bx, bs.position.y + 1.68, bz);
        boardMesh.rotation.y = yaw;
        boardMesh.castShadow = true;

        const postMesh = new THREE.Mesh(postGeo, postMat);
        postMesh.position.set(bx, bs.position.y + 0.82, bz);
        group.add(boardMesh, postMesh);
      }

      const apexOff = side * (RUNOFF_HALF_WIDTH + 0.6);
      if (isOffsetClearOfTrack(samples, i, apexOff, TRACK_HALF_WIDTH + 3.5)) {
        const as = samples[i];
        const ax = as.position.x + as.right.x * apexOff;
        const az = as.position.z + as.right.z * apexOff;
        const chevMesh = new THREE.Mesh(chevGeo, chevMat);
        chevMesh.position.set(ax, as.position.y + 1.75, az);
        chevMesh.rotation.y = Math.atan2(as.tangent.x, as.tangent.z) + side * 0.35;
        chevMesh.castShadow = true;
        group.add(chevMesh);
      }
    }
  }

  // DRS Zone Trackside Sign near start of main straight & back straight (~48%)
  for (const frac of [0.06, 0.48]) {
    const dIdx = Math.floor(n * frac);
    const ds = samples[dIdx];
    const dOff = -(TRACK_HALF_WIDTH + 2.1);
    if (Math.abs(ds.curvature) < 0.0028 && isOffsetClearOfTrack(samples, dIdx, dOff, TRACK_HALF_WIDTH + 2)) {
      const dx = ds.position.x + ds.right.x * dOff;
      const dz = ds.position.z + ds.right.z * dOff;
      const drsMesh = new THREE.Mesh(boardGeo, drsBoardMat);
      drsMesh.position.set(dx, ds.position.y + 1.65, dz);
      drsMesh.rotation.y = Math.atan2(ds.tangent.x, ds.tangent.z);
      const dPost = new THREE.Mesh(postGeo, postMat);
      dPost.position.set(dx, ds.position.y + 0.82, dz);
      group.add(drsMesh, dPost);
    }
  }

  // 4c. Overhead Trackside Sponsor/Marshal Bridge (~36% around circuit)
  const bridgeIdx = Math.floor(n * 0.36);
  const brSample = samples[bridgeIdx];
  if (Math.abs(brSample.curvature) < 0.004 && isOffsetClearOfTrack(samples, bridgeIdx, -11, 8)) {
    const brGroup = new THREE.Group();
    brGroup.position.copy(brSample.position);
    brGroup.rotation.y = Math.atan2(brSample.tangent.x, brSample.tangent.z);

    const brMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.72, roughness: 0.35 }));
    const brFaceMat = trackMat(new THREE.MeshStandardMaterial({ map: textures.bannerMap, roughness: 0.5 }));
    const colGeo = trackGeo(new THREE.BoxGeometry(0.9, 7.0, 1.4));
    const brL = new THREE.Mesh(colGeo, brMat);
    brL.position.set(-RUNOFF_HALF_WIDTH + 1.0, 3.5, 0);
    const brR = new THREE.Mesh(colGeo, brMat);
    brR.position.set(RUNOFF_HALF_WIDTH - 1.0, 3.5, 0);
    const deckGeo = trackGeo(new THREE.BoxGeometry(RUNOFF_HALF_WIDTH * 2 - 0.8, 1.6, 2.2));
    const deck = new THREE.Mesh(deckGeo, brFaceMat);
    deck.position.set(0, 6.8, 0);
    deck.castShadow = true;
    brGroup.add(brL, brR, deck);
    group.add(brGroup);
  }

  // 5. Start/Finish Complex, 12 Staggered Grid Boxes, Architectural Grandstands, Pit Wall & Pit Complex
  const sf = samples[0];
  const sfGroup = new THREE.Group();
  sfGroup.position.copy(sf.position);
  sfGroup.rotation.y = Math.atan2(sf.tangent.x, sf.tangent.z);

  const sfGeo = trackGeo(new THREE.PlaneGeometry(TRACK_HALF_WIDTH * 2 - 0.6, 2.8));
  sfGeo.rotateX(-Math.PI / 2);
  const sfMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.startFinishMap,
      roughness: 0.7,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );
  const sfStrip = new THREE.Mesh(sfGeo, sfMat);
  sfStrip.position.y = 0.04;
  sfStrip.receiveShadow = true;
  sfGroup.add(sfStrip);

  // Staggered Starting Grid Boxes (12 grid slots)
  const gridLineMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.58 }));
  const gridFrontGeo = trackGeo(new THREE.PlaneGeometry(2.5, 0.16));
  gridFrontGeo.rotateX(-Math.PI / 2);
  const gridSideGeo = trackGeo(new THREE.PlaneGeometry(0.16, 1.9));
  gridSideGeo.rotateX(-Math.PI / 2);

  for (let slot = 0; slot < 12; slot++) {
    const laneX = slot % 2 === 0 ? -2.4 : 2.4;
    const slotZ = -5.6 - slot * 7.2;
    const gF = new THREE.Mesh(gridFrontGeo, gridLineMat);
    gF.position.set(laneX, 0.042, slotZ);
    const gL = new THREE.Mesh(gridSideGeo, gridLineMat);
    gL.position.set(laneX - 1.17, 0.042, slotZ - 0.9);
    const gR = new THREE.Mesh(gridSideGeo, gridLineMat);
    gR.position.set(laneX + 1.17, 0.042, slotZ - 0.9);
    sfGroup.add(gF, gL, gR);
  }

  // Overhead Gantry + 5 Start Lights
  const gantryMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.38, metalness: 0.72 })
  );
  const pillarGeo = trackGeo(new THREE.BoxGeometry(0.68, 6.4, 0.68));
  const leftPillar = new THREE.Mesh(pillarGeo, gantryMat);
  leftPillar.position.set(-TRACK_HALF_WIDTH - 1.5, 3.2, 0);
  leftPillar.castShadow = true;
  const rightPillar = new THREE.Mesh(pillarGeo, gantryMat);
  rightPillar.position.set(TRACK_HALF_WIDTH + 1.5, 3.2, 0);
  rightPillar.castShadow = true;
  const beamGeo = trackGeo(new THREE.BoxGeometry(TRACK_HALF_WIDTH * 2 + 4.0, 0.72, 0.75));
  const beam = new THREE.Mesh(beamGeo, gantryMat);
  beam.position.set(0, 6.25, 0);
  beam.castShadow = true;
  sfGroup.add(leftPillar, rightPillar, beam);

  const lightBoxGeo = trackGeo(new THREE.BoxGeometry(4.5, 0.92, 0.38));
  const lightBox = new THREE.Mesh(lightBoxGeo, gantryMat);
  lightBox.position.set(0, 5.32, 0);
  sfGroup.add(lightBox);

  const startLightMaterials: THREE.MeshStandardMaterial[] = [];
  const podGeo = trackGeo(new THREE.CylinderGeometry(0.21, 0.21, 0.42, 16));
  podGeo.rotateX(Math.PI / 2);
  for (let i = 0; i < 5; i++) {
    const mat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x261010,
        emissive: 0xff1e1e,
        emissiveIntensity: 0.0,
        roughness: 0.3,
      })
    );
    startLightMaterials.push(mat);
    const pod = new THREE.Mesh(podGeo, mat);
    pod.position.set(-1.6 + i * 0.8, 5.32, 0.05);
    sfGroup.add(pod);
  }

  // Architectural Main Grandstand with Truss Columns, Concrete Steps & Canopy
  if (isOffsetClearOfTrack(samples, 0, -23, 14)) {
    const standGroup = new THREE.Group();
    standGroup.position.set(-19.5, 0, -8);

    const wallGeo = trackGeo(new THREE.BoxGeometry(2.0, 2.1, 76));
    const wallMat = trackMat(new THREE.MeshStandardMaterial({ map: textures.bannerMap, roughness: 0.65 }));
    const wall = new THREE.Mesh(wallGeo, wallMat);
    wall.position.set(0, 1.05, 0);
    wall.castShadow = true;
    wall.receiveShadow = true;
    standGroup.add(wall);

    const concreteMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.86 }));
    const seatDeckMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.72 }));
    for (let t = 0; t < 5; t++) {
      const tierGeo = trackGeo(new THREE.BoxGeometry(2.1, 1.05 + t * 0.95, 74));
      const tier = new THREE.Mesh(tierGeo, t % 2 === 0 ? seatDeckMat : concreteMat);
      tier.position.set(-2.0 - t * 2.0, (1.05 + t * 0.95) * 0.5 + 1.35, 0);
      tier.castShadow = true;
      tier.receiveShadow = true;
      standGroup.add(tier);
    }

    const colGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.22, 10.6, 8));
    for (let cz = -33; cz <= 33; cz += 11) {
      const col = new THREE.Mesh(colGeo, gantryMat);
      col.position.set(-11.2, 5.3, cz);
      col.castShadow = true;
      standGroup.add(col);
    }

    const roofGeo = trackGeo(new THREE.BoxGeometry(13.2, 0.34, 76));
    const roofMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35, metalness: 0.45 })
    );
    const roof = new THREE.Mesh(roofGeo, roofMat);
    roof.position.set(-6.0, 10.6, 0);
    roof.rotation.z = -0.13;
    roof.castShadow = true;
    standGroup.add(roof);

    const spectatorGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.72, 0.46));
    const spectatorMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 }));
    const crowdCount = 360;
    const crowd = new THREE.InstancedMesh(spectatorGeo, spectatorMat, crowdCount);
    const dummy = new THREE.Object3D();
    const palette = [0xef4444, 0x3b82f6, 0xfacc15, 0xf8fafc, 0x10b981, 0xf97316, 0x334155];
    const col = new THREE.Color();
    for (let i = 0; i < crowdCount; i++) {
      const tierIdx = i % 5;
      const along = ((Math.floor(i / 5) / (crowdCount / 5)) - 0.5) * 70 + ((i * 17) % 7 - 3) * 0.08;
      dummy.position.set(-2.0 - tierIdx * 2.0, 2.7 + tierIdx * 0.95, along);
      dummy.updateMatrix();
      crowd.setMatrixAt(i, dummy.matrix);
      col.setHex(palette[i % palette.length]);
      crowd.setColorAt(i, col);
    }
    crowd.instanceMatrix.needsUpdate = true;
    if (crowd.instanceColor) crowd.instanceColor.needsUpdate = true;
    crowd.computeBoundingSphere();
    standGroup.add(crowd);
    sfGroup.add(standGroup);
  }

  // Modern Pit Complex + Concrete Pit Wall + Pit Lane Markings + Race Control Tower
  if (isOffsetClearOfTrack(samples, 0, 23, 14)) {
    const pitGeo = trackGeo(new THREE.BoxGeometry(11, 8.2, 86));
    const pitMat = trackMat(new THREE.MeshStandardMaterial({ map: textures.pitBuildingMap, roughness: 0.48, metalness: 0.25 }));
    const pitMesh = new THREE.Mesh(pitGeo, pitMat);
    pitMesh.position.set(24.5, 4.1, -6);
    pitMesh.castShadow = true;
    pitMesh.receiveShadow = true;
    sfGroup.add(pitMesh);

    const pitRoofGeo = trackGeo(new THREE.BoxGeometry(12.8, 0.4, 88));
    const pitRoofMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.45, roughness: 0.32 }));
    const pitRoof = new THREE.Mesh(pitRoofGeo, pitRoofMat);
    pitRoof.position.set(24.2, 8.4, -6);
    pitRoof.castShadow = true;
    sfGroup.add(pitRoof);

    // Concrete Pit Wall + Pit-Wall Engineer Canopies
    const pitWallGeo = trackGeo(new THREE.BoxGeometry(0.45, 1.15, 94));
    const pitWallMat = trackMat(new THREE.MeshStandardMaterial({ map: textures.bannerMap, roughness: 0.55 }));
    const pitWall = new THREE.Mesh(pitWallGeo, pitWallMat);
    pitWall.position.set(10.6, 0.57, -6);
    pitWall.castShadow = true;
    sfGroup.add(pitWall);

    for (let pz = -36; pz <= 24; pz += 15) {
      const podCanopyGeo = trackGeo(new THREE.BoxGeometry(1.7, 0.16, 4.4));
      const podCanopy = new THREE.Mesh(podCanopyGeo, gantryMat);
      podCanopy.position.set(11.3, 2.55, pz);
      podCanopy.castShadow = true;
      sfGroup.add(podCanopy);
    }

    // Glass Race Control & Timing Tower
    const towerBaseGeo = trackGeo(new THREE.BoxGeometry(5.5, 16.5, 5.5));
    const towerBase = new THREE.Mesh(towerBaseGeo, gantryMat);
    towerBase.position.set(22.5, 8.25, 44);
    towerBase.castShadow = true;
    const towerDeckGeo = trackGeo(new THREE.BoxGeometry(7.2, 3.0, 7.2));
    const towerGlassMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, metalness: 0.78, roughness: 0.12, envMapIntensity: 1.5 })
    );
    const towerDeck = new THREE.Mesh(towerDeckGeo, towerGlassMat);
    towerDeck.position.set(22.5, 17.6, 44);
    const towerCapGeo = trackGeo(new THREE.BoxGeometry(8.0, 0.5, 8.0));
    const towerCap = new THREE.Mesh(towerCapGeo, pitRoofMat);
    towerCap.position.set(22.5, 19.3, 44);
    sfGroup.add(towerBase, towerDeck, towerCap);

    // Pit Lane Asphalt Strip + Pit Stop Box Markings
    const pitLaneGeo = trackGeo(new THREE.PlaneGeometry(8.4, 114));
    pitLaneGeo.rotateX(-Math.PI / 2);
    const pitLaneMesh = new THREE.Mesh(pitLaneGeo, asphaltMat);
    pitLaneMesh.position.set(15.2, 0.014, -6);
    pitLaneMesh.receiveShadow = true;
    sfGroup.add(pitLaneMesh);

    const pitBoxMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.55 }));
    const pitBoxGeo = trackGeo(new THREE.PlaneGeometry(2.6, 0.22));
    pitBoxGeo.rotateX(-Math.PI / 2);
    for (let pz = -36; pz <= 24; pz += 12) {
      const mark = new THREE.Mesh(pitBoxGeo, pitBoxMat);
      mark.position.set(17.5, 0.025, pz);
      sfGroup.add(mark);
    }
  }

  group.add(sfGroup);

  // 5c. Multi-Level Overpass Viaduct Bridge Decks, Structural Fascias & Support Piers
  const rawBridgeMask = new Array<boolean>(n).fill(false);
  const bridgeFloorY = new Float32Array(n).fill(track.minElevationM - 1.2);
  for (let i = 0; i < n; i++) {
    const sp = samples[i].position;
    let minOtherY = Infinity;
    for (let j = 0; j < n; j += 2) {
      const diff = Math.min(Math.abs(j - i), n - Math.abs(j - i));
      if (diff < 16) continue;
      const op = samples[j].position;
      const dx = op.x - sp.x;
      if (dx > 68 || dx < -68) continue;
      const dz = op.z - sp.z;
      if (dz > 68 || dz < -68) continue;
      if (dx * dx + dz * dz < 68 * 68 && op.y < minOtherY) {
        minOtherY = op.y;
      }
    }
    if (sp.y - minOtherY > 6.0) {
      rawBridgeMask[i] = true;
      bridgeFloorY[i] = minOtherY;
    }
  }
  const bridgeMask = dilate(rawBridgeMask, 5);
  let hasBridge = false;
  for (let i = 0; i < n; i++) {
    if (bridgeMask[i]) {
      hasBridge = true;
      if (!rawBridgeMask[i]) {
        // Propagate nearest overpass floor datum onto transition spans
        for (let d = 1; d <= 5; d++) {
          const prev = (i - d + n) % n;
          const next = (i + d) % n;
          if (rawBridgeMask[prev]) {
            bridgeFloorY[i] = bridgeFloorY[prev];
            break;
          }
          if (rawBridgeMask[next]) {
            bridgeFloorY[i] = bridgeFloorY[next];
            break;
          }
        }
      }
    }
  }

  if (hasBridge) {
    const deckMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1f2937,
        roughness: 0.72,
        metalness: 0.32,
        side: THREE.DoubleSide,
      })
    );
    const soffitGeo = trackGeo(
      buildRibbonGeometry(
        samples,
        -RUNOFF_HALF_WIDTH + 0.35,
        RUNOFF_HALF_WIDTH - 0.35,
        -1.08,
        vRepeatAsphalt,
        bridgeMask
      )
    );
    const soffitMesh = new THREE.Mesh(soffitGeo, deckMat);
    soffitMesh.castShadow = true;
    soffitMesh.receiveShadow = true;

    const fasciaLGeo = trackGeo(
      buildWallStripGeometry(
        samples,
        -RUNOFF_HALF_WIDTH + 0.32,
        1.08,
        0.55,
        bridgeMask,
        barrierRepeat,
        -1.08
      )
    );
    const fasciaRGeo = trackGeo(
      buildWallStripGeometry(
        samples,
        RUNOFF_HALF_WIDTH - 0.32,
        1.08,
        0.55,
        bridgeMask,
        barrierRepeat,
        -1.08
      )
    );
    const fasciaL = new THREE.Mesh(fasciaLGeo, deckMat);
    const fasciaR = new THREE.Mesh(fasciaRGeo, deckMat);
    fasciaL.castShadow = true;
    fasciaR.castShadow = true;
    group.add(soffitMesh, fasciaL, fasciaR);

    const pierTransforms: THREE.Matrix4[] = [];
    const pierDummy = new THREE.Object3D();
    const pierInterval = Math.max(4, Math.round(45 / segLen));
    const pierClearSq = (TRACK_HALF_WIDTH + 2.8) * (TRACK_HALF_WIDTH + 2.8);

    for (let i = 0; i < n; i += pierInterval) {
      if (!bridgeMask[i]) continue;
      const s = samples[i];
      const topY = s.position.y - 0.95;
      const botY = bridgeFloorY[i] - 1.4;
      const pierH = topY - botY;
      if (pierH < 3.5) continue;

      for (const side of [-1, 1]) {
        const off = safeLateralOffset(side * (TRACK_HALF_WIDTH + 1.8), s.curvature, 3.0);
        const px = s.position.x + s.right.x * off;
        const pz = s.position.z + s.right.z * off;

        let pierHitsLowerRoad = false;
        for (let j = 0; j < n; j += 2) {
          const other = samples[j];
          if (other.position.y >= s.position.y - 2.0) continue;
          const dx = other.position.x - px;
          const dz = other.position.z - pz;
          if (dx * dx + dz * dz < pierClearSq) {
            pierHitsLowerRoad = true;
            break;
          }
        }
        if (pierHitsLowerRoad) continue;

        pierDummy.position.set(px, botY + pierH * 0.5, pz);
        pierDummy.rotation.set(0, 0, 0);
        pierDummy.scale.set(1, pierH, 1);
        pierDummy.updateMatrix();
        pierTransforms.push(pierDummy.matrix.clone());
      }
    }

    if (pierTransforms.length > 0) {
      const pierGeo = trackGeo(new THREE.CylinderGeometry(0.95, 1.2, 1, 10));
      const pierMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x334155,
          roughness: 0.76,
          metalness: 0.22,
        })
      );
      const piers = new THREE.InstancedMesh(pierGeo, pierMat, pierTransforms.length);
      piers.castShadow = true;
      piers.receiveShadow = true;
      pierTransforms.forEach((m, idx) => piers.setMatrixAt(idx, m));
      piers.instanceMatrix.needsUpdate = true;
      piers.computeBoundingSphere();
      group.add(piers);
    }
  }

  // 5b. Street-Circuit City Skyline Towers (Monaco, Marina Bay, Baku, Las Vegas, Miami, Madring)
  let cityFacadeMat: THREE.MeshStandardMaterial | null = null;
  if (profile.biome === 'street') {
    const bldgTransforms: { mat: THREE.Matrix4; shade: number }[] = [];
    const bDummy = new THREE.Object3D();
    const bRng = (seed: number) => {
      const x = Math.sin(seed * 91.3458) * 47453.5453;
      return x - Math.floor(x);
    };

    const stepB = Math.max(4, Math.floor(n / 65));
    for (let i = 0; i < n; i += stepB) {
      if (bridgeMask[i]) continue;
      const s = samples[i];
      for (const side of [-1, 1]) {
        const dist = 28 + bRng(i * 3 + (side > 0 ? 1 : 2)) * 46;
        const bx = s.position.x + s.right.x * side * dist;
        const bz = s.position.z + s.right.z * side * dist;
        if (Math.hypot(bx - sf.position.x, bz - sf.position.z) < 58) continue;

        let clear = true;
        for (let j = 0; j < n; j += 6) {
          const sp = samples[j].position;
          if ((sp.x - bx) * (sp.x - bx) + (sp.z - bz) * (sp.z - bz) < 24 * 24) {
            clear = false;
            break;
          }
        }
        if (!clear) continue;

        const w = 14 + bRng(i + 11) * 18;
        const d = 14 + bRng(i + 19) * 18;
        const h = 22 + bRng(i + 37) * 58;
        bDummy.position.set(bx, s.position.y - 0.5 + h * 0.5, bz);
        bDummy.rotation.set(0, Math.atan2(s.tangent.x, s.tangent.z), 0);
        bDummy.scale.set(w, h, d);
        bDummy.updateMatrix();
        bldgTransforms.push({ mat: bDummy.matrix.clone(), shade: 0.72 + bRng(i + 53) * 0.28 });
      }
    }

    if (bldgTransforms.length > 0) {
      const bGeo = trackGeo(new THREE.BoxGeometry(1, 1, 1));
      cityFacadeMat = trackMat(
        new THREE.MeshStandardMaterial({
          map: textures.cityFacadeMap,
          emissiveMap: textures.cityFacadeMap,
          emissive: 0xffe4b5,
          emissiveIntensity: 0.08,
          roughness: 0.42,
          metalness: 0.35,
        })
      );
      const cityMesh = new THREE.InstancedMesh(bGeo, cityFacadeMat, bldgTransforms.length);
      cityMesh.castShadow = true;
      cityMesh.receiveShadow = true;
      const cCol = new THREE.Color();
      bldgTransforms.forEach((b, idx) => {
        cityMesh.setMatrixAt(idx, b.mat);
        cCol.setScalar(b.shade);
        cityMesh.setColorAt(idx, cCol);
      });
      cityMesh.instanceMatrix.needsUpdate = true;
      if (cityMesh.instanceColor) cityMesh.instanceColor.needsUpdate = true;
      cityMesh.computeBoundingSphere();
      group.add(cityMesh);
    }
  }

  // 6. Layered Smooth Organic Trees & Palm Trees (InstancedMesh)
  const treePositions: { x: number; y: number; z: number; scale: number; isPalm: boolean }[] = [];
  const treeRng = (seed: number) => {
    const x = Math.sin(seed * 12.9898) * 43758.5453;
    return x - Math.floor(x);
  };

  const treeDensity = profile.biome === 'desert' ? 6 : profile.biome === 'street' ? 5 : 2;
  for (let i = 0; i < n; i += treeDensity) {
    if (bridgeMask[i]) continue;
    const s = samples[i];
    const side = i % 4 === 0 ? 1 : -1;
    const dist = 21 + treeRng(i + 1) * 58;
    const tx = s.position.x + s.right.x * side * dist;
    const tz = s.position.z + s.right.z * side * dist;

    let clear = true;
    if (Math.hypot(tx - sf.position.x, tz - sf.position.z) < 54) {
      clear = false;
    } else {
      for (let j = 0; j < n; j += 5) {
        const sp = samples[j].position;
        const dx = sp.x - tx;
        const dz = sp.z - tz;
        if (dx * dx + dz * dz < 20 * 20) {
          clear = false;
          break;
        }
      }
    }
    if (clear) {
      treePositions.push({
        x: tx,
        y: s.position.y - 0.28,
        z: tz,
        scale: 0.85 + treeRng(i + 77) * 0.65,
        isPalm: profile.hasPalms && (profile.biome === 'desert' || treeRng(i + 31) > 0.45),
      });
    }
  }

  if (treePositions.length > 0) {
    const palms = treePositions.filter((t) => t.isPalm);
    const organicTrees = treePositions.filter((t) => !t.isPalm);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    if (organicTrees.length > 0) {
      const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.38, 3.3, 10));
      trunkGeo.translate(0, 1.65, 0);
      const trunkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x4b3423, roughness: 0.92 }));

      // Smooth multi-sphere layered organic tree canopy (no blocky low-poly cones)
      const mainCanopyGeo = trackGeo(new THREE.SphereGeometry(2.35, 12, 10));
      mainCanopyGeo.scale(1.05, 0.92, 1.05);
      mainCanopyGeo.translate(0, 4.6, 0);

      const upperCanopyGeo = trackGeo(new THREE.SphereGeometry(1.65, 10, 8));
      upperCanopyGeo.translate(0.45, 5.75, -0.35);

      const canopyMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.86,
          metalness: 0.0,
        })
      );

      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, organicTrees.length);
      const cMain = new THREE.InstancedMesh(mainCanopyGeo, canopyMat, organicTrees.length);
      const cUpper = new THREE.InstancedMesh(upperCanopyGeo, canopyMat, organicTrees.length);
      trunks.castShadow = true;
      cMain.castShadow = true;
      cUpper.castShadow = true;
      cMain.receiveShadow = true;

      organicTrees.forEach((tp, idx) => {
        dummy.position.set(tp.x, tp.y, tp.z);
        dummy.rotation.set(0, treeRng(idx + 11) * Math.PI * 2, 0);
        dummy.scale.setScalar(tp.scale);
        dummy.updateMatrix();
        trunks.setMatrixAt(idx, dummy.matrix);
        cMain.setMatrixAt(idx, dummy.matrix);
        cUpper.setMatrixAt(idx, dummy.matrix);
        color.setRGB(
          0.16 + treeRng(idx + 5) * 0.08,
          0.34 + treeRng(idx + 19) * 0.14,
          0.13 + treeRng(idx + 9) * 0.05
        );
        cMain.setColorAt(idx, color);
        cUpper.setColorAt(idx, color.clone().offsetHSL(0, 0, 0.04));
      });
      trunks.instanceMatrix.needsUpdate = true;
      cMain.instanceMatrix.needsUpdate = true;
      cUpper.instanceMatrix.needsUpdate = true;
      if (cMain.instanceColor) cMain.instanceColor.needsUpdate = true;
      if (cUpper.instanceColor) cUpper.instanceColor.needsUpdate = true;
      trunks.computeBoundingSphere();
      cMain.computeBoundingSphere();
      cUpper.computeBoundingSphere();
      group.add(trunks, cMain, cUpper);
    }

    if (palms.length > 0) {
      const pTrunkGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.28, 6.8, 8));
      pTrunkGeo.translate(0, 3.4, 0);
      const pTrunkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x6b5340, roughness: 0.9 }));

      const frondGeo = trackGeo(new THREE.ConeGeometry(2.6, 1.3, 7));
      frondGeo.scale(1.15, 0.55, 1.15);
      frondGeo.translate(0, 6.75, 0);
      const frondMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x3b6e2c, roughness: 0.82 }));

      const pTrunks = new THREE.InstancedMesh(pTrunkGeo, pTrunkMat, palms.length);
      const pFronds = new THREE.InstancedMesh(frondGeo, frondMat, palms.length);
      pTrunks.castShadow = true;
      pFronds.castShadow = true;
      palms.forEach((tp, idx) => {
        dummy.position.set(tp.x, tp.y, tp.z);
        dummy.rotation.set(0.05 * (treeRng(idx) - 0.5), treeRng(idx + 23) * Math.PI * 2, 0.05 * (treeRng(idx + 7) - 0.5));
        dummy.scale.setScalar(tp.scale);
        dummy.updateMatrix();
        pTrunks.setMatrixAt(idx, dummy.matrix);
        pFronds.setMatrixAt(idx, dummy.matrix);
      });
      pTrunks.instanceMatrix.needsUpdate = true;
      pFronds.instanceMatrix.needsUpdate = true;
      pTrunks.computeBoundingSphere();
      pFronds.computeBoundingSphere();
      group.add(pTrunks, pFronds);
    }
  }

  // 7. Circuit Floodlight Poles (for Dusk & Night modes)
  const poleTransforms: THREE.Matrix4[] = [];
  const lampTransforms: THREE.Matrix4[] = [];
  const pDummy = new THREE.Object3D();
  const lDummy = new THREE.Object3D();
  const poleInterval = Math.max(12, Math.floor(n / 44));

  for (let i = 0; i < n; i += poleInterval) {
    const s = samples[i];
    const side = (i / poleInterval) % 2 === 0 ? 1 : -1;
    const offset = side * (RUNOFF_HALF_WIDTH + 1.25);
    if (!isOffsetClearOfTrack(samples, i, offset, TRACK_HALF_WIDTH + 4)) continue;

    const px = s.position.x + s.right.x * offset;
    const py = s.position.y - 0.15;
    const pz = s.position.z + s.right.z * offset;
    const yaw = Math.atan2(s.tangent.x, s.tangent.z) + (side > 0 ? Math.PI / 2 : -Math.PI / 2);

    pDummy.position.set(px, py, pz);
    pDummy.rotation.set(0, yaw, 0);
    pDummy.scale.set(1, 1, 1);
    pDummy.updateMatrix();
    poleTransforms.push(pDummy.matrix.clone());

    lDummy.position.set(px - s.right.x * side * 0.9, py + 9.2, pz - s.right.z * side * 0.9);
    lDummy.rotation.set(0, yaw, 0);
    lDummy.scale.set(1, 1, 1);
    lDummy.updateMatrix();
    lampTransforms.push(lDummy.matrix.clone());
  }

  const floodlightLampMaterial = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      emissive: 0xfff3d1,
      emissiveIntensity: 0.0,
      roughness: 0.3,
    })
  );

  if (poleTransforms.length > 0) {
    const poleGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.22, 9.5, 8));
    poleGeo.translate(0, 4.75, 0);
    const poleMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.72, roughness: 0.38 })
    );
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, poleTransforms.length);

    const lampGeo = trackGeo(new THREE.BoxGeometry(1.9, 0.52, 0.95));
    const lamps = new THREE.InstancedMesh(lampGeo, floodlightLampMaterial, lampTransforms.length);

    for (let i = 0; i < poleTransforms.length; i++) {
      poles.setMatrixAt(i, poleTransforms[i]);
      lamps.setMatrixAt(i, lampTransforms[i]);
    }
    poles.instanceMatrix.needsUpdate = true;
    lamps.instanceMatrix.needsUpdate = true;
    poles.computeBoundingSphere();
    lamps.computeBoundingSphere();
    group.add(poles, lamps);
  }

  return {
    group,
    floodlightLampMaterial,
    startLightMaterials,
    setNightModeFactor: (factor: number) => {
      floodlightLampMaterial.emissiveIntensity = factor * 2.8;
      if (cityFacadeMat) {
        cityFacadeMat.emissiveIntensity = 0.08 + factor * 1.15;
      }
    },
    setWetMode: (wet: boolean) => {
      asphaltMat.roughness = wet ? 0.16 : 0.78;
      asphaltMat.metalness = wet ? 0.38 : 0.06;
      asphaltMat.envMapIntensity = wet ? 1.5 : 1.0;
      asphaltMat.color.setHex(wet ? 0x9aa2ab : 0xffffff);
      asphaltMat.needsUpdate = true;
    },
    setStartLights: (litCount: number) => {
      for (let i = 0; i < startLightMaterials.length; i++) {
        startLightMaterials[i].emissiveIntensity = i < litCount ? 3.8 : 0.0;
      }
    },
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

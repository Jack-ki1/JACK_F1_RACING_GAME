import * as THREE from 'three';
import { CustomTrackTheme, TrackData } from '../types/racing';
import { getDeviceProfile } from './deviceProfile';
import { ProceduralTexturePack } from './proceduralTextures';
import { TrackAssetPool } from './trackAssetPool';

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

// Pre-computed trigonometric LUT for terrain height & biome noise (eliminates thousands of Math.sin/cos calls)
const TRIG_LUT_SIZE = 4096;
const TRIG_LUT_MASK = TRIG_LUT_SIZE - 1;
const RAD_TO_LUT = TRIG_LUT_SIZE / (Math.PI * 2);
const SIN_LUT = new Float32Array(TRIG_LUT_SIZE);
const COS_LUT = new Float32Array(TRIG_LUT_SIZE);
for (let i = 0; i < TRIG_LUT_SIZE; i++) {
  const angle = (i / TRIG_LUT_SIZE) * Math.PI * 2;
  SIN_LUT[i] = Math.sin(angle);
  COS_LUT[i] = Math.cos(angle);
}
function fastSin(rad: number): number {
  return SIN_LUT[((rad * RAD_TO_LUT) | 0) & TRIG_LUT_MASK];
}
function fastCos(rad: number): number {
  return COS_LUT[((rad * RAD_TO_LUT) | 0) & TRIG_LUT_MASK];
}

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
  textures: ProceduralTexturePack,
  externalPool?: TrackAssetPool
): TrackSceneHandle {
  const pool = externalPool ?? new TrackAssetPool();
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

  const device = getDeviceProfile();
  const samples = track.samples;
  const n = samples.length;

  // 1. Vertex-Colored Multi-Biome Terrain + Distant Mountain Horizon Ridges
  const extent = Math.max(track.bounds.radius * 4.6, 2500);
  const segs = device.isMobileOrTablet ? 48 : 80;
  const terrainGeo = trackGeo(new THREE.PlaneGeometry(extent * 2, extent * 2, segs, segs));
  terrainGeo.rotateX(-Math.PI / 2);
  terrainGeo.translate(track.bounds.centerX, 0, track.bounds.centerZ);

  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const vColors = new Float32Array(posAttr.count * 3);
  const stride = Math.max(4, Math.floor(n / (device.isMobileOrTablet ? 110 : 160)));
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
    const dist = bestDistSq >= 192 * 192 ? 192 : Math.sqrt(bestDistSq);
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
        fastSin(vx * 0.0042) * fastCos(vz * 0.0038) * 42 +
        fastSin(vx * 0.011 + vz * 0.009) * 20);

    const farRoll =
      fastSin(vx * 0.0055) * fastCos(vz * 0.0055) * 3.1 +
      mountainRidge;

    const roadDatum = datumY - 0.56;
    const terrainH = roadDatum * smoothBlend + (farRoll - 0.5) * (1 - smoothBlend);
    const finalY = dist < 44 ? Math.min(terrainH, datumY - 0.44) : terrainH;
    posAttr.setY(i, finalY);

    // Organic vertex biome tinting (eliminates flat grass carpet tiling)
    const patchNoise =
      fastSin(vx * 0.023 + vz * 0.017) * 0.5 +
      fastCos(vx * 0.051 - vz * 0.044) * 0.5;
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

  // 2. Asphalt Track Ribbon (14m wide with micro-grain normal map + dynamic wet puddle shader)
  const vRepeatAsphalt = track.totalLength / 14;
  const asphaltGeo = trackGeo(
    buildRibbonGeometry(samples, -TRACK_HALF_WIDTH, TRACK_HALF_WIDTH, 0.02, vRepeatAsphalt)
  );
  const wetUniform = { value: 0 };
  const asphaltMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.asphaltMap,
      normalMap: device.isMobilePhone ? undefined : textures.asphaltNormalMap,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughnessMap: device.isMobilePhone ? undefined : textures.asphaltRoughnessMap,
      roughness: 0.78,
      metalness: 0.06,
      envMapIntensity: 1.0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  asphaltMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWetness = wetUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec2 vTrackUv;
varying vec3 vTrackWPos;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vTrackUv = uv;
vTrackWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uWetness;
varying vec2 vTrackUv;
varying vec3 vTrackWPos;
float puddleNoise(vec2 p) {
  return sin(p.x * 0.28 + sin(p.y * 0.17)) * 0.5 + cos(p.y * 0.21 - p.x * 0.19) * 0.5;
}`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
if (uWetness > 0.01) {
  float groove = 1.0 - smoothstep(0.18, 0.44, abs(vTrackUv.x - 0.5));
  float nPuddle = puddleNoise(vTrackWPos.xz * 0.65);
  float puddle = smoothstep(-0.1, 0.55, nPuddle + groove * 0.28);
  roughnessFactor = mix(roughnessFactor, 0.04, puddle * uWetness * 0.92);
}`
      );
  };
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
    m.castShadow = false;
    m.receiveShadow = !device.isMobilePhone;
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

  // Instanced Catch Fence Support Posts + Digital Marshal LED Panels (pooled)
  pool.resetMatrixScratch('fencePosts');
  pool.resetMatrixScratch('marshalPanels');
  pool.resetMatrixScratch('tireStacks');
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
      pool.pushMatrixScratch('fencePosts', fPostDummy.matrix);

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
        pool.pushMatrixScratch('marshalPanels', fPostDummy.matrix);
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
        pool.pushMatrixScratch('tireStacks', fPostDummy.matrix);
      }
    }
  }
  const postScratch = pool.getMatrixScratch('fencePosts');
  if (postScratch.count > 0) {
    const fPostGeo = pool.getGeometry('prop:fencePost', () => new THREE.BoxGeometry(0.11, 3.3, 0.11));
    const fPostMat = pool.getMaterial(
      'prop:fencePost',
      () => new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.78, roughness: 0.36 })
    );
    const fPosts = pool.acquireInstancedMesh('im:fencePosts', fPostGeo, fPostMat, postScratch.count);
    for (let idx = 0; idx < postScratch.count; idx++) fPosts.setMatrixAt(idx, postScratch.list[idx]);
    fPosts.instanceMatrix.needsUpdate = true;
    fPosts.computeBoundingSphere();
    group.add(fPosts);
  }
  const marshalScratch = pool.getMatrixScratch('marshalPanels');
  if (marshalScratch.count > 0) {
    const mpGeo = pool.getGeometry('prop:marshalPanel', () => new THREE.BoxGeometry(0.18, 0.9, 1.1));
    const mpMat = pool.getMaterial(
      'prop:marshalPanel',
      () =>
        new THREE.MeshStandardMaterial({
          color: 0x052e16,
          emissive: 0x10b981,
          emissiveIntensity: 1.25,
          roughness: 0.3,
        })
    );
    const panels = pool.acquireInstancedMesh('im:marshalPanels', mpGeo, mpMat, marshalScratch.count);
    for (let idx = 0; idx < marshalScratch.count; idx++) panels.setMatrixAt(idx, marshalScratch.list[idx]);
    panels.instanceMatrix.needsUpdate = true;
    panels.computeBoundingSphere();
    group.add(panels);
  }
  const tireScratch = pool.getMatrixScratch('tireStacks');
  if (tireScratch.count > 0) {
    const tireWallGeo = pool.getGeometry(
      'prop:tireStack',
      () => new THREE.CylinderGeometry(0.45, 0.45, 0.92, 12)
    );
    const tireWallMat = pool.getMaterial(
      'prop:tireStack',
      () => new THREE.MeshStandardMaterial({ color: 0x181a1e, roughness: 0.88 })
    );
    const tireStacks = pool.acquireInstancedMesh(
      'im:tireStacks',
      tireWallGeo,
      tireWallMat,
      tireScratch.count
    );
    for (let idx = 0; idx < tireScratch.count; idx++) tireStacks.setMatrixAt(idx, tireScratch.list[idx]);
    tireStacks.instanceMatrix.needsUpdate = true;
    tireStacks.computeBoundingSphere();
    group.add(tireStacks);
  }

  // 4b. Braking Distance Marker Boards (150m, 100m, 50m) + Corner Chevron Boards + DRS Zone Signs (pooled)
  const segLen = track.totalLength / n;
  const boardGeo = pool.getGeometry('prop:markerBoard', () => new THREE.BoxGeometry(1.18, 1.18, 0.14));
  const boardMats = [
    pool.getMaterial('prop:board150', () => new THREE.MeshStandardMaterial({ map: textures.board150Map, roughness: 0.4 })),
    pool.getMaterial('prop:board100', () => new THREE.MeshStandardMaterial({ map: textures.board100Map, roughness: 0.4 })),
    pool.getMaterial('prop:board50', () => new THREE.MeshStandardMaterial({ map: textures.board50Map, roughness: 0.4 })),
  ];
  const drsBoardMat = pool.getMaterial(
    'prop:drsBoard',
    () => new THREE.MeshStandardMaterial({ map: textures.drsBoardMap, roughness: 0.4 })
  );
  const postGeo = pool.getGeometry('prop:signPost', () => new THREE.BoxGeometry(0.12, 1.65, 0.12));
  const postMat = pool.getMaterial(
    'prop:signPost',
    () => new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.4 })
  );
  const chevGeo = pool.getGeometry('prop:chevron', () => new THREE.BoxGeometry(3.2, 1.4, 0.16));
  const chevMat = pool.getMaterial(
    'prop:chevron',
    () => new THREE.MeshStandardMaterial({ map: textures.chevronMap, roughness: 0.45 })
  );

  const boardScratchKeys = ['board150', 'board100', 'board50'] as const;
  boardScratchKeys.forEach((k) => pool.resetMatrixScratch(k));
  pool.resetMatrixScratch('drsBoard');
  pool.resetMatrixScratch('signPosts');
  pool.resetMatrixScratch('chevrons');
  const signDummy = new THREE.Object3D();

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

        signDummy.position.set(bx, bs.position.y + 1.68, bz);
        signDummy.rotation.set(0, yaw, 0);
        signDummy.scale.set(1, 1, 1);
        signDummy.updateMatrix();
        pool.pushMatrixScratch(boardScratchKeys[b.matIdx], signDummy.matrix);

        signDummy.position.set(bx, bs.position.y + 0.82, bz);
        signDummy.updateMatrix();
        pool.pushMatrixScratch('signPosts', signDummy.matrix);
      }

      const apexOff = side * (RUNOFF_HALF_WIDTH + 0.6);
      if (isOffsetClearOfTrack(samples, i, apexOff, TRACK_HALF_WIDTH + 3.5)) {
        const as = samples[i];
        const ax = as.position.x + as.right.x * apexOff;
        const az = as.position.z + as.right.z * apexOff;
        signDummy.position.set(ax, as.position.y + 1.75, az);
        signDummy.rotation.set(0, Math.atan2(as.tangent.x, as.tangent.z) + side * 0.35, 0);
        signDummy.scale.set(1, 1, 1);
        signDummy.updateMatrix();
        pool.pushMatrixScratch('chevrons', signDummy.matrix);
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
      const yaw = Math.atan2(ds.tangent.x, ds.tangent.z);

      signDummy.position.set(dx, ds.position.y + 1.65, dz);
      signDummy.rotation.set(0, yaw, 0);
      signDummy.scale.set(1, 1, 1);
      signDummy.updateMatrix();
      pool.pushMatrixScratch('drsBoard', signDummy.matrix);

      signDummy.position.set(dx, ds.position.y + 0.82, dz);
      signDummy.updateMatrix();
      pool.pushMatrixScratch('signPosts', signDummy.matrix);
    }
  }

  const addInstancedGroup = (
    imKey: string,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    scratchKey: string
  ) => {
    const scratch = pool.getMatrixScratch(scratchKey);
    if (scratch.count === 0) return;
    const im = pool.acquireInstancedMesh(imKey, geo, mat, scratch.count);
    for (let i = 0; i < scratch.count; i++) im.setMatrixAt(i, scratch.list[i]);
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    group.add(im);
  };
  boardScratchKeys.forEach((key, idx) =>
    addInstancedGroup(`im:${key}`, boardGeo, boardMats[idx], key)
  );
  addInstancedGroup('im:drsBoard', boardGeo, drsBoardMat, 'drsBoard');
  addInstancedGroup('im:signPosts', postGeo, postMat, 'signPosts');
  addInstancedGroup('im:chevrons', chevGeo, chevMat, 'chevrons');

  // 4c. Overhead Trackside Sponsor/Marshal Bridge (~36% around circuit)
  const bridgeIdx = Math.floor(n * 0.36);
  const brSample = samples[bridgeIdx];
  const bannerMat = pool.getMaterial(
    'prop:banner',
    () => new THREE.MeshStandardMaterial({ map: textures.bannerMap, roughness: 0.55 })
  );
  if (Math.abs(brSample.curvature) < 0.004 && isOffsetClearOfTrack(samples, bridgeIdx, -11, 8)) {
    const brGroup = new THREE.Group();
    brGroup.position.copy(brSample.position);
    brGroup.rotation.y = Math.atan2(brSample.tangent.x, brSample.tangent.z);

    const brMat = pool.getMaterial(
      'prop:bridgeSteel',
      () => new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.72, roughness: 0.35 })
    );
    const colGeo = pool.getGeometry('prop:bridgeCol', () => new THREE.BoxGeometry(0.9, 7.0, 1.4));
    const brL = new THREE.Mesh(colGeo, brMat);
    brL.position.set(-RUNOFF_HALF_WIDTH + 1.0, 3.5, 0);
    const brR = new THREE.Mesh(colGeo, brMat);
    brR.position.set(RUNOFF_HALF_WIDTH - 1.0, 3.5, 0);
    const deckGeo = pool.getGeometry(
      'prop:bridgeDeck',
      () => new THREE.BoxGeometry(RUNOFF_HALF_WIDTH * 2 - 0.8, 1.6, 2.2)
    );
    const deck = new THREE.Mesh(deckGeo, bannerMat);
    deck.position.set(0, 6.8, 0);
    deck.castShadow = !device.isMobileOrTablet;
    brGroup.add(brL, brR, deck);
    group.add(brGroup);
  }

  // 5. Start/Finish Complex, 12 Staggered Grid Boxes, Architectural Grandstands, Pit Wall & Pit Complex
  const sf = samples[0];
  const sfGroup = new THREE.Group();
  sfGroup.position.copy(sf.position);
  sfGroup.rotation.y = Math.atan2(sf.tangent.x, sf.tangent.z);

  const sfGeo = pool.getGeometry('sf:strip', () => {
    const g = new THREE.PlaneGeometry(TRACK_HALF_WIDTH * 2 - 0.6, 2.8);
    g.rotateX(-Math.PI / 2);
    return g;
  });
  const sfMat = pool.getMaterial(
    'sf:strip',
    () =>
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

  // Staggered Starting Grid Boxes (12 grid slots batched into 2 pooled InstancedMeshes)
  const gridLineMat = pool.getMaterial(
    'sf:gridLine',
    () => new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.58 })
  );
  const gridFrontGeo = pool.getGeometry('sf:gridFront', () => {
    const g = new THREE.PlaneGeometry(2.5, 0.16);
    g.rotateX(-Math.PI / 2);
    return g;
  });
  const gridSideGeo = pool.getGeometry('sf:gridSide', () => {
    const g = new THREE.PlaneGeometry(0.16, 1.9);
    g.rotateX(-Math.PI / 2);
    return g;
  });

  const gridFrontIm = pool.acquireInstancedMesh('im:gridFront', gridFrontGeo, gridLineMat, 12);
  const gridSideIm = pool.acquireInstancedMesh('im:gridSide', gridSideGeo, gridLineMat, 24);
  const gDummy = new THREE.Object3D();
  for (let slot = 0; slot < 12; slot++) {
    const laneX = slot % 2 === 0 ? -2.4 : 2.4;
    const slotZ = -5.6 - slot * 7.2;
    gDummy.position.set(laneX, 0.042, slotZ);
    gDummy.updateMatrix();
    gridFrontIm.setMatrixAt(slot, gDummy.matrix);

    gDummy.position.set(laneX - 1.17, 0.042, slotZ - 0.9);
    gDummy.updateMatrix();
    gridSideIm.setMatrixAt(slot * 2, gDummy.matrix);

    gDummy.position.set(laneX + 1.17, 0.042, slotZ - 0.9);
    gDummy.updateMatrix();
    gridSideIm.setMatrixAt(slot * 2 + 1, gDummy.matrix);
  }
  gridFrontIm.instanceMatrix.needsUpdate = true;
  gridSideIm.instanceMatrix.needsUpdate = true;
  gridFrontIm.computeBoundingSphere();
  gridSideIm.computeBoundingSphere();
  sfGroup.add(gridFrontIm, gridSideIm);

  // Overhead Gantry + 5 Start Lights
  const gantryMat = pool.getMaterial(
    'prop:gantry',
    () => new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.38, metalness: 0.72 })
  );
  const pillarGeo = pool.getGeometry('prop:gantryPillar', () => new THREE.BoxGeometry(0.68, 6.4, 0.68));
  const leftPillar = new THREE.Mesh(pillarGeo, gantryMat);
  leftPillar.position.set(-TRACK_HALF_WIDTH - 1.5, 3.2, 0);
  leftPillar.castShadow = true;
  const rightPillar = new THREE.Mesh(pillarGeo, gantryMat);
  rightPillar.position.set(TRACK_HALF_WIDTH + 1.5, 3.2, 0);
  rightPillar.castShadow = true;
  const beamGeo = pool.getGeometry(
    'prop:gantryBeam',
    () => new THREE.BoxGeometry(TRACK_HALF_WIDTH * 2 + 4.0, 0.72, 0.75)
  );
  const beam = new THREE.Mesh(beamGeo, gantryMat);
  beam.position.set(0, 6.25, 0);
  beam.castShadow = true;
  sfGroup.add(leftPillar, rightPillar, beam);

  const gantryAccentMat = pool.getMaterial(
    'prop:gantryAccent',
    () =>
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: 0.9,
        roughness: 0.25,
      })
  );
  const gantryStripGeo = pool.getGeometry(
    'prop:gantryStrip',
    () => new THREE.BoxGeometry(TRACK_HALF_WIDTH * 2 + 3.6, 0.12, 0.79)
  );
  const gantryStrip = new THREE.Mesh(gantryStripGeo, gantryAccentMat);
  gantryStrip.position.set(0, 6.62, 0);
  sfGroup.add(gantryStrip);

  const lightBoxGeo = pool.getGeometry('prop:lightBox', () => new THREE.BoxGeometry(4.5, 0.92, 0.38));
  const lightBox = new THREE.Mesh(lightBoxGeo, gantryMat);
  lightBox.position.set(0, 5.32, 0);
  sfGroup.add(lightBox);

  const startLightMaterials = pool.getStartLightMaterials();
  const podGeo = pool.getGeometry('prop:startPod', () => {
    const g = new THREE.CylinderGeometry(0.21, 0.21, 0.42, 16);
    g.rotateX(Math.PI / 2);
    return g;
  });
  for (let i = 0; i < 5; i++) {
    const pod = new THREE.Mesh(podGeo, startLightMaterials[i]);
    pod.position.set(-1.6 + i * 0.8, 5.32, 0.05);
    sfGroup.add(pod);
  }

  // Architectural Main Grandstand with Truss Columns, Concrete Steps & Canopy
  if (isOffsetClearOfTrack(samples, 0, -23, 14)) {
    const standGroup = new THREE.Group();
    standGroup.position.set(-19.5, 0, -8);

    const wallGeo = pool.getGeometry('prop:standWall', () => new THREE.BoxGeometry(2.0, 2.1, 76));
    const wall = new THREE.Mesh(wallGeo, bannerMat);
    wall.position.set(0, 1.05, 0);
    wall.castShadow = !device.isMobileOrTablet;
    wall.receiveShadow = true;
    standGroup.add(wall);

    const concreteMat = pool.getMaterial(
      'prop:standConcrete',
      () => new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.86 })
    );
    const seatDeckMat = pool.getMaterial(
      'prop:standDeck',
      () => new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.72 })
    );
    for (let t = 0; t < 5; t++) {
      const tierGeo = pool.getGeometry(
        `prop:standTier:${t}`,
        () => new THREE.BoxGeometry(2.1, 1.05 + t * 0.95, 74)
      );
      const tier = new THREE.Mesh(tierGeo, t % 2 === 0 ? seatDeckMat : concreteMat);
      tier.position.set(-2.0 - t * 2.0, (1.05 + t * 0.95) * 0.5 + 1.35, 0);
      tier.castShadow = !device.isMobileOrTablet;
      tier.receiveShadow = true;
      standGroup.add(tier);
    }

    const colGeo = pool.getGeometry('prop:standCol', () => new THREE.CylinderGeometry(0.18, 0.22, 10.6, 8));
    for (let cz = -33; cz <= 33; cz += 11) {
      const col = new THREE.Mesh(colGeo, gantryMat);
      col.position.set(-11.2, 5.3, cz);
      col.castShadow = false;
      standGroup.add(col);
    }

    const roofGeo = pool.getGeometry('prop:standRoof', () => new THREE.BoxGeometry(13.2, 0.34, 76));
    const roofMat = pool.getMaterial(
      'prop:standRoof',
      () => new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35, metalness: 0.45 })
    );
    const roof = new THREE.Mesh(roofGeo, roofMat);
    roof.position.set(-6.0, 10.6, 0);
    roof.rotation.z = -0.13;
    roof.castShadow = !device.isMobileOrTablet;
    standGroup.add(roof);

    const spectatorGeo = pool.getGeometry('prop:spectator', () => new THREE.BoxGeometry(0.46, 0.72, 0.46));
    const spectatorMat = pool.getMaterial(
      'prop:spectator',
      () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 })
    );
    const crowdCount = device.isMobileOrTablet ? 180 : 360;
    const crowd = pool.acquireInstancedMesh('im:crowd', spectatorGeo, spectatorMat, crowdCount, true);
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
    const pitGeo = pool.getGeometry('prop:pitBldg', () => new THREE.BoxGeometry(11, 8.2, 86));
    const pitMat = pool.getMaterial(
      'prop:pitBldg',
      () => new THREE.MeshStandardMaterial({ map: textures.pitBuildingMap, roughness: 0.48, metalness: 0.25 })
    );
    const pitMesh = new THREE.Mesh(pitGeo, pitMat);
    pitMesh.position.set(24.5, 4.1, -6);
    pitMesh.castShadow = !device.isMobileOrTablet;
    pitMesh.receiveShadow = true;
    sfGroup.add(pitMesh);

    const pitRoofGeo = pool.getGeometry('prop:pitRoof', () => new THREE.BoxGeometry(12.8, 0.4, 88));
    const pitRoofMat = pool.getMaterial(
      'prop:pitRoof',
      () => new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.45, roughness: 0.32 })
    );
    const pitRoof = new THREE.Mesh(pitRoofGeo, pitRoofMat);
    pitRoof.position.set(24.2, 8.4, -6);
    pitRoof.castShadow = !device.isMobileOrTablet;
    sfGroup.add(pitRoof);

    // Concrete Pit Wall + Pit-Wall Engineer Canopies (Pooled InstancedMesh)
    const pitWallGeo = pool.getGeometry('prop:pitWall', () => new THREE.BoxGeometry(0.45, 1.15, 94));
    const pitWall = new THREE.Mesh(pitWallGeo, bannerMat);
    pitWall.position.set(10.6, 0.57, -6);
    pitWall.castShadow = false;
    sfGroup.add(pitWall);

    const podCanopyGeo = pool.getGeometry('prop:pitCanopy', () => new THREE.BoxGeometry(1.7, 0.16, 4.4));
    const podCanopies = pool.acquireInstancedMesh('im:podCanopies', podCanopyGeo, gantryMat, 5);
    const pitDummy = new THREE.Object3D();
    for (let idx = 0; idx < 5; idx++) {
      pitDummy.position.set(11.3, 2.55, -36 + idx * 15);
      pitDummy.updateMatrix();
      podCanopies.setMatrixAt(idx, pitDummy.matrix);
    }
    podCanopies.instanceMatrix.needsUpdate = true;
    podCanopies.computeBoundingSphere();
    sfGroup.add(podCanopies);

    // Glass Race Control & Timing Tower
    const towerBaseGeo = pool.getGeometry('prop:towerBase', () => new THREE.BoxGeometry(5.5, 16.5, 5.5));
    const towerBase = new THREE.Mesh(towerBaseGeo, gantryMat);
    towerBase.position.set(22.5, 8.25, 44);
    towerBase.castShadow = !device.isMobileOrTablet;
    const towerDeckGeo = pool.getGeometry('prop:towerDeck', () => new THREE.BoxGeometry(7.2, 3.0, 7.2));
    const towerGlassMat = pool.getMaterial(
      'prop:towerGlass',
      () => new THREE.MeshStandardMaterial({ color: 0x38bdf8, metalness: 0.78, roughness: 0.12, envMapIntensity: 1.5 })
    );
    const towerDeck = new THREE.Mesh(towerDeckGeo, towerGlassMat);
    towerDeck.position.set(22.5, 17.6, 44);
    const towerCapGeo = pool.getGeometry('prop:towerCap', () => new THREE.BoxGeometry(8.0, 0.5, 8.0));
    const towerCap = new THREE.Mesh(towerCapGeo, pitRoofMat);
    towerCap.position.set(22.5, 19.3, 44);
    sfGroup.add(towerBase, towerDeck, towerCap);

    // Pit Lane Asphalt Strip + Pit Stop Box Markings (Pooled InstancedMesh)
    const pitLaneGeo = pool.getGeometry('prop:pitLane', () => {
      const g = new THREE.PlaneGeometry(8.4, 114);
      g.rotateX(-Math.PI / 2);
      return g;
    });
    const pitLaneMesh = new THREE.Mesh(pitLaneGeo, asphaltMat);
    pitLaneMesh.position.set(15.2, 0.014, -6);
    pitLaneMesh.receiveShadow = true;
    sfGroup.add(pitLaneMesh);

    const pitBoxMat = pool.getMaterial(
      'prop:pitBox',
      () => new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.55 })
    );
    const pitBoxGeo = pool.getGeometry('prop:pitBox', () => {
      const g = new THREE.PlaneGeometry(2.6, 0.22);
      g.rotateX(-Math.PI / 2);
      return g;
    });
    const pitBoxMarks = pool.acquireInstancedMesh('im:pitBoxMarks', pitBoxGeo, pitBoxMat, 6);
    for (let idx = 0; idx < 6; idx++) {
      pitDummy.position.set(17.5, 0.025, -36 + idx * 12);
      pitDummy.updateMatrix();
      pitBoxMarks.setMatrixAt(idx, pitDummy.matrix);
    }
    pitBoxMarks.instanceMatrix.needsUpdate = true;
    pitBoxMarks.computeBoundingSphere();
    sfGroup.add(pitBoxMarks);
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
    soffitMesh.castShadow = false;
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
    fasciaL.castShadow = false;
    fasciaR.castShadow = false;
    group.add(soffitMesh, fasciaL, fasciaR);

    pool.resetMatrixScratch('bridgePiers');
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
        pool.pushMatrixScratch('bridgePiers', pierDummy.matrix);
      }
    }

    const pierScratch = pool.getMatrixScratch('bridgePiers');
    if (pierScratch.count > 0) {
      const pierGeo = pool.getGeometry(
        'prop:bridgePier',
        () => new THREE.CylinderGeometry(0.95, 1.2, 1, 10)
      );
      const pierMat = pool.getMaterial(
        'prop:bridgePier',
        () =>
          new THREE.MeshStandardMaterial({
            color: 0x334155,
            roughness: 0.76,
            metalness: 0.22,
          })
      );
      const piers = pool.acquireInstancedMesh('im:bridgePiers', pierGeo, pierMat, pierScratch.count);
      piers.castShadow = !device.isMobileOrTablet;
      piers.receiveShadow = true;
      for (let idx = 0; idx < pierScratch.count; idx++) piers.setMatrixAt(idx, pierScratch.list[idx]);
      piers.instanceMatrix.needsUpdate = true;
      piers.computeBoundingSphere();
      group.add(piers);
    }
  }

  // 5b. Multi-Tier Modern Street-Circuit Skyline Towers (Podium + Tower + Setback Crown + Neon Beacons)
  let cityFacadeMat: THREE.MeshStandardMaterial | null = null;
  let cityBeaconMat: THREE.MeshStandardMaterial | null = null;
  if (profile.biome === 'street') {
    pool.resetMatrixScratch('cityPodium');
    pool.resetMatrixScratch('citySkyline');
    pool.resetMatrixScratch('cityCrown');
    pool.resetMatrixScratch('cityBeacons');
    const cityShades: number[] = [];
    const bDummy = new THREE.Object3D();
    const bRng = (seed: number) => {
      const x = Math.sin(seed * 91.3458) * 47453.5453;
      return x - Math.floor(x);
    };

    const stepB = Math.max(4, Math.floor(n / 64));
    for (let i = 0; i < n; i += stepB) {
      if (bridgeMask[i]) continue;
      const s = samples[i];
      for (const side of [-1, 1]) {
        const dist = 28 + bRng(i * 3 + (side > 0 ? 1 : 2)) * 48;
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

        const w = 13 + bRng(i + 11) * 16;
        const d = 13 + bRng(i + 19) * 16;
        const h = 24 + bRng(i + 37) * 68;
        const baseYaw = Math.atan2(s.tangent.x, s.tangent.z);
        const podH = 6.5 + bRng(i + 7) * 4.5;

        // Ground podium base
        bDummy.position.set(bx, s.position.y - 0.5 + podH * 0.5, bz);
        bDummy.rotation.set(0, baseYaw, 0);
        bDummy.scale.set(w * 1.18, podH, d * 1.18);
        bDummy.updateMatrix();
        pool.pushMatrixScratch('cityPodium', bDummy.matrix);

        // Main glazed curtain-wall tower shaft
        bDummy.position.set(bx, s.position.y - 0.5 + h * 0.5, bz);
        bDummy.scale.set(w, h, d);
        bDummy.updateMatrix();
        pool.pushMatrixScratch('citySkyline', bDummy.matrix);
        cityShades.push(0.76 + bRng(i + 53) * 0.24);

        // Setback penthouse crown + illuminated parapet beacon strip
        const crownH = 3.5 + bRng(i + 61) * 6.0;
        bDummy.position.set(bx, s.position.y - 0.5 + h + crownH * 0.5, bz);
        bDummy.scale.set(w * 0.7, crownH, d * 0.7);
        bDummy.updateMatrix();
        pool.pushMatrixScratch('cityCrown', bDummy.matrix);

        bDummy.position.set(bx, s.position.y - 0.5 + h + crownH + 0.35, bz);
        bDummy.scale.set(w * 0.74, 0.7, d * 0.74);
        bDummy.updateMatrix();
        pool.pushMatrixScratch('cityBeacons', bDummy.matrix);
      }
    }

    const bGeo = pool.getGeometry('prop:cityUnitBox', () => new THREE.BoxGeometry(1, 1, 1));
    const podiumScratch = pool.getMatrixScratch('cityPodium');
    if (podiumScratch.count > 0) {
      const podMat = pool.getMaterial(
        'prop:cityPodium',
        () => new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.55 })
      );
      const podMesh = pool.acquireInstancedMesh('im:cityPodium', bGeo, podMat, podiumScratch.count);
      for (let idx = 0; idx < podiumScratch.count; idx++) podMesh.setMatrixAt(idx, podiumScratch.list[idx]);
      podMesh.instanceMatrix.needsUpdate = true;
      podMesh.computeBoundingSphere();
      group.add(podMesh);
    }

    const cityScratch = pool.getMatrixScratch('citySkyline');
    if (cityScratch.count > 0) {
      cityFacadeMat = pool.getMaterial(
        'prop:cityFacade',
        () =>
          new THREE.MeshStandardMaterial({
            map: textures.cityFacadeMap,
            emissiveMap: textures.cityFacadeMap,
            emissive: 0xffe6ba,
            emissiveIntensity: 0.14,
            roughness: 0.24,
            metalness: 0.62,
            envMapIntensity: 1.35,
          })
      );
      cityFacadeMat.emissiveIntensity = 0.14;
      const cityMesh = pool.acquireInstancedMesh(
        'im:citySkyline',
        bGeo,
        cityFacadeMat,
        cityScratch.count,
        true
      );
      cityMesh.castShadow = false;
      cityMesh.receiveShadow = !device.isMobilePhone;
      const cCol = new THREE.Color();
      for (let idx = 0; idx < cityScratch.count; idx++) {
        cityMesh.setMatrixAt(idx, cityScratch.list[idx]);
        cCol.setScalar(cityShades[idx]);
        cityMesh.setColorAt(idx, cCol);
      }
      cityMesh.instanceMatrix.needsUpdate = true;
      if (cityMesh.instanceColor) cityMesh.instanceColor.needsUpdate = true;
      cityMesh.computeBoundingSphere();
      group.add(cityMesh);
    }

    const crownScratch = pool.getMatrixScratch('cityCrown');
    if (crownScratch.count > 0) {
      const crownMat = pool.getMaterial(
        'prop:cityCrown',
        () => new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.3, metalness: 0.72 })
      );
      const crownMesh = pool.acquireInstancedMesh('im:cityCrown', bGeo, crownMat, crownScratch.count);
      for (let idx = 0; idx < crownScratch.count; idx++) crownMesh.setMatrixAt(idx, crownScratch.list[idx]);
      crownMesh.instanceMatrix.needsUpdate = true;
      crownMesh.computeBoundingSphere();
      group.add(crownMesh);
    }

    const beaconScratch = pool.getMatrixScratch('cityBeacons');
    if (beaconScratch.count > 0) {
      cityBeaconMat = pool.getMaterial(
        'prop:cityBeacon',
        () =>
          new THREE.MeshStandardMaterial({
            color: 0x38bdf8,
            emissive: 0x38bdf8,
            emissiveIntensity: 0.45,
            roughness: 0.25,
          })
      );
      cityBeaconMat.emissiveIntensity = 0.45;
      const beaconMesh = pool.acquireInstancedMesh('im:cityBeacons', bGeo, cityBeaconMat, beaconScratch.count);
      for (let idx = 0; idx < beaconScratch.count; idx++) beaconMesh.setMatrixAt(idx, beaconScratch.list[idx]);
      beaconMesh.instanceMatrix.needsUpdate = true;
      beaconMesh.computeBoundingSphere();
      group.add(beaconMesh);
    }
  }

  // 5d. Coastal Harbor Yachts (on oceanic/bay waterfront venues) + Geological Rock Cliffs
  if (profile.hasWater && profile.customTheme !== 'caldera' && profile.customTheme !== 'glacier') {
    const yachtCount = device.isMobileOrTablet ? 10 : 18;
    const hullGeo = pool.getGeometry('prop:yachtHull', () => {
      const g = new THREE.BoxGeometry(3.4, 1.4, 12.5);
      g.translate(0, 0.65, 0);
      return g;
    });
    const cabinGeo = pool.getGeometry('prop:yachtCabin', () => {
      const g = new THREE.BoxGeometry(2.4, 1.45, 7.2);
      g.translate(0, 2.0, -0.5);
      return g;
    });
    const hullMat = pool.getMaterial(
      'prop:yachtHull',
      () => new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.2, metalness: 0.15 })
    );
    const cabinMat = pool.getMaterial(
      'prop:yachtCabin',
      () => new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.16, metalness: 0.65 })
    );
    const hulls = pool.acquireInstancedMesh('im:yachtHulls', hullGeo, hullMat, yachtCount);
    const cabins = pool.acquireInstancedMesh('im:yachtCabins', cabinGeo, cabinMat, yachtCount);
    const yDummy = new THREE.Object3D();
    const waterCx = track.bounds.centerX + track.bounds.radius * 1.48;
    const waterCz = track.bounds.centerZ - track.bounds.radius * 0.45;
    const waterY = track.minElevationM - 1.2;

    for (let idx = 0; idx < yachtCount; idx++) {
      const ang = (idx / yachtCount) * Math.PI * 1.6 - 0.8;
      const rad = track.bounds.radius * (0.42 + ((idx * 37) % 100) / 145);
      const yx = waterCx + fastCos(ang) * rad * 0.65;
      const yz = waterCz + fastSin(ang) * rad * 0.85;
      const scale = 0.8 + ((idx * 19) % 7) * 0.12;
      yDummy.position.set(yx, waterY, yz);
      yDummy.rotation.set(0, ((idx * 53) % 628) * 0.01, 0);
      yDummy.scale.setScalar(scale);
      yDummy.updateMatrix();
      hulls.setMatrixAt(idx, yDummy.matrix);
      cabins.setMatrixAt(idx, yDummy.matrix);
    }
    hulls.instanceMatrix.needsUpdate = true;
    cabins.instanceMatrix.needsUpdate = true;
    hulls.computeBoundingSphere();
    cabins.computeBoundingSphere();
    group.add(hulls, cabins);
  }

  if (profile.biome === 'alpine' || profile.biome === 'desert') {
    pool.resetMatrixScratch('rockCliffs');
    const rDummy = new THREE.Object3D();
    const rockStep = Math.max(8, Math.floor(n / (device.isMobileOrTablet ? 24 : 42)));
    for (let i = 0; i < n; i += rockStep) {
      if (bridgeMask[i]) continue;
      const s = samples[i];
      const side = (i & 1) === 0 ? 1 : -1;
      const rDist = 42 + (((i * 29) % 97) / 97) * 85;
      const rx = s.position.x + s.right.x * side * rDist;
      const rz = s.position.z + s.right.z * side * rDist;
      if (Math.hypot(rx - sf.position.x, rz - sf.position.z) < 62) continue;

      let clear = true;
      for (let j = 0; j < n; j += 8) {
        const sp = samples[j].position;
        if ((sp.x - rx) * (sp.x - rx) + (sp.z - rz) * (sp.z - rz) < 30 * 30) {
          clear = false;
          break;
        }
      }
      if (!clear) continue;

      const sx = 6 + ((i * 17) % 12);
      const sy = 5 + ((i * 31) % 16);
      const sz = 6 + ((i * 43) % 12);
      rDummy.position.set(rx, s.position.y - 1.5, rz);
      rDummy.rotation.set(0, ((i * 13) % 62) * 0.1, 0);
      rDummy.scale.set(sx, sy, sz);
      rDummy.updateMatrix();
      pool.pushMatrixScratch('rockCliffs', rDummy.matrix);
    }
    const rockScratch = pool.getMatrixScratch('rockCliffs');
    if (rockScratch.count > 0) {
      const rockGeo = pool.getGeometry('prop:rockCliff', () => new THREE.DodecahedronGeometry(1, 0));
      const rockMat = pool.getMaterial(
        'prop:rockCliff',
        () => new THREE.MeshStandardMaterial({ color: profile.cRock, roughness: 0.92, flatShading: true })
      );
      rockMat.color.set(profile.cRock);
      const rockMesh = pool.acquireInstancedMesh('im:rockCliffs', rockGeo, rockMat, rockScratch.count);
      for (let idx = 0; idx < rockScratch.count; idx++) rockMesh.setMatrixAt(idx, rockScratch.list[idx]);
      rockMesh.instanceMatrix.needsUpdate = true;
      rockMesh.computeBoundingSphere();
      group.add(rockMesh);
    }
  }

  // 6. Layered Smooth Organic Trees & Palm Trees (Pooled InstancedMesh)
  const treePositions: { x: number; y: number; z: number; scale: number; isPalm: boolean }[] = [];
  const treeRng = (seed: number) => {
    const x = Math.sin(seed * 12.9898) * 43758.5453;
    return x - Math.floor(x);
  };

  const treeDensity =
    profile.biome === 'desert'
      ? device.isMobileOrTablet
        ? 8
        : 6
      : profile.biome === 'street'
        ? device.isMobileOrTablet
          ? 7
          : 5
        : device.isMobileOrTablet
          ? 4
          : 2;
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
      const trunkGeo = pool.getGeometry('prop:treeTrunk', () => {
        const g = new THREE.CylinderGeometry(0.22, 0.38, 3.3, 10);
        g.translate(0, 1.65, 0);
        return g;
      });
      const trunkMat = pool.getMaterial(
        'prop:treeTrunk',
        () => new THREE.MeshStandardMaterial({ color: 0x4b3423, roughness: 0.92 })
      );

      // Smooth multi-sphere layered organic tree canopy (no blocky low-poly cones)
      const mainCanopyGeo = pool.getGeometry('prop:treeMainCanopy', () => {
        const g = new THREE.SphereGeometry(2.35, 12, 10);
        g.scale(1.05, 0.92, 1.05);
        g.translate(0, 4.6, 0);
        return g;
      });

      const upperCanopyGeo = pool.getGeometry('prop:treeUpperCanopy', () => {
        const g = new THREE.SphereGeometry(1.65, 10, 8);
        g.translate(0.45, 5.75, -0.35);
        return g;
      });

      const canopyMat = pool.getMaterial(
        'prop:treeCanopy',
        () =>
          new THREE.MeshStandardMaterial({
            color: 0xffffff,
            roughness: 0.86,
            metalness: 0.0,
          })
      );

      const trunks = pool.acquireInstancedMesh('im:treeTrunks', trunkGeo, trunkMat, organicTrees.length);
      const cMain = pool.acquireInstancedMesh(
        'im:treeMainCanopy',
        mainCanopyGeo,
        canopyMat,
        organicTrees.length,
        true
      );
      const cUpper = pool.acquireInstancedMesh(
        'im:treeUpperCanopy',
        upperCanopyGeo,
        canopyMat,
        organicTrees.length,
        true
      );
      trunks.castShadow = false;
      cMain.castShadow = false;
      cUpper.castShadow = false;
      cMain.receiveShadow = !device.isMobilePhone;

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
        color.offsetHSL(0, 0, 0.04);
        cUpper.setColorAt(idx, color);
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
      const pTrunkGeo = pool.getGeometry('prop:palmTrunk', () => {
        const g = new THREE.CylinderGeometry(0.14, 0.3, 7.2, 8);
        g.translate(0, 3.6, 0);
        return g;
      });
      const pTrunkMat = pool.getMaterial(
        'prop:palmTrunk',
        () => new THREE.MeshStandardMaterial({ color: 0x735842, roughness: 0.92 })
      );

      // Layered wide splayed palm frond star crown (lower drooping arc + upper crown burst)
      const frondGeo = pool.getGeometry('prop:palmFrond', () => {
        const g = new THREE.ConeGeometry(3.2, 1.15, 7);
        g.scale(1.25, 0.45, 1.25);
        g.translate(0, 7.15, 0);
        return g;
      });
      const upperFrondGeo = pool.getGeometry('prop:palmUpperFrond', () => {
        const g = new THREE.ConeGeometry(2.15, 1.25, 6);
        g.scale(1.1, 0.65, 1.1);
        g.rotateY(Math.PI / 6);
        g.translate(0, 7.65, 0);
        return g;
      });
      const frondMat = pool.getMaterial(
        'prop:palmFrond',
        () => new THREE.MeshStandardMaterial({ color: 0x3f782e, roughness: 0.78 })
      );

      const pTrunks = pool.acquireInstancedMesh('im:palmTrunks', pTrunkGeo, pTrunkMat, palms.length);
      const pFronds = pool.acquireInstancedMesh('im:palmFronds', frondGeo, frondMat, palms.length);
      const pUpperFronds = pool.acquireInstancedMesh('im:palmUpperFronds', upperFrondGeo, frondMat, palms.length);
      pTrunks.castShadow = false;
      pFronds.castShadow = false;
      pUpperFronds.castShadow = false;
      palms.forEach((tp, idx) => {
        dummy.position.set(tp.x, tp.y, tp.z);
        dummy.rotation.set(0.08 * (treeRng(idx) - 0.5), treeRng(idx + 23) * Math.PI * 2, 0.08 * (treeRng(idx + 7) - 0.5));
        dummy.scale.setScalar(tp.scale);
        dummy.updateMatrix();
        pTrunks.setMatrixAt(idx, dummy.matrix);
        pFronds.setMatrixAt(idx, dummy.matrix);
        pUpperFronds.setMatrixAt(idx, dummy.matrix);
      });
      pTrunks.instanceMatrix.needsUpdate = true;
      pFronds.instanceMatrix.needsUpdate = true;
      pUpperFronds.instanceMatrix.needsUpdate = true;
      pTrunks.computeBoundingSphere();
      pFronds.computeBoundingSphere();
      pUpperFronds.computeBoundingSphere();
      group.add(pTrunks, pFronds, pUpperFronds);
    }

    // Trackside organic foreground shrubs on non-desert tracks
    if (profile.biome !== 'desert') {
      const shrubCount = Math.min(device.isMobileOrTablet ? 45 : 95, Math.floor(treePositions.length * 0.9));
      if (shrubCount > 0) {
        const shrubGeo = pool.getGeometry('prop:shrub', () => {
          const g = new THREE.SphereGeometry(1.15, 8, 6);
          g.scale(1.3, 0.75, 1.3);
          g.translate(0, 0.5, 0);
          return g;
        });
        const shrubMat = pool.getMaterial(
          'prop:shrub',
          () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88 })
        );
        const shrubs = pool.acquireInstancedMesh('im:shrubs', shrubGeo, shrubMat, shrubCount, true);
        const shCol = new THREE.Color();
        for (let idx = 0; idx < shrubCount; idx++) {
          const tp = treePositions[idx % treePositions.length];
          const jx = (treeRng(idx + 101) - 0.5) * 7.5;
          const jz = (treeRng(idx + 202) - 0.5) * 7.5;
          dummy.position.set(tp.x + jx, tp.y, tp.z + jz);
          dummy.rotation.set(0, treeRng(idx + 303) * Math.PI * 2, 0);
          dummy.scale.setScalar(0.65 + treeRng(idx + 404) * 0.65);
          dummy.updateMatrix();
          shrubs.setMatrixAt(idx, dummy.matrix);
          shCol.setRGB(
            0.16 + treeRng(idx + 13) * 0.08,
            0.34 + treeRng(idx + 29) * 0.14,
            0.13 + treeRng(idx + 37) * 0.06
          );
          shrubs.setColorAt(idx, shCol);
        }
        shrubs.instanceMatrix.needsUpdate = true;
        if (shrubs.instanceColor) shrubs.instanceColor.needsUpdate = true;
        shrubs.computeBoundingSphere();
        group.add(shrubs);
      }
    }
  }

  // 7. Circuit Floodlight Poles (for Dusk & Night modes, pooled)
  pool.resetMatrixScratch('floodPoles');
  pool.resetMatrixScratch('floodLamps');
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
    pool.pushMatrixScratch('floodPoles', pDummy.matrix);

    lDummy.position.set(px - s.right.x * side * 0.9, py + 9.2, pz - s.right.z * side * 0.9);
    lDummy.rotation.set(0, yaw, 0);
    lDummy.scale.set(1, 1, 1);
    lDummy.updateMatrix();
    pool.pushMatrixScratch('floodLamps', lDummy.matrix);
  }

  const floodlightLampMaterial = pool.getMaterial(
    'prop:floodLamp',
    () =>
      new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        emissive: 0xfff3d1,
        emissiveIntensity: 0.0,
        roughness: 0.3,
      })
  );
  floodlightLampMaterial.emissiveIntensity = 0.0;

  const poleScratch = pool.getMatrixScratch('floodPoles');
  const lampScratch = pool.getMatrixScratch('floodLamps');
  if (poleScratch.count > 0) {
    const poleGeo = pool.getGeometry('prop:floodPole', () => {
      const g = new THREE.CylinderGeometry(0.14, 0.22, 9.5, 8);
      g.translate(0, 4.75, 0);
      return g;
    });
    const poleMat = pool.getMaterial(
      'prop:floodPole',
      () => new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.72, roughness: 0.38 })
    );
    const poles = pool.acquireInstancedMesh('im:floodPoles', poleGeo, poleMat, poleScratch.count);

    const lampGeo = pool.getGeometry('prop:floodLamp', () => new THREE.BoxGeometry(1.9, 0.52, 0.95));
    const lamps = pool.acquireInstancedMesh(
      'im:floodLamps',
      lampGeo,
      floodlightLampMaterial,
      lampScratch.count
    );

    for (let i = 0; i < poleScratch.count; i++) {
      poles.setMatrixAt(i, poleScratch.list[i]);
      lamps.setMatrixAt(i, lampScratch.list[i]);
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
        cityFacadeMat.emissiveIntensity = 0.14 + factor * 1.25;
      }
      if (cityBeaconMat) {
        cityBeaconMat.emissiveIntensity = 0.45 + factor * 1.85;
      }
    },
    setWetMode: (wet: boolean) => {
      wetUniform.value = wet ? 1.0 : 0.0;
      asphaltMat.roughness = wet ? 0.22 : 0.78;
      asphaltMat.metalness = wet ? 0.34 : 0.06;
      asphaltMat.envMapIntensity = wet ? 1.65 : 1.0;
      asphaltMat.color.setHex(wet ? 0x8f98a3 : 0xffffff);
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
      pool.releaseActiveAssets();
      if (!externalPool) {
        pool.dispose();
      }
    },
  };
}

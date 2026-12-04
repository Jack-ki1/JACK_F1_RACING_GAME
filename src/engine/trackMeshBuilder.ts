import * as THREE from 'three';
import { TrackData } from '../types/racing';
import { getDeviceProfile } from './deviceProfile';
import { populateFoliageAndProps } from './foliageAndProps';
import { ProceduralTexturePack } from './proceduralTextures';
import { buildTerrainSystem, getCircuitVenueProfile } from './terrainBuilder';
import { TrackAssetPool } from './trackAssetPool';

export interface TrackSceneHandle {
  group: THREE.Group;
  floodlightLampMaterial: THREE.MeshStandardMaterial;
  startLightMaterials: THREE.MeshStandardMaterial[];
  setNightModeFactor: (factor: number) => void;
  setAtmosphere: (
    horizonColor: THREE.Color,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    nightFactor: number
  ) => void;
  setWetMode: (wet: boolean) => void;
  setStartLights: (litCount: number) => void;
  updateTime?: (timeSec: number) => void;
  dispose: () => void;
}

export const TRACK_HALF_WIDTH = 7.2;
export const RUNOFF_HALF_WIDTH = 12.6;

// Pre-computed trigonometric LUT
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
  const segLen = track.totalLength / n;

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

  // Pre-compute Multi-Level Overpass Viaduct Bridge Mask (needed by terrain cuttings/underpasses)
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

  // 1. Sculpted Multi-Tiered 3D Terrain Mesh + Geological Mountain Horizon + Multi-Texture Splatting
  const terrain = buildTerrainSystem(track, profile, textures, bridgeMask);
  group.add(terrain.mesh);

  const waterTimeUniform = { value: 0 };
  const waterSunDirUniform = { value: new THREE.Vector3(0.45, 0.72, 0.5) };
  const waterSunColorUniform = { value: new THREE.Color(0xfff1d6) };
  const waterHorizonUniform = { value: new THREE.Color(0xa6cbe3) };
  const waterNightUniform = { value: 0 };

  // 1a-water. Animated Coastal Ocean / Harbor / Caldera Plane with Fresnel & Wave Normals
  if (profile.hasWater) {
    const waterSize = track.bounds.radius * 3.8;
    const waterGeo = trackGeo(new THREE.PlaneGeometry(waterSize, waterSize, 1, 1));
    waterGeo.rotateX(-Math.PI / 2);
    const isCaldera = profile.customTheme === 'caldera';
    const isGlacier = profile.customTheme === 'glacier';
    const waterMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: profile.waterColor,
        emissive: profile.waterEmissive,
        emissiveIntensity: isCaldera ? 0.85 : profile.waterEmissiveIntensity,
        roughness: isCaldera ? 0.42 : isGlacier ? 0.16 : 0.08,
        metalness: isCaldera ? 0.12 : 0.35,
        envMapIntensity: isCaldera ? 0.65 : 1.55,
      })
    );
    waterMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = waterTimeUniform;
      shader.uniforms.uSunDir = waterSunDirUniform;
      shader.uniforms.uSunColor = waterSunColorUniform;
      shader.uniforms.uHorizonColor = waterHorizonUniform;
      shader.uniforms.uNightFactor = waterNightUniform;
      shader.uniforms.uCaldera = { value: isCaldera ? 1.0 : 0.0 };
      shader.uniforms.uTrackCenter = { value: new THREE.Vector2(track.bounds.centerX, track.bounds.centerZ) };
      shader.uniforms.uTrackRadius = { value: Math.max(90, track.bounds.radius) };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
varying vec3 vWaterWPos;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
vWaterWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uHorizonColor;
uniform float uNightFactor;
uniform float uCaldera;
uniform vec2 uTrackCenter;
uniform float uTrackRadius;
varying vec3 vWaterWPos;

float wHash(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 19.19);
  return fract(p.x * p.y);
}

float wNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(wHash(i), wHash(i + vec2(1.0, 0.0)), u.x),
    mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float waterWaveHeight(vec2 xz, float t) {
  float w1 = sin(xz.x * 0.14 + xz.y * 0.09 + t * 1.15) * 0.12;
  float w2 = sin(xz.x * -0.11 + xz.y * 0.19 - t * 1.45) * 0.08;
  float w3 = wNoise(xz * 0.28 + vec2(t * 0.42, -t * 0.31)) * 0.22;
  float w4 = wNoise(xz * 0.88 - vec2(t * 0.65, t * 0.52)) * 0.07;
  return w1 + w2 + w3 + w4;
}`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
float distFromCircuit = length(vWaterWPos.xz - uTrackCenter) / uTrackRadius;
if (uCaldera > 0.5) {
  float crust = smoothstep(0.32, 0.68, wNoise(vWaterWPos.xz * 0.09 + vec2(uTime * 0.04, 0.0)));
  vec3 basalt = vec3(0.055, 0.048, 0.052);
  vec3 magma = vec3(0.55, 0.12, 0.02);
  diffuseColor.rgb = mix(magma, basalt, crust);
} else {
  float shallowBand = 1.0 - smoothstep(0.65, 1.65, distFromCircuit);
  vec3 deepTint = diffuseColor.rgb * vec3(0.55, 0.68, 0.84);
  vec3 shallowTint = diffuseColor.rgb * vec3(0.85, 1.12, 1.06);
  diffuseColor.rgb = mix(deepTint, shallowTint, shallowBand * 0.72);
}`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
if (uCaldera < 0.5) {
  float epsW = 0.35;
  float hC = waterWaveHeight(vWaterWPos.xz, uTime);
  float hX = waterWaveHeight(vWaterWPos.xz + vec2(epsW, 0.0), uTime);
  float hZ = waterWaveHeight(vWaterWPos.xz + vec2(0.0, epsW), uTime);
  float waveAmp = 0.24;
  vec3 wWaterN = normalize(vec3((hC - hX) * waveAmp / epsW, 1.0, (hC - hZ) * waveAmp / epsW));
  normal = normalize((viewMatrix * vec4(wWaterN, 0.0)).xyz);
}`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
if (uCaldera < 0.5) {
  float windGust = wNoise(vWaterWPos.xz * 0.022 + vec2(uTime * 0.06, -uTime * 0.04));
  roughnessFactor = clamp(roughnessFactor + (windGust - 0.5) * 0.11, 0.04, 0.28);
}`
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
vec3 viewDirW = normalize(cameraPosition - vWaterWPos);
if (uCaldera > 0.5) {
  float crack = 1.0 - smoothstep(0.18, 0.44, wNoise(vWaterWPos.xz * 0.11 + vec2(uTime * 0.045, -uTime * 0.03)));
  totalEmissiveRadiance = vec3(1.15, 0.26, 0.04) * crack * (0.75 + 0.25 * sin(uTime * 1.4));
} else {
  float epsF = 0.35;
  float hFC = waterWaveHeight(vWaterWPos.xz, uTime);
  float hFX = waterWaveHeight(vWaterWPos.xz + vec2(epsF, 0.0), uTime);
  float hFZ = waterWaveHeight(vWaterWPos.xz + vec2(0.0, epsF), uTime);
  vec3 wSurfN = normalize(vec3((hFC - hFX) * 0.24 / epsF, 1.0, (hFC - hFZ) * 0.24 / epsF));
  float fresnel = pow(1.0 - max(dot(viewDirW, wSurfN), 0.0), 4.2);
  vec3 reflSky = mix(uHorizonColor * 0.72, uHorizonColor * 1.05, fresnel);
  vec3 sunDirN = normalize(uSunDir);
  vec3 halfV = normalize(sunDirN + viewDirW);
  float sunSpec = pow(max(dot(wSurfN, halfV), 0.0), 190.0) * (1.0 - uNightFactor * 0.75);
  totalEmissiveRadiance += reflSky * fresnel * (0.48 - uNightFactor * 0.24) + uSunColor * sunSpec * 1.35;
}`
        );
    };
    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.position.set(
      isCaldera || isGlacier
        ? track.bounds.centerX
        : track.bounds.centerX + track.bounds.radius * 1.48,
      track.minElevationM - 1.25,
      isCaldera || isGlacier
        ? track.bounds.centerZ
        : track.bounds.centerZ - track.bounds.radius * 0.45
    );
    waterMesh.receiveShadow = true;
    group.add(waterMesh);
  }

  // 1b. Continuous Dark Asphalt Shoulder + Dirt/Turf Kerb Verge Apron Skirt (stitched cleanly into 16.8m terrain terrace)
  const vergeRepeat = track.totalLength / 10;
  const leftVergeGeo = trackGeo(
    buildRibbonGeometry(samples, -RUNOFF_HALF_WIDTH - 4.2, -TRACK_HALF_WIDTH + 0.15, -0.024, vergeRepeat, undefined, true, -0.44)
  );
  const rightVergeGeo = trackGeo(
    buildRibbonGeometry(samples, TRACK_HALF_WIDTH - 0.15, RUNOFF_HALF_WIDTH + 4.2, -0.024, vergeRepeat, undefined, true, -0.44)
  );
  const vergeMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.vergeMap,
      color: profile.vergeTint,
      roughness: 0.92,
      metalness: 0.01,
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

  // 2. Asphalt Track Ribbon (14.4m wide with micro-grain normal map + dynamic wet puddle shader)
  const vRepeatAsphalt = track.totalLength / 14;
  const asphaltGeo = trackGeo(
    buildRibbonGeometry(samples, -TRACK_HALF_WIDTH, TRACK_HALF_WIDTH, 0.02, vRepeatAsphalt, undefined, false)
  );
  const wetUniform = { value: 0 };
  const asphaltMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.asphaltMap,
      normalMap: device.isMobilePhone ? undefined : textures.asphaltNormalMap,
      normalScale: new THREE.Vector2(0.74, 0.74),
      roughnessMap: device.isMobilePhone ? undefined : textures.asphaltRoughnessMap,
      roughness: 0.76,
      metalness: 0.07,
      envMapIntensity: 1.05,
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

  // 3. Raised 3D Sawtooth Apex Curbs + Dark Asphalt Runoff Aprons + Raked Gravel Traps
  const leftCurbMask = new Array<boolean>(n).fill(false);
  const rightCurbMask = new Array<boolean>(n).fill(false);
  const leftGravelMask = new Array<boolean>(n).fill(false);
  const rightGravelMask = new Array<boolean>(n).fill(false);
  const leftAsphaltRunoffMask = new Array<boolean>(n).fill(false);
  const rightAsphaltRunoffMask = new Array<boolean>(n).fill(false);

  const curbThresh = 0.0036;
  const runoffThresh = 0.0028;
  const gravelThresh = 0.0056;
  for (let i = 0; i < n; i++) {
    const k = samples[i].curvature;
    if (k > curbThresh) leftCurbMask[i] = true;
    else if (k < -curbThresh) rightCurbMask[i] = true;

    if (k > gravelThresh) {
      rightGravelMask[i] = true;
    } else if (k < -gravelThresh) {
      leftGravelMask[i] = true;
    } else if (k > runoffThresh) {
      rightAsphaltRunoffMask[i] = true;
    } else if (k < -runoffThresh) {
      leftAsphaltRunoffMask[i] = true;
    }
  }

  const leftCurbFinal = dilate(leftCurbMask, 2);
  const rightCurbFinal = dilate(rightCurbMask, 2);
  const leftGravelFinal = dilate(leftGravelMask, 3);
  const rightGravelFinal = dilate(rightGravelMask, 3);
  const leftAsphaltRunoffFinal = dilate(leftAsphaltRunoffMask, 2).map((v, i) => v && !leftGravelFinal[i]);
  const rightAsphaltRunoffFinal = dilate(rightAsphaltRunoffMask, 2).map((v, i) => v && !rightGravelFinal[i]);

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

  // Dark Asphalt High-Grip Runoff Aprons + Coarse Raked Gravel Traps outside corners
  const usePaintedOnly = profile.biome === 'desert' || profile.biome === 'street';
  const paintedRunoffMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.paintedRunoffMap,
      roughness: 0.72,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  const gravelTrapMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: usePaintedOnly ? textures.paintedRunoffMap : textures.gravelMap,
      roughness: usePaintedOnly ? 0.72 : 0.96,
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
  const leftGravelMesh = new THREE.Mesh(leftGravelGeo, gravelTrapMat);
  const rightGravelMesh = new THREE.Mesh(rightGravelGeo, gravelTrapMat);
  leftGravelMesh.receiveShadow = true;
  rightGravelMesh.receiveShadow = true;
  group.add(leftGravelMesh, rightGravelMesh);

  const leftAsphaltRunoffGeo = trackGeo(
    buildRibbonGeometry(
      samples,
      -RUNOFF_HALF_WIDTH + 0.35,
      -TRACK_HALF_WIDTH - 1.15,
      0.0,
      gravelRepeat,
      leftAsphaltRunoffFinal
    )
  );
  const rightAsphaltRunoffGeo = trackGeo(
    buildRibbonGeometry(
      samples,
      TRACK_HALF_WIDTH + 1.15,
      RUNOFF_HALF_WIDTH - 0.35,
      0.0,
      gravelRepeat,
      rightAsphaltRunoffFinal
    )
  );
  const leftAsphaltRunoff = new THREE.Mesh(leftAsphaltRunoffGeo, paintedRunoffMat);
  const rightAsphaltRunoff = new THREE.Mesh(rightAsphaltRunoffGeo, paintedRunoffMat);
  leftAsphaltRunoff.receiveShadow = true;
  rightAsphaltRunoff.receiveShadow = true;
  group.add(leftAsphaltRunoff, rightAsphaltRunoff);

  // 4. Galvanized Steel Armco Barriers + Red/White Tecpro Impact Zones + Catch Fencing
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

  pool.resetMatrixScratch('fencePosts');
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

  // 5. Start/Finish Complex, 12 Staggered Grid Boxes, Main Grandstand, Pit Wall & Pit Complex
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

  // Overhead Start Gantry + 5 Start Lights
  const gantryMat = pool.getMaterial(
    'prop:gantry',
    () => new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.38, metalness: 0.72 })
  );
  const bannerMat = pool.getMaterial(
    'prop:banner',
    () => new THREE.MeshStandardMaterial({ map: textures.bannerMap, roughness: 0.55 })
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

  // Architectural Main Grandstand with Truss Columns, Concrete Steps, Canopy & Fascia
  if (isOffsetClearOfTrack(samples, 0, 23, 14)) {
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
    const armGeo = pool.getGeometry('prop:standTrussArm', () => new THREE.BoxGeometry(12.2, 0.28, 0.26));
    for (let cz = -33; cz <= 33; cz += 11) {
      const col = new THREE.Mesh(colGeo, gantryMat);
      col.position.set(-11.2, 5.3, cz);
      standGroup.add(col);
      const arm = new THREE.Mesh(armGeo, gantryMat);
      arm.position.set(-6.0, 10.4, cz);
      arm.rotation.z = -0.13;
      standGroup.add(arm);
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

    const fasciaGeo = pool.getGeometry('prop:mainStandFascia', () => new THREE.BoxGeometry(0.28, 0.9, 76));
    const fascia = new THREE.Mesh(fasciaGeo, bannerMat);
    fascia.position.set(0.45, 9.7, 0);
    standGroup.add(fascia);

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
  if (isOffsetClearOfTrack(samples, 0, -23, 14)) {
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

    const pitWallGeo = pool.getGeometry('prop:pitWall', () => new THREE.BoxGeometry(0.45, 1.15, 94));
    const pitWall = new THREE.Mesh(pitWallGeo, bannerMat);
    pitWall.position.set(10.6, 0.57, -6);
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

  // 5b. Multi-Tier Modern Street-Circuit Skyline Towers (grounded on sculpted terrain)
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
        const dist = 28 + bRng(i * 3 + (side > 0 ? 1 : 2)) * 52;
        const bx = s.position.x + s.right.x * side * dist;
        const bz = s.position.z + s.right.z * side * dist;
        if (Math.hypot(bx - sf.position.x, bz - sf.position.z) < 58) continue;
        if (terrain.sampleTrackDistance(bx, bz) < 24) continue;

        const groundY = terrain.sampleHeight(bx, bz) - 1.5;
        if (profile.hasWater && groundY < track.minElevationM - 1.0) continue;

        const w = 13 + bRng(i + 11) * 16;
        const d = 13 + bRng(i + 19) * 16;
        const h = 24 + bRng(i + 37) * 68;
        const baseYaw = Math.atan2(s.tangent.x, s.tangent.z);
        const podH = 6.5 + bRng(i + 7) * 4.5;

        bDummy.position.set(bx, groundY + podH * 0.5, bz);
        bDummy.rotation.set(0, baseYaw, 0);
        bDummy.scale.set(w * 1.18, podH, d * 1.18);
        bDummy.updateMatrix();
        pool.pushMatrixScratch('cityPodium', bDummy.matrix);

        bDummy.position.set(bx, groundY + h * 0.5, bz);
        bDummy.scale.set(w, h, d);
        bDummy.updateMatrix();
        pool.pushMatrixScratch('citySkyline', bDummy.matrix);
        cityShades.push(0.76 + bRng(i + 53) * 0.24);

        const crownH = 3.5 + bRng(i + 61) * 6.0;
        bDummy.position.set(bx, groundY + h + crownH * 0.5, bz);
        bDummy.scale.set(w * 0.7, crownH, d * 0.7);
        bDummy.updateMatrix();
        pool.pushMatrixScratch('cityCrown', bDummy.matrix);

        bDummy.position.set(bx, groundY + h + crownH + 0.35, bz);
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

  // 5d. Coastal Harbor Yachts (on oceanic/bay waterfront venues)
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
    const waterY = track.minElevationM - 1.25;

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

  // 6. Varied Multi-Layered Procedural Foliage & Authentic Grand Prix Trackside Props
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

  const propsGroup = populateFoliageAndProps({
    track,
    profile,
    textures,
    pool,
    terrain,
    bridgeMask,
    leftTecproMask,
    rightTecproMask,
    leftBarrierMask,
    rightBarrierMask,
    trackHalfWidth: TRACK_HALF_WIDTH,
    runoffHalfWidth: RUNOFF_HALF_WIDTH,
    safeLateralOffset,
    isOffsetClearOfTrack,
    floodlightLampMaterial,
  });
  group.add(propsGroup);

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
    setAtmosphere: (horizonColor, sunDir, sunColor, nightFactor) => {
      terrain.updateAtmosphere(horizonColor, sunDir, sunColor, nightFactor);
      waterHorizonUniform.value.copy(horizonColor);
      waterSunDirUniform.value.copy(sunDir).normalize();
      waterSunColorUniform.value.copy(sunColor);
      waterNightUniform.value = nightFactor;
    },
    setWetMode: (wet: boolean) => {
      wetUniform.value = wet ? 1.0 : 0.0;
      terrain.setWetMode(wet);
      asphaltMat.roughness = wet ? 0.22 : 0.76;
      asphaltMat.metalness = wet ? 0.34 : 0.07;
      asphaltMat.envMapIntensity = wet ? 1.65 : 1.05;
      asphaltMat.color.setHex(wet ? 0x8f98a3 : 0xffffff);
      asphaltMat.needsUpdate = true;
    },
    updateTime: (timeSec: number) => {
      waterTimeUniform.value = timeSec;
    },
    setStartLights: (litCount: number) => {
      for (let i = 0; i < startLightMaterials.length; i++) {
        startLightMaterials[i].emissiveIntensity = i < litCount ? 3.8 : 0.0;
      }
    },
    dispose: () => {
      terrain.dispose();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      pool.releaseActiveAssets();
      if (!externalPool) {
        pool.dispose();
      }
    },
  };
}

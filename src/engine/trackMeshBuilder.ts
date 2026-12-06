import * as THREE from 'three';
import { resolveRaceSignals } from '../domain/raceSignals';
import { ensureTrackDesign, TrackDesignData } from '../track/TrackDesign';
import { RaceFlagState, TrackData, WeatherMode } from '../types/racing';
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
  setTrackDebugVisible: (visible: boolean) => void;
  setRaceSignals?: (flagState: RaceFlagState, weather: WeatherMode, drsActive: boolean, timeSec?: number) => void;
  updateTime?: (timeSec: number, cameraPos?: THREE.Vector3) => void;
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
  offsetLeft: number | ((idx: number) => number),
  offsetRight: number | ((idx: number) => number),
  yOffset: number | ((idx: number) => number),
  uRepeatAlongLength: number,
  mask?: boolean[],
  clampInner = true,
  yOuterDelta: number | ((idx: number) => number) = 0,
  design?: TrackDesignData
): THREE.BufferGeometry {
  const n = samples.length;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const surfAttr: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const idx = i % n;
    const s = samples[idx];
    const baseL = typeof offsetLeft === 'function' ? offsetLeft(idx) : offsetLeft;
    const baseR = typeof offsetRight === 'function' ? offsetRight(idx) : offsetRight;
    const effL = clampInner ? safeLateralOffset(baseL, s.curvature, 0.8) : baseL;
    const effR = clampInner ? safeLateralOffset(baseR, s.curvature, 0.8) : baseR;
    const yBase = typeof yOffset === 'function' ? yOffset(idx) : yOffset;
    const yOut = typeof yOuterDelta === 'function' ? yOuterDelta(idx) : yOuterDelta;
    const leftDelta = Math.abs(baseL) > Math.abs(baseR) ? yOut : 0;
    const rightDelta = Math.abs(baseR) > Math.abs(baseL) ? yOut : 0;

    _tmpPL.copy(s.position).addScaledVector(s.right, effL);
    _tmpPR.copy(s.position).addScaledVector(s.right, effR);
    _tmpPL.y += yBase + leftDelta;
    _tmpPR.y += yBase + rightDelta;

    positions.push(_tmpPL.x, _tmpPL.y, _tmpPL.z);
    positions.push(_tmpPR.x, _tmpPR.y, _tmpPR.z);

    normals.push(s.normal.x, s.normal.y, s.normal.z);
    normals.push(s.normal.x, s.normal.y, s.normal.z);

    const v = (i / n) * uRepeatAlongLength;
    uvs.push(0, v);
    uvs.push(1, v);

    if (design) {
      const ds = design.samples[idx];
      const normGroove = Math.max(0, Math.min(1, (ds.racingLineLatM + ds.halfWidthLeftM) / Math.max(4, ds.halfWidthLeftM + ds.halfWidthRightM)));
      surfAttr.push(ds.rubberLevel, ds.patchMask, normGroove);
      surfAttr.push(ds.rubberLevel, ds.patchMask, normGroove);
    }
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
  if (design && surfAttr.length > 0) {
    geo.setAttribute('aTrackSurf', new THREE.Float32BufferAttribute(surfAttr, 3));
  }
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildProfiledCurbGeometry(
  samples: TrackData['samples'],
  designSamples: TrackDesignData['samples'],
  side: 'left' | 'right',
  uRepeatAlongLength: number,
  mask: boolean[]
): THREE.BufferGeometry {
  const n = samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const dir = side === 'left' ? -1 : 1;

  for (let i = 0; i <= n; i++) {
    const idx = i % n;
    const s = samples[idx];
    const ds = designSamples[idx];
    const hw = side === 'left' ? ds.halfWidthLeftM : ds.halfWidthRightM;
    const cw = Math.max(0.55, side === 'left' ? ds.curbLeftWidthM : ds.curbRightWidthM);
    const ch = Math.max(0.032, side === 'left' ? ds.curbLeftHeightM : ds.curbRightHeightM);
    const innerBase = dir * (hw - 0.16);

    const o0 = safeLateralOffset(innerBase, s.curvature, 0.75);
    const o1 = safeLateralOffset(innerBase + dir * (cw * 0.24), s.curvature, 0.75);
    const o2 = safeLateralOffset(innerBase + dir * (cw * 0.78), s.curvature, 0.75);
    const o3 = safeLateralOffset(innerBase + dir * cw, s.curvature, 0.75);

    const y0 = 0.016;
    const y1 = 0.024 + ch;
    const y2 = 0.024 + ch * 0.94;
    const y3 = -0.018;

    const ring =
      side === 'left'
        ? [
            { off: o3, dy: y3, u: 1.0 },
            { off: o2, dy: y2, u: 0.78 },
            { off: o1, dy: y1, u: 0.24 },
            { off: o0, dy: y0, u: 0.0 },
          ]
        : [
            { off: o0, dy: y0, u: 0.0 },
            { off: o1, dy: y1, u: 0.24 },
            { off: o2, dy: y2, u: 0.78 },
            { off: o3, dy: y3, u: 1.0 },
          ];

    const v = (i / n) * uRepeatAlongLength;
    for (let k = 0; k < 4; k++) {
      const pt = ring[k];
      _tmpPL.copy(s.position).addScaledVector(s.right, pt.off);
      positions.push(_tmpPL.x, _tmpPL.y + pt.dy, _tmpPL.z);
      uvs.push(pt.u, v);
    }
  }

  for (let i = 0; i < n; i++) {
    if (!mask[i] || !mask[(i + 1) % n]) continue;
    const row0 = i * 4;
    const row1 = (i + 1) * 4;
    for (let k = 0; k < 3; k++) {
      const a = row0 + k;
      const b = row0 + k + 1;
      const c = row1 + k;
      const d = row1 + k + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildWallStripGeometry(
  samples: TrackData['samples'],
  lateralOffset: number | ((idx: number) => number),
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
  let vertCount = 0;

  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue;
    const s0 = samples[i];
    const nextIdx = (i + 1) % n;
    const s1 = samples[nextIdx];

    const rawOff0 = typeof lateralOffset === 'function' ? lateralOffset(i) : lateralOffset;
    const rawOff1 = typeof lateralOffset === 'function' ? lateralOffset(nextIdx) : lateralOffset;
    const off0 = safeLateralOffset(rawOff0, s0.curvature, 3.0);
    const off1 = safeLateralOffset(rawOff1, s1.curvature, 3.0);

    const innerSign = rawOff0 > 0 ? -halfT : halfT;
    const outerSign = rawOff0 > 0 ? halfT : -halfT;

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

function buildTrackDebugOverlay(
  track: TrackData,
  design: TrackDesignData,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T
): THREE.Group {
  const dbgGroup = new THREE.Group();
  dbgGroup.visible = false;
  const samples = track.samples;
  const n = samples.length;
  const dsArr = design.samples;

  // 1. Legal white boundary ribbons & center/racing lines
  const makeLine = (
    calcPt: (i: number, out: THREE.Vector3) => void,
    colorHex: number,
    yLift: number
  ) => {
    const pts: number[] = [];
    const tmp = new THREE.Vector3();
    for (let i = 0; i <= n; i += 2) {
      calcPt(i % n, tmp);
      pts.push(tmp.x, tmp.y + yLift, tmp.z);
    }
    const geo = trackGeo(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const mat = trackMat(new THREE.LineBasicMaterial({ color: colorHex, depthTest: true }));
    return new THREE.Line(geo, mat);
  };

  dbgGroup.add(
    makeLine((i, o) => o.copy(samples[i].position), 0xe2e8f0, 0.24),
    makeLine(
      (i, o) => o.copy(samples[i].position).addScaledVector(samples[i].right, -dsArr[i].legalLeftM),
      0xfacc15,
      0.26
    ),
    makeLine(
      (i, o) => o.copy(samples[i].position).addScaledVector(samples[i].right, dsArr[i].legalRightM),
      0xfacc15,
      0.26
    ),
    makeLine(
      (i, o) => o.copy(samples[i].position).addScaledVector(samples[i].right, dsArr[i].racingLineLatM),
      0x22c55e,
      0.28
    )
  );

  // 2. Corner Phase colored strip (straight = slate, entry = amber, apex = rose, exit = cyan)
  const phasePos: number[] = [];
  const phaseCol: number[] = [];
  const col = new THREE.Color();
  for (let i = 0; i < n; i += 2) {
    const sp = samples[i];
    const spNext = samples[(i + 2) % n];
    const ds = dsArr[i];
    if (ds.cornerPhase === 'apex') col.setHex(0xf43f5e);
    else if (ds.cornerPhase === 'entry') col.setHex(0xf59e0b);
    else if (ds.cornerPhase === 'exit') col.setHex(0x06b6d4);
    else col.setHex(0x64748b);

    phasePos.push(sp.position.x, sp.position.y + 0.34, sp.position.z);
    phasePos.push(spNext.position.x, spNext.position.y + 0.34, spNext.position.z);
    phaseCol.push(col.r, col.g, col.b, col.r, col.g, col.b);
  }
  const phaseGeo = trackGeo(new THREE.BufferGeometry());
  phaseGeo.setAttribute('position', new THREE.Float32BufferAttribute(phasePos, 3));
  phaseGeo.setAttribute('color', new THREE.Float32BufferAttribute(phaseCol, 3));
  const phaseMat = trackMat(new THREE.LineBasicMaterial({ vertexColors: true }));
  dbgGroup.add(new THREE.LineSegments(phaseGeo, phaseMat));

  // 3. Pit path debug line
  if (design.pitPath.length >= 2) {
    const pitPts: THREE.Vector3[] = [];
    for (const node of design.pitPath) {
      const idx = Math.floor((((node.sRatio % 1) + 1) % 1) * n) % n;
      const sp = samples[idx];
      pitPts.push(
        new THREE.Vector3()
          .copy(sp.position)
          .addScaledVector(sp.right, node.lateralOffsetM)
          .add(new THREE.Vector3(0, 0.38, 0))
      );
    }
    const pitCurve = new THREE.CatmullRomCurve3(pitPts, false, 'centripetal', 0.4);
    const pitGeo = trackGeo(new THREE.BufferGeometry().setFromPoints(pitCurve.getPoints(48)));
    const pitMat = trackMat(new THREE.LineBasicMaterial({ color: 0xf97316 }));
    dbgGroup.add(new THREE.Line(pitGeo, pitMat));
  }

  return dbgGroup;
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
  const design = ensureTrackDesign(track);
  const designSamples = design.samples;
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

      shader.uniforms.uIsMobile = { value: device.isMobileOrTablet ? 1.0 : 0.0 };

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
uniform float uIsMobile;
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
  if (uIsMobile > 0.5) {
    return w1 + w2;
  }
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
  float epsW = uIsMobile > 0.5 ? 0.55 : 0.35;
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
  float epsF = uIsMobile > 0.5 ? 0.55 : 0.35;
  float hFC = waterWaveHeight(vWaterWPos.xz, uTime);
  float hFX = waterWaveHeight(vWaterWPos.xz + vec2(epsF, 0.0), uTime);
  float hFZ = waterWaveHeight(vWaterWPos.xz + vec2(0.0, epsF), uTime);
  vec3 wSurfN = normalize(vec3((hFC - hFX) * 0.24 / epsF, 1.0, (hFC - hFZ) * 0.24 / epsF));
  float fresnel = pow(1.0 - max(dot(viewDirW, wSurfN), 0.0), 4.2);
  vec3 reflSky = mix(uHorizonColor * 0.72, uHorizonColor * 1.05, fresnel);
  vec3 sunDirN = normalize(uSunDir);
  vec3 halfV = normalize(sunDirN + viewDirW);
  float sunSpec = pow(max(dot(wSurfN, halfV), 0.0), uIsMobile > 0.5 ? 90.0 : 190.0) * (1.0 - uNightFactor * 0.75);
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

  // 1b. Continuous Verge Apron Skirt driven directly by TrackDesign per-sample widths
  const vergeRepeat = track.totalLength / 10;
  const leftVergeGeo = trackGeo(
    buildRibbonGeometry(
      samples,
      (i) => -(designSamples[i].halfWidthLeftM + designSamples[i].runoffLeftWidthM + 4.2),
      (i) => -(designSamples[i].halfWidthLeftM - 0.15),
      -0.024,
      vergeRepeat,
      undefined,
      true,
      -0.44
    )
  );
  const rightVergeGeo = trackGeo(
    buildRibbonGeometry(
      samples,
      (i) => designSamples[i].halfWidthRightM - 0.15,
      (i) => designSamples[i].halfWidthRightM + designSamples[i].runoffRightWidthM + 4.2,
      -0.024,
      vergeRepeat,
      undefined,
      true,
      -0.44
    )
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

  // 2. TrackDesign Asphalt Ribbon (variable halfWidthLeftM/halfWidthRightM, rubber groove & patch variation)
  const vRepeatAsphalt = track.totalLength / 14;
  const asphaltGeo = trackGeo(
    buildRibbonGeometry(
      samples,
      (i) => -designSamples[i].halfWidthLeftM,
      (i) => designSamples[i].halfWidthRightM,
      0.02,
      vRepeatAsphalt,
      undefined,
      false,
      0,
      design
    )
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
attribute vec3 aTrackSurf;
varying vec2 vTrackUv;
varying vec3 vTrackWPos;
varying vec3 vTrackSurf;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vTrackUv = uv;
vTrackSurf = aTrackSurf;
vTrackWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uWetness;
varying vec2 vTrackUv;
varying vec3 vTrackWPos;
varying vec3 vTrackSurf;
float puddleNoise(vec2 p) {
  return sin(p.x * 0.28 + sin(p.y * 0.17)) * 0.5 + cos(p.y * 0.21 - p.x * 0.19) * 0.5;
}
float microAggregate(vec2 p) {
  return fract(sin(dot(floor(p * 12.0), vec2(127.1, 311.7))) * 43758.5453);
}`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float grooveDist = abs(vTrackUv.x - vTrackSurf.z);
float grooveBand = 1.0 - smoothstep(0.055, 0.26, grooveDist);
float rubberDarken = grooveBand * vTrackSurf.x * 0.25;
float seam = smoothstep(0.96, 1.0, abs(sin(vTrackUv.x * 6.28318 * 1.5 + sin(vTrackWPos.x * 0.04) * 0.35))) * 0.065;
float patchShift = (vTrackSurf.y - 0.5) * 0.11;
float grain = (microAggregate(vTrackWPos.xz) - 0.5) * 0.04;
float edgeMarbles = smoothstep(0.38, 0.49, abs(vTrackUv.x - 0.5)) * 0.075;
diffuseColor.rgb *= (1.0 - rubberDarken - seam - edgeMarbles + patchShift + grain);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
float groovePolDist = abs(vTrackUv.x - vTrackSurf.z);
float rubberPolish = (1.0 - smoothstep(0.055, 0.24, groovePolDist)) * vTrackSurf.x * 0.15;
roughnessFactor = clamp(roughnessFactor - rubberPolish, 0.24, 0.96);
if (uWetness > 0.01) {
  float dryGroove = 1.0 - smoothstep(0.07, 0.24, groovePolDist);
  float nPuddle = puddleNoise(vTrackWPos.xz * 0.65);
  float puddle = smoothstep(-0.18, 0.52, nPuddle + (1.0 - dryGroove) * 0.32);
  roughnessFactor = mix(roughnessFactor, mix(0.04, 0.24, dryGroove * 0.72), puddle * uWetness * 0.92);
}`
      );
  };
  const asphaltMesh = new THREE.Mesh(asphaltGeo, asphaltMat);
  asphaltMesh.receiveShadow = true;
  group.add(asphaltMesh);

  // 3. TrackDesign Authored Curbs (positive_apex, negative_exit, bevelled, combo, painted, sausage) & Runoffs
  const leftCurbMask = new Array<boolean>(n).fill(false);
  const rightCurbMask = new Array<boolean>(n).fill(false);
  const leftGravelMask = new Array<boolean>(n).fill(false);
  const rightGravelMask = new Array<boolean>(n).fill(false);
  const leftAsphaltRunoffMask = new Array<boolean>(n).fill(false);
  const rightAsphaltRunoffMask = new Array<boolean>(n).fill(false);

  for (let i = 0; i < n; i++) {
    const d = designSamples[i];
    leftCurbMask[i] = d.curbLeftType !== 'none';
    rightCurbMask[i] = d.curbRightType !== 'none';

    if (d.runoffLeftType === 'gravel') leftGravelMask[i] = true;
    else if (d.runoffLeftType === 'asphalt' || d.runoffLeftType === 'street_apron') leftAsphaltRunoffMask[i] = true;

    if (d.runoffRightType === 'gravel') rightGravelMask[i] = true;
    else if (d.runoffRightType === 'asphalt' || d.runoffRightType === 'street_apron') rightAsphaltRunoffMask[i] = true;
  }

  const leftCurbFinal = dilate(leftCurbMask, 1);
  const rightCurbFinal = dilate(rightCurbMask, 1);
  const leftGravelFinal = dilate(leftGravelMask, 2);
  const rightGravelFinal = dilate(rightGravelMask, 2);
  const leftAsphaltRunoffFinal = dilate(leftAsphaltRunoffMask, 1).map((v, i) => v && !leftGravelFinal[i]);
  const rightAsphaltRunoffFinal = dilate(rightAsphaltRunoffMask, 1).map((v, i) => v && !rightGravelFinal[i]);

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
    buildProfiledCurbGeometry(samples, designSamples, 'left', curbRepeat, leftCurbFinal)
  );
  const rightCurbGeo = trackGeo(
    buildProfiledCurbGeometry(samples, designSamples, 'right', curbRepeat, rightCurbFinal)
  );
  const leftCurbMesh = new THREE.Mesh(leftCurbGeo, curbMat);
  const rightCurbMesh = new THREE.Mesh(rightCurbGeo, curbMat);
  leftCurbMesh.receiveShadow = true;
  rightCurbMesh.receiveShadow = true;
  group.add(leftCurbMesh, rightCurbMesh);

  // Outer green Astroturf exit aprons on permanent circuits
  if (design.venueType !== 'street_circuit' && profile.biome !== 'desert') {
    const leftAstroMask = designSamples.map(
      (d, idx) => leftCurbFinal[idx] && (d.curbLeftType === 'negative_exit' || d.curbLeftType === 'bevelled' || d.curbLeftType === 'combo')
    );
    const rightAstroMask = designSamples.map(
      (d, idx) => rightCurbFinal[idx] && (d.curbRightType === 'negative_exit' || d.curbRightType === 'bevelled' || d.curbRightType === 'combo')
    );
    const astroMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x166534,
        roughness: 0.9,
        metalness: 0.02,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    const leftAstroGeo = trackGeo(
      buildRibbonGeometry(
        samples,
        (i) => -(designSamples[i].halfWidthLeftM + designSamples[i].curbLeftWidthM + 1.15),
        (i) => -(designSamples[i].halfWidthLeftM + designSamples[i].curbLeftWidthM - 0.05),
        0.008,
        track.totalLength / 6,
        leftAstroMask
      )
    );
    const rightAstroGeo = trackGeo(
      buildRibbonGeometry(
        samples,
        (i) => designSamples[i].halfWidthRightM + designSamples[i].curbRightWidthM - 0.05,
        (i) => designSamples[i].halfWidthRightM + designSamples[i].curbRightWidthM + 1.15,
        0.008,
        track.totalLength / 6,
        rightAstroMask
      )
    );
    const leftAstro = new THREE.Mesh(leftAstroGeo, astroMat);
    const rightAstro = new THREE.Mesh(rightAstroGeo, astroMat);
    leftAstro.receiveShadow = true;
    rightAstro.receiveShadow = true;
    group.add(leftAstro, rightAstro);
  }

  // Instanced 3D FIA Orange Sausage Kerbs where authored/detected curbType === 'sausage'
  pool.resetMatrixScratch('sausageKerbs');
  const sDummy = new THREE.Object3D();
  const sausageStep = Math.max(1, Math.round(3.4 / segLen));
  for (let i = 0; i < n; i += sausageStep) {
    const d = designSamples[i];
    const s = samples[i];
    const yaw = Math.atan2(s.tangent.x, s.tangent.z);
    if (d.curbLeftType === 'sausage') {
      const off = safeLateralOffset(-(d.halfWidthLeftM + d.curbLeftWidthM * 0.56), s.curvature, 0.8);
      sDummy.position.set(s.position.x + s.right.x * off, s.position.y + 0.065, s.position.z + s.right.z * off);
      sDummy.rotation.set(0, yaw, 0);
      sDummy.scale.set(1, 1, 1);
      sDummy.updateMatrix();
      pool.pushMatrixScratch('sausageKerbs', sDummy.matrix);
    }
    if (d.curbRightType === 'sausage') {
      const off = safeLateralOffset(d.halfWidthRightM + d.curbRightWidthM * 0.56, s.curvature, 0.8);
      sDummy.position.set(s.position.x + s.right.x * off, s.position.y + 0.065, s.position.z + s.right.z * off);
      sDummy.rotation.set(0, yaw, 0);
      sDummy.scale.set(1, 1, 1);
      sDummy.updateMatrix();
      pool.pushMatrixScratch('sausageKerbs', sDummy.matrix);
    }
  }
  const sausageScratch = pool.getMatrixScratch('sausageKerbs');
  if (sausageScratch.count > 0) {
    const sausageGeo = pool.getGeometry('prop:sausageKerbZ', () => {
      const g = new THREE.CapsuleGeometry(0.11, 1.35, 4, 8);
      g.rotateX(Math.PI / 2);
      return g;
    });
    const sausageMat = pool.getMaterial(
      'prop:sausageKerb',
      () => new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.42, metalness: 0.08 })
    );
    const sausages = pool.acquireInstancedMesh('im:sausageKerbs', sausageGeo, sausageMat, sausageScratch.count);
    for (let idx = 0; idx < sausageScratch.count; idx++) {
      sausages.setMatrixAt(idx, sausageScratch.list[idx]);
    }
    sausages.instanceMatrix.needsUpdate = true;
    sausages.computeBoundingSphere();
    group.add(sausages);
  }

  // Dark Asphalt High-Grip Runoff Aprons + Coarse Raked Gravel Traps driven by TrackDesign
  const usePaintedOnly = profile.biome === 'desert' || profile.biome === 'street' || design.venueType === 'street_circuit';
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
      (i) => -(designSamples[i].halfWidthLeftM + designSamples[i].curbLeftWidthM + designSamples[i].runoffLeftWidthM),
      (i) => -(designSamples[i].halfWidthLeftM + designSamples[i].curbLeftWidthM),
      0.0,
      gravelRepeat,
      leftGravelFinal
    )
  );
  const rightGravelGeo = trackGeo(
    buildRibbonGeometry(
      samples,
      (i) => designSamples[i].halfWidthRightM + designSamples[i].curbRightWidthM,
      (i) => designSamples[i].halfWidthRightM + designSamples[i].curbRightWidthM + designSamples[i].runoffRightWidthM,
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
      (i) => -(designSamples[i].halfWidthLeftM + designSamples[i].curbLeftWidthM + designSamples[i].runoffLeftWidthM),
      (i) => -(designSamples[i].halfWidthLeftM + designSamples[i].curbLeftWidthM),
      0.0,
      gravelRepeat,
      leftAsphaltRunoffFinal
    )
  );
  const rightAsphaltRunoffGeo = trackGeo(
    buildRibbonGeometry(
      samples,
      (i) => designSamples[i].halfWidthRightM + designSamples[i].curbRightWidthM,
      (i) => designSamples[i].halfWidthRightM + designSamples[i].curbRightWidthM + designSamples[i].runoffRightWidthM,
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

  // 4. Armco Barriers + TecPro Impact Zones + Street Concrete Walls driven by TrackDesign offsets
  const leftBarrierMask = new Array<boolean>(n);
  const rightBarrierMask = new Array<boolean>(n);
  const leftTecproMask = new Array<boolean>(n);
  const rightTecproMask = new Array<boolean>(n);

  for (let i = 0; i < n; i++) {
    const d = designSamples[i];
    const clearL = isOffsetClearOfTrack(samples, i, -d.barrierLeftOffsetM, d.halfWidthLeftM + 2.8);
    const clearR = isOffsetClearOfTrack(samples, i, d.barrierRightOffsetM, d.halfWidthRightM + 2.8);
    leftBarrierMask[i] = clearL && d.barrierLeftType !== 'tecpro';
    rightBarrierMask[i] = clearR && d.barrierRightType !== 'tecpro';
    leftTecproMask[i] = clearL && d.barrierLeftType === 'tecpro';
    rightTecproMask[i] = clearR && d.barrierRightType === 'tecpro';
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
    buildWallStripGeometry(samples, (i) => -designSamples[i].barrierLeftOffsetM, 1.05, 0.34, leftBarrierMask, barrierRepeat)
  );
  const rightBarrierGeo = trackGeo(
    buildWallStripGeometry(samples, (i) => designSamples[i].barrierRightOffsetM, 1.05, 0.34, rightBarrierMask, barrierRepeat)
  );
  const leftTecproGeo = trackGeo(
    buildWallStripGeometry(samples, (i) => -designSamples[i].barrierLeftOffsetM, 1.25, 0.72, leftTecproMask, barrierRepeat)
  );
  const rightTecproGeo = trackGeo(
    buildWallStripGeometry(samples, (i) => designSamples[i].barrierRightOffsetM, 1.25, 0.72, rightTecproMask, barrierRepeat)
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
    buildWallStripGeometry(samples, (i) => -(designSamples[i].barrierLeftOffsetM + 0.12), 2.25, 0.04, leftFenceMask, fenceRepeat, 1.08)
  );
  const rightFenceGeo = trackGeo(
    buildWallStripGeometry(samples, (i) => designSamples[i].barrierRightOffsetM + 0.12, 2.25, 0.04, rightFenceMask, fenceRepeat, 1.08)
  );
  const leftFenceMesh = new THREE.Mesh(leftFenceGeo, fenceMat);
  const rightFenceMesh = new THREE.Mesh(rightFenceGeo, fenceMat);
  group.add(leftFenceMesh, rightFenceMesh);

  // Monaco T9 Tunnel Landmark Canopy + Overhead Lights
  const tunnelCorner = design.corners.find((c) => c.id === 'T9_TUNNEL');
  if (tunnelCorner) {
    const tunnelMask = samples.map((sp) => sp.t >= tunnelCorner.startT && sp.t <= tunnelCorner.endT);
    const tunnelMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x334155,
        roughness: 0.72,
        metalness: 0.18,
        side: THREE.DoubleSide,
      })
    );
    const roofGeo = trackGeo(
      buildRibbonGeometry(
        samples,
        (i) => -(designSamples[i].halfWidthLeftM + 2.2),
        (i) => designSamples[i].halfWidthRightM + 2.2,
        4.6,
        track.totalLength / 10,
        tunnelMask,
        false
      )
    );
    const sideLGeo = trackGeo(
      buildWallStripGeometry(samples, (i) => -(designSamples[i].halfWidthLeftM + 2.1), 4.8, 0.65, tunnelMask, 16, 0)
    );
    const sideRGeo = trackGeo(
      buildWallStripGeometry(samples, (i) => designSamples[i].halfWidthRightM + 2.1, 4.8, 0.65, tunnelMask, 16, 0)
    );
    group.add(new THREE.Mesh(roofGeo, tunnelMat), new THREE.Mesh(sideLGeo, tunnelMat), new THREE.Mesh(sideRGeo, tunnelMat));
  }

  pool.resetMatrixScratch('fencePosts');
  const fPostDummy = new THREE.Object3D();
  const postStep = Math.max(4, Math.floor(n / 130));
  for (let i = 0; i < n; i += postStep) {
    const s = samples[i];
    const yaw = Math.atan2(s.tangent.x, s.tangent.z);
    for (const side of [-1, 1]) {
      const mask = side < 0 ? leftFenceMask : rightFenceMask;
      if (!mask[i]) continue;
      const d = designSamples[i];
      const bOff = side < 0 ? -d.barrierLeftOffsetM : d.barrierRightOffsetM;
      const off = safeLateralOffset(bOff + side * 0.15, s.curvature, 3.0);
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

  // 5. Start/Finish Complex, S1/S2/DRS Surface Strips, 12 Staggered Grid Boxes, Main Grandstand & Pit Complex
  const sf = samples[0];
  const sfDs = designSamples[0];
  const sfLeftW = sfDs.halfWidthLeftM;
  const sfRightW = sfDs.halfWidthRightM;
  const sfFullW = sfLeftW + sfRightW;
  const sfCenterOffX = (sfLeftW - sfRightW) * 0.5;
  const pitLocalSign = -design.pitSide; // world +right maps to sfGroup -X

  const sfGroup = new THREE.Group();
  sfGroup.position.copy(sf.position);
  sfGroup.rotation.y = Math.atan2(sf.tangent.x, sf.tangent.z);

  const sfWKey = Math.round(sfFullW * 10);
  const sfGeo = pool.getGeometry(`sf:strip:${sfWKey}`, () => {
    const g = new THREE.PlaneGeometry(Math.max(6, sfFullW - 0.5), 2.8);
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
  sfStrip.position.set(sfCenterOffX, 0.04, 0);
  sfStrip.receiveShadow = true;
  sfGroup.add(sfStrip);

  // S1 & S2 White Timing Strips + DRS Activation Painted Bars on Track Surface
  const timingStripMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.52,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );
  const drsLineMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x34d399,
      roughness: 0.48,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );
  for (const splitT of design.sectorSplitsT) {
    const idx = Math.floor((((splitT % 1) + 1) % 1) * n) % n;
    const sp = samples[idx];
    const ds = designSamples[idx];
    const width = ds.halfWidthLeftM + ds.halfWidthRightM - 0.4;
    const barGeo = trackGeo(new THREE.PlaneGeometry(width, 0.42));
    barGeo.rotateX(-Math.PI / 2);
    const bar = new THREE.Mesh(barGeo, timingStripMat);
    const centerShift = (ds.halfWidthRightM - ds.halfWidthLeftM) * 0.5;
    bar.position.copy(sp.position).addScaledVector(sp.right, centerShift);
    bar.position.y += 0.036;
    bar.rotation.y = Math.atan2(sp.tangent.x, sp.tangent.z);
    group.add(bar);
  }
  for (const anchor of design.anchors) {
    if (anchor.type !== 'drs_board') continue;
    const idx = Math.floor((((anchor.t % 1) + 1) % 1) * n) % n;
    const sp = samples[idx];
    const ds = designSamples[idx];
    const width = ds.halfWidthLeftM + ds.halfWidthRightM - 0.5;
    const drsBarGeo = trackGeo(new THREE.PlaneGeometry(width, 0.34));
    drsBarGeo.rotateX(-Math.PI / 2);
    const drsBar = new THREE.Mesh(drsBarGeo, drsLineMat);
    drsBar.position.copy(sp.position).addScaledVector(sp.right, (ds.halfWidthRightM - ds.halfWidthLeftM) * 0.5);
    drsBar.position.y += 0.035;
    drsBar.rotation.y = Math.atan2(sp.tangent.x, sp.tangent.z);
    group.add(drsBar);
  }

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
  leftPillar.position.set(-(sfRightW + 1.5), 3.2, 0);
  leftPillar.castShadow = true;
  const rightPillar = new THREE.Mesh(pillarGeo, gantryMat);
  rightPillar.position.set(sfLeftW + 1.5, 3.2, 0);
  rightPillar.castShadow = true;
  const beamGeo = pool.getGeometry(
    `prop:gantryBeam:${sfWKey}`,
    () => new THREE.BoxGeometry(sfFullW + 4.0, 0.72, 0.75)
  );
  const beam = new THREE.Mesh(beamGeo, gantryMat);
  beam.position.set(sfCenterOffX, 6.25, 0);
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
    `prop:gantryStrip:${sfWKey}`,
    () => new THREE.BoxGeometry(sfFullW + 3.6, 0.12, 0.79)
  );
  const gantryStrip = new THREE.Mesh(gantryStripGeo, gantryAccentMat);
  gantryStrip.position.set(sfCenterOffX, 6.62, 0);
  sfGroup.add(gantryStrip);

  const lightBoxGeo = pool.getGeometry('prop:lightBox', () => new THREE.BoxGeometry(4.5, 0.92, 0.38));
  const lightBox = new THREE.Mesh(lightBoxGeo, gantryMat);
  lightBox.position.set(sfCenterOffX, 5.32, 0);
  sfGroup.add(lightBox);

  const startLightMaterials = pool.getStartLightMaterials();
  const podGeo = pool.getGeometry('prop:startPod', () => {
    const g = new THREE.CylinderGeometry(0.21, 0.21, 0.42, 16);
    g.rotateX(Math.PI / 2);
    return g;
  });
  for (let i = 0; i < 5; i++) {
    const pod = new THREE.Mesh(podGeo, startLightMaterials[i]);
    pod.position.set(sfCenterOffX - 1.6 + i * 0.8, 5.32, 0.05);
    sfGroup.add(pod);
  }

  // Architectural Main Grandstand on opposite side of design.pitSide
  const standTrackSideLat = -design.pitSide * 23;
  if (isOffsetClearOfTrack(samples, 0, standTrackSideLat, 14)) {
    const standGroup = new THREE.Group();
    const standSideHalfW = design.pitSide < 0 ? sfRightW : sfLeftW;
    standGroup.position.set(-pitLocalSign * (standSideHalfW + 12.3), 0, -8);
    standGroup.rotation.y = pitLocalSign > 0 ? 0 : Math.PI;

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

  // Modern Pit Complex + Concrete Pit Wall + Pit Lane Markings + Race Control Tower (symmetric to design.pitSide)
  const midPitNodes = design.pitPath.filter((p) => Math.abs(p.lateralOffsetM) > 10.5);
  const pitCenterAbs =
    midPitNodes.length > 0
      ? midPitNodes.reduce((acc, p) => acc + Math.abs(p.lateralOffsetM), 0) / midPitNodes.length
      : 15.2;
  const pitSideHalfW = design.pitSide < 0 ? sfLeftW : sfRightW;
  const pitWallAbs = Math.max(pitSideHalfW + 3.1, pitCenterAbs - 4.4);

  if (isOffsetClearOfTrack(samples, 0, design.pitSide * (pitCenterAbs + 8), 14)) {
    const pitGeo = pool.getGeometry('prop:pitBldg', () => new THREE.BoxGeometry(11, 8.2, 86));
    const pitMat = pool.getMaterial(
      'prop:pitBldg',
      () => new THREE.MeshStandardMaterial({ map: textures.pitBuildingMap, roughness: 0.48, metalness: 0.25 })
    );
    const pitMesh = new THREE.Mesh(pitGeo, pitMat);
    pitMesh.position.set(pitLocalSign * (pitCenterAbs + 9.3), 4.1, -6);
    pitMesh.rotation.y = pitLocalSign < 0 ? Math.PI : 0;
    pitMesh.castShadow = !device.isMobileOrTablet;
    pitMesh.receiveShadow = true;
    sfGroup.add(pitMesh);

    const pitRoofGeo = pool.getGeometry('prop:pitRoof', () => new THREE.BoxGeometry(12.8, 0.4, 88));
    const pitRoofMat = pool.getMaterial(
      'prop:pitRoof',
      () => new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.45, roughness: 0.32 })
    );
    const pitRoof = new THREE.Mesh(pitRoofGeo, pitRoofMat);
    pitRoof.position.set(pitLocalSign * (pitCenterAbs + 9.0), 8.4, -6);
    pitRoof.castShadow = !device.isMobileOrTablet;
    sfGroup.add(pitRoof);

    const pitWallGeo = pool.getGeometry('prop:pitWall', () => new THREE.BoxGeometry(0.45, 1.15, 94));
    const pitWall = new THREE.Mesh(pitWallGeo, bannerMat);
    pitWall.position.set(pitLocalSign * pitWallAbs, 0.57, -6);
    sfGroup.add(pitWall);

    const podCanopyGeo = pool.getGeometry('prop:pitCanopy', () => new THREE.BoxGeometry(1.7, 0.16, 4.4));
    const podCanopies = pool.acquireInstancedMesh('im:podCanopies', podCanopyGeo, gantryMat, 5);
    const pitDummy = new THREE.Object3D();
    for (let idx = 0; idx < 5; idx++) {
      pitDummy.position.set(pitLocalSign * (pitWallAbs + 0.7), 2.55, -36 + idx * 15);
      pitDummy.updateMatrix();
      podCanopies.setMatrixAt(idx, pitDummy.matrix);
    }
    podCanopies.instanceMatrix.needsUpdate = true;
    podCanopies.computeBoundingSphere();
    sfGroup.add(podCanopies);

    const towerBaseGeo = pool.getGeometry('prop:towerBase', () => new THREE.BoxGeometry(5.5, 16.5, 5.5));
    const towerBase = new THREE.Mesh(towerBaseGeo, gantryMat);
    towerBase.position.set(pitLocalSign * (pitCenterAbs + 7.3), 8.25, 44);
    towerBase.castShadow = !device.isMobileOrTablet;
    const towerDeckGeo = pool.getGeometry('prop:towerDeck', () => new THREE.BoxGeometry(7.2, 3.0, 7.2));
    const towerGlassMat = pool.getMaterial(
      'prop:towerGlass',
      () => new THREE.MeshStandardMaterial({ color: 0x38bdf8, metalness: 0.78, roughness: 0.12, envMapIntensity: 1.5 })
    );
    const towerDeck = new THREE.Mesh(towerDeckGeo, towerGlassMat);
    towerDeck.position.set(pitLocalSign * (pitCenterAbs + 7.3), 17.6, 44);
    const towerCapGeo = pool.getGeometry('prop:towerCap', () => new THREE.BoxGeometry(8.0, 0.5, 8.0));
    const towerCap = new THREE.Mesh(towerCapGeo, pitRoofMat);
    towerCap.position.set(pitLocalSign * (pitCenterAbs + 7.3), 19.3, 44);
    sfGroup.add(towerBase, towerDeck, towerCap);

    if (design.pitPath.length < 4) {
      const pitLaneGeo = pool.getGeometry('prop:pitLane', () => {
        const g = new THREE.PlaneGeometry(8.4, 114);
        g.rotateX(-Math.PI / 2);
        return g;
      });
      const pitLaneMesh = new THREE.Mesh(pitLaneGeo, asphaltMat);
      pitLaneMesh.position.set(pitLocalSign * pitCenterAbs, 0.014, -6);
      pitLaneMesh.receiveShadow = true;
      sfGroup.add(pitLaneMesh);
    }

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
      pitDummy.position.set(pitLocalSign * (pitCenterAbs + 2.3), 0.032, -36 + idx * 12);
      pitDummy.updateMatrix();
      pitBoxMarks.setMatrixAt(idx, pitDummy.matrix);
    }
    pitBoxMarks.instanceMatrix.needsUpdate = true;
    pitBoxMarks.computeBoundingSphere();
    sfGroup.add(pitBoxMarks);
  }

  group.add(sfGroup);

  // 5b-pit. Real Parallel Pit-Lane Ribbon Built from TrackDesign Pit Path Spline
  if (design.pitPath.length >= 4) {
    const pitCenterPts: THREE.Vector3[] = [];
    const pitRights: THREE.Vector3[] = [];
    const pitWidths: number[] = [];
    const samplePt = (sRat: number, lat: number, outPos: THREE.Vector3, outRight: THREE.Vector3) => {
      const wrapT = ((sRat % 1) + 1) % 1;
      const f = wrapT * n;
      const i0 = Math.floor(f) % n;
      const i1 = (i0 + 1) % n;
      const a = f - Math.floor(f);
      const sp0 = samples[i0];
      const sp1 = samples[i1];
      outRight.copy(sp0.right).lerp(sp1.right, a).normalize();
      outPos.copy(sp0.position).lerp(sp1.position, a).addScaledVector(outRight, lat);
    };

    const segs = 36;
    const nodes = design.pitPath;
    for (let sIdx = 0; sIdx <= segs; sIdx++) {
      const u = sIdx / segs;
      // Piecewise-smooth interpolation across pitPath waypoints handling t wraparound cleanly
      const totalSpan = (() => {
        let sum = 0;
        for (let k = 0; k < nodes.length - 1; k++) {
          let dt = nodes[k + 1].sRatio - nodes[k].sRatio;
          if (dt < 0) dt += 1;
          sum += dt;
        }
        return Math.max(0.02, sum);
      })();
      let targetDist = u * totalSpan;
      let n0 = nodes[0];
      let n1 = nodes[1];
      let localAlpha = 0;
      for (let k = 0; k < nodes.length - 1; k++) {
        let dt = nodes[k + 1].sRatio - nodes[k].sRatio;
        if (dt < 0) dt += 1;
        if (targetDist <= dt || k === nodes.length - 2) {
          n0 = nodes[k];
          n1 = nodes[k + 1];
          localAlpha = dt > 1e-4 ? Math.min(1, Math.max(0, targetDist / dt)) : 0;
          break;
        }
        targetDist -= dt;
      }
      const smoothA = localAlpha * localAlpha * (3 - 2 * localAlpha);
      let dS = n1.sRatio - n0.sRatio;
      if (dS < 0) dS += 1;
      const curSRatio = n0.sRatio + dS * localAlpha;
      const curLat = n0.lateralOffsetM + (n1.lateralOffsetM - n0.lateralOffsetM) * smoothA;
      const curW = n0.widthM + (n1.widthM - n0.widthM) * smoothA;
      const pOut = new THREE.Vector3();
      const rOut = new THREE.Vector3();
      samplePt(curSRatio, curLat, pOut, rOut);
      pitCenterPts.push(pOut);
      pitRights.push(rOut);
      pitWidths.push(curW);
    }

    const pitPositions: number[] = [];
    const pitUvs: number[] = [];
    const pitIndices: number[] = [];
    for (let i = 0; i < pitCenterPts.length; i++) {
      const c = pitCenterPts[i];
      const r = pitRights[i];
      const hw = pitWidths[i] * 0.5;
      const lPtX = c.x - r.x * hw;
      const lPtZ = c.z - r.z * hw;
      const rPtX = c.x + r.x * hw;
      const rPtZ = c.z + r.z * hw;
      pitPositions.push(lPtX, c.y + 0.026, lPtZ, rPtX, c.y + 0.026, rPtZ);
      pitUvs.push(0, i * 0.6, 1, i * 0.6);
      if (i < pitCenterPts.length - 1) {
        const a = i * 2;
        const b = i * 2 + 1;
        const cIdx = (i + 1) * 2;
        const dIdx = (i + 1) * 2 + 1;
        pitIndices.push(a, b, cIdx, b, dIdx, cIdx);
      }
    }
    const pitSplineGeo = trackGeo(new THREE.BufferGeometry());
    pitSplineGeo.setAttribute('position', new THREE.Float32BufferAttribute(pitPositions, 3));
    pitSplineGeo.setAttribute('uv', new THREE.Float32BufferAttribute(pitUvs, 2));
    pitSplineGeo.setIndex(pitIndices);
    pitSplineGeo.computeVertexNormals();
    const pitSplineMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.asphaltMap,
        color: 0x3b424c,
        roughness: 0.72,
        metalness: 0.06,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    const pitSplineMesh = new THREE.Mesh(pitSplineGeo, pitSplineMat);
    pitSplineMesh.receiveShadow = true;
    group.add(pitSplineMesh);

    // Crisp white pit-lane boundary stripes & entry/exit amber blend bars
    const pitStripePositions: number[] = [];
    const pitStripeIndices: number[] = [];
    for (let i = 0; i < pitCenterPts.length; i++) {
      const c = pitCenterPts[i];
      const r = pitRights[i];
      const hw = pitWidths[i] * 0.5 - 0.12;
      const sideDir = design.pitSide < 0 ? 1 : -1; // track-facing edge of pit lane
      const bx = c.x + r.x * (sideDir * hw);
      const bz = c.z + r.z * (sideDir * hw);
      pitStripePositions.push(
        bx - r.x * 0.09, c.y + 0.034, bz - r.z * 0.09,
        bx + r.x * 0.09, c.y + 0.034, bz + r.z * 0.09
      );
      if (i < pitCenterPts.length - 1) {
        const a = i * 2;
        const b = i * 2 + 1;
        const cIdx = (i + 1) * 2;
        const dIdx = (i + 1) * 2 + 1;
        pitStripeIndices.push(a, b, cIdx, b, dIdx, cIdx);
      }
    }
    const pitStripeGeo = trackGeo(new THREE.BufferGeometry());
    pitStripeGeo.setAttribute('position', new THREE.Float32BufferAttribute(pitStripePositions, 3));
    pitStripeGeo.setIndex(pitStripeIndices);
    pitStripeGeo.computeVertexNormals();
    const pitStripeMesh = new THREE.Mesh(pitStripeGeo, timingStripMat);
    group.add(pitStripeMesh);
  }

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

  const propsHandle = populateFoliageAndProps({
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
  group.add(propsHandle.group);

  const debugOverlayGroup = buildTrackDebugOverlay(track, design, trackGeo, trackMat);
  group.add(debugOverlayGroup);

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
    setTrackDebugVisible: (visible: boolean) => {
      debugOverlayGroup.visible = visible;
    },
    setRaceSignals: (flagState: RaceFlagState, weather: WeatherMode, drsActive: boolean, timeSec = 0) => {
      const sig = resolveRaceSignals({ flagState, weather, drsActive, timeSec });
      propsHandle.updateSignals(sig.marshalHex, sig.marshalEmissive, sig.drsHex, sig.drsEmissive);
    },
    updateTime: (timeSec: number, cameraPos?: THREE.Vector3) => {
      waterTimeUniform.value = timeSec;
      propsHandle.updateLod(timeSec, cameraPos);
    },
    setStartLights: (litCount: number) => {
      for (let i = 0; i < startLightMaterials.length; i++) {
        startLightMaterials[i].emissiveIntensity = i < litCount ? 3.8 : 0.0;
      }
    },
    dispose: () => {
      propsHandle.dispose();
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

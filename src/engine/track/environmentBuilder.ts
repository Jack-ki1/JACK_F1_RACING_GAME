import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TrackData } from '../../types/racing';
import { ProceduralTexturePack } from '../proceduralTextures';
import { TerrainSystemHandle, VenueProfile } from '../terrainBuilder';
import { TrackAssetPool } from '../trackAssetPool';
import {
  buildRibbonGeometry,
  buildWallStripGeometry,
  fastCos,
  fastSin,
  RUNOFF_HALF_WIDTH,
  safeLateralOffset,
  TRACK_HALF_WIDTH,
} from './ribbonGeometry';

export interface WaterUniforms {
  time: { value: number };
  sunDir: { value: THREE.Vector3 };
  sunColor: { value: THREE.Color };
  horizonColor: { value: THREE.Color };
  nightFactor: { value: number };
}

function mergeNonIndexed(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const nonIdx = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  const merged = mergeGeometries(nonIdx);
  for (let i = 0; i < geos.length; i++) {
    if (nonIdx[i] !== geos[i]) nonIdx[i].dispose();
    geos[i].dispose();
  }
  merged.computeVertexNormals();
  return merged;
}

function commitInstancedScratch(
  pool: TrackAssetPool,
  group: THREE.Group,
  imKey: string,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  scratchKey: string,
  castShadow = false,
  receiveShadow = false
): THREE.InstancedMesh | null {
  const scratch = pool.getMatrixScratch(scratchKey);
  if (scratch.count === 0) return null;
  const im = pool.acquireInstancedMesh(imKey, geo, mat, scratch.count);
  im.name = imKey;
  im.castShadow = castShadow;
  im.receiveShadow = receiveShadow;
  for (let idx = 0; idx < scratch.count; idx++) im.setMatrixAt(idx, scratch.list[idx]);
  im.instanceMatrix.needsUpdate = true;
  im.computeBoundingSphere();
  group.add(im);
  return im;
}

export function addCoastalWaterPlane(params: {
  track: TrackData;
  profile: VenueProfile;
  deviceIsMobile: boolean;
  uniforms: WaterUniforms;
  group: THREE.Group;
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T;
  trackMat: <T extends THREE.Material>(m: T) => T;
}): void {
  const { track, profile, deviceIsMobile, uniforms, group, trackGeo, trackMat } = params;
  if (!profile.hasWater) return;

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
    shader.uniforms.uTime = uniforms.time;
    shader.uniforms.uSunDir = uniforms.sunDir;
    shader.uniforms.uSunColor = uniforms.sunColor;
    shader.uniforms.uHorizonColor = uniforms.horizonColor;
    shader.uniforms.uNightFactor = uniforms.nightFactor;
    shader.uniforms.uCaldera = { value: isCaldera ? 1.0 : 0.0 };
    shader.uniforms.uTrackCenter = { value: new THREE.Vector2(track.bounds.centerX, track.bounds.centerZ) };
    shader.uniforms.uTrackRadius = { value: Math.max(90, track.bounds.radius) };
    shader.uniforms.uIsMobile = { value: deviceIsMobile ? 1.0 : 0.0 };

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
  float shallowBand = 1.0 - smoothstep(0.62, 1.65, distFromCircuit);
  float surfZone = smoothstep(0.70, 0.96, shallowBand) * (1.0 - smoothstep(0.97, 1.0, shallowBand));
  float foamNoise = wNoise(vWaterWPos.xz * 0.42 + vec2(uTime * 0.18, -uTime * 0.12));
  float foam = surfZone * smoothstep(0.46, 0.82, foamNoise + 0.25 * sin(distFromCircuit * 42.0 - uTime * 1.9));
  vec3 deepTint = diffuseColor.rgb * vec3(0.48, 0.64, 0.82);
  vec3 shallowTint = diffuseColor.rgb * vec3(0.76, 1.18, 1.12);
  diffuseColor.rgb = mix(deepTint, shallowTint, shallowBand * 0.78);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.96, 0.99), foam * 0.52);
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
  vec3 reflSky = mix(uHorizonColor * 0.72, uHorizonColor * 1.08, fresnel);
  vec3 sunDirN = normalize(uSunDir);
  vec3 halfV = normalize(sunDirN + viewDirW);
  float sunSpec = pow(max(dot(wSurfN, halfV), 0.0), uIsMobile > 0.5 ? 90.0 : 210.0) * (1.0 - uNightFactor * 0.75);
  float harborBand = pow(1.0 - max(dot(viewDirW, wSurfN), 0.0), 2.4) * smoothstep(0.15, 0.85, uNightFactor);
  float harborCols = pow(max(0.0, sin(vWaterWPos.x * 0.18 + wSurfN.x * 7.0) * cos(vWaterWPos.z * 0.14 + wSurfN.z * 6.0)), 3.0);
  vec3 harborRefl = mix(vec3(1.0, 0.78, 0.44), vec3(0.32, 0.82, 0.98), step(0.5, wHash(floor(vWaterWPos.xz * 0.05)))) * harborCols * harborBand * 0.46;
  totalEmissiveRadiance += reflSky * fresnel * (0.50 - uNightFactor * 0.24) + uSunColor * sunSpec * 1.45 + harborRefl;
}`
      );
  };
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  const isMonaco = track.circuit.id === 'mc-1929';
  waterMesh.position.set(
    isCaldera || isGlacier
      ? track.bounds.centerX
      : track.bounds.centerX + track.bounds.radius * (isMonaco ? 1.18 : 1.48),
    track.minElevationM - 1.25,
    isCaldera || isGlacier
      ? track.bounds.centerZ
      : track.bounds.centerZ - track.bounds.radius * (isMonaco ? -0.15 : 0.45)
  );
  waterMesh.receiveShadow = true;
  group.add(waterMesh);
}

export function addOverpassBridges(params: {
  hasBridge: boolean;
  bridgeMask: boolean[];
  bridgeFloorY: Float32Array;
  samples: TrackData['samples'];
  segLen: number;
  vRepeatAsphalt: number;
  barrierRepeat: number;
  pool: TrackAssetPool;
  deviceIsMobile: boolean;
  group: THREE.Group;
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T;
  trackMat: <T extends THREE.Material>(m: T) => T;
}): void {
  const {
    hasBridge,
    bridgeMask,
    bridgeFloorY,
    samples,
    segLen,
    vRepeatAsphalt,
    barrierRepeat,
    pool,
    deviceIsMobile,
    group,
    trackGeo,
    trackMat,
  } = params;
  if (!hasBridge) return;

  const n = samples.length;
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
  commitInstancedScratch(pool, group, 'im:bridgePiers', pierGeo, pierMat, 'bridgePiers', !deviceIsMobile, true);
}

export function addStreetSkylineAndYachts(params: {
  track: TrackData;
  profile: VenueProfile;
  bridgeMask: boolean[];
  terrain: TerrainSystemHandle;
  textures: ProceduralTexturePack;
  pool: TrackAssetPool;
  deviceIsMobile: boolean;
  deviceIsMobilePhone: boolean;
  group: THREE.Group;
}): {
  cityFacadeMat: THREE.MeshStandardMaterial | null;
  cityBeaconMat: THREE.MeshStandardMaterial | null;
  isHistoricStreet: boolean;
} {
  const { track, profile, bridgeMask, terrain, textures, pool, deviceIsMobile, deviceIsMobilePhone, group } = params;
  const samples = track.samples;
  const n = samples.length;
  const sf = samples[0];

  let cityFacadeMat: THREE.MeshStandardMaterial | null = null;
  let cityBeaconMat: THREE.MeshStandardMaterial | null = null;
  const isHistoricStreet = profile.buildingStyle === 'historic';
  const isNeonStreet = profile.buildingStyle === 'neon';

  if (profile.biome === 'street') {
    pool.resetMatrixScratch('cityPodium');
    pool.resetMatrixScratch('citySkyline');
    pool.resetMatrixScratch('cityCrown');
    pool.resetMatrixScratch('cityBeacons');
    const cityColorsHex: number[] = [];
    const historicPalette = [0xf5e8d3, 0xe8cfa8, 0xd9a77e, 0xe3b896, 0xede5d8, 0xd8c3a5];
    const modernPalette = [0xdbe4ee, 0xc7d2de, 0xe2e8f0, 0xb8c4d4, 0xcbd5e1];
    const bDummy = new THREE.Object3D();
    const bRng = (seed: number) => {
      const x = Math.sin(seed * 91.3458) * 47453.5453;
      return x - Math.floor(x);
    };

    const stepB = Math.max(3, Math.floor(n / (isHistoricStreet ? 76 : 64)));
    for (let i = 0; i < n; i += stepB) {
      if (bridgeMask[i]) continue;
      const s = samples[i];
      for (const side of [-1, 1]) {
        const dist = 26 + bRng(i * 3 + (side > 0 ? 1 : 2)) * 56;
        const bx = s.position.x + s.right.x * side * dist;
        const bz = s.position.z + s.right.z * side * dist;
        if (Math.hypot(bx - sf.position.x, bz - sf.position.z) < 58) continue;
        if (terrain.sampleTrackDistance(bx, bz) < 23) continue;

        const groundY = terrain.sampleHeight(bx, bz) - 1.5;
        if (profile.hasWater && groundY < track.minElevationM - 1.0) continue;

        const w = (isHistoricStreet ? 14 : 13) + bRng(i + 11 + side * 5) * 15;
        const d = (isHistoricStreet ? 13 : 13) + bRng(i + 19 + side * 7) * 14;
        const h = (isHistoricStreet ? 14 : 26) + bRng(i + 37 + side * 11) * (isHistoricStreet ? 26 : 68);
        const baseYaw = Math.atan2(s.tangent.x, s.tangent.z);
        const podH = 5.5 + bRng(i + 7) * 4.5;

        bDummy.position.set(bx, groundY + podH * 0.5, bz);
        bDummy.rotation.set(0, baseYaw, 0);
        bDummy.scale.set(w * 1.15, podH, d * 1.15);
        bDummy.updateMatrix();
        pool.pushMatrixScratch('cityPodium', bDummy.matrix);

        bDummy.position.set(bx, groundY + h * 0.5, bz);
        bDummy.scale.set(w, h, d);
        bDummy.updateMatrix();
        pool.pushMatrixScratch('citySkyline', bDummy.matrix);
        const pal = isHistoricStreet ? historicPalette : modernPalette;
        cityColorsHex.push(pal[Math.floor(bRng(i + 53 + side * 19) * pal.length) % pal.length]);

        const crownH = isHistoricStreet ? 2.4 + bRng(i + 61) * 2.4 : 3.5 + bRng(i + 61) * 6.0;
        bDummy.position.set(bx, groundY + h + crownH * 0.5, bz);
        bDummy.scale.set(w * (isHistoricStreet ? 0.94 : 0.72), crownH, d * (isHistoricStreet ? 0.94 : 0.72));
        bDummy.updateMatrix();
        pool.pushMatrixScratch('cityCrown', bDummy.matrix);

        if (!isHistoricStreet) {
          bDummy.position.set(bx, groundY + h + crownH + 0.35, bz);
          bDummy.scale.set(w * 0.74, 0.7, d * 0.74);
          bDummy.updateMatrix();
          pool.pushMatrixScratch('cityBeacons', bDummy.matrix);
        }
      }
    }

    const bGeo = pool.getGeometry('prop:cityUnitBox', () => new THREE.BoxGeometry(1, 1, 1));
    const towerCrownGeo = pool.getGeometry('prop:cityCrownTiered', () => {
      const tier = new THREE.BoxGeometry(1, 0.65, 1);
      tier.translate(0, -0.175, 0);
      const upper = new THREE.BoxGeometry(0.68, 0.45, 0.68);
      upper.translate(0, 0.375, 0);
      const spire = new THREE.CylinderGeometry(0.025, 0.06, 0.9, 5);
      spire.translate(0, 0.95, 0);
      const merged = mergeGeometries([tier, upper, spire]);
      tier.dispose();
      upper.dispose();
      spire.dispose();
      return merged;
    });
    const rivieraRoofGeo = pool.getGeometry('prop:cityRivieraRoof', () => {
      const cornice = new THREE.BoxGeometry(1.06, 0.24, 1.06);
      cornice.translate(0, -0.36, 0);
      const roofHip = new THREE.CylinderGeometry(0.45, 0.72, 0.68, 4);
      roofHip.rotateY(Math.PI * 0.25);
      roofHip.translate(0, 0.1, 0);
      return mergeNonIndexed([cornice, roofHip]);
    });

    if (pool.getMatrixScratch('cityPodium').count > 0) {
      const podMat = pool.getMaterial(
        'prop:cityPodium',
        () => new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.48, metalness: 0.45 })
      );
      podMat.color.setHex(isHistoricStreet ? 0xb8aa94 : 0x1e293b);
      podMat.roughness = isHistoricStreet ? 0.82 : 0.48;
      podMat.metalness = isHistoricStreet ? 0.08 : 0.45;
      commitInstancedScratch(pool, group, 'im:cityPodium', bGeo, podMat, 'cityPodium');
    }

    const cityScratch = pool.getMatrixScratch('citySkyline');
    if (cityScratch.count > 0) {
      cityFacadeMat = pool.getMaterial(
        isHistoricStreet ? 'prop:cityFacadeHistoric' : 'prop:cityFacadeModern',
        () =>
          new THREE.MeshStandardMaterial({
            map: isHistoricStreet ? textures.historicFacadeMap : textures.cityFacadeMap,
            emissiveMap: isHistoricStreet ? textures.historicFacadeMap : textures.cityFacadeMap,
            emissive: isHistoricStreet ? 0xffdfb0 : 0xffe6ba,
            emissiveIntensity: isHistoricStreet ? 0.0 : 0.14,
            roughness: isHistoricStreet ? 0.72 : 0.20,
            metalness: isHistoricStreet ? 0.08 : 0.66,
            envMapIntensity: isHistoricStreet ? 0.65 : 1.55,
          })
      );
      cityFacadeMat.color.setHex(0xffffff);
      cityFacadeMat.metalness = isHistoricStreet ? 0.08 : 0.66;
      cityFacadeMat.roughness = isHistoricStreet ? 0.72 : 0.20;
      cityFacadeMat.emissiveIntensity = isHistoricStreet ? 0.0 : 0.14;
      const cityMesh = pool.acquireInstancedMesh(
        'im:citySkyline',
        bGeo,
        cityFacadeMat,
        cityScratch.count,
        true
      );
      cityMesh.castShadow = false;
      cityMesh.receiveShadow = !deviceIsMobilePhone;
      const cCol = new THREE.Color();
      for (let idx = 0; idx < cityScratch.count; idx++) {
        cityMesh.setMatrixAt(idx, cityScratch.list[idx]);
        cCol.setHex(cityColorsHex[idx]);
        cityMesh.setColorAt(idx, cCol);
      }
      cityMesh.instanceMatrix.needsUpdate = true;
      if (cityMesh.instanceColor) cityMesh.instanceColor.needsUpdate = true;
      cityMesh.computeBoundingSphere();
      group.add(cityMesh);
    }

    if (pool.getMatrixScratch('cityCrown').count > 0) {
      const crownMat = pool.getMaterial(
        'prop:cityCrown',
        () => new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.3, metalness: 0.72 })
      );
      crownMat.color.setHex(isHistoricStreet ? 0xb55d42 : 0x334155);
      crownMat.roughness = isHistoricStreet ? 0.78 : 0.3;
      crownMat.metalness = isHistoricStreet ? 0.08 : 0.72;
      commitInstancedScratch(
        pool,
        group,
        'im:cityCrown',
        isHistoricStreet ? rivieraRoofGeo : towerCrownGeo,
        crownMat,
        'cityCrown'
      );
    }

    if (pool.getMatrixScratch('cityBeacons').count > 0) {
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
      const beaconHex = isNeonStreet ? 0xe879f9 : 0x38bdf8;
      cityBeaconMat.color.setHex(beaconHex);
      cityBeaconMat.emissive.setHex(beaconHex);
      cityBeaconMat.emissiveIntensity = 0.45;
      commitInstancedScratch(pool, group, 'im:cityBeacons', bGeo, cityBeaconMat, 'cityBeacons');
    }

    if (!isHistoricStreet) {
      for (let sl = 0; sl < 8; sl++) pool.resetMatrixScratch(`neonBlade:${sl}`);
      pool.resetMatrixScratch('streetLampPosts');
      pool.resetMatrixScratch('streetLampGlows');
      pool.resetMatrixScratch('streetSignalGantries');
      pool.resetMatrixScratch('streetSignalLights');

      const makeNeonSliceGeo = (slot: number, vert: boolean) =>
        pool.getGeometry(`prop:neonSlice:${slot}:${vert ? 'v' : 'h'}`, () => {
          const g = new THREE.BoxGeometry(vert ? 1.85 : 5.4, vert ? 7.6 : 1.55, 0.24);
          const colIdx = slot & 1;
          const rowIdx = slot >> 1;
          const u0 = colIdx * 0.5 + 0.015;
          const u1 = (colIdx + 1) * 0.5 - 0.015;
          const v1 = 1 - rowIdx * 0.25 - 0.015;
          const v0 = 1 - (rowIdx + 1) * 0.25 + 0.015;
          const uv = g.attributes.uv as THREE.BufferAttribute;
          for (let k = 0; k < uv.count; k++) {
            uv.setXY(k, u0 + uv.getX(k) * (u1 - u0), v0 + uv.getY(k) * (v1 - v0));
          }
          uv.needsUpdate = true;
          return g;
        });

      const signStep = Math.max(2, Math.floor(n / (deviceIsMobile ? 28 : 48)));
      for (let i = 0; i < n; i += signStep) {
        if (bridgeMask[i]) continue;
        const s = samples[i];
        const baseYaw = Math.atan2(s.tangent.x, s.tangent.z);
        for (const side of [-1, 1] as const) {
          const slot = (Math.floor(i / signStep) * 3 + (side > 0 ? 1 : 4)) % 8;
          const signDist = 17.8 + bRng(i * 5 + side) * 6.5;
          const sx = s.position.x + s.right.x * side * signDist;
          const sz = s.position.z + s.right.z * side * signDist;
          if (terrain.sampleTrackDistance(sx, sz) < 15.0) continue;
          const sy = terrain.sampleHeight(sx, sz);
          if (profile.hasWater && sy < track.minElevationM - 0.8) continue;

          const isVert = slot < 4;
          bDummy.position.set(sx, s.position.y + (isVert ? 9.5 + bRng(i + side * 3) * 8.0 : 4.8), sz);
          bDummy.rotation.set(0, baseYaw + (isVert ? 0 : Math.PI * 0.5), 0);
          bDummy.scale.set(1, 1, 1);
          bDummy.updateMatrix();
          pool.pushMatrixScratch(`neonBlade:${slot}`, bDummy.matrix);
        }
      }

      const neonMat = pool.getMaterial(
        'prop:streetNeonSignMat',
        () =>
          new THREE.MeshStandardMaterial({
            map: textures.neonSignAtlasMap,
            emissiveMap: textures.neonSignAtlasMap,
            emissive: 0xffffff,
            emissiveIntensity: 1.45,
            roughness: 0.25,
          })
      );
      for (let sl = 0; sl < 8; sl++) {
        commitInstancedScratch(pool, group, `im:neonBlade:${sl}`, makeNeonSliceGeo(sl, sl < 4), neonMat, `neonBlade:${sl}`);
      }

      const lampStep = Math.max(4, Math.floor(n / (deviceIsMobile ? 36 : 64)));
      for (let i = 0; i < n; i += lampStep) {
        if (bridgeMask[i]) continue;
        const s = samples[i];
        const yaw = Math.atan2(s.tangent.x, s.tangent.z);
        for (const side of [-1, 1] as const) {
          const lat = side * (RUNOFF_HALF_WIDTH + 0.55);
          const lx = s.position.x + s.right.x * lat;
          const lz = s.position.z + s.right.z * lat;
          if (terrain.sampleTrackDistance(lx, lz) < 9.5) continue;
          const lampYaw = yaw + (side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
          bDummy.position.set(lx, s.position.y, lz);
          bDummy.rotation.set(0, lampYaw, 0);
          bDummy.scale.set(1, 1, 1);
          bDummy.updateMatrix();
          pool.pushMatrixScratch('streetLampPosts', bDummy.matrix);

          bDummy.position.set(lx - s.right.x * side * 2.15, s.position.y + 7.25, lz - s.right.z * side * 2.15);
          bDummy.updateMatrix();
          pool.pushMatrixScratch('streetLampGlows', bDummy.matrix);
        }
      }
      const lampPostGeo = pool.getGeometry('prop:urbanStreetLampPost', () => {
        const pole = new THREE.CylinderGeometry(0.08, 0.12, 7.2, 6);
        pole.translate(0, 3.6, 0);
        const arm = new THREE.BoxGeometry(0.1, 0.12, 2.35);
        arm.rotateX(-0.18);
        arm.translate(0, 7.15, 1.12);
        return mergeNonIndexed([pole, arm]);
      });
      const lampGlowGeo = pool.getGeometry('prop:urbanStreetLampHead', () => new THREE.BoxGeometry(0.32, 0.12, 0.72));
      const lampPostMat = pool.getMaterial(
        'prop:urbanStreetLampPostMat',
        () => new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.78, roughness: 0.3 })
      );
      const lampGlowMat = pool.getMaterial(
        'prop:urbanStreetLampGlowMat',
        () =>
          new THREE.MeshStandardMaterial({
            color: 0xfff3d6,
            emissive: 0xffd599,
            emissiveIntensity: 2.2,
            roughness: 0.2,
          })
      );
      commitInstancedScratch(pool, group, 'im:streetLampPosts', lampPostGeo, lampPostMat, 'streetLampPosts');
      commitInstancedScratch(pool, group, 'im:streetLampGlows', lampGlowGeo, lampGlowMat, 'streetLampGlows');

      for (const frac of [0.18, 0.52, 0.82]) {
        const idx = Math.floor(n * frac);
        if (bridgeMask[idx]) continue;
        const gs = samples[idx];
        if (Math.abs(gs.curvature) > 0.0045) continue;
        const gYaw = Math.atan2(gs.tangent.x, gs.tangent.z);
        bDummy.position.set(gs.position.x, gs.position.y, gs.position.z);
        bDummy.rotation.set(0, gYaw, 0);
        bDummy.scale.set(1, 1, 1);
        bDummy.updateMatrix();
        pool.pushMatrixScratch('streetSignalGantries', bDummy.matrix);
        pool.pushMatrixScratch('streetSignalLights', bDummy.matrix);
      }
      if (pool.getMatrixScratch('streetSignalGantries').count > 0) {
        const gArchGeo = pool.getGeometry('prop:urbanSignalGantry', () => {
          const legL = new THREE.CylinderGeometry(0.14, 0.18, 6.2, 6);
          legL.translate(-RUNOFF_HALF_WIDTH + 0.5, 3.1, 0);
          const legR = new THREE.CylinderGeometry(0.14, 0.18, 6.2, 6);
          legR.translate(RUNOFF_HALF_WIDTH - 0.5, 3.1, 0);
          const beam = new THREE.BoxGeometry(RUNOFF_HALF_WIDTH * 2 - 0.6, 0.28, 0.28);
          beam.translate(0, 6.1, 0);
          const blueSign = new THREE.BoxGeometry(4.2, 0.95, 0.16);
          blueSign.translate(-2.4, 5.95, 0.22);
          return mergeNonIndexed([legL, legR, beam, blueSign]);
        });
        const gLightGeo = pool.getGeometry('prop:urbanSignalBulbs', () => {
          const a = new THREE.BoxGeometry(0.32, 0.32, 0.28);
          a.translate(1.8, 5.65, 0.22);
          const b = new THREE.BoxGeometry(0.32, 0.32, 0.28);
          b.translate(2.4, 5.65, 0.22);
          return mergeNonIndexed([a, b]);
        });
        const gArchMat = pool.getMaterial(
          'prop:urbanSignalGantryMat',
          () => new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.42, metalness: 0.52 })
        );
        const gLightMat = pool.getMaterial(
          'prop:urbanSignalLightMat',
          () =>
            new THREE.MeshStandardMaterial({
              color: 0x34d399,
              emissive: 0x10b981,
              emissiveIntensity: 2.6,
              roughness: 0.2,
            })
        );
        commitInstancedScratch(pool, group, 'im:streetSignalGantries', gArchGeo, gArchMat, 'streetSignalGantries');
        commitInstancedScratch(pool, group, 'im:streetSignalLights', gLightGeo, gLightMat, 'streetSignalLights');
      }
    }
  }

  if (profile.hasWater && profile.customTheme !== 'caldera' && profile.customTheme !== 'glacier') {
    const yachtCount = deviceIsMobile ? 10 : 18;
    const hullGeo = pool.getGeometry('prop:yachtHullSculpted', () => {
      const hullShape = new THREE.Shape();
      hullShape.moveTo(0, 6.8);
      hullShape.quadraticCurveTo(1.75, 2.4, 1.82, -2.5);
      hullShape.lineTo(1.62, -6.2);
      hullShape.lineTo(-1.62, -6.2);
      hullShape.lineTo(-1.82, -2.5);
      hullShape.quadraticCurveTo(-1.75, 2.4, 0, 6.8);
      const hull = new THREE.ExtrudeGeometry(hullShape, {
        depth: 1.45,
        bevelEnabled: true,
        bevelThickness: 0.14,
        bevelSize: 0.1,
        bevelSegments: 2,
      });
      hull.rotateX(Math.PI / 2);
      hull.translate(0, 1.45, 0);

      const deckHouse = new THREE.BoxGeometry(2.45, 0.72, 6.8);
      deckHouse.translate(0, 1.78, -1.25);
      return mergeNonIndexed([hull, deckHouse]);
    });
    const cabinGeo = pool.getGeometry('prop:yachtCabinSculpted', () => {
      const bridgeGlass = new THREE.BoxGeometry(2.2, 0.92, 5.2);
      bridgeGlass.translate(0, 2.52, -0.8);
      const flyRoof = new THREE.BoxGeometry(2.1, 0.18, 4.4);
      flyRoof.translate(0, 3.1, -1.1);
      const radarMast = new THREE.CylinderGeometry(0.06, 0.12, 1.5, 6);
      radarMast.translate(0, 3.85, -1.2);
      return mergeNonIndexed([bridgeGlass, flyRoof, radarMast]);
    });
    const hullMat = pool.getMaterial(
      'prop:yachtHull',
      () => new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.2, metalness: 0.15 })
    );
    const cabinMat = pool.getMaterial(
      'prop:yachtCabin',
      () => new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.14, metalness: 0.72, envMapIntensity: 1.45 })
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

    // Harbor promenade quay retaining walls & mooring bollards bordering the coastal edge
    pool.resetMatrixScratch('harborQuays');
    pool.resetMatrixScratch('harborBollards');
    const qDummy = new THREE.Object3D();
    const qStep = Math.max(2, Math.floor(n / 64));
    for (let i = 0; i < n; i += qStep) {
      if (bridgeMask[i]) continue;
      const s = samples[i];
      if (s.position.y > waterY + 5.2) continue;
      const yaw = Math.atan2(s.tangent.x, s.tangent.z);
      for (const side of [-1, 1] as const) {
        const probeOff = side * 22;
        const px = s.position.x + s.right.x * probeOff;
        const pz = s.position.z + s.right.z * probeOff;
        if (terrain.sampleTrackDistance(px, pz) < 16.5) continue;
        const shoreH = terrain.sampleHeight(px, pz);
        const deepH = terrain.sampleHeight(s.position.x + s.right.x * side * 34, s.position.z + s.right.z * side * 34);
        if (shoreH > waterY + 2.2 || deepH > waterY + 0.5) continue;
        qDummy.position.set(px, waterY - 0.1, pz);
        qDummy.rotation.set(0, yaw, 0);
        qDummy.scale.set(1, 1, 1);
        qDummy.updateMatrix();
        pool.pushMatrixScratch('harborQuays', qDummy.matrix);

        qDummy.position.set(px + s.right.x * side * 2.2, waterY + 1.48, pz + s.right.z * side * 2.2);
        qDummy.updateMatrix();
        pool.pushMatrixScratch('harborBollards', qDummy.matrix);
      }
    }
    if (pool.getMatrixScratch('harborQuays').count > 0) {
      const quayGeo = pool.getGeometry('prop:harborQuayBlock', () => {
        const wall = new THREE.BoxGeometry(6.2, 2.2, 16.5);
        wall.translate(0, 0.45, 0);
        const coping = new THREE.BoxGeometry(6.6, 0.24, 16.8);
        coping.translate(0, 1.56, 0);
        const merged = mergeGeometries([wall, coping]);
        wall.dispose();
        coping.dispose();
        return merged;
      });
      const quayMat = pool.getMaterial('prop:harborQuayMat', () => {
        const opts: THREE.MeshStandardMaterialParameters = {
          map: textures.concreteMap,
          color: 0xcbd5e1,
          roughness: 0.86,
        };
        if (!deviceIsMobilePhone) {
          if (textures.concreteNormalMap) {
            opts.normalMap = textures.concreteNormalMap;
            opts.normalScale = new THREE.Vector2(0.58, 0.58);
          }
          if (textures.concreteRoughnessMap) {
            opts.roughnessMap = textures.concreteRoughnessMap;
          }
        }
        return new THREE.MeshStandardMaterial(opts);
      });
      commitInstancedScratch(pool, group, 'im:harborQuays', quayGeo, quayMat, 'harborQuays', false, true);

      const bolGeo = pool.getGeometry('prop:harborBollard', () => {
        const post = new THREE.CylinderGeometry(0.14, 0.18, 0.56, 8);
        post.translate(0, 0.28, 0);
        const cap = new THREE.CylinderGeometry(0.2, 0.16, 0.12, 8);
        cap.translate(0, 0.56, 0);
        const merged = mergeGeometries([post, cap]);
        post.dispose();
        cap.dispose();
        return merged;
      });
      const bolMat = pool.getMaterial(
        'prop:harborBollardMat',
        () => new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.42, metalness: 0.68 })
      );
      commitInstancedScratch(pool, group, 'im:harborBollards', bolGeo, bolMat, 'harborBollards');
    }
  }

  return { cityFacadeMat, cityBeaconMat, isHistoricStreet };
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { resolveRaceSignals } from '../domain/raceSignals';
import { ensureTrackDesign } from '../track/TrackDesign';
import { RaceFlagState, TrackData, WeatherMode } from '../types/racing';
import { getDeviceProfile } from './deviceProfile';
import { populateFoliageAndProps } from './foliageAndProps';
import { ProceduralTexturePack } from './proceduralTextures';
import { RainOcclusionVolume } from './particleSystem';
import { buildTerrainSystem, getCircuitVenueProfile } from './terrainBuilder';
import {
  addCoastalWaterPlane,
  addOverpassBridges,
  addStreetSkylineAndYachts,
} from './track/environmentBuilder';
import { buildPitAndGantryComplex } from './track/pitAndGantryBuilder';
import {
  buildProfiledBarrierGeometry,
  buildProfiledCurbGeometry,
  buildRibbonGeometry,
  buildSweptAsphaltGeometry,
  buildTrackDebugOverlay,
  buildWallStripGeometry,
  isOffsetClearOfTrack,
  RUNOFF_HALF_WIDTH,
  safeLateralOffset,
  TRACK_HALF_WIDTH,
} from './track/ribbonGeometry';
import { TrackAssetPool } from './trackAssetPool';

export { RUNOFF_HALF_WIDTH, TRACK_HALF_WIDTH } from './track/ribbonGeometry';

export interface TrackSceneHandle {
  group: THREE.Group;
  floodlightLampMaterial: THREE.MeshStandardMaterial;
  startLightMaterials: THREE.MeshStandardMaterial[];
  setNightModeFactor: (factor: number) => void;
  setAtmosphere: (
    horizonColor: THREE.Color,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    nightFactor: number,
    cloudCover?: number
  ) => void;
  setWetMode: (wet: boolean) => void;
  setSurfaceEvolution?: (
    wetness: number,
    dryness: number,
    rainIntensity?: number,
    puddleCoverage?: number,
    rippleSpeed?: number,
    rubberBoost?: number
  ) => void;
  setReflectionTexture?: (tex: THREE.Texture | null, vpMatrix?: THREE.Matrix4, strength?: number) => void;
  setReflectionPassActive?: (active: boolean) => void;
  setStartLights: (litCount: number) => void;
  setTrackDebugVisible: (visible: boolean) => void;
  setRaceSignals?: (flagState: RaceFlagState, weather: WeatherMode, drsActive: boolean, timeSec?: number) => void;
  updateTime?: (timeSec: number, cameraPos?: THREE.Vector3) => void;
  sampleTerrainHeight?: (x: number, z: number) => number;
  rainOcclusionVolumes?: RainOcclusionVolume[];
  dispose: () => void;
}

interface AsphaltEvolutionUniforms {
  uWetness: { value: number };
  uDryness: { value: number };
  uRainIntensity: { value: number };
  uPuddleCoverage: { value: number };
  uRippleSpeed: { value: number };
  uRubberBoost: { value: number };
  uReflectionMap: { value: THREE.Texture };
  uReflVP: { value: THREE.Matrix4 };
  uReflStrength: { value: number };
  uTime: { value: number };
  uSunDir: { value: THREE.Vector3 };
  uSunColor: { value: THREE.Color };
  uHorizonColor: { value: THREE.Color };
  uNightFactor: { value: number };
  uCloudCover: { value: number };
  uIsStreet: { value: number };
}

function attachAsphaltEvolutionShader(
  asphaltMat: THREE.MeshStandardMaterial,
  uniforms: AsphaltEvolutionUniforms
): void {
  asphaltMat.customProgramCacheKey = () => 'asphalt-dynamic-evo-v7-street-wet';
  asphaltMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWetness = uniforms.uWetness;
    shader.uniforms.uDryness = uniforms.uDryness;
    shader.uniforms.uRainIntensity = uniforms.uRainIntensity;
    shader.uniforms.uPuddleCoverage = uniforms.uPuddleCoverage;
    shader.uniforms.uRippleSpeed = uniforms.uRippleSpeed;
    shader.uniforms.uRubberBoost = uniforms.uRubberBoost;
    shader.uniforms.uReflectionMap = uniforms.uReflectionMap;
    shader.uniforms.uReflVP = uniforms.uReflVP;
    shader.uniforms.uReflStrength = uniforms.uReflStrength;
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uSunDir = uniforms.uSunDir;
    shader.uniforms.uSunColor = uniforms.uSunColor;
    shader.uniforms.uHorizonColor = uniforms.uHorizonColor;
    shader.uniforms.uNightFactor = uniforms.uNightFactor;
    shader.uniforms.uCloudCover = uniforms.uCloudCover;
    shader.uniforms.uIsStreet = uniforms.uIsStreet;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec4 aTrackSurf;
attribute float aRoadCrossAO;
varying vec2 vTrackUv;
varying vec3 vTrackWPos;
varying vec3 vTrackWNorm;
varying vec4 vTrackSurf;
varying float vRoadCrossAO;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vTrackUv = uv;
vTrackSurf = aTrackSurf;
vRoadCrossAO = aRoadCrossAO;
vTrackWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vTrackWNorm = normalize(mat3(modelMatrix) * objectNormal);`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uWetness;
uniform float uDryness;
uniform float uRainIntensity;
uniform float uPuddleCoverage;
uniform float uRippleSpeed;
uniform float uRubberBoost;
uniform sampler2D uReflectionMap;
uniform mat4 uReflVP;
uniform float uReflStrength;
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uHorizonColor;
uniform float uNightFactor;
uniform float uCloudCover;
uniform float uIsStreet;
varying vec2 vTrackUv;
varying vec3 vTrackWPos;
varying vec3 vTrackWNorm;
varying vec4 vTrackSurf;
varying float vRoadCrossAO;
float microAggregate(vec2 p) {
  return fract(sin(dot(floor(p * 14.0), vec2(127.1, 311.7))) * 43758.5453);
}
float aNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453), fract(sin(dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453), u.x),
    mix(fract(sin(dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453), fract(sin(dot(i + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453), u.x),
    u.y
  );
}
float asphaltWhiteLineMask() {
  float fw = max(fwidth(vTrackUv.x) * 1.15, 0.0016);
  float dL = abs(vTrackUv.x - 0.030);
  float dR = abs(vTrackUv.x - 0.970);
  float mL = 1.0 - smoothstep(0.0094 - fw, 0.0094 + fw, dL);
  float mR = 1.0 - smoothstep(0.0094 - fw, 0.0094 + fw, dR);
  float onTop = smoothstep(0.79, 0.87, vRoadCrossAO);
  float paintWear = smoothstep(0.32, 0.88, aNoise(vTrackWPos.xz * 0.24 + vec2(3.1, 7.4))) * (0.14 + vTrackSurf.x * 0.18);
  float grain = 0.92 + 0.08 * aNoise(vTrackWPos.xz * 3.1);
  return clamp((mL + mR) * onTop * grain * (1.0 - paintWear * 0.22), 0.0, 1.0);
}
float asphaltCloudShadow(vec2 xz, float t, float cover) {
  vec2 wind = xz * 0.0042 + vec2(t * 0.011, -t * 0.007);
  float c1 = aNoise(wind);
  float c2 = aNoise(wind * 2.15 + vec2(4.2, 1.7));
  float density = c1 * 0.65 + c2 * 0.35;
  float thresh = mix(0.76, 0.34, clamp(cover, 0.0, 1.0));
  return smoothstep(thresh, thresh + 0.22, density);
}
float asphaltDryGroove(float grooveDist, float dry) {
  float d = clamp(dry, 0.0, 1.0);
  float w = mix(0.055, 0.21, d);
  return (1.0 - smoothstep(w * 0.45, w * 1.45, grooveDist)) * (0.24 + d * 0.76);
}
float asphaltPuddleField(vec2 xz) {
  return aNoise(xz * 0.14) * 0.62 + aNoise(xz * 0.36 + vec2(3.7, 1.9)) * 0.38;
}
vec2 worldRippleGrad(vec2 xz, float t, float rainAmt) {
  vec2 grad = vec2(0.0);
  if (rainAmt < 0.02) return grad;
  for (int layer = 0; layer < 2; layer++) {
    float scale = layer == 0 ? 1.55 : 2.85;
    vec2 p = xz * scale + vec2(float(layer) * 13.7, float(layer) * 7.3);
    vec2 cell = floor(p);
    vec2 f = fract(p);
    float rnd = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
    float rnd2 = fract(sin(dot(cell, vec2(269.5, 183.3))) * 43758.5453);
    vec2 center = vec2(0.25 + 0.5 * rnd, 0.25 + 0.5 * rnd2);
    float age = fract(t * (1.35 + rnd * 0.6) + rnd2);
    vec2 delta = f - center;
    float dist = length(delta);
    float radius = age * 0.52;
    float band = exp(-abs(dist - radius) * 26.0) * (1.0 - age) * sin((dist - radius) * 38.0);
    grad += normalize(delta + vec2(0.0001)) * band * (layer == 0 ? 0.28 : 0.20);
  }
  grad.x += sin(xz.x * 7.5 + xz.y * 3.1 + t * 4.2) * 0.055;
  grad.y += cos(xz.y * 8.1 - xz.x * 2.7 - t * 3.6) * 0.055;
  return grad * rainAmt;
}`
      )
      .replace(
        '#include <map_fragment>',
        `
#ifdef USE_MAP
  vec4 sampledDiffuseColor = texture2D(map, vMapUv);
  float laneInterior = smoothstep(0.048, 0.125, vTrackUv.x) * (1.0 - smoothstep(0.875, 0.952, vTrackUv.x));
  if (laneInterior > 0.01) {
    float wxA = 0.14 + 0.72 * abs(mod(vTrackWPos.x * 0.092 + vTrackWPos.z * 0.031, 2.0) - 1.0);
    float wxB = 0.14 + 0.72 * abs(mod(vTrackWPos.x * 0.037 - vTrackWPos.z * 0.043, 2.0) - 1.0);
    vec4 wTexA = texture2D(map, vec2(wxA, vTrackWPos.z * 0.115));
    vec4 wTexB = texture2D(map, vec2(wxB, (vTrackWPos.x + vTrackWPos.z) * 0.054));
    float wMix = aNoise(vTrackWPos.xz * 0.031);
    vec4 wBlended = mix(wTexA, wTexB, 0.35 + wMix * 0.35);
    sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, wBlended.rgb, laneInterior * 0.68);
  }
  diffuseColor *= sampledDiffuseColor;
#endif
`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float whiteLineM = asphaltWhiteLineMask();
float grooveDelta = vTrackUv.x - vTrackSurf.z;
float grooveDist = abs(grooveDelta);
float wheelTrackL = exp(-pow((grooveDelta + 0.062) / 0.048, 2.0));
float wheelTrackR = exp(-pow((grooveDelta - 0.062) / 0.048, 2.0));
float centerTrack = exp(-pow(grooveDelta / 0.14, 2.0));
float rubberBand = clamp((wheelTrackL + wheelTrackR) * 0.58 + centerTrack * 0.42, 0.0, 1.0);
float cornerLoad = smoothstep(0.2, 0.8, vTrackSurf.w);
float rubberDarken = rubberBand * (0.18 + vTrackSurf.x * 0.28 + cornerLoad * 0.08 + uRubberBoost * 0.22) * (1.0 - whiteLineM * 0.72);
float brakeLeft = exp(-pow((grooveDelta + 0.054) / 0.020, 2.0));
float brakeRight = exp(-pow((grooveDelta - 0.054) / 0.020, 2.0));
float brakeMask = smoothstep(0.65, 1.0, vTrackSurf.w);
float brakeStreak = brakeMask * (brakeLeft + brakeRight) * (0.16 + 0.14 * aNoise(vTrackWPos.xz * 0.85));
float longSeam = smoothstep(0.974, 1.0, abs(sin(vTrackUv.x * 6.28318 * 1.5 + sin(vTrackWPos.x * 0.035) * 0.28))) * 0.092;
float crossJoint = smoothstep(0.992, 1.0, cos(vTrackUv.y * 2.85 + sin(vTrackUv.x * 3.14159) * 0.14)) * 0.085;
float tarVein = smoothstep(0.984, 1.0, sin(vTrackWPos.x * 0.22 + aNoise(vTrackWPos.xz * 0.34) * 4.5)) * 0.068;
float macroWear = (aNoise(vTrackWPos.xz * 0.016) - 0.5) * 0.105;
float patchBorder = smoothstep(0.08, 0.01, abs(vTrackSurf.y - 0.5)) * 0.06;
float patchShift = (vTrackSurf.y - 0.5) * 0.14 + macroWear - patchBorder;
float grain = (microAggregate(vTrackWPos.xz) - 0.5) * 0.068;
float outerBand = smoothstep(0.36, 0.495, abs(vTrackUv.x - 0.5));
float marbleSpeck = step(0.62, aNoise(vTrackWPos.xz * 2.7)) * outerBand * (0.06 + cornerLoad * 0.07);
float edgeMarbles = outerBand * (0.095 + 0.045 * aNoise(vTrackWPos.xz * 1.8)) + marbleSpeck;
diffuseColor.rgb *= clamp(vRoadCrossAO, 0.72, 1.05);
diffuseColor.rgb *= (1.0 - rubberDarken - brakeStreak - longSeam - crossJoint - tarVein - edgeMarbles + patchShift + grain);
vec3 fiaPaintCol = vec3(0.97, 0.98, 0.99) * (1.0 - edgeMarbles * 0.22);
diffuseColor.rgb = mix(diffuseColor.rgb, fiaPaintCol, whiteLineM * 0.97);
if (uIsStreet > 0.5) {
  float roadTop = smoothstep(0.79, 0.87, vRoadCrossAO);
  float c1 = 1.0 - smoothstep(0.004, 0.007, abs(vTrackUv.x - 0.487));
  float c2 = 1.0 - smoothstep(0.004, 0.007, abs(vTrackUv.x - 0.513));
  float yellowLine = clamp(c1 + c2, 0.0, 1.0) * roadTop;
  float cwBand = smoothstep(0.922, 0.928, fract(vTrackUv.y * 0.14)) * (1.0 - smoothstep(0.986, 0.992, fract(vTrackUv.y * 0.14)));
  float cwStripes = smoothstep(0.32, 0.38, fract(vTrackUv.x * 16.0)) * (1.0 - smoothstep(0.76, 0.82, fract(vTrackUv.x * 16.0)));
  float crosswalk = cwBand * cwStripes * smoothstep(0.05, 0.08, vTrackUv.x) * (1.0 - smoothstep(0.92, 0.95, vTrackUv.x)) * roadTop;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.96, 0.72, 0.14), yellowLine * 0.92);
  diffuseColor.rgb = mix(diffuseColor.rgb, fiaPaintCol, crosswalk * 0.92);
}
if (uWetness > 0.01) {
  float dryGroove = asphaltDryGroove(grooveDist, uDryness);
  float dampDarken = mix(1.0, 0.36, uWetness * (1.0 - dryGroove * 0.68));
  diffuseColor.rgb *= dampDarken;
}
float aCloud = asphaltCloudShadow(vTrackWPos.xz, uTime, uCloudCover);
diffuseColor.rgb *= (1.0 - aCloud * 0.21 * (1.0 - uNightFactor * 0.85));`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
if (uWetness > 0.02 && uRainIntensity > 0.02) {
  float nField = asphaltPuddleField(vTrackWPos.xz);
  float nThresh = mix(0.62, 0.38, clamp(uPuddleCoverage, 0.0, 1.0));
  float nPuddle = smoothstep(nThresh, nThresh + 0.22, nField) * uWetness;
  if (nPuddle > 0.04) {
    vec2 rGrad = worldRippleGrad(vTrackWPos.xz, uTime * max(0.35, uRippleSpeed), uRainIntensity * (0.35 + nPuddle * 0.65));
    vec3 rippleWorldN = normalize(vec3(-rGrad.x * 0.36, 1.0, -rGrad.y * 0.36));
    vec3 rippleViewN = normalize((viewMatrix * vec4(rippleWorldN, 0.0)).xyz);
    normal = normalize(mix(normal, rippleViewN, clamp(nPuddle * 0.85, 0.0, 0.85)));
  }
}`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
float whiteLineR = asphaltWhiteLineMask();
float gDeltaR = vTrackUv.x - vTrackSurf.z;
float wTrackRL = exp(-pow((gDeltaR + 0.062) / 0.048, 2.0));
float wTrackRR = exp(-pow((gDeltaR - 0.062) / 0.048, 2.0));
float rPolBand = clamp((wTrackRL + wTrackRR) * 0.58 + exp(-pow(gDeltaR / 0.14, 2.0)) * 0.42, 0.0, 1.0);
float rubberPolish = rPolBand * (0.075 + vTrackSurf.x * 0.15 + uRubberBoost * 0.12);
float patchRough = (aNoise(vTrackWPos.xz * 0.045) - 0.5) * 0.09;
roughnessFactor = clamp(roughnessFactor - rubberPolish + patchRough, 0.22, 0.96);
roughnessFactor = mix(roughnessFactor, 0.38, whiteLineR * 0.82);
if (uWetness > 0.01) {
  float dryRatio = clamp(uDryness, 0.0, 1.0);
  float dryGroove = asphaltDryGroove(abs(gDeltaR), dryRatio);
  float puddleField = asphaltPuddleField(vTrackWPos.xz);
  float pThresh = mix(0.60, 0.38, clamp(uPuddleCoverage, 0.0, 1.0));
  float puddle = smoothstep(pThresh, pThresh + 0.22, puddleField) * (1.0 - dryGroove * 0.88);
  float grooveRough = mix(0.22, 0.62, dryRatio);
  float asphaltWetRough = mix(0.36, 0.14, uWetness * (0.5 + 0.5 * uPuddleCoverage));
  roughnessFactor = mix(roughnessFactor, mix(mix(asphaltWetRough, grooveRough, dryGroove), 0.024, puddle), uWetness * 0.96);
}`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
vec3 viewDirDry = normalize(cameraPosition - vTrackWPos);
vec3 sunDirDry = normalize(uSunDir);
float dryGrazing = pow(1.0 - max(dot(viewDirDry, vTrackWNorm), 0.0), 4.0);
float dryQuartz = step(0.965, microAggregate(vTrackWPos.xz * 1.37)) * max(dot(sunDirDry, vTrackWNorm), 0.0);
float drySheenMask = (1.0 - clamp(uWetness, 0.0, 1.0)) * (1.0 - uNightFactor * 0.75);
totalEmissiveRadiance += (uHorizonColor * dryGrazing * 0.075 + uSunColor * dryQuartz * 0.055) * drySheenMask;
if (uWetness > 0.01) {
  float wDryGroove = asphaltDryGroove(abs(vTrackUv.x - vTrackSurf.z), uDryness);
  float wField = asphaltPuddleField(vTrackWPos.xz);
  float wThresh = mix(0.60, 0.38, clamp(uPuddleCoverage, 0.0, 1.0));
  float wPuddle = smoothstep(wThresh, wThresh + 0.22, wField) * (1.0 - wDryGroove * 0.85) * uWetness;
  float glossWeight = clamp(1.0 - roughnessFactor, 0.0, 1.0);
  float glossBoost = mix(0.26, 1.0, glossWeight * glossWeight);
  float reflMask = clamp(wPuddle * 0.98 + uWetness * (1.0 - wDryGroove * 0.56) * (0.42 + uIsStreet * 0.20), 0.0, 1.0) * glossBoost;
  if (reflMask > 0.015) {
    vec2 rGradE = worldRippleGrad(vTrackWPos.xz, uTime * max(0.35, uRippleSpeed), uRainIntensity * (0.28 + wPuddle * 0.72));
    vec3 surfNA = normalize(vTrackWNorm + vec3(-rGradE.x * 0.26, 0.0, -rGradE.y * 0.26));
    float fresnelA = 0.06 + 0.94 * pow(1.0 - max(dot(viewDirDry, surfNA), 0.0), 3.1);
    vec3 halfA = normalize(sunDirDry + viewDirDry);
    float sunGlint = pow(max(dot(surfNA, halfA), 0.0), 96.0) * (1.0 - uNightFactor * 0.72);
    vec3 skyRefl = mix(uHorizonColor * 0.42, uHorizonColor * 1.02, fresnelA);
    vec3 envRefl = skyRefl;
    if (uReflStrength > 0.01) {
      vec4 reflClip = uReflVP * vec4(vTrackWPos, 1.0);
      if (reflClip.w > 0.2) {
        vec2 rawUv = (reflClip.xy / reflClip.w) * 0.5 + 0.5;
        vec2 distUv = rawUv + rGradE * (0.016 + wPuddle * 0.022);
        float edgeMask = smoothstep(0.01, 0.08, distUv.x) * smoothstep(0.99, 0.92, distUv.x)
                       * smoothstep(0.01, 0.08, distUv.y) * smoothstep(0.99, 0.92, distUv.y);
        vec3 p0 = texture2D(uReflectionMap, clamp(distUv, vec2(0.005), vec2(0.995))).rgb;
        vec3 p1 = texture2D(uReflectionMap, clamp(distUv + vec2(0.0, 0.014), vec2(0.005), vec2(0.995))).rgb;
        vec3 p2 = texture2D(uReflectionMap, clamp(distUv - vec2(0.0, 0.014), vec2(0.005), vec2(0.995))).rgb;
        vec3 planarSample = p0 * 0.52 + (p1 + p2) * 0.24;
        envRefl = mix(skyRefl, planarSample, edgeMask * uReflStrength);
      }
    }
    if (uIsStreet > 0.5) {
      float curbGlow = (1.0 - smoothstep(0.02, 0.16, vTrackUv.x)) + smoothstep(0.84, 0.98, vTrackUv.x);
      float neonWave = 0.5 + 0.5 * sin(vTrackUv.y * 0.72 + vTrackWPos.x * 0.05);
      vec3 neonColor = mix(vec3(0.08, 0.76, 0.88), vec3(0.94, 0.26, 0.54), neonWave);
      totalEmissiveRadiance += neonColor * clamp(curbGlow, 0.0, 1.0) * (0.12 + uNightFactor * 0.28) * uWetness * (0.4 + 0.6 * wPuddle);
    }
    totalEmissiveRadiance += (envRefl * fresnelA * 1.06 + uSunColor * sunGlint * 1.15) * reflMask;
  }
}
if (uNightFactor > 0.04) {
  float floodWave = pow(0.5 + 0.5 * cos(vTrackUv.y * 0.96), 2.1);
  float edgeFall = 0.65 + 0.35 * sin(clamp(vTrackUv.x, 0.0, 1.0) * 3.14159);
  float floodPool = (0.34 + 0.66 * floodWave) * edgeFall * uNightFactor;
  float floodSpec = pow(max(dot(vTrackWNorm, normalize(viewDirDry + vec3(0.0, 0.85, 0.0))), 0.0), 18.0) * floodPool;
  totalEmissiveRadiance += (diffuseColor.rgb * vec3(1.0, 0.94, 0.84) * 0.52 + vec3(0.96, 0.92, 0.84) * 0.08 * (1.0 - roughnessFactor)) * floodPool;
  totalEmissiveRadiance += vec3(1.0, 0.95, 0.86) * floodSpec * 0.14;
}`
      );
  };
}

function attachPaintedRunoffShader(
  mat: THREE.MeshStandardMaterial,
  uniforms: {
    uWetness: { value: number };
    uNightFactor: { value: number };
    uHorizonColor: { value: THREE.Color };
    uIsStreet: { value: number };
    uBiomeMode: { value: number };
  },
  innerAtOne: number
): void {
  const modeKey = `${Math.round(uniforms.uIsStreet.value)}-${Math.round(uniforms.uBiomeMode.value)}-${innerAtOne}`;
  mat.customProgramCacheKey = () => `painted-runoff-fia-v1-${modeKey}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWetness = uniforms.uWetness;
    shader.uniforms.uNightFactor = uniforms.uNightFactor;
    shader.uniforms.uHorizonColor = uniforms.uHorizonColor;
    shader.uniforms.uIsStreet = uniforms.uIsStreet;
    shader.uniforms.uBiomeMode = uniforms.uBiomeMode;
    shader.uniforms.uInnerAtOne = { value: innerAtOne };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vRoUv;\nvarying vec3 vRoWPos;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvRoUv = uv;\nvRoWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uWetness;
uniform float uNightFactor;
uniform vec3 uHorizonColor;
uniform float uIsStreet;
uniform float uBiomeMode;
uniform float uInnerAtOne;
varying vec2 vRoUv;
varying vec3 vRoWPos;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float innerD = mix(vRoUv.x, 1.0 - vRoUv.x, uInnerAtOne);
float aggGrain = fract(sin(dot(floor(vRoWPos.xz * 7.0), vec2(127.1, 311.7))) * 43758.5453);
if (uIsStreet > 0.5) {
  float curbBand = 1.0 - smoothstep(0.08, 0.14, innerD);
  vec2 tile = fract(vRoWPos.xz * 0.42);
  float grout = smoothstep(0.04, 0.0, tile.x) + smoothstep(0.96, 1.0, tile.x) + smoothstep(0.04, 0.0, tile.y) + smoothstep(0.96, 1.0, tile.y);
  vec3 pave = vec3(0.21, 0.24, 0.28) * (0.9 + aggGrain * 0.16) * (1.0 - clamp(grout, 0.0, 1.0) * 0.28);
  vec3 curbCol = vec3(0.42, 0.46, 0.52);
  diffuseColor.rgb *= mix(pave, curbCol, curbBand) * 1.15;
} else {
  vec3 innerCol = uBiomeMode > 1.5 ? vec3(0.07, 0.44, 0.46) : uBiomeMode > 0.5 ? vec3(0.08, 0.38, 0.52) : vec3(0.07, 0.46, 0.35);
  vec3 midCol = uBiomeMode > 1.5 ? vec3(0.62, 0.22, 0.18) : vec3(0.58, 0.13, 0.17);
  vec3 outerCol = uBiomeMode > 1.5 ? vec3(0.82, 0.66, 0.34) : uBiomeMode > 0.5 ? vec3(0.28, 0.34, 0.42) : vec3(0.86, 0.67, 0.26);
  float fw = 0.008;
  float sep1 = smoothstep(0.15 - fw, 0.15, innerD) * (1.0 - smoothstep(0.172, 0.172 + fw, innerD));
  float sep2 = smoothstep(0.51 - fw, 0.51, innerD) * (1.0 - smoothstep(0.532, 0.532 + fw, innerD));
  float toMid = smoothstep(0.155, 0.17, innerD);
  float toOut = smoothstep(0.515, 0.53, innerD);
  float ribGrip = 0.94 + 0.06 * sin(innerD * 86.0);
  vec3 fiaBand = mix(mix(innerCol, midCol * ribGrip, toMid), outerCol, toOut);
  fiaBand = mix(fiaBand, vec3(0.95, 0.96, 0.97), clamp(sep1 + sep2, 0.0, 1.0));
  float edgeAO = mix(0.82, 1.0, smoothstep(0.0, 0.05, innerD) * smoothstep(1.0, 0.88, innerD));
  diffuseColor.rgb = diffuseColor.rgb * fiaBand * (0.94 + aggGrain * 0.12) * edgeAO;
}
if (uWetness > 0.01) {
  diffuseColor.rgb *= mix(1.0, 0.48, uWetness);
}`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
if (uWetness > 0.01) {
  roughnessFactor = mix(roughnessFactor, 0.16, uWetness * 0.85);
}`
      );
  };
}

function attachCurbCreviceAOShader(curbMat: THREE.MeshStandardMaterial): void {
  curbMat.customProgramCacheKey = () => 'curb-crevice-ao-v2';
  curbMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vCurbUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCurbUv = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vCurbUv;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float kerbEdgeAO = smoothstep(0.0, 0.14, vCurbUv.x) * smoothstep(1.0, 0.84, vCurbUv.x);
float drainSlot = smoothstep(0.88, 0.96, vCurbUv.x) * step(0.86, fract(vCurbUv.y * 2.0));
diffuseColor.rgb *= mix(0.64, 1.0, kerbEdgeAO) * (1.0 - drainSlot * 0.32);`
      );
  };
}

function attachWorldDetailRibbonShader(
  mat: THREE.MeshStandardMaterial,
  detailTex: THREE.Texture,
  cacheKey: string,
  scaleA: number,
  scaleB: number,
  contrast: number
): void {
  mat.customProgramCacheKey = () => cacheKey;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uDetailTex = { value: detailTex };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRibbonWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRibbonWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uDetailTex;
varying vec3 vRibbonWPos;
float rHash(vec2 p){ vec2 i=floor(p),f=fract(p),u=f*f*(3.0-2.0*f); return mix(mix(fract(sin(dot(i,vec2(127.1,311.7)))*43758.5),fract(sin(dot(i+vec2(1,0),vec2(127.1,311.7)))*43758.5),u.x),mix(fract(sin(dot(i+vec2(0,1),vec2(127.1,311.7)))*43758.5),fract(sin(dot(i+vec2(1,1),vec2(127.1,311.7)))*43758.5),u.x),u.y); }`
      )
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
  vec4 baseSample = texture2D(map, vMapUv);
  vec2 wUvA = vRibbonWPos.xz * ${scaleA.toFixed(4)};
  vec2 wUvB = vec2(vRibbonWPos.x * ${(scaleB * 0.866).toFixed(4)} - vRibbonWPos.z * ${(scaleB * 0.5).toFixed(4)}, vRibbonWPos.x * ${(scaleB * 0.5).toFixed(4)} + vRibbonWPos.z * ${(scaleB * 0.866).toFixed(4)});
  vec3 detA = texture2D(uDetailTex, wUvA).rgb;
  vec3 detB = texture2D(map, wUvB).rgb;
  float macroPatch = rHash(vRibbonWPos.xz * 0.045);
  vec3 blended = mix(baseSample.rgb, mix(detA, detB, 0.48), 0.72);
  blended *= (1.0 + (macroPatch - 0.5) * ${contrast.toFixed(3)});
  diffuseColor.rgb *= blended;
#endif`
      );
  };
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
  const makeStdMat = (
    opts: THREE.MeshStandardMaterialParameters,
    normalMap?: THREE.Texture,
    normalScale?: number,
    roughnessMap?: THREE.Texture,
    polyOffset?: number
  ) => {
    const p: THREE.MeshStandardMaterialParameters = { ...opts };
    if (polyOffset !== undefined) {
      p.polygonOffset = true;
      p.polygonOffsetFactor = polyOffset;
      p.polygonOffsetUnits = polyOffset;
    }
    if (!device.isMobilePhone) {
      if (normalMap) {
        p.normalMap = normalMap;
        p.normalScale = new THREE.Vector2(normalScale ?? 0.5, normalScale ?? 0.5);
      }
      if (roughnessMap) p.roughnessMap = roughnessMap;
    }
    return trackMat(new THREE.MeshStandardMaterial(p));
  };
  const addMesh = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    name?: string,
    receiveShadow = true,
    castShadow = false
  ) => {
    const m = new THREE.Mesh(trackGeo(geo), mat);
    if (name) m.name = name;
    m.receiveShadow = receiveShadow;
    m.castShadow = castShadow;
    group.add(m);
    return m;
  };
  const addInstanced = (
    imKey: string,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    scratchKey: string,
    castShadow = false,
    receiveShadow = false
  ) => {
    const sc = pool.getMatrixScratch(scratchKey);
    if (sc.count === 0) return;
    const im = pool.acquireInstancedMesh(imKey, geo, mat, sc.count);
    im.castShadow = castShadow;
    im.receiveShadow = receiveShadow;
    for (let idx = 0; idx < sc.count; idx++) im.setMatrixAt(idx, sc.list[idx]);
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    group.add(im);
  };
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

  // Pre-compute Multi-Level Overpass Viaduct Bridge Mask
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

  // 1. Sculpted Multi-Tiered 3D Terrain Mesh
  const terrain = buildTerrainSystem(track, profile, textures, bridgeMask);
  group.add(terrain.mesh);

  const rainOcclusionVolumes: RainOcclusionVolume[] = [];
  if (hasBridge) {
    for (let i = 0; i < n; i += 2) {
      if (!bridgeMask[i]) continue;
      const sp = samples[i];
      const ds = designSamples[i];
      const halfW = (ds.halfWidthLeftM + ds.halfWidthRightM) * 0.5 + 2.4;
      const yaw = Math.atan2(sp.tangent.x, sp.tangent.z);
      rainOcclusionVolumes.push({
        x: sp.position.x,
        z: sp.position.z,
        minY: bridgeFloorY[i] - 1.2,
        maxY: sp.position.y - 0.12,
        halfW,
        halfD: 9.0,
        cosY: Math.cos(yaw),
        sinY: Math.sin(yaw),
      });
    }
  }

  const waterTimeUniform = { value: 0 };
  const waterSunDirUniform = { value: new THREE.Vector3(0.45, 0.72, 0.5) };
  const waterSunColorUniform = { value: new THREE.Color(0xfff1d6) };
  const waterHorizonUniform = { value: new THREE.Color(0xa6cbe3) };
  const waterNightUniform = { value: 0 };
  const cloudCoverUniform = { value: 0.25 };

  // 1a-water. Animated Coastal Ocean / Harbor / Caldera Plane
  addCoastalWaterPlane({
    track,
    profile,
    deviceIsMobile: device.isMobileOrTablet,
    uniforms: {
      time: waterTimeUniform,
      sunDir: waterSunDirUniform,
      sunColor: waterSunColorUniform,
      horizonColor: waterHorizonUniform,
      nightFactor: waterNightUniform,
    },
    group,
    trackGeo,
    trackMat,
  });

  const dummy = new THREE.Object3D();
  const pushDummy = (scratchKey: string, x: number, y: number, z: number, yaw: number) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    pool.pushMatrixScratch(scratchKey, dummy.matrix);
  };
  const mergeAndDispose = (parts: THREE.BufferGeometry[]) => {
    const merged = mergeGeometries(parts);
    for (const p of parts) p.dispose();
    return merged;
  };
  const addSideMeshes = (
    leftGeo: THREE.BufferGeometry,
    rightGeo: THREE.BufferGeometry,
    mat: THREE.Material,
    baseName?: string,
    receiveShadow = true,
    castShadow = false
  ): [THREE.Mesh, THREE.Mesh] => [
    addMesh(leftGeo, mat, baseName ? `${baseName}_left` : undefined, receiveShadow, castShadow),
    addMesh(rightGeo, mat, baseName ? `${baseName}_right` : undefined, receiveShadow, castShadow),
  ];
  const addRibbonPair = (
    lMin: (i: number) => number,
    lMax: (i: number) => number,
    rMin: (i: number) => number,
    rMax: (i: number) => number,
    yOff: number,
    vRepeat: number,
    mat: THREE.Material,
    name?: string,
    lMask?: boolean[],
    rMask?: boolean[],
    fade = false,
    lDelta?: number | ((i: number) => number),
    rDelta?: number | ((i: number) => number)
  ) =>
    addSideMeshes(
      buildRibbonGeometry(samples, lMin, lMax, yOff, vRepeat, lMask, fade, lDelta),
      buildRibbonGeometry(samples, rMin, rMax, yOff, vRepeat, rMask, fade, rDelta),
      mat,
      name
    );

  // 1b. Continuous Verge Apron Skirt
  const vergeRepeat = track.totalLength / 10;
  const vergeMat = makeStdMat(
    { map: textures.vergeMap, color: profile.vergeTint, roughness: 0.92, metalness: 0.01 },
    profile.biome === 'desert' ? textures.sandNormalMap : textures.grassNormalMap,
    0.48,
    profile.biome === 'desert' ? undefined : textures.grassRoughnessMap,
    1
  );
  attachWorldDetailRibbonShader(
    vergeMat,
    profile.biome === 'desert' ? textures.sandMap : textures.grassMap,
    `verge-detail-v1-${profile.biome}`,
    0.16,
    0.075,
    0.18
  );
  const vergeEdge = (side: -1 | 1, idx: number, extra: number) => {
    const d = designSamples[idx];
    const half = side < 0 ? d.halfWidthLeftM : d.halfWidthRightM;
    const desired = side * (half + extra);
    const curv = samples[idx].curvature;
    const turnRadius = 1 / Math.max(0.001, Math.abs(curv));
    // Stay off the asphalt on open corners, and meet the narrowed apex
    // when the turn radius is tighter than the road is wide.
    const floor = Math.min(half + 0.35, Math.max(1.6, turnRadius * 0.88));
    return safeLateralOffset(desired, curv, floor);
  };
  const [leftVerge, rightVerge] = addRibbonPair(
    (i) => vergeEdge(-1, i, designSamples[i].curbLeftWidthM + designSamples[i].runoffLeftWidthM + 5.6),
    (i) => vergeEdge(-1, i, designSamples[i].curbLeftWidthM + designSamples[i].runoffLeftWidthM + 0.35),
    (i) => vergeEdge(1, i, designSamples[i].curbRightWidthM + designSamples[i].runoffRightWidthM + 0.35),
    (i) => vergeEdge(1, i, designSamples[i].curbRightWidthM + designSamples[i].runoffRightWidthM + 5.6),
    -0.08,
    vergeRepeat,
    vergeMat,
    'runoff_verge',
    undefined,
    undefined,
    false,
    -0.22,
    -0.22
  );

  // 1c. Organic Outer Soil & Loam Transition Skirt
  const soilMat = makeStdMat(
    {
      map: textures.soilDirtMap,
      color: profile.biome === 'desert' ? 0xd2b48c : 0xa39784,
      roughness: 0.94,
      metalness: 0.01,
    },
    profile.biome === 'desert' ? textures.sandNormalMap : textures.gravelNormalMap,
    0.58,
    profile.biome === 'desert' ? undefined : textures.gravelRoughnessMap,
    2
  );
  attachWorldDetailRibbonShader(
    soilMat,
    profile.biome === 'desert' ? textures.sandMap : textures.dirtWearMap,
    `soil-detail-v1-${profile.biome}`,
    0.14,
    0.055,
    0.22
  );
  const makeSoilOuterDelta = (sideDir: -1 | 1) => (idx: number) => {
    const s = samples[idx];
    const d = designSamples[idx];
    const hw = sideDir < 0 ? d.halfWidthLeftM : d.halfWidthRightM;
    const ro = sideDir < 0 ? d.runoffLeftWidthM : d.runoffRightWidthM;
    const lat = safeLateralOffset(sideDir * (hw + ro + 7.4), s.curvature, 0.8);
    const hDiff = terrain.sampleHeight(s.position.x + s.right.x * lat, s.position.z + s.right.z * lat) - s.position.y - 0.04;
    return THREE.MathUtils.clamp(hDiff, -0.95, 0.35);
  };
  const [leftSoilMesh, rightSoilMesh] = addRibbonPair(
    (i) => vergeEdge(-1, i, designSamples[i].runoffLeftWidthM + 7.4),
    (i) => vergeEdge(-1, i, designSamples[i].runoffLeftWidthM + 1.2),
    (i) => vergeEdge(1, i, designSamples[i].runoffRightWidthM + 1.2),
    (i) => vergeEdge(1, i, designSamples[i].runoffRightWidthM + 7.4),
    -0.12,
    track.totalLength / 8,
    soilMat,
    'runoff_soil',
    undefined,
    undefined,
    false,
    makeSoilOuterDelta(-1),
    makeSoilOuterDelta(1)
  );

  // 2. TrackDesign Multi-Subdivision Swept Asphalt Ribbon
  const vRepeatAsphalt = track.totalLength / 14;
  const neutralReflTex = new THREE.DataTexture(new Uint8Array([32, 38, 48, 255]), 1, 1, THREE.RGBAFormat);
  neutralReflTex.needsUpdate = true;
  const wetUniform = { value: 0 };
  const drynessUniform = { value: 1 };
  const rainIntensityUniform = { value: 0 };
  const puddleCoverageUniform = { value: 0 };
  const rippleSpeedUniform = { value: 0 };
  const rubberBoostUniform = { value: 0 };
  const reflMapUniform: { value: THREE.Texture } = { value: neutralReflTex };
  const reflVPUniform = { value: new THREE.Matrix4() };
  const reflStrengthUniform = { value: 0 };
  const asphaltMat = makeStdMat(
    { map: textures.asphaltMap, color: 0x8e969e, roughness: 0.78, metalness: 0.06, envMapIntensity: 1.0 },
    textures.asphaltNormalMap,
    0.58,
    textures.asphaltRoughnessMap,
    -1
  );
  const isDesert = profile.biome === 'desert';
  const isStreet = profile.biome === 'street' || design.venueType === 'street_circuit';
  const isStreetUniform = { value: isStreet ? 1.0 : 0.0 };
  const biomeModeUniform = { value: isDesert ? 2.0 : profile.biome === 'alpine' ? 1.0 : 0.0 };
  attachAsphaltEvolutionShader(asphaltMat, {
    uWetness: wetUniform,
    uDryness: drynessUniform,
    uRainIntensity: rainIntensityUniform,
    uPuddleCoverage: puddleCoverageUniform,
    uRippleSpeed: rippleSpeedUniform,
    uRubberBoost: rubberBoostUniform,
    uReflectionMap: reflMapUniform,
    uReflVP: reflVPUniform,
    uReflStrength: reflStrengthUniform,
    uTime: waterTimeUniform,
    uSunDir: waterSunDirUniform,
    uSunColor: waterSunColorUniform,
    uHorizonColor: waterHorizonUniform,
    uNightFactor: waterNightUniform,
    uCloudCover: cloudCoverUniform,
    uIsStreet: isStreetUniform,
  });
  const asphaltMesh = addMesh(
    buildSweptAsphaltGeometry(samples, design, vRepeatAsphalt, 0.02),
    asphaltMat,
    'asphalt_road'
  );

  // 3. Curbs & Runoffs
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

  const curbMat = makeStdMat(
    { map: textures.curbMap, roughness: 0.62, metalness: 0.04 },
    textures.curbNormalMap,
    0.85,
    textures.curbRoughnessMap,
    -2
  );
  attachCurbCreviceAOShader(curbMat);

  const curbRepeat = track.totalLength / 3.4;
  addSideMeshes(
    buildProfiledCurbGeometry(samples, designSamples, 'left', curbRepeat, leftCurbFinal),
    buildProfiledCurbGeometry(samples, designSamples, 'right', curbRepeat, rightCurbFinal),
    curbMat,
    'kerb'
  );

  const concreteMat = makeStdMat(
    { map: textures.concreteMap, color: 0xdbe0e6, roughness: 0.86, metalness: 0.03 },
    textures.concreteNormalMap,
    0.62,
    textures.concreteRoughnessMap,
    -1
  );
  const concreteRepeat = track.totalLength / 5.2;
  addRibbonPair(
    (i) => -(designSamples[i].halfWidthLeftM + Math.max(0.55, designSamples[i].curbLeftWidthM) + 0.52),
    (i) => -(designSamples[i].halfWidthLeftM + Math.max(0.55, designSamples[i].curbLeftWidthM) - 0.14),
    (i) => designSamples[i].halfWidthRightM + Math.max(0.55, designSamples[i].curbRightWidthM) - 0.14,
    (i) => designSamples[i].halfWidthRightM + Math.max(0.55, designSamples[i].curbRightWidthM) + 0.52,
    0.004,
    concreteRepeat,
    concreteMat,
    undefined,
    leftCurbFinal,
    rightCurbFinal
  );

  pool.resetMatrixScratch('sausageKerbs');
  const sausageStep = Math.max(1, Math.round(3.4 / segLen));
  for (let i = 0; i < n; i += sausageStep) {
    const d = designSamples[i];
    const s = samples[i];
    const yaw = Math.atan2(s.tangent.x, s.tangent.z);
    for (const side of [-1, 1] as const) {
      const kType = side < 0 ? d.curbLeftType : d.curbRightType;
      if (kType !== 'sausage') continue;
      const hw = side < 0 ? d.halfWidthLeftM : d.halfWidthRightM;
      const cw = side < 0 ? d.curbLeftWidthM : d.curbRightWidthM;
      const off = safeLateralOffset(side * (hw + cw * 0.56), s.curvature, 0.8);
      pushDummy('sausageKerbs', s.position.x + s.right.x * off, s.position.y + 0.065, s.position.z + s.right.z * off, yaw);
    }
  }
  if (pool.getMatrixScratch('sausageKerbs').count > 0) {
    const sausageGeo = pool.getGeometry('prop:sausageKerbZ', () => {
      const g = new THREE.CapsuleGeometry(0.11, 1.35, 4, 8);
      g.rotateX(Math.PI / 2);
      return g;
    });
    const sausageMat = pool.getMaterial(
      'prop:sausageKerb',
      () => new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.42, metalness: 0.08 })
    );
    addInstanced('im:sausageKerbs', sausageGeo, sausageMat, 'sausageKerbs');
  }

  const usePaintedOnly = isStreet;
  const paintedRunoffUniforms = {
    uWetness: wetUniform,
    uNightFactor: waterNightUniform,
    uHorizonColor: waterHorizonUniform,
    uIsStreet: isStreetUniform,
    uBiomeMode: biomeModeUniform,
  };
  const makePaintedRunoffMat = (innerAtOne: number) => {
    const m = makeStdMat(
      { map: textures.paintedRunoffMap, color: isStreet ? 0xdbe2ec : 0xffffff, roughness: 0.70, metalness: 0.04 },
      textures.asphaltNormalMap,
      0.45,
      textures.asphaltRoughnessMap,
      -1
    );
    attachPaintedRunoffShader(m, paintedRunoffUniforms, innerAtOne);
    return m;
  };
  const paintedRunoffMatL = makePaintedRunoffMat(1.0);
  const paintedRunoffMatR = makePaintedRunoffMat(0.0);

  const gravelTrapMat = usePaintedOnly
    ? paintedRunoffMatL
    : makeStdMat(
        {
          map: isDesert ? textures.sandMap : textures.gravelMap,
          color: isDesert ? 0xe8cfa4 : 0xc4a574,
          roughness: isDesert ? 0.93 : 0.94,
          metalness: 0.02,
        },
        isDesert ? textures.sandNormalMap : textures.gravelNormalMap,
        isDesert ? 0.72 : 0.85,
        isDesert ? undefined : textures.gravelRoughnessMap,
        -1
      );
  if (!usePaintedOnly) {
    gravelTrapMat.customProgramCacheKey = () => (isDesert ? 'desert-sand-trap-v1' : 'gravel-world-blend-v1');
    gravelTrapMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vGravWPos;\nvarying vec2 vGravUv;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvGravWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvGravUv = uv;`);
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>\nvarying vec3 vGravWPos;\nvarying vec2 vGravUv;\nfloat gNoise(vec2 p){ vec2 i=floor(p),f=fract(p),u=f*f*(3.0-2.0*f); return mix(mix(fract(sin(dot(i,vec2(127.1,311.7)))*43758.5),fract(sin(dot(i+vec2(1,0),vec2(127.1,311.7)))*43758.5),u.x),mix(fract(sin(dot(i+vec2(0,1),vec2(127.1,311.7)))*43758.5),fract(sin(dot(i+vec2(1,1),vec2(127.1,311.7)))*43758.5),u.x),u.y); }`
        )
        .replace(
          '#include <map_fragment>',
          isDesert
            ? `#ifdef USE_MAP
  vec4 sA = texture2D(map, vGravWPos.xz * 0.16);
  vec4 sB = texture2D(map, vec2(vGravWPos.x * 0.085 - vGravWPos.z * 0.065, vGravWPos.x * 0.065 + vGravWPos.z * 0.085));
  float sMix = gNoise(vGravWPos.xz * 0.055);
  vec4 sBlended = mix(sA, sB, 0.38 + sMix * 0.34);
  float windRipple = sin(vGravWPos.x * 1.45 + vGravWPos.z * 0.95 + gNoise(vGravWPos.xz * 0.4) * 2.2) * 0.045;
  float edgeAO = mix(0.86, 1.0, smoothstep(0.0, 0.16, vGravUv.x) * smoothstep(1.0, 0.84, vGravUv.x));
  diffuseColor *= vec4(sBlended.rgb * (1.0 + windRipple) * edgeAO, 1.0);
#endif`
            : `#ifdef USE_MAP
  vec4 gA = texture2D(map, vGravWPos.xz * 0.24);
  vec4 gB = texture2D(map, vec2(vGravWPos.x * 0.17 - vGravWPos.z * 0.15, vGravWPos.x * 0.15 + vGravWPos.z * 0.17));
  float gMix = gNoise(vGravWPos.xz * 0.08);
  vec4 gBlended = mix(gA, gB, 0.35 + gMix * 0.35);
  float rakeBand = sin(vGravWPos.x * 0.8 + vGravWPos.z * 0.5) * 0.055;
  float edgeAO = mix(0.88, 1.0, smoothstep(0.0, 0.14, vGravUv.x) * smoothstep(1.0, 0.86, vGravUv.x));
  diffuseColor *= vec4(gBlended.rgb * (1.0 + rakeBand) * edgeAO, 1.0);
#endif`
        );
    };
  }

  const gravelRepeat = track.totalLength / 6;
  const gravelY = usePaintedOnly ? 0.0 : -0.045;
  const leftGravelMesh = addMesh(
    buildRibbonGeometry(
      samples,
      (i) => -(designSamples[i].halfWidthLeftM + designSamples[i].curbLeftWidthM + designSamples[i].runoffLeftWidthM),
      (i) => -(designSamples[i].halfWidthLeftM + designSamples[i].curbLeftWidthM),
      gravelY,
      gravelRepeat,
      leftGravelFinal
    ),
    usePaintedOnly ? paintedRunoffMatL : gravelTrapMat,
    'runoff_gravel_left'
  );
  const rightGravelMesh = addMesh(
    buildRibbonGeometry(
      samples,
      (i) => designSamples[i].halfWidthRightM + designSamples[i].curbRightWidthM,
      (i) => designSamples[i].halfWidthRightM + designSamples[i].curbRightWidthM + designSamples[i].runoffRightWidthM,
      gravelY,
      gravelRepeat,
      rightGravelFinal
    ),
    usePaintedOnly ? paintedRunoffMatR : gravelTrapMat,
    'runoff_gravel_right'
  );

  if (!usePaintedOnly) {
    addRibbonPair(
      (i) => -(designSamples[i].halfWidthLeftM + designSamples[i].curbLeftWidthM + 0.24),
      (i) => -(designSamples[i].halfWidthLeftM + designSamples[i].curbLeftWidthM - 0.04),
      (i) => designSamples[i].halfWidthRightM + designSamples[i].curbRightWidthM - 0.04,
      (i) => designSamples[i].halfWidthRightM + designSamples[i].curbRightWidthM + 0.24,
      0.006,
      concreteRepeat,
      concreteMat,
      undefined,
      leftGravelFinal,
      rightGravelFinal
    );
  }

  const leftAsphaltRunoff = addMesh(
    buildRibbonGeometry(
      samples,
      (i) => -(designSamples[i].halfWidthLeftM + designSamples[i].curbLeftWidthM + designSamples[i].runoffLeftWidthM),
      (i) => -(designSamples[i].halfWidthLeftM + designSamples[i].curbLeftWidthM),
      0.0,
      gravelRepeat,
      leftAsphaltRunoffFinal
    ),
    paintedRunoffMatL,
    'runoff_asphalt_left'
  );
  const rightAsphaltRunoff = addMesh(
    buildRibbonGeometry(
      samples,
      (i) => designSamples[i].halfWidthRightM + designSamples[i].curbRightWidthM,
      (i) => designSamples[i].halfWidthRightM + designSamples[i].curbRightWidthM + designSamples[i].runoffRightWidthM,
      0.0,
      gravelRepeat,
      rightAsphaltRunoffFinal
    ),
    paintedRunoffMatR,
    'runoff_asphalt_right'
  );

  // 4. Armco Barriers + Concrete/SAFER Walls + Sculpted TecPro + Catch Fencing
  const leftBarrierMask = new Array<boolean>(n);
  const rightBarrierMask = new Array<boolean>(n);
  const leftConcreteMask = new Array<boolean>(n);
  const rightConcreteMask = new Array<boolean>(n);
  const leftTecproMask = new Array<boolean>(n);
  const rightTecproMask = new Array<boolean>(n);

  for (let i = 0; i < n; i++) {
    const d = designSamples[i];
    const clearL = isOffsetClearOfTrack(samples, i, -d.barrierLeftOffsetM, d.halfWidthLeftM + 2.8);
    const clearR = isOffsetClearOfTrack(samples, i, d.barrierRightOffsetM, d.halfWidthRightM + 2.8);
    leftBarrierMask[i] = clearL && d.barrierLeftType === 'armco';
    rightBarrierMask[i] = clearR && d.barrierRightType === 'armco';
    leftConcreteMask[i] = clearL && (d.barrierLeftType === 'concrete_wall' || d.barrierLeftType === 'safer');
    rightConcreteMask[i] = clearR && (d.barrierRightType === 'concrete_wall' || d.barrierRightType === 'safer');
    leftTecproMask[i] = clearL && d.barrierLeftType === 'tecpro';
    rightTecproMask[i] = clearR && d.barrierRightType === 'tecpro';
  }

  const barrierMat = makeStdMat(
    { map: textures.barrierMap, roughness: 0.38, metalness: 0.68 },
    textures.barrierNormalMap,
    0.95
  );
  const concreteWallMat = makeStdMat(
    { map: textures.concreteMap, color: 0xcbd5e1, roughness: 0.84, metalness: 0.06 },
    textures.concreteNormalMap,
    0.7,
    textures.concreteRoughnessMap
  );
  const tecproMat = trackMat(new THREE.MeshStandardMaterial({ map: textures.tecproMap, roughness: 0.48, metalness: 0.1 }));
  const fenceMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.catchFenceMap,
      transparent: true,
      alphaTest: 0.3,
      alphaToCoverage: true,
      side: THREE.DoubleSide,
      roughness: 0.42,
      metalness: 0.72,
    })
  );

  const barrierRepeat = track.totalLength / 6;
  const bCast = !device.isMobileOrTablet;
  const bRecv = !device.isMobilePhone;
  const addBarrierPair = (
    kind: 'armco' | 'concrete' | 'tecpro',
    h: number,
    lMask: boolean[],
    rMask: boolean[],
    mat: THREE.Material,
    name: string
  ) =>
    addSideMeshes(
      buildProfiledBarrierGeometry(samples, (i) => -designSamples[i].barrierLeftOffsetM, h, lMask, barrierRepeat, kind),
      buildProfiledBarrierGeometry(samples, (i) => designSamples[i].barrierRightOffsetM, h, rMask, barrierRepeat, kind),
      mat,
      name,
      bRecv,
      bCast
    );
  addBarrierPair('armco', 1.08, leftBarrierMask, rightBarrierMask, barrierMat, 'barrier_armco');
  addBarrierPair('concrete', 1.18, leftConcreteMask, rightConcreteMask, concreteWallMat, 'barrier_concrete');
  addBarrierPair('tecpro', 1.24, leftTecproMask, rightTecproMask, tecproMat, 'barrier_tecpro');

  pool.resetMatrixScratch('barrierHPosts');
  pool.resetMatrixScratch('barrierReflectors');
  const hPostStep = Math.max(2, Math.round(4.6 / segLen));
  for (let i = 0; i < n; i += hPostStep) {
    const s = samples[i];
    const yaw = Math.atan2(s.tangent.x, s.tangent.z);
    for (const side of [-1, 1]) {
      const bMask = side < 0 ? leftBarrierMask : rightBarrierMask;
      const cMask = side < 0 ? leftConcreteMask : rightConcreteMask;
      if (!bMask[i] && !cMask[i]) continue;
      const d = designSamples[i];
      const bOff = side < 0 ? -d.barrierLeftOffsetM : d.barrierRightOffsetM;
      if (bMask[i]) {
        const off = safeLateralOffset(bOff + side * 0.14, s.curvature, 3.0);
        pushDummy('barrierHPosts', s.position.x + s.right.x * off, s.position.y + 0.44, s.position.z + s.right.z * off, yaw);
      }
      if ((i / hPostStep) % 2 === 0) {
        const reflOff = safeLateralOffset(bOff - side * 0.17, s.curvature, 3.0);
        pushDummy('barrierReflectors', s.position.x + s.right.x * reflOff, s.position.y + 0.94, s.position.z + s.right.z * reflOff, yaw);
      }
    }
  }
  if (pool.getMatrixScratch('barrierHPosts').count > 0) {
    const hPostGeo = pool.getGeometry('prop:barrierIBeam', () => {
      const flangeF = new THREE.BoxGeometry(0.03, 1.32, 0.16);
      flangeF.translate(-0.065, 0, 0);
      const flangeB = new THREE.BoxGeometry(0.03, 1.32, 0.16);
      flangeB.translate(0.065, 0, 0);
      const web = new THREE.BoxGeometry(0.11, 1.32, 0.035);
      return mergeAndDispose([flangeF, flangeB, web]);
    });
    const hPostMat = pool.getMaterial(
      'prop:barrierHPost',
      () => new THREE.MeshStandardMaterial({ color: 0x717d8c, metalness: 0.78, roughness: 0.34 })
    );
    addInstanced('im:barrierHPosts', hPostGeo, hPostMat, 'barrierHPosts', !device.isMobileOrTablet, !device.isMobilePhone);
  }
  if (pool.getMatrixScratch('barrierReflectors').count > 0) {
    const reflGeo = pool.getGeometry('prop:barrierRefl', () => new THREE.BoxGeometry(0.04, 0.07, 0.12));
    const reflMat = pool.getMaterial(
      'prop:barrierRefl',
      () =>
        new THREE.MeshStandardMaterial({
          color: 0xf59e0b,
          emissive: 0xd97706,
          emissiveIntensity: 0.45,
          roughness: 0.25,
        })
    );
    addInstanced('im:barrierReflectors', reflGeo, reflMat, 'barrierReflectors');
  }

  const leftFenceMask = leftBarrierMask.map((b, i) => b || leftConcreteMask[i] || leftTecproMask[i]);
  const rightFenceMask = rightBarrierMask.map((b, i) => b || rightConcreteMask[i] || rightTecproMask[i]);
  const fenceRepeat = track.totalLength / 3.2;
  addSideMeshes(
    buildWallStripGeometry(samples, (i) => -(designSamples[i].barrierLeftOffsetM + 0.12), 2.25, 0.04, leftFenceMask, fenceRepeat, 1.08),
    buildWallStripGeometry(samples, (i) => designSamples[i].barrierRightOffsetM + 0.12, 2.25, 0.04, rightFenceMask, fenceRepeat, 1.08),
    fenceMat,
    'barrier_fence',
    false
  );

  // 4b. Perimeter Marshal & Service Access Dirt Road outside clear barrier zones
  if (!isStreet && !device.isMobilePhone) {
    const leftSvcMask = new Array<boolean>(n).fill(false);
    const rightSvcMask = new Array<boolean>(n).fill(false);
    for (let i = 0; i < n; i++) {
      const sp = samples[i];
      if (bridgeMask[i] || sp.t < 0.09 || sp.t > 0.91) continue;
      const d = designSamples[i];
      if (leftBarrierMask[i] && Math.abs(sp.curvature) < 0.018 && isOffsetClearOfTrack(samples, i, -(d.barrierLeftOffsetM + 4.8), d.halfWidthLeftM + 3.6)) {
        const lx = sp.position.x - sp.right.x * (d.barrierLeftOffsetM + 3.2);
        const lz = sp.position.z - sp.right.z * (d.barrierLeftOffsetM + 3.2);
        if (Math.abs(terrain.sampleHeight(lx, lz) - sp.position.y) < 1.1) {
          leftSvcMask[i] = true;
        }
      }
      if (rightBarrierMask[i] && Math.abs(sp.curvature) < 0.018 && isOffsetClearOfTrack(samples, i, d.barrierRightOffsetM + 4.8, d.halfWidthRightM + 3.6)) {
        const rx = sp.position.x + sp.right.x * (d.barrierRightOffsetM + 3.2);
        const rz = sp.position.z + sp.right.z * (d.barrierRightOffsetM + 3.2);
        if (Math.abs(terrain.sampleHeight(rx, rz) - sp.position.y) < 1.1) {
          rightSvcMask[i] = true;
        }
      }
    }
    const svcMat = makeStdMat(
      {
        map: textures.dirtWearMap,
        color: isDesert ? 0xc8af8a : 0x8d816f,
        roughness: 0.95,
        metalness: 0.01,
      },
      textures.terrainNormalMap,
      0.55,
      undefined,
      1
    );
    attachWorldDetailRibbonShader(svcMat, textures.soilDirtMap, `svc-road-v1-${profile.biome}`, 0.22, 0.09, 0.16);
    const makeSvcInnerY = (sideDir: -1 | 1) => (idx: number) => {
      const s = samples[idx];
      const d = designSamples[idx];
      const bOff = sideDir < 0 ? d.barrierLeftOffsetM : d.barrierRightOffsetM;
      const lat = sideDir * (bOff + 2.0);
      const h = terrain.sampleHeight(s.position.x + s.right.x * lat, s.position.z + s.right.z * lat);
      return THREE.MathUtils.clamp(h - s.position.y + 0.045, -0.9, 0.55);
    };
    const makeSvcOuterDelta = (sideDir: -1 | 1) => (idx: number) => {
      const s = samples[idx];
      const d = designSamples[idx];
      const bOff = sideDir < 0 ? d.barrierLeftOffsetM : d.barrierRightOffsetM;
      const hIn = terrain.sampleHeight(s.position.x + s.right.x * (sideDir * (bOff + 2.0)), s.position.z + s.right.z * (sideDir * (bOff + 2.0)));
      const hOut = terrain.sampleHeight(s.position.x + s.right.x * (sideDir * (bOff + 4.4)), s.position.z + s.right.z * (sideDir * (bOff + 4.4)));
      return THREE.MathUtils.clamp(hOut - hIn, -0.65, 0.65);
    };
    addSideMeshes(
      buildRibbonGeometry(
        samples,
        (i) => -(designSamples[i].barrierLeftOffsetM + 4.4),
        (i) => -(designSamples[i].barrierLeftOffsetM + 2.0),
        makeSvcInnerY(-1),
        track.totalLength / 7,
        leftSvcMask,
        false,
        makeSvcOuterDelta(-1)
      ),
      buildRibbonGeometry(
        samples,
        (i) => designSamples[i].barrierRightOffsetM + 2.0,
        (i) => designSamples[i].barrierRightOffsetM + 4.4,
        makeSvcInnerY(1),
        track.totalLength / 7,
        rightSvcMask,
        false,
        makeSvcOuterDelta(1)
      ),
      svcMat,
      'service_road'
    );
  }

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
    for (let i = 0; i < n; i += 2) {
      if (!tunnelMask[i]) continue;
      const sp = samples[i];
      const ds = designSamples[i];
      const yaw = Math.atan2(sp.tangent.x, sp.tangent.z);
      rainOcclusionVolumes.push({
        x: sp.position.x,
        z: sp.position.z,
        minY: sp.position.y - 1.0,
        maxY: sp.position.y + 5.1,
        halfW: Math.max(ds.halfWidthLeftM, ds.halfWidthRightM) + 2.4,
        halfD: 9.5,
        cosY: Math.cos(yaw),
        sinY: Math.sin(yaw),
      });
    }
  }

  pool.resetMatrixScratch('fencePosts');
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
      pushDummy('fencePosts', s.position.x + s.right.x * off, s.position.y, s.position.z + s.right.z * off, yaw + (side < 0 ? Math.PI : 0));
    }
  }
  if (pool.getMatrixScratch('fencePosts').count > 0) {
    const fPostGeo = pool.getGeometry('prop:fencePostCantilever', () => {
      const mast = new THREE.BoxGeometry(0.11, 3.35, 0.11);
      mast.translate(0, 1.675, 0);
      const topArm = new THREE.BoxGeometry(0.09, 0.95, 0.09);
      topArm.rotateZ(0.58);
      topArm.translate(-0.24, 3.68, 0);
      const gusset = new THREE.BoxGeometry(0.16, 0.18, 0.14);
      gusset.translate(-0.04, 3.25, 0);
      return mergeAndDispose([mast, topArm, gusset]);
    });
    const fPostMat = pool.getMaterial(
      'prop:fencePost',
      () => new THREE.MeshStandardMaterial({ color: 0x262f3b, metalness: 0.72, roughness: 0.38 })
    );
    addInstanced('im:fencePosts', fPostGeo, fPostMat, 'fencePosts');
  }

  // 5. Start/Finish Complex, Grid Boxes, Main Grandstand & Pit Complex + Pit Lane
  const { startLightMaterials } = buildPitAndGantryComplex({
    track,
    design,
    pool,
    textures,
    terrain,
    concreteMat,
    asphaltMat,
    deviceIsMobile: device.isMobileOrTablet,
    deviceIsMobilePhone: device.isMobilePhone,
    group,
    rainOcclusionVolumes,
    trackGeo,
    trackMat,
  });

  // 5c. Multi-Level Overpass Viaduct Bridges
  addOverpassBridges({
    hasBridge,
    bridgeMask,
    bridgeFloorY,
    samples,
    segLen,
    vRepeatAsphalt,
    barrierRepeat,
    pool,
    deviceIsMobile: device.isMobileOrTablet,
    group,
    trackGeo,
    trackMat,
  });

  // 5b & 5d. Street Skyline & Coastal Harbor Yachts
  const { cityFacadeMat, cityBeaconMat, isHistoricStreet } = addStreetSkylineAndYachts({
    track,
    profile,
    bridgeMask,
    terrain,
    textures,
    pool,
    deviceIsMobile: device.isMobileOrTablet,
    deviceIsMobilePhone: device.isMobilePhone,
    group,
  });

  // 6. Varied Multi-Layered Procedural Foliage & Trackside Props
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
    leftBarrierMask: leftBarrierMask.map((b, i) => b || leftConcreteMask[i]),
    rightBarrierMask: rightBarrierMask.map((b, i) => b || rightConcreteMask[i]),
    trackHalfWidth: TRACK_HALF_WIDTH,
    runoffHalfWidth: RUNOFF_HALF_WIDTH,
    safeLateralOffset,
    isOffsetClearOfTrack,
    floodlightLampMaterial,
  });
  group.add(propsHandle.group);

  const groundMeshesForReflPass: THREE.Object3D[] = [
    terrain.mesh,
    asphaltMesh,
    leftVerge,
    rightVerge,
    leftSoilMesh,
    rightSoilMesh,
    leftGravelMesh,
    rightGravelMesh,
    leftAsphaltRunoff,
    rightAsphaltRunoff,
  ];

  const debugOverlayGroup = buildTrackDebugOverlay(track, design, trackGeo, trackMat);
  group.add(debugOverlayGroup);

  return {
    group,
    floodlightLampMaterial,
    startLightMaterials,
    setNightModeFactor: (factor: number) => {
      floodlightLampMaterial.emissiveIntensity = factor * 4.2;
      if (cityFacadeMat) {
        cityFacadeMat.emissiveIntensity = isHistoricStreet ? factor * 0.45 : 0.12 + factor * 1.25;
      }
      if (cityBeaconMat) {
        cityBeaconMat.emissiveIntensity = 0.45 + factor * 1.85;
      }
    },
    setAtmosphere: (horizonColor, sunDir, sunColor, nightFactor, cloudCover = 0.25) => {
      terrain.updateAtmosphere(horizonColor, sunDir, sunColor, nightFactor, cloudCover);
      waterHorizonUniform.value.copy(horizonColor);
      waterSunDirUniform.value.copy(sunDir).normalize();
      waterSunColorUniform.value.copy(sunColor);
      waterNightUniform.value = nightFactor;
      cloudCoverUniform.value = cloudCover;
    },
    setWetMode: (wet: boolean) => {
      wetUniform.value = wet ? 1.0 : 0.0;
      drynessUniform.value = wet ? 0.12 : 1.0;
      rainIntensityUniform.value = wet ? 0.72 : 0.0;
      puddleCoverageUniform.value = wet ? 0.68 : 0.0;
      rippleSpeedUniform.value = wet ? 1.05 : 0.0;
      terrain.setWetMode(wet);
      asphaltMat.roughness = wet ? 0.24 : 0.76;
      asphaltMat.metalness = wet ? 0.3 : 0.07;
      asphaltMat.envMapIntensity = wet ? 1.65 : 1.05;
      asphaltMat.color.setHex(wet ? 0x9aa3ae : 0xffffff);
    },
    setSurfaceEvolution: (
      wetness: number,
      dryness: number,
      rainIntensity = 0,
      puddleCoverage = 0,
      rippleSpeed = 0.9,
      rubberBoost = 0
    ) => {
      const w = THREE.MathUtils.clamp(wetness, 0, 1);
      const d = THREE.MathUtils.clamp(dryness, 0, 1);
      wetUniform.value = w;
      drynessUniform.value = d;
      rainIntensityUniform.value = THREE.MathUtils.clamp(rainIntensity, 0, 1);
      puddleCoverageUniform.value = THREE.MathUtils.clamp(puddleCoverage, 0, 1);
      rippleSpeedUniform.value = THREE.MathUtils.clamp(rippleSpeed, 0, 2);
      rubberBoostUniform.value = THREE.MathUtils.clamp(rubberBoost, 0, 1);
      terrain.setWetMode(w > 0.35);
      asphaltMat.roughness = THREE.MathUtils.lerp(0.76, THREE.MathUtils.lerp(0.20, 0.46, d * 0.65), w);
      asphaltMat.metalness = THREE.MathUtils.lerp(0.07, 0.28, w);
      asphaltMat.envMapIntensity = THREE.MathUtils.lerp(1.05, 1.65, w);
      asphaltMat.color.setRGB(
        THREE.MathUtils.lerp(1, 0.62, w * (1 - d * 0.4)),
        THREE.MathUtils.lerp(1, 0.66, w * (1 - d * 0.4)),
        THREE.MathUtils.lerp(1, 0.71, w * (1 - d * 0.4))
      );
    },
    setReflectionTexture: (tex: THREE.Texture | null, vpMatrix?: THREE.Matrix4, strength = 0) => {
      reflMapUniform.value = tex ?? neutralReflTex;
      if (vpMatrix) {
        reflVPUniform.value.copy(vpMatrix);
      }
      reflStrengthUniform.value = tex ? THREE.MathUtils.clamp(strength, 0, 1) : 0;
    },
    setReflectionPassActive: (active: boolean) => {
      for (let i = 0; i < groundMeshesForReflPass.length; i++) {
        groundMeshesForReflPass[i].visible = !active;
      }
    },
    setTrackDebugVisible: (visible: boolean) => {
      debugOverlayGroup.visible = visible;
    },
    setRaceSignals: (flagState: RaceFlagState, weather: WeatherMode, drsActive: boolean, timeSec = 0) => {
      const sig = resolveRaceSignals({ flagState, weather, drsActive, timeSec });
      propsHandle.updateSignals(sig.marshalHex, sig.marshalEmissive, sig.drsHex, sig.drsEmissive);
    },
    updateTime: (timeSec: number, cameraPos?: THREE.Vector3) => {
      pool.shaderTimeUniform.value = timeSec;
      waterTimeUniform.value = timeSec;
      terrain.updateTime?.(timeSec);
      propsHandle.updateLod(timeSec, cameraPos);
    },
    setStartLights: (litCount: number) => {
      for (let i = 0; i < startLightMaterials.length; i++) {
        startLightMaterials[i].emissiveIntensity = i < litCount ? 3.8 : 0.0;
      }
    },
    sampleTerrainHeight: (x: number, z: number) => terrain.sampleHeight(x, z),
    rainOcclusionVolumes,
    dispose: () => {
      neutralReflTex.dispose();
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

export async function buildTrackSceneAsync(
  track: TrackData,
  textures: ProceduralTexturePack,
  externalPool?: TrackAssetPool
): Promise<TrackSceneHandle> {
  await Promise.resolve();
  return buildTrackScene(track, textures, externalPool);
}

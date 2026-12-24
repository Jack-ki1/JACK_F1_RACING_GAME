import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { resolveRaceSignals } from '../domain/raceSignals';
import {
  CIRCUIT_LAYER_NAMES,
  CircuitSceneLayers,
  extractAuthoritativeCircuitLayer,
} from '../track/CircuitLayers';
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
import { addAlpineShowcaseFeatures } from './scenery/alpineShowcaseBuilder';
import { buildPitAndGantryComplex } from './track/pitAndGantryBuilder';
import {
  buildProfiledBarrierGeometry,
  buildProfiledCurbGeometry,
  buildRibbonGeometry,
  buildSweptAsphaltGeometry,
  buildTrackDebugOverlay,
  buildWallStripGeometry,
  getRoadCamberLift,
  getRoadCamberSin,
  isOffsetClearOfTrack,
  RUNOFF_HALF_WIDTH,
  safeLateralOffset,
  TRACK_HALF_WIDTH,
} from './track/ribbonGeometry';
import { TrackAssetPool } from './trackAssetPool';

export { RUNOFF_HALF_WIDTH, TRACK_HALF_WIDTH } from './track/ribbonGeometry';

export interface TrackSceneHandle {
  group: THREE.Group;
  layers: CircuitSceneLayers;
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
  asphaltMat.customProgramCacheKey = () => 'asphalt-dynamic-evo-v11-mod01-pbr';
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
float aHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float microAggregate(vec2 p) {
  return aHash(floor(p * 18.0));
}
float aNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(aHash(i), aHash(i + vec2(1.0, 0.0)), u.x),
    mix(aHash(i + vec2(0.0, 1.0)), aHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
vec2 aRot2(vec2 p, float ca, float sa) {
  return vec2(ca * p.x - sa * p.y, sa * p.x + ca * p.y);
}
// High-frequency crushed basalt micro-height (smoothly faded at distance to prevent horizon shimmering)
float asphaltMicroHeight(vec2 xz) {
  float n1 = aNoise(xz * 6.5);
  float n2 = aNoise(xz * 19.0 + vec2(7.3, 13.1));
  float n3 = aNoise(xz * 42.0 - vec2(4.1, 9.7));
  return n1 * 0.42 + n2 * 0.36 + n3 * 0.22;
}
float asphaltWhiteLineMask() {
  float fw = max(fwidth(vTrackUv.x) * 1.15, 0.0015);
  float dL = abs(vTrackUv.x - 0.032);
  float dR = abs(vTrackUv.x - 0.968);
  float mL = 1.0 - smoothstep(0.0092 - fw, 0.0092 + fw, dL);
  float mR = 1.0 - smoothstep(0.0092 - fw, 0.0092 + fw, dR);
  float onTop = smoothstep(0.79, 0.87, vRoadCrossAO);
  float paintWear = smoothstep(0.30, 0.86, aNoise(vTrackWPos.xz * 0.28 + vec2(3.1, 7.4))) * (0.16 + vTrackSurf.x * 0.20);
  float grain = 0.92 + 0.08 * aNoise(vTrackWPos.xz * 3.8);
  return clamp((mL + mR) * onTop * grain * (1.0 - paintWear * 0.26), 0.0, 1.0);
}
float asphaltDrainSlotMask() {
  float fw = max(fwidth(vTrackUv.x) * 1.2, 0.0015);
  float dL = abs(vTrackUv.x - 0.011);
  float dR = abs(vTrackUv.x - 0.989);
  float slot = (1.0 - smoothstep(0.0040 - fw, 0.0040 + fw, dL)) + (1.0 - smoothstep(0.0040 - fw, 0.0040 + fw, dR));
  float grateBars = 0.65 + 0.35 * smoothstep(0.3, 0.7, fract(vTrackUv.y * 42.0));
  return clamp(slot * smoothstep(0.72, 0.84, vRoadCrossAO) * grateBars, 0.0, 1.0);
}
float asphaltTarOverbandMask() {
  float warp = (aNoise(vTrackWPos.xz * 0.14) - 0.5) * 0.9;
  float lineA = 1.0 - smoothstep(0.006, 0.022, abs(sin(vTrackWPos.x * 0.11 + warp)));
  float lineB = 1.0 - smoothstep(0.004, 0.016, abs(sin(vTrackWPos.z * 0.085 - warp * 1.3)));
  float gate = smoothstep(0.58, 0.82, aNoise(vTrackWPos.xz * 0.032 + vec2(9.2, 4.7)));
  return clamp(max(lineA, lineB * 0.78) * gate * smoothstep(0.78, 0.88, vRoadCrossAO), 0.0, 1.0);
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
    float rnd = aHash(cell);
    float rnd2 = aHash(cell + vec2(17.3, 41.9));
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
  // Dual-scale rotated stochastic world-space anti-tiling (zero mirror-fold seam artifacts)
  vec2 wPosRoad = vTrackWPos.xz;
  vec2 uvMacroA = aRot2(wPosRoad * 0.095, 0.887, 0.461);
  vec2 uvMacroB = aRot2(wPosRoad * 0.043 + vec2(11.3, 5.7), -0.602, 0.799);
  vec4 texPrimary = texture2D(map, vMapUv);
  vec4 texRotA = texture2D(map, uvMacroA);
  vec4 texRotB = texture2D(map, uvMacroB);
  float blendMask = smoothstep(0.22, 0.78, aNoise(wPosRoad * 0.029));
  float camDistMap = length(cameraPosition - vTrackWPos);
  float nearDetailMix = 1.0 - smoothstep(18.0, 95.0, camDistMap);
  vec3 stochAlbedo = mix(texRotA.rgb, texRotB.rgb, blendMask);
  // Subtle contrast-preserving merge with track-aligned UV texture
  vec3 meanRef = (texPrimary.rgb + stochAlbedo) * 0.5;
  vec3 mergedAlbedo = mix(texPrimary.rgb, stochAlbedo, 0.58 + 0.14 * nearDetailMix);
  vec4 sampledDiffuseColor = vec4(mix(meanRef, mergedAlbedo, 1.18), 1.0);
  // Close-range stone aggregate micro-contrast
  float stoneGrain = (asphaltMicroHeight(wPosRoad) - 0.5) * 0.11 * nearDetailMix;
  sampledDiffuseColor.rgb = clamp(sampledDiffuseColor.rgb * (1.0 + stoneGrain), 0.02, 1.0);
  diffuseColor *= sampledDiffuseColor;
#endif
`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float whiteLineM = asphaltWhiteLineMask();
float drainSlotM = asphaltDrainSlotMask();
float tarRepairM = asphaltTarOverbandMask();
float grooveDelta = vTrackUv.x - vTrackSurf.z;
float grooveDist = abs(grooveDelta);
float wheelTrackL = exp(-pow((grooveDelta + 0.062) / 0.046, 2.0));
float wheelTrackR = exp(-pow((grooveDelta - 0.062) / 0.046, 2.0));
float centerTrack = exp(-pow(grooveDelta / 0.135, 2.0));
float rubberBreakup = 0.84 + 0.32 * aNoise(vTrackWPos.xz * 0.52);
float rubberBand = clamp(((wheelTrackL + wheelTrackR) * 0.62 + centerTrack * 0.38) * rubberBreakup, 0.0, 1.0);
float cornerLoad = smoothstep(0.18, 0.82, vTrackSurf.w);
float rubberDarken = rubberBand * (0.20 + vTrackSurf.x * 0.34 + cornerLoad * 0.14 + uRubberBoost * 0.22) * (1.0 - whiteLineM * 0.78);
// Braking-zone lockup streaks just before corner apex
float brakeLeft = exp(-pow((grooveDelta + 0.056) / 0.020, 2.0));
float brakeRight = exp(-pow((grooveDelta - 0.056) / 0.020, 2.0));
float brakeMask = smoothstep(0.50, 1.0, vTrackSurf.w);
float brakeStreak = brakeMask * (brakeLeft + brakeRight) * (0.22 + 0.22 * aNoise(vTrackWPos.xz * 0.92));
// Paver machine lane joints (~3.7-4.0m passes) with slight asphalt batch shade shift
float paverLaneId = floor(vTrackUv.x * 3.0);
float paverTone = (aHash(vec2(paverLaneId, floor(vTrackUv.y * 0.25))) - 0.5) * 0.055;
float longSeam = smoothstep(0.978, 1.0, abs(sin(vTrackUv.x * 3.14159 * 3.0 + sin(vTrackWPos.x * 0.032) * 0.18))) * 0.088;
float crossJoint = smoothstep(0.993, 1.0, cos(vTrackUv.y * 2.65 + sin(vTrackUv.x * 3.14159) * 0.11)) * 0.082;
// Repaving patches with crisp dark bitumen edge band
float macroWear = (aNoise(vTrackWPos.xz * 0.017) - 0.5) * 0.12;
float patchBorder = smoothstep(0.08, 0.01, abs(vTrackSurf.y - 0.5)) * 0.072;
float patchShift = (vTrackSurf.y - 0.5) * 0.14 + macroWear + paverTone - patchBorder;
// Loose dark rubber marbles pushed off-line at corner exits & outer track shoulders
float outerBand = smoothstep(0.35, 0.495, abs(vTrackUv.x - 0.5));
float marbleSpeck = step(0.60, aNoise(vTrackWPos.xz * 3.2)) * outerBand * (0.08 + cornerLoad * 0.11);
float edgeMarbles = outerBand * (0.095 + 0.05 * aNoise(vTrackWPos.xz * 1.9)) + marbleSpeck;
float grainFine = (microAggregate(vTrackWPos.xz) - 0.5) * 0.068;
diffuseColor.rgb *= clamp(vRoadCrossAO, 0.74, 1.04);
diffuseColor.rgb *= (1.0 - rubberDarken - brakeStreak - longSeam - crossJoint - tarRepairM * 0.26 - edgeMarbles + patchShift + grainFine);
// Edge drainage slots recessed dark steel/concrete grate
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.06, 0.065, 0.075), drainSlotM * 0.82);
// Crisp FIA white boundary paint
vec3 fiaPaintCol = vec3(0.96, 0.96, 0.95) * (1.0 - edgeMarbles * 0.22 - rubberBand * 0.08);
diffuseColor.rgb = mix(diffuseColor.rgb, fiaPaintCol, whiteLineM * 0.96);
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
  float cPuddleF = asphaltPuddleField(vTrackWPos.xz);
  float cPThresh = mix(0.60, 0.38, clamp(uPuddleCoverage, 0.0, 1.0));
  float cMeniscus = smoothstep(cPThresh - 0.04, cPThresh + 0.02, cPuddleF) * (1.0 - smoothstep(cPThresh + 0.04, cPThresh + 0.16, cPuddleF));
  // Physical porosity saturation darkening without double-darkening pitch black
  float dampDarken = mix(1.0, 0.44, uWetness * (1.0 - dryGroove * 0.72));
  diffuseColor.rgb *= dampDarken * (1.0 - cMeniscus * 0.16 * uWetness);
}
float aCloud = asphaltCloudShadow(vTrackWPos.xz, uTime, uCloudCover);
diffuseColor.rgb *= (1.0 - aCloud * 0.19 * (1.0 - uNightFactor * 0.85));`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
// Distance-faded centimeter basalt micro-aggregate normal relief (keeps road sharp in chase & close cams with zero horizon shimmer)
float camDistNorm = length(cameraPosition - vTrackWPos);
float microFade = (1.0 - smoothstep(10.0, 72.0, camDistNorm)) * (1.0 - asphaltWhiteLineMask() * 0.65);
if (microFade > 0.02) {
  float eps = 0.035;
  float hC = asphaltMicroHeight(vTrackWPos.xz);
  float hX = asphaltMicroHeight(vTrackWPos.xz + vec2(eps, 0.0));
  float hZ = asphaltMicroHeight(vTrackWPos.xz + vec2(0.0, eps));
  vec3 microGradW = vec3((hC - hX) * 2.4, 0.0, (hC - hZ) * 2.4) * microFade * (1.0 - uWetness * 0.52);
  vec3 microPerturbV = normalize((viewMatrix * vec4(microGradW, 0.0)).xyz);
  normal = normalize(normal + microPerturbV * 0.24);
}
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
float tarRepairR = asphaltTarOverbandMask();
float gDeltaR = vTrackUv.x - vTrackSurf.z;
float wTrackRL = exp(-pow((gDeltaR + 0.062) / 0.046, 2.0));
float wTrackRR = exp(-pow((gDeltaR - 0.062) / 0.046, 2.0));
float rPolBand = clamp((wTrackRL + wTrackRR) * 0.62 + exp(-pow(gDeltaR / 0.135, 2.0)) * 0.38, 0.0, 1.0);
// Smooth dry rubber polishing on the ideal line vs. matte aggregate off-line
float rubberPolish = rPolBand * (0.10 + vTrackSurf.x * 0.18 + uRubberBoost * 0.12);
float patchRough = (aNoise(vTrackWPos.xz * 0.045) - 0.5) * 0.10;
float microRough = (asphaltMicroHeight(vTrackWPos.xz) - 0.5) * 0.14;
roughnessFactor = clamp(roughnessFactor - rubberPolish + patchRough + microRough, 0.30, 0.96);
// Glossy bitumen crack-sealer tar snakes catch realistic low-sun glints
roughnessFactor = mix(roughnessFactor, 0.28, tarRepairR * 0.85);
// Painted FIA track-limit lines carry smooth acrylic sheen
roughnessFactor = mix(roughnessFactor, 0.46, whiteLineR * 0.85);
if (uWetness > 0.01) {
  float dryRatio = clamp(uDryness, 0.0, 1.0);
  float dryGroove = asphaltDryGroove(abs(gDeltaR), dryRatio);
  float puddleField = asphaltPuddleField(vTrackWPos.xz);
  float pThresh = mix(0.60, 0.38, clamp(uPuddleCoverage, 0.0, 1.0));
  float puddle = smoothstep(pThresh, pThresh + 0.16, puddleField) * (1.0 - dryGroove * 0.88);
  // Hydrophobic wet rubber racing line becomes distinctly slicker than raw damp aggregate
  float offLineWetRough = mix(0.32, 0.16, uWetness * (0.5 + 0.5 * uPuddleCoverage));
  float rubberWetRough = mix(0.14, 0.06, uWetness);
  float asphaltWetRough = mix(offLineWetRough, rubberWetRough, rPolBand * (0.45 + vTrackSurf.x * 0.55));
  float grooveRough = mix(0.24, 0.68, dryRatio);
  roughnessFactor = mix(roughnessFactor, mix(mix(asphaltWetRough, grooveRough, dryGroove), 0.018, puddle), uWetness * 0.96);
}`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
vec3 viewDirDry = normalize(cameraPosition - vTrackWPos);
vec3 sunDirDry = normalize(uSunDir);
// Use micro-perturbed world normal hint so dry sun glints break across crushed basalt instead of glowing uniformly
vec3 microNHint = normalize(vTrackWNorm + vec3((asphaltMicroHeight(vTrackWPos.xz + vec2(0.04, 0.0)) - 0.5) * 0.18, 0.0, (asphaltMicroHeight(vTrackWPos.xz + vec2(0.0, 0.04)) - 0.5) * 0.18));
float dryGrazing = pow(1.0 - max(dot(viewDirDry, microNHint), 0.0), 3.9);
float camDistGlint = 1.0 - smoothstep(22.0, 120.0, length(cameraPosition - vTrackWPos));
float dryQuartz = step(0.955, microAggregate(vTrackWPos.xz * 1.62)) * max(dot(sunDirDry, microNHint), 0.0) * camDistGlint;
float dryRubberBand = exp(-pow((vTrackUv.x - vTrackSurf.z) / 0.14, 2.0));
vec3 halfDry = normalize(sunDirDry + viewDirDry);
float drySunNdotH = max(dot(microNHint, halfDry), 0.0);
float drySunLobeTight = pow(drySunNdotH, 92.0) * (0.068 + dryRubberBand * 0.135) * (0.65 + 0.35 * aNoise(vTrackWPos.xz * 0.55));
float lowSunBoost = 0.65 + 0.58 * (1.0 - smoothstep(0.08, 0.58, sunDirDry.y));
float drySheenMask = (1.0 - clamp(uWetness, 0.0, 1.0)) * (1.0 - uNightFactor * 0.80);
totalEmissiveRadiance += (uHorizonColor * dryGrazing * 0.082 + uSunColor * (dryQuartz * 0.082 + drySunLobeTight * lowSunBoost)) * drySheenMask;
if (uWetness > 0.01) {
  float wDryGroove = asphaltDryGroove(abs(vTrackUv.x - vTrackSurf.z), uDryness);
  float wField = asphaltPuddleField(vTrackWPos.xz);
  float wThresh = mix(0.60, 0.38, clamp(uPuddleCoverage, 0.0, 1.0));
  float wPuddle = smoothstep(wThresh, wThresh + 0.22, wField) * (1.0 - wDryGroove * 0.85) * uWetness;
  float glossWeight = clamp(1.0 - roughnessFactor, 0.0, 1.0);
  float glossBoost = mix(0.24, 1.0, glossWeight * glossWeight);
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
        vec3 p1 = texture2D(uReflectionMap, clamp(distUv + vec2(0.0, 0.006), vec2(0.005), vec2(0.995))).rgb;
        vec3 p2 = texture2D(uReflectionMap, clamp(distUv - vec2(0.0, 0.006), vec2(0.005), vec2(0.995))).rgb;
        vec3 planarSample = p0 * 0.58 + (p1 + p2) * 0.21;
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
  float floodPool = (0.38 + 0.62 * floodWave) * edgeFall * uNightFactor;
  float floodSpec = pow(max(dot(vTrackWNorm, normalize(viewDirDry + vec3(0.0, 0.85, 0.0))), 0.0), 18.0) * floodPool;
  totalEmissiveRadiance += (diffuseColor.rgb * vec3(1.0, 0.93, 0.82) * 0.58 + vec3(0.98, 0.92, 0.82) * 0.11 * (1.0 - roughnessFactor)) * floodPool;
  totalEmissiveRadiance += vec3(1.0, 0.94, 0.84) * floodSpec * 0.18;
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
  mat.customProgramCacheKey = () => `painted-runoff-fia-v4-mod03-${modeKey}`;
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
varying vec3 vRoWPos;
float roHash(vec2 p){ vec2 i=floor(p),f=fract(p),u=f*f*(3.0-2.0*f); return mix(mix(fract(sin(dot(i,vec2(127.1,311.7)))*43758.5),fract(sin(dot(i+vec2(1,0),vec2(127.1,311.7)))*43758.5),u.x),mix(fract(sin(dot(i+vec2(0,1),vec2(127.1,311.7)))*43758.5),fract(sin(dot(i+vec2(1,1),vec2(127.1,311.7)))*43758.5),u.x),u.y); }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float innerD = mix(vRoUv.x, 1.0 - vRoUv.x, uInnerAtOne);
float aggGrain = fract(sin(dot(floor(vRoWPos.xz * 7.5), vec2(127.1, 311.7))) * 43758.5453);
float macroWear = roHash(vRoWPos.xz * 0.11);
float roDist = length(cameraPosition - vRoWPos);
if (uIsStreet > 0.5) {
  float curbBand = 1.0 - smoothstep(0.08, 0.14, innerD);
  vec2 tile = fract(vRoWPos.xz * 0.42);
  float grout = smoothstep(0.04, 0.0, tile.x) + smoothstep(0.96, 1.0, tile.x) + smoothstep(0.04, 0.0, tile.y) + smoothstep(0.96, 1.0, tile.y);
  vec3 pave = vec3(0.21, 0.24, 0.28) * (0.9 + aggGrain * 0.16) * (1.0 - clamp(grout, 0.0, 1.0) * 0.28);
  vec3 curbCol = vec3(0.42, 0.46, 0.52);
  diffuseColor.rgb *= mix(pave, curbCol, curbBand) * 1.15;
} else {
  vec3 innerCol = uBiomeMode > 1.5 ? vec3(0.07, 0.44, 0.46) : uBiomeMode > 0.5 ? vec3(0.09, 0.48, 0.25) : vec3(0.07, 0.46, 0.35);
  vec3 midCol = uBiomeMode > 1.5 ? vec3(0.62, 0.22, 0.18) : uBiomeMode > 0.5 ? vec3(0.28, 0.31, 0.34) : vec3(0.58, 0.13, 0.17);
  vec3 outerCol = uBiomeMode > 1.5 ? vec3(0.82, 0.66, 0.34) : uBiomeMode > 0.5 ? vec3(0.38, 0.40, 0.42) : vec3(0.86, 0.67, 0.26);
  // Derivative-antialiased FIA high-friction separator lines prevent shimmering at grazing distance.
  float aa = max(0.004, fwidth(innerD) * 1.35);
  float sep1 = smoothstep(0.15 - aa, 0.15 + aa, innerD) * (1.0 - smoothstep(0.174 - aa, 0.174 + aa, innerD));
  float sep2 = smoothstep(0.51 - aa, 0.51 + aa, innerD) * (1.0 - smoothstep(0.534 - aa, 0.534 + aa, innerD));
  float toMid = smoothstep(0.155 - aa, 0.17 + aa, innerD);
  float toOut = smoothstep(0.515 - aa, 0.53 + aa, innerD);
  // High-friction transverse abrasive ribs faded beyond 85m to prevent Moire aliasing.
  float ribFade = 1.0 - smoothstep(35.0, 95.0, roDist);
  float ribGrip = 1.0 + 0.055 * ribFade * sin(innerD * 92.0);
  vec3 fiaBand = mix(mix(innerCol, midCol * ribGrip, toMid), outerCol, toOut);
  fiaBand = mix(fiaBand, vec3(0.92, 0.94, 0.96), clamp(sep1 + sep2, 0.0, 1.0) * (0.86 + macroWear * 0.14));
  // Subtle lockup/exit rubber scuff bands near inner painted shoulder.
  float scuffMask = (1.0 - smoothstep(0.06, 0.46, innerD)) * smoothstep(0.52, 0.88, roHash(vec2(vRoUv.y * 0.65, innerD * 10.0)));
  fiaBand = mix(fiaBand, vec3(0.09, 0.095, 0.105), scuffMask * 0.34);
  float edgeAO = mix(0.80, 1.0, smoothstep(0.0, 0.06, innerD) * smoothstep(1.0, 0.88, innerD));
  diffuseColor.rgb = diffuseColor.rgb * fiaBand * (0.90 + aggGrain * 0.12 + (macroWear - 0.5) * 0.10) * edgeAO;
}
if (uWetness > 0.01) {
  diffuseColor.rgb *= mix(1.0, 0.56, uWetness);
}`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor * 0.92, 0.42, 0.92);
if (uWetness > 0.01) {
  roughnessFactor = mix(roughnessFactor, 0.14, uWetness * 0.88);
}`
      );
  };
}

function attachCurbCreviceAOShader(
  curbMat: THREE.MeshStandardMaterial,
  uWetness: { value: number }
): void {
  curbMat.customProgramCacheKey = () => 'curb-crevice-ao-v4-mod03';
  curbMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWetness = uWetness;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vCurbUv;\nvarying vec3 vCurbWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCurbUv = uv;\nvCurbWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uWetness;\nvarying vec2 vCurbUv;\nvarying vec3 vCurbWPos;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float kerbEdgeAO = smoothstep(0.0, 0.16, vCurbUv.x) * smoothstep(1.0, 0.82, vCurbUv.x);
float drainSlot = smoothstep(0.88, 0.96, vCurbUv.x) * step(0.86, fract(vCurbUv.y * 2.0));
float scuff = fract(sin(dot(floor(vCurbWPos.xz * 2.4), vec2(127.1, 311.7))) * 43758.5453);
float apexScuff = smoothstep(0.10, 0.42, vCurbUv.x) * (1.0 - smoothstep(0.46, 0.72, vCurbUv.x)) * step(0.68, scuff) * 0.22;
diffuseColor.rgb *= mix(0.54, 1.0, kerbEdgeAO) * (1.0 - drainSlot * 0.38) * (1.0 - apexScuff);
if (uWetness > 0.01) {
  diffuseColor.rgb *= mix(1.0, 0.64, uWetness);
}`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
if (uWetness > 0.01) {
  roughnessFactor = mix(roughnessFactor, 0.16, uWetness * 0.86);
}`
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
  group.name = `circuit:${track.circuit.id}`;
  // Layer C added first so terrain ring meshes remain first in DFS traversal order
  const environmentGroup = new THREE.Group();
  environmentGroup.name = CIRCUIT_LAYER_NAMES.environment;
  environmentGroup.userData.circuitLayer = 'C';
  const visualGroup = new THREE.Group();
  visualGroup.name = CIRCUIT_LAYER_NAMES.visual;
  visualGroup.userData.circuitLayer = 'B';
  group.add(environmentGroup, visualGroup);
  const authoritative = extractAuthoritativeCircuitLayer(track);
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
    visualGroup.add(m);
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
    visualGroup.add(im);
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

  // 1. Sculpted Multi-Tiered 3D Terrain Mesh (Layer C: Environmental World)
  const terrain = buildTerrainSystem(track, profile, textures, bridgeMask);
  environmentGroup.add(terrain.mesh);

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
    group: environmentGroup,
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
  const sampleCamberRad = (idx: number) => designSamples[idx].camberRad;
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
    rDelta?: number | ((i: number) => number),
    camberBySample?: (i: number) => number
  ) =>
    addSideMeshes(
      buildRibbonGeometry(samples, lMin, lMax, yOff, vRepeat, lMask, fade, lDelta, undefined, camberBySample),
      buildRibbonGeometry(samples, rMin, rMax, yOff, vRepeat, rMask, fade, rDelta, undefined, camberBySample),
      mat,
      name
    );

  const isDesert = profile.biome === 'desert';
  const isStreet = profile.biome === 'street' || design.venueType === 'street_circuit';
  const vergeTintColor = new THREE.Color(profile.vergeTint);

  // 1b. Continuous Verge Apron Skirt
  const vergeRepeat = track.totalLength / 10;
  const vergeMat = makeStdMat(
    { map: textures.vergeMap, color: vergeTintColor, roughness: 0.9, metalness: 0.01 },
    isDesert ? textures.sandNormalMap : textures.grassNormalMap,
    0.45,
    isDesert ? undefined : textures.grassRoughnessMap,
    1
  );
  attachWorldDetailRibbonShader(
    vergeMat,
    isDesert ? textures.sandMap : textures.grassMap,
    `verge-detail-v2-${profile.biome}`,
    0.16,
    0.075,
    0.14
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
    -0.22,
    sampleCamberRad
  );

  // 1c. Organic Outer Loam / Soil Transition Skirt
  const soilOuterSpan = 7.4;
  const soilMat = makeStdMat(
    {
      map: textures.soilDirtMap,
      color: isDesert ? 0xd2b48c : 0xa39784,
      roughness: 0.94,
      metalness: 0.01,
    },
    textures.gravelNormalMap,
    0.58,
    textures.gravelRoughnessMap,
    2
  );
  attachWorldDetailRibbonShader(
    soilMat,
    textures.dirtWearMap,
    `soil-detail-v2-${profile.biome}`,
    0.14,
    0.055,
    0.16
  );
  const makeSoilOuterDelta = (sideDir: -1 | 1) => (idx: number) => {
    const s = samples[idx];
    const d = designSamples[idx];
    const hw = sideDir < 0 ? d.halfWidthLeftM : d.halfWidthRightM;
    const ro = sideDir < 0 ? d.runoffLeftWidthM : d.runoffRightWidthM;
    const lat = safeLateralOffset(sideDir * (hw + ro + soilOuterSpan), s.curvature, 0.8);
    const hDiff = terrain.sampleHeight(s.position.x + s.right.x * lat, s.position.z + s.right.z * lat) - s.position.y - 0.04;
    return THREE.MathUtils.clamp(hDiff, -0.95, 0.35);
  };
  const [leftSoilMesh, rightSoilMesh] = addRibbonPair(
    (i) => vergeEdge(-1, i, designSamples[i].runoffLeftWidthM + soilOuterSpan),
    (i) => vergeEdge(-1, i, designSamples[i].runoffLeftWidthM + 1.2),
    (i) => vergeEdge(1, i, designSamples[i].runoffRightWidthM + 1.2),
    (i) => vergeEdge(1, i, designSamples[i].runoffRightWidthM + soilOuterSpan),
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
  const asphaltBaseRoughness = device.isMobilePhone ? 0.84 : 1.0;
  const asphaltOpts: THREE.MeshStandardMaterialParameters = {
    map: textures.asphaltMap,
    color: 0xffffff,
    roughness: asphaltBaseRoughness,
    metalness: 0.04,
    envMapIntensity: 1.08,
  };
  if (textures.asphaltAoMap) {
    asphaltOpts.aoMap = textures.asphaltAoMap;
    asphaltOpts.aoMapIntensity = 0.22;
  }
  const asphaltMat = makeStdMat(
    asphaltOpts,
    textures.asphaltNormalMap,
    0.76,
    textures.asphaltRoughnessMap,
    -1
  );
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
    { map: textures.curbMap, roughness: device.isMobilePhone ? 0.68 : 1.0, metalness: 0.04, envMapIntensity: 0.92 },
    textures.curbNormalMap,
    0.85,
    textures.curbRoughnessMap,
    -2
  );
  attachCurbCreviceAOShader(curbMat, wetUniform);

  const curbRepeat = track.totalLength / 3.4;
  addSideMeshes(
    buildProfiledCurbGeometry(samples, designSamples, 'left', curbRepeat, leftCurbFinal),
    buildProfiledCurbGeometry(samples, designSamples, 'right', curbRepeat, rightCurbFinal),
    curbMat,
    'kerb'
  );

  const concreteMat = makeStdMat(
    { map: textures.concreteMap, color: 0xdbe0e6, roughness: device.isMobilePhone ? 0.86 : 1.0, metalness: 0.03 },
    textures.concreteNormalMap,
    0.62,
    textures.concreteRoughnessMap,
    -1
  );
  const concreteRepeat = track.totalLength / 5.2;
  addRibbonPair(
    (i) => -(designSamples[i].halfWidthLeftM + Math.max(0.55, designSamples[i].curbLeftWidthM) + 0.88),
    (i) => -(designSamples[i].halfWidthLeftM + Math.max(0.55, designSamples[i].curbLeftWidthM) - 0.14),
    (i) => designSamples[i].halfWidthRightM + Math.max(0.55, designSamples[i].curbRightWidthM) - 0.14,
    (i) => designSamples[i].halfWidthRightM + Math.max(0.55, designSamples[i].curbRightWidthM) + 0.88,
    0.004,
    concreteRepeat,
    concreteMat,
    undefined,
    leftCurbFinal,
    rightCurbFinal,
    false,
    0,
    0,
    sampleCamberRad
  );

  pool.resetMatrixScratch('sausageKerbs');
  pool.resetMatrixScratch('apexBollards');
  const pushBankedDummy = (
    scratchKey: string,
    x: number,
    y: number,
    z: number,
    yaw: number,
    camberRad: number
  ) => {
    dummy.position.set(x, y, z);
    dummy.rotation.order = 'YXZ';
    dummy.rotation.set(0, yaw, -Math.asin(THREE.MathUtils.clamp(getRoadCamberSin(camberRad), -0.35, 0.35)));
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    pool.pushMatrixScratch(scratchKey, dummy.matrix);
    dummy.rotation.order = 'XYZ';
  };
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
      const lift = getRoadCamberLift(off, d.camberRad);
      pushBankedDummy('sausageKerbs', s.position.x + s.right.x * off, s.position.y + lift + 0.048, s.position.z + s.right.z * off, yaw, d.camberRad);
      if ((Math.floor(i / sausageStep) % 2) === 0) {
        const bolOff = safeLateralOffset(side * (hw + cw + 0.34), s.curvature, 0.8);
        const bolLift = getRoadCamberLift(bolOff, d.camberRad);
        pushBankedDummy('apexBollards', s.position.x + s.right.x * bolOff, s.position.y + bolLift + 0.012, s.position.z + s.right.z * bolOff, yaw, d.camberRad);
      }
    }
  }
  const paintGeoColor = (geo: THREE.BufferGeometry, hex: number) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const count = g.attributes.position.count;
    const c = new THREE.Color(hex);
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      arr[i * 3] = c.r;
      arr[i * 3 + 1] = c.g;
      arr[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    return g;
  };
  if (pool.getMatrixScratch('sausageKerbs').count > 0) {
    const sausageGeo = pool.getGeometry('prop:sausageKerbZ_v2', () => {
      // Sculpted FIA bevel-shouldered deterrent block seated on a dark rubber anchor collar.
      const shape = new THREE.Shape();
      shape.moveTo(-0.17, 0.032);
      shape.lineTo(0.17, 0.032);
      shape.lineTo(0.11, 0.135);
      shape.lineTo(-0.11, 0.135);
      shape.closePath();
      const capRaw = new THREE.ExtrudeGeometry(shape, {
        depth: 1.44,
        bevelEnabled: true,
        bevelThickness: 0.06,
        bevelSize: 0.025,
        bevelSegments: 2,
      });
      capRaw.translate(0, 0, -0.72);
      const cap = paintGeoColor(capRaw, 0xf97316);
      capRaw.dispose();
      const rimRaw = new THREE.BoxGeometry(0.40, 0.036, 1.62);
      rimRaw.translate(0, 0.018, 0);
      const rim = paintGeoColor(rimRaw, 0x1e222a);
      rimRaw.dispose();
      return mergeAndDispose([rim, cap]);
    });
    const sausageMat = pool.getMaterial(
      'prop:sausageKerb_v2',
      () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.08 })
    );
    addInstanced('im:sausageKerbs', sausageGeo, sausageMat, 'sausageKerbs');
  }
  if (pool.getMatrixScratch('apexBollards').count > 0) {
    const bolGeo = pool.getGeometry('prop:apexBollard_v2', () => {
      const baseRaw = new THREE.CylinderGeometry(0.12, 0.145, 0.06, 8);
      baseRaw.translate(0, 0.03, 0);
      const base = paintGeoColor(baseRaw, 0x1e293b);
      baseRaw.dispose();
      const stemRaw = new THREE.CylinderGeometry(0.065, 0.08, 0.68, 8);
      stemRaw.translate(0, 0.40, 0);
      const stem = paintGeoColor(stemRaw, 0xff5a1f);
      stemRaw.dispose();
      const bandRaw = new THREE.CylinderGeometry(0.068, 0.071, 0.14, 8);
      bandRaw.translate(0, 0.56, 0);
      const band = paintGeoColor(bandRaw, 0xf8fafc);
      bandRaw.dispose();
      const capRaw = new THREE.CylinderGeometry(0.064, 0.066, 0.08, 8);
      capRaw.translate(0, 0.72, 0);
      const cap = paintGeoColor(capRaw, 0xff5a1f);
      capRaw.dispose();
      return mergeAndDispose([base, stem, band, cap]);
    });
    const bolMat = pool.getMaterial(
      'prop:apexBollardMat_v2',
      () => new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0x3f1808, emissiveIntensity: 0.18, roughness: 0.34 })
    );
    addInstanced('im:apexBollards', bolGeo, bolMat, 'apexBollards', false);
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
      { map: textures.paintedRunoffMap, color: isStreet ? 0xdbe2ec : 0xffffff, roughness: device.isMobilePhone ? 0.72 : 1.0, metalness: 0.04 },
      textures.asphaltNormalMap,
      0.48,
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
          color: isDesert ? 0xe8cfa4 : 0xcabfa8,
          roughness: device.isMobilePhone ? 0.94 : 1.0,
          metalness: 0.02,
        },
        isDesert ? textures.sandNormalMap : textures.gravelNormalMap,
        isDesert ? 0.72 : 0.85,
        isDesert ? undefined : textures.gravelRoughnessMap,
        -1
      );
  if (!usePaintedOnly) {
    gravelTrapMat.customProgramCacheKey = () => (isDesert ? 'desert-sand-trap-v2-mod03' : 'gravel-world-blend-v2-mod03');
    gravelTrapMat.onBeforeCompile = (shader) => {
      shader.uniforms.uWetness = wetUniform;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vGravWPos;\nvarying vec2 vGravUv;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvGravWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvGravUv = uv;`);
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>\nuniform float uWetness;\nvarying vec3 vGravWPos;\nvarying vec2 vGravUv;\nfloat gNoise(vec2 p){ vec2 i=floor(p),f=fract(p),u=f*f*(3.0-2.0*f); return mix(mix(fract(sin(dot(i,vec2(127.1,311.7)))*43758.5),fract(sin(dot(i+vec2(1,0),vec2(127.1,311.7)))*43758.5),u.x),mix(fract(sin(dot(i+vec2(0,1),vec2(127.1,311.7)))*43758.5),fract(sin(dot(i+vec2(1,1),vec2(127.1,311.7)))*43758.5),u.x),u.y); }`
        )
        .replace(
          '#include <map_fragment>',
          isDesert
            ? `#ifdef USE_MAP
  vec4 sA = texture2D(map, vGravWPos.xz * 0.16);
  vec4 sB = texture2D(map, vec2(vGravWPos.x * 0.085 - vGravWPos.z * 0.065, vGravWPos.x * 0.065 + vGravWPos.z * 0.085));
  float sMix = gNoise(vGravWPos.xz * 0.055);
  vec4 sBlended = mix(sA, sB, 0.38 + sMix * 0.34);
  float windRipple = sin(vGravUv.x * 34.0 + vGravWPos.x * 0.35 + gNoise(vGravWPos.xz * 0.4) * 2.2) * 0.05;
  float edgeAO = mix(0.84, 1.0, smoothstep(0.0, 0.16, vGravUv.x) * smoothstep(1.0, 0.84, vGravUv.x));
  vec3 sCol = sBlended.rgb * (1.0 + windRipple) * edgeAO;
  if (uWetness > 0.01) sCol *= mix(1.0, 0.62, uWetness);
  diffuseColor *= vec4(sCol, 1.0);
#endif`
            : `#ifdef USE_MAP
  vec4 gA = texture2D(map, vGravWPos.xz * 0.24);
  vec4 gB = texture2D(map, vec2(vGravWPos.x * 0.17 - vGravWPos.z * 0.15, vGravWPos.x * 0.15 + vGravWPos.z * 0.17));
  float gMix = gNoise(vGravWPos.xz * 0.08);
  vec4 gBlended = mix(gA, gB, 0.35 + gMix * 0.35);
  // Track-aligned lateral tractor-rake grooves across gravel trap depth.
  float rakeGroove = sin(vGravUv.x * 42.0 + gNoise(vGravWPos.xz * 0.22) * 1.4) * 0.065;
  float edgeAO = mix(0.82, 1.0, smoothstep(0.0, 0.14, vGravUv.x) * smoothstep(1.0, 0.86, vGravUv.x));
  vec3 gCol = gBlended.rgb * (1.0 + rakeGroove) * edgeAO;
  if (uWetness > 0.01) gCol *= mix(1.0, 0.58, uWetness);
  diffuseColor *= vec4(gCol, 1.0);
#endif`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
if (uWetness > 0.01) {
  roughnessFactor = mix(roughnessFactor, 0.52, uWetness * 0.7);
}`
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
      leftGravelFinal,
      true,
      0,
      undefined,
      sampleCamberRad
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
      rightGravelFinal,
      true,
      0,
      undefined,
      sampleCamberRad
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
      rightGravelFinal,
      false,
      0,
      0,
      sampleCamberRad
    );
  }

  const leftAsphaltRunoff = addMesh(
    buildRibbonGeometry(
      samples,
      (i) => -(designSamples[i].halfWidthLeftM + designSamples[i].curbLeftWidthM + designSamples[i].runoffLeftWidthM),
      (i) => -(designSamples[i].halfWidthLeftM + designSamples[i].curbLeftWidthM),
      0.0,
      gravelRepeat,
      leftAsphaltRunoffFinal,
      true,
      0,
      undefined,
      sampleCamberRad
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
      rightAsphaltRunoffFinal,
      true,
      0,
      undefined,
      sampleCamberRad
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
    { map: textures.barrierMap, roughness: 0.32, metalness: 0.82, envMapIntensity: 1.52 },
    textures.barrierNormalMap,
    0.95
  );
  const concreteWallMat = makeStdMat(
    {
      map: textures.concreteMap,
      color: 0xcbd5e1,
      roughness: !device.isMobilePhone && textures.concreteRoughnessMap ? 1.0 : 0.86,
      metalness: 0.04,
    },
    textures.concreteNormalMap,
    0.76,
    textures.concreteRoughnessMap
  );
  const tecproMat = makeStdMat(
    { map: textures.tecproMap, roughness: 0.56, metalness: 0.06, envMapIntensity: 0.9 },
    textures.tecproNormalMap,
    0.85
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
  addBarrierPair('armco', 1.48, leftBarrierMask, rightBarrierMask, barrierMat, 'barrier_armco');
  addBarrierPair('concrete', 1.72, leftConcreteMask, rightConcreteMask, concreteWallMat, 'barrier_concrete');
  addBarrierPair('tecpro', 1.62, leftTecproMask, rightTecproMask, tecproMat, 'barrier_tecpro');

  // Neutral galvanized safety coping rail along Armco/concrete barriers (TecPro retains red/white blocks)
  const topCapMat = makeStdMat(
    {
      color: 0xcbd5e1,
      map: textures.concreteMap,
      roughness: 0.45,
      metalness: 0.35,
    },
    textures.concreteNormalMap,
    0.25
  );
  const allLeftWallMask = leftBarrierMask.map((b, i) => b || leftConcreteMask[i]);
  const allRightWallMask = rightBarrierMask.map((b, i) => b || rightConcreteMask[i]);
  addSideMeshes(
    buildWallStripGeometry(
      samples,
      (i) => -(designSamples[i].barrierLeftOffsetM - 0.12),
      0.22,
      0.34,
      allLeftWallMask,
      track.totalLength / 7,
      1.52
    ),
    buildWallStripGeometry(
      samples,
      (i) => designSamples[i].barrierRightOffsetM - 0.12,
      0.22,
      0.34,
      allRightWallMask,
      track.totalLength / 7,
      1.52
    ),
    topCapMat,
    'barrier_top_cap',
    false
  );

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
        const off = safeLateralOffset(bOff + side * 0.18, s.curvature, 3.0);
        pushDummy('barrierHPosts', s.position.x + s.right.x * off, s.position.y + 0.64, s.position.z + s.right.z * off, yaw);
      }
      if ((i / hPostStep) % 2 === 0) {
        const reflOff = safeLateralOffset(bOff - side * 0.22, s.curvature, 3.0);
        pushDummy('barrierReflectors', s.position.x + s.right.x * reflOff, s.position.y + 1.48, s.position.z + s.right.z * reflOff, yaw);
      }
    }
  }
  const hPostMat = pool.getMaterial(
    'prop:barrierHPost',
    () => new THREE.MeshStandardMaterial({ color: 0x828e9c, metalness: 0.82, roughness: 0.30, envMapIntensity: 1.48 })
  );
  if (pool.getMatrixScratch('barrierHPosts').count > 0) {
    const hPostGeo = pool.getGeometry('prop:barrierIBeam', () => {
      const flangeF = new THREE.BoxGeometry(0.035, 1.72, 0.18);
      flangeF.translate(-0.075, 0, 0);
      const flangeB = new THREE.BoxGeometry(0.035, 1.72, 0.18);
      flangeB.translate(0.075, 0, 0);
      const web = new THREE.BoxGeometry(0.13, 1.72, 0.04);
      return mergeAndDispose([flangeF, flangeB, web]);
    });
    addInstanced('im:barrierHPosts', hPostGeo, hPostMat, 'barrierHPosts', false, !device.isMobilePhone);
  }
  if (pool.getMatrixScratch('barrierReflectors').count > 0) {
    const reflGeo = pool.getGeometry('prop:barrierRefl', () => new THREE.BoxGeometry(0.08, 0.12, 0.26));
    const reflMat = pool.getMaterial('prop:barrierRefl', () => {
      const m = new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.14,
        roughness: 0.22,
        metalness: 0.12,
      });
      m.userData.nightGlowBase = 0.14;
      m.userData.nightGlowMax = 1.65;
      return m;
    });
    addInstanced('im:barrierReflectors', reflGeo, reflMat, 'barrierReflectors');
  }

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
    const tunnelRoof = new THREE.Mesh(roofGeo, tunnelMat);
    tunnelRoof.name = 'tunnel_roof';
    const tunnelLeft = new THREE.Mesh(sideLGeo, tunnelMat);
    tunnelLeft.name = 'tunnel_wall_left';
    const tunnelRight = new THREE.Mesh(sideRGeo, tunnelMat);
    tunnelRight.name = 'tunnel_wall_right';
    visualGroup.add(tunnelRoof, tunnelLeft, tunnelRight);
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
    group: environmentGroup,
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
    group: environmentGroup,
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
    group: environmentGroup,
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
  environmentGroup.add(propsHandle.group);

  const disposeAlpineShowcase = addAlpineShowcaseFeatures({
    track,
    design,
    profile,
    textures,
    terrain,
    pool,
    leftFenceMask: leftBarrierMask.map((b, i) => b || leftConcreteMask[i] || leftTecproMask[i]),
    rightFenceMask: rightBarrierMask.map((b, i) => b || rightConcreteMask[i] || rightTecproMask[i]),
    isOffsetClearOfTrack,
    deviceIsMobile: device.isMobileOrTablet,
    group: environmentGroup,
    trackGeo,
    trackMat,
  });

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
  debugOverlayGroup.name = CIRCUIT_LAYER_NAMES.authoritativeDebug;
  debugOverlayGroup.userData.circuitLayer = 'A';
  group.add(debugOverlayGroup);

  const nightGlowMaterials = new Set<THREE.MeshStandardMaterial>();
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (m instanceof THREE.MeshStandardMaterial && typeof m.userData?.nightGlowMax === 'number') {
        nightGlowMaterials.add(m);
      }
    }
  });

  return {
    group,
    layers: {
      authoritative,
      visualGroup,
      environmentGroup,
      debugGroup: debugOverlayGroup,
    },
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
      nightGlowMaterials.forEach((m) => {
        const base = typeof m.userData.nightGlowBase === 'number' ? m.userData.nightGlowBase : 0;
        const max = m.userData.nightGlowMax as number;
        m.emissiveIntensity = base + factor * max;
      });
    },
    setAtmosphere: (horizonColor, sunDir, sunColor, nightFactor, cloudCover = 0.25) => {
      terrain.updateAtmosphere(horizonColor, sunDir, sunColor, nightFactor, cloudCover);
      waterHorizonUniform.value.copy(horizonColor);
      waterSunDirUniform.value.copy(sunDir).normalize();
      waterSunColorUniform.value.copy(sunColor);
      waterNightUniform.value = nightFactor;
      cloudCoverUniform.value = cloudCover;
      pool.shaderSunDirUniform.value.copy(sunDir).normalize();
      pool.shaderSunColorUniform.value.copy(sunColor);
      pool.shaderNightUniform.value = nightFactor;
    },
    setWetMode: (wet: boolean) => {
      wetUniform.value = wet ? 1.0 : 0.0;
      drynessUniform.value = wet ? 0.12 : 1.0;
      rainIntensityUniform.value = wet ? 0.72 : 0.0;
      puddleCoverageUniform.value = wet ? 0.68 : 0.0;
      rippleSpeedUniform.value = wet ? 1.05 : 0.0;
      terrain.setWetMode(wet);
      asphaltMat.roughness = asphaltBaseRoughness;
      asphaltMat.metalness = wet ? 0.22 : 0.04;
      asphaltMat.envMapIntensity = wet ? 1.68 : 1.12;
      // Avoid double-darkening wet tarmac: shader handles physical porosity saturation darkening
      asphaltMat.color.setHex(wet ? 0xe4e9ef : 0xffffff);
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
      // Keep roughness=1.0 on desktop so the roughnessMap + shader control exact physical values without double scaling
      asphaltMat.roughness = device.isMobilePhone
        ? THREE.MathUtils.lerp(0.84, THREE.MathUtils.lerp(0.22, 0.48, d * 0.65), w)
        : 1.0;
      asphaltMat.metalness = THREE.MathUtils.lerp(0.04, 0.22, w);
      asphaltMat.envMapIntensity = THREE.MathUtils.lerp(1.12, 1.68, w);
      const wetTint = 1.0 - w * (1 - d * 0.35) * 0.10;
      asphaltMat.color.setRGB(wetTint * 0.985, wetTint * 0.995, wetTint);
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
      disposeAlpineShowcase();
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

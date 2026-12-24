import * as THREE from 'three';
import { hashDeterministicFloat } from '../../simulation/Rng';

export function detRng(seed: number): number {
  return hashDeterministicFloat(seed);
}

/**
 * Prepares a BufferGeometry for safe merging: converts to non-indexed, ensures normals & uvs,
 * and paints per-vertex AO / height-gradient colors.
 */
export function bakePartForMerge(
  src: THREE.BufferGeometry,
  baseColorHex: number,
  aoBottom = 0.65,
  aoTop = 1.05,
  yMin = 0,
  yMax = 1
): THREE.BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  const pos = g.attributes.position as THREE.BufferAttribute;
  if (!g.attributes.uv) {
    const uvs = new Float32Array(pos.count * 2);
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  }
  const col = new THREE.Color(baseColorHex);
  const colors = new Float32Array(pos.count * 3);
  const invSpan = 1 / Math.max(0.01, yMax - yMin);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = Math.max(0, Math.min(1, (y - yMin) * invSpan));
    const shade = aoBottom + (aoTop - aoBottom) * t;
    colors[i * 3] = col.r * shade;
    colors[i * 3 + 1] = col.g * shade;
    colors[i * 3 + 2] = col.b * shade;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  for (const key of Object.keys(g.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv' && key !== 'color') {
      g.deleteAttribute(key);
    }
  }
  return g;
}

/**
 * Deforms a geometry's vertices with deterministic organic jitter so foliage & rocks never look like primitives.
 */
export function displaceOrganic(
  geo: THREE.BufferGeometry,
  ampX: number,
  ampY: number,
  ampZ: number,
  seed: number
): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n1 = Math.sin(x * 3.1 + y * 2.3 + seed) * Math.cos(z * 2.7 - y * 1.9 + seed * 0.7);
    const n2 = Math.cos(x * 5.7 - z * 4.9 + seed * 1.3);
    pos.setXYZ(i, x + n1 * ampX, y + n2 * ampY, z + n1 * ampZ);
  }
  geo.computeVertexNormals();
}

export interface FoliageAtmosphereUniforms {
  sunDir: { value: THREE.Vector3 };
  sunColor: { value: THREE.Color };
  nightFactor: { value: number };
}

export function attachWindSwayShader(
  mat: THREE.MeshStandardMaterial,
  windUniform: { value: number },
  swayAmp: number,
  key: string,
  atmo?: FoliageAtmosphereUniforms
): THREE.MeshStandardMaterial {
  mat.customProgramCacheKey = () => `foliage-wind-sss-v3-mod11-${key}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    shader.uniforms.uSwayAmp = { value: swayAmp };
    shader.uniforms.uSunDir = atmo?.sunDir ?? { value: new THREE.Vector3(0.5, 0.7, 0.5).normalize() };
    shader.uniforms.uSunColor = atmo?.sunColor ?? { value: new THREE.Color(0xfff4dc) };
    shader.uniforms.uNightFactor = atmo?.nightFactor ?? { value: 0 };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uWindTime;
uniform float uSwayAmp;
varying vec3 vFolWPos;
varying vec3 vFolWNorm;
varying float vFolHeight;
varying float vFolGust;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  vec3 instPos = vec3(0.0);
#ifdef USE_INSTANCING
  instPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
#endif
  float heightWeight = clamp((position.y - 0.12) * 0.28, 0.0, 1.9);
  float gustWave = sin(instPos.x * 0.022 + instPos.z * 0.018 - uWindTime * 0.62) * 0.5 + 0.5;
  float phase = instPos.x * 0.13 + instPos.z * 0.17 + uWindTime * 1.45;
  float flutter = sin(uWindTime * 3.8 + position.x * 2.7 + position.z * 2.3 + instPos.x * 0.4) * 0.22;
  float sway = (0.45 + gustWave * 0.85) * heightWeight * uSwayAmp;
  transformed.x += (sin(phase) + flutter) * sway;
  transformed.z += (cos(phase * 0.87) + flutter * 0.7) * sway * 0.74;
  vec4 wp = vec4(transformed, 1.0);
  vec3 wn = objectNormal;
#ifdef USE_INSTANCING
  wp = instanceMatrix * wp;
  wn = mat3(instanceMatrix) * wn;
#endif
  vFolWPos = (modelMatrix * wp).xyz;
  vec3 worldN = normalize(mat3(modelMatrix) * wn);
  // Soften sharp flat-card/low-poly foliage normals upward toward hemisphere sky
  vFolWNorm = normalize(mix(worldN, vec3(0.0, 1.0, 0.0), 0.36));
  vFolHeight = clamp(position.y * 0.22, 0.0, 1.0);
  vFolGust = gustWave;
}`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uNightFactor;
varying vec3 vFolWPos;
varying vec3 vFolWNorm;
varying float vFolHeight;
varying float vFolGust;`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
{
  vec3 viewDirF = normalize(cameraPosition - vFolWPos);
  vec3 sDirF = normalize(uSunDir);
  float backLit = pow(max(dot(viewDirF, -sDirF), 0.0), 2.8);
  float wrapSun = clamp(dot(normalize(vFolWNorm), sDirF) * 0.48 + 0.52, 0.0, 1.0);
  float gustLift = 0.88 + vFolGust * 0.24;
  float sss = (backLit * 0.64 + wrapSun * 0.19) * (0.28 + 0.72 * vFolHeight) * gustLift * (1.0 - uNightFactor * 0.86);
  // Warm golden-olive chlorophyll transmission tint for backlit leaves & grass tips
  vec3 transTint = mix(vec3(0.92, 1.06, 0.68), vec3(1.08, 0.96, 0.66), 1.0 - clamp(sDirF.y * 2.2, 0.0, 1.0));
  totalEmissiveRadiance += diffuseColor.rgb * uSunColor * transTint * sss * 0.88;
}`
      );
  };
  return mat;
}

export function attachSpectatorCrowdShader(
  mat: THREE.MeshStandardMaterial,
  timeUniform: { value: number }
): THREE.MeshStandardMaterial {
  mat.customProgramCacheKey = () => 'spectator-crowd-v2-mod12';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uCrowdTime = timeUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uCrowdTime;
varying float vFlashSeed;
varying float vSpecHeight;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  vec3 instP = vec3(0.0);
#ifdef USE_INSTANCING
  instP = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
#endif
  float seed = fract(sin(dot(instP.xz, vec2(12.9898, 78.233))) * 43758.5453);
  vFlashSeed = seed;
  vSpecHeight = position.y;
  float mexicanWave = pow(max(0.0, sin(instP.z * 0.14 - uCrowdTime * 1.85 + instP.x * 0.11)), 2.2);
  float cheerBob = abs(sin(uCrowdTime * (2.6 + seed * 3.1) + seed * 29.0)) * 0.055;
  float swayPhase = uCrowdTime * (2.4 + seed * 2.1) + seed * 41.0;
  float torsoMask = smoothstep(0.26, 0.88, position.y);
  float armCheer = smoothstep(0.62, 0.96, position.y) * smoothstep(0.14, 0.30, abs(position.x));
  transformed.y += (mexicanWave * 0.14 + cheerBob) * torsoMask + armCheer * (0.04 + 0.05 * mexicanWave);
  transformed.x += sin(swayPhase) * 0.032 * torsoMask;
  transformed.z += cos(swayPhase * 0.72) * 0.018 * torsoMask;
}`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uCrowdTime;
varying float vFlashSeed;
varying float vSpecHeight;`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
float flashWin = pow(max(0.0, sin(uCrowdTime * (3.9 + vFlashSeed * 2.3) + vFlashSeed * 173.0)), 64.0);
float upperZone = smoothstep(0.58, 0.94, vSpecHeight);
vec3 flashHue = mix(vec3(1.0, 0.96, 0.88), vec3(0.84, 0.94, 1.0), fract(vFlashSeed * 7.31));
totalEmissiveRadiance += flashHue * flashWin * upperZone * 2.1;`
      );
  };
  return mat;
}

export function attachClothWaveShader(
  mat: THREE.MeshStandardMaterial,
  windUniform: { value: number },
  mode: 'roof' | 'pole',
  key: string
): THREE.MeshStandardMaterial {
  mat.side = THREE.DoubleSide;
  mat.customProgramCacheKey = () => `cloth-wave-v1-${mode}-${key}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uClothTime = windUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uClothTime;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  vec3 instP = vec3(0.0);
#ifdef USE_INSTANCING
  instP = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
#endif
  float phase = instP.x * 0.21 + instP.z * 0.19 + position.y * 1.1;
${
  mode === 'roof'
    ? `  float pin = smoothstep(0.0, 0.92, max(0.0, position.z));
  float ripple = sin(position.z * 6.4 - uClothTime * 6.6 + phase) * 0.135
               + sin(position.z * 11.2 - uClothTime * 9.4 + position.y * 3.1) * 0.045;
  transformed.x += ripple * pin;
  transformed.y -= 0.055 * pin * pin;`
    : `  float midBelly = sin(clamp((position.y + 1.29) / 2.58, 0.0, 1.0) * 3.14159);
  float edgePin = smoothstep(-0.56, 0.42, position.z);
  float flutter = sin(position.y * 3.2 - uClothTime * 5.2 + phase) * 0.085
                + cos(position.z * 5.4 + uClothTime * 4.1 + phase) * 0.035;
  transformed.x += flutter * midBelly * (0.28 + 0.72 * edgePin);`
}
}`
      );
  };
  return mat;
}


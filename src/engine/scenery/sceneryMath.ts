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

export function attachWindSwayShader(
  mat: THREE.MeshStandardMaterial,
  windUniform: { value: number },
  swayAmp: number,
  key: string
): THREE.MeshStandardMaterial {
  mat.customProgramCacheKey = () => `foliage-wind-${key}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    shader.uniforms.uSwayAmp = { value: swayAmp };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uWindTime;
uniform float uSwayAmp;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  vec3 instPos = vec3(0.0);
#ifdef USE_INSTANCING
  instPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
#endif
  float heightWeight = clamp((position.y - 1.4) * 0.22, 0.0, 1.8);
  float phase = instPos.x * 0.13 + instPos.z * 0.17 + uWindTime * 1.45;
  transformed.x += sin(phase) * heightWeight * uSwayAmp;
  transformed.z += cos(phase * 0.87) * heightWeight * uSwayAmp * 0.72;
}`
      );
  };
  return mat;
}

export function attachSpectatorCrowdShader(
  mat: THREE.MeshStandardMaterial,
  timeUniform: { value: number }
): THREE.MeshStandardMaterial {
  mat.customProgramCacheKey = () => 'spectator-crowd-v1';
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
  float wave = max(0.0, sin(instP.z * 0.18 - uCrowdTime * 2.1 + instP.x * 0.12));
  float cheer = abs(sin(uCrowdTime * (3.2 + seed * 2.4) + seed * 19.0)) * 0.045;
  float torsoMask = smoothstep(0.28, 0.85, position.y);
  transformed.y += (wave * 0.11 + cheer) * torsoMask;
  transformed.x += sin(uCrowdTime * 3.8 + seed * 31.0) * 0.025 * torsoMask;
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
float flashWin = pow(max(0.0, sin(uCrowdTime * 4.7 + vFlashSeed * 137.0)), 48.0);
float upperZone = smoothstep(0.55, 0.92, vSpecHeight);
totalEmissiveRadiance += vec3(1.0, 0.96, 0.88) * flashWin * upperZone * 2.4;`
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


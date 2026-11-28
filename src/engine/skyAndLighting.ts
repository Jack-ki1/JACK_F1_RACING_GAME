import * as THREE from 'three';
import { GraphicsQuality, TimePreset, WeatherMode } from '../types/racing';

interface LightingConfig {
  zenith: THREE.Color;
  horizon: THREE.Color;
  cloudTint: THREE.Color;
  sunColor: THREE.Color;
  sunIntensity: number;
  sunElevationDeg: number;
  sunAzimuthDeg: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  fogDensity: number;
  exposure: number;
  nightFactor: number;
}

const PRESETS: Record<Exclude<TimePreset, 'Auto'>, LightingConfig> = {
  Dawn: {
    zenith: new THREE.Color('#3b5f8f'),
    horizon: new THREE.Color('#f4b487'),
    cloudTint: new THREE.Color('#ffd3b0'),
    sunColor: new THREE.Color('#ffad70'),
    sunIntensity: 1.95,
    sunElevationDeg: 11,
    sunAzimuthDeg: 75,
    hemiSky: new THREE.Color('#9cb8d9'),
    hemiGround: new THREE.Color('#5a5143'),
    hemiIntensity: 0.78,
    fogDensity: 0.00052,
    exposure: 1.08,
    nightFactor: 0.25,
  },
  Day: {
    zenith: new THREE.Color('#4a86c6'),
    horizon: new THREE.Color('#cfe0ee'),
    cloudTint: new THREE.Color('#ffffff'),
    sunColor: new THREE.Color('#fff5e0'),
    sunIntensity: 2.45,
    sunElevationDeg: 44,
    sunAzimuthDeg: 44,
    hemiSky: new THREE.Color('#a8cbe8'),
    hemiGround: new THREE.Color('#526942'),
    hemiIntensity: 0.88,
    fogDensity: 0.00038,
    exposure: 1.1,
    nightFactor: 0.0,
  },
  Dusk: {
    zenith: new THREE.Color('#253154'),
    horizon: new THREE.Color('#e38660'),
    cloudTint: new THREE.Color('#ff9d76'),
    sunColor: new THREE.Color('#ff8547'),
    sunIntensity: 1.75,
    sunElevationDeg: 8,
    sunAzimuthDeg: 255,
    hemiSky: new THREE.Color('#6f7ea8'),
    hemiGround: new THREE.Color('#3b3332'),
    hemiIntensity: 0.65,
    fogDensity: 0.00058,
    exposure: 1.04,
    nightFactor: 0.72,
  },
  Night: {
    zenith: new THREE.Color('#070c18'),
    horizon: new THREE.Color('#16233b'),
    cloudTint: new THREE.Color('#283854'),
    sunColor: new THREE.Color('#8eb5ec'),
    sunIntensity: 0.68,
    sunElevationDeg: 35,
    sunAzimuthDeg: 210,
    hemiSky: new THREE.Color('#324870'),
    hemiGround: new THREE.Color('#18201c'),
    hemiIntensity: 0.56,
    fogDensity: 0.00068,
    exposure: 1.16,
    nightFactor: 1.0,
  },
};

export function resolveTimePreset(preset: TimePreset): Exclude<TimePreset, 'Auto'> {
  if (preset !== 'Auto') return preset;
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 8) return 'Dawn';
  if (hour >= 8 && hour < 17) return 'Day';
  if (hour >= 17 && hour < 20) return 'Dusk';
  return 'Day';
}

export interface SkyLightingRig {
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  carHeadlight: THREE.SpotLight;
  nightFactor: number;
  applyPreset: (preset: TimePreset, renderer: THREE.WebGLRenderer, weather?: WeatherMode) => void;
  setShadowQuality: (quality: GraphicsQuality) => void;
  updateAnchor: (carPos: THREE.Vector3, carForward: THREE.Vector3) => void;
  dispose: () => void;
}

export function createSkyAndLighting(
  scene: THREE.Scene,
  isSoftwareGl: boolean
): SkyLightingRig {
  const skyUniforms = {
    topColor: { value: new THREE.Color('#4a86c6') },
    bottomColor: { value: new THREE.Color('#cfe0ee') },
    cloudColor: { value: new THREE.Color('#ffffff') },
    cloudCover: { value: 0.42 },
    sunDir: { value: new THREE.Vector3(0.5, 0.7, 0.5).normalize() },
    sunColor: { value: new THREE.Color('#fff5e0') },
    uTime: { value: 0 },
    nightFactor: { value: 0 },
  };

  const skyGeo = new THREE.SphereGeometry(5800, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 bottomColor;
      uniform vec3 cloudColor;
      uniform float cloudCover;
      uniform vec3 sunDir;
      uniform vec3 sunColor;
      uniform float uTime;
      uniform float nightFactor;
      varying vec3 vWorldDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float amp = 0.5;
        for (int i = 0; i < 4; i++) {
          v += amp * noise2(p);
          p *= 2.05;
          amp *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(bottomColor, topColor, pow(h, 0.52));

        // Subtle starfield at night/dusk
        if (nightFactor > 0.35 && dir.y > 0.08) {
          vec2 starUv = floor(dir.xz / (dir.y + 0.35) * 140.0);
          float sVal = hash21(starUv);
          if (sVal > 0.994) {
            float starAlpha = smoothstep(0.35, 0.95, nightFactor) * smoothstep(0.08, 0.35, dir.y);
            col += vec3(0.85, 0.92, 1.0) * starAlpha * (0.4 + 0.6 * fract(sVal * 100.0));
          }
        }

        // Atmospheric Rayleigh horizon warmth & sun disc glow
        float sunDot = max(dot(dir, sunDir), 0.0);
        col += sunColor * pow(sunDot, 16.0) * 0.24 * (1.0 - nightFactor * 0.75);
        col += sunColor * pow(sunDot, 52.0) * 0.35 * (1.0 - nightFactor * 0.65);
        col += sunColor * pow(sunDot, 420.0) * 1.1;

        // Soft drifting volumetric-style sky clouds above horizon
        if (dir.y > 0.025) {
          vec2 uv = dir.xz / (dir.y + 0.14) * 1.4 + vec2(uTime * 0.008, uTime * 0.004);
          float n = fbm(uv + vec2(1.7, 3.2));
          float mask = smoothstep(0.66 - cloudCover * 0.35, 0.88, n) * smoothstep(0.025, 0.2, dir.y);
          vec3 litCloud = mix(cloudColor * 0.8, cloudColor, pow(sunDot, 3.0) * 0.5 + 0.5);
          col = mix(col, litCloud, mask * 0.68);
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  scene.add(skyDome);

  const fog = new THREE.FogExp2(0xcfe0ee, 0.00038);
  scene.fog = fog;

  const hemiLight = new THREE.HemisphereLight(0xa8cbe8, 0x526942, 0.88);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff5e0, 2.45);
  sunLight.castShadow = !isSoftwareGl;
  sunLight.shadow.mapSize.width = 1024;
  sunLight.shadow.mapSize.height = 1024;
  const d = 46;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.camera.near = 5;
  sunLight.shadow.camera.far = 360;
  sunLight.shadow.bias = -0.00035;
  sunLight.shadow.normalBias = 0.02;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Night track illumination cone ahead of car
  const carHeadlight = new THREE.SpotLight(0xfff7e6, 0, 120, Math.PI / 4, 0.55, 1.2);
  carHeadlight.castShadow = false;
  scene.add(carHeadlight);
  scene.add(carHeadlight.target);

  const sunDirOffset = new THREE.Vector3(60, 110, 60);
  const lastShadowAnchor = new THREE.Vector3(Infinity, Infinity, Infinity);
  let currentNightFactor = 0;

  const overcastTint = new THREE.Color('#8e9baa');
  const wetTint = new THREE.Color('#5a6775');

  const applyPreset = (preset: TimePreset, renderer: THREE.WebGLRenderer, weather: WeatherMode = 'Dry') => {
    const resolved = preset === 'Auto' ? resolveAutoTime() : preset;
    const cfg = PRESETS[resolved];

    const zenith = cfg.zenith.clone();
    const horizon = cfg.horizon.clone();
    const cloudCol = cfg.cloudTint.clone();
    let sunMul = 1.0;
    let fogMul = 1.0;
    let cover = 0.42;

    if (weather === 'Overcast') {
      zenith.lerp(overcastTint, 0.55);
      horizon.lerp(overcastTint, 0.45);
      cloudCol.lerp(overcastTint, 0.45);
      sunMul = 0.55;
      fogMul = 1.45;
      cover = 0.78;
    } else if (weather === 'Wet') {
      zenith.lerp(wetTint, 0.72);
      horizon.lerp(wetTint, 0.65);
      cloudCol.lerp(wetTint, 0.6);
      sunMul = 0.42;
      fogMul = 1.95;
      cover = 0.92;
    }

    skyUniforms.topColor.value.copy(zenith);
    skyUniforms.bottomColor.value.copy(horizon);
    skyUniforms.cloudColor.value.copy(cloudCol);
    skyUniforms.cloudCover.value = cover;
    skyUniforms.sunColor.value.copy(cfg.sunColor);

    const elevRad = THREE.MathUtils.degToRad(cfg.sunElevationDeg);
    const azimRad = THREE.MathUtils.degToRad(cfg.sunAzimuthDeg);
    const sx = Math.cos(elevRad) * Math.sin(azimRad);
    const sy = Math.sin(elevRad);
    const sz = Math.cos(elevRad) * Math.cos(azimRad);
    skyUniforms.sunDir.value.set(sx, sy, sz).normalize();
    sunDirOffset.set(sx * 165, sy * 165, sz * 165);

    fog.color.copy(horizon);
    fog.density = cfg.fogDensity * fogMul;
    scene.background = horizon.clone();

    sunLight.color.copy(cfg.sunColor);
    sunLight.intensity = cfg.sunIntensity * sunMul;
    hemiLight.color.copy(cfg.hemiSky);
    hemiLight.groundColor.copy(cfg.hemiGround);
    hemiLight.intensity = cfg.hemiIntensity * (weather === 'Wet' ? 0.85 : 1.0);

    renderer.toneMappingExposure = cfg.exposure;
    currentNightFactor = cfg.nightFactor;
    skyUniforms.nightFactor.value = cfg.nightFactor;
    carHeadlight.intensity = cfg.nightFactor > 0.45 ? cfg.nightFactor * 48 : 0;
  };

  function resolveAutoTime(): Exclude<TimePreset, 'Auto'> {
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 7) return 'Dawn';
    if (hour >= 7 && hour < 18) return 'Day';
    if (hour >= 18 && hour < 20) return 'Dusk';
    return 'Day';
  }

  const setShadowQuality = (quality: GraphicsQuality) => {
    if (isSoftwareGl) {
      sunLight.castShadow = false;
      return;
    }
    sunLight.castShadow = quality !== 'Performance';
    const targetSize = quality === 'High' ? 2048 : 1024;
    if (sunLight.shadow.mapSize.width !== targetSize) {
      sunLight.shadow.mapSize.width = targetSize;
      sunLight.shadow.mapSize.height = targetSize;
      sunLight.shadow.map?.dispose();
      sunLight.shadow.map = null;
      sunLight.shadow.needsUpdate = true;
    }
  };

  return {
    sunLight,
    hemiLight,
    carHeadlight,
    get nightFactor() {
      return currentNightFactor;
    },
    applyPreset,
    setShadowQuality,
    updateAnchor: (carPos: THREE.Vector3, carForward: THREE.Vector3) => {
      skyUniforms.uTime.value = performance.now() * 0.001;
      skyDome.position.set(carPos.x, 0, carPos.z);

      if (carPos.distanceToSquared(lastShadowAnchor) > 0.0025) {
        lastShadowAnchor.copy(carPos);
        sunLight.position.copy(carPos).add(sunDirOffset);
        sunLight.target.position.copy(carPos);
        sunLight.target.updateMatrixWorld();
      }

      if (carHeadlight.intensity > 0) {
        carHeadlight.position.set(carPos.x, carPos.y + 1.1, carPos.z);
        carHeadlight.target.position.set(
          carPos.x + carForward.x * 34,
          carPos.y - 0.5,
          carPos.z + carForward.z * 34
        );
        carHeadlight.target.updateMatrixWorld();
      }
    },
    dispose: () => {
      skyGeo.dispose();
      skyMat.dispose();
    },
  };
}

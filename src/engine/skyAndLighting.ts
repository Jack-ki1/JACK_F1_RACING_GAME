import * as THREE from 'three';
import { GraphicsQuality, TimePreset, WeatherMode } from '../types/racing';
import { getDeviceProfile, shouldEnableShadows } from './deviceProfile';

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
    zenith: new THREE.Color('#2c4e82'),
    horizon: new THREE.Color('#f7a97e'),
    cloudTint: new THREE.Color('#ffd0ae'),
    sunColor: new THREE.Color('#ffaa66'),
    sunIntensity: 2.05,
    sunElevationDeg: 11,
    sunAzimuthDeg: 75,
    hemiSky: new THREE.Color('#9ab8df'),
    hemiGround: new THREE.Color('#5a4e42'),
    hemiIntensity: 0.82,
    fogDensity: 0.00048,
    exposure: 1.09,
    nightFactor: 0.25,
  },
  Day: {
    zenith: new THREE.Color('#2d6fc4'),
    horizon: new THREE.Color('#c8e1f5'),
    cloudTint: new THREE.Color('#ffffff'),
    sunColor: new THREE.Color('#fff4dc'),
    sunIntensity: 2.55,
    sunElevationDeg: 43,
    sunAzimuthDeg: 46,
    hemiSky: new THREE.Color('#9fd0f5'),
    hemiGround: new THREE.Color('#4f6642'),
    hemiIntensity: 0.92,
    fogDensity: 0.00034,
    exposure: 1.12,
    nightFactor: 0.0,
  },
  Dusk: {
    zenith: new THREE.Color('#21244d'),
    horizon: new THREE.Color('#f27d5c'),
    cloudTint: new THREE.Color('#ff9b75'),
    sunColor: new THREE.Color('#ff7b47'),
    sunIntensity: 1.85,
    sunElevationDeg: 7.5,
    sunAzimuthDeg: 254,
    hemiSky: new THREE.Color('#6a74ad'),
    hemiGround: new THREE.Color('#3b2f35'),
    hemiIntensity: 0.68,
    fogDensity: 0.00052,
    exposure: 1.07,
    nightFactor: 0.72,
  },
  Night: {
    zenith: new THREE.Color('#060a16'),
    horizon: new THREE.Color('#13223b'),
    cloudTint: new THREE.Color('#253757'),
    sunColor: new THREE.Color('#8eb5ec'),
    sunIntensity: 0.74,
    sunElevationDeg: 35,
    sunAzimuthDeg: 210,
    hemiSky: new THREE.Color('#324b78'),
    hemiGround: new THREE.Color('#171f1d'),
    hemiIntensity: 0.6,
    fogDensity: 0.00062,
    exposure: 1.18,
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
  horizonColor: THREE.Color;
  sunDirection: THREE.Vector3;
  sunColor: THREE.Color;
  applyPreset: (preset: TimePreset, renderer: THREE.WebGLRenderer, weather?: WeatherMode) => void;
  setShadowQuality: (quality: GraphicsQuality) => void;
  updateAnchor: (carPos: THREE.Vector3, carForward: THREE.Vector3) => void;
  dispose: () => void;
}

export function createSkyAndLighting(
  scene: THREE.Scene,
  isSoftwareGl: boolean
): SkyLightingRig {
  const profile = getDeviceProfile();
  const fbmOctaves = profile.isMobileOrTablet ? 2 : 3;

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

  const skyGeo = new THREE.SphereGeometry(5800, profile.isMobileOrTablet ? 24 : 32, profile.isMobileOrTablet ? 14 : 20);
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
        for (int i = 0; i < ${fbmOctaves}; i++) {
          v += amp * noise2(p);
          p *= 2.05;
          amp *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(bottomColor, topColor, sqrt(h));

        // Subtle starfield at night/dusk
        if (nightFactor > 0.35 && dir.y > 0.08) {
          vec2 starUv = floor(dir.xz / (dir.y + 0.35) * 140.0);
          float sVal = hash21(starUv);
          if (sVal > 0.994) {
            float starAlpha = smoothstep(0.35, 0.95, nightFactor) * smoothstep(0.08, 0.35, dir.y);
            col += vec3(0.85, 0.92, 1.0) * starAlpha * (0.4 + 0.6 * fract(sVal * 100.0));
          }
        }

        // Atmospheric Rayleigh+Mie horizon warmth & crisp solar corona
        // Fade sun scatter smoothly to zero at dir.y == 0 so fogged terrain horizon blends with zero seam
        float horizonBlend = smoothstep(-0.02, 0.14, dir.y);
        float sunDot = max(dot(dir, sunDir), 0.0);
        float horizonBand = pow(1.0 - h, 4.2) * horizonBlend;
        col += sunColor * horizonBand * (0.14 + 0.24 * pow(sunDot, 3.0)) * (1.0 - nightFactor * 0.68);
        col += sunColor * pow(sunDot, 14.0) * 0.26 * (1.0 - nightFactor * 0.72) * horizonBlend;
        col += sunColor * pow(sunDot, 64.0) * 0.42 * (1.0 - nightFactor * 0.6);
        col += sunColor * pow(sunDot, 480.0) * 1.25;

        // Dual-layer GTA coastal clouds: wispy upper cirrus + silver-lined cumulus deck
        if (dir.y > 0.02) {
          float horFade = smoothstep(0.02, 0.22, dir.y);
          vec2 cirrusUv = dir.xz / (dir.y + 0.28) * vec2(0.85, 2.1) + vec2(uTime * 0.004, uTime * 0.002);
          float cirrusN = fbm(cirrusUv + vec2(4.1, 1.3));
          float cirrusMask = smoothstep(0.58 - cloudCover * 0.22, 0.86, cirrusN) * horFade * 0.34;
          col = mix(col, mix(cloudColor, sunColor, 0.28), cirrusMask);

          vec2 uv = dir.xz / (dir.y + 0.14) * 1.35 + vec2(uTime * 0.0085, uTime * 0.0042);
          float n = fbm(uv + vec2(1.7, 3.2));
          float mask = smoothstep(0.64 - cloudCover * 0.34, 0.87, n) * horFade;
          float silverLining = pow(sunDot, 5.0) * (1.0 - smoothstep(0.68, 0.88, n)) * 0.55;
          vec3 litCloud = mix(cloudColor * 0.72, cloudColor * 1.06 + sunColor * silverLining, pow(sunDot, 2.5) * 0.55 + 0.45);
          col = mix(col, litCloud, mask * 0.74);
        }

        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  scene.add(skyDome);

  const fog = new THREE.FogExp2(0xc8e1f5, 0.00034);
  scene.fog = fog;

  const hemiLight = new THREE.HemisphereLight(0x9fd0f5, 0x4f6642, 0.92);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff4dc, 2.55);
  sunLight.castShadow = shouldEnableShadows('Auto', isSoftwareGl, profile);
  const initShadowSize = profile.isMobileOrTablet ? 512 : 1024;
  sunLight.shadow.mapSize.width = initShadowSize;
  sunLight.shadow.mapSize.height = initShadowSize;
  const d = profile.isMobileOrTablet ? 34 : 46;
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

  // Opposite-azimuth cool sky bounce fill (no shadows, adds crisp 3D shading on cars & towers)
  const bounceFillLight = new THREE.DirectionalLight(0x8bb8e8, 0.36);
  bounceFillLight.castShadow = false;
  bounceFillLight.position.set(-70, 50, -70);
  scene.add(bounceFillLight);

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
    bounceFillLight.color.copy(cfg.hemiSky);
    bounceFillLight.intensity = (resolved === 'Night' ? 0.22 : 0.36) * (weather === 'Wet' ? 0.8 : 1.0);
    bounceFillLight.position.set(-sx * 85, 55, -sz * 85);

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
    const enabled = shouldEnableShadows(quality, isSoftwareGl, profile);
    sunLight.castShadow = enabled;
    if (!enabled) return;

    const targetSize =
      quality === 'High'
        ? profile.isMobilePhone
          ? 512
          : profile.isTablet
            ? 1024
            : 2048
        : profile.isMobileOrTablet
          ? 512
          : 1024;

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
    get horizonColor() {
      return skyUniforms.bottomColor.value;
    },
    get sunDirection() {
      return skyUniforms.sunDir.value;
    },
    get sunColor() {
      return skyUniforms.sunColor.value;
    },
    applyPreset,
    setShadowQuality,
    updateAnchor: (carPos: THREE.Vector3, carForward: THREE.Vector3) => {
      skyUniforms.uTime.value = performance.now() * 0.001;
      skyDome.position.set(carPos.x, 0, carPos.z);

      if (sunLight.castShadow && carPos.distanceToSquared(lastShadowAnchor) > 0.25) {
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
      bounceFillLight.dispose();
    },
  };
}

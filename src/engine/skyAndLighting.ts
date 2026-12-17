import * as THREE from 'three';
import { resolveWeatherProfile } from '../domain/weather';
import { GraphicsQuality, TimePreset, WeatherMode } from '../types/racing';
import { getDeviceProfile, shouldEnableShadows } from './deviceProfile';
import { VenueBiome } from './terrainBuilder';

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

type PresetTuple = [
  zenith: string,
  horizon: string,
  cloudTint: string,
  sunColor: string,
  sunIntensity: number,
  sunElevationDeg: number,
  sunAzimuthDeg: number,
  hemiSky: string,
  hemiGround: string,
  hemiIntensity: number,
  fogDensity: number,
  exposure: number,
  nightFactor: number,
];

const mkPreset = (t: PresetTuple): LightingConfig => ({
  zenith: new THREE.Color(t[0]),
  horizon: new THREE.Color(t[1]),
  cloudTint: new THREE.Color(t[2]),
  sunColor: new THREE.Color(t[3]),
  sunIntensity: t[4],
  sunElevationDeg: t[5],
  sunAzimuthDeg: t[6],
  hemiSky: new THREE.Color(t[7]),
  hemiGround: new THREE.Color(t[8]),
  hemiIntensity: t[9],
  fogDensity: t[10],
  exposure: t[11],
  nightFactor: t[12],
});

const PRESET_TUPLES: Record<Exclude<TimePreset, 'Auto'>, PresetTuple> = {
  Dawn: ['#214275', '#efa47a', '#ffd0ae', '#ffaa66', 2.35, 11, 75, '#8cb1de', '#4d4136', 0.64, 0.00044, 1.05, 0.25],
  Morning: ['#275b9e', '#dce6ee', '#fff5e6', '#ffe2b4', 2.75, 22, 95, '#9fc8ec', '#425138', 0.68, 0.00038, 1.04, 0.06],
  Day: ['#1e54a3', '#c9dff4', '#ffffff', '#fff7e6', 3.42, 37, 52, '#96cbf5', '#3f4b30', 0.68, 0.00022, 1.08, 0.0],
  Overcast: ['#5a6a7d', '#9aa6b4', '#bcc6d0', '#dce4ec', 1.68, 28, 130, '#98a7b8', '#363e38', 0.84, 0.00052, 1.02, 0.12],
  GoldenRain: ['#33425c', '#c89c78', '#d2b093', '#ffba73', 2.32, 12, 242, '#8c98ac', '#38332c', 0.68, 0.00056, 1.06, 0.22],
  Sunset: ['#1f2c58', '#ee8d5c', '#ffb587', '#ff8f4d', 2.45, 10, 248, '#7b86ba', '#3a2e2b', 0.6, 0.00046, 1.05, 0.52],
  Dusk: ['#1b1f47', '#e87555', '#ff9b75', '#ff7b47', 2.15, 8, 254, '#6470ab', '#32272c', 0.56, 0.00048, 1.04, 0.72],
  Night: ['#050914', '#13223b', '#253858', '#9ec2f5', 1.08, 38, 210, '#3d5c92', '#1a2220', 0.68, 0.00052, 1.18, 1.0],
};

const PRESETS = Object.fromEntries(
  (Object.entries(PRESET_TUPLES) as [Exclude<TimePreset, 'Auto'>, PresetTuple][]).map(([k, v]) => [k, mkPreset(v)])
) as Record<Exclude<TimePreset, 'Auto'>, LightingConfig>;

export function resolveTimePreset(preset: TimePreset): Exclude<TimePreset, 'Auto'> {
  if (preset !== 'Auto') return preset;
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 8) return 'Dawn';
  if (hour >= 8 && hour < 11) return 'Morning';
  if (hour >= 11 && hour < 16) return 'Day';
  if (hour >= 16 && hour < 18) return 'Sunset';
  if (hour >= 18 && hour < 20) return 'Dusk';
  return 'Day';
}

export interface SkyLightingRig {
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  carHeadlight: THREE.SpotLight;
  nightFactor: number;
  readonly horizonColor: THREE.Color;
  readonly sunDirection: THREE.Vector3;
  readonly sunColor: THREE.Color;
  readonly cloudCover: number;
  applyPreset: (preset: TimePreset, renderer: THREE.WebGLRenderer, weather?: WeatherMode, biome?: VenueBiome) => void;
  applyProgressiveDuskToNight: (
    startPreset: TimePreset,
    progress01: number,
    renderer: THREE.WebGLRenderer,
    weather?: WeatherMode,
    biome?: VenueBiome
  ) => void;
  setShadowQuality: (quality: GraphicsQuality) => void;
  updateAnchor: (carPos: THREE.Vector3, carForward: THREE.Vector3) => void;
  dispose: () => void;
}

export function createSkyAndLighting(
  scene: THREE.Scene,
  isSoftwareGl: boolean
): SkyLightingRig {
  const profile = getDeviceProfile();
  const fbmOctaves = profile.isMobileOrTablet ? 3 : 5;

  const skyUniforms = {
    topColor: { value: new THREE.Color('#4a86c6') },
    bottomColor: { value: new THREE.Color('#cfe0ee') },
    cloudColor: { value: new THREE.Color('#ffffff') },
    cloudCover: { value: 0.42 },
    sunDir: { value: new THREE.Vector3(0.5, 0.7, 0.5).normalize() },
    sunColor: { value: new THREE.Color('#fff5e0') },
    uTime: { value: 0 },
    nightFactor: { value: 0 },
    uLightning: { value: 0 },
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
      uniform float uLightning;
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

        // Crisp pinpoint starfield at night/dusk
        if (nightFactor > 0.32 && dir.y > 0.06) {
          vec2 starGrid = dir.xz / (dir.y + 0.35) * 340.0;
          vec2 sCell = floor(starGrid);
          vec2 sFract = fract(starGrid) - 0.5;
          float sVal = hash21(sCell);
          if (sVal > 0.992) {
            vec2 jitter = vec2(hash21(sCell + 13.7), hash21(sCell + 41.3)) * 0.45 - 0.225;
            float dist = length(sFract - jitter);
            float pointMask = smoothstep(0.28, 0.03, dist);
            float starAlpha = smoothstep(0.32, 0.95, nightFactor) * smoothstep(0.06, 0.32, dir.y) * pointMask;
            col += vec3(0.88, 0.94, 1.0) * starAlpha * (0.45 + 0.65 * fract(sVal * 100.0));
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

        // Dual-layer sculpted cumulus + high cirrus clouds with sunward underside shading
        if (dir.y > 0.02) {
          float horFade = smoothstep(0.02, 0.22, dir.y);
          vec2 cirrusUv = dir.xz / (dir.y + 0.28) * vec2(0.85, 2.1) + vec2(uTime * 0.0035, uTime * 0.0018);
          float cirrusN = fbm(cirrusUv + vec2(4.1, 1.3));
          float cirrusMask = smoothstep(0.58 - cloudCover * 0.22, 0.86, cirrusN) * horFade * 0.28;
          col = mix(col, mix(cloudColor, sunColor, 0.26), cirrusMask);

          vec2 uv = dir.xz / (dir.y + 0.16) * 1.28 + vec2(uTime * 0.007, uTime * 0.0035);
          float n = fbm(uv + vec2(1.7, 3.2));
          float nSun = fbm(uv + vec2(1.7, 3.2) + sunDir.xz * 0.036);
          float mask = smoothstep(0.58 - cloudCover * 0.34, 0.85, n) * horFade;
          float selfShade = smoothstep(-0.08, 0.14, n - nSun);
          float thickCore = smoothstep(0.60, 0.90, n);
          float silverLining = pow(sunDot, 5.5) * (1.0 - smoothstep(0.62, 0.86, n)) * 0.62;
          vec3 cloudUnder = cloudColor * mix(vec3(0.42, 0.50, 0.62), vec3(0.66, 0.72, 0.80), 1.0 - thickCore * 0.65);
          vec3 cloudTop = cloudColor * 1.06 + sunColor * silverLining;
          float sunFace = clamp((1.0 - selfShade * 0.75) * (0.48 + 0.52 * pow(sunDot, 1.6)), 0.0, 1.0);
          vec3 litCloud = mix(cloudUnder, cloudTop, sunFace);
          col = mix(col, litCloud, mask * 0.86);
          if (uLightning > 0.005) {
            float stormEdge = (1.0 - smoothstep(0.45, 0.92, n)) * 0.5 + 0.5;
            col += vec3(0.76, 0.88, 1.0) * uLightning * (0.26 + mask * stormEdge * 0.92) * smoothstep(0.02, 0.42, dir.y);
          }
        }

        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  scene.add(skyDome);

  const fog = new THREE.FogExp2(0xc8e1f5, 0.00022);
  scene.fog = fog;

  const hemiLight = new THREE.HemisphereLight(0x8bc4f2, 0x3b4e32, 0.64);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff2d6, 3.1);
  sunLight.castShadow = shouldEnableShadows('Auto', isSoftwareGl, profile);
  const initShadowSize = profile.isMobilePhone ? 512 : profile.isTablet ? 1024 : 2048;
  sunLight.shadow.mapSize.width = initShadowSize;
  sunLight.shadow.mapSize.height = initShadowSize;
  let shadowFrustumHalf = profile.isMobilePhone ? 12 : profile.isTablet ? 28 : 44;
  sunLight.shadow.camera.left = -shadowFrustumHalf;
  sunLight.shadow.camera.right = shadowFrustumHalf;
  sunLight.shadow.camera.top = shadowFrustumHalf;
  sunLight.shadow.camera.bottom = -shadowFrustumHalf;
  sunLight.shadow.camera.near = 5;
  sunLight.shadow.camera.far = 420;
  sunLight.shadow.bias = -0.00014;
  sunLight.shadow.normalBias = 0.01;
  sunLight.shadow.radius = 1.6;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Opposite-azimuth cool sky bounce fill (no shadows, adds crisp 3D shading on cars & towers)
  const bounceFillLight = new THREE.DirectionalLight(0x8bb8e8, 0.38);
  bounceFillLight.castShadow = false;
  bounceFillLight.position.set(-70, 50, -70);
  scene.add(bounceFillLight);

  // Night track illumination cone ahead of car
  const carHeadlight = new THREE.SpotLight(0xfff6e5, 0, 155, Math.PI / 3.8, 0.55, 1.15);
  carHeadlight.castShadow = false;
  scene.add(carHeadlight);
  scene.add(carHeadlight.target);

  const sunDirOffset = new THREE.Vector3(60, 110, 60);
  const _shadowRight = new THREE.Vector3();
  const _shadowUp = new THREE.Vector3();
  const _shadowFwd = new THREE.Vector3();
  const _worldUp = new THREE.Vector3(0, 1, 0);
  let currentNightFactor = 0;
  let currentWeather: WeatherMode = 'Dry';
  let baseSunIntensity = 3.1;
  let baseHemiIntensity = 0.64;

  const _sceneBgColor = new THREE.Color('#c8e1f5');
  const overcastTint = new THREE.Color('#8e9baa');
  const drizzleTint = new THREE.Color('#6d7d8e');
  const rainTint = new THREE.Color('#3a4858');
  const stormTint = new THREE.Color('#1c2733');
  const streetRainTint = new THREE.Color('#1d2b3e');
  const clearingTint = new THREE.Color('#b7c6d4');
  const desertHorizonTint = new THREE.Color('#ead2ab');
  const alpineHorizonTint = new THREE.Color('#cde3f7');
  const desertGround = new THREE.Color('#705a40');
  const alpineGround = new THREE.Color('#2e462d');
  const streetGround = new THREE.Color('#3e454e');
  const parklandGround = new THREE.Color('#4d5434');

  const envCache = new Map<string, THREE.WebGLRenderTarget>();
  let pmremGen: THREE.PMREMGenerator | null = null;

  const getOrBakeOutdoorEnv = (
    renderer: THREE.WebGLRenderer,
    cacheKey: string,
    zenith: THREE.Color,
    horizon: THREE.Color,
    ground: THREE.Color,
    sunColor: THREE.Color,
    sunDir: THREE.Vector3,
    nightFactor: number,
    cloudCover: number
  ): THREE.Texture => {
    const cached = envCache.get(cacheKey);
    if (cached) return cached.texture;

    if (!pmremGen) {
      pmremGen = new THREE.PMREMGenerator(renderer);
      pmremGen.compileEquirectangularShader();
    }

    const W = 64;
    const H = 32;
    const data = new Uint8Array(W * H * 4);
    const tmp = new THREE.Color();
    const sDir = sunDir.clone().normalize();
    const hazeMix = Math.min(1, cloudCover * 0.55);

    for (let y = 0; y < H; y++) {
      const v = (y + 0.5) / H; // 0 = bottom (-Y), 1 = top (+Y) in DataTexture with flipY = false / default
      const phi = (1 - v) * Math.PI; // 0 = +Y zenith, PI = -Y nadir
      const sinPhi = Math.sin(phi);
      const cosPhi = Math.cos(phi);

      for (let x = 0; x < W; x++) {
        const u = (x + 0.5) / W;
        const theta = u * Math.PI * 2;
        const dx = -sinPhi * Math.sin(theta);
        const dy = cosPhi;
        const dz = -sinPhi * Math.cos(theta);

        if (dy >= 0) {
          const skyT = Math.sqrt(Math.max(0, dy));
          tmp.copy(horizon).lerp(zenith, skyT);
          tmp.lerp(horizon, hazeMix * 0.24 * (1 - skyT));
          const sunDot = Math.max(0, dx * sDir.x + dy * sDir.y + dz * sDir.z);
          const sunBloom = (Math.pow(sunDot, 12) * 0.35 + Math.pow(sunDot, 96) * 0.85) * (1 - nightFactor * 0.65);
          tmp.r += sunColor.r * sunBloom;
          tmp.g += sunColor.g * sunBloom;
          tmp.b += sunColor.b * sunBloom;
        } else {
          const gT = Math.min(1, Math.pow(-dy, 0.45));
          tmp.copy(horizon).lerp(ground, gT);
        }

        const off = (y * W + x) * 4;
        tmp.convertLinearToSRGB();
        data[off] = Math.max(0, Math.min(255, Math.round(tmp.r * 255)));
        data[off + 1] = Math.max(0, Math.min(255, Math.round(tmp.g * 255)));
        data[off + 2] = Math.max(0, Math.min(255, Math.round(tmp.b * 255)));
        data[off + 3] = 255;
      }
    }

    const eqTex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
    eqTex.mapping = THREE.EquirectangularReflectionMapping;
    eqTex.colorSpace = THREE.SRGBColorSpace;
    eqTex.magFilter = THREE.LinearFilter;
    eqTex.minFilter = THREE.LinearFilter;
    eqTex.generateMipmaps = false;
    eqTex.needsUpdate = true;

    const rt = pmremGen.fromEquirectangular(eqTex);
    eqTex.dispose();
    envCache.set(cacheKey, rt);
    return rt.texture;
  };

  const applyPreset = (
    preset: TimePreset,
    renderer: THREE.WebGLRenderer,
    weather: WeatherMode = 'Dry',
    biome?: VenueBiome
  ) => {
    const resolved = preset === 'Auto' ? resolveAutoTime() : preset;
    const cfg = PRESETS[resolved];

    const zenith = cfg.zenith.clone();
    const horizon = cfg.horizon.clone();
    const cloudCol = cfg.cloudTint.clone();
    const groundCol = cfg.hemiGround.clone();
    let sunMul = 1.0;
    let fogMul = 1.0;
    let cover = 0.42;
    let exposureBoost = 0;

    if (biome === 'desert') {
      if (resolved === 'Day' || resolved === 'Dawn') {
        horizon.lerp(desertHorizonTint, 0.16);
      }
      groundCol.lerp(desertGround, resolved === 'Night' ? 0.25 : 0.78);
      fogMul *= 1.14;
      sunMul *= 1.04;
    } else if (biome === 'alpine') {
      if (resolved === 'Day') {
        horizon.lerp(alpineHorizonTint, 0.14);
      }
      groundCol.lerp(alpineGround, resolved === 'Night' ? 0.2 : 0.72);
      fogMul *= 1.08;
    } else if (biome === 'street') {
      groundCol.lerp(streetGround, resolved === 'Night' ? 0.35 : 0.76);
      if (resolved === 'Night' || resolved === 'Dusk') exposureBoost = 0.03;
    } else if (biome === 'parkland') {
      groundCol.lerp(parklandGround, resolved === 'Night' ? 0.2 : 0.65);
    }

    const wp = resolveWeatherProfile(weather);
    currentWeather = wp.id;
    const isWarmLowSun = resolved === 'GoldenRain' || resolved === 'Sunset' || resolved === 'Dawn';

    if (wp.id === 'Overcast') {
      zenith.lerp(overcastTint, isWarmLowSun ? 0.5 : 0.78);
      horizon.lerp(overcastTint, isWarmLowSun ? 0.42 : 0.7);
      cloudCol.lerp(overcastTint, 0.8);
      sunMul *= 0.42;
      fogMul *= wp.fogMultiplier * 0.85;
      cover = 0.97;
    } else if (wp.id === 'Drizzle') {
      zenith.lerp(drizzleTint, isWarmLowSun ? 0.48 : 0.72);
      horizon.lerp(drizzleTint, isWarmLowSun ? 0.4 : 0.62);
      cloudCol.lerp(overcastTint, 0.55);
      sunMul *= 0.58;
      fogMul *= 1.85;
      cover = 0.9;
    } else if (wp.id === 'Wet') {
      zenith.lerp(rainTint, isWarmLowSun ? 0.62 : 0.86);
      horizon.lerp(rainTint, isWarmLowSun ? 0.55 : 0.8);
      cloudCol.lerp(stormTint, 0.62);
      sunMul *= 0.28 * (isWarmLowSun ? 1.2 : 1.0);
      fogMul *= 2.35;
      cover = 0.98;
    } else if (wp.id === 'HeavyRain') {
      zenith.lerp(stormTint, isWarmLowSun ? 0.82 : 0.96);
      horizon.lerp(stormTint, isWarmLowSun ? 0.74 : 0.92);
      cloudCol.lerp(stormTint, 0.9);
      sunMul *= 0.1 * (isWarmLowSun ? 1.25 : 1.0);
      fogMul *= wp.fogMultiplier * 1.45;
      cover = 1;
    } else if (wp.id === 'PostRain') {
      zenith.lerp(clearingTint, isWarmLowSun ? 0.22 : 0.36);
      horizon.lerp(cfg.sunColor, isWarmLowSun ? 0.28 : 0.18);
      cloudCol.lerp(cfg.sunColor, 0.34);
      sunMul *= 0.92;
      fogMul *= 1.05;
      cover = 0.42;
    } else {
      fogMul *= 0.62;
      cover = Math.min(cover, 0.12);
      sunMul *= 1.06;
    }

    if (biome === 'street' && (wp.id === 'Wet' || wp.id === 'HeavyRain' || wp.id === 'Drizzle')) {
      zenith.lerp(streetRainTint, wp.id === 'HeavyRain' ? 0.52 : 0.38);
      horizon.lerp(streetRainTint, wp.id === 'HeavyRain' ? 0.44 : 0.32);
      fogMul *= 0.84;
    }

    skyUniforms.topColor.value.copy(zenith);
    skyUniforms.bottomColor.value.copy(horizon);
    skyUniforms.cloudColor.value.copy(cloudCol);
    skyUniforms.cloudCover.value = cover;
    skyUniforms.sunColor.value.copy(cfg.sunColor);

    const { sx, sz } = applySunAngles(cfg.sunElevationDeg, cfg.sunAzimuthDeg);

    fog.color.copy(horizon);
    fog.density = cfg.fogDensity * fogMul;
    _sceneBgColor.copy(horizon);
    scene.background = _sceneBgColor;

    const envKey = `${resolved}:${wp.id}:${biome ?? 'default'}`;
    scene.environment = getOrBakeOutdoorEnv(
      renderer,
      envKey,
      zenith,
      horizon,
      groundCol,
      cfg.sunColor,
      skyUniforms.sunDir.value,
      cfg.nightFactor,
      cover
    );

    sunLight.color.copy(cfg.sunColor);
    baseSunIntensity = cfg.sunIntensity * sunMul;
    sunLight.intensity = baseSunIntensity;
    hemiLight.color.copy(cfg.hemiSky);
    hemiLight.groundColor.copy(groundCol);
    baseHemiIntensity =
      cfg.hemiIntensity *
      (wp.id === 'Overcast' ? 1.16 : wp.isWet ? 0.84 + wp.dryingLineContrast * 0.14 : 1.0);
    hemiLight.intensity = baseHemiIntensity;
    bounceFillLight.color.copy(cfg.hemiSky).lerp(new THREE.Color(0xffe0b2), cfg.nightFactor * 0.72);
    bounceFillLight.intensity = (resolved === 'Night' ? 0.42 : 0.38) * (wp.isWet ? 0.88 : 1.0);
    bounceFillLight.position.set(-sx * 85, 55, -sz * 85);

    renderer.toneMappingExposure = cfg.exposure + exposureBoost;
    currentNightFactor = cfg.nightFactor;
    skyUniforms.nightFactor.value = cfg.nightFactor;
    skyUniforms.uLightning.value = 0;
    carHeadlight.intensity = cfg.nightFactor > 0.42 ? cfg.nightFactor * 68 : 0;
  };

  function applySunAngles(elevDeg: number, azimDeg: number): { sx: number; sz: number } {
    const elevRad = THREE.MathUtils.degToRad(elevDeg);
    const azimRad = THREE.MathUtils.degToRad(azimDeg);
    const sx = Math.cos(elevRad) * Math.sin(azimRad);
    const sy = Math.sin(elevRad);
    const sz = Math.cos(elevRad) * Math.cos(azimRad);
    skyUniforms.sunDir.value.set(sx, sy, sz).normalize();
    sunDirOffset.set(sx * 165, sy * 165, sz * 165);
    return { sx, sz };
  }

  function resolveAutoTime(): Exclude<TimePreset, 'Auto'> {
    return resolveTimePreset('Auto');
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

    const targetFrustum =
      quality === 'High'
        ? profile.isMobilePhone
          ? 14
          : profile.isTablet
            ? 24
            : 34
        : profile.isMobilePhone
          ? 12
          : profile.isTablet
            ? 28
            : 46;

    if (Math.abs(shadowFrustumHalf - targetFrustum) > 0.1) {
      shadowFrustumHalf = targetFrustum;
      sunLight.shadow.camera.left = -targetFrustum;
      sunLight.shadow.camera.right = targetFrustum;
      sunLight.shadow.camera.top = targetFrustum;
      sunLight.shadow.camera.bottom = -targetFrustum;
      sunLight.shadow.camera.updateProjectionMatrix();
    }
    sunLight.shadow.radius = quality === 'High' ? 2.1 : 1.35;

    if (sunLight.shadow.mapSize.width !== targetSize) {
      sunLight.shadow.mapSize.width = targetSize;
      sunLight.shadow.mapSize.height = targetSize;
      sunLight.shadow.map?.dispose();
      sunLight.shadow.map = null;
      sunLight.shadow.needsUpdate = true;
    }
  };

  const _progZenith = new THREE.Color();
  const _progHorizon = new THREE.Color();
  const _progCloud = new THREE.Color();
  const _progGround = new THREE.Color();
  const _progSun = new THREE.Color();
  const _progHemi = new THREE.Color();
  let lastProgKey = '';

  const applyProgressiveDuskToNight = (
    startPreset: TimePreset,
    progress01: number,
    renderer: THREE.WebGLRenderer,
    weather: WeatherMode = 'Dry',
    biome?: VenueBiome
  ) => {
    const tStep = Math.max(0, Math.min(12, Math.round(progress01 * 12)));
    const resolvedStart = startPreset === 'Auto' ? resolveAutoTime() : startPreset;
    const wp = resolveWeatherProfile(weather);
    currentWeather = wp.id;
    const key = `${resolvedStart}:${tStep}:${wp.id}:${biome ?? 'default'}`;
    if (key === lastProgKey) return;
    lastProgKey = key;

    const t = tStep / 12;
    const startCfg = PRESETS[resolvedStart];
    const endCfg = PRESETS.Night;

    _progZenith.copy(startCfg.zenith).lerp(endCfg.zenith, t);
    _progHorizon.copy(startCfg.horizon).lerp(endCfg.horizon, t);
    _progCloud.copy(startCfg.cloudTint).lerp(endCfg.cloudTint, t);
    _progGround.copy(startCfg.hemiGround).lerp(endCfg.hemiGround, t);
    _progSun.copy(startCfg.sunColor).lerp(endCfg.sunColor, t);
    _progHemi.copy(startCfg.hemiSky).lerp(endCfg.hemiSky, t);

    let sunMul = 1.0;
    let fogMul = 1.0;
    let cover = wp.cloudCover;
    if (wp.id === 'Overcast') {
      _progZenith.lerp(overcastTint, 0.72);
      _progHorizon.lerp(overcastTint, 0.62);
      _progCloud.lerp(overcastTint, 0.7);
      sunMul *= 0.42;
      fogMul *= wp.fogMultiplier * 0.85;
    } else if (wp.id === 'Drizzle') {
      _progZenith.lerp(drizzleTint, 0.66);
      _progHorizon.lerp(drizzleTint, 0.52);
      _progCloud.lerp(overcastTint, 0.5);
      sunMul *= 0.58;
      fogMul *= 1.7;
    } else if (wp.id === 'PostRain') {
      _progZenith.lerp(clearingTint, 0.28);
      _progHorizon.lerp(clearingTint, 0.18);
      _progCloud.lerp(startCfg.sunColor, 0.2);
      sunMul *= 0.9;
      fogMul *= 1.05;
    } else if (wp.isWet) {
      const stormCol = wp.id === 'HeavyRain' ? stormTint : rainTint;
      _progZenith.lerp(stormCol, wp.id === 'HeavyRain' ? 0.94 : 0.8);
      _progHorizon.lerp(stormCol, wp.id === 'HeavyRain' ? 0.88 : 0.72);
      _progCloud.lerp(stormCol, wp.id === 'HeavyRain' ? 0.86 : 0.6);
      sunMul *= wp.id === 'HeavyRain' ? 0.12 : 0.3;
      fogMul *= wp.id === 'HeavyRain' ? wp.fogMultiplier * 1.4 : 2.2;
    }

    if (biome === 'street' && wp.isWet) {
      _progZenith.lerp(streetRainTint, 0.42);
      _progHorizon.lerp(streetRainTint, 0.34);
      fogMul *= 0.84;
    }

    skyUniforms.topColor.value.copy(_progZenith);
    skyUniforms.bottomColor.value.copy(_progHorizon);
    skyUniforms.cloudColor.value.copy(_progCloud);
    skyUniforms.cloudCover.value = cover;
    skyUniforms.sunColor.value.copy(_progSun);

    applySunAngles(
      THREE.MathUtils.lerp(startCfg.sunElevationDeg, endCfg.sunElevationDeg, t),
      THREE.MathUtils.lerp(startCfg.sunAzimuthDeg, endCfg.sunAzimuthDeg, t)
    );

    const nf = THREE.MathUtils.lerp(startCfg.nightFactor, endCfg.nightFactor, t);
    fog.color.copy(_progHorizon);
    fog.density = THREE.MathUtils.lerp(startCfg.fogDensity, endCfg.fogDensity, t) * fogMul;
    _sceneBgColor.copy(_progHorizon);
    scene.background = _sceneBgColor;

    scene.environment = getOrBakeOutdoorEnv(
      renderer,
      `prog:${key}`,
      _progZenith,
      _progHorizon,
      _progGround,
      _progSun,
      skyUniforms.sunDir.value,
      nf,
      cover
    );

    sunLight.color.copy(_progSun);
    baseSunIntensity = THREE.MathUtils.lerp(startCfg.sunIntensity, endCfg.sunIntensity, t) * sunMul;
    sunLight.intensity = baseSunIntensity;
    hemiLight.color.copy(_progHemi);
    hemiLight.groundColor.copy(_progGround);
    baseHemiIntensity = THREE.MathUtils.lerp(startCfg.hemiIntensity, endCfg.hemiIntensity, t);
    hemiLight.intensity = baseHemiIntensity;
    bounceFillLight.color.copy(_progHemi);
    bounceFillLight.intensity = THREE.MathUtils.lerp(0.38, 0.22, t);
    renderer.toneMappingExposure = THREE.MathUtils.lerp(startCfg.exposure, endCfg.exposure, t);
    currentNightFactor = nf;
    skyUniforms.nightFactor.value = nf;
    carHeadlight.intensity = nf > 0.45 ? nf * 48 : 0;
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
    get cloudCover() {
      return skyUniforms.cloudCover.value;
    },
    applyPreset,
    applyProgressiveDuskToNight,
    setShadowQuality,
    updateAnchor: (carPos: THREE.Vector3, carForward: THREE.Vector3) => {
      const nowSec = performance.now() * 0.001;
      skyUniforms.uTime.value = nowSec;
      skyDome.position.set(carPos.x, 0, carPos.z);

      if (currentWeather === 'HeavyRain') {
        const phase = nowSec % 11.4;
        let flash = 0;
        if (phase >= 2.2 && phase <= 2.34) {
          flash = 0.82 * Math.sin(((phase - 2.2) / 0.14) * Math.PI);
        } else if (phase >= 2.42 && phase <= 2.66) {
          flash = Math.sin(((phase - 2.42) / 0.24) * Math.PI);
        }
        skyUniforms.uLightning.value = flash;
        sunLight.intensity = baseSunIntensity + flash * 1.85;
        hemiLight.intensity = baseHemiIntensity + flash * 0.44;
      } else if (skyUniforms.uLightning.value > 0) {
        skyUniforms.uLightning.value = 0;
        sunLight.intensity = baseSunIntensity;
        hemiLight.intensity = baseHemiIntensity;
      }

      if (sunLight.castShadow) {
        const leadDist = profile.isMobileOrTablet ? 6 : 11;
        const tx = carPos.x + carForward.x * leadDist;
        const ty = carPos.y;
        const tz = carPos.z + carForward.z * leadDist;

        // Quantize shadow target in light-space to exact shadow texel increments to prevent edge shimmer
        _shadowFwd.copy(skyUniforms.sunDir.value).normalize();
        _shadowRight.crossVectors(_worldUp, _shadowFwd);
        if (_shadowRight.lengthSq() < 1e-4) _shadowRight.set(1, 0, 0);
        else _shadowRight.normalize();
        _shadowUp.crossVectors(_shadowFwd, _shadowRight).normalize();

        const texelSize = (shadowFrustumHalf * 2) / Math.max(256, sunLight.shadow.mapSize.width);
        const rx = Math.round((tx * _shadowRight.x + ty * _shadowRight.y + tz * _shadowRight.z) / texelSize) * texelSize;
        const ry = Math.round((tx * _shadowUp.x + ty * _shadowUp.y + tz * _shadowUp.z) / texelSize) * texelSize;
        const rz = tx * _shadowFwd.x + ty * _shadowFwd.y + tz * _shadowFwd.z;

        sunLight.target.position.set(
          _shadowRight.x * rx + _shadowUp.x * ry + _shadowFwd.x * rz,
          _shadowRight.y * rx + _shadowUp.y * ry + _shadowFwd.y * rz,
          _shadowRight.z * rx + _shadowUp.z * ry + _shadowFwd.z * rz
        );
        sunLight.position.copy(sunLight.target.position).add(sunDirOffset);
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
      envCache.forEach((rt) => rt.dispose());
      envCache.clear();
      pmremGen?.dispose();
      pmremGen = null;
      scene.environment = null;
    },
  };
}

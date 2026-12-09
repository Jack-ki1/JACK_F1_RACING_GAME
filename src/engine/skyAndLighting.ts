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

const PRESETS: Record<Exclude<TimePreset, 'Auto'>, LightingConfig> = {
  Dawn: {
    zenith: new THREE.Color('#214275'),
    horizon: new THREE.Color('#efa47a'),
    cloudTint: new THREE.Color('#ffd0ae'),
    sunColor: new THREE.Color('#ffaa66'),
    sunIntensity: 2.35,
    sunElevationDeg: 11,
    sunAzimuthDeg: 75,
    hemiSky: new THREE.Color('#8cb1de'),
    hemiGround: new THREE.Color('#4d4136'),
    hemiIntensity: 0.64,
    fogDensity: 0.00044,
    exposure: 1.05,
    nightFactor: 0.25,
  },
  Morning: {
    zenith: new THREE.Color('#275b9e'),
    horizon: new THREE.Color('#dce6ee'),
    cloudTint: new THREE.Color('#fff5e6'),
    sunColor: new THREE.Color('#ffe2b4'),
    sunIntensity: 2.75,
    sunElevationDeg: 22,
    sunAzimuthDeg: 95,
    hemiSky: new THREE.Color('#9fc8ec'),
    hemiGround: new THREE.Color('#425138'),
    hemiIntensity: 0.68,
    fogDensity: 0.00038,
    exposure: 1.04,
    nightFactor: 0.06,
  },
  Day: {
    zenith: new THREE.Color('#2c6fb8'),
    horizon: new THREE.Color('#d8e5ef'),
    cloudTint: new THREE.Color('#ffffff'),
    sunColor: new THREE.Color('#fff6e3'),
    sunIntensity: 3.22,
    sunElevationDeg: 34,
    sunAzimuthDeg: 48,
    hemiSky: new THREE.Color('#98ccf5'),
    hemiGround: new THREE.Color('#4f5738'),
    hemiIntensity: 0.68,
    fogDensity: 0.00033,
    exposure: 1.07,
    nightFactor: 0.0,
  },
  Overcast: {
    zenith: new THREE.Color('#5a6a7d'),
    horizon: new THREE.Color('#9aa6b4'),
    cloudTint: new THREE.Color('#bcc6d0'),
    sunColor: new THREE.Color('#dce4ec'),
    sunIntensity: 1.68,
    sunElevationDeg: 28,
    sunAzimuthDeg: 130,
    hemiSky: new THREE.Color('#98a7b8'),
    hemiGround: new THREE.Color('#363e38'),
    hemiIntensity: 0.84,
    fogDensity: 0.00052,
    exposure: 1.02,
    nightFactor: 0.12,
  },
  GoldenRain: {
    zenith: new THREE.Color('#33425c'),
    horizon: new THREE.Color('#c89c78'),
    cloudTint: new THREE.Color('#d2b093'),
    sunColor: new THREE.Color('#ffba73'),
    sunIntensity: 2.32,
    sunElevationDeg: 12,
    sunAzimuthDeg: 242,
    hemiSky: new THREE.Color('#8c98ac'),
    hemiGround: new THREE.Color('#38332c'),
    hemiIntensity: 0.68,
    fogDensity: 0.00056,
    exposure: 1.06,
    nightFactor: 0.22,
  },
  Sunset: {
    zenith: new THREE.Color('#1f2c58'),
    horizon: new THREE.Color('#ee8d5c'),
    cloudTint: new THREE.Color('#ffb587'),
    sunColor: new THREE.Color('#ff8f4d'),
    sunIntensity: 2.45,
    sunElevationDeg: 10,
    sunAzimuthDeg: 248,
    hemiSky: new THREE.Color('#7b86ba'),
    hemiGround: new THREE.Color('#3a2e2b'),
    hemiIntensity: 0.60,
    fogDensity: 0.00046,
    exposure: 1.05,
    nightFactor: 0.52,
  },
  Dusk: {
    zenith: new THREE.Color('#1b1f47'),
    horizon: new THREE.Color('#e87555'),
    cloudTint: new THREE.Color('#ff9b75'),
    sunColor: new THREE.Color('#ff7b47'),
    sunIntensity: 2.15,
    sunElevationDeg: 8,
    sunAzimuthDeg: 254,
    hemiSky: new THREE.Color('#6470ab'),
    hemiGround: new THREE.Color('#32272c'),
    hemiIntensity: 0.56,
    fogDensity: 0.00048,
    exposure: 1.04,
    nightFactor: 0.72,
  },
  Night: {
    zenith: new THREE.Color('#050914'),
    horizon: new THREE.Color('#111f36'),
    cloudTint: new THREE.Color('#223352'),
    sunColor: new THREE.Color('#8eb5ec'),
    sunIntensity: 0.85,
    sunElevationDeg: 35,
    sunAzimuthDeg: 210,
    hemiSky: new THREE.Color('#2d4570'),
    hemiGround: new THREE.Color('#141b19'),
    hemiIntensity: 0.54,
    fogDensity: 0.00058,
    exposure: 1.14,
    nightFactor: 1.0,
  },
};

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

  const hemiLight = new THREE.HemisphereLight(0x8bc4f2, 0x3b4e32, 0.64);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff2d6, 3.1);
  sunLight.castShadow = shouldEnableShadows('Auto', isSoftwareGl, profile);
  const initShadowSize = profile.isMobileOrTablet ? 1024 : 2048;
  sunLight.shadow.mapSize.width = initShadowSize;
  sunLight.shadow.mapSize.height = initShadowSize;
  const d = profile.isMobileOrTablet ? 28 : 48;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.camera.near = 5;
  sunLight.shadow.camera.far = 420;
  sunLight.shadow.bias = -0.00018;
  sunLight.shadow.normalBias = 0.012;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Opposite-azimuth cool sky bounce fill (no shadows, adds crisp 3D shading on cars & towers)
  const bounceFillLight = new THREE.DirectionalLight(0x8bb8e8, 0.38);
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
    const stormScale = wp.id === 'Overcast' ? 0.52 : wp.isWet ? 0.45 + wp.rainIntensity * 0.45 : 0;
    const isWarmLowSun = resolved === 'GoldenRain' || resolved === 'Sunset' || resolved === 'Dawn';

    if (wp.id === 'Overcast') {
      zenith.lerp(overcastTint, isWarmLowSun ? 0.42 : 0.58);
      horizon.lerp(overcastTint, isWarmLowSun ? 0.32 : 0.48);
      cloudCol.lerp(overcastTint, 0.48);
      sunMul *= 0.58;
      fogMul *= wp.fogMultiplier * 1.12;
      cover = wp.cloudCover;
    } else if (wp.isWet) {
      zenith.lerp(wetTint, Math.min(0.84, stormScale * (isWarmLowSun ? 0.78 : 0.92)));
      horizon.lerp(wetTint, Math.min(0.76, stormScale * (isWarmLowSun ? 0.62 : 0.85)));
      cloudCol.lerp(wetTint, Math.min(0.74, stormScale * 0.82));
      sunMul *= Math.max(0.28, 0.62 - wp.rainIntensity * 0.34) * (isWarmLowSun ? 1.15 : 1.0);
      fogMul *= wp.fogMultiplier * 1.08;
      cover = wp.cloudCover;
    } else {
      cover = resolved === 'Overcast' ? 0.82 : resolved === 'GoldenRain' ? 0.72 : wp.cloudCover + 0.14;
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
    sunLight.intensity = cfg.sunIntensity * sunMul;
    hemiLight.color.copy(cfg.hemiSky);
    hemiLight.groundColor.copy(groundCol);
    hemiLight.intensity = cfg.hemiIntensity * (wp.isWet ? 0.84 + wp.dryingLineContrast * 0.12 : 1.0);
    bounceFillLight.color.copy(cfg.hemiSky);
    bounceFillLight.intensity = (resolved === 'Night' ? 0.22 : 0.38) * (wp.isWet ? 0.85 : 1.0);
    bounceFillLight.position.set(-sx * 85, 55, -sz * 85);

    renderer.toneMappingExposure = cfg.exposure + exposureBoost;
    currentNightFactor = cfg.nightFactor;
    skyUniforms.nightFactor.value = cfg.nightFactor;
    carHeadlight.intensity = cfg.nightFactor > 0.45 ? cfg.nightFactor * 48 : 0;
  };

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
    get cloudCover() {
      return skyUniforms.cloudCover.value;
    },
    applyPreset,
    setShadowQuality,
    updateAnchor: (carPos: THREE.Vector3, carForward: THREE.Vector3) => {
      skyUniforms.uTime.value = performance.now() * 0.001;
      skyDome.position.set(carPos.x, 0, carPos.z);

      if (sunLight.castShadow && carPos.distanceToSquared(lastShadowAnchor) > 0.16) {
        lastShadowAnchor.copy(carPos);
        const leadDist = profile.isMobileOrTablet ? 6 : 9;
        sunLight.target.position.set(
          carPos.x + carForward.x * leadDist,
          carPos.y,
          carPos.z + carForward.z * leadDist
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

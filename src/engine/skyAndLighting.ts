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
  Dawn: ['#1a386e', '#f29e6d', '#ffd4b0', '#ffaa58', 2.75, 11, 74, '#8db4e3', '#4b3f33', 0.62, 0.00038, 1.05, 0.24],
  Morning: ['#255ea6', '#dce8f4', '#fff7eb', '#ffe2b3', 3.05, 21, 92, '#a0cdf0', '#404f36', 0.68, 0.00032, 1.05, 0.05],
  Day: ['#2868b8', '#cfe3f5', '#ffffff', '#fff3dc', 3.45, 31, 54, '#98ccf7', '#3f4b32', 0.72, 0.00022, 1.06, 0.0],
  Overcast: ['#536579', '#97a4b4', '#bcc7d2', '#dce4ec', 1.55, 26, 128, '#9eb0c4', '#343c36', 0.92, 0.00046, 1.02, 0.12],
  GoldenRain: ['#2b3b5a', '#d89b6a', '#e2b28b', '#ffb25e', 2.70, 12, 240, '#8695ae', '#363029', 0.66, 0.00048, 1.06, 0.22],
  Sunset: ['#172452', '#f2824c', '#ffbc8a', '#ff873d', 3.05, 10, 248, '#7884bc', '#392c28', 0.58, 0.00040, 1.05, 0.48],
  Dusk: ['#141840', '#ec6f4c', '#ff986e', '#ff743e', 2.35, 7, 254, '#5e6ca8', '#2e2429', 0.56, 0.00042, 1.05, 0.72],
  Night: ['#040812', '#101f3a', '#213456', '#a8ccff', 1.22, 36, 210, '#3a5a94', '#182022', 0.68, 0.00046, 1.18, 1.0],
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

  const skyGeo = new THREE.SphereGeometry(8500, profile.isMobileOrTablet ? 24 : 32, profile.isMobileOrTablet ? 14 : 20);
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
        mat2 fbmRot = mat2(0.80, -0.60, 0.60, 0.80);
        float v = 0.0;
        float amp = 0.5;
        for (int i = 0; i < ${fbmOctaves}; i++) {
          v += amp * noise2(p);
          p = fbmRot * p * 2.03 + vec2(13.1, 7.7);
          amp *= 0.5;
        }
        return v;
      }

      float hgPhase(float cosTheta, float g) {
        float g2 = g * g;
        return (1.0 - g2) / (4.0 * 3.14159265 * pow(max(0.001, 1.0 + g2 - 2.0 * g * cosTheta), 1.5));
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        vec3 sDir = normalize(sunDir);
        float h = clamp(dir.y, 0.0, 1.0);
        float rawDot = dot(dir, sDir);
        float sunDot = max(rawDot, 0.0);
        float antiSun = max(-rawDot, 0.0);
        float lowSun = pow(1.0 - clamp(sDir.y, 0.0, 1.0), 2.2) * (1.0 - smoothstep(0.62, 0.96, nightFactor));

        // 1. Physically inspired Rayleigh zenith-to-horizon scatter + ozone twilight belt
        float rayT = pow(h, 0.40);
        vec3 col = mix(bottomColor, topColor, rayT);

        // Soft below-horizon ground fade so planar reflections and deep valleys never show a hard clip seam
        if (dir.y < 0.0) {
          float belowT = smoothstep(0.0, -0.35, dir.y);
          vec3 groundBounce = mix(bottomColor * 0.68, topColor * 0.25, 0.22);
          col = mix(bottomColor, groundBounce, belowT);
        }

        // Cool anti-solar Belt of Venus & deeper opposite-azimuth horizon cooling
        float horBand = pow(1.0 - h, 4.6) * smoothstep(-0.02, 0.14, dir.y);
        col = mix(col, mix(bottomColor, topColor, 0.22), antiSun * horBand * 0.24 * (1.0 - nightFactor * 0.72));
        // Subtle warm twilight ozone band when sun is low near the horizon
        float ozoneBelt = exp(-pow((h - 0.12) * 7.5, 2.0)) * lowSun;
        col += vec3(0.42, 0.17, 0.24) * ozoneBelt * (0.28 + 0.35 * antiSun);

        // 2. Multi-temperature twinkling starfield + faint diagonal Milky Way band on clear nights
        if (nightFactor > 0.28 && dir.y > 0.04) {
          float clearSky = 1.0 - smoothstep(0.35, 0.88, cloudCover);
          float nightVis = smoothstep(0.28, 0.92, nightFactor) * smoothstep(0.04, 0.28, dir.y) * clearSky;
          // Delicate tilted Milky Way dust lane
          float mwCoord = dir.x * 0.68 + dir.y * 0.42 - dir.z * 0.60;
          float mwBand = exp(-mwCoord * mwCoord * 18.0);
          float mwDust = fbm(dir.xz / (dir.y + 0.55) * 2.2 + vec2(3.1, 8.4));
          col += vec3(0.06, 0.08, 0.14) * mwBand * (0.55 + mwDust * 0.75) * nightVis;

          vec2 starGrid = dir.xz / (dir.y + 0.32) * 320.0;
          vec2 sCell = floor(starGrid);
          vec2 sFract = fract(starGrid) - 0.5;
          float sVal = hash21(sCell);
          if (sVal > 0.9905) {
            vec2 jitter = vec2(hash21(sCell + 13.7), hash21(sCell + 41.3)) * 0.48 - 0.24;
            float dist = length(sFract - jitter);
            float pointMask = smoothstep(0.28, 0.025, dist);
            float twinkle = 0.76 + 0.24 * sin(uTime * (1.8 + fract(sVal * 37.0) * 3.4) + sVal * 91.0);
            float temp = fract(sVal * 173.3);
            vec3 starCol = mix(vec3(0.76, 0.87, 1.0), vec3(1.0, 0.90, 0.74), temp);
            float mag = 0.42 + 0.78 * pow(fract(sVal * 91.7), 1.4);
            col += starCol * nightVis * pointMask * twinkle * mag;
          }
        }

        // 3. Henyey-Greenstein Mie forward scatter + crepuscular horizon warmth + crisp limb-darkened sun disc
        float horizonBlend = smoothstep(-0.02, 0.14, dir.y);
        float horizonGlowBand = pow(1.0 - h, 3.6) * horizonBlend;
        float sunAzim = max(dot(normalize(vec3(dir.x, 0.0, dir.z) + 1e-4), normalize(vec3(sDir.x, 0.0, sDir.z) + 1e-4)), 0.0);
        float shafts = 0.82 + 0.18 * sin(atan(dir.z, dir.x) * 14.0 + uTime * 0.028) * smoothstep(0.55, 0.98, sunAzim);
        float mieBroad = hgPhase(rawDot, 0.72) * 0.22;
        float mieTight = hgPhase(rawDot, 0.92) * 0.08;
        col += sunColor * horizonGlowBand * (0.18 + 0.44 * pow(sunDot, 2.2) * shafts) * (1.0 - nightFactor * 0.65);
        col += sunColor * (mieBroad + mieTight) * (1.0 - nightFactor * 0.72) * horizonBlend;

        // Crisp solar disc attenuated smoothly by cloud cover
        float sunClear = 1.0 - smoothstep(0.55, 0.96, cloudCover) * 0.82;
        float sunDisc = smoothstep(0.9988, 0.99955, rawDot) * smoothstep(-0.01, 0.03, sDir.y) * (1.0 - nightFactor * 0.92);
        col += sunColor * sunDisc * 2.4 * sunClear;

        // Subtle cool moon disc on anti-solar side at night/dusk
        if (nightFactor > 0.36 && dir.y > 0.06) {
          vec3 moonDir = normalize(vec3(-sDir.x, max(0.28, abs(sDir.y) * 0.85), -sDir.z));
          float moonDot = dot(dir, moonDir);
          float moonVis = smoothstep(0.36, 0.82, nightFactor) * (1.0 - smoothstep(0.55, 0.96, cloudCover) * 0.85);
          float moonHalo = pow(max(moonDot, 0.0), 28.0) * 0.18;
          float moonDisc = smoothstep(0.9990, 0.99945, moonDot) * 1.15;
          col += vec3(0.76, 0.86, 1.0) * (moonHalo + moonDisc) * moonVis;
        }

        // 4. Dual-layer spherical-shell cumulus + high wispy cirrus with Beer-Lambert transmittance & silver lining
        if (dir.y > 0.015) {
          float horFade = smoothstep(0.015, 0.19, dir.y);
          // Curved Earth-shell ray intersection avoids flat-plane stretching toward horizon
          float shellCirrus = (sqrt(22.0 * dir.y * dir.y + 3.2) - 4.7 * dir.y);
          vec2 cirrusUv = dir.xz * (shellCirrus * 0.72) * vec2(0.85, 1.75) + vec2(uTime * 0.0028, uTime * 0.0014);
          float cirrusWarp = fbm(cirrusUv * 0.62);
          float cirrusN = fbm(cirrusUv + vec2(4.1, 1.3) + cirrusWarp * 0.42);
          float cirrusMask = smoothstep(0.52 - cloudCover * 0.20, 0.86, cirrusN) * horFade * (0.28 + lowSun * 0.22);
          vec3 cirrusCol = mix(cloudColor, sunColor, 0.34 + lowSun * 0.38);
          col = mix(col, cirrusCol, cirrusMask);

          float shellCumulus = (sqrt(16.0 * dir.y * dir.y + 1.8) - 4.0 * dir.y);
          vec2 uv = dir.xz * (shellCumulus * 1.05) + vec2(uTime * 0.0062, uTime * 0.0028);
          float warp = fbm(uv * 0.52 + vec2(5.2, 2.7));
          vec2 wUv = uv + vec2(warp - 0.5, fract(warp * 2.13) - 0.5) * 0.36;
          float n = fbm(wUv + vec2(1.7, 3.2));
          float nSun = fbm(wUv + vec2(1.7, 3.2) + sDir.xz * 0.052);
          float thresh = 0.58 - cloudCover * 0.40;
          float density = clamp((n - thresh) / max(0.08, 0.86 - thresh), 0.0, 1.0);
          float mask = smoothstep(0.0, 0.30, density) * horFade;

          // Beer-Lambert optical thickness & dual-lobe Mie silver lining
          float beer = exp(-density * 1.95);
          float selfShade = smoothstep(-0.08, 0.16, n - nSun);
          float overcastDim = smoothstep(0.55, 0.95, cloudCover);
          float silverLining = (hgPhase(rawDot, 0.78) * 0.38 + pow(sunDot, 5.0) * 0.72) * (0.35 + beer * 0.95) * (1.0 - nightFactor * 0.70);

          vec3 dayShadow = mix(vec3(0.50, 0.62, 0.78), vec3(0.72, 0.79, 0.89), beer);
          vec3 stormShadow = mix(vec3(0.32, 0.42, 0.58), vec3(0.58, 0.65, 0.76), beer);
          vec3 cloudCoolShadow = cloudColor * mix(dayShadow, stormShadow, overcastDim);
          cloudCoolShadow += bottomColor * (1.0 - density * 0.72) * 0.24;
          vec3 sunsetBelly = sunColor * vec3(1.08, 0.72, 0.48) * lowSun * (0.42 + beer * 0.58);
          vec3 cloudUnder = cloudCoolShadow + sunsetBelly * 0.55;
          vec3 cloudLit = cloudColor * mix(1.22, 1.04, overcastDim) + sunColor * silverLining * (1.0 - density * 0.45);
          float sunFace = clamp((1.0 - selfShade * 0.82) * (0.38 + 0.62 * pow(sunDot, 1.25)), 0.0, 1.0);
          vec3 finalCloud = mix(cloudUnder, cloudLit, sunFace);

          // Soft horizon aerial blend on farthest cloud banks so distant clouds merge naturally into haze
          finalCloud = mix(bottomColor, finalCloud, smoothstep(0.015, 0.24, dir.y));
          col = mix(col, finalCloud, mask * mix(0.86, 0.96, cloudCover));

          if (uLightning > 0.005) {
            float stormEdge = (1.0 - smoothstep(0.35, 0.92, density)) * 0.55 + 0.45;
            col += vec3(0.76, 0.88, 1.0) * uLightning * (0.24 + mask * stormEdge * 0.95) * smoothstep(0.02, 0.42, dir.y);
          }
        }

        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.renderOrder = -1000;
  scene.add(skyDome);

  const fog = new THREE.FogExp2(0xc8e1f5, 0.00022);
  scene.fog = fog;

  const hemiLight = new THREE.HemisphereLight(0x8bc4f2, 0x3b4e32, 0.64);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff2d6, 3.1);
  sunLight.castShadow = shouldEnableShadows('High', isSoftwareGl, profile);
  const initShadowSize = profile.isMobilePhone ? 1024 : profile.isTablet ? 1536 : 2048;
  sunLight.shadow.mapSize.width = initShadowSize;
  sunLight.shadow.mapSize.height = initShadowSize;
  let shadowFrustumHalf = profile.isMobilePhone ? 14 : profile.isTablet ? 24 : 36;
  sunLight.shadow.camera.left = -shadowFrustumHalf;
  sunLight.shadow.camera.right = shadowFrustumHalf;
  sunLight.shadow.camera.top = shadowFrustumHalf;
  sunLight.shadow.camera.bottom = -shadowFrustumHalf;
  sunLight.shadow.camera.near = 6;
  sunLight.shadow.camera.far = 360;
  sunLight.shadow.bias = -0.00016;
  sunLight.shadow.normalBias = 0.016;
  sunLight.shadow.radius = profile.isMobileOrTablet ? 1.0 : 1.15;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Opposite-azimuth cool sky bounce fill (no shadows, adds crisp 3D shading on cars & towers)
  const bounceFillLight = new THREE.DirectionalLight(0x90c0f0, 0.44);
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

  const envHash3 = (ix: number, iy: number, iz: number): number => {
    const n = Math.sin(ix * 127.1 + iy * 311.7 + iz * 74.7) * 43758.5453123;
    return n - Math.floor(n);
  };

  const envNoise3 = (x: number, y: number, z: number): number => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    const fx = x - ix;
    const fy = y - iy;
    const fz = z - iz;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const uz = fz * fz * (3 - 2 * fz);
    const n000 = envHash3(ix, iy, iz);
    const n100 = envHash3(ix + 1, iy, iz);
    const n010 = envHash3(ix, iy + 1, iz);
    const n110 = envHash3(ix + 1, iy + 1, iz);
    const n001 = envHash3(ix, iy, iz + 1);
    const n101 = envHash3(ix + 1, iy, iz + 1);
    const n011 = envHash3(ix, iy + 1, iz + 1);
    const n111 = envHash3(ix + 1, iy + 1, iz + 1);
    const nx00 = n000 + (n100 - n000) * ux;
    const nx10 = n010 + (n110 - n010) * ux;
    const nx01 = n001 + (n101 - n001) * ux;
    const nx11 = n011 + (n111 - n011) * ux;
    const nxy0 = nx00 + (nx10 - nx00) * uy;
    const nxy1 = nx01 + (nx11 - nx01) * uy;
    return nxy0 + (nxy1 - nxy0) * uz;
  };

  const envFbm3 = (x: number, y: number, z: number): number =>
    envNoise3(x, y, z) * 0.56 +
    envNoise3(x * 2.07 + 3.1, y * 2.07 + 1.7, z * 2.07 + 5.3) * 0.29 +
    envNoise3(x * 4.19 + 7.4, y * 4.19 + 2.3, z * 4.19 + 1.1) * 0.15;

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

    const useHdr = renderer.capabilities.isWebGL2 && !isSoftwareGl;
    const W = profile.isMobilePhone || isSoftwareGl ? 256 : 512;
    const H = profile.isMobilePhone || isSoftwareGl ? 128 : 256;
    const hdrData = useHdr ? new Uint16Array(W * H * 4) : null;
    const ldrData = useHdr ? null : new Uint8Array(W * H * 4);
    const tmp = new THREE.Color();
    const sDir = sunDir.clone().normalize();
    const hazeMix = Math.min(1, cloudCover * 0.52);
    const oneHalf = useHdr ? THREE.DataUtils.toHalfFloat(1) : 255;

    for (let y = 0; y < H; y++) {
      const v = (y + 0.5) / H; // 0 = bottom (-Y), 1 = top (+Y) in DataTexture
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
          const skyT = Math.pow(Math.max(0, dy), 0.44);
          tmp.copy(horizon).lerp(zenith, skyT);
          tmp.lerp(horizon, hazeMix * 0.28 * (1 - skyT));

          // Seamless spherical 3D-fBm cumulus puffs with bright sunlit tops and cool sky undersides
          if (dy > 0.03) {
            const cScale = 2.8;
            const cN = envFbm3(dx * cScale + 1.4, dy * cScale * 1.45, dz * cScale - 0.9);
            const thresh = 0.56 - cloudCover * 0.34;
            const density = Math.max(0, Math.min(1, (cN - thresh) / Math.max(0.12, 0.88 - thresh)));
            const horFade = Math.min(1, Math.max(0, (dy - 0.03) / 0.22));
            const cloudMask = density * density * (3 - 2 * density) * horFade * (1 - nightFactor * 0.72);
            if (cloudMask > 0.002) {
              const sunFacing = Math.max(0, dx * sDir.x + dy * sDir.y + dz * sDir.z);
              const litMul = 0.68 + 0.86 * Math.min(1, dy * 1.6 + sunFacing * 0.55);
              const cR = (horizon.r * 0.55 + sunColor.r * 0.45 + 0.16) * litMul;
              const cG = (horizon.g * 0.58 + sunColor.g * 0.42 + 0.16) * litMul;
              const cB = (horizon.b * 0.68 + sunColor.b * 0.32 + 0.20) * litMul;
              tmp.r = tmp.r + (cR - tmp.r) * cloudMask * 0.88;
              tmp.g = tmp.g + (cG - tmp.g) * cloudMask * 0.88;
              tmp.b = tmp.b + (cB - tmp.b) * cloudMask * 0.88;
            }
          }

          // Low alpine/tree-line horizon silhouette for realistic clearcoat dark-over-bright contrast
          const ridgeH = 0.045 + 0.038 * envFbm3(dx * 4.2 + 7.1, 0.3, dz * 4.2 - 3.4);
          if (dy < ridgeH) {
            const ridgeT = 1 - dy / ridgeH;
            const dark = 1 - (0.34 + ridgeT * 0.26);
            tmp.multiplyScalar(dark);
          }

          // True linear HDR Mie solar scatter + crisp high-energy sun disc lobe for clearcoat/glass/wet tarmac
          const sunDot = Math.max(0, dx * sDir.x + dy * sDir.y + dz * sDir.z);
          const lowWarm = Math.pow(1 - Math.max(0, sDir.y), 2.0) * (1 - nightFactor * 0.85);
          const sunClear = 1 - Math.min(0.75, Math.max(0, (cloudCover - 0.55) / 0.45) * 0.75);
          const sunBloom =
            (Math.pow(sunDot, 8) * (0.38 + lowWarm * 0.28) +
              Math.pow(sunDot, 96) * 1.15 +
              Math.pow(sunDot, 420) * (useHdr ? 3.8 : 1.9)) *
            (1 - nightFactor * 0.62) *
            sunClear;
          tmp.r += sunColor.r * sunBloom;
          tmp.g += sunColor.g * sunBloom;
          tmp.b += sunColor.b * sunBloom;

          // Overhead stadium floodlight reflection panels at dusk/night
          if (nightFactor > 0.28) {
            const floodElev = Math.exp(-Math.pow((dy - 0.24) * 18.0, 2));
            const floodAng = Math.pow(Math.max(0, Math.cos(theta * 6.0)), 18.0);
            const flood = floodElev * floodAng * Math.min(1, (nightFactor - 0.28) / 0.6) * (useHdr ? 2.4 : 1.35);
            tmp.r += flood * 1.0;
            tmp.g += flood * 0.94;
            tmp.b += flood * 0.84;
          }
        } else {
          const gT = Math.min(1, Math.pow(-dy, 0.42));
          tmp.copy(horizon).lerp(ground, gT);
          // Darken nadir slightly to ground under-body & diffuser reflections naturally
          tmp.multiplyScalar(0.88 + 0.12 * (1 - gT));
        }

        const off = (y * W + x) * 4;
        if (hdrData) {
          hdrData[off] = THREE.DataUtils.toHalfFloat(Math.max(0, Math.min(12, tmp.r)));
          hdrData[off + 1] = THREE.DataUtils.toHalfFloat(Math.max(0, Math.min(12, tmp.g)));
          hdrData[off + 2] = THREE.DataUtils.toHalfFloat(Math.max(0, Math.min(12, tmp.b)));
          hdrData[off + 3] = oneHalf;
        } else if (ldrData) {
          tmp.convertLinearToSRGB();
          ldrData[off] = Math.max(0, Math.min(255, Math.round(tmp.r * 255)));
          ldrData[off + 1] = Math.max(0, Math.min(255, Math.round(tmp.g * 255)));
          ldrData[off + 2] = Math.max(0, Math.min(255, Math.round(tmp.b * 255)));
          ldrData[off + 3] = 255;
        }
      }
    }

    const eqTex = hdrData
      ? new THREE.DataTexture(hdrData, W, H, THREE.RGBAFormat, THREE.HalfFloatType)
      : new THREE.DataTexture(ldrData!, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
    eqTex.mapping = THREE.EquirectangularReflectionMapping;
    eqTex.colorSpace = useHdr ? THREE.LinearSRGBColorSpace : THREE.SRGBColorSpace;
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
      fogMul *= 0.64;
      // Sculpted fair-weather cumulus on clear race days instead of a bare empty sky dome
      cover = resolved === 'Night' ? 0.22 : resolved === 'Dawn' || resolved === 'Sunset' || resolved === 'Dusk' ? 0.38 : 0.34;
      sunMul *= 1.05;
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
      quality === 'Performance'
        ? 1024
        : profile.isMobilePhone
          ? 1024
          : profile.isTablet
            ? 1536
            : quality === 'Auto'
              ? 1536
              : 2048;
    const targetFrustum =
      quality === 'Performance'
        ? profile.isMobilePhone ? 12 : 22
        : profile.isMobilePhone
          ? 14
          : profile.isTablet
            ? 24
            : 36;

    if (Math.abs(shadowFrustumHalf - targetFrustum) > 0.1) {
      shadowFrustumHalf = targetFrustum;
      sunLight.shadow.camera.left = -targetFrustum;
      sunLight.shadow.camera.right = targetFrustum;
      sunLight.shadow.camera.top = targetFrustum;
      sunLight.shadow.camera.bottom = -targetFrustum;
      sunLight.shadow.camera.updateProjectionMatrix();
    }
    sunLight.shadow.radius = quality === 'Performance' ? 1.0 : profile.isMobileOrTablet ? 1.1 : 1.4;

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
    bounceFillLight.color.copy(_progHemi).lerp(new THREE.Color(0xffe0b2), nf * 0.72);
    bounceFillLight.intensity = THREE.MathUtils.lerp(0.38, 0.42, t) * (wp.isWet ? 0.88 : 1.0);
    renderer.toneMappingExposure = THREE.MathUtils.lerp(startCfg.exposure, endCfg.exposure, t);
    currentNightFactor = nf;
    skyUniforms.nightFactor.value = nf;
    carHeadlight.intensity = nf > 0.42 ? nf * 68 : 0;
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
      // Keep sky dome horizon mathematically level with vehicle altitude on high-elevation circuits (e.g. Spa)
      skyDome.position.set(carPos.x, carPos.y, carPos.z);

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

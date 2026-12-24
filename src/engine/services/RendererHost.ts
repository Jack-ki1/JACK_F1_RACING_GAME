import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GamePhase, GameSettings } from '../../types/racing';
import {
  DeviceProfile,
  getRecommendedPixelRatio,
  shouldEnableShadows,
  shouldUseAntialias,
} from '../deviceProfile';
import { PlanarReflectionSystem } from '../planarReflection';
import { TrackSceneHandle } from '../trackMeshBuilder';
import { registerGlbRenderer } from '../glbCarRig';

const LensAtmosphereShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSpeedNorm: { value: 0 },
    uWetness: { value: 0 },
    uRainIntensity: { value: 0 },
    uNight: { value: 0 },
    uHeatHaze: { value: 0 },
    uTime: { value: 0 },
    uReducedMotion: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uSpeedNorm;
    uniform float uWetness;
    uniform float uRainIntensity;
    uniform float uNight;
    uniform float uHeatHaze;
    uniform float uTime;
    uniform float uReducedMotion;
    varying vec2 vUv;

    float dropHash(vec2 p) {
      p = fract(p * vec2(127.1, 311.7));
      p += dot(p, p + 34.12);
      return fract(p.x * p.y);
    }

    void main() {
      vec2 uv = vUv;
      float dropRim = 0.0;
      if (uHeatHaze > 0.02 && uReducedMotion < 0.5) {
        float horizonBand = smoothstep(0.36, 0.56, vUv.y) * (1.0 - smoothstep(0.68, 0.88, vUv.y));
        float shimmerX = sin(vUv.y * 110.0 - uTime * 7.4 + vUv.x * 24.0) * 0.0012;
        float shimmerY = cos(vUv.x * 78.0 + uTime * 6.2) * 0.0009;
        uv += vec2(shimmerX, shimmerY) * horizonBand * uHeatHaze;
      }
      float dropDrive = max(uRainIntensity, uWetness * 0.14);
      if (dropDrive > 0.08 && uReducedMotion < 0.5) {
        float edgeVis = smoothstep(0.18, 0.54, length(vUv - vec2(0.5, 0.48)));
        vec2 grid = vec2(22.0, 12.0);
        vec2 st = uv * grid + vec2(0.0, uTime * (0.35 + uRainIntensity * (0.95 + uSpeedNorm * 2.2)));
        vec2 cell = floor(st);
        vec2 f = fract(st) - 0.5;
        float rnd = dropHash(cell);
        if (rnd > mix(0.88, 0.75, uRainIntensity)) {
          vec2 jitter = vec2(rnd - 0.88, fract(rnd * 17.3) - 0.5) * 0.45;
          vec2 dVec = f - jitter;
          float dLen = length(dVec * vec2(1.0, 0.55));
          float dropMask = smoothstep(0.24, 0.05, dLen) * clamp(dropDrive, 0.0, 1.0) * edgeVis;
          uv += dVec * dropMask * 0.015;
          dropRim = smoothstep(0.24, 0.14, dLen) * smoothstep(0.08, 0.18, dLen) * clamp(dropDrive, 0.0, 1.0) * edgeVis;
        }
      }

      vec2 centered = uv - 0.5;
      float r2 = dot(centered, centered);
      float disp = (0.0008 + uSpeedNorm * 0.0024) * r2;
      vec2 dir = centered * disp;
      float r = texture2D(tDiffuse, uv + dir).r;
      float g = texture2D(tDiffuse, uv).g;
      float b = texture2D(tDiffuse, uv - dir).b;
      vec3 col = vec3(r, g, b);
      col *= (1.0 + dropRim * 0.34);
      // Subtle atmospheric S-curve micro-contrast clamped to [0,1] so HDR speculars stay clean before AgX
      vec3 c01 = clamp(col, 0.0, 1.0);
      vec3 curved = c01 * c01 * (3.0 - 2.0 * c01) + max(col - 1.0, 0.0);
      col = mix(col, curved, 0.11);
      float vig = 1.0 - r2 * (0.09 + uSpeedNorm * 0.22 + uWetness * 0.11 + uNight * 0.14);
      col *= clamp(vig, 0.50, 1.0);
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

const _camDesiredLook = new THREE.Vector3();
const _carUp = new THREE.Vector3();

export class RendererHost {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly mirrorCamera: THREE.PerspectiveCamera;
  public readonly isSoftwareGl: boolean;
  public readonly planarReflection: PlanarReflectionSystem;

  public viewportWidth: number;
  public viewportHeight: number;

  private container: HTMLElement;
  private onContextLostCb: (lost: boolean) => void;
  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private lensPass: ShaderPass | null = null;
  private outputPass: OutputPass | null = null;

  private lastVpW = -1;
  private lastVpH = -1;
  private scissorActive = false;
  private lastMirrorAspect = -1;
  private lastReflStrength = 0;
  private mirrorFrameCounter = 0;

  private mirrorTarget: THREE.WebGLRenderTarget | null = null;
  private mirrorBlitScene: THREE.Scene | null = null;
  private mirrorBlitCamera: THREE.OrthographicCamera | null = null;
  private mirrorBlitGeo: THREE.PlaneGeometry | null = null;
  private mirrorBlitMat: THREE.ShaderMaterial | null = null;

  constructor(
    container: HTMLElement,
    device: DeviceProfile,
    onContextLostCb: (lost: boolean) => void
  ) {
    this.container = container;
    this.onContextLostCb = onContextLostCb;

    this.isSoftwareGl = (() => {
      try {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: shouldUseAntialias(this.isSoftwareGl, device),
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.setPixelRatio(getRecommendedPixelRatio('Auto', this.isSoftwareGl, device));
    this.viewportWidth = container.clientWidth || window.innerWidth;
    this.viewportHeight = Math.max(1, container.clientHeight || window.innerHeight);
    this.renderer.setSize(this.viewportWidth, this.viewportHeight);
    this.renderer.shadowMap.enabled = shouldEnableShadows('Auto', this.isSoftwareGl, device);
    this.renderer.shadowMap.type = device.isMobilePhone
      ? THREE.PCFShadowMap
      : THREE.PCFSoftShadowMap;

    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    container.appendChild(canvas);
    registerGlbRenderer(this.renderer);

    canvas.addEventListener('webglcontextlost', this.handleContextLost);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored);

    this.scene = new THREE.Scene();

    const aspect = this.viewportWidth / this.viewportHeight;
    const camNear = device.isMobilePhone ? 0.2 : 0.14;
    this.camera = new THREE.PerspectiveCamera(62, aspect, camNear, 12000);
    this.mirrorCamera = new THREE.PerspectiveCamera(58, 3.2, 0.2, 420);
    this.planarReflection = new PlanarReflectionSystem(this.isSoftwareGl);

    if (!this.isSoftwareGl && !device.isMobilePhone) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.setPixelRatio(getRecommendedPixelRatio('Auto', this.isSoftwareGl, device));
      this.composer.setSize(this.viewportWidth, this.viewportHeight);
      this.renderPass = new RenderPass(this.scene, this.camera);
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(this.viewportWidth, this.viewportHeight),
        0.11,
        0.38,
        1.12
      );
      this.lensPass = new ShaderPass(LensAtmosphereShader);
      this.outputPass = new OutputPass();
      this.composer.addPass(this.renderPass);
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(this.lensPass);
      this.composer.addPass(this.outputPass);
    }

    if (!this.isSoftwareGl && !device.isMobileOrTablet) {
      this.mirrorTarget = new THREE.WebGLRenderTarget(384, 96, {
        type: THREE.HalfFloatType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: true,
      });
      this.mirrorBlitScene = new THREE.Scene();
      this.mirrorBlitCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      this.mirrorBlitGeo = new THREE.PlaneGeometry(2, 2);
      this.mirrorBlitMat = new THREE.ShaderMaterial({
        toneMapped: true,
        depthTest: false,
        depthWrite: false,
        uniforms: {
          tMirror: { value: this.mirrorTarget.texture },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = vec4(position.xy, 0.0, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform sampler2D tMirror;
          varying vec2 vUv;
          void main() {
            vec2 mUv = vec2(1.0 - vUv.x, vUv.y);
            vec4 tex = texture2D(tMirror, mUv);
            float border = step(0.015, vUv.x) * step(vUv.x, 0.985) * step(0.04, vUv.y) * step(vUv.y, 0.96);
            tex.rgb = mix(vec3(0.03, 0.04, 0.05), tex.rgb, border);
            gl_FragColor = vec4(tex.rgb, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      });
      const quad = new THREE.Mesh(this.mirrorBlitGeo, this.mirrorBlitMat);
      quad.frustumCulled = false;
      this.mirrorBlitScene.add(quad);
    }
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.onContextLostCb(true);
  };

  private handleContextRestored = () => {
    this.onContextLostCb(false);
  };

  public applyGraphicsSettings(settings: GameSettings, device: DeviceProfile): void {
    if (this.isSoftwareGl) return;
    const pr = getRecommendedPixelRatio(settings.graphicsQuality, this.isSoftwareGl, device);
    this.renderer.setPixelRatio(pr);
    this.composer?.setPixelRatio(pr);
    this.renderer.shadowMap.enabled = shouldEnableShadows(
      settings.graphicsQuality,
      this.isSoftwareGl,
      device
    );
  }

  public resize(settings: GameSettings, device: DeviceProfile): boolean {
    if (!this.isSoftwareGl) {
      const pr = getRecommendedPixelRatio(settings.graphicsQuality, this.isSoftwareGl, device);
      this.renderer.setPixelRatio(pr);
      this.composer?.setPixelRatio(pr);
    }
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    if (w === this.viewportWidth && h === this.viewportHeight) return false;
    this.viewportWidth = w;
    this.viewportHeight = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer?.setSize(w, h);
    this.bloomPass?.setSize(w, h);
    this.lastVpW = w;
    this.lastVpH = h;
    return true;
  }

  public renderFrame(params: {
    trackHandle: TrackSceneHandle | null;
    wetness: number;
    rainIntensity?: number;
    nightFactor: number;
    heatHaze?: number;
    speedMs: number;
    timeSec?: number;
    playerY: number;
    playerPos: THREE.Vector3;
    playerForward: THREE.Vector3;
    playerQuat: THREE.Quaternion;
    settings: GameSettings;
    device: DeviceProfile;
    phase: GamePhase;
    hudHidden: boolean;
  }): void {
    const {
      trackHandle,
      wetness,
      rainIntensity = wetness,
      nightFactor,
      heatHaze = 0,
      speedMs,
      timeSec = 0,
      playerY,
      playerPos,
      playerForward,
      playerQuat,
      settings,
      device,
      phase,
      hudHidden,
    } = params;

    if (trackHandle && wetness > 0.08 && this.planarReflection.isEnabled(settings.graphicsQuality)) {
      const refl = this.planarReflection.updateAndRender({
        renderer: this.renderer,
        scene: this.scene,
        mainCamera: this.camera,
        planeY: playerY,
        quality: settings.graphicsQuality,
        wetness,
        viewportW: this.viewportWidth,
        viewportH: this.viewportHeight,
        trackHandle,
      });
      trackHandle.setReflectionTexture?.(refl.texture, refl.vpMatrix, refl.strength);
      this.lastReflStrength = refl.strength;
    } else if (this.lastReflStrength > 0) {
      trackHandle?.setReflectionTexture?.(null, undefined, 0);
      this.lastReflStrength = 0;
    }

    const w = this.viewportWidth;
    const h = this.viewportHeight;
    if (this.scissorActive) {
      this.renderer.setScissorTest(false);
      this.scissorActive = false;
    }
    if (w !== this.lastVpW || h !== this.lastVpH) {
      this.renderer.setViewport(0, 0, w, h);
      this.lastVpW = w;
      this.lastVpH = h;
    }

    const useComposer =
      Boolean(this.composer) &&
      !this.isSoftwareGl &&
      !device.isMobilePhone &&
      settings.graphicsQuality !== 'Performance' &&
      !settings.reducedMotion;
    if (useComposer && this.composer) {
      if (this.bloomPass) {
        this.bloomPass.strength = 0.14 + nightFactor * 0.28 + wetness * 0.10;
      }
      if (this.lensPass) {
        this.lensPass.uniforms.uSpeedNorm.value = THREE.MathUtils.clamp(
          (Math.abs(speedMs) * 3.6 - 140) / 200,
          0,
          1
        );
        this.lensPass.uniforms.uWetness.value = wetness;
        this.lensPass.uniforms.uRainIntensity.value = rainIntensity;
        this.lensPass.uniforms.uNight.value = nightFactor;
        this.lensPass.uniforms.uHeatHaze.value = heatHaze;
        this.lensPass.uniforms.uTime.value = timeSec;
        this.lensPass.uniforms.uReducedMotion.value = settings.reducedMotion ? 1 : 0;
      }
      this.composer.render();
      this.renderer.setRenderTarget(null);
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    if (
      phase === 'racing' &&
      !hudHidden &&
      !device.isMobileOrTablet &&
      w >= 900 &&
      h >= 560 &&
      settings.cameraTuning.rearMirror &&
      !this.isSoftwareGl
    ) {
      const mw = Math.min(260, Math.round(w * 0.28));
      const mh = 68;
      const safeTopPx = Math.round((settings.hudLayout.tvSafeMarginPct / 100) * h);
      const mx = Math.round((w - mw) * 0.5);
      const my = h - mh - (12 + safeTopPx);

      _carUp.set(0, 1, 0).applyQuaternion(playerQuat);
      this.mirrorCamera.position
        .copy(playerPos)
        .addScaledVector(_carUp, 1.35)
        .addScaledVector(playerForward, -0.4);
      _camDesiredLook.copy(this.mirrorCamera.position).addScaledVector(playerForward, -35);
      const nextMirrorAspect = mw / Math.max(1, mh);
      if (Math.abs(nextMirrorAspect - this.lastMirrorAspect) > 0.001) {
        this.mirrorCamera.aspect = nextMirrorAspect;
        this.mirrorCamera.updateProjectionMatrix();
        this.lastMirrorAspect = nextMirrorAspect;
      }
      this.mirrorCamera.lookAt(_camDesiredLook);

      if (this.mirrorTarget && this.mirrorBlitScene && this.mirrorBlitCamera) {
        if ((this.mirrorFrameCounter++ & 1) === 0) {
          this.renderer.setScissorTest(false);
          this.renderer.setViewport(0, 0, this.mirrorTarget.width, this.mirrorTarget.height);
          this.renderer.setRenderTarget(this.mirrorTarget);
          this.renderer.clear();
          this.renderer.render(this.scene, this.mirrorCamera);
          this.renderer.setRenderTarget(null);
        }

        this.renderer.setScissorTest(true);
        this.scissorActive = true;
        this.renderer.setScissor(mx, my, mw, mh);
        this.renderer.setViewport(mx, my, mw, mh);
        this.lastVpW = mw;
        this.lastVpH = mh;
        this.renderer.render(this.mirrorBlitScene, this.mirrorBlitCamera);
        this.renderer.setScissorTest(false);
        this.scissorActive = false;
      } else {
        this.renderer.setScissorTest(true);
        this.scissorActive = true;
        this.renderer.setScissor(mx, my, mw, mh);
        this.renderer.setViewport(mx, my, mw, mh);
        this.lastVpW = mw;
        this.lastVpH = mh;
        this.renderer.clearDepth();
        this.renderer.render(this.scene, this.mirrorCamera);
        this.renderer.setScissorTest(false);
        this.scissorActive = false;
      }
    }
  }

  public afterDraw(isDisposed: () => boolean, onSchedule: (timerId: number) => void, cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!sync) {
      onSchedule(window.setTimeout(cb, 80));
      return;
    }
    gl.flush();
    const poll = () => {
      if (isDisposed()) {
        gl.deleteSync(sync);
        return;
      }
      const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        onSchedule(window.setTimeout(poll, 5));
      } else {
        gl.deleteSync(sync);
        onSchedule(window.setTimeout(cb, 80));
      }
    };
    onSchedule(window.setTimeout(poll, 5));
  }

  public dispose(): void {
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.planarReflection.dispose();
    this.mirrorTarget?.dispose();
    this.mirrorBlitGeo?.dispose();
    this.mirrorBlitMat?.dispose();
    this.bloomPass?.dispose();
    this.lensPass?.dispose();
    this.outputPass?.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
    if (canvas.parentElement === this.container) {
      this.container.removeChild(canvas);
    }
  }
}

import * as THREE from 'three';
import { GraphicsQuality } from '../types/racing';
import { getDeviceProfile } from './deviceProfile';
import { TrackSceneHandle } from './trackMeshBuilder';

export class PlanarReflectionSystem {
  private rt: THREE.WebGLRenderTarget | null = null;
  private reflectCam = new THREE.PerspectiveCamera();
  private vpMatrix = new THREE.Matrix4();
  private clipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private forwardScratch = new THREE.Vector3();
  private targetScratch = new THREE.Vector3();
  private currentW = 0;
  private currentH = 0;
  private isSoftwareGl: boolean;

  constructor(isSoftwareGl: boolean) {
    this.isSoftwareGl = isSoftwareGl;
  }

  private getResolutionScale(quality: GraphicsQuality): number {
    if (this.isSoftwareGl || quality === 'Performance') return 0;
    const dev = getDeviceProfile();
    if (dev.isMobilePhone) return 0;
    if (dev.isTablet) return quality === 'High' ? 0.38 : 0;
    return quality === 'High' ? 0.56 : 0.38;
  }

  public isEnabled(quality: GraphicsQuality): boolean {
    return this.getResolutionScale(quality) > 0;
  }

  public updateAndRender(params: {
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    mainCamera: THREE.PerspectiveCamera;
    planeY: number;
    quality: GraphicsQuality;
    wetness: number;
    viewportW: number;
    viewportH: number;
    trackHandle: TrackSceneHandle | null;
  }): { texture: THREE.Texture | null; vpMatrix: THREE.Matrix4; strength: number } {
    const {
      renderer,
      scene,
      mainCamera,
      planeY,
      quality,
      wetness,
      viewportW,
      viewportH,
      trackHandle,
    } = params;

    const scale = this.getResolutionScale(quality);
    if (scale <= 0 || wetness <= 0.04 || !trackHandle) {
      return { texture: null, vpMatrix: this.vpMatrix, strength: 0 };
    }

    const w = Math.max(128, Math.round(viewportW * scale));
    const h = Math.max(96, Math.round(viewportH * scale));
    if (!this.rt || this.currentW !== w || this.currentH !== h) {
      this.rt?.dispose();
      this.rt = new THREE.WebGLRenderTarget(w, h, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat,
        depthBuffer: true,
        stencilBuffer: false,
      });
      this.rt.texture.generateMipmaps = false;
      this.currentW = w;
      this.currentH = h;
    }

    this.reflectCam.fov = mainCamera.fov;
    this.reflectCam.aspect = mainCamera.aspect;
    this.reflectCam.near = mainCamera.near;
    this.reflectCam.far = Math.min(mainCamera.far, 2800);
    this.reflectCam.updateProjectionMatrix();

    mainCamera.getWorldDirection(this.forwardScratch);
    this.targetScratch.copy(mainCamera.position).addScaledVector(this.forwardScratch, 60);

    const camY = Math.max(planeY + 0.12, mainCamera.position.y);
    this.reflectCam.position.set(mainCamera.position.x, 2 * planeY - camY, mainCamera.position.z);
    this.reflectCam.up.set(0, 1, 0);
    this.reflectCam.lookAt(
      this.targetScratch.x,
      2 * planeY - this.targetScratch.y,
      this.targetScratch.z
    );
    this.reflectCam.updateMatrixWorld();

    this.vpMatrix.multiplyMatrices(this.reflectCam.projectionMatrix, this.reflectCam.matrixWorldInverse);

    const prevTarget = renderer.getRenderTarget();
    const prevShadows = renderer.shadowMap.enabled;
    const prevClipPlanes = renderer.clippingPlanes;
    const prevLocalClipping = renderer.localClippingEnabled;

    this.clipPlane.set(new THREE.Vector3(0, 1, 0), -planeY + 0.25);

    try {
      trackHandle.setReflectionPassActive?.(true);
      renderer.shadowMap.enabled = false;
      renderer.clippingPlanes = [this.clipPlane];
      renderer.localClippingEnabled = false;
      renderer.setRenderTarget(this.rt);
      renderer.clear();
      renderer.render(scene, this.reflectCam);
    } finally {
      trackHandle.setReflectionPassActive?.(false);
      renderer.setRenderTarget(prevTarget);
      renderer.shadowMap.enabled = prevShadows;
      renderer.clippingPlanes = prevClipPlanes;
      renderer.localClippingEnabled = prevLocalClipping;
    }

    const strength = Math.min(1, wetness * (quality === 'High' ? 1.05 : 0.92) + 0.06);
    return { texture: this.rt.texture, vpMatrix: this.vpMatrix, strength };
  }

  public dispose(): void {
    this.rt?.dispose();
    this.rt = null;
    this.currentW = 0;
    this.currentH = 0;
  }
}

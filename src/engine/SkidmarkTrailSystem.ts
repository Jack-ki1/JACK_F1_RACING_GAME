import * as THREE from 'three';
import { SurfaceMaterial, WheelPatchState } from '../domain/vehicleState';

const MAX_SKID_INSTANCES = 520;

const _dummyPos = new THREE.Vector3();
const _dummyQuat = new THREE.Quaternion();
const _dummyScale = new THREE.Vector3(1, 1, 1);
const _dummyMat = new THREE.Matrix4();
const _rightVec = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);
const _col = new THREE.Color();

// Rear & front wheel track offsets in local car space
const WHEEL_LOCAL_X = [0.82, -0.82, 0.84, -0.84] as const;
const WHEEL_LOCAL_Z = [1.75, 1.75, -1.65, -1.65] as const;

/**
 * Pooled single-draw-call ring-buffered tire rubber skidmark & lockup trail system.
 * Uses pure zero-allocation matrix/color updates on an InstancedMesh plane strip.
 */
export class SkidmarkTrailSystem {
  public readonly group = new THREE.Group();
  private mesh: THREE.InstancedMesh;
  private geometry: THREE.PlaneGeometry;
  private material: THREE.MeshBasicMaterial;
  private streakTex: THREE.CanvasTexture | null = null;
  private writeIndex = 0;
  private activeCount = 0;
  private lastEmitX = [Infinity, Infinity, Infinity, Infinity];
  private lastEmitZ = [Infinity, Infinity, Infinity, Infinity];

  constructor() {
    this.geometry = new THREE.PlaneGeometry(0.36, 1.24);
    this.geometry.rotateX(-Math.PI / 2);

    let alphaMap: THREE.CanvasTexture | undefined;
    if (typeof document !== 'undefined') {
      const cv = document.createElement('canvas');
      cv.width = 64;
      cv.height = 128;
      const ctx = cv.getContext('2d');
      if (ctx) {
        // Three.js alphaMap reads RGB luminance (green channel), so paint white opacity over solid black
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, 64, 128);
        // Longitudinal fade so individual ring-buffered marks melt seamlessly into continuous rubber streaks
        const vGrad = ctx.createLinearGradient(0, 0, 0, 128);
        vGrad.addColorStop(0.0, 'rgb(0,0,0)');
        vGrad.addColorStop(0.18, 'rgb(235,235,235)');
        vGrad.addColorStop(0.5, 'rgb(255,255,255)');
        vGrad.addColorStop(0.82, 'rgb(235,235,235)');
        vGrad.addColorStop(1.0, 'rgb(0,0,0)');
        ctx.fillStyle = vGrad;
        ctx.fillRect(0, 0, 64, 128);
        // Soft outer tire-shoulder falloff + twin contact-patch stress ribs
        ctx.globalCompositeOperation = 'multiply';
        const hGrad = ctx.createLinearGradient(0, 0, 64, 0);
        hGrad.addColorStop(0.0, 'rgb(0,0,0)');
        hGrad.addColorStop(0.16, 'rgb(245,245,245)');
        hGrad.addColorStop(0.38, 'rgb(184,184,184)');
        hGrad.addColorStop(0.5, 'rgb(148,148,148)');
        hGrad.addColorStop(0.62, 'rgb(184,184,184)');
        hGrad.addColorStop(0.84, 'rgb(245,245,245)');
        hGrad.addColorStop(1.0, 'rgb(0,0,0)');
        ctx.fillStyle = hGrad;
        ctx.fillRect(0, 0, 64, 128);
        ctx.globalCompositeOperation = 'source-over';
        alphaMap = new THREE.CanvasTexture(cv);
        alphaMap.needsUpdate = true;
        this.streakTex = alphaMap;
      }
    }

    const matOpts: THREE.MeshBasicMaterialParameters = {
      color: 0xffffff, // Keep white so per-instance colors tint accurately
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    };
    if (alphaMap) matOpts.alphaMap = alphaMap;
    this.material = new THREE.MeshBasicMaterial(matOpts);

    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, MAX_SKID_INSTANCES);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;

    // Pre-initialize instanceColor attribute safely
    _col.setRGB(0.08, 0.08, 0.09);
    for (let i = 0; i < MAX_SKID_INSTANCES; i++) {
      this.mesh.setColorAt(i, _col);
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;

    this.group.add(this.mesh);
  }

  public clear(): void {
    this.writeIndex = 0;
    this.activeCount = 0;
    this.mesh.count = 0;
    for (let i = 0; i < 4; i++) {
      this.lastEmitX[i] = Infinity;
      this.lastEmitZ[i] = Infinity;
    }
  }

  public recordVehicleStep(params: {
    pos: THREE.Vector3;
    forward: THREE.Vector3;
    quat: THREE.Quaternion;
    speedMs: number;
    wheels?: readonly WheelPatchState[];
    slipAmount: number;
    braking: boolean;
  }): void {
    const { pos, forward, quat, speedMs, wheels, slipAmount, braking } = params;
    const absSpeed = Math.abs(speedMs);
    if (absSpeed < 6 || !wheels) return;

    _rightVec.crossVectors(_upVec, forward).normalize();

    let dirtyMatrix = false;
    let dirtyColor = false;

    for (let w = 0; w < 4; w++) {
      const wp = wheels[w];
      if (!wp) continue;
      const latSlip = Math.abs(wp.slipAngleRad);
      const longSlip = Math.abs(wp.slipRatio);
      const isSliding =
        latSlip > 0.14 ||
        longSlip > 0.2 ||
        (braking && longSlip > 0.14 && absSpeed > 18) ||
        slipAmount > 0.34;
      if (!isSliding) continue;

      const wx = pos.x + _rightVec.x * WHEEL_LOCAL_X[w] + forward.x * WHEEL_LOCAL_Z[w];
      const wz = pos.z + _rightVec.z * WHEEL_LOCAL_X[w] + forward.z * WHEEL_LOCAL_Z[w];
      const dx = wx - this.lastEmitX[w];
      const dz = wz - this.lastEmitZ[w];
      if (dx * dx + dz * dz < 0.72 * 0.72) continue;

      this.lastEmitX[w] = wx;
      this.lastEmitZ[w] = wz;

      const idx = this.writeIndex;
      this.writeIndex = (this.writeIndex + 1) % MAX_SKID_INSTANCES;
      if (this.activeCount < MAX_SKID_INSTANCES) {
        this.activeCount++;
      }

      const curbY = wp.bumpOffsetM ? wp.bumpOffsetM * 0.7 : 0;
      _dummyPos.set(wx, pos.y + 0.015 + curbY, wz);
      _dummyQuat.copy(quat);
      const stretch = Math.min(1.65, 0.88 + absSpeed * 0.008);
      _dummyScale.set(w >= 2 ? 1.14 : 0.94, 1, stretch);
      _dummyMat.compose(_dummyPos, _dummyQuat, _dummyScale);
      this.mesh.setMatrixAt(idx, _dummyMat);

      this.pickColorForSurface(wp.surface, _col);
      this.mesh.setColorAt(idx, _col);
      dirtyMatrix = true;
      dirtyColor = true;
    }

    if (dirtyMatrix) {
      this.mesh.count = this.activeCount;
      this.mesh.instanceMatrix.needsUpdate = true;
    }
    if (dirtyColor && this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
    }
  }

  private pickColorForSurface(surface: SurfaceMaterial, out: THREE.Color): void {
    if (surface === 'gravel') {
      out.setRGB(0.46, 0.41, 0.34);
    } else if (surface === 'grass') {
      out.setRGB(0.24, 0.22, 0.14);
    } else if (surface === 'wet_line' || surface === 'puddle') {
      out.setRGB(0.24, 0.27, 0.31);
    } else {
      out.setRGB(0.06, 0.06, 0.07);
    }
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.streakTex?.dispose();
  }
}

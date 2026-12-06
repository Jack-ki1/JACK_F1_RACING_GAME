import * as THREE from 'three';
import { CameraMode, CameraTuning, TrackData } from '../types/racing';

const _camDesiredPos = new THREE.Vector3();
const _camDesiredLook = new THREE.Vector3();
const _camCurrentPos = new THREE.Vector3();
const _camCurrentLook = new THREE.Vector3();
const _carRight = new THREE.Vector3();
const _carUp = new THREE.Vector3();

/**
 * Computes an aspect-compensated vertical FOV (Vert+ hybrid) so portrait phones (~0.46)
 * and 4:3 tablets retain readable horizontal corner visibility without extreme fisheye
 * distortion, while preserving exact designer FOV on 16:9+ widescreens.
 */
export function computeAspectCompensatedFov(
  baseDeg: number,
  aspect: number,
  maxVfovDeg = 102
): number {
  const safeAspect = Math.max(0.42, aspect || 1);
  const refAspect = 1.45;
  if (safeAspect >= refAspect) {
    return THREE.MathUtils.clamp(baseDeg, 40, maxVfovDeg);
  }
  const baseRad = THREE.MathUtils.degToRad(baseDeg);
  const halfTan = Math.tan(baseRad * 0.5);
  // 72% Vert+ compensation keeps side curbs visible in portrait without shrinking the car too tiny
  const effectiveScale = THREE.MathUtils.lerp(1, refAspect / safeAspect, 0.72);
  const vfovDeg = THREE.MathUtils.radToDeg(2 * Math.atan(halfTan * effectiveScale));
  return THREE.MathUtils.clamp(vfovDeg, baseDeg, maxVfovDeg);
}

export class CameraRig {
  public initialized = false;
  public shake = 0;
  private shakePhase = 0;
  private lastFov = 62;
  private smoothLatLag = 0;

  public reset(): void {
    this.initialized = false;
    this.shake = 0;
    this.shakePhase = 0;
    this.smoothLatLag = 0;
  }

  public addShake(amount: number): void {
    this.shake = Math.max(this.shake, amount);
  }

  public update(params: {
    camera: THREE.PerspectiveCamera;
    dt: number;
    phase: string;
    cameraMode: CameraMode;
    homeOrbitAngle: number;
    pos: THREE.Vector3;
    forward: THREE.Vector3;
    quat: THREE.Quaternion;
    speedMs: number;
    steerAngle: number;
    tuning: CameraTuning;
    track: TrackData | null;
    onCurb?: boolean;
    compactTouchHud?: boolean;
  }): void {
    const {
      camera,
      dt,
      phase,
      cameraMode,
      homeOrbitAngle,
      pos: p,
      forward: f,
      quat: q,
      speedMs,
      steerAngle,
      tuning: tune,
      track,
      onCurb = false,
      compactTouchHud = false,
    } = params;

    _carUp.set(0, 1, 0).applyQuaternion(q);
    _carRight.set(-1, 0, 0).applyQuaternion(q);

    const aspect = Math.max(0.42, camera.aspect || 1);
    const isPortrait = aspect < 1.0;
    const isCompactHeight = compactTouchHud && aspect >= 1.25;
    const portraitDistMul = isPortrait
      ? THREE.MathUtils.clamp(1.0 + (1.0 - aspect) * 0.48, 1.0, 1.28)
      : isCompactHeight
        ? 1.04
        : 1.0;

    if (phase === 'home') {
      const dist = isPortrait ? 6.25 * portraitDistMul : isCompactHeight ? 5.95 : 5.65;
      const rightBias = isPortrait ? 0 : isCompactHeight ? 0.52 : 0.92;
      const camX = p.x + Math.sin(homeOrbitAngle) * dist - _carRight.x * rightBias;
      const camZ = p.z + Math.cos(homeOrbitAngle) * dist - _carRight.z * rightBias;
      _camDesiredPos.set(camX, p.y + (isPortrait ? 1.52 : 1.42), camZ);
      _camDesiredLook
        .copy(p)
        .addScaledVector(_carUp, isPortrait ? 0.36 : 0.45)
        .addScaledVector(_carRight, isPortrait ? 0 : isCompactHeight ? -0.35 : -0.68);
      _camCurrentPos.copy(_camDesiredPos);
      _camCurrentLook.copy(_camDesiredLook);
      const homeFov = computeAspectCompensatedFov(44, aspect, 78);
      if (Math.abs(homeFov - this.lastFov) > 0.02) {
        camera.fov = homeFov;
        this.lastFov = homeFov;
        camera.updateProjectionMatrix();
      }
      camera.position.copy(_camCurrentPos);
      camera.lookAt(_camCurrentLook);
      return;
    }

    const speedKmh = Math.abs(speedMs) * 3.6;
    const speedRatio = THREE.MathUtils.clamp(speedKmh / 335, 0, 1);

    let baseFov = 62 + tune.fovOffset;
    let posDamp = 11;
    let lookDamp = 15;
    let maxVfov = 102;

    if (cameraMode === 'Chase') {
      baseFov = THREE.MathUtils.lerp(60, 76, speedRatio) + tune.fovOffset;
      const targetLatLag = -steerAngle * 1.15;
      this.smoothLatLag = THREE.MathUtils.damp(this.smoothLatLag, targetLatLag, 7.5, dt);
      // On mobile/touch viewports, aim slightly lower down the track so the car rises clear of bottom controls
      const lookVertOffset = compactTouchHud ? 0.32 : 0.75;
      const camHeightMul = isPortrait ? 1.04 : isCompactHeight ? 0.96 : 1.0;
      _camDesiredPos
        .copy(p)
        .addScaledVector(f, (-6.9 - speedRatio * 0.72) * tune.distanceScale * portraitDistMul)
        .addScaledVector(_carUp, 2.32 * tune.heightScale * camHeightMul)
        .addScaledVector(_carRight, this.smoothLatLag);
      _camDesiredLook
        .copy(p)
        .addScaledVector(f, (compactTouchHud ? 12.2 : 11) * tune.lookAheadScale)
        .addScaledVector(_carUp, lookVertOffset);
      posDamp = 10;
      lookDamp = 14;
    } else if (cameraMode === 'T-cam') {
      baseFov = THREE.MathUtils.lerp(66, 75, speedRatio) + tune.fovOffset;
      _camDesiredPos.copy(p).addScaledVector(f, -0.22).addScaledVector(_carUp, 1.3);
      _camDesiredLook
        .copy(p)
        .addScaledVector(f, 24 * tune.lookAheadScale)
        .addScaledVector(_carUp, compactTouchHud ? 0.62 : 0.86);
      posDamp = 60;
      lookDamp = 45;
    } else if (cameraMode === 'Cockpit') {
      baseFov = THREE.MathUtils.lerp(68, 76, speedRatio) + tune.fovOffset;
      _camDesiredPos.copy(p).addScaledVector(f, 0.04).addScaledVector(_carUp, 0.82);
      _camDesiredLook
        .copy(p)
        .addScaledVector(f, 22 * tune.lookAheadScale)
        .addScaledVector(_carUp, compactTouchHud ? 0.56 : 0.7);
      posDamp = 60;
      lookDamp = 50;
    } else if (cameraMode === 'Hood') {
      baseFov = THREE.MathUtils.lerp(70, 80, speedRatio) + tune.fovOffset;
      _camDesiredPos.copy(p).addScaledVector(f, 1.45).addScaledVector(_carUp, 0.56);
      _camDesiredLook.copy(p).addScaledVector(f, 26).addScaledVector(_carUp, 0.36);
      posDamp = 60;
      lookDamp = 55;
    } else if (cameraMode === 'TV Pod') {
      baseFov = 54 + tune.fovOffset;
      _camDesiredPos
        .copy(p)
        .addScaledVector(f, -10.5 * tune.distanceScale * portraitDistMul)
        .addScaledVector(_carUp, 4.2 * tune.heightScale)
        .addScaledVector(_carRight, isPortrait ? 2.1 : 3.8);
      _camDesiredLook.copy(p).addScaledVector(f, 6).addScaledVector(_carUp, 0.35);
      posDamp = 7;
      lookDamp = 12;
    } else if (cameraMode === 'Top') {
      baseFov = 54 + tune.fovOffset;
      maxVfov = 86;
      _camDesiredPos
        .copy(p)
        .addScaledVector(f, -19 * tune.distanceScale * portraitDistMul)
        .addScaledVector(_carUp, 36 * tune.heightScale);
      _camDesiredLook.copy(p).addScaledVector(f, 14);
      posDamp = 8;
      lookDamp = 10;
    } else {
      baseFov = 50;
      maxVfov = 80;
      if (track) {
        const b = track.bounds;
        const alt = Math.max(420, b.radius * 2.35) * portraitDistMul;
        _camDesiredPos.set(b.centerX, alt, b.centerZ + alt * 0.18);
        _camDesiredLook.set(b.centerX, 0, b.centerZ);
      } else {
        _camDesiredPos.set(p.x, 500, p.z + 80);
        _camDesiredLook.copy(p);
      }
      posDamp = 6;
      lookDamp = 8;
    }

    const targetFov = computeAspectCompensatedFov(baseFov, aspect, maxVfov);

    if (
      !this.initialized ||
      cameraMode === 'T-cam' ||
      cameraMode === 'Cockpit' ||
      cameraMode === 'Hood'
    ) {
      _camCurrentPos.copy(_camDesiredPos);
      _camCurrentLook.copy(_camDesiredLook);
      this.initialized = true;
    } else {
      const aPos = 1 - Math.exp(-posDamp * dt);
      const aLook = 1 - Math.exp(-lookDamp * dt);
      _camCurrentPos.lerp(_camDesiredPos, aPos);
      _camCurrentLook.lerp(_camDesiredLook, aLook);
    }

    const nextFov = THREE.MathUtils.clamp(THREE.MathUtils.damp(camera.fov, targetFov, 8, dt), 40, 110);
    if (Math.abs(nextFov - this.lastFov) > 0.02) {
      camera.fov = nextFov;
      this.lastFov = nextFov;
      camera.updateProjectionMatrix();
    }

    const curbRumbleAmp = onCurb && Math.abs(speedMs) > 16 ? Math.min(0.032, Math.abs(speedMs) * 0.00042) : 0;
    const totalShake = Math.max(this.shake, curbRumbleAmp);
    if (totalShake > 0.001) {
      this.shakePhase += dt;
      const sx =
        (Math.sin(this.shakePhase * 37.0) + 0.55 * Math.cos(this.shakePhase * 61.3)) * 0.45 * totalShake;
      const sy =
        (Math.cos(this.shakePhase * 43.7) + 0.5 * Math.sin(this.shakePhase * 73.1)) * 0.45 * totalShake;
      camera.position.set(_camCurrentPos.x + sx, _camCurrentPos.y + sy, _camCurrentPos.z);
      this.shake = THREE.MathUtils.damp(this.shake, 0, 12, dt);
    } else {
      camera.position.copy(_camCurrentPos);
    }
    camera.lookAt(_camCurrentLook);
  }
}

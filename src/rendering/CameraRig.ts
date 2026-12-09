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
  maxVfovDeg = 100
): number {
  const safeAspect = Math.max(0.42, aspect || 1);
  const refAspect = 1.45;
  if (safeAspect >= refAspect) {
    return THREE.MathUtils.clamp(baseDeg, 40, maxVfovDeg);
  }
  const baseRad = THREE.MathUtils.degToRad(baseDeg);
  const halfTan = Math.tan(baseRad * 0.5);
  const effectiveScale = THREE.MathUtils.lerp(1, refAspect / safeAspect, 0.72);
  const vfovDeg = THREE.MathUtils.radToDeg(2 * Math.atan(halfTan * effectiveScale));
  return THREE.MathUtils.clamp(vfovDeg, baseDeg, maxVfovDeg);
}

export interface CockpitGForceOffset {
  surgeZ: number;
  lateralX: number;
  apexLookX: number;
  buffetY: number;
}

/**
 * Computes physical driver-head G-force lunge (braking/launch), cornering neck lean,
 * look-to-apex yaw lead, and high-speed aero helmet buffeting.
 */
export function computeCockpitGForceOffset(params: {
  speedMs: number;
  throttle: number;
  brake: number;
  steerAngle: number;
  timeSec: number;
}): CockpitGForceOffset {
  const speedRatio = THREE.MathUtils.clamp(Math.abs(params.speedMs) / 92, 0, 1);
  const clampedBrake = THREE.MathUtils.clamp(params.brake, 0, 1);
  const clampedThrottle = THREE.MathUtils.clamp(params.throttle, 0, 1);
  const surgeZ = clampedBrake * 0.085 * (0.35 + speedRatio * 0.65) - clampedThrottle * 0.048 * (1 - speedRatio * 0.3);
  const lateralX = THREE.MathUtils.clamp(params.steerAngle * speedRatio * 0.16, -0.065, 0.065);
  const apexLookX = THREE.MathUtils.clamp(params.steerAngle * 3.8 * (0.35 + speedRatio * 0.65), -2.4, 2.4);
  const buffetAmp = Math.max(0, (Math.abs(params.speedMs) - 56) / 38) * 0.0055;
  const buffetY =
    buffetAmp > 0
      ? (Math.sin(params.timeSec * 33.7) * 0.65 + Math.cos(params.timeSec * 52.3) * 0.35) * buffetAmp
      : 0;
  return { surgeZ, lateralX, apexLookX, buffetY };
}

export class CameraRig {
  public initialized = false;
  public shake = 0;
  private shakePhase = 0;
  private lastFov = 60;
  private smoothLatLag = 0;
  private smoothSurgeZ = 0;
  private smoothLatX = 0;
  private smoothApexX = 0;
  private smoothHeaveY = 0;
  private lastMode: CameraMode | null = null;

  public reset(): void {
    this.initialized = false;
    this.shake = 0;
    this.shakePhase = 0;
    this.smoothLatLag = 0;
    this.smoothSurgeZ = 0;
    this.smoothLatX = 0;
    this.smoothApexX = 0;
    this.smoothHeaveY = 0;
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
    bodyStyle?: 'f1' | 'supercar';
    onCurb?: boolean;
    compactTouchHud?: boolean;
    throttle?: number;
    brake?: number;
    timeSec?: number;
    terrainHeightSampler?: (x: number, z: number) => number;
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
      bodyStyle = 'f1',
      onCurb = false,
      compactTouchHud = false,
      throttle = 0,
      brake = 0,
      timeSec = 0,
      terrainHeightSampler,
    } = params;

    if (this.lastMode !== cameraMode) {
      this.lastMode = cameraMode;
      this.initialized = false;
    }

    _carUp.set(0, 1, 0).applyQuaternion(q);
    _carRight.set(-1, 0, 0).applyQuaternion(q);

    const aspect = Math.max(0.42, camera.aspect || 1);
    const isPortrait = aspect < 1.0;
    const isCompactHeight = compactTouchHud && aspect >= 1.25;
    const portraitDistMul = isPortrait
      ? THREE.MathUtils.clamp(1.0 + (1.0 - aspect) * 0.45, 1.0, 1.26)
      : isCompactHeight
        ? 1.04
        : 1.0;

    if (phase === 'home') {
      const dist = isPortrait ? 6.1 * portraitDistMul : isCompactHeight ? 5.8 : 5.45;
      const rightBias = isPortrait ? 0 : isCompactHeight ? 0.52 : 0.92;
      const camX = p.x + Math.sin(homeOrbitAngle) * dist - _carRight.x * rightBias;
      const camZ = p.z + Math.cos(homeOrbitAngle) * dist - _carRight.z * rightBias;
      let homeY = p.y + (isPortrait ? 1.5 : 1.42);
      if (terrainHeightSampler) {
        const groundY = terrainHeightSampler(camX, camZ);
        if (Number.isFinite(groundY)) {
          homeY = Math.max(homeY, groundY + 0.65);
        }
      }
      _camDesiredPos.set(camX, homeY, camZ);
      _camDesiredLook
        .copy(p)
        .addScaledVector(_carUp, isPortrait ? 0.38 : 0.46)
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

    const gOffset = computeCockpitGForceOffset({
      speedMs,
      throttle,
      brake,
      steerAngle,
      timeSec,
    });
    this.smoothSurgeZ = THREE.MathUtils.damp(this.smoothSurgeZ, gOffset.surgeZ, 12, dt);
    this.smoothLatX = THREE.MathUtils.damp(this.smoothLatX, gOffset.lateralX, 12, dt);
    this.smoothApexX = THREE.MathUtils.damp(this.smoothApexX, gOffset.apexLookX, 10, dt);
    const targetHeaveY = THREE.MathUtils.clamp((throttle * -0.018 + brake * 0.026) * speedRatio, -0.03, 0.038);
    this.smoothHeaveY = THREE.MathUtils.damp(this.smoothHeaveY, targetHeaveY, 10, dt);

    const isSupercar = bodyStyle === 'supercar';
    let baseFov = 60 + tune.fovOffset;
    let posDamp = 16;
    let lookDamp = 20;
    const maxVfov = 96;
    const minVfov = 42;

    if (cameraMode === 'Chase') {
      // Sim-standard tight chase cam (58-68 deg, crisp tracking, downward apex pitch)
      baseFov = THREE.MathUtils.lerp(58, 68, speedRatio) + tune.fovOffset;
      const targetLatLag = -steerAngle * 0.45;
      this.smoothLatLag = THREE.MathUtils.damp(this.smoothLatLag, targetLatLag, 12, dt);
      const baseHeight = isSupercar ? 1.96 : 1.88;
      const camHeightMul = isPortrait ? 1.04 : isCompactHeight ? 0.98 : 1.0;
      _camDesiredPos
        .copy(p)
        .addScaledVector(f, (-5.4 - speedRatio * 0.42) * tune.distanceScale * portraitDistMul)
        .addScaledVector(_carUp, baseHeight * tune.heightScale * camHeightMul + gOffset.buffetY * 0.5 + this.smoothHeaveY)
        .addScaledVector(_carRight, this.smoothLatLag);
      _camDesiredLook
        .copy(p)
        .addScaledVector(f, (compactTouchHud ? 19.5 : 18.0) * tune.lookAheadScale)
        .addScaledVector(_carUp, compactTouchHud ? 0.42 : 0.55);
      posDamp = 16;
      lookDamp = 20;
    } else if (cameraMode === 'T-Cam') {
      // Roll-hoop / roof pod TV broadcast camera (58-64 deg, elevated sightline over nose & apex)
      baseFov = THREE.MathUtils.lerp(58, 64, speedRatio) + tune.fovOffset;
      _camDesiredPos
        .copy(p)
        .addScaledVector(f, -0.28 + this.smoothSurgeZ * 0.3)
        .addScaledVector(_carUp, (isSupercar ? 1.44 : 1.32) + gOffset.buffetY * 0.6)
        .addScaledVector(_carRight, this.smoothLatX * 0.35);
      _camDesiredLook
        .copy(p)
        .addScaledVector(f, 22 * tune.lookAheadScale)
        .addScaledVector(_carUp, compactTouchHud ? 0.44 : 0.48)
        .addScaledVector(_carRight, -this.smoothApexX * 0.3);
      posDamp = 65;
      lookDamp = 52;
    } else if (cameraMode === 'Cockpit') {
      // True driver eye-line camera (60-66 deg, G-force lunge & look-to-apex yaw)
      baseFov = THREE.MathUtils.lerp(60, 66, speedRatio) + tune.fovOffset;
      _camDesiredPos
        .copy(p)
        .addScaledVector(f, 0.08 + this.smoothSurgeZ)
        .addScaledVector(_carUp, (isSupercar ? 0.94 : 0.78) + gOffset.buffetY)
        .addScaledVector(_carRight, this.smoothLatX);
      _camDesiredLook
        .copy(p)
        .addScaledVector(f, 24 * tune.lookAheadScale)
        .addScaledVector(_carUp, isSupercar ? 0.80 : 0.68)
        .addScaledVector(_carRight, -this.smoothApexX);
      posDamp = 65;
      lookDamp = 55;
    } else {
      // 'Hood' — clean nose/bonnet speed cam (56-62 deg, crisp braking reference)
      baseFov = THREE.MathUtils.lerp(56, 62, speedRatio) + tune.fovOffset;
      _camDesiredPos
        .copy(p)
        .addScaledVector(f, 1.25 + this.smoothSurgeZ * 0.3)
        .addScaledVector(_carUp, (isSupercar ? 0.80 : 0.56) + gOffset.buffetY * 0.6);
      _camDesiredLook
        .copy(p)
        .addScaledVector(f, 26 * tune.lookAheadScale)
        .addScaledVector(_carUp, 0.42)
        .addScaledVector(_carRight, -this.smoothApexX * 0.55);
      posDamp = 65;
      lookDamp = 58;
    }

    const targetFov = THREE.MathUtils.clamp(
      computeAspectCompensatedFov(Math.max(minVfov, baseFov), aspect, maxVfov),
      minVfov,
      maxVfov
    );

    if (!this.initialized || cameraMode === 'T-Cam' || cameraMode === 'Cockpit' || cameraMode === 'Hood') {
      _camCurrentPos.copy(_camDesiredPos);
      _camCurrentLook.copy(_camDesiredLook);
      this.initialized = true;
    } else {
      const aPos = 1 - Math.exp(-posDamp * dt);
      const aLook = 1 - Math.exp(-lookDamp * dt);
      _camCurrentPos.lerp(_camDesiredPos, aPos);
      _camCurrentLook.lerp(_camDesiredLook, aLook);
    }

    const nextFov = THREE.MathUtils.clamp(THREE.MathUtils.damp(camera.fov, targetFov, 9, dt), minVfov, 102);
    if (Math.abs(nextFov - this.lastFov) > 0.02) {
      camera.fov = nextFov;
      this.lastFov = nextFov;
      camera.updateProjectionMatrix();
    }

    if (terrainHeightSampler && cameraMode === 'Chase') {
      const groundY = terrainHeightSampler(_camCurrentPos.x, _camCurrentPos.z);
      if (Number.isFinite(groundY) && _camCurrentPos.y < groundY + 0.56) {
        _camCurrentPos.y = groundY + 0.56;
      }
    }

    const curbRumbleAmp =
      onCurb && Math.abs(speedMs) > 16
        ? Math.min(0.028, Math.abs(speedMs) * 0.00038)
        : 0;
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

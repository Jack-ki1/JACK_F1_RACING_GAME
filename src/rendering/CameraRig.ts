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
    reducedMotion?: boolean;
    directorMode?: 'none' | 'grid_intro' | 'podium' | 'tv_director';
    directorElapsedSec?: number;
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
      bodyStyle = 'f1',
      onCurb = false,
      compactTouchHud = false,
      throttle = 0,
      brake = 0,
      timeSec = 0,
      terrainHeightSampler,
      reducedMotion = false,
      directorMode = 'none',
      directorElapsedSec = 0,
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

    if (directorMode === 'grid_intro' && directorElapsedSec < 2.2) {
      const tNorm = THREE.MathUtils.clamp(directorElapsedSec / 2.2, 0, 1);
      const angle = THREE.MathUtils.lerp(-0.95, 0.25, tNorm);
      const dist = THREE.MathUtils.lerp(9.5, 5.4, tNorm);
      _camDesiredPos
        .copy(p)
        .addScaledVector(f, -Math.cos(angle) * dist)
        .addScaledVector(_carRight, Math.sin(angle) * dist)
        .addScaledVector(_carUp, THREE.MathUtils.lerp(3.1, 1.9, tNorm));
      _camDesiredLook.copy(p).addScaledVector(f, 5.5).addScaledVector(_carUp, 0.6);
      camera.position.copy(_camDesiredPos);
      camera.lookAt(_camDesiredLook);
      return;
    }

    if (directorMode === 'podium') {
      const orbitA = timeSec * 0.42;
      _camDesiredPos.set(p.x + Math.sin(orbitA) * 7.2, p.y + 2.4, p.z + Math.cos(orbitA) * 7.2);
      _camDesiredLook.copy(p).addScaledVector(_carUp, 0.7);
      camera.position.copy(_camDesiredPos);
      camera.lookAt(_camDesiredLook);
      return;
    }

    if (directorMode === 'tv_director' || (phase !== 'home' && cameraMode === 'TV')) {
      // Deterministic trackside & helicopter camera cuts anchored to TrackDesign anchors without frame popping
      const anchors = track?.design?.anchors ?? [];
      if (track && track.samples.length > 0) {
        let bestAnchor = anchors[0];
        let bestDistSq = Infinity;
        for (let i = 0; i < anchors.length; i++) {
          const a = anchors[i];
          const sIdx = Math.floor(((a.t % 1) + 1) % 1 * track.samples.length) % track.samples.length;
          const sp = track.samples[sIdx];
          if (!sp) continue;
          const anchorLat = a.side * 16;
          const ax = sp.position.x + sp.right.x * anchorLat;
          const az = sp.position.z + sp.right.z * anchorLat;
          const dx = ax - p.x;
          const dz = az - p.z;
          const dSq = dx * dx + dz * dz;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestAnchor = a;
          }
        }
        const isHeli = Math.floor(timeSec / 8) % 3 === 2;
        if (isHeli) {
          _camDesiredPos.set(p.x - f.x * 16 + 10, p.y + 18, p.z - f.z * 16 + 8);
          _camDesiredLook.copy(p).addScaledVector(_carUp, 0.6);
          const zoomFov = 46;
          if (Math.abs(zoomFov - this.lastFov) > 0.25) {
            camera.fov = zoomFov;
            this.lastFov = zoomFov;
            camera.updateProjectionMatrix();
          }
          camera.position.copy(_camDesiredPos);
          camera.lookAt(_camDesiredLook);
          return;
        }
        // Use authored corner/facility anchor when within 95 m; otherwise synthesize trackside straight cranes every 110 m
        if (bestAnchor && bestDistSq <= 95 * 95) {
          const sp =
            track.samples[
              Math.floor(((bestAnchor.t % 1) + 1) % 1 * track.samples.length) % track.samples.length
            ];
          if (sp) {
            const lat = bestAnchor.side * 17;
            _camDesiredPos.set(
              sp.position.x + sp.right.x * lat,
              sp.position.y + 5.6,
              sp.position.z + sp.right.z * lat
            );
            _camDesiredLook.copy(p).addScaledVector(_carUp, 0.6);
            const zoomFov = THREE.MathUtils.clamp(52 - Math.sqrt(bestDistSq) * 0.2, 26, 52);
            if (Math.abs(zoomFov - this.lastFov) > 0.25) {
              camera.fov = zoomFov;
              this.lastFov = zoomFov;
              camera.updateProjectionMatrix();
            }
            camera.position.copy(_camDesiredPos);
            camera.lookAt(_camDesiredLook);
            return;
          }
        }
        // Trackside straight crane 38 m ahead of car along track right/left shoulder
        const sideSign = Math.floor(timeSec / 10) % 2 === 0 ? 1 : -1;
        _camDesiredPos
          .copy(p)
          .addScaledVector(f, 34)
          .addScaledVector(_carRight, sideSign * 16.5)
          .addScaledVector(_carUp, 5.4);
        _camDesiredLook.copy(p).addScaledVector(_carUp, 0.55);
        const zoomFov = 34;
        if (Math.abs(zoomFov - this.lastFov) > 0.25) {
          camera.fov = zoomFov;
          this.lastFov = zoomFov;
          camera.updateProjectionMatrix();
        }
        camera.position.copy(_camDesiredPos);
        camera.lookAt(_camDesiredLook);
        return;
      }
      // Fallback helicopter broadcast angle if track samples are unavailable
      _camDesiredPos.set(p.x - f.x * 14 + 9, p.y + 14, p.z - f.z * 14 + 7);
      _camDesiredLook.copy(p).addScaledVector(_carUp, 0.6);
      camera.position.copy(_camDesiredPos);
      camera.lookAt(_camDesiredLook);
      return;
    }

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

    const gOffset = reducedMotion
      ? { surgeZ: 0, lateralX: 0, apexLookX: 0, buffetY: 0 }
      : computeCockpitGForceOffset({
          speedMs,
          throttle,
          brake,
          steerAngle,
          timeSec,
        });
    this.smoothSurgeZ = THREE.MathUtils.damp(this.smoothSurgeZ, gOffset.surgeZ, 12, dt);
    this.smoothLatX = THREE.MathUtils.damp(this.smoothLatX, gOffset.lateralX, 12, dt);
    this.smoothApexX = THREE.MathUtils.damp(this.smoothApexX, gOffset.apexLookX, 10, dt);
    const targetHeaveY = reducedMotion
      ? 0
      : THREE.MathUtils.clamp((throttle * -0.018 + brake * 0.026) * speedRatio, -0.03, 0.038);
    this.smoothHeaveY = THREE.MathUtils.damp(this.smoothHeaveY, targetHeaveY, 10, dt);

    const isSupercar = bodyStyle === 'supercar';
    let baseFov = 60 + tune.fovOffset;
    let posDamp = 16;
    let lookDamp = 20;
    const maxVfov = 96;
    const minVfov = 42;

    if (cameraMode === 'Chase') {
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
      baseFov = THREE.MathUtils.lerp(60, 66, speedRatio) + tune.fovOffset;
      _camDesiredPos
        .copy(p)
        .addScaledVector(f, 0.28 + this.smoothSurgeZ)
        .addScaledVector(_carUp, (isSupercar ? 0.96 : 0.80) + gOffset.buffetY)
        .addScaledVector(_carRight, this.smoothLatX);
      _camDesiredLook
        .copy(p)
        .addScaledVector(f, 24 * tune.lookAheadScale)
        .addScaledVector(_carUp, isSupercar ? 0.82 : 0.68)
        .addScaledVector(_carRight, -this.smoothApexX);
      posDamp = 65;
      lookDamp = 55;
    } else {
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
      !reducedMotion && onCurb && Math.abs(speedMs) > 16
        ? Math.min(0.028, Math.abs(speedMs) * 0.00038)
        : 0;
    const speedVibrationAmp =
      !reducedMotion && (cameraMode === 'Cockpit' || cameraMode === 'Hood') && speedKmh > 220
        ? Math.min(0.009, ((speedKmh - 220) / 140) * 0.008)
        : 0;
    const totalShake = reducedMotion ? 0 : Math.max(this.shake, curbRumbleAmp, speedVibrationAmp);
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

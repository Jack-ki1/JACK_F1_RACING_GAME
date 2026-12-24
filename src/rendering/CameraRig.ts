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
  private smoothLongLag = 0;
  private smoothCamRoll = 0;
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
    this.smoothLongLag = 0;
    this.smoothCamRoll = 0;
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
    cockpitEyeOffset?: { x: number; y: number; z: number };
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
      cockpitEyeOffset,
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
    camera.up.set(0, 1, 0);

    const aspect = Math.max(0.42, camera.aspect || 1);
    const isPortrait = aspect < 1.0;
    const isCompactHeight = compactTouchHud && aspect >= 1.25;
    const portraitDistMul = isPortrait
      ? THREE.MathUtils.clamp(1.0 + (1.0 - aspect) * 0.12, 1.0, 1.08)
      : isCompactHeight
        ? 1.0
        : 1.0;

    if (directorMode === 'grid_intro' && directorElapsedSec < 2.2) {
      const tNorm = THREE.MathUtils.clamp(directorElapsedSec / 2.2, 0, 1);
      // Smooth easeInOutCubic sweep from front-quarter broadcast establishing shot into Chase
      const ease = tNorm < 0.5 ? 4 * tNorm * tNorm * tNorm : 1 - Math.pow(-2 * tNorm + 2, 3) / 2;
      const angle = THREE.MathUtils.lerp(-0.92, 0.14, ease);
      const dist = THREE.MathUtils.lerp(9.0, 4.48, ease);
      _camDesiredPos
        .copy(p)
        .addScaledVector(f, -Math.cos(angle) * dist)
        .addScaledVector(_carRight, Math.sin(angle) * dist)
        .addScaledVector(_carUp, THREE.MathUtils.lerp(2.85, 1.32, ease));
      if (terrainHeightSampler) {
        const gY = terrainHeightSampler(_camDesiredPos.x, _camDesiredPos.z);
        if (Number.isFinite(gY)) _camDesiredPos.y = Math.max(_camDesiredPos.y, gY + 0.65);
      }
      _camDesiredLook.copy(p).addScaledVector(f, THREE.MathUtils.lerp(4.2, 8.2, ease)).addScaledVector(_carUp, 0.58);
      const introFov = computeAspectCompensatedFov(THREE.MathUtils.lerp(48, 56, ease), aspect, 90);
      if (Math.abs(introFov - this.lastFov) > 0.05) {
        camera.fov = introFov;
        this.lastFov = introFov;
        camera.updateProjectionMatrix();
      }
      // Seed chase damping state so lights-out blends seamlessly without a frame pop
      _camCurrentPos.copy(_camDesiredPos);
      _camCurrentLook.copy(_camDesiredLook);
      this.initialized = true;
      camera.position.copy(_camDesiredPos);
      camera.lookAt(_camDesiredLook);
      return;
    }

    if (directorMode === 'podium') {
      const orbitA = timeSec * 0.40;
      const px = p.x + Math.sin(orbitA) * 6.8;
      const pz = p.z + Math.cos(orbitA) * 6.8;
      let py = p.y + 2.25;
      if (terrainHeightSampler) {
        const gY = terrainHeightSampler(px, pz);
        if (Number.isFinite(gY)) py = Math.max(py, gY + 0.65);
      }
      _camDesiredPos.set(px, py, pz);
      _camDesiredLook.copy(p).addScaledVector(_carUp, 0.68);
      const podFov = computeAspectCompensatedFov(46, aspect, 82);
      if (Math.abs(podFov - this.lastFov) > 0.05) {
        camera.fov = podFov;
        this.lastFov = podFov;
        camera.updateProjectionMatrix();
      }
      camera.position.copy(_camDesiredPos);
      camera.lookAt(_camDesiredLook);
      return;
    }

    if (directorMode === 'tv_director') {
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
            const tx = sp.position.x + sp.right.x * lat;
            const tz = sp.position.z + sp.right.z * lat;
            let ty = sp.position.y + 5.6;
            if (terrainHeightSampler) {
              const gY = terrainHeightSampler(tx, tz);
              if (Number.isFinite(gY)) ty = Math.max(ty, gY + 1.2);
            }
            _camDesiredPos.set(tx, ty, tz);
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
        // Trackside straight crane 34 m ahead of car along track right/left shoulder
        const sideSign = Math.floor(timeSec / 10) % 2 === 0 ? 1 : -1;
        _camDesiredPos
          .copy(p)
          .addScaledVector(f, 34)
          .addScaledVector(_carRight, sideSign * 16.5)
          .addScaledVector(_carUp, 5.4);
        if (terrainHeightSampler) {
          const gY = terrainHeightSampler(_camDesiredPos.x, _camDesiredPos.z);
          if (Number.isFinite(gY)) _camDesiredPos.y = Math.max(_camDesiredPos.y, gY + 1.2);
        }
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
      const dist = isPortrait ? 3.55 * portraitDistMul : isCompactHeight ? 3.35 : 3.15;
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
      // Hero chase framing: strong lower-center car scale with dynamic launch pullback, braking dive, and apex look-ahead
      baseFov = THREE.MathUtils.lerp(56, 61.5, speedRatio) + tune.fovOffset;
      const targetLatLag = -steerAngle * (0.34 + speedRatio * 0.14);
      this.smoothLatLag = THREE.MathUtils.damp(this.smoothLatLag, targetLatLag, 12, dt);
      const targetLongLag = reducedMotion
        ? 0
        : THREE.MathUtils.clamp(throttle * 0.34 - brake * 0.30, -0.32, 0.36) * (0.35 + speedRatio * 0.65);
      this.smoothLongLag = THREE.MathUtils.damp(this.smoothLongLag, targetLongLag, 8.5, dt);
      const baseHeight = isSupercar ? 1.36 : 1.32;
      const backDist = (isSupercar ? 4.42 : 4.48) + speedRatio * 0.24 + this.smoothLongLag;
      const camH = baseHeight * tune.heightScale + gOffset.buffetY * 0.35 + this.smoothHeaveY;
      // -4.2 deg downward pitch frames the car heroically low while opening alpine horizon & mountain sightlines
      const lookFwd = (10.5 + speedRatio * 2.4) * tune.lookAheadScale;
      const lookY = Math.max(0.45, camH - (backDist + lookFwd) * Math.tan(THREE.MathUtils.degToRad(4.2)));
      _camDesiredPos
        .copy(p)
        .addScaledVector(f, -backDist * tune.distanceScale * portraitDistMul)
        .addScaledVector(_carUp, camH)
        .addScaledVector(_carRight, this.smoothLatLag);
      _camDesiredLook
        .copy(p)
        .addScaledVector(f, lookFwd)
        .addScaledVector(_carUp, lookY)
        .addScaledVector(_carRight, reducedMotion ? 0 : -this.smoothApexX * 0.52);
      // Subtle damped bank/roll horizon follow (±2.4 deg max) so steep banking feels grounded without nausea
      const targetRoll = reducedMotion ? 0 : THREE.MathUtils.clamp(Math.atan2(_carUp.dot(_carRight), _carUp.y) * 0.18 + steerAngle * speedRatio * 0.032, -0.042, 0.042);
      this.smoothCamRoll = THREE.MathUtils.damp(this.smoothCamRoll, targetRoll, 9, dt);
      camera.up.set(-Math.sin(this.smoothCamRoll) * _carRight.x, Math.cos(this.smoothCamRoll), -Math.sin(this.smoothCamRoll) * _carRight.z).normalize();
      posDamp = 15;
      lookDamp = 19;
    } else if (cameraMode === 'Nose') {
      // LibreCorsa T-Cam (roll-hoop / roof onboard): pos [0, 1.14..1.42, -0.28], pitch -8 deg, fov 59
      baseFov = THREE.MathUtils.lerp(58, 62, speedRatio) + tune.fovOffset;
      const baseHeight = isSupercar ? 1.42 : 1.15;
      const camZ = -0.28 + this.smoothSurgeZ * 0.14;
      const camH = baseHeight + gOffset.buffetY * 0.35;
      const lookFwd = 10.0 * tune.lookAheadScale;
      const lookY = Math.max(0.1, camH - (lookFwd - camZ) * Math.tan(THREE.MathUtils.degToRad(8)));
      _camDesiredPos
        .copy(p)
        .addScaledVector(f, camZ)
        .addScaledVector(_carUp, camH)
        .addScaledVector(_carRight, this.smoothLatX * 0.4);
      _camDesiredLook
        .copy(p)
        .addScaledVector(f, lookFwd)
        .addScaledVector(_carUp, lookY)
        .addScaledVector(_carRight, -this.smoothApexX * 0.22);
      posDamp = 28;
      lookDamp = 26;
    } else if (cameraMode === 'Deep') {
      // Deep: low close-up rear hero chase kept clear behind the rear wing & diffuser
      baseFov = THREE.MathUtils.lerp(60, 64.5, speedRatio) + tune.fovOffset;
      const targetLatLag = -steerAngle * 0.22;
      this.smoothLatLag = THREE.MathUtils.damp(this.smoothLatLag, targetLatLag, 14, dt);
      const baseHeight = isSupercar ? 1.24 : 1.12;
      const backDist = (isSupercar ? 3.1 : 3.35) + speedRatio * 0.2;
      const camH = baseHeight * tune.heightScale + this.smoothHeaveY * 0.65;
      const lookFwd = 7.4 * tune.lookAheadScale;
      const lookY = Math.max(0.36, camH - (backDist + lookFwd) * Math.tan(THREE.MathUtils.degToRad(4.8)));
      _camDesiredPos
        .copy(p)
        .addScaledVector(f, -backDist * tune.distanceScale * portraitDistMul)
        .addScaledVector(_carUp, camH)
        .addScaledVector(_carRight, this.smoothLatLag);
      _camDesiredLook
        .copy(p)
        .addScaledVector(f, lookFwd)
        .addScaledVector(_carUp, lookY)
        .addScaledVector(_carRight, reducedMotion ? 0 : -this.smoothApexX * 0.28);
      posDamp = 18;
      lookDamp = 22;
    } else {
      // In-Vehicle: driver eye view seated inside the cockpit looking through the windscreen
      baseFov = THREE.MathUtils.lerp(64, 69, speedRatio) + tune.fovOffset;
      const eyeX = cockpitEyeOffset?.x ?? (isSupercar ? 0.32 : 0);
      const eyeY = (cockpitEyeOffset?.y ?? (isSupercar ? 0.88 : 0.72)) + gOffset.buffetY * 0.45;
      const eyeZ = (cockpitEyeOffset?.z ?? (isSupercar ? -0.04 : 0.14)) + this.smoothSurgeZ * 0.22;
      const lookFwd = 14.0 * tune.lookAheadScale;
      const lookY = Math.max(0.18, eyeY - (lookFwd - eyeZ) * Math.tan(THREE.MathUtils.degToRad(2.8)));
      _camDesiredPos
        .copy(p)
        .addScaledVector(f, eyeZ)
        .addScaledVector(_carUp, eyeY)
        .addScaledVector(_carRight, -eyeX + this.smoothLatX * 0.35);
      _camDesiredLook
        .copy(p)
        .addScaledVector(f, lookFwd)
        .addScaledVector(_carUp, lookY)
        .addScaledVector(_carRight, -eyeX - this.smoothApexX * 0.32);
      posDamp = 32;
      lookDamp = 30;
    }

    const targetFov = THREE.MathUtils.clamp(
      computeAspectCompensatedFov(Math.max(minVfov, baseFov), aspect, maxVfov),
      minVfov,
      maxVfov
    );

    if (!this.initialized || cameraMode === 'Nose' || cameraMode === 'In-Vehicle') {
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

    if (terrainHeightSampler && cameraMode !== 'In-Vehicle') {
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
      !reducedMotion && (cameraMode === 'Nose' || cameraMode === 'In-Vehicle') && speedKmh > 220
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
      camera.lookAt(_camCurrentLook.x + sx * 0.35, _camCurrentLook.y + sy * 0.35, _camCurrentLook.z);
      this.shake = THREE.MathUtils.damp(this.shake, 0, 12, dt);
    } else {
      camera.position.copy(_camCurrentPos);
      camera.lookAt(_camCurrentLook);
    }
  }
}

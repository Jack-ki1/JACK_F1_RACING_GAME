import * as THREE from 'three';
import { CameraMode, CameraTuning, TrackData } from '../types/racing';

const _camDesiredPos = new THREE.Vector3();
const _camDesiredLook = new THREE.Vector3();
const _camCurrentPos = new THREE.Vector3();
const _camCurrentLook = new THREE.Vector3();
const _carRight = new THREE.Vector3();
const _carUp = new THREE.Vector3();

export class CameraRig {
  public initialized = false;
  public shake = 0;
  private lastFov = 62;
  private smoothLatLag = 0;

  public reset(): void {
    this.initialized = false;
    this.shake = 0;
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
    } = params;

    _carUp.set(0, 1, 0).applyQuaternion(q);
    _carRight.set(-1, 0, 0).applyQuaternion(q);

    const aspect = Math.max(0.42, camera.aspect || 1);
    const isPortrait = aspect < 1.0;
    const portraitBoost =
      aspect < 1.15 ? Math.min(28, (1.15 / Math.max(0.45, aspect) - 1) * 18) : 0;
    const portraitDistMul = isPortrait
      ? THREE.MathUtils.clamp(1.0 + (1.0 - aspect) * 0.65, 1.0, 1.38)
      : 1.0;

    if (phase === 'home') {
      const dist = isPortrait ? 6.1 * portraitDistMul : 5.65;
      const rightBias = isPortrait ? 0 : 0.92;
      const camX = p.x + Math.sin(homeOrbitAngle) * dist - _carRight.x * rightBias;
      const camZ = p.z + Math.cos(homeOrbitAngle) * dist - _carRight.z * rightBias;
      _camDesiredPos.set(camX, p.y + (isPortrait ? 1.56 : 1.42), camZ);
      _camDesiredLook
        .copy(p)
        .addScaledVector(_carUp, isPortrait ? 0.42 : 0.45)
        .addScaledVector(_carRight, isPortrait ? 0 : -0.68);
      _camCurrentPos.copy(_camDesiredPos);
      _camCurrentLook.copy(_camDesiredLook);
      const homeFov = 44 + portraitBoost * 0.72;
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

    let targetFov = 62 + tune.fovOffset + portraitBoost;
    let posDamp = 11;
    let lookDamp = 15;

    if (cameraMode === 'Chase') {
      targetFov = THREE.MathUtils.lerp(60, 78, speedRatio) + tune.fovOffset + portraitBoost;
      const targetLatLag = -steerAngle * 1.15;
      this.smoothLatLag = THREE.MathUtils.damp(this.smoothLatLag, targetLatLag, 7.5, dt);
      _camDesiredPos
        .copy(p)
        .addScaledVector(f, (-6.9 - speedRatio * 0.75) * tune.distanceScale * portraitDistMul)
        .addScaledVector(_carUp, 2.35 * tune.heightScale * (isPortrait ? 1.08 : 1))
        .addScaledVector(_carRight, this.smoothLatLag);
      _camDesiredLook
        .copy(p)
        .addScaledVector(f, 11 * tune.lookAheadScale)
        .addScaledVector(_carUp, 0.75);
      posDamp = 10;
      lookDamp = 14;
    } else if (cameraMode === 'T-cam') {
      targetFov = THREE.MathUtils.lerp(66, 76, speedRatio) + tune.fovOffset + portraitBoost * 0.78;
      _camDesiredPos.copy(p).addScaledVector(f, -0.22).addScaledVector(_carUp, 1.3);
      _camDesiredLook
        .copy(p)
        .addScaledVector(f, 24 * tune.lookAheadScale)
        .addScaledVector(_carUp, 0.86);
      posDamp = 60;
      lookDamp = 45;
    } else if (cameraMode === 'Cockpit') {
      targetFov = THREE.MathUtils.lerp(68, 76, speedRatio) + tune.fovOffset + portraitBoost * 0.78;
      _camDesiredPos.copy(p).addScaledVector(f, 0.04).addScaledVector(_carUp, 0.82);
      _camDesiredLook
        .copy(p)
        .addScaledVector(f, 22 * tune.lookAheadScale)
        .addScaledVector(_carUp, 0.7);
      posDamp = 60;
      lookDamp = 50;
    } else if (cameraMode === 'Hood') {
      targetFov = THREE.MathUtils.lerp(70, 82, speedRatio) + tune.fovOffset + portraitBoost * 0.75;
      _camDesiredPos.copy(p).addScaledVector(f, 1.45).addScaledVector(_carUp, 0.56);
      _camDesiredLook.copy(p).addScaledVector(f, 26).addScaledVector(_carUp, 0.42);
      posDamp = 60;
      lookDamp = 55;
    } else if (cameraMode === 'TV Pod') {
      targetFov = 54 + tune.fovOffset + portraitBoost;
      _camDesiredPos
        .copy(p)
        .addScaledVector(f, -10.5 * tune.distanceScale * portraitDistMul)
        .addScaledVector(_carUp, 4.2 * tune.heightScale)
        .addScaledVector(_carRight, isPortrait ? 2.4 : 3.8);
      _camDesiredLook.copy(p).addScaledVector(f, 6).addScaledVector(_carUp, 0.5);
      posDamp = 7;
      lookDamp = 12;
    } else if (cameraMode === 'Top') {
      targetFov = 54 + tune.fovOffset + portraitBoost * 0.65;
      _camDesiredPos
        .copy(p)
        .addScaledVector(f, -19 * tune.distanceScale * portraitDistMul)
        .addScaledVector(_carUp, 36 * tune.heightScale);
      _camDesiredLook.copy(p).addScaledVector(f, 14);
      posDamp = 8;
      lookDamp = 10;
    } else {
      targetFov = 50 + portraitBoost * 0.5;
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

    if (this.shake > 0.001) {
      const sx = (Math.random() - 0.5) * this.shake;
      const sy = (Math.random() - 0.5) * this.shake;
      camera.position.set(_camCurrentPos.x + sx, _camCurrentPos.y + sy, _camCurrentPos.z);
      this.shake = THREE.MathUtils.damp(this.shake, 0, 12, dt);
    } else {
      camera.position.copy(_camCurrentPos);
    }
    camera.lookAt(_camCurrentLook);
  }
}

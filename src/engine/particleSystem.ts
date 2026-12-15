import * as THREE from 'three';
import { resolveWeatherProfile } from '../domain/weather';
import { WeatherMode } from '../types/racing';
import { getDeviceProfile } from './deviceProfile';
import { ProceduralTexturePack } from './proceduralTextures';

export interface RainOcclusionVolume {
  x: number;
  z: number;
  minY: number;
  maxY: number;
  halfW: number;
  halfD: number;
  cosY: number;
  sinY: number;
}

interface ParticleSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  r: number;
  g: number;
  b: number;
}

const _rainDummy = new THREE.Object3D();
const _rainTiltQuat = new THREE.Quaternion();
const _rainUp = new THREE.Vector3(0, 1, 0);
const _rainVelDir = new THREE.Vector3(0, -1, 0);
const _rainBaseCol = new THREE.Color(0xdbeafe);
const _rainTintScratch = new THREE.Color();

export class RaceParticleSystem {
  public group = new THREE.Group();

  private maxParticles: number;
  private rainCount: number;
  private slots: ParticleSlot[] = [];
  private cursor = 0;
  private activeCount = 0;
  private dirty = false;
  private points: THREE.Points;
  private pointsGeo: THREE.BufferGeometry;
  private pointsMat: THREE.PointsMaterial;
  private posAttr: THREE.BufferAttribute;
  private colAttr: THREE.BufferAttribute;

  private rainMesh: THREE.InstancedMesh;
  private rainGeo: THREE.PlaneGeometry;
  private rainMat: THREE.MeshBasicMaterial;
  private rainOffsets: Float32Array;
  private rainSpeeds: Float32Array;
  private rainScales: Float32Array;
  private occlusionVolumes: RainOcclusionVolume[] = [];

  constructor(textures: ProceduralTexturePack) {
    const compact = getDeviceProfile().isMobileOrTablet;
    this.maxParticles = compact ? 130 : 260;
    this.rainCount = compact ? 320 : 720;

    for (let i = 0; i < this.maxParticles; i++) {
      this.slots.push({
        active: false,
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 1,
        r: 1,
        g: 1,
        b: 1,
      });
    }

    const posArr = new Float32Array(this.maxParticles * 3);
    const colArr = new Float32Array(this.maxParticles * 3);
    for (let i = 0; i < this.maxParticles; i++) {
      posArr[i * 3 + 1] = -999;
    }

    this.pointsGeo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(posArr, 3);
    this.colAttr = new THREE.BufferAttribute(colArr, 3);
    this.pointsGeo.setAttribute('position', this.posAttr);
    this.pointsGeo.setAttribute('color', this.colAttr);

    this.pointsMat = new THREE.PointsMaterial({
      size: 1.25,
      map: textures.particleMap,
      vertexColors: true,
      transparent: true,
      opacity: 0.74,
      depthWrite: false,
      sizeAttenuation: true,
    });

    this.points = new THREE.Points(this.pointsGeo, this.pointsMat);
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.group.add(this.points);

    // Velocity-aligned instanced rain streak quads around player & camera
    this.rainGeo = new THREE.PlaneGeometry(0.018, 2.4);
    this.rainMat = new THREE.MeshBasicMaterial({
      color: 0xc5d4e4,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.rainMesh = new THREE.InstancedMesh(this.rainGeo, this.rainMat, this.rainCount);
    this.rainMesh.frustumCulled = false;
    this.rainMesh.visible = false;

    this.rainOffsets = new Float32Array(this.rainCount * 3);
    this.rainSpeeds = new Float32Array(this.rainCount);
    this.rainScales = new Float32Array(this.rainCount);
    for (let i = 0; i < this.rainCount; i++) {
      // Deterministic Halton-like stratified dispersion
      const r1 = ((i * 73) % 199) / 199 - 0.5;
      const r2 = ((i * 137) % 211) / 211;
      const r3 = ((i * 179) % 223) / 223 - 0.5;
      this.rainOffsets[i * 3] = r1 * 54;
      this.rainOffsets[i * 3 + 1] = r2 * 28;
      this.rainOffsets[i * 3 + 2] = r3 * 54;
      this.rainSpeeds[i] = 18 + (i % 11) * 2.8;
      this.rainScales[i] = 0.55 + ((i * 11) % 10) * 0.09;
    }
    this.group.add(this.rainMesh);
  }

  public setOcclusionVolumes(volumes: RainOcclusionVolume[]): void {
    this.occlusionVolumes = volumes;
  }

  private isOccluded(wx: number, wy: number, wz: number): boolean {
    const vols = this.occlusionVolumes;
    for (let v = 0; v < vols.length; v++) {
      const vol = vols[v];
      if (wy > vol.maxY || wy < vol.minY) continue;
      const dx = wx - vol.x;
      const dz = wz - vol.z;
      const lx = dx * vol.cosY - dz * vol.sinY;
      const lz = dx * vol.sinY + dz * vol.cosY;
      if (Math.abs(lx) <= vol.halfW && Math.abs(lz) <= vol.halfD) {
        return true;
      }
    }
    return false;
  }

  public spawnBurst(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    r: number,
    g: number,
    b: number,
    life = 0.55
  ): void {
    const slot = this.slots[this.cursor];
    this.cursor = (this.cursor + 1) % this.maxParticles;
    if (!slot.active) {
      this.activeCount++;
    }
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.age = 0;
    slot.life = life;
    slot.r = r;
    slot.g = g;
    slot.b = b;
    this.dirty = true;
    this.points.visible = true;
  }

  public update(
    dt: number,
    carPos: THREE.Vector3,
    weather: WeatherMode,
    carForward?: THREE.Vector3,
    speedMs = 0,
    skyLighting?: { sunColor: THREE.Color; horizonColor: THREE.Color; nightFactor: number }
  ): void {
    if (this.activeCount > 0 || this.dirty) {
      const posArr = this.posAttr.array as Float32Array;
      const colArr = this.colAttr.array as Float32Array;

      for (let i = 0; i < this.maxParticles; i++) {
        const s = this.slots[i];
        if (!s.active) continue;
        s.age += dt;
        if (s.age >= s.life) {
          s.active = false;
          this.activeCount = Math.max(0, this.activeCount - 1);
          posArr[i * 3 + 1] = -999;
          continue;
        }
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
        s.vy -= 1.2 * dt;
        const fade = 1 - s.age / s.life;
        posArr[i * 3] = s.x;
        posArr[i * 3 + 1] = s.y;
        posArr[i * 3 + 2] = s.z;
        colArr[i * 3] = s.r * fade;
        colArr[i * 3 + 1] = s.g * fade;
        colArr[i * 3 + 2] = s.b * fade;
      }
      this.posAttr.needsUpdate = true;
      this.colAttr.needsUpdate = true;
      this.dirty = this.activeCount > 0;
      this.points.visible = this.activeCount > 0;
    }

    const wp = resolveWeatherProfile(weather);
    const activeRainCount =
      wp.rainIntensity > 0.05
        ? Math.max(24, Math.min(this.rainCount, Math.round(this.rainCount * wp.rainIntensity)))
        : 0;

    this.rainMesh.visible = activeRainCount > 0;
    this.rainMesh.count = activeRainCount;

    if (this.rainMesh.visible) {
      this.rainMat.opacity = 0.22 + wp.rainIntensity * 0.55;
      if (skyLighting) {
        _rainTintScratch.copy(_rainBaseCol).lerp(skyLighting.horizonColor, 0.38).lerp(skyLighting.sunColor, 0.16);
        const dim = 1 - skyLighting.nightFactor * 0.42;
        this.rainMat.color.setRGB(
          _rainTintScratch.r * dim,
          _rainTintScratch.g * dim,
          _rainTintScratch.b * dim
        );
      }
      this.rainMesh.position.set(carPos.x, carPos.y, carPos.z);

      // Apparent rain velocity relative to moving car tilts streaks cleanly into forward wind vector + crosswind gust
      const relVx = (carForward ? -carForward.x * speedMs * 0.42 : 0) + wp.windStrength * 2.4;
      const relVz = (carForward ? -carForward.z * speedMs * 0.42 : 0) - wp.windStrength * 1.6;
      _rainVelDir.set(relVx, -28, relVz).normalize();
      _rainTiltQuat.setFromUnitVectors(_rainUp, _rainVelDir);
      const streakStretch = (0.85 + wp.rainIntensity * 1.15) + Math.min(1.4, Math.abs(speedMs) * 0.018);

      for (let i = 0; i < activeRainCount; i++) {
        const speed = this.rainSpeeds[i] * (0.8 + wp.rainIntensity * 0.35);
        let ox = this.rainOffsets[i * 3] + relVx * dt * 0.35;
        let oy = this.rainOffsets[i * 3 + 1] - speed * dt;
        let oz = this.rainOffsets[i * 3 + 2] + relVz * dt * 0.35;

        if (oy < -1.0) oy += 24.0;
        if (ox > 34) ox -= 68;
        else if (ox < -34) ox += 68;
        if (oz > 34) oz -= 68;
        else if (oz < -34) oz += 68;

        this.rainOffsets[i * 3] = ox;
        this.rainOffsets[i * 3 + 1] = oy;
        this.rainOffsets[i * 3 + 2] = oz;

        const wx = carPos.x + ox;
        const wy = carPos.y + oy;
        const wz = carPos.z + oz;
        if (this.isOccluded(wx, wy, wz)) {
          _rainDummy.position.set(ox, oy, oz);
          _rainDummy.scale.set(0, 0, 0);
        } else {
          const dropScale = this.rainScales[i];
          _rainDummy.position.set(ox, oy, oz);
          _rainDummy.quaternion.copy(_rainTiltQuat);
          _rainDummy.scale.set(dropScale, streakStretch * dropScale, dropScale);
        }
        _rainDummy.updateMatrix();
        this.rainMesh.setMatrixAt(i, _rainDummy.matrix);
      }
      this.rainMesh.instanceMatrix.needsUpdate = true;

      // Surface-aware road impact splashes ahead/around car (skipped under roofs/tunnels)
      if (wp.rainIntensity > 0.25 && Math.random() < wp.rainIntensity * 0.78) {
        const splashCount = wp.rainIntensity > 0.8 ? 4 : wp.rainIntensity > 0.45 ? 2 : 1;
        for (let k = 0; k < splashCount; k++) {
          const sx = carPos.x + (Math.random() - 0.5) * 28;
          const sz = carPos.z + (Math.random() - 0.5) * 28;
          const sy = carPos.y + 0.04;
          if (this.isOccluded(sx, sy + 1.0, sz)) continue;
          this.spawnBurst(
            sx,
            sy,
            sz,
            (Math.random() - 0.5) * 1.4,
            0.9 + Math.random() * 1.1,
            (Math.random() - 0.5) * 1.4,
            0.78,
            0.86,
            0.95,
            0.16
          );
        }
      }
    }
  }

  public dispose(): void {
    this.pointsGeo.dispose();
    this.pointsMat.dispose();
    this.rainGeo.dispose();
    this.rainMat.dispose();
  }
}

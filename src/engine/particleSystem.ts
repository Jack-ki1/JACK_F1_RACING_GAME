import * as THREE from 'three';
import { WeatherMode } from '../types/racing';
import { getDeviceProfile } from './deviceProfile';
import { ProceduralTexturePack } from './proceduralTextures';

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

  private rainPoints: THREE.Points;
  private rainPosAttr: THREE.BufferAttribute;
  private rainGeo: THREE.BufferGeometry;
  private rainMat: THREE.PointsMaterial;

  constructor(textures: ProceduralTexturePack) {
    const compact = getDeviceProfile().isMobileOrTablet;
    this.maxParticles = compact ? 90 : 180;
    this.rainCount = compact ? 130 : 260;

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
      size: 1.15,
      map: textures.particleMap,
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      sizeAttenuation: true,
    });

    this.points = new THREE.Points(this.pointsGeo, this.pointsMat);
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.group.add(this.points);

    // Rain streaks around camera/car
    const rainPos = new Float32Array(this.rainCount * 3);
    for (let i = 0; i < this.rainCount; i++) {
      rainPos[i * 3] = (Math.random() - 0.5) * 70;
      rainPos[i * 3 + 1] = Math.random() * 26;
      rainPos[i * 3 + 2] = (Math.random() - 0.5) * 70;
    }
    this.rainGeo = new THREE.BufferGeometry();
    this.rainPosAttr = new THREE.BufferAttribute(rainPos, 3);
    this.rainGeo.setAttribute('position', this.rainPosAttr);
    this.rainMat = new THREE.PointsMaterial({
      color: 0xcbd5e1,
      size: 0.24,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    this.rainPoints = new THREE.Points(this.rainGeo, this.rainMat);
    this.rainPoints.frustumCulled = false;
    this.rainPoints.visible = false;
    this.group.add(this.rainPoints);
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

  public update(dt: number, carPos: THREE.Vector3, weather: WeatherMode): void {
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

    this.rainPoints.visible = weather === 'Wet';
    if (this.rainPoints.visible) {
      this.rainPoints.position.set(carPos.x, carPos.y, carPos.z);
      const rArr = this.rainPosAttr.array as Float32Array;
      for (let i = 0; i < this.rainCount; i++) {
        rArr[i * 3 + 1] -= 28 * dt;
        if (rArr[i * 3 + 1] < -1) {
          rArr[i * 3 + 1] = 24;
          rArr[i * 3] = (Math.random() - 0.5) * 70;
          rArr[i * 3 + 2] = (Math.random() - 0.5) * 70;
        }
      }
      this.rainPosAttr.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.pointsGeo.dispose();
    this.pointsMat.dispose();
    this.rainGeo.dispose();
    this.rainMat.dispose();
  }
}

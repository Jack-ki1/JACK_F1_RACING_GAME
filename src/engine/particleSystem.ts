import * as THREE from 'three';
import { WeatherMode } from '../types/racing';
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

const MAX_PARTICLES = 180;
const RAIN_COUNT = 260;

export class RaceParticleSystem {
  public group = new THREE.Group();

  private slots: ParticleSlot[] = [];
  private cursor = 0;
  private pointsGeo: THREE.BufferGeometry;
  private pointsMat: THREE.PointsMaterial;
  private posAttr: THREE.BufferAttribute;
  private colAttr: THREE.BufferAttribute;

  private rainPoints: THREE.Points;
  private rainPosAttr: THREE.BufferAttribute;
  private rainGeo: THREE.BufferGeometry;
  private rainMat: THREE.PointsMaterial;

  constructor(textures: ProceduralTexturePack) {
    for (let i = 0; i < MAX_PARTICLES; i++) {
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

    const posArr = new Float32Array(MAX_PARTICLES * 3);
    const colArr = new Float32Array(MAX_PARTICLES * 3);
    for (let i = 0; i < MAX_PARTICLES; i++) {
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

    const pts = new THREE.Points(this.pointsGeo, this.pointsMat);
    pts.frustumCulled = false;
    this.group.add(pts);

    // Rain streaks around camera/car
    const rainPos = new Float32Array(RAIN_COUNT * 3);
    for (let i = 0; i < RAIN_COUNT; i++) {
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
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;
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
  }

  public update(dt: number, carPos: THREE.Vector3, weather: WeatherMode): void {
    const posArr = this.posAttr.array as Float32Array;
    const colArr = this.colAttr.array as Float32Array;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const s = this.slots[i];
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.life) {
        s.active = false;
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

    this.rainPoints.visible = weather === 'Wet';
    if (this.rainPoints.visible) {
      this.rainPoints.position.set(carPos.x, carPos.y, carPos.z);
      const rArr = this.rainPosAttr.array as Float32Array;
      for (let i = 0; i < RAIN_COUNT; i++) {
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

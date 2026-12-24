import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TrackAssetPool } from '../trackAssetPool';
import { bakePartForMerge, detRng, displaceOrganic } from './sceneryMath';

export function buildPineGeometries(pool: TrackAssetPool) {
  const trunkGeo = pool.getGeometry('foliage:pineTrunk', () => {
    const parts: THREE.BufferGeometry[] = [];
    const stem = new THREE.CylinderGeometry(0.1, 0.3, 6.4, 7);
    stem.translate(0, 3.2, 0);
    parts.push(bakePartForMerge(stem, 0x5c402c, 0.68, 1.0, 0, 6.4));
    stem.dispose();

    for (let r = 0; r < 4; r++) {
      const ang = (r / 4) * Math.PI * 2 + 0.35;
      const root = new THREE.CylinderGeometry(0.08, 0.22, 0.95, 5);
      root.rotateZ(-0.42);
      root.translate(0.18, 0.38, 0);
      root.rotateY(ang);
      parts.push(bakePartForMerge(root, 0x453020, 0.58, 0.9, 0, 0.95));
      root.dispose();
    }

    for (let b = 0; b < 4; b++) {
      const ang = b * 1.65 + 0.4;
      const limb = new THREE.CylinderGeometry(0.03, 0.065, 1.15, 5);
      limb.rotateZ(1.18);
      limb.translate(0.45, 2.7 + b * 0.85, 0);
      limb.rotateY(ang);
      parts.push(bakePartForMerge(limb, 0x4c3423, 0.65, 0.95, 2.4, 5.8));
      limb.dispose();
    }

    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return merged;
  });

  const canopyGeo = pool.getGeometry('foliage:pineCanopy', () => {
    const tiers = [
      { r: 2.25, h: 2.35, y: 2.85, tiltX: 0.03, tiltZ: -0.02 },
      { r: 1.92, h: 2.25, y: 4.2, tiltX: -0.02, tiltZ: 0.03 },
      { r: 1.56, h: 2.05, y: 5.55, tiltX: 0.02, tiltZ: 0.02 },
      { r: 1.18, h: 1.8, y: 6.8, tiltX: -0.03, tiltZ: -0.02 },
      { r: 0.82, h: 1.5, y: 7.9, tiltX: 0.01, tiltZ: 0.02 },
      { r: 0.45, h: 1.15, y: 8.85, tiltX: 0.0, tiltZ: -0.01 },
    ];
    const parts: THREE.BufferGeometry[] = [];
    tiers.forEach((tier, idx) => {
      const cone = new THREE.ConeGeometry(tier.r, tier.h, 9, 2);
      const pos = cone.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const px = pos.getX(i);
        const py = pos.getY(i);
        const pz = pos.getZ(i);
        const r = Math.hypot(px, pz);
        if (r > 0.2) {
          const ang = Math.atan2(pz, px);
          const rib = 1 + Math.sin(ang * 5 + idx * 1.4) * 0.22 + Math.cos(ang * 3 - idx) * 0.12;
          const droop = py < 0 ? -0.22 * (r / tier.r) : 0;
          pos.setXYZ(i, px * rib, py + droop, pz * rib);
        }
      }
      cone.rotateX(tier.tiltX);
      cone.rotateZ(tier.tiltZ);
      cone.rotateY(idx * 0.68);
      cone.translate(0, tier.y, 0);
      cone.computeVertexNormals();
      parts.push(
        bakePartForMerge(cone, 0xffffff, 0.44, 1.08, tier.y - tier.h * 0.5, tier.y + tier.h * 0.5)
      );
      cone.dispose();
    });
    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return merged;
  });

  const cardGeo = pool.getGeometry('foliage:pineLeafCards', () => {
    const parts: THREE.BufferGeometry[] = [];
    const tiers = [
      { y: 2.6, r: 1.75, s: 1.85, n: 5 },
      { y: 4.0, r: 1.45, s: 1.65, n: 5 },
      { y: 5.4, r: 1.12, s: 1.42, n: 4 },
      { y: 6.7, r: 0.78, s: 1.15, n: 4 },
      { y: 7.9, r: 0.45, s: 0.85, n: 3 },
    ];
    for (let t = 0; t < tiers.length; t++) {
      const tr = tiers[t];
      for (let k = 0; k < tr.n; k++) {
        const yaw = (k / tr.n) * Math.PI * 2 + t * 0.52;
        const card = new THREE.PlaneGeometry(tr.s, tr.s * 0.85);
        card.rotateX(Math.PI * 0.34);
        card.rotateY(yaw);
        card.translate(Math.cos(yaw) * tr.r * 0.55, tr.y, Math.sin(yaw) * tr.r * 0.55);
        parts.push(bakePartForMerge(card, 0xd8ead0, 0.62, 1.08, 2.0, 8.6));
        card.dispose();
      }
    }
    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return merged;
  });

  return { trunkGeo, canopyGeo, cardGeo };
}

export function buildBroadleafGeometries(pool: TrackAssetPool) {
  const trunkGeo = pool.getGeometry('foliage:broadleafTrunk', () => {
    const parts: THREE.BufferGeometry[] = [];
    const main = new THREE.CylinderGeometry(0.24, 0.48, 3.3, 8);
    main.translate(0, 1.65, 0);
    parts.push(bakePartForMerge(main, 0x6b4e38, 0.64, 0.98, 0, 3.3));
    main.dispose();

    for (let r = 0; r < 4; r++) {
      const ang = (r / 4) * Math.PI * 2 + 0.25;
      const root = new THREE.CylinderGeometry(0.11, 0.26, 1.1, 5);
      root.rotateZ(-0.52);
      root.translate(0.24, 0.42, 0);
      root.rotateY(ang);
      parts.push(bakePartForMerge(root, 0x543c29, 0.54, 0.9, 0, 1.0));
      root.dispose();
    }

    const limbs = [
      { rz: 0.55, rx: 0.12, tx: -0.58, ty: 3.25, tz: 0.2, len: 2.35 },
      { rz: -0.48, rx: 0.32, tx: 0.52, ty: 3.2, tz: -0.25, len: 2.2 },
      { rz: 0.14, rx: -0.52, tx: 0.12, ty: 3.15, tz: 0.52, len: 2.0 },
      { rz: -0.35, rx: -0.44, tx: -0.38, ty: 3.3, tz: -0.42, len: 1.9 },
    ];
    for (const lb of limbs) {
      const limb = new THREE.CylinderGeometry(0.09, 0.2, lb.len, 6);
      limb.rotateZ(lb.rz);
      limb.rotateX(lb.rx);
      limb.translate(lb.tx, lb.ty, lb.tz);
      parts.push(bakePartForMerge(limb, 0x5e4430, 0.68, 1.0, 2.2, 4.4));
      limb.dispose();
    }

    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return merged;
  });

  const canopyGeo = pool.getGeometry('foliage:broadleafCanopy', () => {
    const clusters = [
      { r: 1.54, sx: 1.18, sy: 0.84, sz: 1.14, x: 0, y: 4.78, z: 0, seed: 1.1 },
      { r: 1.24, sx: 1.12, sy: 0.86, sz: 1.08, x: -1.22, y: 4.32, z: 0.52, seed: 2.7 },
      { r: 1.20, sx: 1.10, sy: 0.85, sz: 1.14, x: 1.18, y: 4.42, z: -0.54, seed: 4.3 },
      { r: 1.14, sx: 1.08, sy: 0.88, sz: 1.06, x: 0.25, y: 4.22, z: 1.18, seed: 6.2 },
      { r: 1.18, sx: 1.14, sy: 0.82, sz: 1.06, x: -0.35, y: 5.62, z: -0.28, seed: 8.4 },
      { r: 1.05, sx: 1.12, sy: 0.84, sz: 1.10, x: -0.82, y: 4.65, z: -0.96, seed: 10.6 },
    ];
    const parts: THREE.BufferGeometry[] = [];
    clusters.forEach((c) => {
      const ico = new THREE.IcosahedronGeometry(c.r, 1);
      ico.scale(c.sx, c.sy, c.sz);
      displaceOrganic(ico, 0.22, 0.16, 0.22, c.seed);
      ico.translate(c.x, c.y, c.z);
      parts.push(bakePartForMerge(ico, 0xffffff, 0.34, 0.94, 3.1, 6.5));
      ico.dispose();
    });
    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return merged;
  });

  const cardGeo = pool.getGeometry('foliage:broadleafCards', () => {
    const centers = [
      { x: 0, y: 4.9, z: 0, s: 2.75 },
      { x: -1.32, y: 4.35, z: 0.55, s: 2.35 },
      { x: 1.28, y: 4.45, z: -0.58, s: 2.35 },
      { x: 0.28, y: 4.25, z: 1.25, s: 2.25 },
      { x: -0.38, y: 5.75, z: -0.32, s: 2.35 },
      { x: 0.72, y: 5.45, z: 0.62, s: 2.15 },
      { x: -0.68, y: 4.45, z: -1.15, s: 2.2 },
    ];
    const parts: THREE.BufferGeometry[] = [];
    for (let c = 0; c < centers.length; c++) {
      const ct = centers[c];
      for (let p = 0; p < 4; p++) {
        const card = new THREE.PlaneGeometry(ct.s, ct.s);
        card.rotateX((p === 3 ? 0.85 : p === 2 ? 0.56 : 0.22) * (c % 2 === 0 ? 1 : -1));
        card.rotateY((p * Math.PI) / 4 + c * 0.45);
        card.translate(ct.x, ct.y, ct.z);
        parts.push(bakePartForMerge(card, 0xffffff, 0.42, 0.98, 3.2, 6.8));
        card.dispose();
      }
    }
    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return merged;
  });

  return { trunkGeo, canopyGeo, cardGeo };
}

export function buildPalmGeometries(pool: TrackAssetPool) {
  const trunkGeo = pool.getGeometry('foliage:palmTrunk', () => {
    const parts: THREE.BufferGeometry[] = [];
    const segs = 6;
    let curX = 0;
    let curY = 0;
    for (let i = 0; i < segs; i++) {
      const rBot = 0.31 - i * 0.03;
      const rTop = 0.26 - i * 0.028;
      const seg = new THREE.CylinderGeometry(rTop, rBot, 1.32, 7);
      const lean = i * 0.042;
      seg.rotateZ(-lean);
      curX += Math.sin(lean) * 0.62;
      seg.translate(curX, curY + 0.64, 0);
      parts.push(bakePartForMerge(seg, 0x8a6d55, 0.72, 1.02, 0, 7.6));
      seg.dispose();
      curY += 1.24;
    }

    // Coconut / date cluster nested cleanly below palm frond crown
    for (let c = 0; c < 4; c++) {
      const ang = (c / 4) * Math.PI * 2 + 0.4;
      const nut = new THREE.SphereGeometry(0.16, 6, 5);
      nut.scale(1.0, 1.22, 1.0);
      nut.translate(curX + Math.cos(ang) * 0.26, curY - 0.15, Math.sin(ang) * 0.26);
      parts.push(bakePartForMerge(nut, 0x4d341f, 0.65, 0.95, curY - 0.4, curY + 0.1));
      nut.dispose();
    }

    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return merged;
  });

  const frondGeo = pool.getGeometry('foliage:palmFrond', () => {
    const parts: THREE.BufferGeometry[] = [];
    const frondCount = 12;
    const crownX = 0.56;
    const crownY = 7.38;

    for (let f = 0; f < frondCount; f++) {
      const isUpper = f < 5;
      const idxInRing = isUpper ? f : f - 5;
      const ringCount = isUpper ? 5 : 7;
      const yaw = (idxInRing / ringCount) * Math.PI * 2 + (isUpper ? 0.32 : 0.0);
      const pitchTier = isUpper ? 0.68 : -0.18;
      const length = (isUpper ? 2.95 : 3.55) + (f % 3) * 0.24;

      const segs = 5;
      const positions: number[] = [];
      const uvs: number[] = [];
      const colors: number[] = [];
      const indices: number[] = [];
      const cBase = new THREE.Color(0xb2d09c);
      const cTip = new THREE.Color(0xf2fbe6);
      const tmp = new THREE.Color();

      for (let s = 0; s <= segs; s++) {
        const u = s / segs;
        const dist = u * length;
        const archY = Math.sin(u * Math.PI * 0.72) * 0.72 - u * u * 1.25 + u * pitchTier;
        const halfW = (Math.sin(u * Math.PI * 0.94) * 0.78 + 0.08);
        const droopY = -halfW * 0.26;

        positions.push(-halfW, archY + droopY, dist, 0, archY, dist, halfW, archY + droopY, dist);
        uvs.push(u, 0, u, 0.5, u, 1);
        tmp.copy(cBase).lerp(cTip, u);
        for (let v = 0; v < 3; v++) {
          colors.push(tmp.r, tmp.g, tmp.b);
        }
        if (s < segs) {
          const row = s * 3;
          const next = (s + 1) * 3;
          indices.push(row, next, row + 1, row + 1, next, next + 1);
          indices.push(row + 1, next + 1, row + 2, row + 2, next + 1, next + 2);
        }
      }

      const blade = new THREE.BufferGeometry();
      blade.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      blade.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      blade.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      blade.setIndex(indices);
      blade.computeVertexNormals();
      const nonIdx = blade.index ? blade.toNonIndexed() : blade.clone();
      nonIdx.rotateY(yaw);
      nonIdx.translate(crownX, crownY, 0);
      parts.push(nonIdx);
      blade.dispose();
    }

    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return merged;
  });

  return { trunkGeo, frondGeo };
}

export function buildMidTreeGeometries(pool: TrackAssetPool) {
  const pineMidGeo = pool.getGeometry('foliage:pineMid', () => {
    const trunk = new THREE.CylinderGeometry(0.16, 0.34, 2.4, 5);
    trunk.translate(0, 1.2, 0);
    const coneLow = new THREE.ConeGeometry(2.35, 4.2, 7, 1);
    coneLow.translate(0, 4.1, 0);
    const coneTop = new THREE.ConeGeometry(1.55, 4.4, 7, 1);
    coneTop.translate(0, 6.9, 0);
    const merged = mergeGeometries([
      bakePartForMerge(trunk, 0x452e1e, 0.72, 0.96, 0, 2.4),
      bakePartForMerge(coneLow, 0xffffff, 0.58, 1.06, 2.0, 6.2),
      bakePartForMerge(coneTop, 0xffffff, 0.70, 1.14, 4.7, 9.1),
    ]);
    trunk.dispose();
    coneLow.dispose();
    coneTop.dispose();
    return merged;
  });

  const broadleafMidGeo = pool.getGeometry('foliage:broadleafMid', () => {
    const trunk = new THREE.CylinderGeometry(0.22, 0.42, 3.0, 5);
    trunk.translate(0, 1.5, 0);
    const crownA = new THREE.IcosahedronGeometry(2.15, 1);
    crownA.scale(1.18, 0.85, 1.12);
    displaceOrganic(crownA, 0.2, 0.16, 0.2, 1.9);
    crownA.translate(0, 4.7, 0);
    const crownB = new THREE.IcosahedronGeometry(1.45, 1);
    crownB.scale(1.1, 0.85, 1.1);
    displaceOrganic(crownB, 0.14, 0.12, 0.14, 4.2);
    crownB.translate(0.95, 5.1, -0.45);
    const merged = mergeGeometries([
      bakePartForMerge(trunk, 0x523a28, 0.7, 0.96, 0, 3.0),
      bakePartForMerge(crownA, 0xffffff, 0.54, 1.06, 2.8, 6.8),
      bakePartForMerge(crownB, 0xffffff, 0.62, 1.08, 3.4, 6.8),
    ]);
    trunk.dispose();
    crownA.dispose();
    crownB.dispose();
    return merged;
  });

  const palmMidGeo = pool.getGeometry('foliage:palmMid', () => {
    const trunk = new THREE.CylinderGeometry(0.2, 0.32, 7.2, 5);
    trunk.translate(0.18, 3.6, 0);
    const parts: THREE.BufferGeometry[] = [bakePartForMerge(trunk, 0x735842, 0.75, 1.0, 0, 7.2)];
    trunk.dispose();
    for (let f = 0; f < 6; f++) {
      const frond = new THREE.ConeGeometry(0.55, 3.2, 3);
      frond.rotateX(Math.PI * 0.58);
      frond.translate(0, 0, 1.4);
      frond.rotateY((f / 6) * Math.PI * 2);
      frond.translate(0.18, 7.35, 0);
      parts.push(bakePartForMerge(frond, f % 2 === 0 ? 0x3b7228 : 0x458531, 0.72, 1.08, 6.4, 8.2));
      frond.dispose();
    }
    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return merged;
  });

  const pineFarGeo = pool.getGeometry('foliage:pineFar3d', () => {
    const trunk = new THREE.CylinderGeometry(0.18, 0.34, 2.4, 4);
    trunk.translate(0, 1.2, 0);
    const coneA = new THREE.ConeGeometry(2.4, 4.6, 5, 1);
    coneA.translate(0, 4.3, 0);
    const coneB = new THREE.ConeGeometry(1.5, 4.2, 5, 1);
    coneB.translate(0, 7.1, 0);
    const merged = mergeGeometries([
      bakePartForMerge(trunk, 0x452e1e, 0.72, 0.96, 0, 2.4),
      bakePartForMerge(coneA, 0xffffff, 0.60, 1.06, 2.0, 6.6),
      bakePartForMerge(coneB, 0xffffff, 0.70, 1.15, 5.0, 9.2),
    ]);
    trunk.dispose();
    coneA.dispose();
    coneB.dispose();
    return merged;
  });

  const broadleafFarGeo = pool.getGeometry('foliage:broadleafFar3d', () => {
    const trunk = new THREE.CylinderGeometry(0.22, 0.4, 2.9, 4);
    trunk.translate(0, 1.45, 0);
    const crown = new THREE.IcosahedronGeometry(2.35, 0);
    crown.scale(1.16, 0.86, 1.12);
    crown.translate(0, 4.85, 0);
    const merged = mergeGeometries([
      bakePartForMerge(trunk, 0x523a28, 0.7, 0.96, 0, 2.9),
      bakePartForMerge(crown, 0xffffff, 0.56, 1.08, 2.8, 6.9),
    ]);
    trunk.dispose();
    crown.dispose();
    return merged;
  });

  const palmFarGeo = pool.getGeometry('foliage:palmFar3d', () => {
    const trunk = new THREE.CylinderGeometry(0.2, 0.32, 7.2, 4);
    trunk.translate(0.18, 3.6, 0);
    const parts: THREE.BufferGeometry[] = [bakePartForMerge(trunk, 0x735842, 0.75, 1.0, 0, 7.2)];
    trunk.dispose();
    for (let f = 0; f < 4; f++) {
      const frond = new THREE.ConeGeometry(0.48, 3.0, 3);
      frond.rotateX(Math.PI * 0.56);
      frond.translate(0, 0, 1.35);
      frond.rotateY((f / 4) * Math.PI * 2 + 0.35);
      frond.translate(0.18, 7.35, 0);
      parts.push(bakePartForMerge(frond, 0x458531, 0.72, 1.08, 6.4, 8.2));
      frond.dispose();
    }
    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return merged;
  });

  return {
    pineMidGeo,
    broadleafMidGeo,
    palmMidGeo,
    pineFarGeo,
    broadleafFarGeo,
    palmFarGeo,
  };
}

export function buildShrubAndGrassGeometries(pool: TrackAssetPool) {
  const shrubGeo = pool.getGeometry('foliage:shrub', () => {
    const lobes = [
      { r: 0.96, x: 0, y: 0.45, z: 0, s: 1.0 },
      { r: 0.74, x: -0.65, y: 0.36, z: 0.35, s: 2.1 },
      { r: 0.7, x: 0.58, y: 0.38, z: -0.32, s: 3.4 },
      { r: 0.65, x: 0.15, y: 0.62, z: 0.45, s: 4.8 },
      { r: 0.58, x: -0.32, y: 0.54, z: -0.46, s: 6.2 },
    ];
    const parts: THREE.BufferGeometry[] = [];
    const stem = new THREE.CylinderGeometry(0.1, 0.16, 0.5, 5);
    stem.translate(0, 0.25, 0);
    parts.push(bakePartForMerge(stem, 0x4c3624, 0.6, 0.9, 0, 0.5));
    stem.dispose();

    lobes.forEach((l) => {
      const ico = new THREE.IcosahedronGeometry(l.r, 1);
      ico.scale(1.16, 0.74, 1.16);
      displaceOrganic(ico, 0.2, 0.15, 0.2, l.s);
      ico.translate(l.x, l.y, l.z);
      parts.push(bakePartForMerge(ico, 0xffffff, 0.5, 1.06, 0, 1.35));
      ico.dispose();
    });
    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return merged;
  });

  const grassTuftGeo = pool.getGeometry('foliage:grassTuft', () => {
    const positions: number[] = [];
    const colors: number[] = [];
    const cRoot = new THREE.Color(0x364720);
    const cTip = new THREE.Color(0x8bb04f);

    const bladeCount = 11;
    for (let b = 0; b < bladeCount; b++) {
      const yaw = (b / bladeCount) * Math.PI * 2 + detRng(b * 3.1) * 0.45;
      const lean = 0.22 + detRng(b * 7.3) * 0.42;
      const height = (b >= 9 ? 0.92 : 0.64) + detRng(b * 11.7) * 0.56;
      const halfW = b >= 9 ? 0.065 : 0.085;

      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const lx = -cosY * halfW;
      const lz = sinY * halfW;
      const rx = cosY * halfW;
      const rz = -sinY * halfW;

      const midX = sinY * lean * 0.44;
      const midZ = cosY * lean * 0.44;
      const tipX = sinY * lean;
      const tipZ = cosY * lean;

      const tipR = b === 9 ? 0.95 : b === 10 ? 0.98 : cTip.r;
      const tipG = b === 9 ? 0.85 : b === 10 ? 0.94 : cTip.g;
      const tipB = b === 9 ? 0.34 : b === 10 ? 0.68 : cTip.b;

      positions.push(
        lx, 0, lz,
        rx, 0, rz,
        midX + rx * 0.55, height * 0.52, midZ + rz * 0.55,
        lx, 0, lz,
        midX + rx * 0.55, height * 0.52, midZ + rz * 0.55,
        midX + lx * 0.55, height * 0.52, midZ + lz * 0.55
      );
      colors.push(
        cRoot.r, cRoot.g, cRoot.b,
        cRoot.r, cRoot.g, cRoot.b,
        (cRoot.r + tipR) * 0.5, (cRoot.g + tipG) * 0.5, (cRoot.b + tipB) * 0.5,
        cRoot.r, cRoot.g, cRoot.b,
        (cRoot.r + tipR) * 0.5, (cRoot.g + tipG) * 0.5, (cRoot.b + tipB) * 0.5,
        (cRoot.r + tipR) * 0.5, (cRoot.g + tipG) * 0.5, (cRoot.b + tipB) * 0.5
      );
      positions.push(
        midX + lx * 0.55, height * 0.52, midZ + lz * 0.55,
        midX + rx * 0.55, height * 0.52, midZ + rz * 0.55,
        tipX, height, tipZ
      );
      colors.push(
        (cRoot.r + tipR) * 0.5, (cRoot.g + tipG) * 0.5, (cRoot.b + tipB) * 0.5,
        (cRoot.r + tipR) * 0.5, (cRoot.g + tipG) * 0.5, (cRoot.b + tipB) * 0.5,
        tipR, tipG, tipB
      );
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.computeVertexNormals();
    const normAttr = g.attributes.normal as THREE.BufferAttribute;
    const posAttr = g.attributes.position as THREE.BufferAttribute;
    const tmpN = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < normAttr.count; i++) {
      tmpN.set(normAttr.getX(i), normAttr.getY(i), normAttr.getZ(i));
      const rootBias = Math.max(0, Math.min(1, posAttr.getY(i) / 1.1));
      tmpN.lerp(up, 0.78 - rootBias * 0.24).normalize();
      normAttr.setXYZ(i, tmpN.x, tmpN.y, tmpN.z);
    }
    normAttr.needsUpdate = true;
    return g;
  });

  const rockGeo = pool.getGeometry('foliage:rockCluster', () => {
    const main = new THREE.DodecahedronGeometry(1.0, 1);
    main.scale(1.25, 0.92, 1.05);
    displaceOrganic(main, 0.24, 0.2, 0.24, 3.7);
    const side = new THREE.DodecahedronGeometry(0.68, 1);
    side.scale(1.1, 0.75, 1.0);
    displaceOrganic(side, 0.16, 0.14, 0.16, 7.1);
    side.translate(0.78, -0.18, 0.38);

    const merged = mergeGeometries([
      bakePartForMerge(main, 0xffffff, 0.62, 1.05, -0.9, 0.95),
      bakePartForMerge(side, 0xffffff, 0.58, 0.95, -0.9, 0.6),
    ]);
    main.dispose();
    side.dispose();
    return merged;
  });

  return { shrubGeo, grassTuftGeo, rockGeo };
}

export function buildAcaciaGeometries(pool: TrackAssetPool) {
  const trunkGeo = pool.getGeometry('foliage:acaciaTrunk', () => {
    const parts: THREE.BufferGeometry[] = [];
    const stem = new THREE.CylinderGeometry(0.18, 0.34, 2.7, 7);
    stem.translate(0, 1.35, 0);
    parts.push(bakePartForMerge(stem, 0x5b4634, 0.65, 0.96, 0, 2.7));
    stem.dispose();

    const boughs = [
      { rz: 0.72, rx: 0.14, tx: -1.1, ty: 3.3, tz: 0.25, len: 3.1 },
      { rz: -0.68, rx: 0.28, tx: 1.05, ty: 3.35, tz: -0.35, len: 3.0 },
      { rz: 0.18, rx: -0.74, tx: 0.2, ty: 3.25, tz: 1.05, len: 2.95 },
      { rz: -0.22, rx: 0.68, tx: -0.25, ty: 3.3, tz: -1.0, len: 2.9 },
    ];
    for (const b of boughs) {
      const limb = new THREE.CylinderGeometry(0.06, 0.15, b.len, 5);
      limb.rotateZ(b.rz);
      limb.rotateX(b.rx);
      limb.translate(b.tx, b.ty, b.tz);
      parts.push(bakePartForMerge(limb, 0x4f3c2c, 0.68, 1.0, 2.0, 4.7));
      limb.dispose();
    }
    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return merged;
  });

  const makeCanopy = (key: string, detail: number) =>
    pool.getGeometry(key, () => {
      const pads = [
        { r: 1.65, sx: 2.35, sy: 0.36, sz: 2.15, x: 0, y: 4.85, z: 0, s: 1.3 },
        { r: 1.35, sx: 2.2, sy: 0.34, sz: 1.95, x: -2.05, y: 4.55, z: 0.48, s: 2.9 },
        { r: 1.32, sx: 2.15, sy: 0.34, sz: 2.0, x: 1.95, y: 4.62, z: -0.58, s: 4.4 },
        { r: 1.24, sx: 2.05, sy: 0.32, sz: 1.9, x: 0.35, y: 4.48, z: 1.85, s: 6.1 },
        { r: 1.20, sx: 2.0, sy: 0.32, sz: 1.88, x: -0.42, y: 4.52, z: -1.75, s: 7.7 },
        { r: 1.18, sx: 1.95, sy: 0.34, sz: 1.85, x: 0.15, y: 5.32, z: 0.1, s: 9.2 },
      ];
      const parts: THREE.BufferGeometry[] = [];
      for (const p of pads) {
        const ico = new THREE.IcosahedronGeometry(p.r, detail);
        ico.scale(p.sx, p.sy, p.sz);
        displaceOrganic(ico, 0.18, 0.08, 0.18, p.s);
        ico.translate(p.x, p.y, p.z);
        parts.push(bakePartForMerge(ico, 0xffffff, 0.42, 0.98, 4.0, 5.7));
        ico.dispose();
      }
      const merged = mergeGeometries(parts);
      parts.forEach((pt) => pt.dispose());
      return merged;
    });

  const canopyGeo = makeCanopy('foliage:acaciaCanopy', 1);

  const midGeo = pool.getGeometry('foliage:acaciaMid', () => {
    const trunk = new THREE.CylinderGeometry(0.18, 0.32, 4.1, 5);
    trunk.translate(0, 2.05, 0);
    const padA = new THREE.CylinderGeometry(3.4, 2.1, 0.95, 8);
    padA.translate(0, 4.65, 0);
    const padB = new THREE.CylinderGeometry(2.3, 1.5, 0.72, 7);
    padB.translate(0.55, 5.18, -0.35);
    const merged = mergeGeometries([
      bakePartForMerge(trunk, 0x564130, 0.68, 0.96, 0, 4.1),
      bakePartForMerge(padA, 0xffffff, 0.54, 1.0, 4.1, 5.1),
      bakePartForMerge(padB, 0xffffff, 0.64, 1.06, 4.8, 5.6),
    ]);
    trunk.dispose();
    padA.dispose();
    padB.dispose();
    return merged;
  });

  const farGeo = pool.getGeometry('foliage:acaciaFar3d', () => {
    const trunk = new THREE.CylinderGeometry(0.2, 0.32, 4.1, 4);
    trunk.translate(0, 2.05, 0);
    const pad = new THREE.CylinderGeometry(3.6, 1.9, 1.05, 6);
    pad.translate(0, 4.75, 0);
    const merged = mergeGeometries([
      bakePartForMerge(trunk, 0x564130, 0.68, 0.96, 0, 4.1),
      bakePartForMerge(pad, 0xffffff, 0.58, 1.04, 4.2, 5.4),
    ]);
    trunk.dispose();
    pad.dispose();
    return merged;
  });

  return { trunkGeo, canopyGeo, midGeo, farGeo };
}


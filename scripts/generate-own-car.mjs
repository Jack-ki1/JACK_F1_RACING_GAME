#!/usr/bin/env node
/**
 * Generates an original-IP (MIT / CC0) Contract-v1 open-wheel 2026 chassis GLB
 * across LOD0, LOD1, and LOD2 budgets:
 *   - public/models/car_own_ip_lod0.glb (<= 80k tris, <= 4 MB)
 *   - public/models/car_own_ip_lod1.glb (<= 25k tris)
 *   - public/models/car_own_ip_lod2.glb (<= 6k tris)
 *
 * Run: node scripts/generate-own-car.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class NodeFileReader {
    result = null;
    onloadend = null;
    onerror = null;
    readAsArrayBuffer(blob) {
      blob
        .arrayBuffer()
        .then((buf) => {
          this.result = buf;
          this.onloadend?.();
        })
        .catch((err) => {
          this.onerror?.(err);
        });
    }
  };
}

const OUT_DIR = path.join(process.cwd(), 'public', 'models');

function buildSuperellipseLoft(stations, radialSegs = 24) {
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let sIdx = 0; sIdx < stations.length; sIdx++) {
    const [z, rx, yBottom, yTop, n = 2.4] = stations[sIdx];
    const yc = (yBottom + yTop) * 0.5;
    const ry = Math.max(0.008, (yTop - yBottom) * 0.5);
    const w = Math.max(0.008, rx);
    const e = 2 / n;
    const v = sIdx / Math.max(1, stations.length - 1);

    for (let r = 0; r <= radialSegs; r++) {
      const q = (r / radialSegs) * Math.PI * 2;
      const cos = Math.cos(q);
      const sin = Math.sin(q);
      const x = w * Math.sign(cos) * Math.pow(Math.abs(cos), e);
      const y = yc + ry * Math.sign(sin) * Math.pow(Math.abs(sin), e);
      positions.push(x, y, z);
      uvs.push(r / radialSegs, v);
    }
  }

  const stride = radialSegs + 1;
  for (let sIdx = 0; sIdx < stations.length - 1; sIdx++) {
    for (let r = 0; r < radialSegs; r++) {
      const a = sIdx * stride + r;
      const b = a + 1;
      const c = (sIdx + 1) * stride + r;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildAirfoilWing(chord, thickness, span, curveSteps = 6, spoonDroopY = 0.014) {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(chord * 0.25, thickness * 1.1, chord * 0.65, thickness * 0.85, chord, thickness * 0.14);
  s.lineTo(chord, -thickness * 0.08);
  s.bezierCurveTo(chord * 0.65, -thickness * 0.45, chord * 0.22, -thickness * 0.42, 0, 0);

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: span,
    steps: 1,
    curveSegments: curveSteps,
    bevelEnabled: false,
  });
  // Rotate so span runs along X (-span/2..+span/2), chord along -Z..0, thickness along Y
  geo.rotateY(Math.PI * 0.5);
  geo.translate(-span * 0.5, 0, 0);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const normX = Math.abs(x) / Math.max(0.01, span * 0.5);
    pos.setY(i, y - spoonDroopY * Math.pow(normX, 1.8));
  }
  geo.computeVertexNormals();
  return geo;
}

function buildExtrudedEndplate(points, thickness, bevel = 0.004) {
  const s = new THREE.Shape();
  s.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    s.lineTo(points[i][0], points[i][1]);
  }
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: thickness,
    steps: 1,
    curveSegments: 6,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
  });
  // Rotate so shape X runs along +Z, shape Y runs along +Y, and extrusion runs along X centered at 0.
  geo.rotateY(-Math.PI * 0.5);
  geo.translate(thickness * 0.5, 0, 0);
  geo.computeVertexNormals();
  return geo;
}

function buildMirrorSidepodLoft(signX, radialSegs) {
  // 2026 narrow, deeply undercut downwash sidepod tapering cleanly to coke-bottle tail
  const raw = buildSuperellipseLoft(
    [
      [-1.34, 0.05, 0.13, 0.22, 2.2],
      [-0.92, 0.13, 0.13, 0.34, 2.4],
      [-0.42, 0.20, 0.13, 0.43, 2.6],
      [0.06, 0.24, 0.14, 0.47, 2.8],
      [0.44, 0.23, 0.18, 0.48, 2.9],
      [0.68, 0.20, 0.22, 0.47, 3.0],
      [0.82, 0.16, 0.25, 0.45, 2.6],
    ],
    Math.max(10, Math.floor(radialSegs * 0.75))
  );
  raw.translate(signX * 0.415, 0, 0);
  return raw;
}

function buildSharkMouthIntake(signX, carbonMat, cavityMat) {
  const grp = new THREE.Group();
  // Overhanging upper lip + swept outer winglet frame (2026 F1 inlet profile)
  const lipShape = new THREE.Shape();
  lipShape.moveTo(-0.17, 0.06);
  lipShape.lineTo(0.15, 0.06);
  lipShape.lineTo(0.17, 0.02);
  lipShape.lineTo(0.12, -0.06);
  lipShape.lineTo(-0.15, -0.06);
  lipShape.closePath();
  const hole = new THREE.Path();
  hole.moveTo(-0.13, 0.032);
  hole.lineTo(0.11, 0.032);
  hole.lineTo(0.10, -0.036);
  hole.lineTo(-0.11, -0.036);
  hole.closePath();
  lipShape.holes.push(hole);

  const rimGeo = new THREE.ExtrudeGeometry(lipShape, {
    depth: 0.10,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.006,
    bevelSegments: 1,
  });
  rimGeo.translate(0, 0, -0.05);
  if (signX < 0) rimGeo.scale(-1, 1, 1);
  const rim = new THREE.Mesh(rimGeo, carbonMat);

  // Dark radiator intake cavity backing
  const cavGeo = new THREE.BoxGeometry(0.24, 0.09, 0.03);
  const cav = new THREE.Mesh(cavGeo, cavityMat);
  cav.position.set(0, 0, -0.02);

  // Overhanging upper eyebrow splitter
  const browGeo = new THREE.BoxGeometry(0.32, 0.018, 0.13);
  const brow = new THREE.Mesh(browGeo, carbonMat);
  brow.position.set(0, 0.064, 0.045);

  grp.add(rim, cav, brow);
  grp.position.set(signX * 0.415, 0.365, 0.82);
  return grp;
}

function buildSideMirrorAssembly(signX, paintMat, carbonMat, glassMat) {
  const grp = new THREE.Group();
  grp.name = signX < 0 ? 'MIRROR_L' : 'MIRROR_R';
  // Sculpted aerodynamic mirror housing
  const podGeo = new THREE.BoxGeometry(0.145, 0.054, 0.088);
  const pod = new THREE.Mesh(podGeo, paintMat);
  pod.position.set(signX * 0.50, 0.555, 0.68);
  pod.rotation.y = signX * -0.14;
  // Reflective mirror glass facing -Z
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.118, 0.036), glassMat);
  glass.position.set(signX * 0.50, 0.555, 0.634);
  glass.rotation.y = Math.PI + signX * -0.14;
  // Lower horizontal cockpit stay + vertical sidepod vane stay
  const stayH = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.014, 0.038), carbonMat);
  stayH.position.set(signX * 0.39, 0.535, 0.69);
  stayH.rotation.z = signX * 0.14;
  const stayV = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.105, 0.042), carbonMat);
  stayV.position.set(signX * 0.47, 0.50, 0.69);
  grp.add(pod, glass, stayH, stayV);
  return grp;
}

function buildHollowTyreSidewallGeometry(outerR, innerR, width, radialSegs, profileSteps) {
  // Builds an annular curved sidewall+shoulder shell around the X axis so the 18" rim & brake stay visible.
  const halfW = width * 0.5;
  const shoulderW = halfW * 0.86;
  const profile = [];
  // Inner (-X) bead -> rounded shoulder -> tread lip
  for (let i = 0; i <= profileSteps; i++) {
    const t = i / profileSteps; // 0 = bead, 1 = tread lip
    const r = innerR + (outerR - innerR) * t;
    const bulge = Math.sin(t * Math.PI) * (halfW - shoulderW) * 1.15;
    const x = -shoulderW - bulge;
    profile.push([r, x, -1]);
  }
  // Outer (+X) tread lip -> rounded shoulder -> bead
  const outerStart = profile.length;
  for (let i = 0; i <= profileSteps; i++) {
    const t = 1 - i / profileSteps;
    const r = innerR + (outerR - innerR) * t;
    const bulge = Math.sin(t * Math.PI) * (halfW - shoulderW) * 1.15;
    const x = shoulderW + bulge;
    profile.push([r, x, 1]);
  }

  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  const emitAnnulus = (pts, signX) => {
    const base = positions.length / 3;
    for (let i = 0; i < pts.length; i++) {
      const [r, x] = pts[i];
      for (let s = 0; s <= radialSegs; s++) {
        const a = (s / radialSegs) * Math.PI * 2;
        const cy = Math.cos(a);
        const sz = Math.sin(a);
        const y = r * cy;
        const z = r * sz;
        positions.push(x, y, z);
        normals.push(signX, 0, 0);
        // Planar polar UV mapping so tireSidewallMap rings/lettering align concentrically
        const u = 0.5 + (z / (outerR * 1.04)) * 0.5 * (signX >= 0 ? 1 : -1);
        const v = 0.5 + (y / (outerR * 1.04)) * 0.5;
        uvs.push(u, v);
      }
    }
    const stride = radialSegs + 1;
    for (let i = 0; i < pts.length - 1; i++) {
      for (let s = 0; s < radialSegs; s++) {
        const a = base + i * stride + s;
        const b = a + 1;
        const c = base + (i + 1) * stride + s;
        const d = c + 1;
        // Both profiles give outward normals with (a, b, c, b, d, c):
        // signX < 0: (+Z) x (+Y) = -X; signX > 0: (+Z) x (-Y) = +X
        indices.push(a, b, c, b, d, c);
      }
    }
  };

  emitAnnulus(profile.slice(0, outerStart), -1);
  emitAnnulus(profile.slice(outerStart), 1);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildRimDiscGeometry(radius, radialSegs, flipNormal = false) {
  const geo = new THREE.CircleGeometry(radius, radialSegs);
  // CircleGeometry lies in XY facing +Z. Rotate to YZ facing +X (or -X).
  geo.rotateY(flipNormal ? -Math.PI * 0.5 : Math.PI * 0.5);
  return geo;
}

function buildPolarDiscUv(geo, radius) {
  const pos = geo.attributes.position;
  const uvs = geo.attributes.uv;
  if (!uvs) return;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const z = pos.getZ(i);
    uvs.setXY(i, 0.5 + (z / radius) * 0.5, 0.5 + (y / radius) * 0.5);
  }
  uvs.needsUpdate = true;
}

function buildCaliperAssembly(signInward, zDir, carbonMat, paintMat, metalMat) {
  const grp = new THREE.Group();
  // Sculpted monobloc 8-piston caliper body wrapping the rear/leading rotor edge
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.148, 0.104), paintMat);
  const bridgeA = new THREE.Mesh(new THREE.BoxGeometry(0.076, 0.022, 0.114), metalMat);
  bridgeA.position.set(0, 0.044, 0);
  const bridgeB = new THREE.Mesh(new THREE.BoxGeometry(0.076, 0.022, 0.114), metalMat);
  bridgeB.position.set(0, -0.044, 0);
  const backPlate = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.126, 0.036), carbonMat);
  backPlate.position.set(signInward * 0.012, 0, zDir * 0.048);
  grp.add(body, bridgeA, bridgeB, backPlate);
  return grp;
}

function buildDriverHelmetGroup(radialSegs, paintMat, accentMat, carbonMat, glassMat, padMat) {
  const grp = new THREE.Group();
  grp.name = 'DRIVER_HELMET';
  const segH = Math.max(8, Math.floor(radialSegs * 0.65));
  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.124, Math.max(12, radialSegs), segH), accentMat);
  shell.scale.set(0.95, 1.0, 1.12);
  // Subtle lower paint stripe band on helmet
  const jaw = new THREE.Mesh(
    new THREE.CylinderGeometry(0.112, 0.106, 0.078, Math.max(10, Math.floor(radialSegs * 0.6)), 1, true),
    paintMat
  );
  jaw.position.set(0, -0.042, 0.012);
  jaw.scale.set(0.96, 1.0, 1.08);
  // Curved polycarbonate iridium visor facing +Z
  const visor = new THREE.Mesh(
    new THREE.CylinderGeometry(0.120, 0.116, 0.064, Math.max(10, Math.floor(radialSegs * 0.6)), 1, true, -0.82, 1.64),
    glassMat
  );
  visor.position.set(0, 0.010, 0.024);
  visor.scale.set(0.96, 1.0, 1.08);
  // Upper Zylon protective visor brow strip
  const brow = new THREE.Mesh(
    new THREE.CylinderGeometry(0.123, 0.121, 0.016, Math.max(8, Math.floor(radialSegs * 0.5)), 1, true, -0.78, 1.56),
    carbonMat
  );
  brow.position.set(0, 0.044, 0.024);
  brow.scale.set(0.96, 1.0, 1.08);
  // Rear aero ducktail spoiler
  const spoiler = new THREE.Mesh(new THREE.BoxGeometry(0.122, 0.022, 0.062), carbonMat);
  spoiler.position.set(0, 0.048, -0.118);
  spoiler.rotation.x = 0.28;
  // Molded HANS / neck collar tucked down into cockpit surround
  const hans = new THREE.Mesh(new THREE.TorusGeometry(0.126, 0.026, 6, Math.max(10, Math.floor(radialSegs * 0.6))), padMat);
  hans.rotation.x = Math.PI * 0.5;
  hans.position.set(0, -0.105, -0.008);
  grp.add(shell, jaw, visor, brow, spoiler, hans);
  grp.position.set(0, 0.565, 0.145);
  return grp;
}

function buildOwnIpCarScene(lodProfile) {
  const { radialSegs, tubularSegs, wingSegs } = lodProfile;

  const paintMat = new THREE.MeshStandardMaterial({
    name: 'paint',
    color: 0xdc2626,
    roughness: 0.20,
    metalness: 0.38,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    name: 'livery_accent',
    color: 0xf8fafc,
    roughness: 0.22,
    metalness: 0.34,
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    name: 'carbon',
    color: 0x181c24,
    roughness: 0.44,
    metalness: 0.26,
  });
  const tyreSideMat = new THREE.MeshStandardMaterial({
    name: 'tyre_side',
    color: 0x15181e,
    roughness: 0.78,
    metalness: 0.04,
  });
  const tyreTreadMat = new THREE.MeshStandardMaterial({
    name: 'tyre_tread',
    color: 0x1d2028,
    roughness: 0.86,
    metalness: 0.02,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    name: 'glass',
    color: 0x1e293b,
    roughness: 0.06,
    metalness: 0.90,
  });
  const emissiveMat = new THREE.MeshStandardMaterial({
    name: 'emissive',
    color: 0x111827,
    emissive: 0xef4444,
    emissiveIntensity: 1.4,
    roughness: 0.35,
  });
  const discMat = new THREE.MeshStandardMaterial({
    name: 'brake_disc',
    color: 0x475569,
    roughness: 0.40,
    metalness: 0.72,
  });
  const rimMetalMat = new THREE.MeshStandardMaterial({
    name: 'rim_metal',
    color: 0x94a3b8,
    roughness: 0.26,
    metalness: 0.88,
  });
  const wheelCoverMat = new THREE.MeshStandardMaterial({
    name: 'wheel_cover',
    color: 0xffffff,
    roughness: 0.36,
    metalness: 0.38,
  });
  const nutLeftMat = new THREE.MeshStandardMaterial({
    name: 'nut_left',
    color: 0xdc2626,
    roughness: 0.24,
    metalness: 0.84,
  });
  const nutRightMat = new THREE.MeshStandardMaterial({
    name: 'nut_right',
    color: 0x2563eb,
    roughness: 0.24,
    metalness: 0.84,
  });
  const cockpitPadMat = new THREE.MeshStandardMaterial({
    name: 'cockpit_pad',
    color: 0x171a20,
    roughness: 0.94,
    metalness: 0.02,
  });
  const decalSidepodMat = new THREE.MeshStandardMaterial({
    name: 'decal_sidepod',
    color: 0xffffff,
    roughness: 0.22,
    metalness: 0.14,
    transparent: true,
    alphaTest: 0.06,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const decalNumberMat = new THREE.MeshStandardMaterial({
    name: 'decal_number',
    color: 0xffffff,
    roughness: 0.22,
    metalness: 0.10,
    transparent: true,
    alphaTest: 0.06,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const decalWingMat = new THREE.MeshStandardMaterial({
    name: 'decal_wing',
    color: 0xffffff,
    roughness: 0.24,
    metalness: 0.12,
    transparent: true,
    alphaTest: 0.06,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const decalDriverMat = new THREE.MeshStandardMaterial({
    name: 'decal_driver',
    color: 0xffffff,
    roughness: 0.26,
    metalness: 0.08,
    transparent: true,
    alphaTest: 0.06,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });

  const root = new THREE.Group();
  root.name = 'CAR_ROOT';

  // 1. Slimmer 2026 monocoque tub (+Z forward, +Y up, ground at Y=0, 3.40m wheelbase center Z=0)
  const monocoque = new THREE.Mesh(
    buildSuperellipseLoft(
      [
        [-0.36, 0.31, 0.08, 0.56, 2.8],
        [0.04, 0.315, 0.08, 0.58, 2.8],
        [0.40, 0.305, 0.08, 0.56, 2.7],
        [0.78, 0.27, 0.09, 0.50, 2.5],
        [1.14, 0.23, 0.11, 0.43, 2.4],
      ],
      radialSegs
    ),
    paintMat
  );
  monocoque.name = 'MONOCOQUE';

  // 2. Refined 2026 low-profile nose cone connecting cleanly to narrow front wing
  const nose = new THREE.Mesh(
    buildSuperellipseLoft(
      [
        [1.12, 0.23, 0.11, 0.43, 2.4],
        [1.52, 0.19, 0.12, 0.34, 2.3],
        [1.96, 0.145, 0.12, 0.25, 2.2],
        [2.32, 0.092, 0.11, 0.18, 2.1],
        [2.50, 0.048, 0.105, 0.145, 2.0],
      ],
      radialSegs
    ),
    paintMat
  );
  nose.name = 'NOSE_CONE';

  // 3. Narrow undercut 2026 sidepods + shark-mouth cooling inlets
  const sidepodL = new THREE.Mesh(buildMirrorSidepodLoft(-1, radialSegs), paintMat);
  sidepodL.name = 'SIDEPOD_L';
  const sidepodR = new THREE.Mesh(buildMirrorSidepodLoft(1, radialSegs), paintMat);
  sidepodR.name = 'SIDEPOD_R';

  // 4. 2026 partial flat floor, sculpted edge-wing blades, in-washing wake bargeboards & rear diffuser strakes
  const floorGroup = new THREE.Group();
  floorGroup.name = 'FLOOR_UNDERBODY';
  const floorPlank = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.032, 3.06), carbonMat);
  floorPlank.position.set(0, 0.062, -0.22);

  // Rear diffuser box + 4 vertical aero strakes
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.00, 0.13, 0.54), carbonMat);
  diffuser.position.set(0, 0.115, -1.86);
  diffuser.rotation.x = 0.22;
  floorGroup.add(floorPlank, diffuser);

  for (const sx of [-0.42, -0.18, 0.18, 0.42]) {
    const strake = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.125, 0.48), carbonMat);
    strake.position.set(sx, 0.105, -1.88);
    strake.rotation.x = 0.14;
    floorGroup.add(strake);
  }

  // Sidepod shark-mouth intakes + sculpted floor edge wings + 2026 in-washing wake-control bargeboards
  for (const s of [-1, 1]) {
    const intake = buildSharkMouthIntake(s, carbonMat, tyreSideMat);
    floorGroup.add(intake);

    // Sculpted longitudinal floor edge-wing vane
    const edgeWing = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.018, 1.48), carbonMat);
    edgeWing.position.set(s * 0.72, 0.088, -0.24);
    edgeWing.rotation.z = s * 0.20;
    floorGroup.add(edgeWing);

    // 2026 signature in-washing wheel-wake control board ahead of sidepod undercut
    const wakeBoard = new THREE.Mesh(
      buildExtrudedEndplate(
        [
          [0.0, 0.0],
          [0.32, 0.0],
          [0.36, 0.22],
          [0.24, 0.34],
          [0.04, 0.28],
          [-0.04, 0.12],
        ],
        0.018,
        wingSegs >= 2 ? 0.003 : 0
      ),
      carbonMat
    );
    wakeBoard.position.set(s * 0.62, 0.085, 0.88);
    wakeBoard.rotation.y = s * -0.18;
    floorGroup.add(wakeBoard);
  }

  // 5. Coke-bottle engine cover + roll-hoop airbox + dorsal shark fin + cooling louvres
  const engineCoverGroup = new THREE.Group();
  engineCoverGroup.name = 'ENGINE_COVER';
  const cowlLoft = new THREE.Mesh(
    buildSuperellipseLoft(
      [
        [-1.96, 0.075, 0.18, 0.37, 2.2],
        [-1.56, 0.15, 0.14, 0.52, 2.3],
        [-1.08, 0.22, 0.12, 0.70, 2.5],
        [-0.56, 0.26, 0.14, 0.85, 2.6],
        [-0.14, 0.215, 0.24, 0.89, 2.6],
        [0.02, 0.145, 0.52, 0.86, 2.4],
      ],
      radialSegs
    ),
    paintMat
  );
  const sharkFin = new THREE.Mesh(
    buildExtrudedEndplate(
      [
        [-0.56, 0.0],
        [0.54, 0.0],
        [0.44, 0.26],
        [-0.48, 0.16],
      ],
      0.020,
      0
    ),
    paintMat
  );
  sharkFin.position.set(0, 0.62, -1.10);
  const airboxIntake = new THREE.Mesh(
    new THREE.CylinderGeometry(0.105, 0.118, 0.14, Math.max(8, radialSegs / 2)),
    carbonMat
  );
  airboxIntake.rotation.x = Math.PI * 0.5;
  airboxIntake.position.set(0, 0.755, -0.02);
  engineCoverGroup.add(cowlLoft, sharkFin, airboxIntake);

  if (wingSegs >= 2) {
    // Engine cover shoulder cooling gill louvres
    for (const s of [-1, 1]) {
      for (let g = 0; g < 4; g++) {
        const gill = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.012, 0.042), carbonMat);
        gill.position.set(s * 0.23, 0.515 - g * 0.012, -0.34 - g * 0.14);
        gill.rotation.x = 0.35;
        gill.rotation.z = s * -0.45;
        engineCoverGroup.add(gill);
      }
    }
  }

  // 5b. Matte Alcantara Headrest Foam Collar & Onboard Roll-Hoop T-Cam Pod
  const headrestCollar = new THREE.Mesh(
    new THREE.TorusGeometry(0.245, 0.036, 6, Math.max(12, Math.floor(radialSegs * 0.7)), Math.PI * 1.18),
    cockpitPadMat
  );
  headrestCollar.name = 'COCKPIT_HEADREST';
  headrestCollar.rotation.x = Math.PI * 0.5;
  headrestCollar.rotation.z = Math.PI - Math.PI * 0.09;
  headrestCollar.position.set(0, 0.575, 0.12);
  engineCoverGroup.add(headrestCollar);

  const tCamGroup = new THREE.Group();
  tCamGroup.name = 'T_CAM';
  const tCamStalk = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.088, 0.056), carbonMat);
  tCamStalk.position.set(0, 0.915, -0.05);
  const tCamBar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.026, 0.068), accentMat);
  tCamBar.position.set(0, 0.962, -0.05);
  const tCamLensL = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.014, 8), glassMat);
  tCamLensL.rotation.x = Math.PI * 0.5;
  tCamLensL.position.set(-0.095, 0.962, -0.012);
  const tCamLensR = tCamLensL.clone();
  tCamLensR.position.x = 0.095;
  tCamGroup.add(tCamStalk, tCamBar, tCamLensL, tCamLensR);
  engineCoverGroup.add(tCamGroup);

  // 5c. Module 06 Accent Trim Blades & Flush UV Decal / Number / Driver Plaques
  const finAccent = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.22, 0.044), accentMat);
  finAccent.position.set(0, 0.785, -0.58);
  finAccent.rotation.x = -0.32;
  engineCoverGroup.add(finAccent);

  const noseNumPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.24), decalNumberMat);
  noseNumPlate.name = 'NUMBER_NOSE';
  noseNumPlate.position.set(0, 0.352, 1.56);
  noseNumPlate.rotation.x = -Math.PI * 0.5 + 0.22;
  root.add(noseNumPlate);

  const rwSignPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.94, 0.175), decalWingMat);
  rwSignPlate.name = 'RWING_SIGN';
  rwSignPlate.position.set(0, 0.895, -2.12);
  rwSignPlate.rotation.y = Math.PI;
  rwSignPlate.rotation.x = -0.18;
  engineCoverGroup.add(rwSignPlate);

  for (const s of [-1, 1]) {
    // Sidepod sponsor/chevron decal plaque aligned to outer downwash flank
    const spDecal = new THREE.Mesh(new THREE.PlaneGeometry(0.98, 0.22), decalSidepodMat);
    spDecal.name = s < 0 ? 'LIVERY_DECAL_L' : 'LIVERY_DECAL_R';
    spDecal.position.set(s * 0.658, 0.325, 0.16);
    spDecal.rotation.y = s * Math.PI * 0.5;
    spDecal.rotation.x = s * 0.05;
    root.add(spDecal);

    // Sidepod shoulder livery accent slash
    const shoulderSlash = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.032, 0.92), accentMat);
    shoulderSlash.position.set(s * 0.59, 0.455, 0.14);
    shoulderSlash.rotation.y = s * 0.06;
    shoulderSlash.rotation.x = 0.08;
    root.add(shoulderSlash);

    // Dorsal sharkfin racing number plaques
    const finNum = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.20), decalNumberMat);
    finNum.name = s < 0 ? 'NUMBER_FIN_L' : 'NUMBER_FIN_R';
    finNum.position.set(s * 0.015, 0.77, -1.04);
    finNum.rotation.y = s * Math.PI * 0.5;
    engineCoverGroup.add(finNum);

    // Driver code / flag badge flanking headrest
    const drvBadge = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.085), decalDriverMat);
    drvBadge.name = s < 0 ? 'DRIVER_TAG_L' : 'DRIVER_TAG_R';
    drvBadge.position.set(s * 0.312, 0.515, 0.08);
    drvBadge.rotation.y = s * Math.PI * 0.5;
    root.add(drvBadge);
  }

  // 6. Sculpted Butterfly Cockpit Steering Wheel + Rear-Facing LCD Screen + LED Shift Bar + Paddles
  const steeringWheel = new THREE.Group();
  steeringWheel.name = 'STEERING_WHEEL';

  const swFace = new THREE.Mesh(new THREE.BoxGeometry(0.215, 0.125, 0.028), carbonMat);
  const swGripL = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.020, 0.125, 8), tyreSideMat);
  swGripL.position.set(-0.128, -0.005, 0.002);
  swGripL.rotation.z = 0.12;
  const swGripR = swGripL.clone();
  swGripR.position.x = 0.128;
  swGripR.rotation.z = -0.12;
  const swBrow = new THREE.Mesh(new THREE.BoxGeometry(0.185, 0.024, 0.036), carbonMat);
  swBrow.position.set(0, 0.068, -0.004);

  // LCD screen faces -Z (toward the driver's eyes seated at z=0.11 looking toward +Z)
  const cockpitScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.128, 0.068), emissiveMat);
  cockpitScreen.name = 'LCD_SCREEN';
  cockpitScreen.position.set(0, 0.012, -0.017);
  cockpitScreen.rotation.y = Math.PI;

  steeringWheel.add(swFace, swGripL, swGripR, swBrow, cockpitScreen);

  if (wingSegs >= 2) {
    // 3 tactile rotary dials on lower face facing driver (-Z)
    const dialColors = [accentMat, emissiveMat, nutRightMat];
    for (let d = 0; d < 3; d++) {
      const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.012, 8), dialColors[d]);
      dial.rotation.x = Math.PI * 0.5;
      dial.position.set(-0.048 + d * 0.048, -0.036, -0.018);
      steeringWheel.add(dial);
    }
    // Rear carbon gear-shift & clutch paddles behind steering plate (+Z side)
    for (const ps of [-1, 1]) {
      const shiftPaddle = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.028, 0.008), carbonMat);
      shiftPaddle.position.set(ps * 0.088, 0.016, 0.022);
      const clutchPaddle = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.018, 0.008), rimMetalMat);
      clutchPaddle.position.set(ps * 0.082, -0.026, 0.022);
      steeringWheel.add(shiftPaddle, clutchPaddle);
    }
    // 11 telemetry shift LEDs facing -Z on top brow
    for (let i = 1; i <= 11; i++) {
      const tag = new THREE.Mesh(new THREE.BoxGeometry(0.010, 0.010, 0.010), emissiveMat);
      tag.name = `TAG_${i}_LED`;
      tag.position.set(-0.075 + (i - 1) * 0.015, 0.068, -0.023);
      steeringWheel.add(tag);
    }
  }
  steeringWheel.position.set(0, 0.525, 0.59);
  steeringWheel.rotation.x = 0.24;

  // 7. Titanium Halo with Accent Fairing Collar + Aerodynamic Side Mirrors + Detailed Driver Helmet
  const haloGroup = new THREE.Group();
  haloGroup.name = 'HALO';
  const haloBar = new THREE.Mesh(
    new THREE.TorusGeometry(0.295, 0.028, Math.max(6, Math.floor(radialSegs / 2)), tubularSegs, Math.PI * 1.18),
    carbonMat
  );
  haloBar.rotation.x = Math.PI * 0.5;
  haloBar.rotation.z = -Math.PI * 0.09;
  haloBar.position.set(0, 0.655, 0.34);
  const haloPillar = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.027, 0.24, 8), carbonMat);
  haloPillar.position.set(0, 0.555, 0.62);
  haloPillar.rotation.x = 0.45;
  const haloCollar = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.032, 0.145), accentMat);
  haloCollar.position.set(0, 0.47, 0.67);
  haloCollar.rotation.x = 0.24;
  haloGroup.add(haloBar, haloPillar, haloCollar);

  const mirrorL = buildSideMirrorAssembly(-1, accentMat, carbonMat, glassMat);
  const mirrorR = buildSideMirrorAssembly(1, accentMat, carbonMat, glassMat);

  const helmet = buildDriverHelmetGroup(radialSegs, paintMat, accentMat, carbonMat, glassMat, cockpitPadMat);

  // 8. 2026 Narrow Active-Aero Multi-Element Front Wing (~1850mm span with simplified swept endplates)
  const fwing = new THREE.Group();
  fwing.name = 'FWING';
  const fwMain = new THREE.Mesh(buildAirfoilWing(0.40, 0.034, 1.76, wingSegs + 2, 0.014), carbonMat);
  fwMain.position.set(0, 0.0, 0.14);
  const fwUpper = new THREE.Mesh(buildAirfoilWing(0.22, 0.026, 1.70, wingSegs + 2, 0.012), accentMat);
  fwUpper.position.set(0, 0.044, -0.09);
  fwUpper.rotation.x = 0.16;
  const fwEndPts = [
    [-0.26, -0.02],
    [0.24, -0.02],
    [0.22, 0.12],
    [0.08, 0.22],
    [-0.22, 0.24],
    [-0.28, 0.08],
  ];
  const fwEndGeo = buildExtrudedEndplate(fwEndPts, 0.026, wingSegs >= 2 ? 0.004 : 0);
  const fwEndL = new THREE.Mesh(fwEndGeo, paintMat);
  fwEndL.position.set(-0.885, 0.0, -0.02);
  const fwEndR = new THREE.Mesh(fwEndGeo, paintMat);
  fwEndR.position.set(0.885, 0.0, -0.02);
  fwing.add(fwMain, fwUpper, fwEndL, fwEndR);

  // Front wing endplate footplate & small diveplane strakes (2026 reduced outwash geometry)
  for (const s of [-1, 1]) {
    const footplate = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.014, 0.48), carbonMat);
    footplate.position.set(s * 0.90, -0.018, -0.01);
    const diveplane = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.014, 0.20), carbonMat);
    diveplane.position.set(s * 0.915, 0.10, 0.02);
    diveplane.rotation.x = -0.22;
    fwing.add(footplate, diveplane);
  }
  fwing.position.set(0, 0.10, 2.38);

  // 9. 2026 Rear Wing (NO lower beam wing per 2026 FIA regs!) + Active-Aero Upper Flap + Endplate Safety Lights
  const rwing = new THREE.Group();
  rwing.name = 'RWING';
  const rwMain = new THREE.Mesh(buildAirfoilWing(0.30, 0.038, 1.00, wingSegs + 2, 0.010), carbonMat);
  rwMain.position.set(0, 0.79, -1.90);
  const rwPylon = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.42, 0.22), carbonMat);
  rwPylon.position.set(0, 0.58, -1.86);
  const rwEndPts = [
    [-0.22, -0.26],
    [0.18, -0.26],
    [0.24, 0.12],
    [0.14, 0.22],
    [-0.20, 0.22],
    [-0.24, 0.02],
  ];
  const rwEndGeo = buildExtrudedEndplate(rwEndPts, 0.024, wingSegs >= 2 ? 0.004 : 0);
  const rwEndL = new THREE.Mesh(rwEndGeo, paintMat);
  rwEndL.position.set(-0.51, 0.74, -2.02);
  const rwEndR = new THREE.Mesh(rwEndGeo, paintMat);
  rwEndR.position.set(0.51, 0.74, -2.02);

  // 2026 mandatory rear wing endplate LED safety strips
  const endLightGeo = new THREE.BoxGeometry(0.016, 0.22, 0.022);
  const endLightL = new THREE.Mesh(endLightGeo, emissiveMat);
  endLightL.position.set(-0.51, 0.72, -2.26);
  const endLightR = new THREE.Mesh(endLightGeo, emissiveMat);
  endLightR.position.set(0.51, 0.72, -2.26);

  const drsFlap = new THREE.Mesh(buildAirfoilWing(0.19, 0.026, 0.98, wingSegs + 1, 0.008), paintMat);
  drsFlap.name = 'DRS_FLAP';
  drsFlap.position.set(0, 0.875, -2.08);
  drsFlap.rotation.x = 0.18;
  rwing.add(rwMain, rwPylon, rwEndL, rwEndR, endLightL, endLightR, drsFlap);

  // 10. Carbon double-wishbone suspension arms aligned to 3.40m wheelbase & 2026 track width
  const suspGroup = new THREE.Group();
  suspGroup.name = 'SUSP_ARMS';
  const armGeo = new THREE.BoxGeometry(0.46, 0.022, 0.052);
  for (const s of [-1, 1]) {
    const fUpper = new THREE.Mesh(armGeo, carbonMat);
    fUpper.name = s < 0 ? 'SUS_FL_UP' : 'SUS_FR_UP';
    fUpper.position.set(s * 0.455, 0.39, 1.68);
    fUpper.rotation.z = s * -0.10;
    const fLower = new THREE.Mesh(armGeo, carbonMat);
    fLower.name = s < 0 ? 'SUS_FL_LO' : 'SUS_FR_LO';
    fLower.position.set(s * 0.455, 0.24, 1.70);
    fLower.rotation.z = s * 0.08;

    const rUpper = new THREE.Mesh(armGeo, carbonMat);
    rUpper.name = s < 0 ? 'SUS_RL_UP' : 'SUS_RR_UP';
    rUpper.position.set(s * 0.45, 0.39, -1.68);
    rUpper.rotation.z = s * -0.09;
    const rLower = new THREE.Mesh(armGeo, carbonMat);
    rLower.name = s < 0 ? 'SUS_RL_LO' : 'SUS_RR_LO';
    rLower.position.set(s * 0.45, 0.23, -1.66);
    rLower.rotation.z = s * 0.08;
    suspGroup.add(fUpper, fLower, rUpper, rLower);
  }

  const rearLight = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.14, 0.04), emissiveMat);
  rearLight.name = 'LIGHT_REAR';
  rearLight.position.set(0, 0.34, -2.14);

  const exhaustL = new THREE.Object3D();
  exhaustL.name = 'EXHAUST_L';
  exhaustL.position.set(-0.085, 0.40, -1.92);

  const exhaustR = new THREE.Object3D();
  exhaustR.name = 'EXHAUST_R';
  exhaustR.position.set(0.085, 0.40, -1.92);

  const cockpitCam = new THREE.Object3D();
  cockpitCam.name = 'COCKPIT_CAM';
  cockpitCam.position.set(0, 0.78, 0.11);

  const chaseAnchor = new THREE.Object3D();
  chaseAnchor.name = 'CHASE_ANCHOR';
  chaseAnchor.position.set(0, 1.52, -5.0);

  root.add(
    monocoque,
    nose,
    sidepodL,
    sidepodR,
    floorGroup,
    engineCoverGroup,
    steeringWheel,
    haloGroup,
    mirrorL,
    mirrorR,
    helmet,
    fwing,
    rwing,
    suspGroup,
    rearLight,
    exhaustL,
    exhaustR,
    cockpitCam,
    chaseAnchor
  );

  // Four Contract-v1 Wheel Assemblies: 2026 regs (hollow sidewalls, 18" aero covers, anodized centerlock, differential brakes)
  const wheelDefs = [
    { key: 'FL', x: -0.785, z: 1.7, steer: true, width: 0.28, discR: 0.172 },
    { key: 'FR', x: 0.785, z: 1.7, steer: true, width: 0.28, discR: 0.172 },
    { key: 'RL', x: -0.775, z: -1.7, steer: false, width: 0.35, discR: 0.146 },
    { key: 'RR', x: 0.775, z: -1.7, steer: false, width: 0.35, discR: 0.146 },
  ];

  const profileSteps = wingSegs >= 6 ? 4 : wingSegs >= 2 ? 3 : 2;
  const frontDiscGeo = new THREE.CylinderGeometry(0.172, 0.172, 0.036, Math.max(10, radialSegs));
  frontDiscGeo.rotateZ(Math.PI * 0.5);
  const rearDiscGeo = new THREE.CylinderGeometry(0.146, 0.146, 0.034, Math.max(10, radialSegs));
  rearDiscGeo.rotateZ(Math.PI * 0.5);
  const nutGeo = new THREE.CylinderGeometry(0.038, 0.046, 0.046, 6);
  nutGeo.rotateZ(Math.PI * 0.5);
  const beadRingGeo = new THREE.TorusGeometry(0.228, 0.011, 6, Math.max(12, radialSegs));
  beadRingGeo.rotateY(Math.PI * 0.5);
  const ductScoopGeo = new THREE.BoxGeometry(0.072, 0.165, 0.145);

  for (const w of wheelDefs) {
    const isLeft = w.x < 0;
    const outSign = isLeft ? -1 : 1;
    const steerGroup = new THREE.Group();
    steerGroup.name = w.steer ? `STEER_${w.key}` : `AXLE_${w.key}`;
    steerGroup.position.set(w.x, 0.355, w.z);

    const wheelSpin = new THREE.Group();
    wheelSpin.name = `WHEEL_${w.key}`;

    // Rounded tread crown cylinder
    const treadGeo = new THREE.CylinderGeometry(0.355, 0.355, w.width * 0.86, radialSegs, 1, true);
    treadGeo.rotateZ(Math.PI * 0.5);
    const tread = new THREE.Mesh(treadGeo, tyreTreadMat);
    tread.name = `TYRE_TREAD_${w.key}`;

    // Hollow Lathe-like curved sidewall shell exposing 18" rim, aero cover, rotor & caliper
    const sideGeo = buildHollowTyreSidewallGeometry(0.355, 0.228, w.width, radialSegs, profileSteps);
    const sidewall = new THREE.Mesh(sideGeo, tyreSideMat);
    sidewall.name = `TYRE_${w.key}`;

    // Composite RIM group: barrel + machined bead lip + vented aero wheel cover + anodized centerlock nut
    const rimGroup = new THREE.Group();
    rimGroup.name = `RIM_${w.key}`;

    const barrelGeo = new THREE.CylinderGeometry(0.228, 0.228, w.width * 0.80, radialSegs, 1, true);
    barrelGeo.rotateZ(Math.PI * 0.5);
    const barrel = new THREE.Mesh(barrelGeo, rimMetalMat);

    const outerBead = new THREE.Mesh(beadRingGeo, rimMetalMat);
    outerBead.position.x = outSign * (w.width * 0.40);

    const coverGeo = buildRimDiscGeometry(0.224, radialSegs, isLeft);
    buildPolarDiscUv(coverGeo, 0.224);
    const aeroCover = new THREE.Mesh(coverGeo, wheelCoverMat);
    aeroCover.position.x = outSign * (w.width * 0.34);

    const innerBackGeo = buildRimDiscGeometry(0.214, Math.max(8, Math.floor(radialSegs * 0.6)), !isLeft);
    const innerBack = new THREE.Mesh(innerBackGeo, carbonMat);
    innerBack.position.x = -outSign * (w.width * 0.26);

    const centerNut = new THREE.Mesh(nutGeo, isLeft ? nutLeftMat : nutRightMat);
    centerNut.position.x = outSign * (w.width * 0.365);

    rimGroup.add(barrel, outerBead, aeroCover, innerBack, centerNut);

    // 2026 differential brake disc (larger front 344mm vs rear 292mm)
    const disc = new THREE.Mesh(w.steer ? frontDiscGeo : rearDiscGeo, discMat);
    disc.name = `DISC_${w.key}`;
    disc.position.x = -outSign * (w.width * 0.14);

    // Sculpted 8-piston monobloc caliper + integrated carbon brake cooling duct mounted non-spinning to upright
    const caliperZ = w.z > 0 ? -w.discR * 0.72 : w.discR * 0.72;
    const caliper = buildCaliperAssembly(-outSign, w.z > 0 ? -1 : 1, carbonMat, paintMat, rimMetalMat);
    caliper.name = `CALIPER_${w.key}`;
    caliper.position.set(-outSign * (w.width * 0.14), 0.032, caliperZ);

    const brakeDuct = new THREE.Mesh(ductScoopGeo, carbonMat);
    brakeDuct.name = `BRAKE_DUCT_${w.key}`;
    brakeDuct.position.set(-outSign * (w.width * 0.28), -0.014, 0.02 - caliperZ);
    caliper.add(brakeDuct);

    wheelSpin.add(tread, sidewall, rimGroup, disc);
    steerGroup.add(wheelSpin, caliper);
    root.add(steerGroup);
  }

  const scene = new THREE.Scene();
  scene.name = 'OWN_IP_JR26_SCENE';
  scene.add(root);
  return scene;
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const exporter = new GLTFExporter();
  const lods = [
    { name: 'car_own_ip_lod0.glb', radialSegs: 28, tubularSegs: 24, wingSegs: 6 },
    { name: 'car_own_ip_lod1.glb', radialSegs: 16, tubularSegs: 14, wingSegs: 2 },
    { name: 'car_own_ip_lod2.glb', radialSegs: 10, tubularSegs: 8, wingSegs: 1 },
  ];

  for (const lod of lods) {
    const scene = buildOwnIpCarScene(lod);
    const arrayBuffer = await exporter.parseAsync(scene, { binary: true });
    const outPath = path.join(OUT_DIR, lod.name);
    fs.writeFileSync(outPath, Buffer.from(arrayBuffer));
    const kb = (fs.statSync(outPath).size / 1024).toFixed(1);
    console.log(`[generate-own-car] wrote ${lod.name} (${kb} KB)`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

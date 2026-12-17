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

function buildMirrorSidepodLoft(signX, radialSegs) {
  // Undercut F1 sidepod offset along X (right +X, left -X)
  const raw = buildSuperellipseLoft(
    [
      [-1.38, 0.05, 0.14, 0.22, 2.2],
      [-0.95, 0.14, 0.13, 0.34, 2.4],
      [-0.45, 0.22, 0.12, 0.44, 2.6],
      [0.05, 0.26, 0.13, 0.48, 2.8],
      [0.45, 0.25, 0.16, 0.49, 2.9],
      [0.72, 0.22, 0.20, 0.48, 3.0],
      [0.86, 0.17, 0.22, 0.46, 2.6],
    ],
    Math.max(10, Math.floor(radialSegs * 0.75))
  );
  raw.translate(signX * 0.44, 0, 0);
  return raw;
}

function buildOwnIpCarScene(lodProfile) {
  const { radialSegs, tubularSegs, wingSegs } = lodProfile;

  const paintMat = new THREE.MeshStandardMaterial({
    name: 'paint',
    color: 0xdc2626,
    roughness: 0.22,
    metalness: 0.38,
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    name: 'carbon',
    color: 0x181c24,
    roughness: 0.48,
    metalness: 0.26,
  });
  const tyreSideMat = new THREE.MeshStandardMaterial({
    name: 'tyre_side',
    color: 0x15181e,
    roughness: 0.80,
    metalness: 0.05,
  });
  const tyreTreadMat = new THREE.MeshStandardMaterial({
    name: 'tyre_tread',
    color: 0x1e222a,
    roughness: 0.88,
    metalness: 0.02,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    name: 'glass',
    color: 0x1e293b,
    roughness: 0.10,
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
    color: 0x334155,
    roughness: 0.42,
    metalness: 0.74,
  });

  const root = new THREE.Group();
  root.name = 'CAR_ROOT';

  // 1. Sculpted monocoque tub (+Z forward, +Y up, ground at Y=0, wheelbase center Z=0)
  const monocoque = new THREE.Mesh(
    buildSuperellipseLoft(
      [
        [-0.35, 0.34, 0.08, 0.56, 2.8],
        [0.05, 0.34, 0.08, 0.58, 2.8],
        [0.42, 0.33, 0.08, 0.56, 2.7],
        [0.82, 0.29, 0.09, 0.50, 2.5],
        [1.18, 0.25, 0.11, 0.43, 2.4],
      ],
      radialSegs
    ),
    paintMat
  );
  monocoque.name = 'MONOCOQUE';

  // 2. Sculpted sloped nose cone
  const nose = new THREE.Mesh(
    buildSuperellipseLoft(
      [
        [1.16, 0.25, 0.11, 0.43, 2.4],
        [1.58, 0.21, 0.12, 0.35, 2.3],
        [2.05, 0.16, 0.12, 0.26, 2.2],
        [2.48, 0.10, 0.11, 0.18, 2.1],
        [2.68, 0.05, 0.10, 0.14, 2.0],
      ],
      radialSegs
    ),
    paintMat
  );
  nose.name = 'NOSE_CONE';

  // 3. Undercut sculpted sidepods
  const sidepodL = new THREE.Mesh(buildMirrorSidepodLoft(-1, radialSegs), paintMat);
  sidepodL.name = 'SIDEPOD_L';
  const sidepodR = new THREE.Mesh(buildMirrorSidepodLoft(1, radialSegs), paintMat);
  sidepodR.name = 'SIDEPOD_R';

  // Carbon sidepod cooling intake lips
  const intakeGeo = new THREE.BoxGeometry(0.32, 0.16, 0.08);
  const intakeL = new THREE.Mesh(intakeGeo, carbonMat);
  intakeL.position.set(-0.44, 0.35, 0.87);
  const intakeR = new THREE.Mesh(intakeGeo, carbonMat);
  intakeR.position.set(0.44, 0.35, 0.87);

  // 4. Venturi floor & edge wings + rear diffuser
  const floorGroup = new THREE.Group();
  floorGroup.name = 'FLOOR_UNDERBODY';
  const floorPlank = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.036, 3.35), carbonMat);
  floorPlank.position.set(0, 0.06, -0.22);
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.14, 0.58), carbonMat);
  diffuser.position.set(0, 0.12, -1.98);
  diffuser.rotation.x = 0.22;
  floorGroup.add(floorPlank, diffuser, intakeL, intakeR);

  // 5. Coke-bottle engine cover + roll-hoop airbox + dorsal shark fin
  const engineCoverGroup = new THREE.Group();
  engineCoverGroup.name = 'ENGINE_COVER';
  const cowlLoft = new THREE.Mesh(
    buildSuperellipseLoft(
      [
        [-2.08, 0.08, 0.18, 0.38, 2.2],
        [-1.65, 0.16, 0.14, 0.54, 2.3],
        [-1.12, 0.24, 0.12, 0.72, 2.5],
        [-0.58, 0.28, 0.14, 0.86, 2.6],
        [-0.14, 0.23, 0.24, 0.90, 2.6],
        [0.02, 0.15, 0.52, 0.86, 2.4],
      ],
      radialSegs
    ),
    paintMat
  );
  const sharkFin = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.28, 1.18), paintMat);
  sharkFin.position.set(0, 0.76, -1.16);
  const airboxIntake = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.14, Math.max(8, radialSegs / 2)), carbonMat);
  airboxIntake.rotation.x = Math.PI * 0.5;
  airboxIntake.position.set(0, 0.76, -0.02);
  engineCoverGroup.add(cowlLoft, sharkFin, airboxIntake);

  // 6. Cockpit steering wheel + LCD screen + LED tags
  const cockpitScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.072), emissiveMat);
  cockpitScreen.name = 'LCD_SCREEN';
  cockpitScreen.position.set(0, 0.015, 0.025);

  const steeringWheel = new THREE.Group();
  steeringWheel.name = 'STEERING_WHEEL';
  const swGrip = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.15, 0.036), carbonMat);
  steeringWheel.add(swGrip, cockpitScreen);
  if (wingSegs >= 2) {
    for (let i = 1; i <= 11; i++) {
      const tag = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.011, 0.012), emissiveMat);
      tag.name = `TAG_${i}_LED`;
      tag.position.set(-0.08 + (i - 1) * 0.016, 0.062, 0.02);
      steeringWheel.add(tag);
    }
  }
  steeringWheel.position.set(0, 0.52, 0.62);
  steeringWheel.rotation.x = -0.32;

  // 7. Titanium Halo + Driver Helmet
  const haloGroup = new THREE.Group();
  haloGroup.name = 'HALO';
  const haloBar = new THREE.Mesh(
    new THREE.TorusGeometry(0.30, 0.030, Math.max(6, Math.floor(radialSegs / 2)), tubularSegs, Math.PI * 1.18),
    carbonMat
  );
  haloBar.rotation.x = Math.PI * 0.5;
  haloBar.rotation.z = -Math.PI * 0.09;
  haloBar.position.set(0, 0.66, 0.36);
  const haloPillar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.24, 8), carbonMat);
  haloPillar.position.set(0, 0.56, 0.64);
  haloPillar.rotation.x = 0.45;
  haloGroup.add(haloBar, haloPillar);

  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.132, radialSegs, Math.max(8, Math.floor(radialSegs / 2))),
    glassMat
  );
  helmet.name = 'DRIVER_HELMET';
  helmet.position.set(0, 0.56, 0.16);

  // 8. Sculpted Multi-Element Front Wing
  const fwing = new THREE.Group();
  fwing.name = 'FWING';
  const fwMain = new THREE.Mesh(buildAirfoilWing(0.42, 0.036, 1.84, wingSegs + 2, 0.018), carbonMat);
  fwMain.position.set(0, 0.0, 0.16);
  const fwUpper = new THREE.Mesh(buildAirfoilWing(0.24, 0.028, 1.78, wingSegs + 2, 0.016), paintMat);
  fwUpper.position.set(0, 0.042, -0.10);
  fwUpper.rotation.x = 0.16;
  const fwEndL = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.24, 0.52), paintMat);
  fwEndL.position.set(-0.92, 0.10, -0.04);
  const fwEndR = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.24, 0.52), paintMat);
  fwEndR.position.set(0.92, 0.10, -0.04);
  fwing.add(fwMain, fwUpper, fwEndL, fwEndR);
  fwing.position.set(0, 0.10, 2.52);

  // 9. Sculpted Rear Wing + DRS Flap
  const rwing = new THREE.Group();
  rwing.name = 'RWING';
  const rwMain = new THREE.Mesh(buildAirfoilWing(0.32, 0.04, 1.06, wingSegs + 2, 0.012), carbonMat);
  rwMain.position.set(0, 0.80, -2.02);
  const rwBeam = new THREE.Mesh(buildAirfoilWing(0.18, 0.026, 0.72, wingSegs + 1, 0), carbonMat);
  rwBeam.position.set(0, 0.42, -2.04);
  const rwEndL = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.44, 0.44), paintMat);
  rwEndL.position.set(-0.54, 0.76, -2.16);
  const rwEndR = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.44, 0.44), paintMat);
  rwEndR.position.set(0.54, 0.76, -2.16);
  const drsFlap = new THREE.Mesh(buildAirfoilWing(0.18, 0.026, 1.02, wingSegs + 1, 0.008), paintMat);
  drsFlap.name = 'DRS_FLAP';
  drsFlap.position.set(0, 0.88, -2.20);
  drsFlap.rotation.x = 0.18;
  rwing.add(rwMain, rwBeam, rwEndL, rwEndR, drsFlap);

  // 10. Carbon suspension wishbones
  const suspGroup = new THREE.Group();
  suspGroup.name = 'SUSP_ARMS';
  const armGeo = new THREE.BoxGeometry(0.46, 0.024, 0.055);
  for (const s of [-1, 1]) {
    const fUpper = new THREE.Mesh(armGeo, carbonMat);
    fUpper.name = s < 0 ? 'SUS_FL_UP' : 'SUS_FR_UP';
    fUpper.position.set(s * 0.48, 0.39, 1.78);
    fUpper.rotation.z = s * -0.10;
    const fLower = new THREE.Mesh(armGeo, carbonMat);
    fLower.name = s < 0 ? 'SUS_FL_LO' : 'SUS_FR_LO';
    fLower.position.set(s * 0.48, 0.24, 1.80);
    fLower.rotation.z = s * 0.08;

    const rUpper = new THREE.Mesh(armGeo, carbonMat);
    rUpper.name = s < 0 ? 'SUS_RL_UP' : 'SUS_RR_UP';
    rUpper.position.set(s * 0.48, 0.39, -1.78);
    rUpper.rotation.z = s * -0.09;
    const rLower = new THREE.Mesh(armGeo, carbonMat);
    rLower.name = s < 0 ? 'SUS_RL_LO' : 'SUS_RR_LO';
    rLower.position.set(s * 0.48, 0.23, -1.76);
    rLower.rotation.z = s * 0.08;
    suspGroup.add(fUpper, fLower, rUpper, rLower);
  }

  const rearLight = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.14, 0.04), emissiveMat);
  rearLight.name = 'LIGHT_REAR';
  rearLight.position.set(0, 0.34, -2.28);

  const exhaustL = new THREE.Object3D();
  exhaustL.name = 'EXHAUST_L';
  exhaustL.position.set(-0.09, 0.40, -2.02);

  const exhaustR = new THREE.Object3D();
  exhaustR.name = 'EXHAUST_R';
  exhaustR.position.set(0.09, 0.40, -2.02);

  const cockpitCam = new THREE.Object3D();
  cockpitCam.name = 'COCKPIT_CAM';
  cockpitCam.position.set(0, 0.78, 0.12);

  const chaseAnchor = new THREE.Object3D();
  chaseAnchor.name = 'CHASE_ANCHOR';
  chaseAnchor.position.set(0, 1.55, -5.2);

  root.add(
    monocoque,
    nose,
    sidepodL,
    sidepodR,
    floorGroup,
    engineCoverGroup,
    steeringWheel,
    haloGroup,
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

  // Four Contract-v1 Wheel Assemblies (+Z forward => front Z = +1.8, rear Z = -1.8 => 3.60m wheelbase)
  const wheelDefs = [
    { key: 'FL', x: -0.81, z: 1.8, steer: true, width: 0.305 },
    { key: 'FR', x: 0.81, z: 1.8, steer: true, width: 0.305 },
    { key: 'RL', x: -0.81, z: -1.8, steer: false, width: 0.38 },
    { key: 'RR', x: 0.81, z: -1.8, steer: false, width: 0.38 },
  ];

  const rimGeo = new THREE.CylinderGeometry(0.228, 0.228, 0.26, radialSegs);
  rimGeo.rotateZ(Math.PI * 0.5);
  const discGeo = new THREE.CylinderGeometry(0.168, 0.168, 0.042, radialSegs);
  discGeo.rotateZ(Math.PI * 0.5);
  const caliperGeo = new THREE.BoxGeometry(0.078, 0.145, 0.11);

  for (const w of wheelDefs) {
    const steerGroup = new THREE.Group();
    steerGroup.name = w.steer ? `STEER_${w.key}` : `AXLE_${w.key}`;
    steerGroup.position.set(w.x, 0.355, w.z);

    const wheelSpin = new THREE.Group();
    wheelSpin.name = `WHEEL_${w.key}`;

    const treadGeo = new THREE.CylinderGeometry(0.355, 0.355, w.width, radialSegs, 1, true);
    treadGeo.rotateZ(Math.PI * 0.5);
    const tread = new THREE.Mesh(treadGeo, tyreTreadMat);
    tread.name = `TYRE_TREAD_${w.key}`;

    const sideGeo = new THREE.CylinderGeometry(0.354, 0.354, w.width * 0.96, radialSegs);
    sideGeo.rotateZ(Math.PI * 0.5);
    const sidewall = new THREE.Mesh(sideGeo, tyreSideMat);
    sidewall.name = `TYRE_${w.key}`;

    const rim = new THREE.Mesh(rimGeo, carbonMat);
    rim.name = `RIM_${w.key}`;

    const disc = new THREE.Mesh(discGeo, discMat);
    disc.name = `DISC_${w.key}`;
    disc.position.x = w.x < 0 ? 0.1 : -0.1;

    const caliper = new THREE.Mesh(caliperGeo, paintMat);
    caliper.name = `CALIPER_${w.key}`;
    caliper.position.set(w.x < 0 ? 0.12 : -0.12, 0.04, w.z > 0 ? -0.11 : 0.11);

    wheelSpin.add(tread, sidewall, rim, disc);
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

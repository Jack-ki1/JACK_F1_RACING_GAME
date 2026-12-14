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

function buildOwnIpCarScene(lodProfile) {
  const { radialSegs, tubularSegs, wingSegs } = lodProfile;

  const paintMat = new THREE.MeshStandardMaterial({
    name: 'paint',
    color: 0xdc2626,
    roughness: 0.28,
    metalness: 0.42,
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    name: 'carbon',
    color: 0x181c24,
    roughness: 0.56,
    metalness: 0.22,
  });
  const tyreSideMat = new THREE.MeshStandardMaterial({
    name: 'tyre_side',
    color: 0x14171c,
    roughness: 0.82,
    metalness: 0.04,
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
    roughness: 0.12,
    metalness: 0.88,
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
    roughness: 0.45,
    metalness: 0.72,
  });

  const root = new THREE.Group();
  root.name = 'CAR_ROOT';

  // Sculpted monocoque + nose + engine cover (+Z forward, +Y up, ground at Y=0, wheelbase center at Z=0)
  const monocoque = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.38, 2.35, 1, 1, wingSegs), paintMat);
  monocoque.name = 'MONOCOQUE';
  monocoque.position.set(0, 0.34, 0.25);

  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.19, 1.55), paintMat);
  nose.name = 'NOSE_CONE';
  nose.position.set(0, 0.24, 1.92);
  nose.rotation.x = 0.09;

  const sidepodL = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.28, 1.72), paintMat);
  sidepodL.name = 'SIDEPOD_L';
  sidepodL.position.set(-0.48, 0.3, -0.22);

  const sidepodR = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.28, 1.72), paintMat);
  sidepodR.name = 'SIDEPOD_R';
  sidepodR.position.set(0.48, 0.3, -0.22);

  const floorPlank = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.05, 3.62), carbonMat);
  floorPlank.name = 'FLOOR_UNDERBODY';
  floorPlank.position.set(0, 0.06, -0.1);

  const engineCover = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.42, 1.5), paintMat);
  engineCover.name = 'ENGINE_COVER';
  engineCover.position.set(0, 0.56, -0.78);

  const cockpitScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.08), emissiveMat);
  cockpitScreen.name = 'LCD_SCREEN';
  cockpitScreen.position.set(0, 0.54, 0.68);
  cockpitScreen.rotation.x = -0.35;

  const steeringWheel = new THREE.Group();
  steeringWheel.name = 'STEERING_WHEEL';
  const swGrip = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.045), carbonMat);
  steeringWheel.add(swGrip, cockpitScreen);
  steeringWheel.position.set(0, 0.52, 0.62);

  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(0.32, 0.032, Math.max(6, Math.floor(radialSegs / 2)), tubularSegs, Math.PI * 1.15),
    carbonMat
  );
  halo.name = 'HALO';
  halo.rotation.x = Math.PI * 0.5;
  halo.rotation.z = -Math.PI * 0.075;
  halo.position.set(0, 0.67, 0.45);

  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.135, radialSegs, Math.max(6, Math.floor(radialSegs / 2))), glassMat);
  helmet.name = 'DRIVER_HELMET';
  helmet.position.set(0, 0.56, 0.18);

  const fwing = new THREE.Group();
  fwing.name = 'FWING';
  const fwMain = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.045, 0.48), carbonMat);
  const fwEndL = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.24, 0.52), paintMat);
  fwEndL.position.set(-0.91, 0.1, 0);
  const fwEndR = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.24, 0.52), paintMat);
  fwEndR.position.set(0.91, 0.1, 0);
  fwing.add(fwMain, fwEndL, fwEndR);
  fwing.position.set(0, 0.12, 2.48);

  const rwing = new THREE.Group();
  rwing.name = 'RWING';
  const rwMain = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.045, 0.34), carbonMat);
  rwMain.position.set(0, 0.84, -2.18);
  const rwEndL = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.42, 0.44), paintMat);
  rwEndL.position.set(-0.54, 0.78, -2.2);
  const rwEndR = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.42, 0.44), paintMat);
  rwEndR.position.set(0.54, 0.78, -2.2);
  const drsFlap = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.035, 0.18), paintMat);
  drsFlap.name = 'DRS_FLAP';
  drsFlap.position.set(0, 0.91, -2.28);
  rwing.add(rwMain, rwEndL, rwEndR, drsFlap);

  const rearLight = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.14, 0.04), emissiveMat);
  rearLight.name = 'LIGHT_REAR';
  rearLight.position.set(0, 0.34, -2.36);

  const exhaustL = new THREE.Object3D();
  exhaustL.name = 'EXHAUST_L';
  exhaustL.position.set(-0.1, 0.42, -2.02);

  const exhaustR = new THREE.Object3D();
  exhaustR.name = 'EXHAUST_R';
  exhaustR.position.set(0.1, 0.42, -2.02);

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
    floorPlank,
    engineCover,
    steeringWheel,
    halo,
    helmet,
    fwing,
    rwing,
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

  const rimGeo = new THREE.CylinderGeometry(0.23, 0.23, 0.26, radialSegs);
  rimGeo.rotateZ(Math.PI * 0.5);
  const discGeo = new THREE.CylinderGeometry(0.165, 0.165, 0.045, radialSegs);
  discGeo.rotateZ(Math.PI * 0.5);
  const caliperGeo = new THREE.BoxGeometry(0.08, 0.15, 0.11);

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

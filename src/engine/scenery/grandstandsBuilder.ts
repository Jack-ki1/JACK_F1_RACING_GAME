import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ProceduralTexturePack } from '../proceduralTextures';
import { TrackAssetPool } from '../trackAssetPool';
import { attachClothWaveShader, attachSpectatorCrowdShader, bakePartForMerge } from './sceneryMath';

export function buildCompositeSpectatorGeometry(pool: TrackAssetPool): THREE.BufferGeometry {
  return pool.getGeometry('prop:spectator', () => {
    const legs = new THREE.CylinderGeometry(0.14, 0.16, 0.34, 6);
    legs.scale(1.15, 1, 1.05);
    legs.translate(0, 0.17, 0.08);
    const torso = new THREE.CylinderGeometry(0.22, 0.18, 0.44, 7);
    torso.scale(1.05, 1, 0.68);
    torso.translate(0, 0.52, -0.02);
    const shoulders = new THREE.SphereGeometry(0.22, 8, 6);
    shoulders.scale(1.22, 0.45, 0.72);
    shoulders.translate(0, 0.69, -0.02);
    const armL = new THREE.CylinderGeometry(0.055, 0.065, 0.38, 5);
    armL.rotateZ(-0.48);
    armL.translate(-0.27, 0.79, 0.03);
    const armR = new THREE.CylinderGeometry(0.055, 0.065, 0.36, 5);
    armR.rotateZ(0.24);
    armR.translate(0.24, 0.58, 0.02);
    const head = new THREE.SphereGeometry(0.12, 8, 6);
    head.translate(0, 0.89, 0.0);
    const cap = new THREE.BoxGeometry(0.21, 0.045, 0.16);
    cap.translate(0, 0.97, 0.05);

    const merged = mergeGeometries([
      bakePartForMerge(legs, 0x475569, 0.55, 0.78, 0, 0.34),
      bakePartForMerge(torso, 0xffffff, 0.78, 1.0, 0.3, 0.74),
      bakePartForMerge(shoulders, 0xffffff, 0.88, 1.04, 0.6, 0.78),
      bakePartForMerge(armL, 0xffffff, 0.82, 1.02, 0.58, 0.98),
      bakePartForMerge(armR, 0xffffff, 0.76, 0.98, 0.42, 0.76),
      bakePartForMerge(head, 0xd8b49a, 0.85, 1.04, 0.75, 1.02),
      bakePartForMerge(cap, 0xffffff, 0.84, 1.04, 0.94, 1.0),
    ]);
    legs.dispose();
    torso.dispose();
    shoulders.dispose();
    armL.dispose();
    armR.dispose();
    head.dispose();
    cap.dispose();
    return merged;
  });
}

export function buildGrandstandGroup(
  pool: TrackAssetPool,
  _bannerMat: THREE.Material,
  _gantryMat: THREE.Material,
  textures: ProceduralTexturePack,
  deviceIsMobile: boolean,
  lengthM: number,
  imPrefix: string,
  variantIdx = 0
): THREE.Group {
  const standGroup = new THREE.Group();
  const roofPitch = variantIdx % 2 === 0 ? -0.13 : -0.07;
  const roofY = variantIdx % 2 === 0 ? 10.65 : 10.15;
  const roofColorHex = variantIdx === 1 ? 0xcbd5e1 : variantIdx === 2 ? 0xdbeafe : 0xe2e8f0;
  const accentStripeHex = variantIdx === 1 ? 0xf59e0b : variantIdx === 2 ? 0x10b981 : 0xef4444;
  const tiers = 5;
  const castStandShadow = !deviceIsMobile && lengthM >= 70;

  const standWallConcreteMat = pool.getMaterial('prop:standConcreteWallV4', () => {
    const hasRough = !deviceIsMobile && Boolean(textures.concreteRoughnessMap);
    const opts: THREE.MeshStandardMaterialParameters = {
      map: textures.concreteMap,
      color: 0xffffff,
      vertexColors: true,
      roughness: hasRough ? 1.0 : 0.86,
      envMapIntensity: 0.85,
    };
    if (!deviceIsMobile) {
      if (textures.concreteNormalMap) {
        opts.normalMap = textures.concreteNormalMap;
        opts.normalScale = new THREE.Vector2(0.72, 0.72);
      }
      if (textures.concreteRoughnessMap) {
        opts.roughnessMap = textures.concreteRoughnessMap;
      }
    }
    return new THREE.MeshStandardMaterial(opts);
  });
  const standSteelAndSeatMat = pool.getMaterial(
    'prop:standSteelAndSeatV3',
    () =>
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.34,
        metalness: 0.52,
        envMapIntensity: 1.28,
      })
  );

  const concreteMergedGeo = pool.getGeometry(`prop:standMergedConcreteV3:${lengthM}`, () => {
    const parts: THREE.BufferGeometry[] = [];
    // Deeply grounded concourse plinth apron so stands never float on sloped embankments
    const plinth = new THREE.BoxGeometry(14.8, 1.4, lengthM + 6.0);
    plinth.translate(-5.8, -0.32, 0);
    parts.push(bakePartForMerge(plinth, 0x9aa4b2, 0.56, 0.86, -1.0, 0.5));
    plinth.dispose();

    const wall = new THREE.BoxGeometry(2.15, 2.25, lengthM + 0.6);
    wall.translate(0.05, 1.12, 0);
    parts.push(bakePartForMerge(wall, 0xdce2ea, 0.68, 1.0, 0, 2.25));
    wall.dispose();

    // Top coping lip on front parapet wall
    const coping = new THREE.BoxGeometry(2.42, 0.18, lengthM + 0.8);
    coping.translate(0.08, 2.28, 0);
    parts.push(bakePartForMerge(coping, 0xe8edf3, 0.82, 1.02, 2.1, 2.4));
    coping.dispose();

    for (let t = 0; t < tiers; t++) {
      const tierH = 1.05 + t * 0.95;
      const tier = new THREE.BoxGeometry(2.12, tierH, lengthM - 1.6);
      tier.translate(-2.0 - t * 2.0, tierH * 0.5 + 1.35, 0);
      parts.push(bakePartForMerge(tier, t % 2 === 0 ? 0x2a394e : 0x5c6b7f, 0.64, 1.0, 1.3, 6.8));
      tier.dispose();
    }

    // Rear structural concrete service spine wall beneath VIP skybox
    const rearWall = new THREE.BoxGeometry(1.15, 7.2, lengthM - 2.4);
    rearWall.translate(-11.45, 3.6, 0);
    parts.push(bakePartForMerge(rearWall, 0xc4ccd6, 0.66, 0.96, 0, 7.2));
    rearWall.dispose();

    // Twin end stairwell access cores flanking both ends of the grandstand
    for (const endSide of [-1, 1] as const) {
      const ez = endSide * (lengthM * 0.5 + 1.65);
      const stairCore = new THREE.BoxGeometry(4.8, 9.4, 3.6);
      stairCore.translate(-9.6, 4.7, ez);
      parts.push(bakePartForMerge(stairCore, 0xcbd3dd, 0.72, 1.0, 0, 9.4));
      stairCore.dispose();

      const stairCap = new THREE.BoxGeometry(5.2, 0.34, 4.0);
      stairCap.translate(-9.6, 9.52, ez);
      parts.push(bakePartForMerge(stairCap, 0xe2e8f0, 0.85, 1.02, 9.2, 9.8));
      stairCap.dispose();

      const endParapet = new THREE.BoxGeometry(10.8, 2.6, 0.48);
      endParapet.translate(-5.8, 3.4, endSide * (lengthM * 0.5 - 0.1));
      parts.push(bakePartForMerge(endParapet, 0xb8c2ce, 0.72, 0.98, 2.0, 5.2));
      endParapet.dispose();
    }

    for (const az of [-lengthM * 0.26, 0, lengthM * 0.26]) {
      const aisle = new THREE.BoxGeometry(10.8, 0.24, 1.38);
      aisle.rotateZ(-0.42);
      aisle.translate(-5.8, 4.12, az);
      parts.push(bakePartForMerge(aisle, 0x5c6b7f, 0.78, 1.0, 1.5, 6.5));
      aisle.dispose();

      // Framed vomitory entry portal tunnel
      const portal = new THREE.BoxGeometry(0.36, 1.72, 2.25);
      portal.translate(0.95, 1.05, az);
      parts.push(bakePartForMerge(portal, 0x090e16, 0.65, 0.9, 0, 2.0));
      portal.dispose();
      const lintel = new THREE.BoxGeometry(0.46, 0.22, 2.65);
      lintel.translate(0.98, 1.98, az);
      parts.push(bakePartForMerge(lintel, 0xe2e8f0, 0.84, 1.02, 1.8, 2.2));
      lintel.dispose();
    }

    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return merged;
  });
  const concreteMesh = new THREE.Mesh(concreteMergedGeo, standWallConcreteMat);
  concreteMesh.castShadow = castStandShadow;
  concreteMesh.receiveShadow = true;
  standGroup.add(concreteMesh);

  const colStep = lengthM > 60 ? 10.5 : 9.2;
  const halfSpan = Math.floor((lengthM - 8) * 0.5);

  const steelMergedGeo = pool.getGeometry(`prop:standMergedSteelRoofV3:${lengthM}:${variantIdx}`, () => {
    const parts: THREE.BufferGeometry[] = [];

    for (let t = 0; t < tiers; t++) {
      const tierH = 1.05 + t * 0.95;
      // Stepped seat base bench + crisp angled backrest lip for real stadium terrace silhouette
      const seatBase = new THREE.BoxGeometry(0.56, 0.20, lengthM - 3);
      seatBase.translate(-2.36 - t * 2.0, tierH + 1.44, 0);
      parts.push(bakePartForMerge(seatBase, 0x1e293b, 0.78, 0.98, 2.0, 7.0));
      seatBase.dispose();

      const seatBack = new THREE.BoxGeometry(0.18, 0.42, lengthM - 3);
      seatBack.rotateZ(-0.14);
      seatBack.translate(-2.60 - t * 2.0, tierH + 1.66, 0);
      parts.push(bakePartForMerge(seatBack, (t + variantIdx) % 2 === 0 ? 0x1d4ed8 : 0xb91c1c, 0.82, 1.06, 2.0, 7.4));
      seatBack.dispose();
    }

    for (const az of [-lengthM * 0.26, 0, lengthM * 0.26]) {
      for (const zOff of [-0.58, 0.58]) {
        const stripe = new THREE.BoxGeometry(10.8, 0.24, 0.14);
        stripe.rotateZ(-0.42);
        stripe.translate(-5.8, 4.14, az + zOff);
        parts.push(bakePartForMerge(stripe, 0xfacc15, 0.88, 1.04, 1.6, 6.6));
        stripe.dispose();
      }
      // Center steel aisle safety handrail running down the vomitory steps
      const aisleRail = new THREE.BoxGeometry(10.4, 0.08, 0.08);
      aisleRail.rotateZ(-0.42);
      aisleRail.translate(-5.8, 4.92, az);
      parts.push(bakePartForMerge(aisleRail, 0xcbd5e1, 0.88, 1.05, 2.0, 7.4));
      aisleRail.dispose();
    }

    const rail = new THREE.BoxGeometry(0.14, 0.72, lengthM - 1);
    rail.translate(-0.92, 2.48, 0);
    parts.push(bakePartForMerge(rail, 0x181c24, 0.78, 1.0, 2.0, 2.9));
    rail.dispose();

    // Articulated vertical masts, diagonal exoskeleton bracing, curved truss chords, and tension tie-backs
    let prevCz: number | null = null;
    for (let cz = -halfSpan; cz <= halfSpan; cz += colStep) {
      // Base plate pedestal
      const plate = new THREE.BoxGeometry(0.72, 0.36, 0.72);
      plate.translate(-11.2, 0.25, cz);
      parts.push(bakePartForMerge(plate, 0x334155, 0.7, 0.96, 0, 0.5));
      plate.dispose();

      // Rear pylon mast extending above roof line for cable-stay cantilever architecture
      const mainCol = new THREE.CylinderGeometry(0.20, 0.26, 12.6, 8);
      mainCol.translate(-11.2, 6.3, cz);
      parts.push(bakePartForMerge(mainCol, 0x1e293b, 0.75, 1.02, 0, 12.6));
      mainCol.dispose();

      const rearStrut = new THREE.BoxGeometry(0.18, 11.2, 0.18);
      rearStrut.rotateZ(-0.20);
      rearStrut.translate(-12.35, 5.4, cz);
      parts.push(bakePartForMerge(rearStrut, 0x1e293b, 0.74, 1.0, 0, 11.0));
      rearStrut.dispose();

      // Stay-tension cables sweeping from mast tip out to cantilevered roof leading edge
      const cableMid = new THREE.CylinderGeometry(0.032, 0.032, 8.2, 5);
      cableMid.rotateZ(-1.26);
      cableMid.translate(-7.2, 11.35, cz);
      parts.push(bakePartForMerge(cableMid, 0x94a3b8, 0.85, 1.04, 10.0, 12.8));
      cableMid.dispose();

      const cableTip = new THREE.CylinderGeometry(0.028, 0.028, 12.8, 5);
      cableTip.rotateZ(-1.38);
      cableTip.translate(-5.0, 11.15, cz);
      parts.push(bakePartForMerge(cableTip, 0x94a3b8, 0.85, 1.04, 9.8, 12.8));
      cableTip.dispose();

      // Parabolic top/bottom truss chords + diagonal web braces
      const topChord = new THREE.BoxGeometry(13.8, 0.24, 0.24);
      topChord.translate(0, 0.28, 0);
      topChord.rotateZ(roofPitch);
      topChord.translate(-5.7, roofY - 0.22, cz);
      parts.push(bakePartForMerge(topChord, 0x263244, 0.82, 1.02, roofY - 1.5, roofY + 1.0));
      topChord.dispose();

      const botChord = new THREE.BoxGeometry(12.2, 0.18, 0.18);
      botChord.translate(-0.5, -0.26, 0);
      botChord.rotateZ(roofPitch);
      botChord.translate(-5.7, roofY - 0.22, cz);
      parts.push(bakePartForMerge(botChord, 0x263244, 0.82, 1.02, roofY - 1.5, roofY + 1.0));
      botChord.dispose();

      for (const webX of [-3.4, 0.4, 3.6]) {
        const web = new THREE.BoxGeometry(0.11, 0.72, 0.12);
        web.rotateZ(webX > 0 ? 0.58 : -0.58);
        web.translate(webX, 0.0, 0);
        web.rotateZ(roofPitch);
        web.translate(-5.7, roofY - 0.22, cz);
        parts.push(bakePartForMerge(web, 0x334155, 0.78, 1.0, roofY - 1.5, roofY + 1.0));
        web.dispose();
      }

      const pod = new THREE.BoxGeometry(0.50, 0.28, 0.46);
      pod.translate(6.4, -0.10, 0);
      pod.rotateZ(roofPitch);
      pod.translate(-5.7, roofY - 0.22, cz);
      parts.push(bakePartForMerge(pod, 0x334155, 0.82, 1.02, roofY - 1.5, roofY + 1.0));
      pod.dispose();

      const brace = new THREE.BoxGeometry(0.18, 4.1, 0.18);
      brace.rotateZ(-0.68);
      brace.translate(-9.5, 8.6, cz);
      parts.push(bakePartForMerge(brace, 0x1e293b, 0.78, 1.0, 6.8, 10.4));
      brace.dispose();

      // Rear bay cross-bracing connecting adjacent masts
      if (prevCz !== null) {
        const spanZ = cz - prevCz;
        const diagLen = Math.hypot(spanZ, 4.4);
        const xDiag = new THREE.BoxGeometry(0.12, 0.12, diagLen);
        xDiag.rotateX(Math.atan2(4.4, spanZ));
        xDiag.translate(-11.2, 4.2, (prevCz + cz) * 0.5);
        parts.push(bakePartForMerge(xDiag, 0x263244, 0.72, 1.0, 1.8, 6.8));
        xDiag.dispose();
      }
      prevCz = cz;

      const pole = new THREE.CylinderGeometry(0.035, 0.045, 2.2, 5);
      pole.translate(0.35, roofY + 0.35, cz);
      parts.push(bakePartForMerge(pole, 0x94a3b8, 0.88, 1.04, roofY - 0.8, roofY + 1.5));
      pole.dispose();
    }

    // 5-segment curved cantilevered aero canopy shell
    const roofSegs = [
      { w: 3.1, x: -5.4, y: -0.62, ang: 0.16 },
      { w: 3.2, x: -2.4, y: -0.14, ang: 0.08 },
      { w: 3.3, x: 0.7, y: 0.08, ang: 0.0 },
      { w: 3.1, x: 3.7, y: -0.06, ang: -0.09 },
      { w: 2.6, x: 6.2, y: -0.44, ang: -0.22 },
    ];
    for (const seg of roofSegs) {
      const panel = new THREE.BoxGeometry(seg.w, 0.24, lengthM + 2.4);
      panel.rotateZ(seg.ang);
      panel.translate(seg.x, seg.y, 0);
      panel.rotateZ(roofPitch * 0.35);
      panel.translate(-5.6, roofY + 0.28, 0);
      parts.push(bakePartForMerge(panel, roofColorHex, 0.84, 1.03, roofY - 0.9, roofY + 0.9));
      panel.dispose();

      // Longitudinal roof purlin rib beneath each canopy segment
      const purlin = new THREE.BoxGeometry(0.16, 0.22, lengthM + 1.6);
      purlin.translate(seg.x, seg.y - 0.22, 0);
      purlin.rotateZ(roofPitch * 0.35);
      purlin.translate(-5.6, roofY + 0.28, 0);
      parts.push(bakePartForMerge(purlin, 0x1e293b, 0.75, 1.0, roofY - 1.1, roofY + 0.5));
      purlin.dispose();
    }

    // VIP skybox facade structural mullions framing glass bays
    const mullionStep = 4.2;
    for (let mz = -Math.floor((lengthM - 8) * 0.5); mz <= Math.floor((lengthM - 8) * 0.5); mz += mullionStep) {
      const mul = new THREE.BoxGeometry(0.24, 2.15, 0.14);
      mul.translate(-9.58, 8.15, mz);
      parts.push(bakePartForMerge(mul, 0x1e293b, 0.78, 1.02, 7.0, 9.3));
      mul.dispose();
    }
    const skyboxSill = new THREE.BoxGeometry(2.15, 0.22, lengthM - 5.4);
    skyboxSill.translate(-10.45, 7.12, 0);
    parts.push(bakePartForMerge(skyboxSill, 0x334155, 0.80, 1.02, 7.0, 7.4));
    skyboxSill.dispose();

    const fasciaAccent = new THREE.BoxGeometry(0.20, 0.24, lengthM + 2.45);
    fasciaAccent.translate(1.88, roofY - 0.12, 0);
    parts.push(bakePartForMerge(fasciaAccent, accentStripeHex, 0.90, 1.04, roofY - 0.8, roofY + 0.8));
    fasciaAccent.dispose();

    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return merged;
  });
  const steelRoofMesh = new THREE.Mesh(steelMergedGeo, standSteelAndSeatMat);
  steelRoofMesh.castShadow = castStandShadow;
  steelRoofMesh.receiveShadow = true;
  standGroup.add(steelRoofMesh);

  const tickerMat = pool.getMaterial(
    'prop:standBannerFascia',
    () =>
      new THREE.MeshStandardMaterial({
        map: textures.bannerMapTiled,
        roughness: 0.62,
      })
  );
  const tickerMergedGeo = pool.getGeometry(`prop:standMergedTicker:${lengthM}:${variantIdx}`, () => {
    const railTicker = new THREE.BoxGeometry(0.08, 0.42, lengthM - 1.2);
    railTicker.translate(1.08, 1.82, 0);
    const fascia = new THREE.BoxGeometry(0.28, 0.92, lengthM + 2.4);
    fascia.translate(1.76, roofY - 0.62, 0);
    const merged = mergeGeometries([railTicker, fascia]);
    railTicker.dispose();
    fascia.dispose();
    return merged;
  });
  const tickerMesh = new THREE.Mesh(tickerMergedGeo, tickerMat);
  standGroup.add(tickerMesh);

  const balconyGlassMat = pool.getMaterial(
    'prop:standBalconyGlassV2',
    () =>
      new THREE.MeshPhysicalMaterial({
        color: 0x0f2744,
        roughness: 0.08,
        metalness: 0.78,
        clearcoat: 0.85,
        clearcoatRoughness: 0.12,
        envMapIntensity: 1.72,
        transparent: true,
        opacity: 0.68,
      })
  );
  const railGlassGeo = pool.getGeometry(`prop:standRailGlass:${lengthM}`, () => new THREE.BoxGeometry(0.06, 0.46, lengthM - 1.2));
  const railGlass = new THREE.Mesh(railGlassGeo, balconyGlassMat);
  railGlass.position.set(-0.92, 3.06, 0);
  standGroup.add(railGlass);

  const skyboxGlassMat = pool.getMaterial('prop:standSkyboxGlassV2', () => {
    const m = new THREE.MeshPhysicalMaterial({
      color: 0x0a192c,
      emissive: 0xffd196,
      emissiveIntensity: 0.14,
      roughness: 0.10,
      metalness: 0.82,
      clearcoat: 0.9,
      clearcoatRoughness: 0.1,
      envMapIntensity: 1.75,
    });
    m.userData.nightGlowBase = 0.12;
    m.userData.nightGlowMax = 1.08;
    return m;
  });
  const skyboxGeo = pool.getGeometry(`prop:standSkybox:${lengthM}`, () => new THREE.BoxGeometry(1.85, 1.95, lengthM - 6));
  const skybox = new THREE.Mesh(skyboxGeo, skyboxGlassMat);
  skybox.position.set(-10.55, 8.15, 0);
  standGroup.add(skybox);

  const soffitLightMat = pool.getMaterial('prop:standSoffitLightMat', () => {
    const m = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xffdfa8,
      emissiveIntensity: 0.25,
      roughness: 0.25,
    });
    m.userData.nightGlowBase = 0.20;
    m.userData.nightGlowMax = 2.6;
    return m;
  });
  const soffitGeo = pool.getGeometry(
    `prop:standSoffitLight:${lengthM}`,
    () => new THREE.BoxGeometry(0.28, 0.12, Math.max(8, lengthM - 3))
  );
  const soffitStrip = new THREE.Mesh(soffitGeo, soffitLightMat);
  soffitStrip.position.set(0.15, roofY - 0.56, 0);
  standGroup.add(soffitStrip);

  const flagZPositions: number[] = [];
  for (let cz = -halfSpan; cz <= halfSpan; cz += colStep) {
    flagZPositions.push(cz);
  }
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  if (flagZPositions.length > 0) {
    const flagClothGeo = pool.getGeometry('prop:standFlagClothWave', () => {
      const g = new THREE.PlaneGeometry(1.08, 0.64, 8, 3);
      g.rotateY(-Math.PI / 2);
      g.translate(0, 0, 0.54);
      return g;
    });
    const flagMatInst = pool.getMaterial('prop:standFlagInstanced', () =>
      attachClothWaveShader(
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62 }),
        pool.shaderTimeUniform,
        'roof',
        'inst'
      )
    );
    const flagsIm = pool.acquireInstancedMesh(`${imPrefix}:flags`, flagClothGeo, flagMatInst, flagZPositions.length, true);
    for (let fi = 0; fi < flagZPositions.length; fi++) {
      dummy.position.set(0.35, roofY + 1.08, flagZPositions[fi]);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      flagsIm.setMatrixAt(fi, dummy.matrix);
      col.setHex((fi + variantIdx) % 2 === 0 ? 0xdc2626 : 0x0284c7);
      flagsIm.setColorAt(fi, col);
    }
    flagsIm.instanceMatrix.needsUpdate = true;
    if (flagsIm.instanceColor) flagsIm.instanceColor.needsUpdate = true;
    flagsIm.computeBoundingSphere();
    standGroup.add(flagsIm);
  }

  const spectatorGeo = buildCompositeSpectatorGeometry(pool);
  const spectatorMat = pool.getMaterial('prop:spectator', () =>
    attachSpectatorCrowdShader(
      new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.78 }),
      pool.shaderTimeUniform
    )
  );
  const crowdCount = deviceIsMobile ? Math.round(lengthM * 1.9) : Math.round(lengthM * 3.85);
  const crowd = pool.acquireInstancedMesh(imPrefix, spectatorGeo, spectatorMat, crowdCount, true);
  // Vibrant FIA stadium apparel palette (team orange, ivory, navy, crimson, caps, rain jackets)
  const palette = [
    0x1e3a5f, 0xea580c, 0xf8fafc, 0xdc2626, 0xf97316, 0x334155, 0x0284c7, 0xf1f5f9, 0x1e293b, 0xef4444, 0xfbbf24, 0x1d4ed8,
  ];
  for (let i = 0; i < crowdCount; i++) {
    const tierIdx = i % tiers;
    // Skip central vomitory aisle gaps organically so fans cluster inside real seating bays
    const rowCount = Math.max(1, crowdCount / tiers);
    const uRow = Math.floor(i / tiers) / rowCount;
    let along = (uRow - 0.5) * (lengthM - 5.6) + (((i * 17) % 11) - 5) * 0.12;
    for (const az of [-lengthM * 0.26, 0, lengthM * 0.26]) {
      const distAisle = along - az;
      if (Math.abs(distAisle) < 1.05) {
        along += distAisle >= 0 ? 1.1 : -1.1;
      }
    }
    const yawJitter = (((i * 29) % 13) - 6) * 0.085;
    const leanFwd = (((i * 13) % 7) - 3) * 0.028;
    const depthOff = (((i * 23) % 5) - 2) * 0.07;
    dummy.position.set(-2.05 - tierIdx * 2.0 + depthOff, 2.7 + tierIdx * 0.95, along);
    dummy.rotation.set(0, yawJitter, leanFwd);
    dummy.scale.set(0.92 + ((i * 7) % 5) * 0.032, 0.92 + ((i * 13) % 7) * 0.028, 0.96 + ((i * 11) % 3) * 0.03);
    dummy.updateMatrix();
    crowd.setMatrixAt(i, dummy.matrix);
    col.setHex(palette[(i * 5 + tierIdx * 3 + variantIdx * 2) % palette.length]);
    col.offsetHSL((((i * 11) % 7) - 3) * 0.012, (((i * 7) % 5) - 2) * 0.02, (((i * 19) % 7) - 3) * 0.028);
    crowd.setColorAt(i, col);
  }
  crowd.instanceMatrix.needsUpdate = true;
  if (crowd.instanceColor) crowd.instanceColor.needsUpdate = true;
  crowd.computeBoundingSphere();
  standGroup.add(crowd);

  return standGroup;
}

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CIRCUITS } from '../src/data/circuits';
import { loadValidatedTrack } from '../src/track/TrackLoader';
import { buildTrackScene } from '../src/engine/trackMeshBuilder';
import type { ProceduralTexturePack } from '../src/engine/proceduralTextures';

function createHeadlessTexturePack(): ProceduralTexturePack {
  const tex = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1, THREE.RGBAFormat);
  tex.needsUpdate = true;
  const ct = tex as unknown as THREE.CanvasTexture;
  return {
    asphaltMap: ct,
    asphaltNormalMap: ct,
    asphaltRoughnessMap: ct,
    asphaltAoMap: ct,
    curbMap: ct,
    curbNormalMap: ct,
    curbRoughnessMap: ct,
    concreteMap: ct,
    concreteNormalMap: ct,
    concreteRoughnessMap: ct,
    barrierMap: ct,
    barrierNormalMap: ct,
    tecproMap: ct,
    tecproNormalMap: ct,
    catchFenceMap: ct,
    chevronMap: ct,
    paintedRunoffMap: ct,
    grassMap: ct,
    grassNormalMap: ct,
    grassRoughnessMap: ct,
    sandMap: ct,
    sandNormalMap: ct,
    gravelMap: ct,
    gravelNormalMap: ct,
    gravelRoughnessMap: ct,
    vergeMap: ct,
    rockCliffMap: ct,
    dirtWearMap: ct,
    soilDirtMap: ct,
    terrainNormalMap: ct,
    barkMap: ct,
    barkNormalMap: ct,
    leafCardMap: ct,
    palmFrondMap: ct,
    carbonMap: ct,
    carbonNormalMap: ct,
    carbonRoughnessMap: ct,
    wheelSpokeMap: ct,
    wheelCoverMap: ct,
    brakeDiscMap: ct,
    startFinishMap: ct,
    bannerMap: ct,
    bannerMapTiled: ct,
    sponsorAtlasMap: ct,
    bannerVerticalBlueMap: ct,
    bannerVerticalOrangeMap: ct,
    gantrySignMap: ct,
    pitBuildingMap: ct,
    cityFacadeMap: ct,
    historicFacadeMap: ct,
    neonSignAtlasMap: ct,
    tireSidewallMap: ct,
    tireGroovedMap: ct,
    board200Map: ct,
    board150Map: ct,
    board100Map: ct,
    board50Map: ct,
    drsBoardMap: ct,
    marshalSignMap: ct,
    contactShadowMap: ct,
    particleMap: ct,
    loadTrackSurfaceMaps: () => undefined,
    dispose: () => tex.dispose(),
  };
}

function summarizeScene(root: THREE.Group) {
  let meshCount = 0;
  let totalVertices = 0;
  const box = new THREE.Box3();
  const childBoxes: Array<{ verts: number; min: number[]; max: number[] }> = [];
  root.updateMatrixWorld(true);
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      meshCount++;
      const pos = obj.geometry.getAttribute('position');
      const verts = pos ? pos.count : 0;
      totalVertices += verts;
      const b = new THREE.Box3().setFromObject(obj);
      box.union(b);
      childBoxes.push({
        verts,
        min: [Number(b.min.x.toFixed(2)), Number(b.min.y.toFixed(2)), Number(b.min.z.toFixed(2))],
        max: [Number(b.max.x.toFixed(2)), Number(b.max.y.toFixed(2)), Number(b.max.z.toFixed(2))],
      });
    }
  });
  return {
    meshCount,
    totalVertices,
    boxMin: [Number(box.min.x.toFixed(2)), Number(box.min.y.toFixed(2)), Number(box.min.z.toFixed(2))],
    boxMax: [Number(box.max.x.toFixed(2)), Number(box.max.y.toFixed(2)), Number(box.max.z.toFixed(2))],
    firstThreeMeshes: childBoxes.slice(0, 3),
  };
}

// Updated for Modules 03 (sausage kerbs/apex bollards) and 11-13 (stepped grandstand seats/handrails, outward-slanted Race Control tower + beacon, braced pit portals, upgraded Spa landmark).
const EXPECTED_MONZA = {
  meshCount: 516,
  totalVertices: 436737,
  boxMin: [-5079.62, -10.54, -5050],
  boxMax: [5421.67, 310.16, 5451.3],
  firstThreeMeshes: [
    { verts: 32761, min: [-1096.58, -6.25, -1066.96], max: [1438.63, 34.56, 1468.26] },
    { verts: 5310, min: [-2156.58, -6.6, -2126.96], max: [2498.63, 150.82, 2528.26] },
    { verts: 3190, min: [-5079.62, -10.54, -5050], max: [5421.67, 310.16, 5451.3] },
  ],
};

const EXPECTED_SPA = {
  meshCount: 754,
  totalVertices: 504883,
  boxMin: [-5006.78, -39.54, -5254.98],
  boxMax: [4993.73, 830.08, 4745.53],
  firstThreeMeshes: [
    { verts: 32761, min: [-1222.5, -21.34, -1470.7], max: [1209.46, 94.5, 961.26] },
    { verts: 5310, min: [-2223.13, 5.99, -2471.33], max: [2210.08, 430.24, 1961.88] },
    { verts: 3190, min: [-5006.78, -39.54, -5254.98], max: [4993.73, 830.08, 4745.53] },
  ],
};

test('Monza (it-1922) and Spa (be-1925) track scenes preserve exact geometry fingerprint across P1-3 modularization', async () => {
  const textures = createHeadlessTexturePack();
  try {
    const monzaMeta = CIRCUITS.find((c) => c.id === 'it-1922');
    const spaMeta = CIRCUITS.find((c) => c.id === 'be-1925');
    assert.ok(monzaMeta && spaMeta);

    const [monzaTrack, spaTrack] = await Promise.all([
      loadValidatedTrack(monzaMeta),
      loadValidatedTrack(spaMeta),
    ]);

    const monzaHandle = buildTrackScene(monzaTrack, textures);
    const spaHandle = buildTrackScene(spaTrack, textures);

    const monzaStats = summarizeScene(monzaHandle.group);
    const spaStats = summarizeScene(spaHandle.group);

    assert.deepEqual(monzaStats, EXPECTED_MONZA);
    assert.deepEqual(spaStats, EXPECTED_SPA);

    monzaHandle.dispose();
    spaHandle.dispose();
  } finally {
    textures.dispose();
  }
});

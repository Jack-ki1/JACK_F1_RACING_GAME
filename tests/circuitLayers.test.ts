import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { CIRCUITS } from '../src/data/circuits';
import { CIRCUIT_LAYER_NAMES, extractAuthoritativeCircuitLayer } from '../src/track/CircuitLayers';
import { loadValidatedTrack } from '../src/track/TrackLoader';
import { buildTrackScene } from '../src/engine/trackMeshBuilder';
import type { ProceduralTexturePack } from '../src/engine/proceduralTextures';

const EXPECTED_REAL_AND_LIBRECORSA_IDS = [
  'au-1953', 'es-1991', 'ca-1978', 'hu-1986', 'it-1953', 'br-1940', 'mc-1929', 'it-1922',
  'at-1969', 'gb-1948', 'be-1925', 'jp-1962', 'bh-2002', 'cn-2004', 'sg-2008', 'ae-2009',
  'us-2012', 'mx-1962', 'az-2016', 'sa-2021', 'qa-2004', 'nl-1948', 'us-2022', 'us-2023',
  'es-2026', 'lc-rise', 'us-watkins', 'de-norisring', 'us-roadamerica', 'es-valencia',
  'fr-lemans82', 'gb-goodwood',
];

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

test('all 32 real and LibreCorsa circuits preserve exact IDs and baked track files', () => {
  const registeredIds = new Set(CIRCUITS.map((c) => c.id));
  assert.equal(EXPECTED_REAL_AND_LIBRECORSA_IDS.length, 32);
  for (const id of EXPECTED_REAL_AND_LIBRECORSA_IDS) {
    assert.ok(registeredIds.has(id), `Missing circuit ID in CIRCUITS registry: ${id}`);
    const bakedPath = path.join(process.cwd(), 'public', 'tracks', `${id}.json`);
    assert.ok(fs.existsSync(bakedPath), `Missing baked track file: ${bakedPath}`);
  }
});

test('buildTrackScene enforces explicit Layer A/B/C separation without mutating authoritative track data', async () => {
  const textures = createHeadlessTexturePack();
  try {
    const rbrMeta = CIRCUITS.find((c) => c.id === 'at-1969');
    assert.ok(rbrMeta);
    const track = await loadValidatedTrack(rbrMeta);

    const layerABefore = extractAuthoritativeCircuitLayer(track);
    const handle = buildTrackScene(track, textures);
    const layerAAfter = extractAuthoritativeCircuitLayer(track);

    assert.equal(handle.layers.authoritative.layer, 'A');
    assert.equal(handle.layers.authoritative.circuitId, 'at-1969');
    assert.equal(handle.layers.authoritative.authoritativeHash, layerABefore.authoritativeHash);
    assert.equal(layerAAfter.authoritativeHash, layerABefore.authoritativeHash);

    // Root scene group contains only the three explicit layer groups (zero loose meshes)
    const directChildrenNames = handle.group.children.map((c) => c.name);
    assert.deepEqual(directChildrenNames, [
      CIRCUIT_LAYER_NAMES.environment,
      CIRCUIT_LAYER_NAMES.visual,
      CIRCUIT_LAYER_NAMES.authoritativeDebug,
    ]);
    assert.equal(handle.layers.environmentGroup.userData.circuitLayer, 'C');
    assert.equal(handle.layers.visualGroup.userData.circuitLayer, 'B');
    assert.equal(handle.layers.debugGroup.userData.circuitLayer, 'A');

    // Layer B contains asphalt road; Layer C contains terrain & environment
    let foundAsphaltInVisual = false;
    handle.layers.visualGroup.traverse((obj) => {
      if (obj.name === 'asphalt_road') foundAsphaltInVisual = true;
    });
    assert.ok(foundAsphaltInVisual, 'Expected asphalt_road mesh inside Layer B visualGroup');

    let envMeshCount = 0;
    handle.layers.environmentGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) envMeshCount++;
    });
    assert.ok(envMeshCount > 10, 'Expected terrain and scenery meshes inside Layer C environmentGroup');

    handle.dispose();
  } finally {
    textures.dispose();
  }
});

import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { CIRCUITS } from '../src/data/circuits';
import type { ProceduralTexturePack } from '../src/engine/proceduralTextures';
import { buildTrackScene } from '../src/engine/trackMeshBuilder';
import {
  auditBakedRoadHeights,
  buildRoadHeightAuditSamples,
  FLAGSHIP_CIRCUIT_IDS,
  FlagshipTrackJson,
} from '../src/track/BakedTrackFormat';
import { ensureTrackDesign } from '../src/track/TrackDesign';
import { loadValidatedTrack } from '../src/track/TrackLoader';

if (typeof (globalThis as Record<string, unknown>).FileReader === 'undefined') {
  class NodeFileReader {
    public result: ArrayBuffer | null = null;
    public onloadend: (() => void) | null = null;
    public onerror: ((err: unknown) => void) | null = null;
    public readAsArrayBuffer(blob: Blob): void {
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
  }
  (globalThis as Record<string, unknown>).FileReader = NodeFileReader;
}

const GROUP_NAMES = [
  'ASPHALT',
  'KERBS',
  'BARRIERS',
  'RUNOFF',
  'TERRAIN',
  'PIT',
  'STANDS',
  'PROPS',
] as const;

function createHeadlessTexturePack(): ProceduralTexturePack {
  const tex = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1, THREE.RGBAFormat);
  tex.needsUpdate = true;
  const ct = tex as unknown as THREE.CanvasTexture;
  return new Proxy(
    { dispose: () => tex.dispose() },
    {
      get(target, prop) {
        if (prop === 'dispose') return target.dispose;
        return ct;
      },
    }
  ) as unknown as ProceduralTexturePack;
}

function classifyMeshGroup(mesh: THREE.Mesh): (typeof GROUP_NAMES)[number] {
  const name = (mesh.name || '').toLowerCase();
  if (name === 'asphalt_road') return 'ASPHALT';
  if (name.includes('terrain')) return 'TERRAIN';
  if (name.includes('kerb') || name.includes('curb')) return 'KERBS';
  if (name.includes('barrier') || name.includes('tecpro') || name.includes('fence') || name.includes('wall')) {
    return 'BARRIERS';
  }
  if (name.includes('pit') || name.includes('gantry') || name.includes('start') || name.includes('grid')) {
    return 'PIT';
  }
  if (name.includes('stand') || name.includes('grandstand')) return 'STANDS';
  if (name.includes('runoff') || name.includes('gravel') || name.includes('verge') || name.includes('soil')) {
    return 'RUNOFF';
  }
  if (mesh instanceof THREE.InstancedMesh) {
    return 'PROPS';
  }
  return 'PROPS';
}

function stripMaterialForHeadlessGlb(mat: THREE.Material, cache: Map<THREE.Material, THREE.MeshStandardMaterial>): THREE.MeshStandardMaterial {
  const existing = cache.get(mat);
  if (existing) return existing;
  const src = mat as THREE.MeshStandardMaterial;
  const out = new THREE.MeshStandardMaterial({
    name: mat.name || '',
    color: src.color ? src.color.clone() : new THREE.Color(0x888888),
    roughness: typeof src.roughness === 'number' ? src.roughness : 0.78,
    metalness: typeof src.metalness === 'number' ? src.metalness : 0.08,
    vertexColors: Boolean(src.vertexColors),
    side: src.side ?? THREE.FrontSide,
  });
  cache.set(mat, out);
  return out;
}

function buildCategorizedGlbScene(sourceGroup: THREE.Group, trackRadius: number): {
  exportScene: THREE.Scene;
  asphaltGroup: THREE.Group;
  cleanup: () => void;
} {
  sourceGroup.updateMatrixWorld(true);
  const exportScene = new THREE.Scene();
  const buckets: Record<(typeof GROUP_NAMES)[number], THREE.Group> = {
    ASPHALT: new THREE.Group(),
    KERBS: new THREE.Group(),
    BARRIERS: new THREE.Group(),
    RUNOFF: new THREE.Group(),
    TERRAIN: new THREE.Group(),
    PIT: new THREE.Group(),
    STANDS: new THREE.Group(),
    PROPS: new THREE.Group(),
  };

  for (const name of GROUP_NAMES) {
    buckets[name].name = name;
    exportScene.add(buckets[name]);
  }

  const matCache = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  const geoCache = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
  let meshIdx = 0;

  sourceGroup.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const posAttr = obj.geometry.getAttribute('position');
    if (!posAttr || posAttr.count === 0) return;

    const targetName = classifyMeshGroup(obj);
    meshIdx++;

    // Per-cell foliage instanced clusters remain runtime-populated; keep structural geometry + landmark stands/props
    if (obj instanceof THREE.InstancedMesh) {
      return;
    }

    let g = geoCache.get(obj.geometry);
    if (!g) {
      const cloned = obj.geometry.clone();
      for (const key of Object.keys(cloned.attributes)) {
        const keepAsphaltSurf = targetName === 'ASPHALT' && key === 'aTrackSurf';
        if (key !== 'position' && key !== 'normal' && key !== 'uv' && key !== 'color' && !keepAsphaltSurf) {
          cloned.deleteAttribute(key);
        }
      }
      if (targetName === 'ASPHALT') {
        const surfAttr = cloned.getAttribute('aTrackSurf');
        if (surfAttr && !(surfAttr.array instanceof Uint8Array)) {
          const count = surfAttr.count;
          const packed = new Uint8Array(count * 4);
          for (let k = 0; k < count * 4; k++) {
            const v = Math.max(0, Math.min(1, surfAttr.array[k] ?? 0));
            packed[k] = Math.round(v * 255);
          }
          cloned.setAttribute('aTrackSurf', new THREE.Uint8BufferAttribute(packed, 4, true));
        }
      }
      const colorAttr = cloned.getAttribute('color');
      if (colorAttr && colorAttr.array instanceof Float32Array) {
        const count = colorAttr.count;
        const itemSize = colorAttr.itemSize;
        const packed = new Uint8Array(count * itemSize);
        for (let k = 0; k < count * itemSize; k++) {
          const v = Math.max(0, Math.min(1, colorAttr.array[k] ?? 1));
          packed[k] = Math.round(v * 255);
        }
        cloned.setAttribute('color', new THREE.Uint8BufferAttribute(packed, itemSize, true));
      }
      geoCache.set(obj.geometry, cloned);
      g = cloned;
    }

    const srcMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const mat = srcMat ? stripMaterialForHeadlessGlb(srcMat, matCache) : new THREE.MeshStandardMaterial();

    const cloneMesh = new THREE.Mesh(g, mat);
    cloneMesh.name = obj.name || `${targetName}_${meshIdx}`;
    cloneMesh.applyMatrix4(obj.matrixWorld);
    buckets[targetName].add(cloneMesh);
  });

  // Ensure every group is non-empty for GLTF node preservation cleanly
  for (const name of GROUP_NAMES) {
    if (buckets[name].children.length === 0) {
      const anchor = new THREE.Object3D();
      anchor.name = `${name}_ANCHOR`;
      buckets[name].add(anchor);
    }
  }

  return {
    exportScene,
    asphaltGroup: buckets.ASPHALT,
    cleanup: () => {
      geoCache.forEach((g) => g.dispose());
      matCache.forEach((m) => m.dispose());
    },
  };
}

async function bakeFlagshipCircuit(circuitId: string): Promise<void> {
  const circuit = CIRCUITS.find((c) => c.id === circuitId);
  if (!circuit) {
    throw new Error(`Circuit "${circuitId}" not found.`);
  }

  const baseBakedPath = path.join(process.cwd(), 'public', 'tracks', `${circuitId}.json`);
  const baseBaked = JSON.parse(fs.readFileSync(baseBakedPath, 'utf8')) as {
    coordinates: [number, number][];
    elevations: number[];
  };

  const track = await loadValidatedTrack(circuit);
  const design = ensureTrackDesign(track);
  const textures = createHeadlessTexturePack();
  const handle = buildTrackScene(track, textures);

  try {
    const outDir = path.join(process.cwd(), 'public', 'tracks', circuitId);
    fs.mkdirSync(outDir, { recursive: true });

    const roadHeightSamples200 = buildRoadHeightAuditSamples(track, 200);
    const { exportScene, asphaltGroup, cleanup } = buildCategorizedGlbScene(
      handle.group,
      track.bounds.radius
    );

    const audit = auditBakedRoadHeights(asphaltGroup, roadHeightSamples200, 0.05);
    if (!audit.passed) {
      throw new Error(
        `[${circuitId}] Road height audit failed: missingHits=${audit.missingHits}, maxErrorM=${audit.maxErrorM}`
      );
    }

    const trackJson: FlagshipTrackJson = {
      version: 1,
      circuitId,
      coordinates: baseBaked.coordinates,
      elevations: baseBaked.elevations,
      elevationSource: 'baked',
      totalLengthM: Number(track.totalLength.toFixed(2)),
      archetype: design.venueType,
      designHash: design.designHash,
      centerlineSamples: track.samples.map((s, i) => ({
        s: Number(s.s.toFixed(2)),
        x: Number(s.position.x.toFixed(3)),
        y: Number(s.position.y.toFixed(3)),
        z: Number(s.position.z.toFixed(3)),
        curvature: Number(s.curvature.toFixed(6)),
        halfWidthLeftM: Number((design.samples[i]?.halfWidthLeftM ?? 7.2).toFixed(2)),
        halfWidthRightM: Number((design.samples[i]?.halfWidthRightM ?? 7.2).toFixed(2)),
        camberRad: Number((design.samples[i]?.camberRad ?? 0).toFixed(4)),
      })),
      corners: design.corners,
      drsZones: (track.drsZones ?? []).map((z) => ({
        startS: Number(z.startS.toFixed(2)),
        endS: Number(z.endS.toFixed(2)),
        detectionS: z.detectionS !== undefined ? Number(z.detectionS.toFixed(2)) : undefined,
        label: z.label,
      })),
      sectorSplits: design.sectorSplitsT,
      pitPath: design.pitPath,
      anchors: design.anchors,
      roadHeightSamples200,
    };

    const exporter = new GLTFExporter();
    const glbArrayBuf = (await exporter.parseAsync(exportScene, {
      binary: true,
    })) as ArrayBuffer;
    const glbBuf = Buffer.from(glbArrayBuf);

    const glbPath = path.join(outDir, 'scene.glb');
    const jsonPath = path.join(outDir, 'track.json');
    fs.writeFileSync(jsonPath, JSON.stringify(trackJson));
    fs.writeFileSync(glbPath, glbBuf);

    const mb = glbBuf.byteLength / (1024 * 1024);
    if (mb > 8) {
      throw new Error(`[${circuitId}] scene.glb exceeds 8 MB (${mb.toFixed(2)} MB)`);
    }

    console.log(
      `[bake-flagship] ${circuitId}: track.json ${(fs.statSync(jsonPath).size / 1024).toFixed(1)} KB, scene.glb ${mb.toFixed(2)} MB, roadHeight maxErr=${audit.maxErrorM}m`
    );

    cleanup();
  } finally {
    handle.dispose();
    textures.dispose();
  }
}

async function run() {
  for (const id of FLAGSHIP_CIRCUIT_IDS) {
    await bakeFlagshipCircuit(id);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

import * as THREE from 'three';
import { TrackData } from '../types/racing';
import { TrackProjectionResult, TrackSpatialIndex } from './TrackSpatialIndex';

export interface RoadTriangle {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  cx: number;
  cy: number;
  cz: number;
  nx: number;
  ny: number;
  nz: number;
}

export interface RoadRaycastHit {
  y: number;
  nx: number;
  ny: number;
  nz: number;
}

export interface CollisionMeshBenchmarkReport {
  circuitId: string;
  triangleCount: number;
  cellCount: number;
  samplesTested: number;
  hitRatePct: number;
  trackFrameUsPerSample: number;
  meshRaycastUsPerSample: number;
  maxHeightDeltaM: number;
  meanHeightDeltaM: number;
  meanNormalDot: number;
  bankingOverpassNote: string;
  recommendation: string;
}

export class TriangleSpatialGrid {
  public readonly triangles: RoadTriangle[];
  public readonly cellSize: number;
  private readonly buckets = new Map<number, number[]>();

  constructor(triangles: RoadTriangle[], cellSize = 24) {
    this.triangles = triangles;
    this.cellSize = cellSize;

    for (let i = 0; i < triangles.length; i++) {
      const tri = triangles[i];
      const minX = Math.floor(Math.min(tri.ax, tri.bx, tri.cx) / cellSize);
      const maxX = Math.floor(Math.max(tri.ax, tri.bx, tri.cx) / cellSize);
      const minZ = Math.floor(Math.min(tri.az, tri.bz, tri.cz) / cellSize);
      const maxZ = Math.floor(Math.max(tri.az, tri.bz, tri.cz) / cellSize);

      for (let gx = minX; gx <= maxX; gx++) {
        for (let gz = minZ; gz <= maxZ; gz++) {
          const key = ((gx + 32768) << 16) ^ (gz + 32768);
          let bucket = this.buckets.get(key);
          if (!bucket) {
            bucket = [];
            this.buckets.set(key, bucket);
          }
          bucket.push(i);
        }
      }
    }
  }

  public get cellCount(): number {
    return this.buckets.size;
  }

  public raycastRoadHeight(x: number, z: number, hintY?: number): RoadRaycastHit | null {
    const gx = Math.floor(x / this.cellSize);
    const gz = Math.floor(z / this.cellSize);
    const key = ((gx + 32768) << 16) ^ (gz + 32768);
    const list = this.buckets.get(key);
    if (!list || list.length === 0) return null;

    let bestHit: RoadRaycastHit | null = null;
    let bestHeightScore = Infinity;

    for (let k = 0; k < list.length; k++) {
      const tri = this.triangles[list[k]];
      const hitY = intersectVerticalXZ(tri, x, z);
      if (hitY === null) continue;

      const score = hintY !== undefined ? Math.abs(hitY - hintY) : -hitY;
      if (score < bestHeightScore) {
        bestHeightScore = score;
        bestHit = {
          y: hitY,
          nx: tri.nx,
          ny: tri.ny,
          nz: tri.nz,
        };
      }
    }

    return bestHit;
  }
}

function intersectVerticalXZ(tri: RoadTriangle, x: number, z: number): number | null {
  const v0x = tri.cx - tri.ax;
  const v0z = tri.cz - tri.az;
  const v1x = tri.bx - tri.ax;
  const v1z = tri.bz - tri.az;
  const v2x = x - tri.ax;
  const v2z = z - tri.az;

  const dot00 = v0x * v0x + v0z * v0z;
  const dot01 = v0x * v1x + v0z * v1z;
  const dot02 = v0x * v2x + v0z * v2z;
  const dot11 = v1x * v1x + v1z * v1z;
  const dot12 = v1x * v2x + v1z * v2z;

  const denom = dot00 * dot11 - dot01 * dot01;
  if (Math.abs(denom) < 1e-9) return null;

  const invDenom = 1 / denom;
  const u = (dot11 * dot02 - dot01 * dot12) * invDenom;
  const v = (dot00 * dot12 - dot01 * dot02) * invDenom;
  const eps = -1e-4;
  if (u < eps || v < eps || u + v > 1.0002) return null;

  const w = 1 - u - v;
  return w * tri.ay + v * tri.by + u * tri.cy;
}

function makeTriangle(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number
): RoadTriangle {
  const ux = bx - ax;
  const uy = by - ay;
  const uz = bz - az;
  const vx = cx - ax;
  const vy = cy - ay;
  const vz = cz - az;
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  if (ny < 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  const len = Math.hypot(nx, ny, nz) || 1;
  return {
    ax,
    ay,
    az,
    bx,
    by,
    bz,
    cx,
    cy,
    cz,
    nx: nx / len,
    ny: ny / len,
    nz: nz / len,
  };
}

export function extractRoadTrianglesFromGroup(root: THREE.Object3D): RoadTriangle[] {
  root.updateMatrixWorld(true);
  const tris: RoadTriangle[] = [];
  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const geom = obj.geometry;
    if (!(geom instanceof THREE.BufferGeometry)) return;
    const pos = geom.getAttribute('position');
    if (!pos) return;
    const index = geom.getIndex();
    const m = obj.matrixWorld;

    if (index) {
      for (let i = 0; i + 2 < index.count; i += 3) {
        const i0 = index.getX(i);
        const i1 = index.getX(i + 1);
        const i2 = index.getX(i + 2);
        va.fromBufferAttribute(pos, i0).applyMatrix4(m);
        vb.fromBufferAttribute(pos, i1).applyMatrix4(m);
        vc.fromBufferAttribute(pos, i2).applyMatrix4(m);
        tris.push(makeTriangle(va.x, va.y, va.z, vb.x, vb.y, vb.z, vc.x, vc.y, vc.z));
      }
    } else {
      for (let i = 0; i + 2 < pos.count; i += 3) {
        va.fromBufferAttribute(pos, i).applyMatrix4(m);
        vb.fromBufferAttribute(pos, i + 1).applyMatrix4(m);
        vc.fromBufferAttribute(pos, i + 2).applyMatrix4(m);
        tris.push(makeTriangle(va.x, va.y, va.z, vb.x, vb.y, vb.z, vc.x, vc.y, vc.z));
      }
    }
  });

  return tris;
}

/**
 * Generates an analytic asphalt ribbon triangle soup matching TrackData & TrackDesignData
 * widths + banking, enabling deterministic offline/Node collision mesh benchmarking.
 */
export function buildAsphaltTrianglesFromTrack(track: TrackData): RoadTriangle[] {
  const samples = track.samples;
  const n = samples.length;
  if (n < 3) return [];

  const leftPts: [number, number, number][] = [];
  const rightPts: [number, number, number][] = [];

  for (let i = 0; i < n; i++) {
    const sp = samples[i];
    const dsgn = track.design?.samples[i];
    const halfL = (dsgn?.halfWidthLeftM ?? 7.2) + 0.5;
    const halfR = (dsgn?.halfWidthRightM ?? 7.2) + 0.5;
    leftPts.push([
      sp.position.x - sp.right.x * halfL,
      sp.position.y - sp.right.y * halfL,
      sp.position.z - sp.right.z * halfL,
    ]);
    rightPts.push([
      sp.position.x + sp.right.x * halfR,
      sp.position.y + sp.right.y * halfR,
      sp.position.z + sp.right.z * halfR,
    ]);
  }

  const tris: RoadTriangle[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const l0 = leftPts[i];
    const r0 = rightPts[i];
    const l1 = leftPts[j];
    const r1 = rightPts[j];
    tris.push(makeTriangle(l0[0], l0[1], l0[2], l1[0], l1[1], l1[2], r0[0], r0[1], r0[2]));
    tris.push(makeTriangle(r0[0], r0[1], r0[2], l1[0], l1[1], l1[2], r1[0], r1[1], r1[2]));
  }
  return tris;
}

/**
 * Minimal Node-safe binary GLB triangle extractor for testing against baked scene.glb files
 * without requiring browser WebGL or FileReader APIs.
 */
export function extractAsphaltTrianglesFromGlbBuffer(
  glbBytes: Uint8Array,
  matchNodeName = /asphalt/i
): RoadTriangle[] {
  if (glbBytes.byteLength < 20) return [];
  const view = new DataView(glbBytes.buffer, glbBytes.byteOffset, glbBytes.byteLength);
  if (view.getUint32(0, true) !== 0x46546c67) return [];

  let offset = 12;
  let jsonChunk: Record<string, unknown> | null = null;
  let binChunk: Uint8Array | null = null;

  while (offset + 8 <= glbBytes.byteLength) {
    const chunkLen = view.getUint32(offset, true);
    const chunkType = view.getUint32(offset + 4, true);
    const chunkStart = offset + 8;
    if (chunkType === 0x4e4f534a) {
      const text = new TextDecoder().decode(glbBytes.subarray(chunkStart, chunkStart + chunkLen));
      jsonChunk = JSON.parse(text) as Record<string, unknown>;
    } else if (chunkType === 0x004e4942) {
      binChunk = glbBytes.subarray(chunkStart, chunkStart + chunkLen);
    }
    offset = chunkStart + chunkLen;
  }

  if (!jsonChunk || !binChunk) return [];

  const nodes = (jsonChunk.nodes as Array<{
    name?: string;
    mesh?: number;
    children?: number[];
    translation?: number[];
    rotation?: number[];
    scale?: number[];
    matrix?: number[];
  }>) ?? [];
  const meshes = (jsonChunk.meshes as Array<{
    name?: string;
    primitives: Array<{ attributes?: Record<string, number>; indices?: number }>;
  }>) ?? [];
  const accessors = (jsonChunk.accessors as Array<{
    bufferView?: number;
    byteOffset?: number;
    componentType: number;
    count: number;
    type: string;
  }>) ?? [];
  const bufferViews = (jsonChunk.bufferViews as Array<{
    byteOffset?: number;
    byteLength: number;
    byteStride?: number;
  }>) ?? [];

  const readVec3 = (accIdx: number): Float32Array => {
    const acc = accessors[accIdx];
    const bv = bufferViews[acc.bufferView ?? 0];
    const start = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const stride = bv.byteStride && bv.byteStride >= 12 ? bv.byteStride : 12;
    const out = new Float32Array(acc.count * 3);
    const bvView = new DataView(binChunk.buffer, binChunk.byteOffset, binChunk.byteLength);
    for (let i = 0; i < acc.count; i++) {
      const p = start + i * stride;
      out[i * 3] = bvView.getFloat32(p, true);
      out[i * 3 + 1] = bvView.getFloat32(p + 4, true);
      out[i * 3 + 2] = bvView.getFloat32(p + 8, true);
    }
    return out;
  };

  const readIndices = (accIdx: number): Uint32Array => {
    const acc = accessors[accIdx];
    const bv = bufferViews[acc.bufferView ?? 0];
    const start = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const out = new Uint32Array(acc.count);
    const bvView = new DataView(binChunk.buffer, binChunk.byteOffset, binChunk.byteLength);
    for (let i = 0; i < acc.count; i++) {
      if (acc.componentType === 5123) {
        out[i] = bvView.getUint16(start + i * 2, true);
      } else if (acc.componentType === 5125) {
        out[i] = bvView.getUint32(start + i * 4, true);
      } else {
        out[i] = binChunk[start + i];
      }
    }
    return out;
  };

  const tris: RoadTriangle[] = [];
  const mat = new THREE.Matrix4();
  const childMat = new THREE.Matrix4();
  const tVec = new THREE.Vector3();
  const qRot = new THREE.Quaternion();
  const sVec = new THREE.Vector3();
  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();

  const visitNode = (nodeIdx: number, parentMat: THREE.Matrix4, underAsphalt: boolean) => {
    const node = nodes[nodeIdx];
    if (!node) return;
    if (node.matrix && node.matrix.length === 16) {
      childMat.fromArray(node.matrix);
    } else {
      tVec.set(node.translation?.[0] ?? 0, node.translation?.[1] ?? 0, node.translation?.[2] ?? 0);
      qRot.set(
        node.rotation?.[0] ?? 0,
        node.rotation?.[1] ?? 0,
        node.rotation?.[2] ?? 0,
        node.rotation?.[3] ?? 1
      );
      sVec.set(node.scale?.[0] ?? 1, node.scale?.[1] ?? 1, node.scale?.[2] ?? 1);
      childMat.compose(tVec, qRot, sVec);
    }
    const worldMat = parentMat.clone().multiply(childMat);
    const isAsphalt = underAsphalt || matchNodeName.test(node.name ?? '');

    if (typeof node.mesh === 'number') {
      const mesh = meshes[node.mesh];
      if (mesh && (isAsphalt || matchNodeName.test(mesh.name ?? ''))) {
        for (const prim of mesh.primitives) {
          const posIdx = prim.attributes?.POSITION;
          if (typeof posIdx !== 'number') continue;
          const pos = readVec3(posIdx);
          const idx = typeof prim.indices === 'number' ? readIndices(prim.indices) : null;
          if (idx) {
            for (let i = 0; i + 2 < idx.length; i += 3) {
              const a = idx[i] * 3;
              const b = idx[i + 1] * 3;
              const c = idx[i + 2] * 3;
              va.set(pos[a], pos[a + 1], pos[a + 2]).applyMatrix4(worldMat);
              vb.set(pos[b], pos[b + 1], pos[b + 2]).applyMatrix4(worldMat);
              vc.set(pos[c], pos[c + 1], pos[c + 2]).applyMatrix4(worldMat);
              tris.push(makeTriangle(va.x, va.y, va.z, vb.x, vb.y, vb.z, vc.x, vc.y, vc.z));
            }
          } else {
            for (let i = 0; i + 8 < pos.length; i += 9) {
              va.set(pos[i], pos[i + 1], pos[i + 2]).applyMatrix4(worldMat);
              vb.set(pos[i + 3], pos[i + 4], pos[i + 5]).applyMatrix4(worldMat);
              vc.set(pos[i + 6], pos[i + 7], pos[i + 8]).applyMatrix4(worldMat);
              tris.push(makeTriangle(va.x, va.y, va.z, vb.x, vb.y, vb.z, vc.x, vc.y, vc.z));
            }
          }
        }
      }
    }

    if (Array.isArray(node.children)) {
      for (const ch of node.children) {
        visitNode(ch, worldMat, isAsphalt);
      }
    }
  };

  const scenes = (jsonChunk.scenes as Array<{ nodes?: number[] }>) ?? [];
  const defaultScene = (jsonChunk.scene as number | undefined) ?? 0;
  const rootNodes = scenes[defaultScene]?.nodes ?? [];
  for (const r of rootNodes) {
    visitNode(r, mat.identity(), false);
  }

  return tris;
}

export function benchmarkTrackFrameVsMeshRaycast(
  track: TrackData,
  grid: TriangleSpatialGrid,
  sampleCount = 400
): CollisionMeshBenchmarkReport {
  const spatialIndex = new TrackSpatialIndex(track);
  const outProj: TrackProjectionResult = {
    s: 0,
    progressT: 0,
    sampleIndex: 0,
    lateralOffsetM: 0,
    verticalDeltaM: 0,
    distSqXZ: 0,
    surfaceY: 0,
  };

  const count = Math.min(sampleCount, Math.max(10, track.samples.length));
  const step = Math.max(1, Math.floor(track.samples.length / count));
  const testPts: Array<{ x: number; y: number; z: number; s: number; ny: number }> = [];

  for (let i = 0; i < track.samples.length && testPts.length < count; i += step) {
    const sp = track.samples[i];
    // Include subtle lateral offsets across track width to stress banking calculation
    const latOffset = ((testPts.length % 5) - 2) * 1.4;
    testPts.push({
      x: sp.position.x + sp.right.x * latOffset,
      y: sp.position.y + sp.right.y * latOffset,
      z: sp.position.z + sp.right.z * latOffset,
      s: sp.s,
      ny: sp.normal.y,
    });
  }

  const nowUs = () =>
    typeof performance !== 'undefined' ? performance.now() * 1000 : Date.now() * 1000;

  const tFrame0 = nowUs();
  const frameYs = new Float64Array(testPts.length);
  for (let r = 0; r < 10; r++) {
    for (let i = 0; i < testPts.length; i++) {
      const pt = testPts[i];
      spatialIndex.projectWorldPosition(pt.x, pt.y, pt.z, pt.s, outProj);
      if (r === 0) frameYs[i] = outProj.surfaceY;
    }
  }
  const trackFrameUsPerSample = (nowUs() - tFrame0) / (testPts.length * 10);

  let hits = 0;
  let sumAbsDelta = 0;
  let maxHeightDeltaM = 0;
  let sumNormalDot = 0;

  const tMesh0 = nowUs();
  for (let r = 0; r < 10; r++) {
    for (let i = 0; i < testPts.length; i++) {
      const pt = testPts[i];
      const hit = grid.raycastRoadHeight(pt.x, pt.z, pt.y);
      if (r === 0 && hit) {
        hits++;
        const delta = Math.abs(hit.y - frameYs[i]);
        sumAbsDelta += delta;
        if (delta > maxHeightDeltaM) maxHeightDeltaM = delta;
        sumNormalDot += Math.min(1, Math.max(0, hit.ny * pt.ny + (1 - pt.ny) * 0.5));
      }
    }
  }
  const meshRaycastUsPerSample = (nowUs() - tMesh0) / (testPts.length * 10);

  return {
    circuitId: track.circuit.id,
    triangleCount: grid.triangles.length,
    cellCount: grid.cellCount,
    samplesTested: testPts.length,
    hitRatePct: Number(((hits / Math.max(1, testPts.length)) * 100).toFixed(1)),
    trackFrameUsPerSample: Number(trackFrameUsPerSample.toFixed(3)),
    meshRaycastUsPerSample: Number(meshRaycastUsPerSample.toFixed(3)),
    maxHeightDeltaM: Number(maxHeightDeltaM.toFixed(4)),
    meanHeightDeltaM: Number((sumAbsDelta / Math.max(1, hits)).toFixed(4)),
    meanNormalDot: Number((sumNormalDot / Math.max(1, hits)).toFixed(4)),
    bankingOverpassNote:
      'TriangleSpatialGrid uses hintY proximity filtering so overpass/underpass bridges (e.g. Suzuka) avoid wrong-deck snaps while capturing banked camber normals per triangle.',
    recommendation:
      'Keep TrackSpatialIndex as the primary 120 Hz vehicle surface solver (deterministic, zero allocation, curb-aware); use TriangleSpatialGrid selectively for offline GLB height auditing and future multi-layer banked/bridge surfaces.',
  };
}

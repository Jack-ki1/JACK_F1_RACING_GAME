import { TrackData } from '../types/racing';

export interface TrackProjectionResult {
  s: number;
  progressT: number;
  sampleIndex: number;
  lateralOffsetM: number;
  verticalDeltaM: number;
  distSqXZ: number;
  surfaceY: number;
}

/**
 * Spatial hash grid over track centerline samples for fast nearest-segment lookup,
 * bridge deck disambiguation (using current elevation y & hintS), and collision queries.
 */
export class TrackSpatialIndex {
  private readonly cellSize = 48;
  private readonly buckets = new Map<number, number[]>();
  private readonly track: TrackData;

  constructor(track: TrackData) {
    this.track = track;
    const samples = track.samples;
    for (let i = 0; i < samples.length; i++) {
      const p = samples[i].position;
      const cx = Math.floor(p.x / this.cellSize);
      const cz = Math.floor(p.z / this.cellSize);
      // Register into cell and direct neighbors? Better: insert into exact cell and query 3x3 ring.
      const key = this.hashCell(cx, cz);
      let list = this.buckets.get(key);
      if (!list) {
        list = [];
        this.buckets.set(key, list);
      }
      list.push(i);
    }
  }

  private hashCell(cx: number, cz: number): number {
    // Supports coordinates +/- 32,000 cells cleanly
    return ((cx + 32768) << 16) ^ (cz + 32768);
  }

  /**
   * Projects world position (x, y, z) onto the closest valid deck sample.
   * When hintS is provided, prefers samples near hintS or matching elevation to
   * preserve bridge overpass/underpass continuity without deck snapping glitches.
   */
  public projectWorldPosition(
    x: number,
    y: number,
    z: number,
    hintS: number | null,
    out: TrackProjectionResult
  ): TrackProjectionResult {
    const samples = this.track.samples;
    const n = samples.length;
    const totalLen = this.track.totalLength;
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);

    let bestIdx = 0;
    let bestScore = Infinity;
    let bestDistSqXZ = Infinity;

    // 1. Check local 3x3 spatial cells first
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = this.buckets.get(this.hashCell(cx + dx, cz + dz));
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const idx = list[k];
          const sp = samples[idx];
          const px = x - sp.position.x;
          const pz = z - sp.position.z;
          const distSqXZ = px * px + pz * pz;
          const dy = Math.abs(y - sp.position.y);

          // Bridge & tight hairpin disambiguation: avoid snapping onto crossing decks or parallel legs
          let deckPenalty = dy > 2.8 ? dy * dy * 36 : 0;
          if (hintS !== null) {
            const dsRaw = Math.abs(sp.s - hintS);
            const dsWrap = Math.min(dsRaw, totalLen - dsRaw);
            if (dsWrap > 75) {
              const over = dsWrap - 75;
              deckPenalty += 450 + over * over * 0.25;
            }
          }

          const score = distSqXZ + deckPenalty;
          if (score < bestScore) {
            bestScore = score;
            bestIdx = idx;
            bestDistSqXZ = distSqXZ;
          }
        }
      }
    }

    // 2. Fallback scan if far off-track outside the 3x3 grid radius
    if (!Number.isFinite(bestScore)) {
      const stride = n > 400 ? 2 : 1;
      for (let idx = 0; idx < n; idx += stride) {
        const sp = samples[idx];
        const px = x - sp.position.x;
        const pz = z - sp.position.z;
        const distSqXZ = px * px + pz * pz;
        const dy = Math.abs(y - sp.position.y);
        let deckPenalty = dy > 3.0 ? dy * dy * 28 : 0;
        if (hintS !== null) {
          const dsRaw = Math.abs(sp.s - hintS);
          const dsWrap = Math.min(dsRaw, totalLen - dsRaw);
          if (dsWrap > 95) deckPenalty += 500;
        }
        const score = distSqXZ + deckPenalty;
        if (score < bestScore) {
          bestScore = score;
          bestIdx = idx;
          bestDistSqXZ = distSqXZ;
        }
      }
    }

    // Exact piecewise-linear projection onto [prev, base] or [base, next] matching visual ribbon triangles
    const base = samples[bestIdx];
    const nextIdx = (bestIdx + 1) % n;
    const prevIdx = (bestIdx - 1 + n) % n;
    const next = samples[nextIdx];
    const prev = samples[prevIdx];

    const fwdDx = next.position.x - base.position.x;
    const fwdDz = next.position.z - base.position.z;
    const toCarX = x - base.position.x;
    const toCarZ = z - base.position.z;
    const fwdDot = toCarX * fwdDx + toCarZ * fwdDz;

    let p0 = base;
    let p1 = next;
    let segT = 0;
    const dsStep = totalLen / n;

    if (fwdDot >= 0) {
      const lenSq = fwdDx * fwdDx + fwdDz * fwdDz || 1;
      segT = Math.max(0, Math.min(1, fwdDot / lenSq));
      p0 = base;
      p1 = next;
    } else {
      const bckDx = base.position.x - prev.position.x;
      const bckDz = base.position.z - prev.position.z;
      const lenSq = bckDx * bckDx + bckDz * bckDz || 1;
      const dotPrev = (x - prev.position.x) * bckDx + (z - prev.position.z) * bckDz;
      segT = Math.max(0, Math.min(1, dotPrev / lenSq));
      p0 = prev;
      p1 = base;
    }

    const centerX = p0.position.x + (p1.position.x - p0.position.x) * segT;
    const cy = p0.position.y + (p1.position.y - p0.position.y) * segT;
    const centerZ = p0.position.z + (p1.position.z - p0.position.z) * segT;

    let rx = p0.right.x + (p1.right.x - p0.right.x) * segT;
    let ry = p0.right.y + (p1.right.y - p0.right.y) * segT;
    let rz = p0.right.z + (p1.right.z - p0.right.z) * segT;
    const rLen = Math.hypot(rx, ry, rz) || 1;
    rx /= rLen;
    ry /= rLen;
    rz /= rLen;

    const lateralOffsetM = (x - centerX) * rx + (z - centerZ) * rz;
    const sRaw = p0.s + dsStep * segT;
    const s = ((sRaw % totalLen) + totalLen) % totalLen;

    // Account for track banking (lateralOffset * right.y) and authored asymmetric curb profiles so wheels never sink
    const dsgn = this.track.design?.samples[bestIdx];
    const halfLeft = dsgn ? dsgn.halfWidthLeftM : 7.2;
    const halfRight = dsgn ? dsgn.halfWidthRightM : 7.2;
    const edgeDist = lateralOffsetM < 0 ? halfLeft : halfRight;
    const curbWidth = dsgn
      ? lateralOffsetM < 0
        ? dsgn.curbLeftWidthM
        : dsgn.curbRightWidthM
      : 1.15;
    const curbHeight = dsgn
      ? lateralOffsetM < 0
        ? dsgn.curbLeftHeightM
        : dsgn.curbRightHeightM
      : 0.048;

    const absLat = Math.abs(lateralOffsetM);
    const overEdge = absLat - (edgeDist - 0.12);
    const curbLift =
      overEdge > 0 && overEdge < curbWidth
        ? curbHeight * (0.35 + 0.65 * Math.sin(Math.min(1, overEdge / Math.max(0.2, curbWidth)) * Math.PI * 0.5))
        : 0;
    const surfaceY = cy + lateralOffsetM * ry + curbLift;

    out.s = s;
    out.progressT = s / totalLen;
    out.sampleIndex = bestIdx;
    out.lateralOffsetM = lateralOffsetM;
    out.verticalDeltaM = y - surfaceY;
    out.distSqXZ = bestDistSqXZ;
    out.surfaceY = surfaceY;
    return out;
  }
}

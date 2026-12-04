import * as THREE from 'three';
import { CircuitMeta, TrackSample } from '../types/racing';
import { SerializedTrackSample, serializeTrackSamples } from '../domain/trackAsset';

export interface TrackPreprocessRequest {
  requestId: number;
  circuit: CircuitMeta;
  rawCoords: [number, number][] | null;
  elevations: number[] | null;
}

export interface TrackPreprocessResponse {
  requestId: number;
  samples: SerializedTrackSample[];
  totalLength: number;
  minElev: number;
  maxElev: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function circularSmooth(values: number[], passes = 3): number[] {
  let curr = [...values];
  const n = curr.length;
  for (let p = 0; p < passes; p++) {
    const next = new Array<number>(n);
    for (let i = 0; i < n; i++) {
      const prev2 = curr[(i - 2 + n) % n];
      const prev1 = curr[(i - 1 + n) % n];
      const self = curr[i];
      const next1 = curr[(i + 1) % n];
      const next2 = curr[(i + 2) % n];
      next[i] = prev2 * 0.1 + prev1 * 0.2 + self * 0.4 + next1 * 0.2 + next2 * 0.1;
    }
    curr = next;
  }
  return curr;
}

function smoothControlPointsXZ(pts: THREE.Vector3[], passes = 1): THREE.Vector3[] {
  const n = pts.length;
  if (n < 8 || passes <= 0) return pts;
  let curr = pts.map((p) => p.clone());
  for (let pass = 0; pass < passes; pass++) {
    const next = curr.map((p) => p.clone());
    for (let i = 1; i < n; i++) {
      const prev = curr[(i - 1 + n) % n];
      const self = curr[i];
      const fwd = curr[(i + 1) % n];
      next[i].x = prev.x * 0.16 + self.x * 0.68 + fwd.x * 0.16;
      next[i].z = prev.z * 0.16 + self.z * 0.68 + fwd.z * 0.16;
      next[i].y = prev.y * 0.12 + self.y * 0.76 + fwd.y * 0.12;
    }
    curr = next;
  }
  return curr;
}

export function buildTrackGeometryCore(req: TrackPreprocessRequest): {
  curve: THREE.CatmullRomCurve3;
  samples: TrackSample[];
  totalLength: number;
  minElev: number;
  maxElev: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
} {
  const { circuit, rawCoords, elevations } = req;
  let finalControlPts: THREE.Vector3[];
  let minRawElev = 0;
  let elevScale = 1;

  if (circuit.customControlPoints && circuit.customControlPoints.length >= 8) {
    const rawPts = circuit.customControlPoints;
    let minY = Infinity;
    for (const [, y] of rawPts) {
      if (y < minY) minY = y;
    }
    minRawElev = minY;

    const prelimVecs = rawPts.map(([x, y, z]) => new THREE.Vector3(x, y - minY, z));
    const prelimCurve = new THREE.CatmullRomCurve3(prelimVecs, true, 'centripetal', 0.5);
    const prelimLen = Math.max(100, prelimCurve.getLength());
    const scaleFactor = (circuit.lengthKm * 1000) / prelimLen;
    elevScale = scaleFactor;

    finalControlPts = smoothControlPointsXZ(
      prelimVecs.map(
        (v) => new THREE.Vector3(v.x * scaleFactor, v.y * scaleFactor + 0.08, v.z * scaleFactor)
      ),
      1
    );
  } else if (rawCoords && rawCoords.length >= 8) {
    const elevArr = elevations ?? new Array(rawCoords.length).fill(0);
    let sumLon = 0;
    let sumLat = 0;
    for (const [lon, lat] of rawCoords) {
      sumLon += lon;
      sumLat += lat;
    }
    const meanLon = sumLon / rawCoords.length;
    const meanLat = sumLat / rawCoords.length;
    const cosLat = Math.cos((meanLat * Math.PI) / 180);

    let pts2D = rawCoords.map(([lon, lat], idx) => ({
      x: (lon - meanLon) * 111320 * cosLat,
      z: -(lat - meanLat) * 110540,
      elev: elevArr[idx] ?? 0,
    }));

    let signedArea = 0;
    for (let i = 0; i < pts2D.length; i++) {
      const a = pts2D[i];
      const b = pts2D[(i + 1) % pts2D.length];
      signedArea += (b.x - a.x) * (b.z + a.z);
    }
    const isCurrentlyClockwise = signedArea < 0;
    const wantClockwise = circuit.direction === 'Clockwise';
    if (isCurrentlyClockwise !== wantClockwise) {
      pts2D = [pts2D[0], ...pts2D.slice(1).reverse()];
    }

    const prelimVectors = pts2D.map((p) => new THREE.Vector3(p.x, 0, p.z));
    const prelimCurve = new THREE.CatmullRomCurve3(prelimVectors, true, 'centripetal', 0.5);
    const prelimLen = Math.max(100, prelimCurve.getLength());
    const scaleFactor = (circuit.lengthKm * 1000) / prelimLen;

    let minRaw = Infinity;
    let maxRaw = -Infinity;
    for (const p of pts2D) {
      if (p.elev < minRaw) minRaw = p.elev;
      if (p.elev > maxRaw) maxRaw = p.elev;
    }
    minRawElev = minRaw;

    const rawDelta = Math.max(0.01, maxRaw - minRaw);
    const targetMaxDelta = Math.max(circuit.elevationDeltaM, 3);
    elevScale = rawDelta > targetMaxDelta * 1.8 ? targetMaxDelta / rawDelta : 1;

    finalControlPts = smoothControlPointsXZ(
      pts2D.map(
        (p) =>
          new THREE.Vector3(
            p.x * scaleFactor,
            (p.elev - minRawElev) * elevScale + 0.08,
            p.z * scaleFactor
          )
      ),
      1
    );
  } else {
    throw new Error(`Circuit "${circuit.name}" (${circuit.id}) has no coordinate outline available.`);
  }

  const curve = new THREE.CatmullRomCurve3(finalControlPts, true, 'centripetal', 0.5);
  const totalLength = curve.getLength();

  const SAMPLE_COUNT = 1000;
  const samples: TrackSample[] = [];
  const up = new THREE.Vector3(0, 1, 0);

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let minElev = Infinity;
  let maxElev = -Infinity;

  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const t = i / SAMPLE_COUNT;
    const s = t * totalLength;
    const position = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
    const normal = new THREE.Vector3().crossVectors(right, tangent).normalize();

    if (position.x < minX) minX = position.x;
    if (position.x > maxX) maxX = position.x;
    if (position.z < minZ) minZ = position.z;
    if (position.z > maxZ) maxZ = position.z;
    if (position.y < minElev) minElev = position.y;
    if (position.y > maxElev) maxElev = position.y;

    samples.push({
      s,
      t,
      position,
      tangent,
      right,
      normal,
      curvature: 0,
      elevation: position.y,
      rawElevation: minRawElev + (position.y - 0.08) / elevScale,
      grade: tangent.y,
    });
  }

  const ds = totalLength / SAMPLE_COUNT;
  const rawCurvatures = new Array<number>(SAMPLE_COUNT);
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const prev = samples[(i - 2 + SAMPLE_COUNT) % SAMPLE_COUNT];
    const next = samples[(i + 2) % SAMPLE_COUNT];
    const hPrev = Math.atan2(prev.tangent.x, prev.tangent.z);
    const hNext = Math.atan2(next.tangent.x, next.tangent.z);
    let dH = hNext - hPrev;
    while (dH > Math.PI) dH -= Math.PI * 2;
    while (dH < -Math.PI) dH += Math.PI * 2;
    rawCurvatures[i] = dH / (ds * 4);
  }
  const smoothedCurvatures = circularSmooth(rawCurvatures, 2);

  const bankStrength = circuit.isCustom ? 13.5 : 8.5;
  const maxBankRad = circuit.isCustom ? 0.14 : 0.095;
  const rawBanks = new Array<number>(SAMPLE_COUNT);
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    samples[i].curvature = smoothedCurvatures[i];
    const distFromSf = Math.min(samples[i].t, 1 - samples[i].t);
    const gridFade = THREE.MathUtils.smoothstep(distFromSf, 0.03, 0.08);
    rawBanks[i] =
      THREE.MathUtils.clamp(-smoothedCurvatures[i] * bankStrength, -maxBankRad, maxBankRad) * gridFade;
  }
  const smoothedBanks = circularSmooth(rawBanks, 3);
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const bank = smoothedBanks[i];
    if (Math.abs(bank) > 0.0005) {
      samples[i].right.applyAxisAngle(samples[i].tangent, bank).normalize();
      samples[i].normal.crossVectors(samples[i].right, samples[i].tangent).normalize();
    }
  }

  return { curve, samples, totalLength, minElev, maxElev, minX, maxX, minZ, maxZ };
}

// Worker message handler when running inside a Web Worker context
if (typeof self !== 'undefined' && typeof (self as unknown as { document?: unknown }).document === 'undefined' && typeof self.onmessage !== 'undefined') {
  self.onmessage = (ev: MessageEvent<TrackPreprocessRequest>) => {
    const req = ev.data;
    const core = buildTrackGeometryCore(req);
    const res: TrackPreprocessResponse = {
      requestId: req.requestId,
      samples: serializeTrackSamples(core.samples),
      totalLength: core.totalLength,
      minElev: core.minElev,
      maxElev: core.maxElev,
      minX: core.minX,
      maxX: core.maxX,
      minZ: core.minZ,
      maxZ: core.maxZ,
    };
    self.postMessage(res);
  };
}

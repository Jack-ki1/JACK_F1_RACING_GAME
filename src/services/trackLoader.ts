import * as THREE from 'three';
import { FALLBACK_CIRCUIT_COORDS } from '../data/fallbackOutlines';
import { CircuitMeta, TrackData, TrackSample } from '../types/racing';

const GEO_CACHE_PREFIX = 'gorace_geo_v1_';
const ELEV_CACHE_PREFIX = 'gorace_elev_v1_';

const memoryTrackCache = new Map<string, TrackData>();

function cleanClosedLoop(coords: [number, number][]): [number, number][] {
  if (coords.length < 4) return coords;
  const out: [number, number][] = [coords[0]];
  for (let i = 1; i < coords.length; i++) {
    const prev = out[out.length - 1];
    const curr = coords[i];
    const dx = curr[0] - prev[0];
    const dy = curr[1] - prev[1];
    if (dx * dx + dy * dy > 1e-11) {
      out.push(curr);
    }
  }
  if (out.length > 3) {
    const first = out[0];
    const last = out[out.length - 1];
    const dx = last[0] - first[0];
    const dy = last[1] - first[1];
    if (dx * dx + dy * dy < 1e-9) {
      out.pop();
    }
  }
  return out;
}

async function fetchCircuitCoords(circuit: CircuitMeta): Promise<[number, number][]> {
  // Monza boots instantaneously with full embedded GeoJSON
  if (circuit.id === 'it-1922' && FALLBACK_CIRCUIT_COORDS['it-1922']) {
    return cleanClosedLoop(FALLBACK_CIRCUIT_COORDS['it-1922']);
  }

  // Check localStorage cache first
  try {
    const cached = localStorage.getItem(`${GEO_CACHE_PREFIX}${circuit.id}`);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed) && parsed.length > 10) {
        return cleanClosedLoop(parsed);
      }
    }
  } catch {
    // ignore storage errors
  }

  // Fetch live from bacinger/f1-circuits if available
  if (circuit.bacingerId) {
    try {
      const url = `https://raw.githubusercontent.com/bacinger/f1-circuits/master/circuits/${circuit.bacingerId}.geojson`;
      const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
      if (res.ok) {
        const json = await res.json();
        const coords = json?.features?.[0]?.geometry?.coordinates;
        if (Array.isArray(coords) && coords.length > 12) {
          const simplified: [number, number][] = coords.map((c: number[]) => [c[0], c[1]]);
          try {
            localStorage.setItem(`${GEO_CACHE_PREFIX}${circuit.id}`, JSON.stringify(simplified));
          } catch {
            // ignore quota
          }
          return cleanClosedLoop(simplified);
        }
      }
    } catch {
      // Fallback below
    }
  }

  return cleanClosedLoop(FALLBACK_CIRCUIT_COORDS[circuit.id] ?? FALLBACK_CIRCUIT_COORDS['it-1922']);
}

function generateProceduralElevations(count: number, targetDeltaM: number): number[] {
  const out: number[] = [];
  const amp = Math.max(2, targetDeltaM) * 0.45;
  for (let i = 0; i < count; i++) {
    const t = (i / count) * Math.PI * 2;
    const h =
      Math.sin(t) * amp * 0.65 +
      Math.cos(t * 2 + 0.7) * amp * 0.3 +
      Math.sin(t * 3 - 0.4) * amp * 0.15;
    out.push(h + amp);
  }
  return out;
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

async function fetchElevations(
  circuit: CircuitMeta,
  coords: [number, number][]
): Promise<{ elevations: number[]; source: 'open-meteo' | 'cached' | 'procedural' }> {
  // Sample up to 64 points evenly around the loop for Open-Meteo query
  const maxSamples = Math.min(64, coords.length);
  const sampleIndices: number[] = [];
  for (let i = 0; i < maxSamples; i++) {
    sampleIndices.push(Math.floor((i / maxSamples) * coords.length));
  }

  let rawSampledElev: number[] | null = null;
  let source: 'open-meteo' | 'cached' | 'procedural' = 'procedural';

  try {
    const cached = localStorage.getItem(`${ELEV_CACHE_PREFIX}${circuit.id}`);
    if (cached) {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed) && parsed.length === maxSamples) {
        rawSampledElev = parsed;
        source = 'cached';
      }
    }
  } catch {
    // ignore
  }

  if (!rawSampledElev) {
    try {
      const lats = sampleIndices.map((idx) => coords[idx][1].toFixed(5)).join(',');
      const lons = sampleIndices.map((idx) => coords[idx][0].toFixed(5)).join(',');
      const url = `https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lons}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json?.elevation) && json.elevation.length === maxSamples) {
          rawSampledElev = json.elevation.map((v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0));
          source = 'open-meteo';
          try {
            localStorage.setItem(`${ELEV_CACHE_PREFIX}${circuit.id}`, JSON.stringify(rawSampledElev));
          } catch {
            // ignore quota
          }
        }
      }
    } catch {
      // Fallback below
    }
  }

  if (!rawSampledElev) {
    rawSampledElev = generateProceduralElevations(maxSamples, circuit.elevationDeltaM);
    source = 'procedural';
  }

  // Smooth DEM noise across the closed loop
  const smoothedSampled = circularSmooth(rawSampledElev, 3);

  // Interpolate smoothly back to every coordinate in coords
  const fullElev = new Array<number>(coords.length);
  for (let i = 0; i < coords.length; i++) {
    const f = (i / coords.length) * maxSamples;
    const i0 = Math.floor(f) % maxSamples;
    const i1 = (i0 + 1) % maxSamples;
    const alpha = f - Math.floor(f);
    fullElev[i] = smoothedSampled[i0] * (1 - alpha) + smoothedSampled[i1] * alpha;
  }

  return { elevations: circularSmooth(fullElev, 2), source };
}

function smoothControlPointsXZ(
  pts: THREE.Vector3[],
  passes = 1
): THREE.Vector3[] {
  const n = pts.length;
  if (n < 8 || passes <= 0) return pts;
  let curr = pts.map((p) => p.clone());
  for (let pass = 0; pass < passes; pass++) {
    const next = curr.map((p) => p.clone());
    // Keep index 0 (Start/Finish straight anchor) stable while smoothing track kinks
    for (let i = 1; i < n; i++) {
      const prev = curr[(i - 1 + n) % n];
      const self = curr[i];
      const fwd = curr[(i + 1) % n];
      // Preserve long straights cleanly, gently round sharp polygon corners
      next[i].x = prev.x * 0.16 + self.x * 0.68 + fwd.x * 0.16;
      next[i].z = prev.z * 0.16 + self.z * 0.68 + fwd.z * 0.16;
      next[i].y = prev.y * 0.12 + self.y * 0.76 + fwd.y * 0.12;
    }
    curr = next;
  }
  return curr;
}

export async function loadTrackData(circuit: CircuitMeta): Promise<TrackData> {
  if (memoryTrackCache.has(circuit.id)) {
    return memoryTrackCache.get(circuit.id)!;
  }

  let finalControlPts: THREE.Vector3[];
  let source: 'open-meteo' | 'cached' | 'procedural' = 'procedural';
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
  } else {
    const rawCoords = await fetchCircuitCoords(circuit);
    const elevResult = await fetchElevations(circuit, rawCoords);
    const elevations = elevResult.elevations;
    source = elevResult.source;

    // Project lon/lat to local metric X (east), Z (south)
    let sumLon = 0;
    let sumLat = 0;
    for (const [lon, lat] of rawCoords) {
      sumLon += lon;
      sumLat += lat;
    }
    const meanLon = sumLon / rawCoords.length;
    const meanLat = sumLat / rawCoords.length;
    const cosLat = Math.cos((meanLat * Math.PI) / 180);

    let pts2D: { x: number; z: number; elev: number }[] = rawCoords.map(([lon, lat], idx) => ({
      x: (lon - meanLon) * 111320 * cosLat,
      z: -(lat - meanLat) * 110540,
      elev: elevations[idx] ?? 0,
    }));

    // Verify track winding direction in (X=East, Z=South) looking from +Y down
    // Negative signed area => Clockwise; Positive => Counter-clockwise
    let signedArea = 0;
    for (let i = 0; i < pts2D.length; i++) {
      const a = pts2D[i];
      const b = pts2D[(i + 1) % pts2D.length];
      signedArea += (b.x - a.x) * (b.z + a.z);
    }
    const isCurrentlyClockwise = signedArea < 0;
    const wantClockwise = circuit.direction === 'Clockwise';
    if (isCurrentlyClockwise !== wantClockwise) {
      // Keep index 0 (start/finish) fixed and reverse the rest of the loop
      pts2D = [pts2D[0], ...pts2D.slice(1).reverse()];
    }

    // Measure preliminary arc length to scale accurately to circuit.lengthKm * 1000
    const prelimVectors = pts2D.map((p) => new THREE.Vector3(p.x, 0, p.z));
    const prelimCurve = new THREE.CatmullRomCurve3(prelimVectors, true, 'centripetal', 0.5);
    const prelimLen = Math.max(100, prelimCurve.getLength());
    const targetLenMeters = circuit.lengthKm * 1000;
    const scaleFactor = targetLenMeters / prelimLen;

    // Normalize elevation baseline to >= 0.08m above ground datum
    let minRaw = Infinity;
    let maxRaw = -Infinity;
    for (const p of pts2D) {
      if (p.elev < minRaw) minRaw = p.elev;
      if (p.elev > maxRaw) maxRaw = p.elev;
    }
    minRawElev = minRaw;

    // Clamp excessive DEM artifacts if raw delta vastly exceeds real track delta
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

  // First pass: positions & tangents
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

  // Second pass: signed horizontal curvature (dHeading / ds), circular-smoothed for clean corner entry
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

  // Third pass: subtle natural corner banking (fades cleanly to 0 across the Start/Finish straight)
  const bankStrength = circuit.isCustom ? 13.5 : 8.5;
  const maxBankRad = circuit.isCustom ? 0.14 : 0.095;
  const rawBanks = new Array<number>(SAMPLE_COUNT);
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    samples[i].curvature = smoothedCurvatures[i];
    const distFromSf = Math.min(samples[i].t, 1 - samples[i].t);
    const gridFade = THREE.MathUtils.smoothstep(distFromSf, 0.03, 0.08);
    // Negative curvature = turning right -> tilt inside edge downward (-bank around tangent)
    rawBanks[i] = THREE.MathUtils.clamp(-smoothedCurvatures[i] * bankStrength, -maxBankRad, maxBankRad) * gridFade;
  }
  const smoothedBanks = circularSmooth(rawBanks, 3);
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const bank = smoothedBanks[i];
    if (Math.abs(bank) > 0.0005) {
      samples[i].right.applyAxisAngle(samples[i].tangent, bank).normalize();
      samples[i].normal.crossVectors(samples[i].right, samples[i].tangent).normalize();
    }
  }

  const centerX = (minX + maxX) / 2;
  const centerZ = (minZ + maxZ) / 2;
  const radius = Math.max(maxX - minX, maxZ - minZ) * 0.5;

  const trackData: TrackData = {
    circuit,
    curve,
    samples,
    totalLength,
    minElevationM: minElev,
    maxElevationM: maxElev,
    elevationDeltaM: Math.round(maxElev - minElev),
    bounds: {
      minX,
      maxX,
      minZ,
      maxZ,
      centerX,
      centerZ,
      radius,
    },
    elevationSource: source,
  };

  memoryTrackCache.set(circuit.id, trackData);
  return trackData;
}

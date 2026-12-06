import * as THREE from 'three';
import { FALLBACK_CIRCUIT_COORDS } from '../data/fallbackOutlines';
import { CircuitMeta, TrackData, TrackSample, TrackSourceStatus } from '../types/racing';
import { derivePitLaneRange, deriveTrackDrsZones } from './TrackAssetSchema';
import { auditTrackDesign, validateTrackSamples } from './TrackValidator';
import { buildTrackDesignForCircuit } from '../data/trackDesigns';
import { buildTrackGeometryCore, TrackPreprocessResponse } from './TrackWorker';

const GEO_CACHE_PREFIX = 'gorace_geo_v1_';
const ELEV_CACHE_PREFIX = 'gorace_elev_v1_';

const memoryTrackCache = new Map<string, TrackData>();
const trackStatusMap = new Map<string, { status: TrackSourceStatus; detail: string }>();

export class TrackUnavailableError extends Error {
  public readonly circuitId: string;
  constructor(circuitId: string, message: string) {
    super(message);
    this.name = 'TrackUnavailableError';
    this.circuitId = circuitId;
  }
}

export function clearTrackCache(circuitId?: string): void {
  if (circuitId) {
    memoryTrackCache.delete(circuitId);
    trackStatusMap.delete(circuitId);
  } else {
    memoryTrackCache.clear();
    trackStatusMap.clear();
  }
}

export function getCircuitLoadStatus(circuitId: string): { status: TrackSourceStatus; detail: string } {
  return trackStatusMap.get(circuitId) ?? { status: 'cached', detail: 'Pending load' };
}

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

function safeGetLocalStorage(key: string): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetLocalStorage(key: string, val: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, val);
  } catch {
    // ignore quota errors
  }
}

async function fetchCircuitCoords(
  circuit: CircuitMeta
): Promise<{ coords: [number, number][]; status: TrackSourceStatus; detail: string }> {
  // Monza embedded outline loads offline instantly
  if (circuit.id === 'it-1922' && FALLBACK_CIRCUIT_COORDS['it-1922']) {
    return {
      coords: cleanClosedLoop(FALLBACK_CIRCUIT_COORDS['it-1922']),
      status: 'ready',
      detail: 'Embedded reference outline',
    };
  }

  // Check local cache first
  const cached = safeGetLocalStorage(`${GEO_CACHE_PREFIX}${circuit.id}`);
  if (cached) {
    try {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed) && parsed.length > 10) {
        return {
          coords: cleanClosedLoop(parsed),
          status: 'cached',
          detail: 'Loaded from local browser cache',
        };
      }
    } catch {
      // ignore corrupted cache
    }
  }

  // Fetch live from bacinger/f1-circuits if available
  if (circuit.bacingerId && typeof fetch === 'function') {
    try {
      const url = `https://raw.githubusercontent.com/bacinger/f1-circuits/master/circuits/${circuit.bacingerId}.geojson`;
      const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
      if (res.ok) {
        const json = await res.json();
        const coords = json?.features?.[0]?.geometry?.coordinates;
        if (Array.isArray(coords) && coords.length > 12) {
          const simplified: [number, number][] = coords.map((c: number[]) => [c[0], c[1]]);
          safeSetLocalStorage(`${GEO_CACHE_PREFIX}${circuit.id}`, JSON.stringify(simplified));
          return {
            coords: cleanClosedLoop(simplified),
            status: 'ready',
            detail: 'Live GeoJSON outline loaded',
          };
        }
      }
    } catch {
      // Fall through to embedded outline if available
    }
  }

  // Embedded outline for this EXACT circuit (never substitute a different circuit!)
  const embedded = FALLBACK_CIRCUIT_COORDS[circuit.id];
  if (embedded && embedded.length > 10) {
    return {
      coords: cleanClosedLoop(embedded),
      status: 'cached',
      detail: 'Loaded from offline circuit outline pack',
    };
  }

  trackStatusMap.set(circuit.id, {
    status: 'unavailable',
    detail: `Outline unavailable for ${circuit.name}`,
  });
  throw new TrackUnavailableError(
    circuit.id,
    `No GeoJSON, cached, or embedded outline exists for "${circuit.name}" (${circuit.id}).`
  );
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
  const maxSamples = Math.min(64, coords.length);
  const sampleIndices: number[] = [];
  for (let i = 0; i < maxSamples; i++) {
    sampleIndices.push(Math.floor((i / maxSamples) * coords.length));
  }

  let rawSampledElev: number[] | null = null;
  let source: 'open-meteo' | 'cached' | 'procedural' = 'procedural';

  const cached = safeGetLocalStorage(`${ELEV_CACHE_PREFIX}${circuit.id}`);
  if (cached) {
    try {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed) && parsed.length === maxSamples) {
        rawSampledElev = parsed;
        source = 'cached';
      }
    } catch {
      // ignore
    }
  }

  if (!rawSampledElev && typeof fetch === 'function') {
    try {
      const lats = sampleIndices.map((idx) => coords[idx][1].toFixed(5)).join(',');
      const lons = sampleIndices.map((idx) => coords[idx][0].toFixed(5)).join(',');
      const url = `https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lons}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json?.elevation) && json.elevation.length === maxSamples) {
          rawSampledElev = json.elevation.map((v: unknown) =>
            typeof v === 'number' && Number.isFinite(v) ? v : 0
          );
          source = 'open-meteo';
          safeSetLocalStorage(`${ELEV_CACHE_PREFIX}${circuit.id}`, JSON.stringify(rawSampledElev));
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

  const smoothedSampled = circularSmooth(rawSampledElev, 3);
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

let workerReqSeq = 1;

async function preprocessInWorkerIfAvailable(
  circuit: CircuitMeta,
  rawCoords: [number, number][] | null,
  elevations: number[] | null
): Promise<{
  curve: THREE.CatmullRomCurve3;
  samples: TrackSample[];
  totalLength: number;
  minElev: number;
  maxElev: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
} | null> {
  if (typeof Worker === 'undefined' || typeof window === 'undefined') {
    return null;
  }

  try {
    const worker = new Worker(new URL('./TrackWorker.ts', import.meta.url), {
      type: 'module',
    });
    const reqId = workerReqSeq++;
    const response = await new Promise<TrackPreprocessResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        worker.terminate();
        reject(new Error('TrackWorker timeout'));
      }, 4500);
      worker.onmessage = (ev: MessageEvent<TrackPreprocessResponse>) => {
        if (ev.data?.requestId === reqId) {
          clearTimeout(timer);
          worker.terminate();
          resolve(ev.data);
        }
      };
      worker.onerror = (err) => {
        clearTimeout(timer);
        worker.terminate();
        reject(err);
      };
      worker.postMessage({ requestId: reqId, circuit, rawCoords, elevations });
    });

    const samples: TrackSample[] = response.samples.map((sp) => ({
      s: sp.s,
      t: sp.t,
      position: new THREE.Vector3(sp.x, sp.y, sp.z),
      tangent: new THREE.Vector3(sp.tx, sp.ty, sp.tz),
      right: new THREE.Vector3(sp.rx, sp.ry, sp.rz),
      normal: new THREE.Vector3(sp.nx, sp.ny, sp.nz),
      curvature: sp.curvature,
      elevation: sp.elevation,
      rawElevation: sp.rawElevation,
      grade: sp.grade,
    }));

    // Reconstruct spline from every 10th sample for smooth visual queries
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < samples.length; i += 10) {
      pts.push(samples[i].position.clone());
    }
    const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal', 0.5);

    return {
      curve,
      samples,
      totalLength: response.totalLength,
      minElev: response.minElev,
      maxElev: response.maxElev,
      minX: response.minX,
      maxX: response.maxX,
      minZ: response.minZ,
      maxZ: response.maxZ,
    };
  } catch {
    return null;
  }
}

export async function loadValidatedTrack(circuit: CircuitMeta): Promise<TrackData> {
  if (memoryTrackCache.has(circuit.id)) {
    return memoryTrackCache.get(circuit.id)!;
  }

  let rawCoords: [number, number][] | null = null;
  let elevations: number[] | null = null;
  let elevSource: 'open-meteo' | 'cached' | 'procedural' = 'procedural';
  let sourceStatus: TrackSourceStatus = 'ready';
  let statusDetail = 'Ready';

  if (circuit.customControlPoints && circuit.customControlPoints.length >= 8) {
    sourceStatus = 'procedural';
    statusDetail = 'Procedural custom circuit geometry';
    elevSource = 'procedural';
  } else {
    const coordRes = await fetchCircuitCoords(circuit);
    rawCoords = coordRes.coords;
    const elevRes = await fetchElevations(circuit, rawCoords);
    elevations = elevRes.elevations;
    elevSource = elevRes.source;

    if (coordRes.status === 'ready' && elevSource === 'open-meteo') {
      sourceStatus = 'ready';
      statusDetail = 'Live GeoJSON + Copernicus elevation';
    } else if (coordRes.status === 'cached' || elevSource === 'cached') {
      sourceStatus = 'cached';
      statusDetail =
        elevSource === 'procedural'
          ? 'Offline circuit outline + procedural elevation fallback'
          : coordRes.detail;
    } else {
      sourceStatus = 'procedural';
      statusDetail = 'Embedded circuit outline + procedural elevation fallback';
    }
  }

  const workerResult = await preprocessInWorkerIfAvailable(circuit, rawCoords, elevations);
  const core =
    workerResult ?? buildTrackGeometryCore({ requestId: 0, circuit, rawCoords, elevations });

  const validation = validateTrackSamples(core.samples, core.totalLength, { seed: 2026 });
  const design = buildTrackDesignForCircuit(circuit, core.samples, core.totalLength);
  design.criticReport = auditTrackDesign(core.samples, core.totalLength, design);

  const drsZones = deriveTrackDrsZones(core.samples, core.totalLength);
  const derivedPit = derivePitLaneRange(core.totalLength);
  const pitStartNode = design.pitPath[0];
  const pitBoxNode = design.pitPath.find((node: { isBox?: boolean }) => Boolean(node.isBox));
  const pitEndNode = design.pitPath[design.pitPath.length - 1];
  const pitLaneRange =
    !design.isFallbackPit && pitStartNode && pitBoxNode && pitEndNode
      ? {
          entryS: pitStartNode.sRatio * core.totalLength,
          boxS: pitBoxNode.sRatio * core.totalLength,
          exitS: pitEndNode.sRatio * core.totalLength,
          speedLimitKmh: pitBoxNode.speedLimitKmh,
        }
      : derivedPit;

  const centerX = (core.minX + core.maxX) / 2;
  const centerZ = (core.minZ + core.maxZ) / 2;
  const radius = Math.max(core.maxX - core.minX, core.maxZ - core.minZ) * 0.5;

  trackStatusMap.set(circuit.id, { status: sourceStatus, detail: statusDetail });

  const trackData: TrackData = {
    circuit,
    curve: core.curve,
    samples: core.samples,
    totalLength: core.totalLength,
    minElevationM: core.minElev,
    maxElevationM: core.maxElev,
    elevationDeltaM: Math.round(core.maxElev - core.minElev),
    bounds: {
      minX: core.minX,
      maxX: core.maxX,
      minZ: core.minZ,
      maxZ: core.maxZ,
      centerX,
      centerZ,
      radius,
    },
    elevationSource: elevSource,
    sourceStatus,
    statusDetail,
    drsZones,
    pitLaneRange,
    validation,
    design,
  };

  memoryTrackCache.set(circuit.id, trackData);
  return trackData;
}

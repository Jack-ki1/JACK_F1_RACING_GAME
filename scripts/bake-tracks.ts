/**
 * Bakes GeoJSON centerlines (bacinger/f1-circuits + embedded offline fallback)
 * and Copernicus DEM elevations (Open-Meteo Elevation API) into
 * public/tracks/<circuitId>.json for offline instant track loading.
 *
 * Run: npx tsx scripts/bake-tracks.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { CIRCUITS } from '../src/data/circuits';
import { FALLBACK_CIRCUIT_COORDS } from '../src/data/fallbackOutlines';

interface BakedTrackFile {
  version: 1;
  circuitId: string;
  coordinates: [number, number][];
  elevations: number[];
  elevationSource: 'baked';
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

async function fetchCoordsForCircuit(
  circuitId: string,
  bacingerId: string
): Promise<{ coords: [number, number][]; coordSource: 'bacinger' | 'fallback' }> {
  const url = `https://raw.githubusercontent.com/bacinger/f1-circuits/master/circuits/${bacingerId}.geojson`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (res.ok) {
      const json = (await res.json()) as {
        features?: { geometry?: { coordinates?: number[][] } }[];
      };
      const raw = json?.features?.[0]?.geometry?.coordinates;
      if (Array.isArray(raw) && raw.length > 12) {
        const cleaned = cleanClosedLoop(
          raw.map((c) => [+Number(c[0]).toFixed(6), +Number(c[1]).toFixed(6)] as [number, number])
        );
        return { coords: cleaned, coordSource: 'bacinger' };
      }
    }
  } catch {
    // fall back to embedded outline below
  }

  const embedded = FALLBACK_CIRCUIT_COORDS[circuitId];
  if (!embedded || embedded.length < 10) {
    throw new Error(`No coordinates available for "${circuitId}"`);
  }
  return {
    coords: cleanClosedLoop(
      embedded.map(([lon, lat]) => [+lon.toFixed(6), +lat.toFixed(6)] as [number, number])
    ),
    coordSource: 'fallback',
  };
}

async function fetchElevationsForCoords(
  coords: [number, number][],
  targetDeltaM: number
): Promise<{ elevations: number[]; elevApiOk: boolean }> {
  const maxSamples = Math.min(64, coords.length);
  const sampleIndices: number[] = [];
  for (let i = 0; i < maxSamples; i++) {
    sampleIndices.push(Math.floor((i / maxSamples) * coords.length));
  }

  let rawSampledElev: number[] | null = null;
  let elevApiOk = false;

  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const lats = sampleIndices.map((idx) => coords[idx][1].toFixed(5)).join(',');
      const lons = sampleIndices.map((idx) => coords[idx][0].toFixed(5)).join(',');
      const url = `https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lons}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (res.ok) {
        const json = (await res.json()) as { elevation?: unknown[] };
        if (Array.isArray(json?.elevation) && json.elevation.length === maxSamples) {
          rawSampledElev = json.elevation.map((v) =>
            typeof v === 'number' && Number.isFinite(v) ? v : 0
          );
          elevApiOk = true;
          break;
        }
      } else if (res.status === 429) {
        await new Promise((r) => setTimeout(r, 2500 * (attempt + 1)));
      }
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }

  if (!rawSampledElev) {
    rawSampledElev = generateProceduralElevations(maxSamples, targetDeltaM);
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

  const smoothedFull = circularSmooth(fullElev, 2).map((e) => +e.toFixed(2));
  return { elevations: smoothedFull, elevApiOk };
}

async function main() {
  const outDir = path.join(process.cwd(), 'public/tracks');
  fs.mkdirSync(outDir, { recursive: true });

  const gpCircuits = CIRCUITS.filter((c) => Boolean(c.bacingerId));
  let totalBytes = 0;

  for (const circuit of gpCircuits) {
    const { coords, coordSource } = await fetchCoordsForCircuit(circuit.id, circuit.bacingerId!);
    const { elevations, elevApiOk } = await fetchElevationsForCoords(coords, circuit.elevationDeltaM);

    const payload: BakedTrackFile = {
      version: 1,
      circuitId: circuit.id,
      coordinates: coords,
      elevations,
      elevationSource: 'baked',
    };

    const filePath = path.join(outDir, `${circuit.id}.json`);
    const serialized = JSON.stringify(payload);
    fs.writeFileSync(filePath, serialized, 'utf8');
    totalBytes += Buffer.byteLength(serialized, 'utf8');
    console.log(
      `Baked ${circuit.id} (${circuit.name}): ${coords.length} pts, coord=${coordSource}, elev=${elevApiOk ? 'open-meteo' : 'procedural'}, ${(Buffer.byteLength(serialized, 'utf8') / 1024).toFixed(1)} KB`
    );

    // Gentle pacing to avoid rate limiting Open-Meteo
    await new Promise((r) => setTimeout(r, 420));
  }

  console.log(
    `\nBaked ${gpCircuits.length} tracks (${(totalBytes / 1024).toFixed(1)} KB total, limit <= 2048 KB).`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

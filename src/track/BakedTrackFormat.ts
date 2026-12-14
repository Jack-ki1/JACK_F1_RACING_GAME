import * as THREE from 'three';
import type { TrackData } from '../types/racing';
import type {
  CornerZoneSpec,
  PitLaneNode,
  TrackAnchorMarker,
  VenueArchetype,
} from './TrackDesign';

export const FLAGSHIP_CIRCUIT_IDS = ['be-1925', 'it-1922', 'gb-1948'] as const;
export type FlagshipCircuitId = (typeof FLAGSHIP_CIRCUIT_IDS)[number];

export function isFlagshipCircuitId(circuitId: string): circuitId is FlagshipCircuitId {
  return (FLAGSHIP_CIRCUIT_IDS as readonly string[]).includes(circuitId);
}

export function isGeneratedTrackRequested(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('generatedTrack') === '1';
  } catch {
    return false;
  }
}

export interface BakedCenterlineSample {
  s: number;
  x: number;
  y: number;
  z: number;
  curvature: number;
  halfWidthLeftM: number;
  halfWidthRightM: number;
  camberRad: number;
}

export interface RoadHeightAuditSample {
  s: number;
  x: number;
  z: number;
  expectedY: number;
}

export interface FlagshipTrackJson {
  version: number;
  circuitId: string;
  coordinates: [number, number][];
  elevations: number[];
  elevationSource: 'baked';
  totalLengthM: number;
  archetype: VenueArchetype;
  designHash: string;
  centerlineSamples: BakedCenterlineSample[];
  corners: CornerZoneSpec[];
  drsZones: Array<{ startS: number; endS: number; detectionS?: number; label?: string }>;
  sectorSplits: [number, number];
  pitPath: PitLaneNode[];
  anchors: TrackAnchorMarker[];
  roadHeightSamples200: RoadHeightAuditSample[];
}

export function buildRoadHeightAuditSamples(track: TrackData, count = 200): RoadHeightAuditSample[] {
  const out: RoadHeightAuditSample[] = [];
  const p = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const t = i / count;
    const s = t * track.totalLength;
    track.curve.getPointAt(t, p);
    out.push({
      s: Number(s.toFixed(3)),
      x: Number(p.x.toFixed(3)),
      z: Number(p.z.toFixed(3)),
      expectedY: Number(p.y.toFixed(3)),
    });
  }
  return out;
}

export interface RoadHeightAuditResult {
  checkedCount: number;
  missingHits: number;
  maxErrorM: number;
  passed: boolean;
}

/**
 * Raycasts vertical hits against the ASPHALT object/group in a baked scene
 * and fails if any sample deviates by > maxToleranceM (default 0.05 m = 5 cm).
 */
export function auditBakedRoadHeights(
  asphaltObject: THREE.Object3D,
  samples: readonly RoadHeightAuditSample[],
  maxToleranceM = 0.05
): RoadHeightAuditResult {
  asphaltObject.updateMatrixWorld(true);
  const raycaster = new THREE.Raycaster();
  const origin = new THREE.Vector3();
  const down = new THREE.Vector3(0, -1, 0);

  let missingHits = 0;
  let maxErrorM = 0;

  for (let i = 0; i < samples.length; i++) {
    const smp = samples[i];
    origin.set(smp.x, smp.expectedY + 25, smp.z);
    raycaster.set(origin, down);
    raycaster.near = 0.1;
    raycaster.far = 60;
    const hits = raycaster.intersectObject(asphaltObject, true);
    if (hits.length === 0) {
      missingHits++;
      continue;
    }
    // Closest to expectedY handles multi-level overpasses cleanly (Suzuka/bridges)
    let bestErr = Infinity;
    for (const h of hits) {
      const err = Math.abs(h.point.y - smp.expectedY);
      if (err < bestErr) bestErr = err;
    }
    if (bestErr > maxErrorM) {
      maxErrorM = bestErr;
    }
  }

  return {
    checkedCount: samples.length,
    missingHits,
    maxErrorM: Number(maxErrorM.toFixed(4)),
    passed: missingHits === 0 && maxErrorM <= maxToleranceM,
  };
}

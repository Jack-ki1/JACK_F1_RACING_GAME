import type * as THREE from 'three';
import type { CircuitMeta, TrackData, TrackSample, TrackZone } from '../types/racing';
import type { CornerZoneSpec, PitLaneNode, TrackAnchorMarker, TrackDesignData, VenueArchetype } from './TrackDesign';
import { ensureTrackDesign } from './TrackDesign';

/**
 * Layer A: Authoritative circuit geometry (simulation source of truth).
 * Visual and environmental upgrades (Layers B & C) may read from this contract
 * but must NEVER mutate coordinates, widths, elevation, banking, or boundaries.
 */
export interface AuthoritativeCircuitLayer {
  readonly layer: 'A';
  readonly circuitId: string;
  readonly circuit: Readonly<CircuitMeta>;
  readonly venueArchetype: VenueArchetype;
  readonly designSource: TrackDesignData['source'];
  readonly totalLengthM: number;
  readonly minElevationM: number;
  readonly maxElevationM: number;
  readonly elevationDeltaM: number;
  readonly bounds: Readonly<TrackData['bounds']>;
  readonly sectorSplitsT: readonly [number, number];
  readonly pitSide: -1 | 1;
  readonly sampleCount: number;
  readonly samples: readonly TrackSample[];
  readonly corners: readonly CornerZoneSpec[];
  readonly pitPath: readonly PitLaneNode[];
  readonly pitLaneRange?: Readonly<NonNullable<TrackData['pitLaneRange']>>;
  readonly drsZones: readonly TrackZone[];
  readonly anchors: readonly TrackAnchorMarker[];
  readonly authoritativeHash: string;
}

/**
 * Scene-graph handle exposing the explicit three-layer separation for a built circuit:
 * - authoritative (Layer A): immutable simulation & geometry contract
 * - visualGroup (Layer B): asphalt, kerbs, runoff, barriers, markings, drainage, tunnels
 * - environmentGroup (Layer C): terrain, water, bridges, skyline, foliage, grandstands, landmarks
 * - debugGroup: optional Layer A validation/debug overlay
 */
export interface CircuitSceneLayers {
  readonly authoritative: AuthoritativeCircuitLayer;
  readonly visualGroup: THREE.Group;
  readonly environmentGroup: THREE.Group;
  readonly debugGroup: THREE.Group;
}

export const CIRCUIT_LAYER_NAMES = {
  authoritativeDebug: 'layerA:debug_overlay',
  visual: 'layerB:visual_circuit',
  environment: 'layerC:environmental_world',
} as const;

/**
 * Computes a deterministic FNV-1a fingerprint of the authoritative Layer A track
 * geometry so automated checks can prove Layer B/C visual edits never alter physics geometry.
 */
export function computeAuthoritativeCircuitHash(track: TrackData, design: TrackDesignData): string {
  let h = 0x811c9dc5;
  const mixInt = (v: number) => {
    h ^= v | 0;
    h = Math.imul(h, 0x01000193);
  };
  const mixStr = (s: string) => {
    for (let i = 0; i < s.length; i++) {
      mixInt(s.charCodeAt(i));
    }
  };

  mixStr(track.circuit.id);
  mixStr(design.designHash);
  mixInt(Math.round(track.totalLength * 100));
  mixInt(Math.round(track.minElevationM * 100));
  mixInt(Math.round(track.maxElevationM * 100));
  mixInt(track.samples.length);
  mixInt(Math.round(design.sectorSplitsT[0] * 10000));
  mixInt(Math.round(design.sectorSplitsT[1] * 10000));

  const stride = Math.max(1, Math.floor(track.samples.length / 64));
  for (let i = 0; i < track.samples.length; i += stride) {
    const sp = track.samples[i];
    const ds = design.samples[i];
    mixInt(Math.round(sp.position.x * 100));
    mixInt(Math.round(sp.position.y * 100));
    mixInt(Math.round(sp.position.z * 100));
    mixInt(Math.round(sp.curvature * 10000));
    if (ds) {
      mixInt(Math.round(ds.halfWidthLeftM * 100));
      mixInt(Math.round(ds.halfWidthRightM * 100));
      mixInt(Math.round(ds.camberRad * 10000));
      mixInt(Math.round(ds.racingLineLatM * 100));
    }
  }

  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * Extracts a read-only Layer A snapshot from validated `TrackData` without copying
 * or modifying the underlying runtime arrays used by the 120 Hz physics engine.
 */
export function extractAuthoritativeCircuitLayer(track: TrackData): AuthoritativeCircuitLayer {
  const design = ensureTrackDesign(track);
  return {
    layer: 'A',
    circuitId: track.circuit.id,
    circuit: track.circuit,
    venueArchetype: design.venueType,
    designSource: design.source,
    totalLengthM: track.totalLength,
    minElevationM: track.minElevationM,
    maxElevationM: track.maxElevationM,
    elevationDeltaM: track.elevationDeltaM,
    bounds: track.bounds,
    sectorSplitsT: design.sectorSplitsT,
    pitSide: design.pitSide,
    sampleCount: track.samples.length,
    samples: track.samples,
    corners: design.corners,
    pitPath: design.pitPath,
    pitLaneRange: track.pitLaneRange,
    drsZones: track.drsZones ?? [],
    anchors: design.anchors,
    authoritativeHash: computeAuthoritativeCircuitHash(track, design),
  };
}

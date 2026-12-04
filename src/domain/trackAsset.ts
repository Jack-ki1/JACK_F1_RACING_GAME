import { CircuitMeta, TrackSample, TrackSourceStatus, TrackValidationReport, TrackZone } from '../types/racing';

export const TRACK_ASSET_SCHEMA_VERSION = 2;

export interface SerializedTrackSample {
  s: number;
  t: number;
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  rx: number;
  ry: number;
  rz: number;
  nx: number;
  ny: number;
  nz: number;
  curvature: number;
  elevation: number;
  rawElevation: number;
  grade: number;
}

export interface TrackAssetDocument {
  schemaVersion: number;
  circuitId: string;
  circuit: CircuitMeta;
  totalLength: number;
  minElevationM: number;
  maxElevationM: number;
  elevationDeltaM: number;
  elevationSource: 'open-meteo' | 'cached' | 'procedural';
  sourceStatus: TrackSourceStatus;
  statusDetail: string;
  drsZones: TrackZone[];
  pitLaneRange: { entryS: number; boxS: number; exitS: number; speedLimitKmh: number };
  samples: SerializedTrackSample[];
  validation: TrackValidationReport;
}

export function serializeTrackSamples(samples: TrackSample[]): SerializedTrackSample[] {
  return samples.map((sp) => ({
    s: sp.s,
    t: sp.t,
    x: sp.position.x,
    y: sp.position.y,
    z: sp.position.z,
    tx: sp.tangent.x,
    ty: sp.tangent.y,
    tz: sp.tangent.z,
    rx: sp.right.x,
    ry: sp.right.y,
    rz: sp.right.z,
    nx: sp.normal.x,
    ny: sp.normal.y,
    nz: sp.normal.z,
    curvature: sp.curvature,
    elevation: sp.elevation,
    rawElevation: sp.rawElevation,
    grade: sp.grade,
  }));
}

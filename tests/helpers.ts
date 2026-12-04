import * as THREE from 'three';
import { derivePitLaneRange, deriveTrackDrsZones } from '../src/track/TrackAssetSchema';
import { TrackSpatialIndex } from '../src/track/TrackSpatialIndex';
import { CircuitMeta, TrackData, TrackSample } from '../src/types/racing';

export function buildCircularTrackData(radiusM = 400, sampleCount = 360): {
  track: TrackData;
  spatialIndex: TrackSpatialIndex;
} {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.sin(a) * radiusM, 0, Math.cos(a) * radiusM));
  }
  const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal', 0.5);
  const totalLength = 2 * Math.PI * radiusM;
  const samples: TrackSample[] = [];
  const curv = 1 / radiusM;

  for (let i = 0; i < sampleCount; i++) {
    const t = i / sampleCount;
    const a = t * Math.PI * 2;
    const x = Math.sin(a) * radiusM;
    const z = Math.cos(a) * radiusM;
    const tx = Math.cos(a);
    const tz = -Math.sin(a);
    // right = tangent x up(0,1,0) => (-tz, 0, tx) = (sin(a), 0, cos(a))
    const rx = Math.sin(a);
    const rz = Math.cos(a);

    samples.push({
      s: t * totalLength,
      t,
      position: new THREE.Vector3(x, 0, z),
      tangent: new THREE.Vector3(tx, 0, tz).normalize(),
      right: new THREE.Vector3(rx, 0, rz).normalize(),
      normal: new THREE.Vector3(0, 1, 0),
      curvature: curv,
      elevation: 0,
      rawElevation: 0,
      grade: 0,
    });
  }

  const circuit: CircuitMeta = {
    id: 'test-oval',
    name: 'Test Oval',
    gpName: 'Test Grand Prix',
    country: 'Test',
    city: 'Testville',
    lengthKm: totalLength / 1000,
    direction: 'Clockwise',
    elevationDeltaM: 0,
    seasons: [2026],
    seasonsLabel: '2026',
    centerLonLat: [9.28, 45.62],
  };

  const track: TrackData = {
    circuit,
    curve,
    samples,
    totalLength,
    minElevationM: 0,
    maxElevationM: 0,
    elevationDeltaM: 0,
    bounds: {
      minX: -radiusM,
      maxX: radiusM,
      minZ: -radiusM,
      maxZ: radiusM,
      centerX: 0,
      centerZ: 0,
      radius: radiusM,
    },
    elevationSource: 'procedural',
    sourceStatus: 'ready',
    drsZones: [
      {
        startS: totalLength * 0.05,
        endS: totalLength * 0.3,
        detectionS: totalLength * 0.01,
        label: 'Main DRS',
      },
    ],
    pitLaneRange: derivePitLaneRange(totalLength),
  };

  void deriveTrackDrsZones;
  return { track, spatialIndex: new TrackSpatialIndex(track) };
}

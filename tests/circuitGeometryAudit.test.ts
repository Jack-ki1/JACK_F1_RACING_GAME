import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CIRCUITS } from '../src/data/circuits';
import { loadValidatedTrack } from '../src/track/TrackLoader';

const AUDIT_JSON_PATH = path.join(process.cwd(), 'docs', 'circuit-geometry-audit.json');
const AUDIT_MD_PATH = path.join(process.cwd(), 'docs', 'circuit-geometry-audit.md');

const EXPECTED_IDS = [
  'au-1953', 'es-1991', 'ca-1978', 'hu-1986', 'it-1953', 'br-1940', 'mc-1929', 'it-1922',
  'at-1969', 'gb-1948', 'be-1925', 'jp-1962', 'bh-2002', 'cn-2004', 'sg-2008', 'ae-2009',
  'us-2012', 'mx-1962', 'az-2016', 'sa-2021', 'qa-2004', 'nl-1948', 'us-2022', 'us-2023',
  'es-2026', 'lc-rise', 'us-watkins', 'de-norisring', 'us-roadamerica', 'es-valencia',
  'fr-lemans82', 'gb-goodwood',
];

const REQUIRED_INSPECTION_KEYS = [
  'centreline',
  'roadWidth',
  'cornerRadii',
  'cornerDirection',
  'elevation',
  'banking',
  'roadEdge',
  'kerbGeometry',
  'runoffAreas',
  'pitLanes',
  'overpasses',
  'tunnels',
  'tracksideStructures',
];

test('Section 5 geometry audit JSON covers all 32 target circuits and all 13 inspection items', () => {
  assert.ok(fs.existsSync(AUDIT_JSON_PATH), 'Missing docs/circuit-geometry-audit.json');
  const audit = JSON.parse(fs.readFileSync(AUDIT_JSON_PATH, 'utf8'));

  assert.equal(audit.summary.totalCircuits, 32);
  assert.equal(audit.circuits.length, 32);
  assert.equal(audit.summary.customCircuitsExcluded.length, 5);

  const auditedIds = audit.circuits.map((c: { id: string }) => c.id);
  assert.deepEqual(new Set(auditedIds), new Set(EXPECTED_IDS));

  for (const entry of audit.circuits) {
    assert.ok(entry.versionValidation, `${entry.id}: missing versionValidation`);
    assert.ok(entry.spatialAlignment, `${entry.id}: missing spatialAlignment`);
    assert.ok(entry.inspection13, `${entry.id}: missing inspection13`);
    for (const key of REQUIRED_INSPECTION_KEYS) {
      assert.ok(key in entry.inspection13, `${entry.id}: missing inspection13.${key}`);
    }
    assert.ok(['P0', 'P1', 'P2', 'P3'].includes(entry.severity), `${entry.id}: invalid severity`);
  }
});

test('Section 5 geometry audit Markdown documents all 32 circuits, 5.1, 5.2, and all 13 items', () => {
  assert.ok(fs.existsSync(AUDIT_MD_PATH), 'Missing docs/circuit-geometry-audit.md');
  const md = fs.readFileSync(AUDIT_MD_PATH, 'utf8');

  assert.match(md, /Section 5\.1/);
  assert.match(md, /Section 5\.2/);
  assert.match(md, /Forward Transform/);
  assert.match(md, /Inverse Transform/);
  assert.match(md, /1\. Centreline/);
  assert.match(md, /13\. Struct/);

  for (const id of EXPECTED_IDS) {
    assert.ok(md.includes(`### \`${id}\``), `Missing individual error card for ${id}`);
  }
});

test('Section 5 spatial alignment and runtime geometry match live TrackLoader output', async () => {
  const audit = JSON.parse(fs.readFileSync(AUDIT_JSON_PATH, 'utf8'));
  const spotCheckIds = ['at-1969', 'mc-1929', 'sg-2008', 'jp-1962', 'sa-2021', 'az-2016', 'gb-goodwood', 'es-valencia'];

  for (const id of spotCheckIds) {
    const entry = audit.circuits.find((c: { id: string }) => c.id === id);
    const meta = CIRCUITS.find((c) => c.id === id);
    assert.ok(entry && meta, `Missing meta or audit entry for ${id}`);

    const track = await loadValidatedTrack(meta);
    assert.equal(
      Number((track.totalLength / 1000).toFixed(3)),
      entry.inspection13.centreline.runtimeLengthKm,
      `${id}: runtime length drift vs audit snapshot`
    );
    assert.equal(
      Number((track.maxElevationM - track.minElevationM).toFixed(1)),
      entry.inspection13.elevation.runtimeDeltaM,
      `${id}: runtime elevation delta drift vs audit snapshot`
    );

    // Verify inverse transform recovers valid WGS84 lon/lat within circuit bounds
    const sa = entry.spatialAlignment;
    const raw = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'public', 'tracks', `${id}.json`), 'utf8'));
    const lons = raw.coordinates.map((p: [number, number]) => p[0]);
    const lats = raw.coordinates.map((p: [number, number]) => p[1]);
    const minLon = Math.min(...lons);
    const maxLon = Math.max(...lons);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);

    const p0 = track.samples[0].position;
    const invLon = sa.meanLonLat[0] + p0.x / (111320 * sa.cosLat * sa.scaleFactor);
    const invLat = sa.meanLonLat[1] - p0.z / (110540 * sa.scaleFactor);
    assert.ok(
      invLon >= minLon - 0.005 && invLon <= maxLon + 0.005,
      `${id}: inverse lon ${invLon} outside bbox [${minLon}, ${maxLon}]`
    );
    assert.ok(
      invLat >= minLat - 0.005 && invLat <= maxLat + 0.005,
      `${id}: inverse lat ${invLat} outside bbox [${minLat}, ${maxLat}]`
    );
  }
});

test('Section 5 locks down confirmed systemic geometry defect baseline accurately', () => {
  const audit = JSON.parse(fs.readFileSync(AUDIT_JSON_PATH, 'utf8'));
  const sf = audit.summary.systemicFindings;

  assert.equal(sf.derivedCurvatureSignInvertedCount, 18);
  assert.deepEqual(new Set(sf.rawWindingReversedIds), new Set(['sg-2008', 'es-valencia']));
  assert.deepEqual(new Set(sf.wrongSplineScaleIds), new Set(['es-valencia', 'gb-goodwood']));
  assert.deepEqual(new Set(sf.overlappingCarriagewayIds), new Set(['az-2016']));
  assert.equal(sf.bridgeMaskFalsePositiveCount, 8);
  assert.equal(sf.bankingMismatchCount, 32);
});

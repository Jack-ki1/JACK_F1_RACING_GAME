import assert from 'node:assert/strict';
import test from 'node:test';
import { CIRCUITS } from '../src/data/circuits';
import { buildTrackDesignForCircuit } from '../src/data/trackDesigns';
import { DEFAULT_RACE_CONFIG } from '../src/persistence/schema';
import { RaceControl } from '../src/simulation/RaceControl';
import { createVehicleState } from '../src/simulation/VehicleModel';
import {
  evaluateWheelCornerSurface,
  resolvePitCorridorEnvelope,
  WheelCornerSampleResult,
} from '../src/simulation/WheelContact';
import { ensureTrackDesign, getDesignSampleAtS } from '../src/track/TrackDesign';
import { auditTrackDesign } from '../src/track/TrackValidator';
import { buildCircularTrackData } from './helpers';

const AUTHORED_CIRCUIT_IDS = [
  'be-1925',
  'mc-1929',
  'it-1922',
  'gb-1948',
  'jp-1962',
  'br-1940',
  'nl-1948',
  'at-1969',
  'us-2012',
  'sg-2008',
  'bh-2002',
  'az-2016',
  'ca-1978',
  'ae-2009',
] as const;

test('evaluateWheelCornerSurface differentiates left/right wheels straddling an apex curb', () => {
  const { track } = buildCircularTrackData(600, 360);
  track.design = ensureTrackDesign(track);
  const s = 0;
  const ds = getDesignSampleAtS(track, s)!;
  ds.halfWidthRightM = 7.2;
  ds.curbRightType = 'positive_apex';
  ds.curbRightWidthM = 1.4;
  ds.curbRightHeightM = 0.055;

  const flOut: WheelCornerSampleResult = { surface: 'asphalt', curbLiftM: 0, inPitCorridor: false };
  const frOut: WheelCornerSampleResult = { surface: 'asphalt', curbLiftM: 0, inPitCorridor: false };

  // Car centered at +6.9m near right edge: FL (-0.82m) sits on track (~6.08m), FR (+0.82m) rides on right curb (~7.72m)
  evaluateWheelCornerSurface({
    track,
    carS: s,
    carLateralOffsetM: 6.9,
    headingErrRad: 0,
    localOffsetForwardM: 1.75,
    localOffsetRightM: -0.82,
    weather: 'Dry',
    curvature: 0.002,
    out: flOut,
  });

  evaluateWheelCornerSurface({
    track,
    carS: s,
    carLateralOffsetM: 6.9,
    headingErrRad: 0,
    localOffsetForwardM: 1.75,
    localOffsetRightM: 0.82,
    weather: 'Dry',
    curvature: 0.002,
    out: frOut,
  });

  assert.ok(
    flOut.surface === 'asphalt' || flOut.surface === 'rubber' || flOut.surface === 'groove',
    `Expected FL on track asphalt/rubber/groove, got ${flOut.surface}`
  );
  assert.equal(flOut.curbLiftM, 0);
  assert.equal(frOut.surface, 'curb');
  assert.ok(frOut.curbLiftM > 0.02, `Expected FR curb lift > 0.02m, got ${frOut.curbLiftM}`);
});

test('Physical pit corridor envelope suppresses track-limit penalties and triggers pit box service', () => {
  const spaMeta = CIRCUITS.find((c) => c.id === 'be-1925')!;
  const { track } = buildCircularTrackData(1100, 360);
  track.design = buildTrackDesignForCircuit(spaMeta, track.samples, track.totalLength);

  const boxNode = track.design.pitPath.find((n) => n.isBox) ?? track.design.pitPath[Math.floor(track.design.pitPath.length / 2)];
  const boxS = boxNode.sRatio * track.totalLength;
  const env = resolvePitCorridorEnvelope(track.design, boxS, track.totalLength, boxNode.lateralOffsetM);

  assert.equal(env.inPitWindow, true);
  assert.equal(env.isInsidePitCorridor, true);
  assert.equal(env.isAtPitBox, true);
  assert.ok(env.pitOuterBarrierOffsetM > Math.abs(boxNode.lateralOffsetM));

  // Verify RaceControl engages inPitLane cleanly without firing track-limit warnings inside pit corridor
  const rc = new RaceControl(DEFAULT_RACE_CONFIG, 80);
  rc.state.raceStarted = true;
  const player = createVehicleState({
    id: 'player',
    name: 'Player',
    color: '#ef4444',
    isPlayer: true,
    eraId: '2026',
    compound: 'Soft',
    track,
    startS: boxS,
    startLateralOffsetM: boxNode.lateralOffsetM,
  });
  player.forwardSpeedMs = 5;
  player.lapNumber = 1;

  const step1 = rc.step({
    dt: 1 / 120,
    simTimeMs: 10000,
    player,
    allCars: [player],
    playerThrottle: 0,
    track,
    collisions: [],
    mode: 'grandprix',
  });

  assert.equal(step1.pitEntered, true);
  assert.equal(player.inPitLane, true);
  assert.equal(player.pitting, true);
  assert.equal(player.pitTimerSec, 2.4);
  assert.equal(rc.state.trackLimitWarnings, 0);
});

test('All 14 authored GP circuits pass TrackValidator critic audit with score >= 70 while au-1953 uses fallback detection', () => {
  for (const id of AUTHORED_CIRCUIT_IDS) {
    const meta = CIRCUITS.find((c) => c.id === id);
    assert.ok(meta, `Expected circuit ${id} in CIRCUITS`);
    const { track } = buildCircularTrackData(860, 360);
    const design = buildTrackDesignForCircuit(meta, track.samples, track.totalLength);
    const audit = auditTrackDesign(track.samples, track.totalLength, design);

    assert.equal(design.source, 'authored', `${id} must be authored`);
    assert.equal(design.isFallbackPit, false, `${id} must have authored pit lane`);
    assert.ok(design.corners.length >= 4, `${id} expected >= 4 corners`);
    assert.ok(design.anchors.some((a) => a.type === 'landmark'), `${id} expected venue landmark anchor`);
    assert.ok(audit.score >= 70, `Expected ${id} critic score >= 70, got ${audit.score}: ${JSON.stringify(audit.checks)}`);
  }

  // Fallback circuit retains derived provenance
  const melb = CIRCUITS.find((c) => c.id === 'au-1953')!;
  const { track: melbTrack } = buildCircularTrackData(840, 240);
  // Inject localized corner curvature spikes to verify fallback corner detection
  for (let i = 30; i < 48; i++) melbTrack.samples[i].curvature = 0.012;
  for (let i = 120; i < 138; i++) melbTrack.samples[i].curvature = -0.014;
  const melbDesign = buildTrackDesignForCircuit(melb, melbTrack.samples, melbTrack.totalLength);
  assert.equal(melbDesign.source, 'derived-curvature');
  assert.equal(melbDesign.isFallbackPit, true);
  assert.ok(melbDesign.corners.length >= 2, 'Expected curvature fallback detector to extract corners');
});

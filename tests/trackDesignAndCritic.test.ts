import assert from 'node:assert/strict';
import test from 'node:test';
import { CIRCUITS } from '../src/data/circuits';
import { buildTrackDesignForCircuit } from '../src/data/trackDesigns';
import { resolveRaceSignals } from '../src/domain/raceSignals';
import { classifyWheelSurface } from '../src/simulation/WheelContact';
import { ensureTrackDesign, getDesignSampleAtS } from '../src/track/TrackDesign';
import { auditTrackDesign } from '../src/track/TrackValidator';
import { buildCircularTrackData } from './helpers';

test('Showcase circuits (be-1925 Spa and mc-1929 Monaco) build authored TrackDesign with passing Critic audit', () => {
  const spaMeta = CIRCUITS.find((c) => c.id === 'be-1925');
  const monacoMeta = CIRCUITS.find((c) => c.id === 'mc-1929');
  assert.ok(spaMeta, 'Expected Spa circuit metadata');
  assert.ok(monacoMeta, 'Expected Monaco circuit metadata');

  for (const meta of [spaMeta, monacoMeta]) {
    const { track } = buildCircularTrackData(meta.id === 'be-1925' ? 1100 : 530, 360);
    const design = buildTrackDesignForCircuit(meta, track.samples, track.totalLength);
    const critic = auditTrackDesign(track.samples, track.totalLength, design);

    assert.equal(design.source, 'authored');
    assert.equal(design.isFallbackPit, false);
    assert.ok(design.corners.length >= 6, `Expected authored corners for ${meta.id}`);
    assert.ok(design.pitPath.length >= 4, `Expected authored pit path for ${meta.id}`);
    assert.ok(design.anchors.length >= 3, `Expected authored anchors for ${meta.id}`);
    assert.equal(design.samples.length, track.samples.length);
    assert.ok(critic.score >= 70, `Expected high critic score for ${meta.id}, got ${critic.score}`);
    assert.equal(critic.source, 'authored');
    assert.equal(critic.isFallbackPit, false);
  }
});

test('Derived circuit TrackDesign marks isFallbackPit=true and preserves deterministic provenance', () => {
  const melb = CIRCUITS.find((c) => c.id === 'au-1953')!;
  const { track } = buildCircularTrackData(840, 240);
  const design = buildTrackDesignForCircuit(melb, track.samples, track.totalLength);
  const critic = auditTrackDesign(track.samples, track.totalLength, design);

  assert.equal(design.source, 'derived-curvature');
  assert.equal(design.isFallbackPit, true);
  assert.ok(design.designHash.length > 0);
  assert.equal(critic.isFallbackPit, true);
  assert.equal(critic.source, 'derived-curvature');
  assert.ok(critic.checks.length >= 4);
});

test('classifyWheelSurface honors per-sample TrackDesign curb and runoff overrides cleanly', () => {
  const { track } = buildCircularTrackData(500, 180);
  track.design = ensureTrackDesign(track);
  const sample = getDesignSampleAtS(track, 0)!;
  sample.halfWidthLeftM = 8.4;
  sample.halfWidthRightM = 6.2;
  sample.curbRightType = 'none';
  sample.runoffRightType = 'street_apron';

  // At +6.8m on right with halfWidthRightM=6.2 & curbRightType='none', surface must jump cleanly into runoff ('runoff')
  const rightSurface = classifyWheelSurface(6.8, 'Dry', 0, 0, sample);
  assert.equal(rightSurface, 'runoff');

  // At -8.0m on left with halfWidthLeftM=8.4, car is still safely inside legal track asphalt/rubber/groove
  const leftSurface = classifyWheelSurface(-8.0, 'Dry', 0, 0, sample);
  assert.ok(leftSurface === 'asphalt' || leftSurface === 'rubber' || leftSurface === 'groove');
});

test('resolveRaceSignals maps flags, DRS state, and wet blinking deterministically', () => {
  const green = resolveRaceSignals({ flagState: 'GREEN', weather: 'Dry', drsActive: true, timeSec: 1.0 });
  const yellowOn = resolveRaceSignals({ flagState: 'YELLOW', weather: 'Wet', drsActive: false, timeSec: 0.1 });
  const yellowOff = resolveRaceSignals({ flagState: 'YELLOW', weather: 'Wet', drsActive: false, timeSec: 0.5 });
  const red = resolveRaceSignals({ flagState: 'RED', weather: 'Wet', drsActive: false, timeSec: 0.0 });

  assert.equal(green.marshalHex, 0x34d399);
  assert.equal(green.drsHex, 0x22c55e);
  assert.equal(green.rainLightBlink, false);
  assert.equal(yellowOn.marshalHex, 0xfacc15);
  assert.ok(yellowOn.marshalEmissive > yellowOff.marshalEmissive);
  assert.equal(red.marshalHex, 0xef4444);
  assert.equal(red.rainLightBlink, true);
});

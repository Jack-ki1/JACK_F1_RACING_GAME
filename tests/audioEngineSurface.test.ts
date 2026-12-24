import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { ProceduralAudioEngine } from '../src/engine/audioEngine';

test('ProceduralAudioEngine preserves public API surface and safe headless fallback', () => {
  const expectedMethods = [
    'setVoice',
    'unlock',
    'isMuted',
    'setVolumes',
    'setMuted',
    'toggleMute',
    'playStartLightBeep',
    'playPitWheelGun',
    'playImpact',
    'playGearShift',
    'playDrsToggle',
    'playExhaustBackfire',
    'playRadioStatic',
    'playSpotterCalloutTone',
    'update',
    'dispose',
  ] as const;

  for (const method of expectedMethods) {
    assert.equal(
      typeof ProceduralAudioEngine.prototype[method],
      'function',
      `ProceduralAudioEngine.${method} must remain a callable method`
    );
  }

  // Headless instantiation and full lifecycle calls must not throw without AudioContext
  const engine = new ProceduralAudioEngine();
  engine.setVoice('v6_hybrid');
  engine.setVolumes(0.8, 0.9, 0.7, 0.6);
  engine.unlock();
  assert.equal(engine.isMuted(), false);
  assert.equal(engine.toggleMute(), true);
  engine.setMuted(false);
  engine.playStartLightBeep(true);
  engine.playPitWheelGun();
  engine.playImpact(0.7, -0.65);
  engine.playGearShift(true);
  engine.playDrsToggle(true);
  engine.playExhaustBackfire(0.6);
  engine.playRadioStatic();
  engine.playSpotterCalloutTone('left');
  engine.update(0.72, 0.95, 285, 0.15, true, true, true, {
    weather: 'Drizzle',
    surface: 'asphalt',
    inPitLane: false,
    drsOpen: true,
    crowdProximity: 0.75,
    enclosureFactor: 0.55,
    cameraMode: 'Nose',
    nearbyCars: [],
  });
  engine.update(0.99, 1.0, 325, 0.4, false, true, true, {
    weather: 'Dry',
    surface: 'gravel',
    inPitLane: true,
    pitLimiterActive: true,
    enclosureFactor: 0.85,
    camForwardX: 0,
    camForwardZ: 1,
    cameraMode: 'Deep',
    nearbyCars: [],
  });
  engine.dispose();
});

test('public/audio/manifest.json exists and stays valid for offline fallback', () => {
  const manifestPath = path.join(process.cwd(), 'public', 'audio', 'manifest.json');
  assert.ok(fs.existsSync(manifestPath), 'Expected public/audio/manifest.json to exist');
  const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
    version: number;
    samples: Record<string, string>;
  };
  assert.equal(parsed.version, 1);
  assert.equal(typeof parsed.samples, 'object');
});

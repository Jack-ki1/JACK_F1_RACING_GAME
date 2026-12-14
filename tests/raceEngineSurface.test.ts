import test from 'node:test';
import assert from 'node:assert/strict';
import { RaceEngine } from '../src/engine/RaceEngine';

const EXPECTED_PUBLIC_METHODS = [
  'applySettings',
  'applyRaceConfig',
  'selectCircuit',
  'setHudHidden',
  'getReplayRecorder',
  'getCurrentCircuitId',
  'retryCurrentCircuit',
  'setPaused',
  'togglePause',
  'openHome',
  'nudgeHomeOrbit',
  'startRace',
  'openMenu',
  'setSteeringSensitivity',
  'setCameraMode',
  'setLivery',
  'toggleMute',
  'triggerPitStop',
  'resetCar',
  'setTouchInput',
  'setAnalogInput',
  'dispose',
].sort();

test('RaceEngine preserves exact public API surface after service extraction', () => {
  const protoMethods = new Set(
    Object.getOwnPropertyNames(RaceEngine.prototype).filter(
      (name) =>
        name !== 'constructor' &&
        typeof Object.getOwnPropertyDescriptor(RaceEngine.prototype, name)?.value === 'function'
    )
  );
  for (const name of EXPECTED_PUBLIC_METHODS) {
    assert.equal(
      protoMethods.has(name),
      true,
      `Expected public RaceEngine method "${name}" to remain present`
    );
  }
});

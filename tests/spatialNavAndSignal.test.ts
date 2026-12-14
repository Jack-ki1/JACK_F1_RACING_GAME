import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isValidRoomCode,
  LEADERBOARD_CAVEAT,
  sanitizeDriverTag,
  validateLeaderboardPost,
  validateSignalPost,
} from '../src/input/signalingContract';
import { buildQrMatrix } from '../src/ui/PairingQrSvg';
import {
  detectGamepadBrand,
  getControllerPrompts,
  scoreSpatialCandidate,
} from '../src/ui/spatialNav';

test('Spatial navigation scores directional candidates and detects controller prompts accurately', () => {
  const origin = { left: 100, top: 100, width: 80, height: 40 };
  const directRight = { left: 220, top: 102, width: 80, height: 40 };
  const diagRight = { left: 220, top: 240, width: 80, height: 40 };
  const behindLeft = { left: 10, top: 100, width: 80, height: 40 };

  assert.ok(scoreSpatialCandidate(origin, directRight, 'right') < scoreSpatialCandidate(origin, diagRight, 'right'));
  assert.equal(scoreSpatialCandidate(origin, behindLeft, 'right'), Infinity);

  assert.equal(detectGamepadBrand('DualSense Wireless Controller (054c)'), 'playstation');
  assert.equal(detectGamepadBrand('Xbox Series X Controller'), 'xbox');
  assert.equal(detectGamepadBrand('Nintendo Switch Pro Controller'), 'nintendo');
  assert.equal(detectGamepadBrand(null), 'keyboard');

  assert.equal(getControllerPrompts('playstation').select, 'Cross (✕)');
  assert.equal(getControllerPrompts('xbox').back, 'B Back');
  assert.equal(getControllerPrompts('keyboard').move, 'Arrows');
});

test('PairingQrSvg produces valid QR dimensions and 7x7 corner finder markers', () => {
  const matrix = buildQrMatrix('https://jackrace.app/pad?room=ABC234');
  const n = matrix.length;
  assert.ok(n === 25 || n === 29 || n === 33 || n === 37);
  // Top-left 7x7 finder outer border must be filled
  for (let i = 0; i < 7; i++) {
    assert.equal(matrix[0][i], true);
    assert.equal(matrix[6][i], true);
    assert.equal(matrix[i][0], true);
    assert.equal(matrix[i][6], true);
  }
  // Center 3x3 bullseye must be filled
  assert.equal(matrix[3][3], true);
  // Bottom-left finder top edge
  assert.equal(matrix[n - 7][0], true);
  // Top-right finder top edge
  assert.equal(matrix[0][n - 7], true);
});

test('Signaling and honour-system leaderboard contracts validate inputs strictly', () => {
  assert.equal(isValidRoomCode('AB23XY'), true);
  assert.equal(isValidRoomCode('abc'), false);

  const validSig = validateSignalPost({
    room: 'ab23xy',
    role: 'host',
    type: 'offer',
    payload: { sdp: 'v=0' },
  });
  assert.equal(validSig.ok, true);
  if (validSig.ok) assert.equal(validSig.data.room, 'AB23XY');

  const oversizeSig = validateSignalPost({
    room: 'AB23XY',
    role: 'host',
    type: 'offer',
    payload: 'x'.repeat(20_000),
  });
  assert.equal(oversizeSig.ok, false);

  assert.equal(sanitizeDriverTag('jack!@#1234567890'), 'JACK12345678');

  const badLap = validateLeaderboardPost({
    circuitId: 'it-1922',
    driverTag: 'VER',
    lapTimeMs: 4_000,
    carEra: '2026',
    weather: 'Dry',
  });
  assert.equal(badLap.ok, false);

  const validLap = validateLeaderboardPost({
    circuitId: 'it-1922',
    driverTag: 'ver',
    lapTimeMs: 79_420,
    carEra: '2026',
    weather: 'Dry',
    dailyKey: '2026-12-11',
  });
  assert.equal(validLap.ok, true);
  if (validLap.ok) {
    assert.equal(validLap.data.driverTag, 'VER');
    assert.equal(validLap.data.dailyKey, '2026-12-11');
  }
  assert.ok(LEADERBOARD_CAVEAT.includes('honour-system'));
});

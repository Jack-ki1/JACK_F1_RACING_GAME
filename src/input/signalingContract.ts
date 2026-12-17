export type SignalRole = 'host' | 'pad';

export interface SignalEnvelope {
  seq: number;
  from: SignalRole;
  type: 'offer' | 'answer' | 'ice';
  payload: unknown;
  at: number;
}

export interface SignalPostBody {
  room: string;
  role: SignalRole;
  type: 'offer' | 'answer' | 'ice';
  payload: unknown;
}

export interface LeaderboardEntry {
  id: string;
  circuitId: string;
  driverTag: string;
  lapTimeMs: number;
  carEra: string;
  weather: string;
  dailyKey?: string;
  inputSampleCount: number;
  submittedAt: number;
  verificationStatus: 'unverified-honour-system';
}

export interface LeaderboardPostBody {
  circuitId: string;
  driverTag: string;
  lapTimeMs: number;
  carEra: string;
  weather: string;
  dailyKey?: string;
  trace?: unknown[];
}

export const LEADERBOARD_CAVEAT =
  'Client JS Math.sin/cos/pow can diverge across engines; times are honour-system and unverified.';

export const MAX_SIGNAL_PAYLOAD_BYTES = 16 * 1024;
export const MAX_LEADERBOARD_BODY_BYTES = 8 * 1024;

export function isValidRoomCode(room: unknown): room is string {
  return typeof room === 'string' && /^[A-Z0-9]{6}$/.test(room);
}

export function validateSignalPost(body: unknown): { ok: true; data: SignalPostBody } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Missing request body' };
  }
  const obj = body as Record<string, unknown>;
  const room = typeof obj.room === 'string' ? obj.room.trim().toUpperCase() : '';
  if (!isValidRoomCode(room)) {
    return { ok: false, error: 'Room code must be 6 alphanumeric characters' };
  }
  if (obj.role !== 'host' && obj.role !== 'pad') {
    return { ok: false, error: 'Invalid role' };
  }
  if (obj.type !== 'offer' && obj.type !== 'answer' && obj.type !== 'ice') {
    return { ok: false, error: 'Invalid signal type' };
  }
  if (obj.payload === undefined) {
    return { ok: false, error: 'Missing signal payload' };
  }
  try {
    const serialized = JSON.stringify(obj.payload);
    if (!serialized || serialized.length > MAX_SIGNAL_PAYLOAD_BYTES) {
      return { ok: false, error: 'Signal payload exceeds 16 KB limit' };
    }
  } catch {
    return { ok: false, error: 'Unserializable payload' };
  }
  return {
    ok: true,
    data: {
      room,
      role: obj.role,
      type: obj.type,
      payload: obj.payload,
    },
  };
}

export function sanitizeDriverTag(raw: unknown): string {
  if (typeof raw !== 'string') return 'DRV';
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9 _-]/g, '')
    .slice(0, 12);
  return cleaned.length > 0 ? cleaned : 'DRV';
}

export function validateLeaderboardPost(
  body: unknown
): { ok: true; data: LeaderboardPostBody } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Missing request body' };
  }
  const obj = body as Record<string, unknown>;
  const circuitId = typeof obj.circuitId === 'string' ? obj.circuitId.trim() : '';
  if (!/^[a-z0-9-]{2,32}$/.test(circuitId)) {
    return { ok: false, error: 'Invalid circuitId' };
  }
  const lapTimeMs = typeof obj.lapTimeMs === 'number' ? Math.round(obj.lapTimeMs) : NaN;
  if (!Number.isFinite(lapTimeMs) || lapTimeMs < 25_000 || lapTimeMs > 600_000) {
    return { ok: false, error: 'Lap time out of valid motorsport bounds (25s-600s)' };
  }
  const dailyKey =
    typeof obj.dailyKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.dailyKey)
      ? obj.dailyKey
      : undefined;
  const rawTrace = Array.isArray(obj.trace) ? obj.trace.slice(0, 260) : [];
  const trace: { t: number; s: number }[] = [];
  for (let i = 0; i < rawTrace.length; i++) {
    const pt = rawTrace[i] as Record<string, unknown> | null;
    if (!pt || typeof pt !== 'object') {
      return { ok: false, error: 'Invalid telemetry trace sample' };
    }
    const t = typeof pt.t === 'number' ? pt.t : NaN;
    const s = typeof pt.s === 'number' ? pt.s : NaN;
    if (!Number.isFinite(t) || t < 0 || t > 1 || !Number.isFinite(s) || s < 0 || s > 450) {
      return { ok: false, error: 'Telemetry trace values out of valid bounds' };
    }
    trace.push({ t, s });
  }
  const carEraRaw = typeof obj.carEra === 'string' ? obj.carEra.trim() : '2026';
  const weatherRaw = typeof obj.weather === 'string' ? obj.weather.trim() : 'Dry';
  const carEra = /^[a-z0-9-]{2,16}$/i.test(carEraRaw) ? carEraRaw : '2026';
  const weather = /^[a-z0-9-]{2,16}$/i.test(weatherRaw) ? weatherRaw : 'Dry';
  try {
    if (JSON.stringify(obj).length > MAX_LEADERBOARD_BODY_BYTES) {
      return { ok: false, error: 'Leaderboard submission exceeds 8 KB limit' };
    }
  } catch {
    return { ok: false, error: 'Unserializable submission' };
  }
  return {
    ok: true,
    data: {
      circuitId,
      driverTag: sanitizeDriverTag(obj.driverTag),
      lapTimeMs,
      carEra,
      weather,
      dailyKey,
      trace,
    },
  };
}

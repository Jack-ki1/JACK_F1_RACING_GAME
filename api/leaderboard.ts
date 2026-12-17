import { CIRCUITS } from '../src/data/circuits';
import {
  LEADERBOARD_CAVEAT,
  LeaderboardEntry,
  validateLeaderboardPost,
} from '../src/input/signalingContract';

interface ReqLike {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
  url?: string;
  body?: unknown;
  headers?: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
}

interface ResLike {
  status: (code: number) => ResLike;
  setHeader: (name: string, value: string) => void;
  json: (payload: unknown) => void;
}

const MAX_KEYS = 64;
const MAX_ENTRIES_PER_BOARD = 25;
const RATE_WINDOW_MS = 60_000;
const MAX_POST_PER_WINDOW = 8;
const MAX_GET_PER_WINDOW = 30;
const MAX_AVG_LAP_SPEED_KMH = 420;
const boards = new Map<string, LeaderboardEntry[]>();
const rateHits = new Map<string, number[]>();

export function resetLeaderboardStateForTests(): void {
  boards.clear();
  rateHits.clear();
}

function getClientIp(req: ReqLike): string {
  const fwd = req.headers?.['x-forwarded-for'];
  const raw = Array.isArray(fwd) ? fwd[0] : fwd;
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return raw.split(',')[0].trim();
  }
  return req.socket?.remoteAddress ?? 'local-client';
}

function checkRateLimit(req: ReqLike, bucket: 'GET' | 'POST', limit: number): boolean {
  const now = Date.now();
  const key = `${bucket}:${getClientIp(req)}`;
  const prev = rateHits.get(key) ?? [];
  const recent = prev.filter((ts) => now - ts < RATE_WINDOW_MS);
  if (recent.length >= limit) {
    rateHits.set(key, recent);
    return false;
  }
  recent.push(now);
  if (rateHits.size > 512) {
    const oldest = rateHits.keys().next().value;
    if (oldest) rateHits.delete(oldest);
  }
  rateHits.set(key, recent);
  return true;
}

function makeBoardKey(circuitId: string, dailyKey?: string): string {
  return dailyKey ? `daily:${dailyKey}:${circuitId}` : `circuit:${circuitId}`;
}

function getQueryParam(req: ReqLike, key: string): string | undefined {
  const fromQuery = req.query?.[key];
  if (typeof fromQuery === 'string') return fromQuery;
  if (Array.isArray(fromQuery) && typeof fromQuery[0] === 'string') return fromQuery[0];
  if (req.url) {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      return parsed.searchParams.get(key) ?? undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export default function handler(req: ReqLike, res: ResLike): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method === 'POST') {
    if (!checkRateLimit(req, 'POST', MAX_POST_PER_WINDOW)) {
      res.setHeader('Retry-After', '60');
      res.status(429).json({ ok: false, error: 'Too many leaderboard submissions; wait 60s.' });
      return;
    }
    let body = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {
        res.status(400).json({ ok: false, error: 'Invalid JSON body' });
        return;
      }
    }
    const parsed = validateLeaderboardPost(body);
    if (!parsed.ok) {
      res.status(400).json({ ok: false, error: parsed.error });
      return;
    }

    const { circuitId, driverTag, lapTimeMs, carEra, weather, dailyKey, trace } = parsed.data;
    const circuit = CIRCUITS.find((c) => c.id === circuitId);
    if (!circuit) {
      res.status(400).json({ ok: false, error: 'Unknown circuitId' });
      return;
    }
    const minPlausibleMs = Math.round((circuit.lengthKm / MAX_AVG_LAP_SPEED_KMH) * 3_600_000);
    if (lapTimeMs < minPlausibleMs) {
      res.status(400).json({ ok: false, error: 'Lap time faster than physical circuit ceiling' });
      return;
    }

    const key = makeBoardKey(circuitId, dailyKey);
    const list = boards.get(key) ?? [];
    const entry: LeaderboardEntry = {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      circuitId,
      driverTag,
      lapTimeMs,
      carEra,
      weather,
      dailyKey,
      inputSampleCount: trace?.length ?? 0,
      submittedAt: Date.now(),
      verificationStatus: 'unverified-honour-system',
    };
    list.push(entry);
    list.sort((a, b) => a.lapTimeMs - b.lapTimeMs);
    if (list.length > MAX_ENTRIES_PER_BOARD) {
      list.length = MAX_ENTRIES_PER_BOARD;
    }
    if (!boards.has(key) && boards.size >= MAX_KEYS) {
      const oldest = boards.keys().next().value;
      if (oldest) boards.delete(oldest);
    }
    boards.set(key, list);

    res.status(200).json({
      ok: true,
      entry,
      entries: list,
      verificationStatus: 'unverified-honour-system',
      caveat: LEADERBOARD_CAVEAT,
    });
    return;
  }

  if (req.method === 'GET') {
    if (!checkRateLimit(req, 'GET', MAX_GET_PER_WINDOW)) {
      res.setHeader('Retry-After', '60');
      res.status(429).json({ ok: false, error: 'Rate limit exceeded' });
      return;
    }
    const circuitId = (getQueryParam(req, 'circuitId') ?? 'it-1922').trim();
    const dailyKeyRaw = getQueryParam(req, 'dailyKey');
    const dailyKey =
      dailyKeyRaw && /^\d{4}-\d{2}-\d{2}$/.test(dailyKeyRaw) ? dailyKeyRaw : undefined;
    const key = makeBoardKey(circuitId, dailyKey);
    const entries = boards.get(key) ?? [];
    res.status(200).json({
      ok: true,
      entries,
      verificationStatus: 'unverified-honour-system',
      caveat: LEADERBOARD_CAVEAT,
    });
    return;
  }

  res.status(405).json({ ok: false, error: 'Method not allowed' });
}

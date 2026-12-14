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
}

interface ResLike {
  status: (code: number) => ResLike;
  setHeader: (name: string, value: string) => void;
  json: (payload: unknown) => void;
}

const MAX_KEYS = 64;
const MAX_ENTRIES_PER_BOARD = 25;
const boards = new Map<string, LeaderboardEntry[]>();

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

  if (req.method === 'POST') {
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

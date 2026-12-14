import {
  isValidRoomCode,
  SignalEnvelope,
  SignalRole,
  validateSignalPost,
} from '../src/input/signalingContract';

interface RoomBucket {
  createdAt: number;
  updatedAt: number;
  seq: number;
  messages: SignalEnvelope[];
}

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

const MAX_ROOMS = 128;
const ROOM_TTL_MS = 5 * 60_000;
const MAX_MESSAGES_PER_ROOM = 40;
const rooms = new Map<string, RoomBucket>();

function pruneRooms(now: number): void {
  for (const [key, bucket] of rooms) {
    if (now - bucket.updatedAt > ROOM_TTL_MS) {
      rooms.delete(key);
    }
  }
  while (rooms.size > MAX_ROOMS) {
    const oldestKey = rooms.keys().next().value;
    if (!oldestKey) break;
    rooms.delete(oldestKey);
  }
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
  const now = Date.now();
  pruneRooms(now);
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
    const parsed = validateSignalPost(body);
    if (!parsed.ok) {
      res.status(400).json({ ok: false, error: parsed.error });
      return;
    }

    const { room, role, type, payload } = parsed.data;
    let bucket = rooms.get(room);
    if (!bucket) {
      bucket = { createdAt: now, updatedAt: now, seq: 0, messages: [] };
      rooms.set(room, bucket);
      pruneRooms(now);
    }
    bucket.updatedAt = now;
    bucket.seq += 1;
    bucket.messages.push({
      seq: bucket.seq,
      from: role,
      type,
      payload,
      at: now,
    });
    if (bucket.messages.length > MAX_MESSAGES_PER_ROOM) {
      bucket.messages.splice(0, bucket.messages.length - MAX_MESSAGES_PER_ROOM);
    }
    res.status(200).json({ ok: true, seq: bucket.seq });
    return;
  }

  if (req.method === 'GET') {
    const room = (getQueryParam(req, 'room') ?? '').trim().toUpperCase();
    const role = getQueryParam(req, 'role') as SignalRole | undefined;
    const since = Number(getQueryParam(req, 'since') ?? '0') || 0;
    if (!isValidRoomCode(room) || (role !== 'host' && role !== 'pad')) {
      res.status(400).json({ ok: false, error: 'Invalid room or role parameter' });
      return;
    }
    const bucket = rooms.get(room);
    if (!bucket) {
      res.status(200).json({ ok: true, messages: [], seq: since });
      return;
    }
    bucket.updatedAt = now;
    const messages = bucket.messages.filter((m) => m.from !== role && m.seq > since);
    res.status(200).json({ ok: true, messages, seq: bucket.seq });
    return;
  }

  res.status(405).json({ ok: false, error: 'Method not allowed' });
}

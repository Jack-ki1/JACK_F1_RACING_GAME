import { SignalEnvelope } from './signalingContract';
import { generateRoomCode } from './webrtcHostBridge';

export type P2pRoomStatus = 'waiting' | 'connecting' | 'connected' | 'closed' | 'error';

export interface RemotePeerPose {
  driverTag: string;
  progressT: number;
  speedKmh: number;
  lapNumber: number;
  carEra: string;
  circuitId?: string;
  receivedAtMs: number;
}

export interface P2pRaceRoomHandle {
  roomCode: string;
  role: 'host' | 'guest';
  getStatus: () => P2pRoomStatus;
  sendPose: (pose: Omit<RemotePeerPose, 'receivedAtMs'>) => void;
  sendMeta: (meta: { circuitId: string; driverTag: string }) => void;
  close: () => void;
}

export function createP2pRaceRoom(options: {
  mode: 'host' | 'join';
  roomCode?: string;
  circuitId: string;
  driverTag: string;
  onStatus: (status: P2pRoomStatus, detail?: string) => void;
  onRemotePose: (pose: RemotePeerPose) => void;
  onRoomMeta?: (meta: { circuitId: string; driverTag: string }) => void;
}): P2pRaceRoomHandle {
  const isHost = options.mode === 'host';
  const roomCode = isHost
    ? generateRoomCode()
    : (options.roomCode ?? '').trim().toUpperCase().slice(0, 6);

  // Uses /api/signal contract roles: 'host' creates room, 'pad' acts as guest peer
  const signalRole: 'host' | 'pad' = isHost ? 'host' : 'pad';

  let status: P2pRoomStatus = 'waiting';
  let seq = 0;
  let stopped = false;
  let dc: RTCDataChannel | null = null;
  let answeredOffer = false;

  const setStatus = (next: P2pRoomStatus, detail?: string) => {
    status = next;
    options.onStatus(next, detail);
  };

  if (!/^[A-Z0-9]{6}$/.test(roomCode)) {
    setStatus('error', 'Room code must be 6 letters/numbers.');
    return {
      roomCode,
      role: isHost ? 'host' : 'guest',
      getStatus: () => status,
      sendPose: () => {},
      sendMeta: () => {},
      close: () => {},
    };
  }

  const pc = new RTCPeerConnection({
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
  });

  const sendSignal = async (type: 'offer' | 'answer' | 'ice', payload: unknown) => {
    if (stopped) return;
    await fetch('/api/signal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ room: roomCode, role: signalRole, type, payload }),
    }).catch(() => {});
  };

  const wireDataChannel = (channel: RTCDataChannel) => {
    dc = channel;
    channel.onopen = () => {
      setStatus('connected');
      sendMeta({ circuitId: options.circuitId, driverTag: options.driverTag });
    };
    channel.onclose = () => {
      if (!stopped) setStatus('waiting', 'Peer disconnected');
    };
    channel.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
        if (msg.kind === 'meta' && typeof msg.circuitId === 'string') {
          options.onRoomMeta?.({
            circuitId: msg.circuitId,
            driverTag: typeof msg.driverTag === 'string' ? msg.driverTag : 'PEER',
          });
          return;
        }
        if (msg.kind === 'pose') {
          options.onRemotePose({
            driverTag: typeof msg.driverTag === 'string' ? msg.driverTag : 'PEER',
            progressT: Math.max(0, Math.min(1, Number(msg.progressT) || 0)),
            speedKmh: Math.max(0, Math.min(450, Number(msg.speedKmh) || 0)),
            lapNumber: Math.max(0, Math.round(Number(msg.lapNumber) || 0)),
            carEra: typeof msg.carEra === 'string' ? msg.carEra : '2026',
            circuitId: typeof msg.circuitId === 'string' ? msg.circuitId : undefined,
            receivedAtMs: Date.now(),
          });
        }
      } catch {
        // Ignore malformed frame
      }
    };
  };

  if (isHost) {
    wireDataChannel(pc.createDataChannel('jackrace-race', { ordered: false, maxRetransmits: 0 }));
  } else {
    pc.ondatachannel = (ev) => {
      wireDataChannel(ev.channel);
    };
  }

  pc.onicecandidate = (ev) => {
    if (ev.candidate) {
      void sendSignal('ice', ev.candidate.toJSON());
    }
  };

  if (isHost) {
    void (async () => {
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await sendSignal('offer', { type: offer.type, sdp: offer.sdp });
      } catch {
        if (!stopped) setStatus('error', 'Failed to create room offer');
      }
    })();
  }

  const pollTimer = window.setInterval(async () => {
    if (stopped) return;
    try {
      const res = await fetch(
        `/api/signal?room=${encodeURIComponent(roomCode)}&role=${signalRole}&since=${seq}`
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        ok?: boolean;
        seq?: number;
        messages?: SignalEnvelope[];
      };
      if (typeof data.seq === 'number') seq = data.seq;
      if (!Array.isArray(data.messages)) return;
      for (const msg of data.messages) {
        if (!isHost && msg.type === 'offer' && !answeredOffer) {
          answeredOffer = true;
          setStatus('connecting');
          await pc.setRemoteDescription(msg.payload as RTCSessionDescriptionInit);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await sendSignal('answer', { type: answer.type, sdp: answer.sdp });
        } else if (isHost && msg.type === 'answer') {
          setStatus('connecting');
          await pc.setRemoteDescription(msg.payload as RTCSessionDescriptionInit);
        } else if (msg.type === 'ice') {
          await pc.addIceCandidate(msg.payload as RTCIceCandidateInit).catch(() => {});
        }
      }
    } catch {
      // Transient signaling poll error
    }
  }, 450);

  const sendPose = (pose: Omit<RemotePeerPose, 'receivedAtMs'>) => {
    if (stopped || !dc || dc.readyState !== 'open') return;
    try {
      dc.send(JSON.stringify({ kind: 'pose', ...pose }));
    } catch {
      // Ignore backpressure drop
    }
  };

  const sendMeta = (meta: { circuitId: string; driverTag: string }) => {
    if (stopped || !dc || dc.readyState !== 'open') return;
    try {
      dc.send(JSON.stringify({ kind: 'meta', ...meta }));
    } catch {
      // Ignore
    }
  };

  return {
    roomCode,
    role: isHost ? 'host' : 'guest',
    getStatus: () => status,
    sendPose,
    sendMeta,
    close: () => {
      stopped = true;
      window.clearInterval(pollTimer);
      try {
        dc?.close();
      } catch {
        // Ignore
      }
      pc.close();
      setStatus('closed');
    },
  };
}

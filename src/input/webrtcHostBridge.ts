import { SignalEnvelope } from './signalingContract';

export interface PadAnalogPacket {
  steer: number;
  throttle: number;
  brake: number;
  ersBoost: boolean;
  drsToggle: boolean;
}

export interface HostBridgeHandle {
  roomCode: string;
  status: 'waiting' | 'connecting' | 'connected' | 'closed';
  getStatus: () => 'waiting' | 'connecting' | 'connected' | 'closed';
  close: () => void;
}

export function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

export function createWebRtcHostBridge(options: {
  onStatus: (status: 'waiting' | 'connecting' | 'connected' | 'closed') => void;
  onPacket: (pkt: PadAnalogPacket) => void;
}): HostBridgeHandle {
  const roomCode = generateRoomCode();
  let status: 'waiting' | 'connecting' | 'connected' | 'closed' = 'waiting';
  let seq = 0;
  let stopped = false;

  const pc = new RTCPeerConnection({
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
  });

  const setStatus = (next: typeof status) => {
    status = next;
    options.onStatus(next);
  };

  const sendSignal = async (type: 'offer' | 'ice', payload: unknown) => {
    if (stopped) return;
    await fetch('/api/signal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ room: roomCode, role: 'host', type, payload }),
    }).catch(() => {});
  };

  const dc = pc.createDataChannel('jackrace-pad', { ordered: false, maxRetransmits: 0 });
  dc.onopen = () => setStatus('connected');
  dc.onclose = () => {
    if (!stopped) setStatus('waiting');
  };
  dc.onmessage = (ev) => {
    try {
      const msg = JSON.parse(String(ev.data)) as Partial<PadAnalogPacket> & { type?: string };
      if (msg.type === 'ping') {
        if (dc.readyState === 'open') {
          dc.send(JSON.stringify({ type: 'pong', ts: (msg as { ts?: number }).ts ?? Date.now() }));
        }
        return;
      }
      options.onPacket({
        steer: Math.max(-1, Math.min(1, Number(msg.steer) || 0)),
        throttle: Math.max(0, Math.min(1, Number(msg.throttle) || 0)),
        brake: Math.max(0, Math.min(1, Number(msg.brake) || 0)),
        ersBoost: Boolean(msg.ersBoost),
        drsToggle: Boolean(msg.drsToggle),
      });
    } catch {
      // Ignore malformed data-channel frame
    }
  };

  pc.onicecandidate = (ev) => {
    if (ev.candidate) {
      void sendSignal('ice', ev.candidate.toJSON());
    }
  };

  void (async () => {
    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await sendSignal('offer', { type: offer.type, sdp: offer.sdp });
    } catch {
      if (!stopped) setStatus('closed');
    }
  })();

  const pollTimer = window.setInterval(async () => {
    if (stopped) return;
    try {
      const res = await fetch(
        `/api/signal?room=${encodeURIComponent(roomCode)}&role=host&since=${seq}`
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
        if (msg.type === 'answer') {
          setStatus('connecting');
          await pc.setRemoteDescription(msg.payload as RTCSessionDescriptionInit);
        } else if (msg.type === 'ice') {
          await pc.addIceCandidate(msg.payload as RTCIceCandidateInit).catch(() => {});
        }
      }
    } catch {
      // Transient polling failure
    }
  }, 450);

  return {
    roomCode,
    get status() {
      return status;
    },
    getStatus: () => status,
    close: () => {
      stopped = true;
      window.clearInterval(pollTimer);
      try {
        dc.close();
      } catch {
        // Ignore
      }
      pc.close();
      setStatus('closed');
      options.onPacket({
        steer: 0,
        throttle: 0,
        brake: 0,
        ersBoost: false,
        drsToggle: false,
      });
    },
  };
}

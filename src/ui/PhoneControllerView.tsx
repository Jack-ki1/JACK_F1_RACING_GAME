import React, { useEffect, useRef, useState } from 'react';
import { SignalEnvelope } from '../input/signalingContract';

export const PhoneControllerView: React.FC = () => {
  const initialRoom =
    typeof window !== 'undefined'
      ? (new URLSearchParams(window.location.search).get('room') ?? '').toUpperCase()
      : '';
  const [roomInput, setRoomInput] = useState(initialRoom);
  const [status, setStatus] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [useGyro, setUseGyro] = useState(false);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);

  const steerRef = useRef(0);
  const throttleRef = useRef(0);
  const brakeRef = useRef(0);
  const ersRef = useRef(false);
  const drsRef = useRef(false);
  const [visualSteerDeg, setVisualSteerDeg] = useState(0);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const pollRef = useRef<number | null>(null);
  const sendRef = useRef<number | null>(null);
  const wheelBoxRef = useRef<HTMLDivElement | null>(null);

  const cleanup = () => {
    if (pollRef.current !== null) window.clearInterval(pollRef.current);
    if (sendRef.current !== null) window.clearInterval(sendRef.current);
    pollRef.current = null;
    sendRef.current = null;
    dcRef.current?.close();
    pcRef.current?.close();
    dcRef.current = null;
    pcRef.current = null;
  };

  useEffect(() => cleanup, []);

  useEffect(() => {
    if (!useGyro || typeof window === 'undefined') return;
    const onOrient = (e: DeviceOrientationEvent) => {
      const beta = e.beta ?? 0;
      const gamma = e.gamma ?? 0;
      const angle = window.innerWidth >= window.innerHeight ? beta : gamma;
      const clamped = Math.max(-1, Math.min(1, -angle / 36));
      steerRef.current = clamped;
      setVisualSteerDeg(Math.round(-clamped * 110));
    };
    window.addEventListener('deviceorientation', onOrient);
    return () => window.removeEventListener('deviceorientation', onOrient);
  }, [useGyro]);

  const connectRoom = async (codeRaw: string) => {
    const room = codeRaw.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(room)) {
      setErrorMsg('Enter a 6-character room code shown on the TV.');
      return;
    }
    cleanup();
    setErrorMsg(null);
    setStatus('connecting');

    try {
      const ori = window.screen?.orientation as
        | (ScreenOrientation & { lock?: (mode: string) => Promise<void> })
        | undefined;
      void ori?.lock?.('landscape')?.catch(() => {});
    } catch {
      // Ignore orientation lock failure
    }

    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });
    pcRef.current = pc;

    const postSignal = async (type: 'answer' | 'ice', payload: unknown) => {
      await fetch('/api/signal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room, role: 'pad', type, payload }),
      });
    };

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        void postSignal('ice', ev.candidate.toJSON()).catch(() => {});
      }
    };

    pc.ondatachannel = (ev) => {
      const dc = ev.channel;
      dcRef.current = dc;
      dc.onopen = () => {
        setStatus('connected');
        let pingCounter = 0;
        sendRef.current = window.setInterval(() => {
          if (dc.readyState !== 'open') return;
          dc.send(
            JSON.stringify({
              steer: Number(steerRef.current.toFixed(3)),
              throttle: Number(throttleRef.current.toFixed(2)),
              brake: Number(brakeRef.current.toFixed(2)),
              ersBoost: ersRef.current,
              drsToggle: drsRef.current,
            })
          );
          if (++pingCounter % 30 === 0) {
            dc.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
          }
        }, 16);
      };
      dc.onmessage = (msgEv) => {
        try {
          const data = JSON.parse(String(msgEv.data)) as { type?: string; ts?: number };
          if (data.type === 'pong' && typeof data.ts === 'number') {
            setLatencyMs(Math.max(1, Date.now() - data.ts));
          }
        } catch {
          // Ignore
        }
      };
      dc.onclose = () => setStatus('idle');
    };

    let seq = 0;
    pollRef.current = window.setInterval(async () => {
      try {
        const res = await fetch(
          `/api/signal?room=${encodeURIComponent(room)}&role=pad&since=${seq}`
        );
        if (!res.ok) return;
        const data = (await res.json()) as { seq?: number; messages?: SignalEnvelope[] };
        if (typeof data.seq === 'number') seq = data.seq;
        if (!Array.isArray(data.messages)) return;
        for (const msg of data.messages) {
          if (msg.type === 'offer') {
            await pc.setRemoteDescription(msg.payload as RTCSessionDescriptionInit);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await postSignal('answer', { type: answer.type, sdp: answer.sdp });
          } else if (msg.type === 'ice') {
            await pc.addIceCandidate(msg.payload as RTCIceCandidateInit).catch(() => {});
          }
        }
      } catch {
        setStatus('error');
        setErrorMsg('Signaling network unreachable.');
      }
    }, 450);
  };

  useEffect(() => {
    if (/^[A-Z0-9]{6}$/.test(initialRoom)) {
      void connectRoom(initialRoom);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateTouchWheel = (clientX: number) => {
    const el = wheelBoxRef.current;
    if (!el || useGyro) return;
    const rect = el.getBoundingClientRect();
    const norm = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const clamped = Math.max(-1, Math.min(1, -norm));
    steerRef.current = clamped;
    setVisualSteerDeg(Math.round(-clamped * 110));
  };

  const toggleGyro = async () => {
    const DevOrient = DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (!useGyro && typeof DevOrient?.requestPermission === 'function') {
      try {
        const perm = await DevOrient.requestPermission();
        if (perm !== 'granted') {
          setErrorMsg('Motion permission denied by browser.');
          return;
        }
      } catch {
        setErrorMsg('Unable to request gyroscope access.');
        return;
      }
    }
    setUseGyro((v) => !v);
  };

  return (
    <div className="fixed inset-0 bg-[#0e1116] text-slate-100 flex flex-col justify-between p-4 select-none touch-none">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">Jack Race Phone Pad</h1>
          <div className="text-xs text-slate-400">
            Status:{' '}
            <span className="text-slate-200 font-medium uppercase">{status}</span>
            {latencyMs !== null && ` · RTT ${latencyMs} ms`}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={roomInput}
            onChange={(e) => setRoomInput(e.target.value.toUpperCase().slice(0, 6))}
            placeholder="ROOM CODE"
            aria-label="Room Code"
            className="w-28 px-3 py-2 rounded-lg bg-white/10 border border-white/15 font-mono text-sm uppercase text-center"
          />
          <button
            type="button"
            onClick={() => void connectRoom(roomInput)}
            className="min-h-[40px] px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-semibold uppercase tracking-wider cursor-pointer"
          >
            {status === 'connected' ? 'Reconnect' : 'Connect'}
          </button>
          <button
            type="button"
            onClick={() => void toggleGyro()}
            className={`min-h-[40px] px-3 py-2 rounded-lg border text-xs font-medium cursor-pointer ${
              useGyro
                ? 'bg-emerald-600/30 border-emerald-400 text-emerald-200'
                : 'bg-white/5 border-white/15 text-slate-200'
            }`}
          >
            {useGyro ? 'Gyro On' : 'Touch Wheel'}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="my-2 px-3 py-2 rounded-lg bg-red-950/60 border border-red-500/40 text-xs text-red-200">
          {errorMsg}
        </div>
      )}

      <div className="flex-1 grid grid-cols-12 gap-4 items-center py-3">
        <div className="col-span-6 h-full flex items-center justify-center">
          <div
            ref={wheelBoxRef}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              updateTouchWheel(e.clientX);
            }}
            onPointerMove={(e) => {
              if (e.buttons > 0) updateTouchWheel(e.clientX);
            }}
            onPointerUp={() => {
              if (!useGyro) {
                steerRef.current = 0;
                setVisualSteerDeg(0);
              }
            }}
            onPointerCancel={() => {
              if (!useGyro) {
                steerRef.current = 0;
                setVisualSteerDeg(0);
              }
            }}
            className="w-full max-w-[300px] aspect-[1.45/1] rounded-2xl border border-white/15 bg-white/[0.04] flex flex-col items-center justify-center gap-2 cursor-grab active:cursor-grabbing"
          >
            <svg
              viewBox="0 0 120 120"
              className="w-28 h-28 transition-transform duration-75"
              style={{ transform: `rotate(${visualSteerDeg}deg)` }}
              aria-hidden="true"
            >
              <circle cx="60" cy="60" r="46" fill="none" stroke="#94a3b8" strokeWidth="10" />
              <rect x="52" y="10" width="16" height="10" rx="2" fill="#dc2626" />
              <line x1="16" y1="60" x2="104" y2="60" stroke="#475569" strokeWidth="8" />
              <circle cx="60" cy="60" r="14" fill="#1e293b" stroke="#cbd5e1" strokeWidth="3" />
            </svg>
            <span className="text-xs text-slate-400">
              {useGyro ? 'Tilt phone to steer' : 'Slide horizontally to steer'}
            </span>
          </div>
        </div>

        <div className="col-span-6 h-full flex flex-col justify-center gap-3">
          <div className="grid grid-cols-2 gap-3 h-40">
            <button
              type="button"
              onPointerDown={() => {
                brakeRef.current = 1;
              }}
              onPointerUp={() => {
                brakeRef.current = 0;
              }}
              onPointerCancel={() => {
                brakeRef.current = 0;
              }}
              onPointerLeave={() => {
                brakeRef.current = 0;
              }}
              className="h-full rounded-2xl bg-red-600/25 active:bg-red-600/60 border border-red-500/40 text-base font-bold tracking-wider uppercase"
            >
              Brake
            </button>
            <button
              type="button"
              onPointerDown={() => {
                throttleRef.current = 1;
              }}
              onPointerUp={() => {
                throttleRef.current = 0;
              }}
              onPointerCancel={() => {
                throttleRef.current = 0;
              }}
              onPointerLeave={() => {
                throttleRef.current = 0;
              }}
              className="h-full rounded-2xl bg-emerald-600/25 active:bg-emerald-600/60 border border-emerald-400/40 text-base font-bold tracking-wider uppercase"
            >
              Throttle
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onPointerDown={() => {
                ersRef.current = true;
              }}
              onPointerUp={() => {
                ersRef.current = false;
              }}
              onPointerCancel={() => {
                ersRef.current = false;
              }}
              className="min-h-[48px] rounded-xl bg-amber-500/20 active:bg-amber-500/50 border border-amber-400/40 text-xs font-semibold uppercase tracking-wider"
            >
              ERS Boost
            </button>
            <button
              type="button"
              onPointerDown={() => {
                drsRef.current = true;
              }}
              onPointerUp={() => {
                drsRef.current = false;
              }}
              onPointerCancel={() => {
                drsRef.current = false;
              }}
              className="min-h-[48px] rounded-xl bg-sky-500/20 active:bg-sky-500/50 border border-sky-400/40 text-xs font-semibold uppercase tracking-wider"
            >
              DRS
            </button>
          </div>
        </div>
      </div>

      <div className="text-[11px] text-slate-500 flex items-center justify-between">
        <span>Works over local Wi-Fi via WebRTC DataChannel (~60 Hz)</span>
        <span>Zero signaling data persisted</span>
      </div>
    </div>
  );
};

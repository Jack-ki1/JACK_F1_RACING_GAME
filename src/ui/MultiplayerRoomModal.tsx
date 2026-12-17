import React, { useState } from 'react';
import { Check, Copy, Link2, Radio, Users, X } from 'lucide-react';
import type { P2pRoomStatus, RemotePeerPose } from '../input/p2pRaceRoom';
import { ModalShell } from './ModalShell';

interface MultiplayerRoomModalProps {
  circuitName: string;
  driverTag: string;
  roomCode: string | null;
  role: 'host' | 'guest' | null;
  status: P2pRoomStatus | null;
  statusDetail: string | null;
  remotePeer: RemotePeerPose | null;
  initialJoinCode?: string;
  onChangeDriverTag: (tag: string) => void;
  onHostRoom: () => void;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  onClose: () => void;
}

export const MultiplayerRoomModal: React.FC<MultiplayerRoomModalProps> = ({
  circuitName,
  driverTag,
  roomCode,
  role,
  status,
  statusDetail,
  remotePeer,
  initialJoinCode = '',
  onChangeDriverTag,
  onHostRoom,
  onJoinRoom,
  onLeaveRoom,
  onClose,
}) => {
  const [joinInput, setJoinInput] = useState(initialJoinCode);
  const [copiedCode, setCopiedCode] = useState(false);

  const inviteUrl =
    roomCode && typeof window !== 'undefined'
      ? `${window.location.origin}/?p2p=${roomCode}`
      : '';

  const copyInvite = () => {
    if (!inviteUrl && !roomCode) return;
    void navigator.clipboard?.writeText(inviteUrl || roomCode || '').catch(() => {});
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1800);
  };

  return (
    <ModalShell titleId="p2p-room-title" onClose={onClose} maxWidthClass="max-w-xl">
      <div className="px-5 py-4 border-b border-slate-900/10 flex items-center justify-between gap-3">
        <div>
          <div className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#0284c7]">
            WebRTC Peer-to-Peer Session · {circuitName}
          </div>
          <h2 id="p2p-room-title" className="font-display text-[20px] font-semibold text-[#0f172a]">
            Multiplayer 6-Char Room
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close multiplayer modal"
          className="min-w-[38px] min-h-[38px] rounded-lg bg-white/75 hover:bg-white border border-slate-900/12 text-[#0f172a] inline-flex items-center justify-center cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5 space-y-4 overflow-y-auto gorace-scroll text-[#0f172a]">
        <div className="p-3.5 rounded-xl gorace-card space-y-2">
          <label htmlFor="p2p-driver-tag" className="block text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
            Driver Callsign
          </label>
          <input
            id="p2p-driver-tag"
            type="text"
            maxLength={12}
            value={driverTag}
            onChange={(e) => onChangeDriverTag(e.target.value.toUpperCase().replace(/[^A-Z0-9 _-]/g, ''))}
            placeholder="JACK"
            className="w-full min-h-[40px] px-3 rounded-lg bg-white/85 border border-slate-900/15 text-[#0f172a] font-mono-tabular text-[13px] tracking-wider"
          />
        </div>

        {!roomCode ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="p-4 rounded-xl gorace-card flex flex-col justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[#0f172a]">
                  <Radio className="w-4 h-4 text-[#0284c7]" />
                  <span>Host P2P Room</span>
                </div>
                <p className="text-[11.5px] text-[#475569] mt-1 leading-snug">
                  Generate a 6-character room code and stream live track progress directly to a friend.
                </p>
              </div>
              <button
                type="button"
                onClick={onHostRoom}
                className="w-full min-h-[42px] rounded-xl bg-[#e11d48] hover:bg-[#be123c] text-white text-[13px] font-semibold cursor-pointer transition-colors"
              >
                Create Room Code
              </button>
            </div>

            <div className="p-4 rounded-xl gorace-card flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[#0f172a]">
                  <Users className="w-4 h-4 text-emerald-600" />
                  <span>Join Friend</span>
                </div>
                <input
                  type="text"
                  maxLength={6}
                  value={joinInput}
                  onChange={(e) => setJoinInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                  placeholder="Enter 6-char code"
                  aria-label="6-character room code"
                  className="w-full min-h-[40px] px-3 rounded-lg bg-white/85 border border-slate-900/15 text-[#0f172a] font-mono-tabular text-[14px] tracking-[0.22em] uppercase"
                />
              </div>
              <button
                type="button"
                disabled={joinInput.length !== 6}
                onClick={() => onJoinRoom(joinInput)}
                className="w-full min-h-[42px] rounded-xl bg-[#0f172a] text-white disabled:opacity-45 text-[13px] font-semibold cursor-pointer transition-colors hover:bg-slate-800"
              >
                Connect to Room
              </button>
            </div>
          </div>
        ) : (
          <div className="p-4 rounded-xl gorace-card space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-[#475569]">
                  Active {role === 'host' ? 'Host' : 'Guest'} Room Code
                </div>
                <div className="font-mono-tabular text-[26px] font-bold tracking-[0.22em] text-[#0f172a] mt-0.5">
                  {roomCode}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={copyInvite}
                  className="px-3 min-h-[38px] rounded-lg bg-white/80 hover:bg-white border border-slate-900/12 text-[#0f172a] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCode ? 'Copied Link' : 'Copy Invite'}</span>
                </button>
                <button
                  type="button"
                  onClick={onLeaveRoom}
                  className="px-3 min-h-[38px] rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[12px] font-semibold cursor-pointer"
                >
                  Leave
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-900/[0.06] border border-slate-900/10 text-[12px]">
              <span className="text-[#475569]">WebRTC Status</span>
              <span
                className={`font-semibold uppercase font-mono-tabular ${
                  status === 'connected'
                    ? 'text-emerald-700'
                    : status === 'error'
                      ? 'text-rose-700'
                      : 'text-[#0284c7]'
                }`}
              >
                {status ?? 'waiting'}{statusDetail ? ` · ${statusDetail}` : ''}
              </span>
            </div>

            {inviteUrl && (
              <div className="flex items-center gap-2 text-[11px] text-[#475569] break-all">
                <Link2 className="w-3.5 h-3.5 shrink-0 text-[#0284c7]" />
                <span>{inviteUrl}</span>
              </div>
            )}

            {remotePeer ? (
              <div className="px-3 py-2.5 rounded-lg bg-sky-100/90 border border-sky-400/45 flex items-center justify-between text-[12px] font-mono-tabular">
                <span className="font-semibold text-sky-900">{remotePeer.driverTag}</span>
                <span className="text-[#0f172a]">
                  L{Math.max(1, remotePeer.lapNumber)} · {Math.round(remotePeer.speedKmh)} km/h · {Math.round(remotePeer.progressT * 100)}%
                </span>
              </div>
            ) : (
              <p className="text-[11.5px] text-[#475569]">
                Once connected, your friend&apos;s live cyan dot and pace telemetry appear on track in the race HUD.
              </p>
            )}
          </div>
        )}
      </div>
    </ModalShell>
  );
};

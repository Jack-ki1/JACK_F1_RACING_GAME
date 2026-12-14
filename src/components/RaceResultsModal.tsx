import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, FastForward, Flag, Pause, Play, Rewind } from 'lucide-react';
import {
  exportLapTraceCsv,
  exportProfileBundle,
  exportReplayBundle,
  triggerCsvDownload,
  triggerJsonDownload,
} from '../persistence/exportImport';
import { formatLapTime } from '../persistence/lapStore';
import {
  ReplayBookmark,
  ReplayFrame,
  ReplayIncidentMarker,
  ReplayMetadata,
} from '../simulation/ReplayRecorder';
import {
  ChampionshipSeason,
  getPointsForPosition,
  QualiSessionResult,
} from '../domain/championship';
import { LEADERBOARD_CAVEAT, LeaderboardEntry } from '../input/signalingContract';
import { CarEraId, CircuitMeta, GameMode, LapTracePoint, RaceResultsSummary, TrackData, WeatherMode } from '../types/racing';
import { ModalShell } from '../ui/ModalShell';
import { useSpatialNavigation } from '../ui/spatialNav';

interface RaceResultsModalProps {
  circuit: CircuitMeta;
  loadedTrack?: TrackData | null;
  mode: GameMode;
  carEra?: CarEraId;
  weather?: WeatherMode;
  dailyDateKey?: string | null;
  summary: RaceResultsSummary;
  bestLapMs: number | null;
  replayFrames?: ReplayFrame[];
  replayIncidents?: ReplayIncidentMarker[];
  replayBookmarks?: ReplayBookmark[];
  replayMetadata?: ReplayMetadata;
  qualifyingResult?: QualiSessionResult | null;
  championshipSeason?: ChampionshipSeason | null;
  onStartGridFromQuali?: () => void;
  onNextRound?: () => void;
  onRaceAgain: () => void;
  onBackToPaddock: () => void;
}

const REPLAY_MAP_W = 640;
const REPLAY_MAP_H = 210;
const TRACE_CHART_W = 640;
const TRACE_CHART_H = 192;

export const RaceResultsModal: React.FC<RaceResultsModalProps> = ({
  circuit,
  loadedTrack = null,
  mode,
  carEra = '2026',
  weather = 'Dry',
  dailyDateKey = null,
  summary,
  bestLapMs,
  replayFrames = [],
  replayIncidents = [],
  replayBookmarks = [],
  replayMetadata,
  qualifyingResult = null,
  championshipSeason = null,
  onStartGridFromQuali,
  onNextRound,
  onRaceAgain,
  onBackToPaddock,
}) => {
  const { standings, lastLapMs } = { standings: summary.standings, lastLapMs: summary.lapTimeMs };
  const player = standings.find((s) => s.isPlayer);
  const pos = player?.position ?? 1;

  const [replayIdx, setReplayIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speedMult, setSpeedMult] = useState<0.5 | 1 | 2>(1);
  const modalBodyRef = useRef<HTMLDivElement | null>(null);
  const [driverTag, setDriverTag] = useState('DRV');
  const [boardEntries, setBoardEntries] = useState<LeaderboardEntry[]>([]);
  const [boardStatus, setBoardStatus] = useState<'idle' | 'loading' | 'submitting' | 'submitted' | 'offline'>('idle');
  const [boardError, setBoardError] = useState<string | null>(null);
  const [copiedDaily, setCopiedDaily] = useState(false);

  useSpatialNavigation({
    containerRef: modalBodyRef,
    enabled: true,
    onBack: onBackToPaddock,
  });

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ circuitId: circuit.id });
    if (dailyDateKey) params.set('dailyKey', dailyDateKey);
    setBoardStatus('loading');
    fetch(`/api/leaderboard?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('unavailable'))))
      .then((data: { entries?: LeaderboardEntry[] }) => {
        if (!active) return;
        setBoardEntries(Array.isArray(data.entries) ? data.entries : []);
        setBoardStatus('idle');
      })
      .catch(() => {
        if (!active) return;
        setBoardStatus('offline');
      });
    return () => {
      active = false;
    };
  }, [circuit.id, dailyDateKey]);

  useEffect(() => {
    setReplayIdx(0);
    setPlaying(false);
  }, [replayFrames]);

  useEffect(() => {
    if (!playing || replayFrames.length <= 1) return;
    const intervalMs = Math.max(20, Math.round(40 / speedMult));
    const id = window.setInterval(() => {
      setReplayIdx((prev) => {
        if (prev >= replayFrames.length - 1) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [playing, replayFrames.length, speedMult]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Enter' && document.activeElement?.tagName !== 'BUTTON') {
        e.preventDefault();
        onRaceAgain();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onRaceAgain]);

  const scrubbedFrame = replayFrames.length > 0 ? replayFrames[Math.min(replayIdx, replayFrames.length - 1)] : null;
  const maxSimMs = replayFrames.length > 0 ? replayFrames[replayFrames.length - 1].simTimeMs : 0;

  const replayCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const jumpToSimMs = useCallback(
    (targetMs: number) => {
      if (replayFrames.length === 0) return;
      let bestI = 0;
      let bestDiff = Infinity;
      for (let i = 0; i < replayFrames.length; i++) {
        const diff = Math.abs(replayFrames[i].simTimeMs - targetMs);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestI = i;
        }
      }
      setReplayIdx(bestI);
      setPlaying(false);
    },
    [replayFrames]
  );

  const traceCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const jumpToProgressT = useCallback(
    (targetT: number) => {
      if (replayFrames.length === 0) return;
      let bestI = 0;
      let bestDiff = Infinity;
      for (let i = 0; i < replayFrames.length; i++) {
        const pCar = replayFrames[i].cars.find((c) => c.id === 'player');
        if (!pCar || typeof pCar.progressT !== 'number') continue;
        const diff = Math.abs(pCar.progressT - targetT);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestI = i;
        }
      }
      setReplayIdx(bestI);
      setPlaying(false);
    },
    [replayFrames]
  );

  const primaryTrace = useMemo<LapTracePoint[]>(() => {
    if (summary.lastLapTrace && summary.lastLapTrace.length >= 4) {
      return summary.lastLapTrace;
    }
    if (summary.bestLapTrace && summary.bestLapTrace.length >= 4) {
      return summary.bestLapTrace;
    }
    if (replayFrames.length >= 6) {
      const pts: LapTracePoint[] = [];
      const stride = Math.max(1, Math.floor(replayFrames.length / 100));
      for (let i = 0; i < replayFrames.length; i += stride) {
        const pCar = replayFrames[i].cars.find((c) => c.id === 'player');
        if (!pCar) continue;
        pts.push({
          tNorm:
            typeof pCar.progressT === 'number'
              ? pCar.progressT
              : i / Math.max(1, replayFrames.length - 1),
          elapsedMs: replayFrames[i].simTimeMs,
          speedKmh: pCar.speedKmh,
          throttle: pCar.throttle ?? 0,
          brake: pCar.brake ?? 0,
          gear: pCar.gear,
          ersActive: pCar.ersActive,
          drsOpen: pCar.drsOpen,
        });
      }
      if (pts.length >= 4) return pts;
    }
    return [];
  }, [summary.lastLapTrace, summary.bestLapTrace, replayFrames]);

  const referenceTrace = useMemo<LapTracePoint[] | null>(() => {
    if (
      summary.bestLapTrace &&
      summary.bestLapTrace.length >= 4 &&
      summary.lastLapTrace &&
      summary.lastLapTrace.length >= 4 &&
      summary.bestLapTrace !== summary.lastLapTrace
    ) {
      return summary.bestLapTrace;
    }
    return null;
  }, [summary.bestLapTrace, summary.lastLapTrace]);

  const traceStats = useMemo(() => {
    if (primaryTrace.length === 0) return null;
    let maxSpeed = 0;
    let minCorner = Infinity;
    let fullThrottleCount = 0;
    let brakingCount = 0;
    for (let i = 0; i < primaryTrace.length; i++) {
      const p = primaryTrace[i];
      if (p.speedKmh > maxSpeed) maxSpeed = p.speedKmh;
      if (p.speedKmh > 12 && p.speedKmh < minCorner) minCorner = p.speedKmh;
      if (p.throttle >= 0.92) fullThrottleCount++;
      if (p.brake >= 0.25) brakingCount++;
    }
    return {
      maxSpeed: Math.round(maxSpeed),
      minCorner: Number.isFinite(minCorner) ? Math.round(minCorner) : 0,
      fullThrottlePct: Math.round((fullThrottleCount / primaryTrace.length) * 100),
      brakingPct: Math.round((brakingCount / primaryTrace.length) * 100),
    };
  }, [primaryTrace]);

  const sortedReplayCars = useMemo(() => {
    if (!scrubbedFrame) return [];
    return [...scrubbedFrame.cars].sort((a, b) => (a.id === 'player' ? -1 : b.id === 'player' ? 1 : b.speedKmh - a.speedKmh));
  }, [scrubbedFrame]);

  const trackProjection = useMemo(() => {
    const pts: { x: number; z: number }[] = [];
    if (loadedTrack && loadedTrack.samples.length > 0) {
      const step = Math.max(1, Math.floor(loadedTrack.samples.length / 260));
      for (let i = 0; i < loadedTrack.samples.length; i += step) {
        const p = loadedTrack.samples[i].position;
        pts.push({ x: p.x, z: p.z });
      }
    } else if (replayFrames.length > 0) {
      for (let i = 0; i < replayFrames.length; i++) {
        const pc = replayFrames[i].cars.find((c) => c.id === 'player') ?? replayFrames[i].cars[0];
        if (pc) pts.push({ x: pc.x, z: pc.z });
      }
    }
    if (pts.length < 2) return null;

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      if (pts[i].x < minX) minX = pts[i].x;
      if (pts[i].x > maxX) maxX = pts[i].x;
      if (pts[i].z < minZ) minZ = pts[i].z;
      if (pts[i].z > maxZ) maxZ = pts[i].z;
    }

    const spanX = Math.max(20, maxX - minX);
    const spanZ = Math.max(20, maxZ - minZ);
    const padX = 34;
    const padY = 22;
    const scale = Math.min((REPLAY_MAP_W - padX * 2) / spanX, (REPLAY_MAP_H - padY * 2) / spanZ);
    const ox = (REPLAY_MAP_W - spanX * scale) * 0.5;
    const oy = (REPLAY_MAP_H - spanZ * scale) * 0.5;

    const toCanvas = (wx: number, wz: number): [number, number] => [
      (wx - minX) * scale + ox,
      (wz - minZ) * scale + oy,
    ];

    const ribbonPts = pts.map((p) => toCanvas(p.x, p.z));

    const pitPts: [number, number][] = [];
    if (loadedTrack?.design && loadedTrack.design.pitPath.length >= 2 && loadedTrack.samples.length > 0) {
      const samples = loadedTrack.samples;
      for (const node of loadedTrack.design.pitPath) {
        const sIdx = Math.floor((((node.sRatio % 1) + 1) % 1) * samples.length) % samples.length;
        const smp = samples[sIdx];
        const wx = smp.position.x + smp.right.x * node.lateralOffsetM;
        const wz = smp.position.z + smp.right.z * node.lateralOffsetM;
        pitPts.push(toCanvas(wx, wz));
      }
    }

    const sfNormalVec = loadedTrack?.samples[0]?.right;
    const sfStart = loadedTrack?.samples[0]?.position;
    const sfBar: [[number, number], [number, number]] | null =
      sfStart && sfNormalVec
        ? [
            toCanvas(sfStart.x - sfNormalVec.x * 11, sfStart.z - sfNormalVec.z * 11),
            toCanvas(sfStart.x + sfNormalVec.x * 11, sfStart.z + sfNormalVec.z * 11),
          ]
        : null;

    return { toCanvas, ribbonPts, pitPts, sfBar };
  }, [loadedTrack, replayFrames]);

  const incidentPins = useMemo(() => {
    if (!trackProjection || replayFrames.length === 0 || replayIncidents.length === 0) return [];
    return replayIncidents.slice(0, 10).map((inc) => {
      let bestFrame = replayFrames[0];
      let bestDiff = Infinity;
      for (let i = 0; i < replayFrames.length; i++) {
        const diff = Math.abs(replayFrames[i].simTimeMs - inc.simTimeMs);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestFrame = replayFrames[i];
        }
      }
      const pCar = bestFrame.cars.find((c) => c.id === 'player') ?? bestFrame.cars[0];
      const [cx, cy] = pCar ? trackProjection.toCanvas(pCar.x, pCar.z) : [REPLAY_MAP_W * 0.5, REPLAY_MAP_H * 0.5];
      return { simTimeMs: inc.simTimeMs, label: inc.label, cx, cy };
    });
  }, [trackProjection, replayFrames, replayIncidents]);

  useEffect(() => {
    const canvas = replayCanvasRef.current;
    if (!canvas || !trackProjection || !scrubbedFrame) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, REPLAY_MAP_W, REPLAY_MAP_H);

    // Background telemetry slate
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, REPLAY_MAP_W, REPLAY_MAP_H);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    for (let gx = 40; gx < REPLAY_MAP_W; gx += 40) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, REPLAY_MAP_H);
      ctx.stroke();
    }
    for (let gy = 35; gy < REPLAY_MAP_H; gy += 35) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(REPLAY_MAP_W, gy);
      ctx.stroke();
    }

    // Track ribbon
    const { ribbonPts, pitPts, sfBar, toCanvas } = trackProjection;
    if (ribbonPts.length >= 2) {
      ctx.beginPath();
      ctx.moveTo(ribbonPts[0][0], ribbonPts[0][1]);
      for (let i = 1; i < ribbonPts.length; i++) {
        ctx.lineTo(ribbonPts[i][0], ribbonPts[i][1]);
      }
      if (loadedTrack) ctx.closePath();

      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 9;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 3.5;
      ctx.stroke();
    }

    // Pit lane corridor overlay
    if (pitPts.length >= 2) {
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(pitPts[0][0], pitPts[0][1]);
      for (let i = 1; i < pitPts.length; i++) {
        ctx.lineTo(pitPts[i][0], pitPts[i][1]);
      }
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.restore();
    }

    // Start/finish line
    if (sfBar) {
      ctx.beginPath();
      ctx.moveTo(sfBar[0][0], sfBar[0][1]);
      ctx.lineTo(sfBar[1][0], sfBar[1][1]);
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 2.6;
      ctx.stroke();
    }

    // Clickable incident pins
    for (let i = 0; i < incidentPins.length; i++) {
      const pin = incidentPins[i];
      ctx.beginPath();
      ctx.arc(pin.cx, pin.cy, 6, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(245, 158, 11, 0.28)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(pin.cx, pin.cy, 3.3, 0, Math.PI * 2);
      ctx.fillStyle = '#f59e0b';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Rival cars first, player on top
    for (let i = 0; i < scrubbedFrame.cars.length; i++) {
      const car = scrubbedFrame.cars[i];
      if (car.id === 'player') continue;
      const [cx, cy] = toCanvas(car.x, car.z);
      ctx.beginPath();
      ctx.arc(cx, cy, 3.8, 0, Math.PI * 2);
      ctx.fillStyle = '#94a3b8';
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    const playerCar = scrubbedFrame.cars.find((c) => c.id === 'player');
    if (playerCar) {
      const [px, py] = toCanvas(playerCar.x, playerCar.z);
      const hx = Math.sin(playerCar.heading) * 9;
      const hz = Math.cos(playerCar.heading) * 9;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + hx, py + hz);
      ctx.strokeStyle = '#fca5a5';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(px, py, 5.8, 0, Math.PI * 2);
      ctx.fillStyle = '#dc2626';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      const tag = `YOU · ${playerCar.speedKmh} km/h`;
      ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      const tw = ctx.measureText(tag).width + 10;
      const tx = Math.min(REPLAY_MAP_W - tw - 6, Math.max(6, px + 10));
      const ty = Math.max(18, py - 8);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.fillRect(tx, ty - 12, tw, 16);
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(tag, tx + 5, ty);
    }
  }, [loadedTrack, scrubbedFrame, trackProjection, incidentPins]);

  const handleReplayCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = replayCanvasRef.current;
    if (!canvas || incidentPins.length === 0) return;
    const rect = canvas.getBoundingClientRect();
    const clickX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * REPLAY_MAP_W;
    const clickY = ((e.clientY - rect.top) / Math.max(1, rect.height)) * REPLAY_MAP_H;
    let closestPin: (typeof incidentPins)[number] | null = null;
    let bestDist = 18;
    for (const pin of incidentPins) {
      const d = Math.hypot(pin.cx - clickX, pin.cy - clickY);
      if (d < bestDist) {
        bestDist = d;
        closestPin = pin;
      }
    }
    if (closestPin) {
      jumpToSimMs(closestPin.simTimeMs);
    }
  };

  useEffect(() => {
    const canvas = traceCanvasRef.current;
    if (!canvas || primaryTrace.length < 2) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = TRACE_CHART_W;
    const H = TRACE_CHART_H;
    const padL = 36;
    const padR = 12;
    const plotW = W - padL - padR;
    const speedTop = 14;
    const speedBot = 114;
    const pedalTop = 128;
    const pedalBot = 174;
    const maxSpeedScale = 360;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, W, H);

    // Distance & speed grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = 1;
    ctx.font = '500 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#64748b';
    for (const spd of [100, 200, 300]) {
      const y = speedBot - (spd / maxSpeedScale) * (speedBot - speedTop);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(W - padR, y);
      ctx.stroke();
      ctx.fillText(String(spd), 6, y + 3);
    }
    for (let q = 0; q <= 4; q++) {
      const x = padL + (q / 4) * plotW;
      ctx.beginPath();
      ctx.moveTo(x, speedTop);
      ctx.lineTo(x, pedalBot);
      ctx.stroke();
      ctx.fillText(`${q * 25}%`, Math.min(W - 26, x - 8), H - 4);
    }

    const xFor = (i: number, pt: LapTracePoint, total: number): number => {
      const hasNorm = Number.isFinite(pt.tNorm) && primaryTrace[primaryTrace.length - 1].tNorm > primaryTrace[0].tNorm;
      const frac = hasNorm ? pt.tNorm : i / Math.max(1, total - 1);
      return padL + Math.max(0, Math.min(1, frac)) * plotW;
    };

    // DRS open ribbon along top border
    ctx.fillStyle = '#06b6d4';
    for (let i = 0; i < primaryTrace.length - 1; i++) {
      if (!primaryTrace[i].drsOpen) continue;
      const x0 = xFor(i, primaryTrace[i], primaryTrace.length);
      const x1 = xFor(i + 1, primaryTrace[i + 1], primaryTrace.length);
      ctx.fillRect(x0, 5, Math.max(2, x1 - x0), 3);
    }

    // Reference best lap speed overlay (dashed emerald)
    if (referenceTrace && referenceTrace.length >= 2) {
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      for (let i = 0; i < referenceTrace.length; i++) {
        const pt = referenceTrace[i];
        const x = padL + Math.max(0, Math.min(1, pt.tNorm)) * plotW;
        const y = speedBot - Math.min(1, pt.speedKmh / maxSpeedScale) * (speedBot - speedTop);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.85)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
    }

    // Primary lap speed trace (sky blue)
    ctx.beginPath();
    for (let i = 0; i < primaryTrace.length; i++) {
      const pt = primaryTrace[i];
      const x = xFor(i, pt, primaryTrace.length);
      const y = speedBot - Math.min(1, pt.speedKmh / maxSpeedScale) * (speedBot - speedTop);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Throttle trace (green)
    ctx.beginPath();
    for (let i = 0; i < primaryTrace.length; i++) {
      const pt = primaryTrace[i];
      const x = xFor(i, pt, primaryTrace.length);
      const y = pedalBot - Math.max(0, Math.min(1, pt.throttle)) * (pedalBot - pedalTop);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#22c55e';
    ctx.lineWidth = 1.7;
    ctx.stroke();

    // Brake trace (red)
    ctx.beginPath();
    for (let i = 0; i < primaryTrace.length; i++) {
      const pt = primaryTrace[i];
      const x = xFor(i, pt, primaryTrace.length);
      const y = pedalBot - Math.max(0, Math.min(1, pt.brake)) * (pedalBot - pedalTop);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 1.7;
    ctx.stroke();

    // Pedal labels
    ctx.fillStyle = '#22c55e';
    ctx.fillText('THR', 6, pedalTop + 10);
    ctx.fillStyle = '#ef4444';
    ctx.fillText('BRK', 6, pedalBot - 2);

    // Sync cursor from scrubbed replay frame
    const pCar = scrubbedFrame?.cars.find((c) => c.id === 'player');
    if (pCar && typeof pCar.progressT === 'number') {
      const cx = padL + Math.max(0, Math.min(1, pCar.progressT)) * plotW;
      ctx.beginPath();
      ctx.moveTo(cx, speedTop - 4);
      ctx.lineTo(cx, pedalBot + 2);
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.8)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }, [primaryTrace, referenceTrace, scrubbedFrame]);

  const handleTraceCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = traceCanvasRef.current;
    if (!canvas || replayFrames.length === 0) return;
    const rect = canvas.getBoundingClientRect();
    const clickX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * TRACE_CHART_W;
    const padL = 36;
    const padR = 12;
    const frac = Math.max(0, Math.min(1, (clickX - padL) / (TRACE_CHART_W - padL - padR)));
    jumpToProgressT(frac);
  };

  return (
    <ModalShell
      titleId="results-modal-title"
      maxWidthClass="max-w-[820px]"
      backdropClass="bg-black/55"
      onClose={onBackToPaddock}
    >
      <div ref={modalBodyRef} className="p-4 sm:p-7 overflow-y-auto gorace-scroll">
        <div className="flex items-start justify-between gap-3 sm:gap-4">
          <div className="min-w-0">
            <div className="text-[10px] sm:text-[11px] font-medium tracking-[0.12em] uppercase text-[#5b6269]">
              {circuit.gpName} ·{' '}
              {mode === 'free'
                ? 'FREE MODE SESSION'
                : mode === 'timetrial'
                  ? 'TIME TRIAL RESULT'
                  : 'CHECKERED FLAG — RACE END'}
            </div>
            <h2 id="results-modal-title" className="mt-1 text-[24px] sm:text-[36px] font-light tracking-[-0.02em] leading-tight">
              {mode === 'free'
                ? 'Free Practice Complete'
                : mode === 'timetrial'
                  ? 'Time Trial Complete'
                  : pos === 1
                    ? 'Grand Prix Winner'
                    : `Finished P${pos}`}
            </h2>
            <p className="mt-1 text-[13px] text-[#4c5258]">
              {circuit.name} · {circuit.country} · {circuit.lengthKm.toFixed(2)} km
            </p>
          </div>

          <div className="text-right font-mono-tabular shrink-0">
            <div className="text-[11px] uppercase tracking-wider text-[#5b6269]">Fastest Lap</div>
            <div className="text-[20px] font-semibold">
              {formatLapTime(bestLapMs ?? lastLapMs)}
            </div>
            <div className="text-[11.5px] text-[#4c5258] mt-0.5">
              Total {formatLapTime(summary.totalRaceMs)}
            </div>
          </div>
        </div>

        {/* Session Telemetry Breakdown */}
        <div className="mt-5 grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          {[
            { label: 'Top Speed', val: <>{summary.topSpeedKmh} <span className="text-[11px] font-normal">km/h</span></> },
            { label: 'Overtakes', val: `+${summary.overtakes}` },
            { label: 'Pit Stops', val: summary.pitStops },
            { label: 'Tire Life', val: `${summary.remainingTireWear}%` },
            { label: 'Penalties', val: `+${summary.penaltySeconds ?? 0}s` },
          ].map((c) => (
            <div key={c.label} className="rounded-[14px] bg-white/60 p-3">
              <div className="text-[10.5px] uppercase tracking-wider text-[#5b6269]">{c.label}</div>
              <div className="text-[17px] font-semibold font-mono-tabular mt-0.5">{c.val}</div>
            </div>
          ))}
        </div>

        {/* Reaction, Limits & Theoretical Best Row */}
        <div className="mt-3 flex flex-wrap items-center gap-3 text-[11.5px] text-[#4c5258] font-mono-tabular">
          {summary.reactionTimeMs !== null && summary.reactionTimeMs !== undefined && (
            <span>
              Start Reaction: <strong className="text-[#1a1d20]">{Math.round(summary.reactionTimeMs)} ms</strong>
              {summary.jumpStart ? ' (Jump Start +5s)' : ''}
            </span>
          )}
          {summary.theoreticalBestMs ? (
            <span>
              · Theoretical Best: <strong className="text-[#1a1d20]">{formatLapTime(summary.theoreticalBestMs)}</strong>
            </span>
          ) : null}
          {typeof summary.trackLimitWarnings === 'number' && (
            <span>· Track Warnings: {summary.trackLimitWarnings}</span>
          )}
          {typeof summary.damagePct === 'number' && (
            <span>· Chassis Damage: {Math.round(summary.damagePct)}%</span>
          )}
        </div>

        {/* Fast-F1 Style Distance Telemetry Trace */}
        {primaryTrace.length >= 4 && traceStats && (
          <div className="mt-4 rounded-[14px] bg-white/60 p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[12px] font-semibold">Lap Distance Telemetry</span>
                <span className="text-[10.5px] font-mono-tabular text-[#5b6269]">
                  Max {traceStats.maxSpeed} km/h · Min {traceStats.minCorner} km/h · Full Thr {traceStats.fullThrottlePct}% · Brake {traceStats.brakingPct}%
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 text-[10.5px] font-mono-tabular text-[#4c5258]">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-0.5 bg-[#38bdf8] inline-block" /> Speed
                </span>
                {referenceTrace && (
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-0.5 bg-[#34d399] inline-block" /> Best Ref
                  </span>
                )}
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-0.5 bg-[#22c55e] inline-block" /> Throttle
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-0.5 bg-[#ef4444] inline-block" /> Brake
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-0.5 bg-[#06b6d4] inline-block" /> DRS
                </span>
              </div>
            </div>
            <div className="rounded-xl overflow-hidden border border-black/10 bg-[#0f172a]">
              <canvas
                ref={traceCanvasRef}
                width={TRACE_CHART_W}
                height={TRACE_CHART_H}
                onClick={handleTraceCanvasClick}
                aria-label="Distance-indexed Lap Telemetry Chart"
                className="w-full h-[155px] sm:h-[185px] block cursor-pointer"
              />
            </div>
          </div>
        )}

        {/* Replay Telemetry Scrubber & Export */}
        {replayFrames.length > 0 && scrubbedFrame && (
          <div className="mt-4 rounded-[14px] bg-white/60 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[12px] font-semibold">
                Replay Telemetry ({formatLapTime(scrubbedFrame.simTimeMs)} / {formatLapTime(maxSimMs)})
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => jumpToSimMs(Math.max(0, scrubbedFrame.simTimeMs - 5000))}
                  aria-label="Rewind 5 seconds"
                  className="p-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg bg-black/[0.07] hover:bg-black/[0.13] cursor-pointer"
                >
                  <Rewind className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setPlaying((p) => !p)}
                  aria-label={playing ? 'Pause replay' : 'Play replay'}
                  className="px-3.5 min-h-[40px] rounded-lg bg-[#1a1d20] text-white text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{playing ? 'Pause' : 'Play'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => jumpToSimMs(Math.min(maxSimMs, scrubbedFrame.simTimeMs + 5000))}
                  aria-label="Fast forward 5 seconds"
                  className="p-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg bg-black/[0.07] hover:bg-black/[0.13] cursor-pointer"
                >
                  <FastForward className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setSpeedMult((s) => (s === 1 ? 2 : s === 2 ? 0.5 : 1))}
                  className="px-3 min-h-[40px] rounded-lg bg-black/[0.07] text-[11px] font-mono-tabular font-semibold cursor-pointer"
                >
                  {speedMult}x
                </button>
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-black/[0.08] text-[10.5px] font-semibold">
                  <Flag className="w-3 h-3" />
                  {scrubbedFrame.flagState}
                </span>
              </div>
            </div>

            {trackProjection && (
              <div className="relative rounded-xl overflow-hidden border border-black/10 bg-[#0f172a]">
                <canvas
                  ref={replayCanvasRef}
                  width={REPLAY_MAP_W}
                  height={REPLAY_MAP_H}
                  onClick={handleReplayCanvasClick}
                  aria-label="2D Top-Down Track Replay Plotter"
                  className="w-full h-[140px] sm:h-[200px] block cursor-pointer"
                />
                {incidentPins.length > 0 && (
                  <div className="absolute bottom-1.5 right-2 text-[10px] text-amber-300/90 bg-black/55 px-2 py-0.5 rounded pointer-events-none">
                    Click amber incident pins to jump
                  </div>
                )}
              </div>
            )}

            <input
              type="range"
              aria-label="Replay timeline scrubber"
              min={0}
              max={Math.max(0, replayFrames.length - 1)}
              step={1}
              value={replayIdx}
              onChange={(e) => {
                setPlaying(false);
                setReplayIdx(+e.target.value);
              }}
              className="w-full accent-[#1a1d20] cursor-pointer"
            />

            <div className="flex flex-wrap gap-2 text-[11px] font-mono-tabular">
              {sortedReplayCars.slice(0, 5).map((car) => (
                <span
                  key={car.id}
                  className={`px-2 py-0.5 rounded-md ${
                    car.id === 'player' ? 'bg-[#dc2626] text-white font-semibold' : 'bg-black/[0.06] text-[#1a1d20]'
                  }`}
                >
                  {car.id === 'player' ? 'YOU' : car.id.toUpperCase()} · {car.speedKmh} km/h · G{car.gear}
                  {car.id === 'player' && typeof car.throttle === 'number'
                    ? ` · THR ${Math.round(car.throttle * 100)}%`
                    : ''}
                  {car.id === 'player' && typeof car.brake === 'number' && car.brake > 0.04
                    ? ` · BRK ${Math.round(car.brake * 100)}%`
                    : ''}
                  {car.drsOpen ? ' · DRS' : ''}
                </span>
              ))}
            </div>

            {(replayIncidents.length > 0 || replayBookmarks.length > 0) && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {replayIncidents.slice(0, 6).map((inc, i) => (
                  <button
                    key={`inc-${i}`}
                    type="button"
                    onClick={() => jumpToSimMs(inc.simTimeMs)}
                    className="px-2 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-950 text-[10.5px] font-medium cursor-pointer"
                  >
                    {formatLapTime(inc.simTimeMs)} · {inc.label}
                  </button>
                ))}
                {replayBookmarks.slice(0, 4).map((bm, i) => (
                  <button
                    key={`bm-${i}`}
                    type="button"
                    onClick={() => jumpToSimMs(bm.simTimeMs)}
                    className="px-2 py-1 rounded-lg bg-sky-100 hover:bg-sky-200 text-sky-950 text-[10.5px] font-medium cursor-pointer"
                  >
                    {bm.label} ({bm.cameraMode})
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {qualifyingResult && (
          <div className="mt-4 rounded-[14px] bg-white/75 p-4 border border-black/[0.07]">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <div>
                <div className="text-[11px] uppercase tracking-[0.16em] text-[#5b6269] font-semibold">
                  Qualifying Classification
                </div>
                <div className="text-[14px] font-bold text-[#1a1d20]">
                  Grid Slot P{qualifyingResult.playerPosition} · {formatLapTime(qualifyingResult.playerLapMs)}
                </div>
              </div>
              {onStartGridFromQuali && (
                <button
                  type="button"
                  onClick={onStartGridFromQuali}
                  className="px-4 min-h-[40px] rounded-full bg-[#dc2626] hover:bg-[#b91c1c] text-white text-[12.5px] font-semibold cursor-pointer"
                >
                  Start Grand Prix Grid →
                </button>
              )}
            </div>
            <div className="max-h-[180px] overflow-y-auto divide-y divide-black/[0.06] rounded-[10px] bg-white/65">
              {qualifyingResult.entries.map((entry) => (
                <div
                  key={entry.id}
                  className={`px-3 py-1.5 flex items-center justify-between text-[12.5px] ${
                    entry.isPlayer ? 'bg-rose-50/90 font-semibold' : ''
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className="w-6 text-right font-mono-tabular text-[#5b6269]">P{entry.position}</span>
                    <span className="w-1.5 h-3.5 rounded-full" style={{ backgroundColor: entry.color }} />
                    <span>{entry.name}</span>
                  </div>
                  <span className="font-mono-tabular text-[12px] text-[#3d4349]">
                    {entry.position === 1 ? formatLapTime(entry.bestLapMs) : `+${(entry.gapMs / 1000).toFixed(3)}s`}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {!qualifyingResult && mode === 'grandprix' && standings.length > 0 && (
          <div className="mt-4 max-h-[220px] overflow-y-auto gorace-scroll rounded-[14px] bg-white/55 divide-y divide-black/[0.06]">
            {standings.map((row) => {
              const pts = getPointsForPosition(row.position);
              return (
                <div
                  key={row.id}
                  className={`px-4 py-2 flex items-center justify-between text-[13px] ${
                    row.isPlayer ? 'bg-white font-semibold' : ''
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="w-6 text-right font-mono-tabular text-[#5b6269]">
                      {row.position}
                    </span>
                    <span
                      className="w-1.5 h-4 rounded-full"
                      style={{ backgroundColor: row.color }}
                    />
                    <span>{row.name}</span>
                  </div>
                  <div className="flex items-center gap-3 font-mono-tabular text-[12px] text-[#4c5258]">
                    {pts > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-black/[0.06] text-[#1a1d20] text-[10.5px] font-semibold">
                        +{pts} pts
                      </span>
                    )}
                    <span>
                      {row.position === 1
                        ? row.finishTimeMs
                          ? formatLapTime(row.finishTimeMs)
                          : 'Leader'
                        : `+${row.gapSeconds.toFixed(2)}s`}
                      {row.penaltySeconds && row.penaltySeconds > 0 ? ` (+${row.penaltySeconds}s)` : ''}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {!qualifyingResult && championshipSeason && (
          <div className="mt-4 rounded-[14px] bg-white/75 p-4 border border-black/[0.07]">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <div>
                <div className="text-[11px] uppercase tracking-[0.16em] text-[#5b6269] font-semibold">
                  {championshipSeason.title} · Round {Math.min(championshipSeason.currentRoundIndex, championshipSeason.totalRounds)} / {championshipSeason.totalRounds}
                </div>
                <div className="text-[14px] font-bold text-[#1a1d20]">
                  {championshipSeason.completed ? 'Championship Final Standings' : 'Drivers Standings'}
                </div>
              </div>
              {!championshipSeason.completed && onNextRound && (
                <button
                  type="button"
                  onClick={onNextRound}
                  className="px-4 min-h-[40px] rounded-full bg-[#1a1d20] hover:bg-black text-white text-[12.5px] font-semibold cursor-pointer"
                >
                  Next Round →
                </button>
              )}
            </div>
            <div className="max-h-[175px] overflow-y-auto divide-y divide-black/[0.06] rounded-[10px] bg-white/65">
              {championshipSeason.standings.map((drv, i) => {
                const leaderPts = championshipSeason.standings[0]?.points ?? 0;
                const gapPts = leaderPts - drv.points;
                return (
                  <div
                    key={drv.id}
                    className={`px-3 py-1.5 flex items-center justify-between text-[12.5px] ${
                      drv.isPlayer ? 'bg-rose-50/90 font-semibold' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="w-6 text-right font-mono-tabular text-[#5b6269]">P{i + 1}</span>
                      <span className="w-1.5 h-3.5 rounded-full" style={{ backgroundColor: drv.color }} />
                      <span>{drv.name}</span>
                      {drv.wins > 0 && (
                        <span className="text-[10px] text-[#5b6269]">({drv.wins}W)</span>
                      )}
                    </div>
                    <span className="font-mono-tabular text-[12px] text-[#1a1d20]">
                      {drv.points} pts {i > 0 ? `(-${gapPts})` : '· Leader'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Honour-System Unverified Leaderboard */}
        {!qualifyingResult && (
          <div className="mt-4 rounded-[14px] bg-white/70 p-3.5 border border-black/[0.08] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[11px] uppercase tracking-[0.14em] font-semibold text-[#5b6269]">
                  Global Board · Unverified (Honour System)
                  {dailyDateKey ? ` · Daily ${dailyDateKey}` : ''}
                </div>
                <p className="text-[10.5px] text-[#555b62] mt-0.5">{LEADERBOARD_CAVEAT}</p>
              </div>
              {dailyDateKey && (
                <button
                  type="button"
                  onClick={() => {
                    const url = `${window.location.origin}/?daily=${dailyDateKey}`;
                    void navigator.clipboard?.writeText(url).catch(() => {});
                    setCopiedDaily(true);
                    window.setTimeout(() => setCopiedDaily(false), 1800);
                  }}
                  className="px-3 min-h-[34px] rounded-lg bg-black/[0.07] hover:bg-black/[0.13] text-[11px] font-medium cursor-pointer"
                >
                  {copiedDaily ? 'Daily Link Copied' : 'Copy Daily Link'}
                </button>
              )}
            </div>

            {(bestLapMs ?? lastLapMs) !== null && boardStatus !== 'offline' && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  maxLength={12}
                  value={driverTag}
                  onChange={(e) => setDriverTag(e.target.value.toUpperCase())}
                  placeholder="TAG"
                  aria-label="Driver Tag (3-12 characters)"
                  className="w-28 px-2.5 min-h-[36px] rounded-lg bg-white border border-black/15 font-mono-tabular text-[12px] uppercase"
                />
                <button
                  type="button"
                  disabled={boardStatus === 'submitting' || boardStatus === 'submitted'}
                  onClick={() => {
                    const lapMs = summary.lapTimeMs ?? bestLapMs;
                    if (!lapMs) return;
                    setBoardError(null);
                    setBoardStatus('submitting');
                    fetch('/api/leaderboard', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        circuitId: circuit.id,
                        driverTag,
                        lapTimeMs: lapMs,
                        carEra,
                        weather,
                        dailyKey: dailyDateKey ?? undefined,
                        trace: primaryTrace.slice(0, 60).map((p) => ({
                          t: Number(p.tNorm.toFixed(3)),
                          s: Math.round(p.speedKmh),
                        })),
                      }),
                    })
                      .then(async (res) => {
                        const payload = (await res.json()) as {
                          ok?: boolean;
                          error?: string;
                          entries?: LeaderboardEntry[];
                        };
                        if (!res.ok || !payload.ok) {
                          throw new Error(payload.error ?? 'Submission rejected');
                        }
                        if (Array.isArray(payload.entries)) setBoardEntries(payload.entries);
                        setBoardStatus('submitted');
                      })
                      .catch((err: Error) => {
                        setBoardError(err.message || 'Unable to submit lap');
                        setBoardStatus('idle');
                      });
                  }}
                  className="px-3.5 min-h-[36px] rounded-lg bg-[#1a1d20] hover:bg-black disabled:opacity-50 text-white text-[11.5px] font-semibold cursor-pointer"
                >
                  {boardStatus === 'submitted'
                    ? 'Submitted'
                    : boardStatus === 'submitting'
                      ? 'Submitting…'
                      : `Submit ${formatLapTime(summary.lapTimeMs ?? bestLapMs)}`}
                </button>
                {boardError && <span className="text-[11px] text-red-600">{boardError}</span>}
              </div>
            )}

            {boardStatus === 'offline' ? (
              <div className="text-[11.5px] text-[#555b62]">
                Leaderboard unavailable offline — local lap record remains saved.
              </div>
            ) : boardEntries.length > 0 ? (
              <div className="max-h-[125px] overflow-y-auto divide-y divide-black/[0.06] rounded-[10px] bg-white/75 text-[11.5px]">
                {boardEntries.slice(0, 8).map((entry, idx) => (
                  <div key={entry.id} className="px-3 py-1.5 flex items-center justify-between">
                    <div className="flex items-center gap-2 font-mono-tabular">
                      <span className="text-[#5b6269] w-5">#{idx + 1}</span>
                      <span className="font-semibold text-[#1a1d20]">{entry.driverTag}</span>
                      <span className="text-[10.5px] text-[#5b6269]">
                        {entry.carEra} · {entry.weather}
                      </span>
                    </div>
                    <span className="font-mono-tabular font-semibold text-[#1a1d20]">
                      {formatLapTime(entry.lapTimeMs)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-[11px] text-[#5b6269]">
                {boardStatus === 'loading' ? 'Loading times…' : 'No honour-system laps posted yet.'}
              </div>
            )}
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {[
              primaryTrace.length >= 2
                ? {
                    label: 'Export CSV',
                    onClick: () =>
                      triggerCsvDownload(
                        `jack-race-telemetry-${circuit.id}.csv`,
                        exportLapTraceCsv(circuit.id, carEra, primaryTrace)
                      ),
                  }
                : null,
              replayFrames.length > 0 && replayMetadata
                ? {
                    label: 'Export Replay',
                    onClick: () =>
                      triggerJsonDownload(
                        `jack-race-replay-${circuit.id}.json`,
                        exportReplayBundle(replayMetadata, replayIncidents, replayFrames)
                      ),
                  }
                : null,
              {
                label: 'Export Profile',
                onClick: () => triggerJsonDownload('jack-race-profile.json', exportProfileBundle()),
              },
            ]
              .filter((b): b is { label: string; onClick: () => void } => Boolean(b))
              .map((b) => (
                <button
                  key={b.label}
                  type="button"
                  onClick={b.onClick}
                  className="px-4 min-h-[42px] rounded-full bg-black/[0.07] hover:bg-black/[0.13] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{b.label}</span>
                </button>
              ))}
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBackToPaddock}
              className="px-5 min-h-[44px] rounded-full bg-black/[0.08] hover:bg-black/[0.14] text-[13.5px] font-medium transition-colors cursor-pointer"
            >
              Back to Paddock
            </button>
            {qualifyingResult && onStartGridFromQuali ? (
              <button
                type="button"
                onClick={onStartGridFromQuali}
                className="px-6 min-h-[44px] rounded-full bg-[#dc2626] hover:bg-[#b91c1c] text-white text-[13.5px] font-semibold transition-colors cursor-pointer"
              >
                Start Grid P{qualifyingResult.playerPosition} ↵
              </button>
            ) : !qualifyingResult && championshipSeason && !championshipSeason.completed && onNextRound ? (
              <button
                type="button"
                onClick={onNextRound}
                className="px-6 min-h-[44px] rounded-full bg-[#dc2626] hover:bg-[#b91c1c] text-white text-[13.5px] font-semibold transition-colors cursor-pointer"
              >
                Next Round ↵
              </button>
            ) : (
              <button
                type="button"
                onClick={onRaceAgain}
                className="px-6 min-h-[44px] rounded-full bg-[#dc2626] hover:bg-[#b91c1c] text-white text-[13.5px] font-semibold transition-colors cursor-pointer"
              >
                Race Again ↵
              </button>
            )}
          </div>
        </div>
      </div>
    </ModalShell>
  );
};

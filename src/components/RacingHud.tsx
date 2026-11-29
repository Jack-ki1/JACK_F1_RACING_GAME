import React, { useEffect, useMemo, useState } from 'react';
import {
  Gauge,
  Ghost,
  Mic,
  Moon,
  Pause,
  Play,
  Radio,
  Send,
  Sun,
  Trophy,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import { formatLapTime, formatSectorTime } from '../services/lapStorage';
import {
  CameraMode,
  CircuitMeta,
  GameSettings,
  HudTelemetry,
  LiveryOption,
  SectorDeltaColor,
  TimePreset,
  TrackData,
} from '../types/racing';
import { OnScreenSteeringWheel } from './OnScreenSteeringWheel';

interface RacingHudProps {
  circuit: CircuitMeta;
  loadedTrack: TrackData | null;
  telemetry: HudTelemetry;
  livery: LiveryOption;
  cameraMode: CameraMode;
  timePreset: TimePreset;
  settings: GameSettings;
  onTogglePause: () => void;
  onCycleTime: () => void;
  onToggleMute: () => void;
  onToggleAutopilot: () => void;
  onToggleGhost: () => void;
  onToggleCopilot: () => void;
  onAskPitWall: (query: string) => string;
  onPitStop: () => void;
  onTouchInput: (patch: {
    throttle?: boolean;
    brake?: boolean;
    steerLeft?: boolean;
    steerRight?: boolean;
    ersBoost?: boolean;
    drsToggle?: boolean;
  }) => void;
  onAnalogInput: (patch: {
    active?: boolean;
    steer?: number;
    throttle?: number;
    brake?: number;
    ersBoost?: boolean;
    drsToggle?: boolean;
  }) => void;
}

type MeasurePanelId = 'telemetry' | 'standings' | 'engineer';

function sectorBadgeClass(delta: SectorDeltaColor): string {
  switch (delta) {
    case 'purple':
      return 'bg-[#9333ea] text-white';
    case 'green':
      return 'bg-[#16a34a] text-white';
    case 'yellow':
      return 'bg-[#eab308] text-[#111827]';
    default:
      return 'bg-white/10 text-white/70';
  }
}

/** Custom Robot SVG icon with bold "AI" centered inside the chassis */
const AiRobotIcon: React.FC<{ active: boolean }> = React.memo(({ active }) => (
  <svg
    viewBox="0 0 28 28"
    className="w-5 h-5"
    fill="none"
    aria-hidden="true"
  >
    {/* Antenna */}
    <line x1="14" y1="2.5" x2="14" y2="6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    <circle cx="14" cy="2.2" r="1.3" fill={active ? '#fde047' : 'currentColor'} />
    {/* Robot Head / Visor Chassis */}
    <rect
      x="4"
      y="6"
      width="20"
      height="16"
      rx="4.5"
      stroke="currentColor"
      strokeWidth="1.8"
      fill={active ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.05)'}
    />
    {/* Side Ears */}
    <rect x="1.5" y="11" width="2.2" height="6" rx="1" fill="currentColor" />
    <rect x="24.3" y="11" width="2.2" height="6" rx="1" fill="currentColor" />
    {/* Centered AI Text */}
    <text
      x="14"
      y="16.8"
      textAnchor="middle"
      fill="currentColor"
      fontSize="8.8"
      fontWeight="800"
      fontFamily="ui-sans-serif, system-ui, sans-serif"
      letterSpacing="0.4"
    >
      AI
    </text>
    {/* Chin Base */}
    <line x1="9" y1="24.5" x2="19" y2="24.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
));

const StaticMinimapTrack = React.memo<{ mapPath: string; startPt: number[] }>(({ mapPath, startPt }) => (
  <>
    <path
      d={mapPath}
      fill="none"
      stroke="rgba(255,255,255,0.86)"
      strokeWidth="3.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx={startPt[0]} cy={startPt[1]} r="2.8" fill="#ffffff" />
  </>
));

const StaticElevationPaths = React.memo<{ elevArea: string; elevLine: string }>(({ elevArea, elevLine }) => (
  <>
    <path d={elevArea} fill="rgba(255,255,255,0.16)" />
    <path d={elevLine} fill="none" stroke="rgba(255,255,255,0.92)" strokeWidth="1.6" />
  </>
));

export const RacingHud: React.FC<RacingHudProps> = ({
  circuit,
  loadedTrack,
  telemetry,
  livery,
  cameraMode,
  timePreset,
  settings,
  onTogglePause,
  onCycleTime,
  onToggleMute,
  onToggleAutopilot,
  onToggleGhost,
  onToggleCopilot,
  onAskPitWall,
  onPitStop,
  onTouchInput,
  onAnalogInput,
}) => {
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const [activePanel, setActivePanel] = useState<MeasurePanelId | null>(null);
  const [radioQuery, setRadioQuery] = useState('');
  const [radioReply, setRadioReply] = useState<string | null>(null);
  const [listeningVoice, setListeningVoice] = useState(false);
  const [visibleBannerSeq, setVisibleBannerSeq] = useState<number>(0);

  // Trigger crisp top-center banner on Start, Lap transition, or Final Lap for 3.6s
  useEffect(() => {
    if (telemetry.lapEventSeq > 0 && telemetry.lapEventTitle) {
      setVisibleBannerSeq(telemetry.lapEventSeq);
      const timer = window.setTimeout(() => {
        setVisibleBannerSeq((prev) => (prev === telemetry.lapEventSeq ? 0 : prev));
      }, 3600);
      return () => window.clearTimeout(timer);
    }
  }, [telemetry.lapEventSeq, telemetry.lapEventTitle]);

  const hasSpeechRec =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
        .SpeechRecognition ||
        (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition
    );

  const submitPitQuery = (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setRadioReply(onAskPitWall(trimmed));
    setRadioQuery('');
  };

  const triggerVoiceRadio = () => {
    const Win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
      };
    };
    const Ctor = Win.SpeechRecognition || Win.webkitSpeechRecognition;
    if (!Ctor) return;
    try {
      const rec = new Ctor();
      rec.lang = 'en-US';
      rec.interimResults = false;
      setListeningVoice(true);
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript ?? '';
        if (transcript) submitPitQuery(transcript);
      };
      rec.onerror = () => setListeningVoice(false);
      rec.onend = () => setListeningVoice(false);
      rec.start();
    } catch {
      setListeningVoice(false);
    }
  };

  useEffect(() => {
    const checkTouch = () => {
      const coarse = Boolean(window.matchMedia?.('(any-pointer: coarse)').matches);
      setIsTouchDevice(coarse || navigator.maxTouchPoints > 0);
    };
    checkTouch();
    const mq = window.matchMedia?.('(any-pointer: coarse)');
    mq?.addEventListener?.('change', checkTouch);
    return () => mq?.removeEventListener?.('change', checkTouch);
  }, []);

  const togglePanel = (id: MeasurePanelId) => {
    setActivePanel((prev) => (prev === id ? null : id));
  };

  const trackDiagrams = useMemo(() => {
    if (!loadedTrack || loadedTrack.samples.length === 0) return null;
    const samples = loadedTrack.samples;
    const step = 5;
    const pts: { x: number; z: number; y: number }[] = [];
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (let i = 0; i < samples.length; i += step) {
      const p = samples[i].position;
      pts.push({ x: p.x, z: p.z, y: p.y });
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }

    const w = Math.max(1, maxX - minX);
    const h = Math.max(1, maxZ - minZ);
    const pad = 10;
    const usable = 100 - pad * 2;
    const scale = usable / Math.max(w, h);
    const ox = (100 - w * scale) / 2;
    const oz = (100 - h * scale) / 2;

    const mapPts = pts.map((p) => [
      +((p.x - minX) * scale + ox).toFixed(1),
      +((p.z - minZ) * scale + oz).toFixed(1),
    ]);
    let mapPath = '';
    for (let i = 0; i < mapPts.length; i++) {
      mapPath += (i === 0 ? 'M ' : ' L ') + `${mapPts[i][0]} ${mapPts[i][1]}`;
    }
    mapPath += ' Z';

    const ySpan = Math.max(1, maxY - minY);
    const elevW = 180;
    const elevH = 38;
    const elevPts = pts.map((p, idx) => {
      const ex = +((idx / Math.max(1, pts.length - 1)) * elevW).toFixed(1);
      const ey = +(elevH - 4 - ((p.y - minY) / ySpan) * (elevH - 10)).toFixed(1);
      return [ex, ey] as [number, number];
    });
    let elevLine = '';
    for (let i = 0; i < elevPts.length; i++) {
      elevLine += (i === 0 ? 'M ' : ' L ') + `${elevPts[i][0]} ${elevPts[i][1]}`;
    }
    const elevArea = `${elevLine} L ${elevW} ${elevH} L 0 ${elevH} Z`;

    return {
      mapPath,
      mapPts,
      elevLine,
      elevArea,
      elevPts,
      elevW,
      elevH,
      startPt: mapPts[0],
    };
  }, [loadedTrack]);

  if (telemetry.hudHidden) {
    return null;
  }

  const layout = settings.hudLayout;
  const safePadPct = layout.tvSafeMarginPct;
  const hudScale = layout.hudScale;

  const carSampleIdx = trackDiagrams
    ? Math.floor(telemetry.progressT * trackDiagrams.mapPts.length) % trackDiagrams.mapPts.length
    : 0;
  const carMapPt = trackDiagrams?.mapPts[carSampleIdx] ?? [50, 50];
  const carElevPt = trackDiagrams?.elevPts[carSampleIdx] ?? [0, 30];

  const ghostMapPt =
    trackDiagrams && telemetry.ghostProgressT !== null
      ? trackDiagrams.mapPts[
          Math.floor(telemetry.ghostProgressT * trackDiagrams.mapPts.length) %
            trackDiagrams.mapPts.length
        ]
      : null;

  const showWheelControl = settings.controlScheme === 'wheel';
  const showButtonsControl =
    settings.controlScheme === 'buttons' ||
    (settings.controlScheme === 'auto' && isTouchDevice);
  const showTiltPedals = settings.controlScheme === 'tilt';
  const displaySpeed =
    settings.speedUnit === 'mph' ? Math.round(telemetry.speedKmh * 0.621371) : telemetry.speedKmh;

  const iconBtnBase =
    'min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center transition-colors cursor-pointer shrink-0 border';
  const iconBtnIdle =
    'bg-[#0f172a]/78 hover:bg-[#0f172a]/94 text-white border-white/15';
  const iconBtnActive =
    'bg-[#ef4444] hover:bg-[#dc2626] text-white border-[#fca5a5]/60';
  const iconBtnAiActive =
    'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-300/70 shadow-[0_0_14px_rgba(16,185,129,0.55)]';

  const showLapBanner = visibleBannerSeq > 0 && visibleBannerSeq === telemetry.lapEventSeq && telemetry.lapEventTitle;

  return (
    <>
      <div
        className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between"
        style={{
          padding: `calc(max(10px, env(safe-area-inset-top)) + ${safePadPct}vh) calc(max(12px, env(safe-area-inset-right)) + ${safePadPct}vw) calc(max(10px, env(safe-area-inset-bottom)) + ${safePadPct}vh) calc(max(12px, env(safe-area-inset-left)) + ${safePadPct}vw)`,
        }}
      >
        {/* Top Row: Left = Terrain View | Right = Compact Clickable Icons */}
        <div className="flex flex-col gap-2 origin-top" style={{ transform: `scale(${hudScale})` }}>
          <div className="flex items-start justify-between gap-3">
            {/* TOP-LEFT: Terrain View (Track Minimap + Elevation Profile) */}
            {(layout.showMinimap || layout.showElevation) && trackDiagrams ? (
              <div className="flex items-start gap-2 shrink-0">
                {layout.showMinimap && (
                  <div className="rounded-2xl bg-[#0f172a]/74 border border-white/15 p-2 w-[92px] h-[92px] sm:w-[116px] sm:h-[116px]">
                    <svg viewBox="0 0 100 100" className="w-full h-full overflow-visible">
                      <StaticMinimapTrack mapPath={trackDiagrams.mapPath} startPt={trackDiagrams.startPt} />
                      {telemetry.standings
                        .filter((s) => !s.isPlayer)
                        .map((ai) => {
                          const idx =
                            Math.floor(ai.progressT * trackDiagrams.mapPts.length) %
                            trackDiagrams.mapPts.length;
                          const pt = trackDiagrams.mapPts[idx];
                          return (
                            <circle
                              key={ai.id}
                              cx={pt[0]}
                              cy={pt[1]}
                              r="3.2"
                              fill={ai.color}
                              stroke="#0f172a"
                              strokeWidth="0.9"
                            />
                          );
                        })}
                      {ghostMapPt && (
                        <circle
                          cx={ghostMapPt[0]}
                          cy={ghostMapPt[1]}
                          r="4"
                          fill="#38bdf8"
                          stroke="#ffffff"
                          strokeWidth="1.2"
                        />
                      )}
                      <circle
                        cx={carMapPt[0]}
                        cy={carMapPt[1]}
                        r="5"
                        fill="#ef4444"
                        stroke="#ffffff"
                        strokeWidth="1.5"
                      />
                    </svg>
                  </div>
                )}

                {layout.showElevation && (
                  <div className="hidden sm:block rounded-2xl bg-[#0f172a]/74 border border-white/15 px-3 py-2.5 w-[188px]">
                    <div className="flex items-center justify-between text-[10px] font-medium tracking-[0.06em] text-white/85 uppercase font-mono-tabular">
                      <span>TERRAIN · {loadedTrack?.elevationDeltaM ?? circuit.elevationDeltaM}M</span>
                      <span>
                        {Math.round(telemetry.currentElevationM)}M · {Math.round(telemetry.currentGradePct)}%
                      </span>
                    </div>
                    <svg
                      viewBox={`0 0 ${trackDiagrams.elevW} ${trackDiagrams.elevH}`}
                      className="w-full h-[36px] mt-1.5 overflow-visible"
                    >
                      <StaticElevationPaths elevArea={trackDiagrams.elevArea} elevLine={trackDiagrams.elevLine} />
                      <circle
                        cx={carElevPt[0]}
                        cy={carElevPt[1]}
                        r="3.2"
                        fill="#ef4444"
                        stroke="#ffffff"
                        strokeWidth="1.2"
                      />
                    </svg>
                  </div>
                )}
              </div>
            ) : (
              <div />
            )}

            {/* TOP-CENTER: Optional Rear-view Mirror Frame */}
            {settings.cameraTuning.rearMirror &&
              cameraMode !== 'Map' &&
              cameraMode !== 'Top' && (
                <div className="hidden lg:flex w-[260px] h-[68px] rounded-b-xl border-2 border-white/35 pointer-events-none items-end justify-center pb-1 shrink-0">
                  <span className="text-[9px] uppercase tracking-widest text-white/75 bg-black/45 px-2 rounded">
                    REAR MIRROR
                  </span>
                </div>
              )}

            {/* TOP-RIGHT: Streamlined Icon Row */}
            <div className="flex flex-col items-end gap-2 min-w-0">
              <div className="flex items-center flex-wrap justify-end gap-1.5 pointer-events-auto">
                {/* Merged Car Telemetry + Lap Time Icon */}
                <button
                  type="button"
                  onClick={() => togglePanel('telemetry')}
                  title="Car Telemetry & Lap Timing"
                  aria-label="Toggle Car Telemetry and Lap Timing"
                  aria-expanded={activePanel === 'telemetry'}
                  className={`${iconBtnBase} ${activePanel === 'telemetry' ? iconBtnActive : iconBtnIdle}`}
                >
                  <Gauge className="w-4 h-4" />
                </button>

                {telemetry.raceMode === 'grandprix' && telemetry.standings.length > 0 && (
                  <button
                    type="button"
                    onClick={() => togglePanel('standings')}
                    title="Race Standings"
                    aria-label="Toggle Standings"
                    aria-expanded={activePanel === 'standings'}
                    className={`${iconBtnBase} ${activePanel === 'standings' ? iconBtnActive : iconBtnIdle}`}
                  >
                    <Trophy className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => togglePanel('engineer')}
                  title="AI Race Engineer & Driver Coach"
                  aria-label="Toggle AI Race Engineer"
                  aria-expanded={activePanel === 'engineer'}
                  className={`${iconBtnBase} ${activePanel === 'engineer' ? iconBtnActive : iconBtnIdle}`}
                >
                  <Radio className="w-4 h-4" />
                </button>

                {telemetry.canPitHere && !telemetry.pitting && (
                  <button
                    type="button"
                    onClick={onPitStop}
                    title="Enter Pit Box (B)"
                    aria-label="Pit Stop"
                    className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center bg-amber-400 hover:bg-amber-300 text-[#111827] border border-amber-200 transition-colors cursor-pointer shrink-0"
                  >
                    <Wrench className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={onCycleTime}
                  title={`Time of Day: ${timePreset} (T)`}
                  aria-label="Cycle Time of Day"
                  className={`${iconBtnBase} ${iconBtnIdle}`}
                >
                  {timePreset === 'Night' || timePreset === 'Dusk' ? (
                    <Moon className="w-4 h-4" />
                  ) : (
                    <Sun className="w-4 h-4" />
                  )}
                </button>

                {telemetry.raceMode !== 'grandprix' && (
                  <button
                    type="button"
                    onClick={onToggleGhost}
                    title={`Ghost Car ${telemetry.ghostEnabled ? 'On' : 'Off'} (G)`}
                    aria-label="Toggle Ghost Car"
                    aria-pressed={telemetry.ghostEnabled}
                    className={`${iconBtnBase} ${telemetry.ghostEnabled ? iconBtnActive : iconBtnIdle}`}
                  >
                    <Ghost className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={onToggleMute}
                  title={telemetry.muted ? 'Unmute Audio (M)' : 'Mute Audio (M)'}
                  aria-label="Toggle Audio Mute"
                  aria-pressed={telemetry.muted}
                  className={`${iconBtnBase} ${telemetry.muted ? iconBtnActive : iconBtnIdle}`}
                >
                  {telemetry.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>

                {/* AI Neural Driver Robot Takeover Button */}
                <button
                  type="button"
                  onClick={onToggleAutopilot}
                  title={`Neural AI Takeover ${telemetry.autopilot ? 'Active — Studying Track' : 'Off'} (P)`}
                  aria-label="Toggle Neural AI Driver"
                  aria-pressed={telemetry.autopilot}
                  className={`${iconBtnBase} ${telemetry.autopilot ? iconBtnAiActive : iconBtnIdle}`}
                >
                  <AiRobotIcon active={telemetry.autopilot} />
                </button>

                {/* Pause Race Icon */}
                <button
                  type="button"
                  onClick={onTogglePause}
                  title={telemetry.paused ? 'Resume Race (Esc)' : 'Pause Race & Car Setup (Esc)'}
                  aria-label="Pause Race"
                  aria-pressed={telemetry.paused}
                  className={`${iconBtnBase} ${telemetry.paused ? iconBtnActive : iconBtnIdle}`}
                >
                  {telemetry.paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                </button>
              </div>

              {/* Merged Car Telemetry & Lap Timing Popover */}
              {activePanel === 'telemetry' && (
                <div className="pointer-events-auto rounded-2xl bg-[#0f172a]/90 border border-white/15 p-3.5 w-[270px] text-white shadow-xl">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-white/70 truncate">
                      {circuit.name} · JR-{telemetry.carEra.slice(-2)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActivePanel(null)}
                      aria-label="Close telemetry and lap timing"
                      className="p-1 text-white/60 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Speed + Gear + Position */}
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-[34px] font-light italic tracking-[-0.03em] leading-none font-mono-tabular">
                        {displaySpeed}
                      </span>
                      <span className="text-[11px] text-white/70">
                        {settings.speedUnit === 'mph' ? 'mph' : 'km/h'}
                      </span>
                    </div>
                    <div className="flex items-baseline gap-2.5">
                      <span className="text-[13px] font-medium text-white/80 font-mono-tabular">
                        {telemetry.raceMode === 'grandprix'
                          ? `P${telemetry.playerPosition}/${telemetry.totalCars}`
                          : telemetry.isOutLap
                            ? 'Out'
                            : `L${telemetry.lapNumber}`}
                      </span>
                      <span className="text-[22px] font-bold font-mono-tabular text-sky-400">
                        G{telemetry.gear === 0 ? 'N' : telemetry.gear}
                      </span>
                    </div>
                  </div>

                  <div className="w-full h-[5px] rounded-full bg-white/15 overflow-hidden mt-2">
                    <div
                      className="h-full rounded-full transition-[width] duration-75"
                      style={{
                        width: `${Math.round(telemetry.rpmRatio * 100)}%`,
                        backgroundColor:
                          telemetry.rpmRatio > 0.88
                            ? '#ef4444'
                            : telemetry.rpmRatio > 0.72
                              ? '#f59e0b'
                              : livery.primary,
                      }}
                    />
                  </div>

                  {/* Systems: ERS / DRS / Tires */}
                  <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-[11px] font-semibold font-mono-tabular text-center">
                    <span
                      className={`px-2 py-1 rounded-lg ${
                        telemetry.ersActive ? 'bg-amber-400 text-[#111827]' : 'bg-white/10 text-white'
                      }`}
                    >
                      ERS {Math.round(telemetry.ersEnergy)}%
                    </span>
                    <span
                      className={`px-2 py-1 rounded-lg ${
                        telemetry.drsOpen
                          ? 'bg-emerald-500 text-white'
                          : telemetry.drsAvailable
                            ? 'bg-emerald-500/35 text-emerald-200 border border-emerald-400/60'
                            : 'bg-white/10 text-white/55'
                      }`}
                    >
                      DRS
                    </span>
                    <span className="px-2 py-1 rounded-lg bg-white/10 text-white flex items-center justify-center gap-1">
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{
                          backgroundColor:
                            telemetry.tireCompound === 'Soft'
                              ? '#ef4444'
                              : telemetry.tireCompound === 'Medium'
                                ? '#eab308'
                                : '#f8fafc',
                        }}
                      />
                      {Math.round(telemetry.tireWear)}%
                    </span>
                  </div>

                  {/* Merged Lap & Sector Timing Section */}
                  <div className="mt-2.5 pt-2.5 border-t border-white/12 space-y-1.5">
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="text-white/70">
                        {telemetry.raceMode === 'grandprix'
                          ? `Lap ${Math.max(1, telemetry.lapNumber)}/${telemetry.totalLaps}`
                          : telemetry.isOutLap
                            ? 'Out lap'
                            : `Lap ${telemetry.lapNumber}`}
                      </span>
                      <span
                        className={`font-mono-tabular text-[15px] font-semibold ${
                          telemetry.lapInvalid ? 'text-red-400' : 'text-white'
                        }`}
                      >
                        {telemetry.isOutLap ? '0:00.000' : formatLapTime(telemetry.currentLapMs)}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5">
                      {(['S1', 'S2', 'S3'] as const).map((label, idx) => {
                        const sec = telemetry.sectors[idx];
                        return (
                          <div
                            key={label}
                            className={`rounded-md py-1 px-1.5 text-center text-[10.5px] font-medium font-mono-tabular ${sectorBadgeClass(
                              sec.delta
                            )}`}
                          >
                            {sec.timeMs !== null ? formatSectorTime(sec.timeMs) : label}
                          </div>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-[11px] pt-0.5 font-mono-tabular">
                      <div className="flex items-center justify-between text-white/70">
                        <span>Last</span>
                        <span className="text-white">{formatLapTime(telemetry.lastLapMs)}</span>
                      </div>
                      <div className="flex items-center justify-between text-white/70">
                        <span>Best</span>
                        <span className="text-white font-semibold">{formatLapTime(telemetry.bestLapMs)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-2 pt-2 border-t border-white/10 flex items-center justify-between text-[10.5px] font-mono-tabular text-white/75">
                    <span>Tires {telemetry.aiTelemetry.tireTempC}°C</span>
                    <span>
                      {telemetry.aiTelemetry.slipstreamGainKmh > 0
                        ? `Tow +${telemetry.aiTelemetry.slipstreamGainKmh} km/h`
                        : telemetry.aiTelemetry.dirtyAirLossPct > 0
                          ? `Wake -${telemetry.aiTelemetry.dirtyAirLossPct}% DF`
                          : `Groove +${telemetry.aiTelemetry.grooveGripBonusPct.toFixed(1)}%`}
                    </span>
                  </div>
                </div>
              )}

              {activePanel === 'standings' && telemetry.standings.length > 0 && (
                <div className="pointer-events-auto rounded-2xl bg-[#0f172a]/90 border border-white/15 p-3 w-[236px] text-white shadow-xl">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-white/70">
                      Race Classification
                    </span>
                    <button
                      type="button"
                      onClick={() => setActivePanel(null)}
                      aria-label="Close standings panel"
                      className="p-1 text-white/60 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="space-y-0.5 max-h-[240px] overflow-y-auto no-scrollbar">
                    {telemetry.standings.map((driver) => (
                      <div
                        key={driver.id}
                        className={`flex items-center justify-between px-2 py-1 rounded-lg text-[11.5px] ${
                          driver.isPlayer ? 'bg-white/15 font-semibold' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-4 text-right font-mono-tabular text-white/65">
                            {driver.position}
                          </span>
                          <span
                            className="w-1 h-3 rounded-full shrink-0"
                            style={{ backgroundColor: driver.color }}
                          />
                          <span className="truncate">{driver.name}</span>
                        </div>
                        <span className="font-mono-tabular text-[10.5px] text-white/70 shrink-0">
                          {driver.position === 1 ? 'INT' : `+${driver.gapSeconds.toFixed(1)}`}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activePanel === 'engineer' && (
                <div className="pointer-events-auto rounded-2xl bg-[#0f172a]/90 border border-white/15 p-3.5 w-[292px] text-white shadow-xl text-[11.5px] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-white/75">
                      Pit Wall AI · {telemetry.aiTelemetry.pitWindowLabel}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActivePanel(null)}
                      aria-label="Close AI Race Engineer panel"
                      className="p-1 text-white/60 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="rounded-xl bg-white/8 p-2.5 text-[11.5px] leading-snug text-white/95 border border-white/10">
                    {radioReply ?? telemetry.aiTelemetry.engineerBrief}
                  </div>

                  <div className="grid grid-cols-4 gap-1">
                    {(['Tire cliff?', 'Pit strategy?', 'Track grip?', 'Gap ahead?'] as const).map(
                      (q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => submitPitQuery(q)}
                          className="px-1.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-medium truncate cursor-pointer"
                        >
                          {q.replace('?', '')}
                        </button>
                      )
                    )}
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      submitPitQuery(radioQuery);
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <input
                      type="text"
                      value={radioQuery}
                      onChange={(e) => setRadioQuery(e.target.value)}
                      placeholder="Ask race engineer…"
                      className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-white/10 border border-white/15 text-[11.5px] text-white placeholder:text-white/45 focus:outline-none focus:border-white/40"
                    />
                    {hasSpeechRec && (
                      <button
                        type="button"
                        onClick={triggerVoiceRadio}
                        title="Voice Radio Query"
                        aria-label="Voice Radio Query"
                        className={`p-1.5 rounded-lg border cursor-pointer ${
                          listeningVoice
                            ? 'bg-red-500 border-red-300 text-white'
                            : 'bg-white/10 hover:bg-white/20 border-white/15 text-white'
                        }`}
                      >
                        <Mic className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="submit"
                      title="Send Radio Message"
                      aria-label="Send Radio Message"
                      className="p-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-white cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </form>

                  <div className="pt-1.5 border-t border-white/10 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10.5px] uppercase tracking-wider text-white/65">
                        Driver Coach · Skill {telemetry.aiTelemetry.driverSkillScore}/100
                      </span>
                      <button
                        type="button"
                        onClick={onToggleCopilot}
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer ${
                          telemetry.copilotActive
                            ? 'bg-emerald-500 text-white'
                            : 'bg-white/12 text-white/80 hover:bg-white/20'
                        }`}
                      >
                        Co-Pilot {telemetry.copilotActive ? `ON (${telemetry.aiTelemetry.copilotInterventionPct}%)` : 'OFF'}
                      </button>
                    </div>
                    <p className="text-[11px] text-white/80 leading-snug">
                      {telemetry.aiTelemetry.coachTip}
                    </p>
                  </div>

                  <div className="pt-1.5 border-t border-white/10 grid grid-cols-3 gap-1.5 text-[10px] font-mono-tabular text-white/75">
                    <span>Rubber {telemetry.aiTelemetry.trackRubberPct}%</span>
                    <span>Dry {telemetry.aiTelemetry.surfaceDrynessPct}%</span>
                    <span>AI {telemetry.aiTelemetry.aiInferenceMs.toFixed(2)}ms</span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Center Start Lights, Lap Transition Banners & Critical Alerts */}
          <div className="flex flex-col items-center gap-2 pointer-events-none">
            {!telemetry.raceStarted && telemetry.startLightsCount >= 1 && (
              <div className="flex flex-col items-center gap-2 mt-1">
                <div className="rounded-full bg-[#0f172a]/85 border border-white/15 px-3.5 py-1 text-[11px] sm:text-[12px] font-medium text-white text-center">
                  Starting P{telemetry.playerPosition} of {telemetry.totalCars} — wait for the lights
                </div>
                <div className="bg-[#181a1f]/95 rounded-[16px] sm:rounded-[18px] px-4 sm:px-5 py-2.5 sm:py-3 flex items-center gap-2.5 sm:gap-3.5 shadow-xl border border-white/10">
                  {Array.from({ length: 5 }).map((_, i) => {
                    const lit = i < telemetry.startLightsCount;
                    return (
                      <div
                        key={i}
                        className={`w-7 h-7 sm:w-9 sm:h-9 rounded-full transition-colors ${
                          lit
                            ? 'bg-red-500 shadow-[0_0_18px_rgba(239,68,68,0.9)]'
                            : 'bg-[#2a2d34]'
                        }`}
                      />
                    );
                  })}
                </div>
              </div>
            )}

            {/* Clear Top Popup for Race Start & Next Lap Announcements */}
            {showLapBanner && (
              <div
                className={`mt-1 px-5 py-2 rounded-2xl border shadow-2xl text-center transition-opacity ${
                  telemetry.lapEventKind === 'start'
                    ? 'bg-emerald-600/92 border-emerald-300/60 text-white'
                    : telemetry.lapEventKind === 'final'
                      ? 'bg-amber-500/95 border-amber-200 text-[#111827]'
                      : 'bg-[#0f172a]/90 border-white/20 text-white'
                }`}
              >
                <div className="text-[14px] sm:text-[16px] font-bold tracking-[0.08em] uppercase font-mono-tabular">
                  {telemetry.lapEventTitle}
                </div>
                {telemetry.lapEventSub && (
                  <div
                    className={`text-[11px] font-medium font-mono-tabular ${
                      telemetry.lapEventKind === 'final' ? 'text-[#111827]/80' : 'text-white/80'
                    }`}
                  >
                    {telemetry.lapEventSub}
                  </div>
                )}
              </div>
            )}

            {telemetry.autopilot && (
              <div className="bg-emerald-950/80 border border-emerald-400/50 text-emerald-200 rounded-full px-3.5 py-0.5 text-[11px] font-medium font-mono-tabular">
                AI Neural Driver Active · Studying Track ({telemetry.aiLearnedKm.toFixed(2)} km logged)
              </div>
            )}

            {telemetry.pitting && (
              <div className="bg-amber-400 text-[#111827] rounded-full px-4 py-1 text-[11.5px] sm:text-[12.5px] font-semibold shadow-lg text-center">
                IN PIT BOX · {telemetry.tireCompound.toUpperCase()} ({telemetry.pitTimerSec.toFixed(1)}s)
              </div>
            )}

            {telemetry.lapInvalid && telemetry.raceMode !== 'grandprix' && (
              <div className="bg-red-600/90 text-white rounded-full px-4 py-1 text-[11px] sm:text-[11.5px] font-medium">
                Track limits exceeded — lap invalidated
              </div>
            )}
          </div>
        </div>

        <div />
      </div>

      {/* Virtual Interactive F1 Steering Wheel Control Scheme */}
      {showWheelControl && (
        <OnScreenSteeringWheel
          maxAngleDeg={settings.wheelMaxAngleDeg}
          speedKmh={telemetry.speedKmh}
          speedUnit={settings.speedUnit}
          gear={telemetry.gear}
          rpmRatio={telemetry.rpmRatio}
          ersEnergy={telemetry.ersEnergy}
          ersActive={telemetry.ersActive}
          drsAvailable={telemetry.drsAvailable}
          drsOpen={telemetry.drsOpen}
          liveryColor={livery.primary}
          onAnalogChange={onAnalogInput}
        />
      )}

      {/* On-Screen Control Buttons or Tilt/Gyro Pedals */}
      {(showButtonsControl || showTiltPedals) && (
        <div
          onContextMenu={(e) => e.preventDefault()}
          className="fixed inset-x-0 bottom-0 z-20 px-3 sm:px-6 md:px-8 pb-[max(12px,env(safe-area-inset-bottom))] flex items-end justify-between pointer-events-none select-none"
        >
          {showButtonsControl ? (
            <div className="flex items-center gap-2 pointer-events-auto">
              <button
                type="button"
                onPointerDown={() => onTouchInput({ steerLeft: true })}
                onPointerUp={() => onTouchInput({ steerLeft: false })}
                onPointerLeave={() => onTouchInput({ steerLeft: false })}
                onPointerCancel={() => onTouchInput({ steerLeft: false })}
                className="bg-[#0f172a]/80 border border-white/20 w-14 h-14 sm:w-16 sm:h-16 rounded-2xl text-xl font-bold text-white active:scale-95 touch-none cursor-pointer"
              >
                ←
              </button>
              <button
                type="button"
                onPointerDown={() => onTouchInput({ steerRight: true })}
                onPointerUp={() => onTouchInput({ steerRight: false })}
                onPointerLeave={() => onTouchInput({ steerRight: false })}
                onPointerCancel={() => onTouchInput({ steerRight: false })}
                className="bg-[#0f172a]/80 border border-white/20 w-14 h-14 sm:w-16 sm:h-16 rounded-2xl text-xl font-bold text-white active:scale-95 touch-none cursor-pointer"
              >
                →
              </button>
            </div>
          ) : (
            <div className="bg-black/65 text-white/90 rounded-full px-3.5 py-2 text-[11px] font-medium border border-white/15">
              Tilt device to steer · {Math.round(telemetry.steerVisualDeg)}°
            </div>
          )}

          <div className="flex flex-col items-end gap-1.5 pointer-events-auto">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onPointerDown={() => onTouchInput({ ersBoost: true })}
                onPointerUp={() => onTouchInput({ ersBoost: false })}
                onPointerLeave={() => onTouchInput({ ersBoost: false })}
                onPointerCancel={() => onTouchInput({ ersBoost: false })}
                className="bg-amber-400 text-[#111827] px-3 min-h-[38px] rounded-xl text-[11px] sm:text-[12px] font-semibold active:scale-95 touch-none cursor-pointer"
              >
                ERS
              </button>
              <button
                type="button"
                onPointerDown={() => onTouchInput({ drsToggle: true })}
                onPointerUp={() => onTouchInput({ drsToggle: false })}
                onPointerCancel={() => onTouchInput({ drsToggle: false })}
                className={`px-3 min-h-[38px] rounded-xl text-[11px] sm:text-[12px] font-semibold active:scale-95 touch-none cursor-pointer ${
                  telemetry.drsOpen ? 'bg-emerald-500 text-white' : 'bg-[#0f172a]/80 text-white border border-white/20'
                }`}
              >
                DRS
              </button>
            </div>

            <div className="flex items-end gap-2">
              <button
                type="button"
                onPointerDown={() => onTouchInput({ brake: true })}
                onPointerUp={() => onTouchInput({ brake: false })}
                onPointerLeave={() => onTouchInput({ brake: false })}
                onPointerCancel={() => onTouchInput({ brake: false })}
                className="bg-[#0f172a]/80 border border-white/20 w-[64px] sm:w-[76px] h-[64px] sm:h-[72px] rounded-2xl text-[12px] sm:text-[13px] font-semibold text-white active:scale-95 touch-none cursor-pointer"
              >
                Brake
              </button>
              <button
                type="button"
                onPointerDown={() => onTouchInput({ throttle: true })}
                onPointerUp={() => onTouchInput({ throttle: false })}
                onPointerLeave={() => onTouchInput({ throttle: false })}
                onPointerCancel={() => onTouchInput({ throttle: false })}
                className="bg-[#1a1d20] text-white w-[72px] sm:w-[86px] h-[68px] sm:h-[76px] rounded-2xl text-[12px] sm:text-[13px] font-semibold active:scale-95 touch-none cursor-pointer border border-white/25"
              >
                Gas
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

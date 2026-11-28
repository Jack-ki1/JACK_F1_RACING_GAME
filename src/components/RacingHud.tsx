import React, { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  Gauge,
  Ghost,
  Keyboard,
  LayoutGrid,
  Moon,
  Navigation,
  RotateCcw,
  Settings,
  Sun,
  Timer,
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
  onOpenMenu: () => void;
  onOpenSettings: () => void;
  onCycleCamera: () => void;
  onCycleTime: () => void;
  onToggleMute: () => void;
  onToggleAutopilot: () => void;
  onToggleGhost: () => void;
  onResetCar: () => void;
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

type MeasurePanelId = 'telemetry' | 'timing' | 'standings' | 'controls';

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

export const RacingHud: React.FC<RacingHudProps> = ({
  circuit,
  loadedTrack,
  telemetry,
  livery,
  cameraMode,
  timePreset,
  settings,
  onOpenMenu,
  onOpenSettings,
  onCycleCamera,
  onCycleTime,
  onToggleMute,
  onToggleAutopilot,
  onToggleGhost,
  onResetCar,
  onPitStop,
  onTouchInput,
  onAnalogInput,
}) => {
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const [activePanel, setActivePanel] = useState<MeasurePanelId | null>(null);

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
    'bg-[#0f172a]/76 hover:bg-[#0f172a]/92 text-white border-white/15';
  const iconBtnActive =
    'bg-[#ef4444] hover:bg-[#dc2626] text-white border-[#fca5a5]/60';

  return (
    <>
      <div
        className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between"
        style={{
          padding: `calc(max(10px, env(safe-area-inset-top)) + ${safePadPct}vh) calc(max(12px, env(safe-area-inset-right)) + ${safePadPct}vw) calc(max(10px, env(safe-area-inset-bottom)) + ${safePadPct}vh) calc(max(12px, env(safe-area-inset-left)) + ${safePadPct}vw)`,
        }}
      >
        {/* Top Row: Left = View of Terrain | Right = All Controls & Measures Icons */}
        <div className="flex flex-col gap-2 origin-top" style={{ transform: `scale(${hudScale})` }}>
          <div className="flex items-start justify-between gap-3">
            {/* TOP-LEFT: Terrain View (Track Minimap + Elevation Profile) */}
            {(layout.showMinimap || layout.showElevation) && trackDiagrams ? (
              <div className="flex items-start gap-2 shrink-0">
                {layout.showMinimap && (
                  <div className="rounded-2xl bg-[#0f172a]/74 border border-white/15 p-2 w-[92px] h-[92px] sm:w-[116px] sm:h-[116px]">
                    <svg viewBox="0 0 100 100" className="w-full h-full overflow-visible">
                      <path
                        d={trackDiagrams.mapPath}
                        fill="none"
                        stroke="rgba(255,255,255,0.86)"
                        strokeWidth="3.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <circle
                        cx={trackDiagrams.startPt[0]}
                        cy={trackDiagrams.startPt[1]}
                        r="2.8"
                        fill="#ffffff"
                      />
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
                      <path d={trackDiagrams.elevArea} fill="rgba(255,255,255,0.16)" />
                      <path
                        d={trackDiagrams.elevLine}
                        fill="none"
                        stroke="rgba(255,255,255,0.92)"
                        strokeWidth="1.6"
                      />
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

            {/* TOP-RIGHT: Clickable Icon Row (Measures Popovers + Car/Session Controls) */}
            <div className="flex flex-col items-end gap-2 min-w-0">
              <div className="flex items-center flex-wrap justify-end gap-1.5 pointer-events-auto">
                {/* Measure Popover Toggle Icons */}
                <button
                  type="button"
                  onClick={() => togglePanel('telemetry')}
                  title="Speed, Gear, ERS, DRS & Tires"
                  aria-label="Toggle Telemetry Measures"
                  aria-expanded={activePanel === 'telemetry'}
                  className={`${iconBtnBase} ${activePanel === 'telemetry' ? iconBtnActive : iconBtnIdle}`}
                >
                  <Gauge className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => togglePanel('timing')}
                  title="Lap & Sector Timing"
                  aria-label="Toggle Lap Timing"
                  aria-expanded={activePanel === 'timing'}
                  className={`${iconBtnBase} ${activePanel === 'timing' ? iconBtnActive : iconBtnIdle}`}
                >
                  <Timer className="w-4 h-4" />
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
                  onClick={() => togglePanel('controls')}
                  title="Controls & Keybindings"
                  aria-label="Toggle Controls Guide"
                  aria-expanded={activePanel === 'controls'}
                  className={`${iconBtnBase} ${activePanel === 'controls' ? iconBtnActive : iconBtnIdle}`}
                >
                  <Keyboard className="w-4 h-4" />
                </button>

                {/* Direct Control Icons */}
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
                  onClick={onCycleCamera}
                  title={`Camera: ${cameraMode} (C)`}
                  aria-label="Cycle Camera"
                  className={`${iconBtnBase} ${iconBtnIdle}`}
                >
                  <Camera className="w-4 h-4" />
                </button>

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

                <button
                  type="button"
                  onClick={onToggleAutopilot}
                  title={`Autopilot ${telemetry.autopilot ? 'On' : 'Off'} (P)`}
                  aria-label="Toggle Autopilot"
                  aria-pressed={telemetry.autopilot}
                  className={`${iconBtnBase} ${telemetry.autopilot ? iconBtnActive : iconBtnIdle}`}
                >
                  <Navigation className="w-4 h-4" />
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

                <button
                  type="button"
                  onClick={onResetCar}
                  title="Reset Session (R)"
                  aria-label="Reset Car"
                  className={`${iconBtnBase} ${iconBtnIdle}`}
                >
                  <RotateCcw className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={onOpenSettings}
                  title="Settings"
                  aria-label="Open Settings"
                  className={`${iconBtnBase} ${iconBtnIdle}`}
                >
                  <Settings className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={onOpenMenu}
                  title="Paddock Menu (Esc)"
                  aria-label="Open Paddock Menu"
                  className={`${iconBtnBase} ${iconBtnIdle}`}
                >
                  <LayoutGrid className="w-4 h-4" />
                </button>
              </div>

              {/* Clicked Measure Popover Card (Shown ONLY when user clicks a top-row measure icon) */}
              {activePanel === 'telemetry' && (
                <div className="pointer-events-auto rounded-2xl bg-[#0f172a]/88 border border-white/15 p-3.5 w-[248px] text-white shadow-xl">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-white/70">
                      Car Telemetry · JR-{telemetry.carEra.slice(-2)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActivePanel(null)}
                      aria-label="Close telemetry panel"
                      className="p-1 text-white/60 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex items-baseline justify-between">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-[36px] font-light italic tracking-[-0.03em] leading-none font-mono-tabular">
                        {displaySpeed}
                      </span>
                      <span className="text-[11px] text-white/70">
                        {settings.speedUnit === 'mph' ? 'mph' : 'km/h'}
                      </span>
                    </div>
                    <span className="text-[22px] font-bold font-mono-tabular text-sky-400">
                      G{telemetry.gear === 0 ? 'N' : telemetry.gear}
                    </span>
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
                </div>
              )}

              {activePanel === 'timing' && (
                <div className="pointer-events-auto rounded-2xl bg-[#0f172a]/88 border border-white/15 p-3.5 w-[252px] text-white shadow-xl">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-white/70 truncate">
                      {circuit.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActivePanel(null)}
                      aria-label="Close timing panel"
                      className="p-1 text-white/60 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[19px] font-light tabular-nums">
                      {telemetry.raceMode === 'grandprix'
                        ? `P${telemetry.playerPosition} / ${telemetry.totalCars}`
                        : telemetry.isOutLap
                          ? 'Out lap'
                          : `Lap ${telemetry.lapNumber}`}
                    </span>
                    <span className="text-[10.5px] font-medium uppercase tracking-wider text-white/65 tabular-nums">
                      {telemetry.raceMode === 'grandprix'
                        ? `LAP ${Math.max(1, telemetry.lapNumber)} / ${telemetry.totalLaps}`
                        : telemetry.raceMode === 'qualifying'
                          ? 'QUALIFYING'
                          : 'TIME TRIAL'}
                    </span>
                  </div>

                  <div className="mt-1.5 flex items-center justify-between">
                    <span className="text-[12px] text-white/70">
                      {telemetry.isOutLap ? 'Out lap' : 'Lap time'}
                    </span>
                    <span
                      className={`font-mono-tabular text-[15px] font-medium ${
                        telemetry.lapInvalid ? 'text-red-400' : 'text-white'
                      }`}
                    >
                      {telemetry.isOutLap ? '0:00.000' : formatLapTime(telemetry.currentLapMs)}
                    </span>
                  </div>

                  <div className="mt-2 grid grid-cols-3 gap-1.5">
                    {(['S1', 'S2', 'S3'] as const).map((label, idx) => {
                      const sec = telemetry.sectors[idx];
                      return (
                        <div
                          key={label}
                          className={`rounded-md py-1 px-1.5 text-center text-[11px] font-medium font-mono-tabular ${sectorBadgeClass(
                            sec.delta
                          )}`}
                        >
                          {sec.timeMs !== null ? formatSectorTime(sec.timeMs) : label}
                        </div>
                      );
                    })}
                  </div>

                  <div className="mt-2 space-y-0.5 text-[12px]">
                    <div className="flex items-center justify-between text-white/70">
                      <span>Last</span>
                      <span className="font-mono-tabular text-white">
                        {formatLapTime(telemetry.lastLapMs)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-white/70">
                      <span>Best</span>
                      <span className="font-mono-tabular text-white font-medium">
                        {formatLapTime(telemetry.bestLapMs)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {activePanel === 'standings' && telemetry.standings.length > 0 && (
                <div className="pointer-events-auto rounded-2xl bg-[#0f172a]/88 border border-white/15 p-3 w-[236px] text-white shadow-xl">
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

              {activePanel === 'controls' && (
                <div className="pointer-events-auto rounded-2xl bg-[#0f172a]/88 border border-white/15 p-3.5 w-[260px] text-white shadow-xl text-[11.5px]">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-white/70">
                      Controls · {cameraMode} · {timePreset}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActivePanel(null)}
                      aria-label="Close controls panel"
                      className="p-1 text-white/60 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-white/85">
                    <span className="text-white/55">Steer / Gas</span>
                    <span className="font-mono-tabular text-right">WASD / Arrows</span>
                    <span className="text-white/55">ERS Boost</span>
                    <span className="font-mono-tabular text-right">Shift / E</span>
                    <span className="text-white/55">DRS Wing</span>
                    <span className="font-mono-tabular text-right">F</span>
                    <span className="text-white/55">Handbrake</span>
                    <span className="font-mono-tabular text-right">Space</span>
                    <span className="text-white/55">Pit Stop</span>
                    <span className="font-mono-tabular text-right">B</span>
                    <span className="text-white/55">Camera / Time</span>
                    <span className="font-mono-tabular text-right">C / T</span>
                    <span className="text-white/55">Autopilot / Ghost</span>
                    <span className="font-mono-tabular text-right">P / G</span>
                    <span className="text-white/55">Hide All HUD</span>
                    <span className="font-mono-tabular text-right">H</span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Center Start Lights & Critical Race Alerts ONLY */}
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

        {/* Clean empty bottom spacer — only controls & wheel sit at bottom */}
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

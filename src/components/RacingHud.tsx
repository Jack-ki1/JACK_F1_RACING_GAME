import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Camera,
  Eye,
  Gauge,
  Ghost,
  Moon,
  MoreHorizontal,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Sun,
  Trophy,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import { formatKeyCode } from '../persistence/settingsStore';
import {
  CameraMode,
  CircuitMeta,
  GameSettings,
  HudTelemetry,
  LiveryOption,
  TimePreset,
  TrackData,
} from '../types/racing';
import { RaceAlerts } from '../ui/RaceAlerts';
import { RacePrimaryHud } from '../ui/RacePrimaryHud';
import { MeasurePanelId, RaceSecondaryPanels } from '../ui/RaceSecondaryPanels';
import { useDeviceProfile } from '../ui/useDeviceProfile';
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
  onCycleCamera: () => void;
  onResetCar: () => void;
  onCycleTime: () => void;
  onToggleMute: () => void;
  onToggleAutopilot: () => void;
  onToggleGhost: () => void;
  onToggleCopilot: () => void;
  onRestoreHud: () => void;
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
  onCycleCamera,
  onResetCar,
  onCycleTime,
  onToggleMute,
  onToggleAutopilot,
  onToggleGhost,
  onToggleCopilot,
  onRestoreHud,
  onAskPitWall,
  onPitStop,
  onTouchInput,
  onAnalogInput,
}) => {
  const device = useDeviceProfile();
  const [activePanel, setActivePanel] = useState<MeasurePanelId | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [radioQuery, setRadioQuery] = useState('');
  const [radioReply, setRadioReply] = useState<string | null>(null);
  const [visibleBannerSeq, setVisibleBannerSeq] = useState<number>(0);

  // Per-control pointerId refs so multi-touch thumbs never cancel each other on slight drift
  const steerPidRef = useRef<number | null>(null);
  const brakePidRef = useRef<number | null>(null);
  const gasPidRef = useRef<number | null>(null);
  const ersPidRef = useRef<number | null>(null);
  const drsPidRef = useRef<number | null>(null);
  const steerTrackRef = useRef<HTMLDivElement | null>(null);

  const [steerUiNorm, setSteerUiNorm] = useState(0); // -1 left thumb, +1 right thumb visual
  const [brakeDown, setBrakeDown] = useState(false);
  const [gasDown, setGasDown] = useState(false);
  const [ersDown, setErsDown] = useState(false);

  useEffect(() => {
    if (telemetry.lapEventSeq > 0 && telemetry.lapEventTitle) {
      setVisibleBannerSeq(telemetry.lapEventSeq);
      const timer = window.setTimeout(() => {
        setVisibleBannerSeq((prev) => (prev === telemetry.lapEventSeq ? 0 : prev));
      }, 3600);
      return () => window.clearTimeout(timer);
    }
  }, [telemetry.lapEventSeq, telemetry.lapEventTitle]);

  // Clear active touch inputs cleanly if HUD switches/pauses/hides
  useEffect(() => {
    if (telemetry.paused || telemetry.hudHidden) {
      steerPidRef.current = null;
      brakePidRef.current = null;
      gasPidRef.current = null;
      ersPidRef.current = null;
      drsPidRef.current = null;
      setSteerUiNorm(0);
      setBrakeDown(false);
      setGasDown(false);
      setErsDown(false);
      onAnalogInput({ active: false, steer: 0 });
      onTouchInput({
        throttle: false,
        brake: false,
        steerLeft: false,
        steerRight: false,
        ersBoost: false,
        drsToggle: false,
      });
    }
  }, [telemetry.paused, telemetry.hudHidden, onAnalogInput, onTouchInput]);

  const submitPitQuery = (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setRadioReply(onAskPitWall(trimmed));
    setRadioQuery('');
  };

  const togglePanel = (id: MeasurePanelId) => {
    setMoreOpen(false);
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
    return (
      <button
        type="button"
        onClick={onRestoreHud}
        className="fixed bottom-4 right-4 z-20 min-h-[44px] px-4 rounded-full bg-[#0f172a]/90 hover:bg-[#0f172a] text-white border border-white/25 text-[12px] font-semibold inline-flex items-center gap-2 cursor-pointer shadow-xl"
      >
        <Eye className="w-4 h-4" />
        <span>HUD Hidden — Tap or Press H to Restore</span>
      </button>
    );
  }

  const layout = settings.hudLayout;
  const safePadPct = layout.tvSafeMarginPct;
  const hudScale = layout.hudScale;
  const highContrast = Boolean(settings.highContrastHud);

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
    (settings.controlScheme === 'auto' && device.isTouchDevice);
  const showTiltPedals = settings.controlScheme === 'tilt';

  const isCompactHud = device.isCompactViewport;
  const isCompactHeight = device.isCompactHeight;

  const iconBtnBase =
    'min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition-colors cursor-pointer shrink-0 border';
  const iconBtnIdle = highContrast
    ? 'bg-black/95 hover:bg-black text-white border-white'
    : 'bg-[#0f172a]/82 hover:bg-[#0f172a]/95 text-white border-white/18';
  const iconBtnActive =
    'bg-[#dc2626] hover:bg-[#b91c1c] text-white border-[#fca5a5]/70';
  const iconBtnAiActive =
    'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-200/80 shadow-[0_0_12px_rgba(16,185,129,0.5)]';

  const showLapBanner =
    visibleBannerSeq > 0 && visibleBannerSeq === telemetry.lapEventSeq && Boolean(telemetry.lapEventTitle);

  const kb = settings.keyBindings;

  // Desktop-only virtual mirror (matches RaceEngine gate so tablets/phones never waste 2x GPU pass or show empty bezel)
  const showRearMirror =
    !device.isMobileOrTablet &&
    device.viewportWidth >= 900 &&
    device.viewportHeight >= 560 &&
    settings.cameraTuning.rearMirror &&
    cameraMode !== 'Map' &&
    cameraMode !== 'Top';

  // Proportional + tap-friendly Steer Pad solver
  const updateSteerPadFromClientX = (clientX: number) => {
    const el = steerTrackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const halfSpan = Math.max(24, rect.width * 0.42);
    const rawNorm = Math.max(-1, Math.min(1, (clientX - (rect.left + rect.width * 0.5)) / halfSpan));
    // Gentle non-linear lift near zero so tapping left/right half gives immediate authoritative turn-in
    const curved = Math.sign(rawNorm) * Math.pow(Math.abs(rawNorm), 0.74);
    setSteerUiNorm(rawNorm);
    // InputController convention: +1 = Left, -1 = Right
    onAnalogInput({ active: true, steer: -curved });
  };

  const requestIosGyroOnTrack = async () => {
    if (typeof DeviceOrientationEvent === 'undefined') return;
    const reqPerm = (
      DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<'granted' | 'denied'> }
    ).requestPermission;
    if (typeof reqPerm === 'function') {
      try {
        await reqPerm();
      } catch {
        // user declined
      }
    }
  };

  const renderMinimap = (sizeCls: string) =>
    layout.showMinimap && trackDiagrams ? (
      <div
        className={`rounded-2xl p-1.5 shrink-0 ${sizeCls} ${
          highContrast ? 'bg-black/95 border-2 border-white' : 'bg-[#0f172a]/80 border border-white/15'
        }`}
      >
        <svg viewBox="0 0 100 100" className="w-full h-full overflow-visible" aria-label="Circuit minimap">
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
    ) : null;

  return (
    <>
      {showRearMirror && (
        <div
          aria-hidden="true"
          className="fixed flex left-1/2 -translate-x-1/2 z-10 w-[min(260px,28vw)] h-[68px] rounded-xl border-2 border-white/40 shadow-[0_6px_22px_rgba(0,0,0,0.45)] pointer-events-none items-end justify-center pb-1"
          style={{ top: `calc(12px + ${safePadPct}vh)` }}
        >
          <span className="text-[9px] font-semibold uppercase tracking-[0.14em] text-white/85 bg-black/55 px-2 py-0.5 rounded">
            REAR MIRROR
          </span>
        </div>
      )}

      <div
        className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between"
        style={{
          padding: isCompactHud
            ? `max(8px, env(safe-area-inset-top)) max(10px, env(safe-area-inset-right)) max(8px, env(safe-area-inset-bottom)) max(10px, env(safe-area-inset-left))`
            : `calc(max(10px, env(safe-area-inset-top)) + ${safePadPct}vh) calc(max(12px, env(safe-area-inset-right)) + ${safePadPct}vw) calc(max(10px, env(safe-area-inset-bottom)) + ${safePadPct}vh) calc(max(12px, env(safe-area-inset-left)) + ${safePadPct}vw)`,
        }}
      >
        <div
          className="flex flex-col gap-1.5 origin-top"
          style={isCompactHud ? undefined : { transform: `scale(${hudScale})` }}
        >
          {isCompactHud ? (
            /* COMPACT MOBILE & LANDSCAPE-PHONE TOP HUD (Single strip on landscape, 2 clean rows on portrait) */
            <div className="flex flex-col gap-1.5">
              <div className="flex items-start justify-between gap-1.5">
                {/* Top-Left Minimap */}
                <div className="flex items-center gap-1.5 shrink-0">
                  {renderMinimap(isCompactHeight ? 'w-[46px] h-[46px]' : 'w-[62px] h-[62px]')}
                </div>

                {/* In Landscape Mobile, center Primary Telemetry inline to keep total top height <= 48px */}
                {isCompactHeight && (
                  <div className="flex-1 min-w-0 flex justify-center">
                    <RacePrimaryHud
                      telemetry={telemetry}
                      livery={livery}
                      settings={settings}
                      highContrast={highContrast}
                      compact
                    />
                  </div>
                )}

                {/* Top-Right Compact Controls: [Pit? | Camera | More | Pause] */}
                <div className="flex flex-col items-end gap-1.5 shrink-0">
                  <div className="flex items-center gap-1 pointer-events-auto">
                    {telemetry.canPitHere && !telemetry.pitting && (
                      <button
                        type="button"
                        onClick={onPitStop}
                        aria-label="Enter Pit Box"
                        className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center bg-amber-400 hover:bg-amber-300 text-[#111827] border border-amber-200 cursor-pointer shrink-0"
                      >
                        <Wrench className="w-4 h-4" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={onCycleCamera}
                      title={`Camera: ${cameraMode}`}
                      aria-label={`Switch Camera View (current ${cameraMode})`}
                      className={`${iconBtnBase} ${iconBtnIdle}`}
                    >
                      <Camera className="w-4 h-4" />
                    </button>

                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setMoreOpen((v) => !v)}
                        aria-label="More Race Controls"
                        aria-expanded={moreOpen}
                        className={`${iconBtnBase} ${moreOpen || activePanel ? iconBtnActive : iconBtnIdle}`}
                      >
                        {moreOpen ? <X className="w-4 h-4" /> : <MoreHorizontal className="w-4 h-4" />}
                      </button>

                      {moreOpen && (
                        <div className="absolute right-0 top-[50px] z-30 w-[216px] rounded-2xl bg-[#0f172a]/95 border border-white/20 p-2 shadow-2xl grid grid-cols-2 gap-1.5 text-white text-[11.5px] font-medium">
                          {(layout.showTelemetry || layout.showTiming) && (
                            <button
                              type="button"
                              onClick={() => togglePanel('telemetry')}
                              className={`min-h-[42px] px-2.5 rounded-xl flex items-center gap-1.5 cursor-pointer ${
                                activePanel === 'telemetry' ? 'bg-[#dc2626]' : 'bg-white/10 hover:bg-white/15'
                              }`}
                            >
                              <Gauge className="w-3.5 h-3.5 shrink-0" />
                              <span>Sectors</span>
                            </button>
                          )}

                          {layout.showLeaderboard &&
                            telemetry.raceMode === 'grandprix' &&
                            telemetry.standings.length > 0 && (
                              <button
                                type="button"
                                onClick={() => togglePanel('standings')}
                                className={`min-h-[42px] px-2.5 rounded-xl flex items-center gap-1.5 cursor-pointer ${
                                  activePanel === 'standings' ? 'bg-[#dc2626]' : 'bg-white/10 hover:bg-white/15'
                                }`}
                              >
                                <Trophy className="w-3.5 h-3.5 shrink-0" />
                                <span>Grid</span>
                              </button>
                            )}

                          <button
                            type="button"
                            onClick={() => togglePanel('engineer')}
                            className={`min-h-[42px] px-2.5 rounded-xl flex items-center gap-1.5 cursor-pointer ${
                              activePanel === 'engineer' ? 'bg-[#dc2626]' : 'bg-white/10 hover:bg-white/15'
                            }`}
                          >
                            <Radio className="w-3.5 h-3.5 shrink-0" />
                            <span>Engineer</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              onResetCar();
                              setMoreOpen(false);
                            }}
                            className="min-h-[42px] px-2.5 rounded-xl bg-white/10 hover:bg-white/15 flex items-center gap-1.5 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                            <span>Reset</span>
                          </button>

                          <button
                            type="button"
                            onClick={onCycleTime}
                            className="min-h-[42px] px-2.5 rounded-xl bg-white/10 hover:bg-white/15 flex items-center gap-1.5 cursor-pointer"
                          >
                            {timePreset === 'Night' || timePreset === 'Dusk' ? (
                              <Moon className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <Sun className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span>{timePreset}</span>
                          </button>

                          {telemetry.raceMode !== 'grandprix' && (
                            <button
                              type="button"
                              onClick={onToggleGhost}
                              className={`min-h-[42px] px-2.5 rounded-xl flex items-center gap-1.5 cursor-pointer ${
                                telemetry.ghostEnabled ? 'bg-[#dc2626]' : 'bg-white/10 hover:bg-white/15'
                              }`}
                            >
                              <Ghost className="w-3.5 h-3.5 shrink-0" />
                              <span>Ghost</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={onToggleMute}
                            className={`min-h-[42px] px-2.5 rounded-xl flex items-center gap-1.5 cursor-pointer ${
                              telemetry.muted ? 'bg-[#dc2626]' : 'bg-white/10 hover:bg-white/15'
                            }`}
                          >
                            {telemetry.muted ? (
                              <VolumeX className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <Volume2 className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span>{telemetry.muted ? 'Muted' : 'Sound'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              onToggleAutopilot();
                              setMoreOpen(false);
                            }}
                            className={`min-h-[42px] px-2.5 rounded-xl flex items-center gap-1.5 cursor-pointer ${
                              telemetry.autopilot ? 'bg-emerald-600' : 'bg-white/10 hover:bg-white/15'
                            }`}
                          >
                            <Bot className="w-3.5 h-3.5 shrink-0" />
                            <span>AI Drive</span>
                          </button>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={onTogglePause}
                      aria-label="Pause Race"
                      aria-pressed={telemetry.paused}
                      className={`${iconBtnBase} ${telemetry.paused ? iconBtnActive : iconBtnIdle}`}
                    >
                      {telemetry.paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                    </button>
                  </div>

                  <div className="max-h-[54dvh] overflow-y-auto no-scrollbar">
                    <RaceSecondaryPanels
                      activePanel={activePanel}
                      circuit={circuit}
                      telemetry={telemetry}
                      livery={livery}
                      settings={settings}
                      radioQuery={radioQuery}
                      radioReply={radioReply}
                      onChangeRadioQuery={setRadioQuery}
                      onSubmitPitQuery={submitPitQuery}
                      onToggleCopilot={onToggleCopilot}
                      onClosePanel={() => setActivePanel(null)}
                    />
                  </div>
                </div>
              </div>

              {/* Portrait Mobile compact telemetry strip directly under header */}
              {!isCompactHeight && (
                <div className="flex justify-center">
                  <RacePrimaryHud
                    telemetry={telemetry}
                    livery={livery}
                    settings={settings}
                    highContrast={highContrast}
                    compact
                  />
                </div>
              )}
            </div>
          ) : (
            /* DESKTOP / TABLET FULL TOP HUD */
            <div className="flex items-start justify-between gap-3">
              {(layout.showMinimap || layout.showElevation) && trackDiagrams ? (
                <div className="flex items-start gap-2 shrink-0">
                  {renderMinimap('w-[116px] h-[116px]')}

                  {layout.showElevation && (
                    <div
                      className={`rounded-2xl px-3 py-2.5 w-[188px] ${
                        highContrast ? 'bg-black/95 border-2 border-white' : 'bg-[#0f172a]/78 border border-white/15'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[10px] font-medium tracking-[0.06em] text-white/85 uppercase font-mono-tabular">
                        <span>TERRAIN · {loadedTrack?.elevationDeltaM ?? circuit.elevationDeltaM}M</span>
                        <span>
                          {Math.round(telemetry.currentElevationM)}M · {Math.round(telemetry.currentGradePct)}%
                        </span>
                      </div>
                      <svg
                        viewBox={`0 0 ${trackDiagrams.elevW} ${trackDiagrams.elevH}`}
                        className="w-full h-[36px] mt-1.5 overflow-visible"
                        aria-label="Circuit elevation profile"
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

              <div className={`flex flex-col items-center gap-2 ${showRearMirror ? 'mt-[76px]' : ''}`}>
                <RacePrimaryHud
                  telemetry={telemetry}
                  livery={livery}
                  settings={settings}
                  highContrast={highContrast}
                />
              </div>

              <div className="flex flex-col items-end gap-2 min-w-0">
                <div className="flex items-center flex-wrap justify-end gap-1.5 pointer-events-auto">
                  {(layout.showTelemetry || layout.showTiming) && (
                    <button
                      type="button"
                      onClick={() => togglePanel('telemetry')}
                      title="Detailed Telemetry & Sectors"
                      aria-label="Toggle Detailed Telemetry and Sectors"
                      aria-expanded={activePanel === 'telemetry'}
                      className={`${iconBtnBase} ${activePanel === 'telemetry' ? iconBtnActive : iconBtnIdle}`}
                    >
                      <Gauge className="w-4 h-4" />
                    </button>
                  )}

                  {layout.showLeaderboard &&
                    telemetry.raceMode === 'grandprix' &&
                    telemetry.standings.length > 0 && (
                      <button
                        type="button"
                        onClick={() => togglePanel('standings')}
                        title="Race Classification"
                        aria-label="Toggle Race Classification"
                        aria-expanded={activePanel === 'standings'}
                        className={`${iconBtnBase} ${activePanel === 'standings' ? iconBtnActive : iconBtnIdle}`}
                      >
                        <Trophy className="w-4 h-4" />
                      </button>
                    )}

                  <button
                    type="button"
                    onClick={() => togglePanel('engineer')}
                    title="Pit Wall Strategy & Driver Coach"
                    aria-label="Toggle Pit Wall Strategy and Driver Coach"
                    aria-expanded={activePanel === 'engineer'}
                    className={`${iconBtnBase} ${activePanel === 'engineer' ? iconBtnActive : iconBtnIdle}`}
                  >
                    <Radio className="w-4 h-4" />
                  </button>

                  {telemetry.canPitHere && !telemetry.pitting && (
                    <button
                      type="button"
                      onClick={onPitStop}
                      title={`Enter Pit Box (${formatKeyCode(kb.pit)})`}
                      aria-label="Enter Pit Box"
                      className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center bg-amber-400 hover:bg-amber-300 text-[#111827] border border-amber-200 transition-colors cursor-pointer shrink-0"
                    >
                      <Wrench className="w-4 h-4" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={onCycleCamera}
                    title={`Camera View: ${cameraMode} (${formatKeyCode(kb.camera)})`}
                    aria-label="Cycle Camera View"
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
                    onClick={onToggleAutopilot}
                    title={`AI Driver Takeover ${telemetry.autopilot ? 'Active' : 'Off'} (P)`}
                    aria-label="Toggle AI Driver Takeover"
                    aria-pressed={telemetry.autopilot}
                    className={`${iconBtnBase} ${telemetry.autopilot ? iconBtnAiActive : iconBtnIdle}`}
                  >
                    <Bot className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={onTogglePause}
                    title={telemetry.paused ? 'Resume Race (Esc)' : 'Pause Race & Setup (Esc)'}
                    aria-label="Pause Race"
                    aria-pressed={telemetry.paused}
                    className={`${iconBtnBase} ${telemetry.paused ? iconBtnActive : iconBtnIdle}`}
                  >
                    {telemetry.paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                  </button>
                </div>

                <RaceSecondaryPanels
                  activePanel={activePanel}
                  circuit={circuit}
                  telemetry={telemetry}
                  livery={livery}
                  settings={settings}
                  radioQuery={radioQuery}
                  radioReply={radioReply}
                  onChangeRadioQuery={setRadioQuery}
                  onSubmitPitQuery={submitPitQuery}
                  onToggleCopilot={onToggleCopilot}
                  onClosePanel={() => setActivePanel(null)}
                />
              </div>
            </div>
          )}

          {/* Center Start Lights, Transition Banners, One-Tap Resume AI, & Prioritized Alert */}
          <RaceAlerts
            telemetry={telemetry}
            showLapBanner={showLapBanner}
            onResumeManualDrive={onToggleAutopilot}
          />
        </div>

        {/* Bottom Desktop Keybind Legend */}
        {!isCompactHud && layout.showKeybinds && !showWheelControl && !showButtonsControl && !showTiltPedals ? (
          <div className="flex justify-center pointer-events-none">
            <div className="rounded-full bg-[#0f172a]/76 border border-white/15 px-4 py-1.5 text-[11px] text-white/85 font-mono-tabular flex items-center gap-3">
              <span>{formatKeyCode(kb.throttle)}/{formatKeyCode(kb.brake)} Pedals</span>
              <span>· {formatKeyCode(kb.steerLeft)}/{formatKeyCode(kb.steerRight)} Steer</span>
              {telemetry.ersAllowed && <span>· {formatKeyCode(kb.ers)} {telemetry.ersLabel}</span>}
              {telemetry.drsAllowed && <span>· {formatKeyCode(kb.drs)} DRS</span>}
              <span>· {formatKeyCode(kb.camera)} Cam · P AI · H Hide HUD</span>
            </div>
          </div>
        ) : (
          <div />
        )}
      </div>

      {/* Virtual Interactive F1 Steering Wheel */}
      {showWheelControl && (
        <OnScreenSteeringWheel
          maxAngleDeg={settings.wheelMaxAngleDeg}
          speedKmh={telemetry.speedKmh}
          speedUnit={settings.speedUnit}
          gear={telemetry.gear}
          rpmRatio={telemetry.rpmRatio}
          ersEnergy={telemetry.ersEnergy}
          ersActive={telemetry.ersActive}
          ersAllowed={telemetry.ersAllowed}
          ersLabel={telemetry.ersLabel}
          drsAvailable={telemetry.drsAvailable}
          drsOpen={telemetry.drsOpen}
          drsAllowed={telemetry.drsAllowed}
          liveryColor={livery.primary}
          onAnalogChange={onAnalogInput}
        />
      )}

      {/* Multi-Touch Captured Analog Slide/Tap Steer Pad OR Tilt/Gyro + Brake/Gas Pedals */}
      {(showButtonsControl || showTiltPedals) && (
        <div
          onContextMenu={(e) => e.preventDefault()}
          className="fixed inset-x-0 bottom-0 z-20 px-[max(12px,env(safe-area-inset-left))] pr-[max(12px,env(safe-area-inset-right))] sm:px-6 pb-[max(10px,env(safe-area-inset-bottom))] flex items-end justify-between pointer-events-none select-none"
        >
          {showButtonsControl ? (
            <div
              ref={steerTrackRef}
              role="slider"
              aria-label="Touch steering pad — tap or drag left and right"
              aria-valuemin={-100}
              aria-valuemax={100}
              aria-valuenow={Math.round(steerUiNorm * 100)}
              onPointerDown={(e) => {
                e.preventDefault();
                if (steerPidRef.current !== null) return;
                steerPidRef.current = e.pointerId;
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  // ignore
                }
                updateSteerPadFromClientX(e.clientX);
              }}
              onPointerMove={(e) => {
                if (steerPidRef.current !== e.pointerId) return;
                updateSteerPadFromClientX(e.clientX);
              }}
              onPointerUp={(e) => {
                if (steerPidRef.current !== e.pointerId) return;
                steerPidRef.current = null;
                setSteerUiNorm(0);
                onAnalogInput({ active: false, steer: 0 });
              }}
              onPointerCancel={(e) => {
                if (steerPidRef.current !== e.pointerId) return;
                steerPidRef.current = null;
                setSteerUiNorm(0);
                onAnalogInput({ active: false, steer: 0 });
              }}
              onLostPointerCapture={(e) => {
                if (steerPidRef.current !== e.pointerId) return;
                steerPidRef.current = null;
                setSteerUiNorm(0);
                onAnalogInput({ active: false, steer: 0 });
              }}
              className={`pointer-events-auto relative touch-none cursor-grab active:cursor-grabbing rounded-2xl border border-white/25 bg-[#0f172a]/82 shadow-xl flex items-center justify-between px-4 ${
                isCompactHeight ? 'w-[158px] h-[60px]' : 'w-[168px] sm:w-[196px] h-[68px] sm:h-[76px]'
              }`}
            >
              <span className="text-lg font-bold text-white/80 pointer-events-none">←</span>
              <div className="w-px h-6 bg-white/15 pointer-events-none" aria-hidden="true" />
              <span className="text-lg font-bold text-white/80 pointer-events-none">→</span>

              {/* Visual live steering thumb indicator */}
              <div
                aria-hidden="true"
                className="absolute top-1/2 left-1/2 -translate-y-1/2 pointer-events-none w-9 h-9 rounded-xl border border-white/50 transition-colors"
                style={{
                  transform: `translate(calc(-50% + ${Math.round(steerUiNorm * 52)}px), -50%)`,
                  backgroundColor:
                    Math.abs(steerUiNorm) > 0.05 ? livery.primary : 'rgba(255,255,255,0.16)',
                }}
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void requestIosGyroOnTrack()}
              className="pointer-events-auto bg-black/78 text-white/95 rounded-full px-3.5 py-2 min-h-[44px] inline-flex items-center text-[11px] font-medium border border-white/20 cursor-pointer"
            >
              Tilt Steering · {Math.round(telemetry.steerVisualDeg)}° (Tap to calibrate)
            </button>
          )}

          <div className="flex flex-col items-end gap-1.5 pointer-events-auto">
            {(telemetry.ersAllowed || telemetry.drsAllowed) && (
              <div className="flex items-center gap-1.5">
                {telemetry.ersAllowed && (
                  <button
                    type="button"
                    aria-pressed={ersDown || telemetry.ersActive}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      ersPidRef.current = e.pointerId;
                      try {
                        e.currentTarget.setPointerCapture(e.pointerId);
                      } catch {
                        // ignore
                      }
                      setErsDown(true);
                      onTouchInput({ ersBoost: true });
                    }}
                    onPointerUp={(e) => {
                      if (ersPidRef.current !== e.pointerId) return;
                      ersPidRef.current = null;
                      setErsDown(false);
                      onTouchInput({ ersBoost: false });
                    }}
                    onPointerCancel={(e) => {
                      if (ersPidRef.current !== e.pointerId) return;
                      ersPidRef.current = null;
                      setErsDown(false);
                      onTouchInput({ ersBoost: false });
                    }}
                    onLostPointerCapture={(e) => {
                      if (ersPidRef.current !== e.pointerId) return;
                      ersPidRef.current = null;
                      setErsDown(false);
                      onTouchInput({ ersBoost: false });
                    }}
                    className={`px-3 min-h-[44px] rounded-xl text-[11px] font-semibold active:scale-95 touch-none cursor-pointer ${
                      ersDown || telemetry.ersActive
                        ? 'bg-amber-300 text-[#111827] border border-white'
                        : 'bg-amber-400 text-[#111827]'
                    }`}
                  >
                    {telemetry.ersLabel} {Math.round(telemetry.ersEnergy)}%
                  </button>
                )}
                {telemetry.drsAllowed && (
                  <button
                    type="button"
                    aria-pressed={telemetry.drsOpen}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      drsPidRef.current = e.pointerId;
                      try {
                        e.currentTarget.setPointerCapture(e.pointerId);
                      } catch {
                        // ignore
                      }
                      onTouchInput({ drsToggle: true });
                    }}
                    onPointerUp={(e) => {
                      if (drsPidRef.current !== e.pointerId) return;
                      drsPidRef.current = null;
                      onTouchInput({ drsToggle: false });
                    }}
                    onPointerCancel={(e) => {
                      if (drsPidRef.current !== e.pointerId) return;
                      drsPidRef.current = null;
                      onTouchInput({ drsToggle: false });
                    }}
                    onLostPointerCapture={(e) => {
                      if (drsPidRef.current !== e.pointerId) return;
                      drsPidRef.current = null;
                      onTouchInput({ drsToggle: false });
                    }}
                    className={`px-3 min-h-[44px] rounded-xl text-[11px] font-semibold active:scale-95 touch-none cursor-pointer ${
                      telemetry.drsOpen
                        ? 'bg-emerald-500 text-white'
                        : telemetry.drsAvailable
                          ? 'bg-emerald-500/45 text-white border border-emerald-300'
                          : 'bg-[#0f172a]/85 text-white border border-white/20'
                    }`}
                  >
                    DRS
                  </button>
                )}
              </div>
            )}

            <div className="flex items-end gap-2">
              <button
                type="button"
                aria-pressed={brakeDown}
                onPointerDown={(e) => {
                  e.preventDefault();
                  brakePidRef.current = e.pointerId;
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {
                    // ignore
                  }
                  setBrakeDown(true);
                  onTouchInput({ brake: true });
                }}
                onPointerUp={(e) => {
                  if (brakePidRef.current !== e.pointerId) return;
                  brakePidRef.current = null;
                  setBrakeDown(false);
                  onTouchInput({ brake: false });
                }}
                onPointerCancel={(e) => {
                  if (brakePidRef.current !== e.pointerId) return;
                  brakePidRef.current = null;
                  setBrakeDown(false);
                  onTouchInput({ brake: false });
                }}
                onLostPointerCapture={(e) => {
                  if (brakePidRef.current !== e.pointerId) return;
                  brakePidRef.current = null;
                  setBrakeDown(false);
                  onTouchInput({ brake: false });
                }}
                className={`${
                  isCompactHeight
                    ? 'w-[62px] h-[60px]'
                    : 'w-[68px] sm:w-[76px] h-[68px] sm:h-[76px]'
                } rounded-2xl text-[12px] sm:text-[13px] font-semibold touch-none cursor-pointer border transition-transform ${
                  brakeDown
                    ? 'bg-red-600 text-white border-red-300 scale-95'
                    : 'bg-[#0f172a]/88 border-white/22 text-white'
                }`}
              >
                Brake
              </button>

              <button
                type="button"
                aria-pressed={gasDown}
                onPointerDown={(e) => {
                  e.preventDefault();
                  gasPidRef.current = e.pointerId;
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {
                    // ignore
                  }
                  setGasDown(true);
                  onTouchInput({ throttle: true });
                }}
                onPointerUp={(e) => {
                  if (gasPidRef.current !== e.pointerId) return;
                  gasPidRef.current = null;
                  setGasDown(false);
                  onTouchInput({ throttle: false });
                }}
                onPointerCancel={(e) => {
                  if (gasPidRef.current !== e.pointerId) return;
                  gasPidRef.current = null;
                  setGasDown(false);
                  onTouchInput({ throttle: false });
                }}
                onLostPointerCapture={(e) => {
                  if (gasPidRef.current !== e.pointerId) return;
                  gasPidRef.current = null;
                  setGasDown(false);
                  onTouchInput({ throttle: false });
                }}
                className={`${
                  isCompactHeight
                    ? 'w-[70px] h-[66px]'
                    : 'w-[76px] sm:w-[86px] h-[74px] sm:h-[82px]'
                } rounded-2xl text-[12px] sm:text-[13px] font-semibold touch-none cursor-pointer border transition-transform ${
                  gasDown
                    ? 'bg-emerald-500 text-white border-emerald-200 scale-95'
                    : 'bg-[#1a1d20]/95 border-white/28 text-white'
                }`}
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

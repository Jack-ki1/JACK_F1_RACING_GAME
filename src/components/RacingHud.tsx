import React, { useEffect, useMemo, useState } from 'react';
import {
  Bot,
  Eye,
  Gauge,
  Ghost,
  Moon,
  Pause,
  Play,
  Radio,
  Sun,
  Trophy,
  Volume2,
  VolumeX,
  Wrench,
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
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const [activePanel, setActivePanel] = useState<MeasurePanelId | null>(null);
  const [radioQuery, setRadioQuery] = useState('');
  const [radioReply, setRadioReply] = useState<string | null>(null);
  const [visibleBannerSeq, setVisibleBannerSeq] = useState<number>(0);

  useEffect(() => {
    if (telemetry.lapEventSeq > 0 && telemetry.lapEventTitle) {
      setVisibleBannerSeq(telemetry.lapEventSeq);
      const timer = window.setTimeout(() => {
        setVisibleBannerSeq((prev) => (prev === telemetry.lapEventSeq ? 0 : prev));
      }, 3600);
      return () => window.clearTimeout(timer);
    }
  }, [telemetry.lapEventSeq, telemetry.lapEventTitle]);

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

  const submitPitQuery = (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setRadioReply(onAskPitWall(trimmed));
    setRadioQuery('');
  };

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
    (settings.controlScheme === 'auto' && isTouchDevice);
  const showTiltPedals = settings.controlScheme === 'tilt';

  const iconBtnBase =
    'min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition-colors cursor-pointer shrink-0 border';
  const iconBtnIdle = highContrast
    ? 'bg-black/95 hover:bg-black text-white border-white'
    : 'bg-[#0f172a]/80 hover:bg-[#0f172a]/95 text-white border-white/18';
  const iconBtnActive =
    'bg-[#dc2626] hover:bg-[#b91c1c] text-white border-[#fca5a5]/70';
  const iconBtnAiActive =
    'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-200/80 shadow-[0_0_12px_rgba(16,185,129,0.5)]';

  const showLapBanner =
    visibleBannerSeq > 0 && visibleBannerSeq === telemetry.lapEventSeq && Boolean(telemetry.lapEventTitle);

  const kb = settings.keyBindings;

  return (
    <>
      <div
        className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between"
        style={{
          padding: `calc(max(10px, env(safe-area-inset-top)) + ${safePadPct}vh) calc(max(12px, env(safe-area-inset-right)) + ${safePadPct}vw) calc(max(10px, env(safe-area-inset-bottom)) + ${safePadPct}vh) calc(max(12px, env(safe-area-inset-left)) + ${safePadPct}vw)`,
        }}
      >
        <div className="flex flex-col gap-2 origin-top" style={{ transform: `scale(${hudScale})` }}>
          <div className="flex items-start justify-between gap-3">
            {/* TOP-LEFT: Terrain View (Track Minimap + Elevation Profile) */}
            {(layout.showMinimap || layout.showElevation) && trackDiagrams ? (
              <div className="flex items-start gap-2 shrink-0">
                {layout.showMinimap && (
                  <div
                    className={`rounded-2xl p-2 w-[92px] h-[92px] sm:w-[116px] sm:h-[116px] ${
                      highContrast ? 'bg-black/95 border-2 border-white' : 'bg-[#0f172a]/78 border border-white/15'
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
                )}

                {layout.showElevation && (
                  <div
                    className={`hidden sm:block rounded-2xl px-3 py-2.5 w-[188px] ${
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

            {/* TOP-CENTER: Optional Rear-view Mirror Frame + Persistent Primary Telemetry */}
            <div className="hidden md:flex flex-col items-center gap-2">
              {settings.cameraTuning.rearMirror &&
                cameraMode !== 'Map' &&
                cameraMode !== 'Top' && (
                  <div className="hidden lg:flex w-[260px] h-[64px] rounded-b-xl border-2 border-white/35 pointer-events-none items-end justify-center pb-1 shrink-0">
                    <span className="text-[9px] uppercase tracking-widest text-white/75 bg-black/45 px-2 rounded">
                      REAR MIRROR
                    </span>
                  </div>
                )}

              <RacePrimaryHud
                telemetry={telemetry}
                livery={livery}
                settings={settings}
                highContrast={highContrast}
              />
            </div>

            {/* TOP-RIGHT: Streamlined Accessible Action Bar */}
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

          {/* Mobile compact Primary HUD row */}
          <div className="flex justify-center md:hidden">
            <RacePrimaryHud
              telemetry={telemetry}
              livery={livery}
              settings={settings}
              highContrast={highContrast}
            />
          </div>

          {/* Center Start Lights, Transition Banners, One-Tap Resume AI, & Prioritized Alert */}
          <RaceAlerts
            telemetry={telemetry}
            showLapBanner={showLapBanner}
            onResumeManualDrive={onToggleAutopilot}
          />
        </div>

        {/* Bottom desktop Keybind Legend when enabled */}
        {layout.showKeybinds && !showWheelControl && !showButtonsControl && !showTiltPedals ? (
          <div className="hidden md:flex justify-center pointer-events-none">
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
                aria-label="Steer Left"
                onPointerDown={() => onTouchInput({ steerLeft: true })}
                onPointerUp={() => onTouchInput({ steerLeft: false })}
                onPointerLeave={() => onTouchInput({ steerLeft: false })}
                onPointerCancel={() => onTouchInput({ steerLeft: false })}
                onLostPointerCapture={() => onTouchInput({ steerLeft: false })}
                className="bg-[#0f172a]/85 border border-white/20 w-14 h-14 sm:w-16 sm:h-16 rounded-2xl text-xl font-bold text-white active:scale-95 touch-none cursor-pointer"
              >
                ←
              </button>
              <button
                type="button"
                aria-label="Steer Right"
                onPointerDown={() => onTouchInput({ steerRight: true })}
                onPointerUp={() => onTouchInput({ steerRight: false })}
                onPointerLeave={() => onTouchInput({ steerRight: false })}
                onPointerCancel={() => onTouchInput({ steerRight: false })}
                onLostPointerCapture={() => onTouchInput({ steerRight: false })}
                className="bg-[#0f172a]/85 border border-white/20 w-14 h-14 sm:w-16 sm:h-16 rounded-2xl text-xl font-bold text-white active:scale-95 touch-none cursor-pointer"
              >
                →
              </button>
            </div>
          ) : (
            <div className="bg-black/75 text-white/95 rounded-full px-3.5 py-2 min-h-[44px] inline-flex items-center text-[11px] font-medium border border-white/15">
              Tilt device to steer · {Math.round(telemetry.steerVisualDeg)}°
            </div>
          )}

          <div className="flex flex-col items-end gap-1.5 pointer-events-auto">
            {(telemetry.ersAllowed || telemetry.drsAllowed) && (
              <div className="flex items-center gap-1.5">
                {telemetry.ersAllowed && (
                  <button
                    type="button"
                    aria-pressed={telemetry.ersActive}
                    onPointerDown={() => onTouchInput({ ersBoost: true })}
                    onPointerUp={() => onTouchInput({ ersBoost: false })}
                    onPointerLeave={() => onTouchInput({ ersBoost: false })}
                    onPointerCancel={() => onTouchInput({ ersBoost: false })}
                    onLostPointerCapture={() => onTouchInput({ ersBoost: false })}
                    className={`px-3.5 min-h-[44px] rounded-xl text-[11.5px] font-semibold active:scale-95 touch-none cursor-pointer ${
                      telemetry.ersActive
                        ? 'bg-amber-300 text-[#111827] border border-white'
                        : 'bg-amber-400 text-[#111827]'
                    }`}
                  >
                    {telemetry.ersLabel}
                  </button>
                )}
                {telemetry.drsAllowed && (
                  <button
                    type="button"
                    aria-pressed={telemetry.drsOpen}
                    onPointerDown={() => onTouchInput({ drsToggle: true })}
                    onPointerUp={() => onTouchInput({ drsToggle: false })}
                    onPointerCancel={() => onTouchInput({ drsToggle: false })}
                    onLostPointerCapture={() => onTouchInput({ drsToggle: false })}
                    className={`px-3.5 min-h-[44px] rounded-xl text-[11.5px] font-semibold active:scale-95 touch-none cursor-pointer ${
                      telemetry.drsOpen
                        ? 'bg-emerald-500 text-white'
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
                onPointerDown={() => onTouchInput({ brake: true })}
                onPointerUp={() => onTouchInput({ brake: false })}
                onPointerLeave={() => onTouchInput({ brake: false })}
                onPointerCancel={() => onTouchInput({ brake: false })}
                onLostPointerCapture={() => onTouchInput({ brake: false })}
                className="bg-[#0f172a]/85 border border-white/20 w-[64px] sm:w-[76px] h-[64px] sm:h-[72px] rounded-2xl text-[12px] sm:text-[13px] font-semibold text-white active:scale-95 touch-none cursor-pointer"
              >
                Brake
              </button>
              <button
                type="button"
                onPointerDown={() => onTouchInput({ throttle: true })}
                onPointerUp={() => onTouchInput({ throttle: false })}
                onPointerLeave={() => onTouchInput({ throttle: false })}
                onPointerCancel={() => onTouchInput({ throttle: false })}
                onLostPointerCapture={() => onTouchInput({ throttle: false })}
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

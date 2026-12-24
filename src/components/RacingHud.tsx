import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Eye,
  Pause,
  Play,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { resolveWeatherProfile } from '../domain/weather';
import { formatKeyCode } from '../persistence/settingsStore';
import {
  CameraMode,
  CircuitMeta,
  GameSettings,
  HudTelemetry,
  LiveryOption,
  TireCompound,
  TrackData,
  WeatherMode,
} from '../types/racing';
import { RaceAlerts } from '../ui/RaceAlerts';
import { RacePrimaryHud } from '../ui/RacePrimaryHud';
import { MeasurePanelId, RaceSecondaryPanels } from '../ui/RaceSecondaryPanels';
import {
  BattleIndicatorWidget,
  DeltaBarWidget,
  FlagBannerWidget,
  resolveEffectiveHudTier,
  TimingTowerWidget,
} from '../ui/hud/BroadcastWidgets';
import { useHudSelector } from '../ui/hudStore';
import { useDeviceProfile } from '../ui/useDeviceProfile';
import { OnScreenSteeringWheel } from './OnScreenSteeringWheel';

interface RacingHudProps {
  circuit: CircuitMeta;
  loadedTrack: TrackData | null;
  telemetry?: HudTelemetry;
  livery: LiveryOption;
  cameraMode: CameraMode;
  weather?: WeatherMode;
  settings: GameSettings;
  onTogglePause: () => void;
  onCycleCamera: () => void;
  onToggleMute: () => void;
  onRestoreHud: () => void;
  onPitStop: () => void;
  onFlashback?: () => void;
  onSelectPitCompound?: (compound: TireCompound) => void;
  onTouchInput: (patch: {
    throttle?: boolean;
    brake?: boolean;
    steerLeft?: boolean;
    steerRight?: boolean;
    ersBoost?: boolean;
    drsToggle?: boolean;
    boost?: boolean;
  }) => void;
  onAnalogInput: (patch: {
    active?: boolean;
    steer?: number;
    throttle?: number;
    brake?: number;
    ersBoost?: boolean;
    drsToggle?: boolean;
  }) => void;
  remotePeer?: {
    driverTag: string;
    progressT: number;
    speedKmh: number;
    lapNumber: number;
  } | null;
}

const StaticMinimapTrack = React.memo<{ mapPath: string; startPt: number[] }>(({ mapPath, startPt }) => (
  <>
    <path
      d={mapPath}
      fill="none"
      stroke="rgba(0,0,0,0.55)"
      strokeWidth="6.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d={mapPath}
      fill="none"
      stroke="rgba(248,250,252,0.92)"
      strokeWidth="3.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx={startPt[0]} cy={startPt[1]} r="3.1" fill="#f59e0b" stroke="#0a0e16" strokeWidth="1" />
  </>
));

const StaticElevationPaths = React.memo<{ elevArea: string; elevLine: string }>(({ elevArea, elevLine }) => (
  <>
    <path d={elevArea} fill="rgba(255,255,255,0.16)" />
    <path d={elevLine} fill="none" stroke="rgba(255,255,255,0.92)" strokeWidth="1.6" />
  </>
));

const TouchHoldButton: React.FC<{
  pidRef: React.MutableRefObject<number | null>;
  pressed: boolean;
  className: string;
  onChange: (down: boolean, pressure?: number) => void;
  onPressure?: (pressure: number) => void;
  children: React.ReactNode;
}> = ({ pidRef, pressed, className, onChange, onPressure, children }) => {
  const release = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (pidRef.current !== e.pointerId) return;
    pidRef.current = null;
    onChange(false, 0);
  };
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onPointerDown={(e) => {
        e.preventDefault();
        pidRef.current = e.pointerId;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        onChange(true, e.pressure > 0 ? e.pressure : 1);
      }}
      onPointerMove={(e) => {
        if (pidRef.current !== e.pointerId || !onPressure) return;
        if (e.pressure > 0) onPressure(e.pressure);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      className={className}
    >
      {children}
    </button>
  );
};

export const RacingHud: React.FC<RacingHudProps> = ({
  circuit,
  loadedTrack,
  telemetry: telemetryProp,
  livery,
  cameraMode,
  weather = 'Dry',
  settings,
  onTogglePause,
  onCycleCamera,
  onToggleMute,
  onRestoreHud,
  onPitStop,
  onFlashback,
  onSelectPitCompound,
  onTouchInput,
  onAnalogInput,
  remotePeer = null,
}) => {
  const storeTelemetry = useHudSelector((t) => t);
  const telemetry = storeTelemetry ?? telemetryProp;
  const device = useDeviceProfile();
  const hudTier = resolveEffectiveHudTier(settings.hudTier, device.isMobilePhone);
  const [activePanel, setActivePanel] = useState<MeasurePanelId | null>(null);
  const [visibleBannerSeq, setVisibleBannerSeq] = useState<number>(0);

  // Per-control pointerId refs so multi-touch thumbs never cancel each other on slight drift
  const steerPidRef = useRef<number | null>(null);
  const brakePidRef = useRef<number | null>(null);
  const gasPidRef = useRef<number | null>(null);
  const boostPidRef = useRef<number | null>(null);
  const ersPidRef = useRef<number | null>(null);
  const drsPidRef = useRef<number | null>(null);
  const steerTrackRef = useRef<HTMLDivElement | null>(null);

  const [steerUiNorm, setSteerUiNorm] = useState(0); // -1 left thumb, +1 right thumb visual
  const [brakeDown, setBrakeDown] = useState(false);
  const [gasDown, setGasDown] = useState(false);
  const [gasHoldBoost, setGasHoldBoost] = useState(false);
  const [boostDown, setBoostDown] = useState(false);
  const [ersDown, setErsDown] = useState(false);

  // Holding Throttle continuously engages overdrive boost automatically for relentless acceleration
  useEffect(() => {
    if (!gasDown || telemetry.paused || telemetry.hudHidden) {
      setGasHoldBoost(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setGasHoldBoost(true);
      onTouchInput({ throttle: true, boost: true });
    }, 700);
    return () => window.clearTimeout(timer);
  }, [gasDown, telemetry.paused, telemetry.hudHidden, onTouchInput]);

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
      boostPidRef.current = null;
      ersPidRef.current = null;
      drsPidRef.current = null;
      setSteerUiNorm(0);
      setBrakeDown(false);
      setGasDown(false);
      setGasHoldBoost(false);
      setBoostDown(false);
      setErsDown(false);
      onAnalogInput({ active: false, steer: 0 });
      onTouchInput({
        throttle: false,
        brake: false,
        steerLeft: false,
        steerRight: false,
        ersBoost: false,
        drsToggle: false,
        boost: false,
      });
    }
  }, [telemetry.paused, telemetry.hudHidden, onAnalogInput, onTouchInput]);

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
        className="fixed bottom-4 right-4 z-20 min-h-[44px] px-4 rounded-xl bg-[#0f172a]/92 hover:bg-[#0f172a] text-white border border-white/25 text-[12px] font-semibold inline-flex items-center gap-2 cursor-pointer shadow-xl"
      >
        <Eye className="w-4 h-4" />
        <span>HUD Hidden — Tap or Press H to Restore</span>
      </button>
    );
  }

  const layout = settings.hudLayout;
  const safePadPct = Math.max(layout.tvSafeMarginPct, settings.tvMode ? 5 : 0);
  const hudScale =
    layout.hudScale *
    (settings.hudTextScale ?? 1) *
    (settings.tvMode ? 1.35 : 1);
  const highContrast = Boolean(settings.highContrastHud);

  const carSampleIdx = trackDiagrams
    ? Math.floor(telemetry.progressT * trackDiagrams.mapPts.length) % trackDiagrams.mapPts.length
    : 0;
  const carMapPt = trackDiagrams?.mapPts[carSampleIdx] ?? [50, 50];
  const carElevPt = trackDiagrams?.elevPts[carSampleIdx] ?? [0, 30];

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
    : 'bg-[#0a0e16]/88 hover:bg-[#141b28] text-white border-white/15';
  const iconBtnActive =
    'bg-[#dc2626] hover:bg-[#b91c1c] text-white border-[#fca5a5]/70';

  const showLapBanner =
    visibleBannerSeq > 0 && visibleBannerSeq === telemetry.lapEventSeq && Boolean(telemetry.lapEventTitle);

  const kb = settings.keyBindings;

  // Desktop-only virtual mirror (matches RaceEngine gate so tablets/phones never waste 2x GPU pass or show empty bezel)
  const showRearMirror =
    !device.isMobileOrTablet &&
    device.viewportWidth >= 900 &&
    device.viewportHeight >= 560 &&
    settings.cameraTuning.rearMirror;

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
        className={`rounded-xl p-1.5 shrink-0 shadow-xl ${sizeCls} ${
          highContrast ? 'bg-black/95 border-2 border-white' : 'bg-[#0a0e16]/88 border border-white/15 border-t-amber-400/50'
        }`}
      >
        <svg viewBox="0 0 100 100" className="w-full h-full overflow-visible" aria-label="Circuit minimap">
          <StaticMinimapTrack mapPath={trackDiagrams.mapPath} startPt={trackDiagrams.startPt} />
          {telemetry.standings
            .filter((s) => !s.isPlayer)
            .map((rival) => {
              const idx =
                Math.floor(rival.progressT * trackDiagrams.mapPts.length) %
                trackDiagrams.mapPts.length;
              const pt = trackDiagrams.mapPts[idx];
              return (
                <circle
                  key={rival.id}
                  cx={pt[0]}
                  cy={pt[1]}
                  r="3.2"
                  fill={rival.color}
                  stroke="#0f172a"
                  strokeWidth="0.9"
                />
              );
            })}
          {telemetry.ghostEnabled && telemetry.ghostProgressT !== null && (() => {
            const gIdx =
              Math.floor(telemetry.ghostProgressT * trackDiagrams.mapPts.length) %
              trackDiagrams.mapPts.length;
            const gPt = trackDiagrams.mapPts[gIdx];
            return (
              <circle
                cx={gPt[0]}
                cy={gPt[1]}
                r="4.2"
                fill="#38bdf8"
                fillOpacity="0.82"
                stroke="#ffffff"
                strokeWidth="1"
              />
            );
          })()}
          {remotePeer && (() => {
            const pIdx =
              Math.floor(remotePeer.progressT * trackDiagrams.mapPts.length) %
              trackDiagrams.mapPts.length;
            const pPt = trackDiagrams.mapPts[pIdx];
            return (
              <circle
                cx={pPt[0]}
                cy={pPt[1]}
                r="4.6"
                fill="#22d3ee"
                stroke="#ffffff"
                strokeWidth="1.2"
              />
            );
          })()}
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

  const isOnboardCam = cameraMode === 'Nose' || cameraMode === 'In-Vehicle';
  const wpHud = resolveWeatherProfile(telemetry.activeWeather ?? weather);
  const showSpeedVignette = !settings.reducedMotion && !telemetry.paused && telemetry.speedKmh > 265;
  const speedVignetteAlpha = showSpeedVignette
    ? Math.min(0.42, ((telemetry.speedKmh - 265) / 90) * 0.34 * (telemetry.drsOpen || telemetry.ersActive ? 1.18 : 1.0))
    : 0;
  const showVisorRain =
    !settings.reducedMotion &&
    !telemetry.paused &&
    wpHud.rainIntensity > 0.05 &&
    telemetry.speedKmh > 55;
  const visorRainOpacity = showVisorRain
    ? Math.min(
        0.54,
        (0.10 + Math.min(1, (telemetry.speedKmh - 55) / 210) * 0.34) *
          (0.35 + wpHud.rainIntensity * 0.72) *
          (isOnboardCam ? 1.0 : 0.52)
      )
    : 0;

  return (
    <>
      {showSpeedVignette && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-[4] pointer-events-none"
          style={{
            background:
              telemetry.drsOpen || telemetry.ersActive
                ? `radial-gradient(ellipse at center, rgba(0,0,0,0) 60%, rgba(14,165,233,${(speedVignetteAlpha * 0.28).toFixed(3)}) 84%, rgba(2,6,23,${speedVignetteAlpha.toFixed(3)}) 100%)`
                : `radial-gradient(ellipse at center, rgba(0,0,0,0) 62%, rgba(2,6,23,${speedVignetteAlpha.toFixed(3)}) 100%)`,
          }}
        />
      )}

      {showVisorRain && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-[5] pointer-events-none overflow-hidden"
          style={{
            opacity: visorRainOpacity,
            WebkitMaskImage: 'radial-gradient(ellipse at center, transparent 54%, black 92%)',
            maskImage: 'radial-gradient(ellipse at center, transparent 54%, black 92%)',
            backgroundImage: [
              'radial-gradient(2px 6px at 8% 18%, rgba(226,242,255,0.65) 45%, transparent 100%)',
              'radial-gradient(2px 7px at 92% 24%, rgba(226,242,255,0.6) 45%, transparent 100%)',
              'radial-gradient(2px 8px at 14% 78%, rgba(226,242,255,0.55) 45%, transparent 100%)',
              'radial-gradient(2px 8px at 88% 72%, rgba(226,242,255,0.6) 45%, transparent 100%)',
              'radial-gradient(1.5px 5px at 22% 10%, rgba(255,255,255,0.5) 45%, transparent 100%)',
              'radial-gradient(1.5px 5px at 78% 12%, rgba(255,255,255,0.5) 45%, transparent 100%)',
              'repeating-linear-gradient(108deg, transparent 0px, transparent 34px, rgba(219,234,254,0.16) 35px, transparent 37px)',
              'repeating-linear-gradient(72deg, transparent 0px, transparent 42px, rgba(219,234,254,0.14) 43px, transparent 45px)',
            ].join(', '),
          }}
        />
      )}

      {showRearMirror && (
        <div
          aria-hidden="true"
          className="fixed flex left-1/2 -translate-x-1/2 z-10 w-[min(260px,28vw)] h-[68px] rounded-xl border-2 border-white/40 shadow-[0_6px_22px_rgba(0,0,0,0.45)] pointer-events-none items-end justify-center pb-1"
          style={{ top: `calc(12px + ${safePadPct}vh)` }}
        >
          <span className="font-display text-[9px] font-semibold uppercase tracking-[0.16em] text-white/90 bg-black/60 px-2.5 py-0.5 rounded">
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
          {(() => {
            const iconBtn = (
              onClick: () => void,
              label: string,
              title: string | undefined,
              active: boolean,
              icon: React.ReactNode,
              pressed?: boolean,
              expanded?: boolean
            ) => (
              <button
                type="button"
                onClick={onClick}
                title={title}
                aria-label={label}
                aria-pressed={pressed}
                aria-expanded={expanded}
                className={`${iconBtnBase} ${active ? iconBtnActive : iconBtnIdle}`}
              >
                {icon}
              </button>
            );
            const muteIcon = telemetry.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />;
            const pauseIcon = telemetry.paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />;
            const topRightControls = (
              <div className={`flex items-start shrink-0 pointer-events-auto ${isCompactHud ? 'gap-1' : 'gap-1.5'}`}>
                {iconBtn(
                  onCycleCamera,
                  `Camera: ${cameraMode} (${formatKeyCode(kb.camera)})`,
                  `Camera: ${cameraMode} (${formatKeyCode(kb.camera)})`,
                  false,
                  <Camera className="w-4 h-4" />
                )}
                {iconBtn(
                  onToggleMute,
                  telemetry.muted ? 'Turn Audio ON' : 'Turn Audio OFF',
                  telemetry.muted ? 'Turn Audio ON' : 'Turn Audio OFF',
                  telemetry.muted,
                  muteIcon,
                  telemetry.muted
                )}
                {iconBtn(
                  onTogglePause,
                  'Pause Race',
                  telemetry.paused ? 'Resume Race (Esc)' : 'Pause Race (Esc)',
                  telemetry.paused,
                  pauseIcon,
                  telemetry.paused
                )}
              </div>
            );
            return isCompactHud ? (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-start justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 shrink-0">
                    {renderMinimap('w-[72px] h-[72px]')}
                  </div>

                  <div className="flex-1 min-w-0 flex justify-center">
                    <RacePrimaryHud
                      telemetry={telemetry}
                      livery={livery}
                      settings={settings}
                      highContrast={highContrast}
                      compact
                    />
                  </div>

                  {topRightControls}
                </div>
              </div>
            ) : (
              <div className="flex items-start justify-between gap-2.5">
                {layout.showMinimap && trackDiagrams ? (
                  <div className="flex items-start gap-2 shrink-0">
                    {renderMinimap('w-[108px] h-[108px] xl:w-[124px] xl:h-[124px]')}
                  </div>
                ) : (
                  <div />
                )}

                <div
                  className={`flex-1 min-w-0 flex flex-col items-center gap-1 ${showRearMirror ? 'mt-[78px]' : ''}`}
                >
                  <RacePrimaryHud
                    telemetry={telemetry}
                    livery={livery}
                    settings={settings}
                    highContrast={highContrast}
                  />
                  {layout.showTiming && <DeltaBarWidget sectors={telemetry.sectors} />}
                  {remotePeer && (
                    <div className="pointer-events-none px-2.5 py-0.5 rounded-md bg-cyan-950/85 border border-cyan-400/50 text-[10.5px] font-mono-tabular text-cyan-100">
                      P2P {remotePeer.driverTag} · L{Math.max(1, remotePeer.lapNumber)} · {Math.round(remotePeer.speedKmh)} {settings.speedUnit === 'mph' ? 'mph' : 'km/h'}
                    </div>
                  )}
                </div>

                <div className="flex flex-col items-end gap-2 shrink-0 min-w-0">
                  {topRightControls}
                  {activePanel && (
                    <RaceSecondaryPanels
                      activePanel={activePanel}
                      circuit={circuit}
                      telemetry={telemetry}
                      livery={livery}
                      settings={settings}
                      onClosePanel={() => setActivePanel(null)}
                    />
                  )}
                </div>
              </div>
            );
          })()}

          {/* Center Start Lights, Transition Banners, Flag & Battle Indicators, & Prioritized Alert */}
          <div className="flex flex-col items-center gap-1.5">
            {hudTier === 'Broadcast' && <BattleIndicatorWidget />}
            {hudTier !== 'Minimal' && (
              <FlagBannerWidget colorBlind={Boolean(settings.colorBlindFlags)} />
            )}
            <RaceAlerts telemetry={telemetry} showLapBanner={showLapBanner} />
          </div>

          {/* Left Broadcast Timing Tower (desktop only; Race Engineer radio removed) */}
          {!isCompactHud && hudTier === 'Broadcast' && (
            <div className="flex items-start justify-between gap-3 px-0.5">
              <TimingTowerWidget settings={settings} />
            </div>
          )}
        </div>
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
              className={`pointer-events-auto relative touch-none cursor-grab active:cursor-grabbing rounded-2xl border border-white/22 bg-[#0a0e16]/86 shadow-2xl flex items-center justify-between px-3.5 ${
                isCompactHeight ? 'w-[162px] h-[62px]' : 'w-[172px] sm:w-[202px] h-[70px] sm:h-[78px]'
              }`}
            >
              <span className="text-xl font-light text-white/75 pointer-events-none select-none">&lsaquo;</span>
              <div className="w-12 h-12 rounded-full border border-white/12 pointer-events-none" aria-hidden="true" />
              <span className="text-xl font-light text-white/75 pointer-events-none select-none">&rsaquo;</span>

              {/* Circular live steering thumb handle */}
              <div
                aria-hidden="true"
                className="absolute top-1/2 left-1/2 pointer-events-none w-11 h-11 rounded-full border-2 shadow-lg transition-colors"
                style={{
                  transform: `translate(calc(-50% + ${Math.round(steerUiNorm * 52)}px), -50%)`,
                  borderColor: Math.abs(steerUiNorm) > 0.05 ? livery.primary : 'rgba(255,255,255,0.6)',
                  backgroundColor:
                    Math.abs(steerUiNorm) > 0.05 ? 'rgba(245,158,11,0.28)' : 'rgba(255,255,255,0.12)',
                }}
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void requestIosGyroOnTrack()}
              className="pointer-events-auto bg-[#0f172a]/88 text-white/95 rounded-xl px-3.5 py-2 min-h-[44px] inline-flex items-center text-[11px] font-medium border border-white/20 cursor-pointer"
            >
              Tilt Steering · {Math.round(telemetry.steerVisualDeg)}° (Tap to calibrate)
            </button>
          )}

          <div className="flex flex-col items-end gap-1.5 pointer-events-auto">
            {(telemetry.ersAllowed || telemetry.drsAllowed) && (
              <div className="flex items-center gap-1.5">
                {telemetry.ersAllowed && (
                  <TouchHoldButton
                    pidRef={ersPidRef}
                    pressed={ersDown || telemetry.ersActive}
                    onChange={(down) => {
                      setErsDown(down);
                      onTouchInput({ ersBoost: down });
                    }}
                    className={`px-3 min-h-[44px] rounded-xl text-[11px] font-semibold active:scale-95 touch-none cursor-pointer ${
                      ersDown || telemetry.ersActive
                        ? 'bg-amber-300 text-[#111827] border border-white'
                        : 'bg-amber-400 text-[#111827]'
                    }`}
                  >
                    {telemetry.ersLabel} {Math.round(telemetry.ersEnergy)}%
                  </TouchHoldButton>
                )}
                {telemetry.drsAllowed && (
                  <TouchHoldButton
                    pidRef={drsPidRef}
                    pressed={telemetry.drsOpen}
                    onChange={(down) => onTouchInput({ drsToggle: down })}
                    className={`px-3 min-h-[44px] rounded-xl text-[11px] font-semibold active:scale-95 touch-none cursor-pointer ${
                      telemetry.drsOpen
                        ? 'bg-emerald-500 text-white'
                        : telemetry.drsAvailable
                          ? 'bg-emerald-500/45 text-white border border-emerald-300'
                          : 'bg-[#0f172a]/85 text-white border border-white/20'
                    }`}
                  >
                    DRS
                  </TouchHoldButton>
                )}
              </div>
            )}

            <div className="flex flex-col items-end gap-1.5">
              <TouchHoldButton
                pidRef={boostPidRef}
                pressed={boostDown}
                onChange={(down) => {
                  setBoostDown(down);
                  onTouchInput({ boost: down, throttle: down || gasDown });
                }}
                className={`${
                  isCompactHeight ? 'w-[70px] h-[36px]' : 'w-[76px] sm:w-[86px] h-[40px]'
                } rounded-xl text-[11px] font-bold tracking-wide touch-none cursor-pointer border transition-transform ${
                  boostDown
                    ? 'bg-amber-400 text-[#0a0e16] border-amber-100 scale-95'
                    : 'bg-[#0a0e16]/88 border-amber-400/65 text-amber-300'
                }`}
              >
                Boost
              </TouchHoldButton>
            <div className="flex items-end gap-2">
              <TouchHoldButton
                pidRef={brakePidRef}
                pressed={brakeDown}
                onChange={(down) => {
                  setBrakeDown(down);
                  onTouchInput({ brake: down });
                }}
                className={`${
                  isCompactHeight
                    ? 'w-[62px] h-[60px]'
                    : 'w-[68px] sm:w-[76px] h-[68px] sm:h-[76px]'
                } rounded-2xl text-[12px] sm:text-[13px] font-bold touch-none cursor-pointer border transition-transform shadow-xl ${
                  brakeDown
                    ? 'bg-red-600 text-white border-red-300 scale-95'
                    : 'bg-[#0a0e16]/88 border-white/22 text-white'
                }`}
              >
                {telemetry.gear < 0 ? 'Rev (R)' : 'Brake'}
              </TouchHoldButton>

              <TouchHoldButton
                pidRef={gasPidRef}
                pressed={gasDown}
                onChange={(down, pressure = 1) => {
                  setGasDown(down);
                  if (!down) {
                    setGasHoldBoost(false);
                  }
                  // Pressing the throttle firmly (pressure >= 0.58) engages overdrive boost immediately
                  const forceBoost = down && pressure >= 0.58;
                  if (forceBoost) {
                    setGasHoldBoost(true);
                  }
                  onTouchInput({ throttle: down, boost: forceBoost || (down && gasHoldBoost) || boostDown });
                }}
                onPressure={(pressure) => {
                  if (!gasDown) return;
                  if (pressure >= 0.58 && !gasHoldBoost) {
                    setGasHoldBoost(true);
                  }
                  onTouchInput({
                    throttle: true,
                    boost: pressure >= 0.58 || gasHoldBoost || boostDown,
                  });
                }}
                className={`${
                  isCompactHeight
                    ? 'w-[70px] h-[66px]'
                    : 'w-[76px] sm:w-[86px] h-[74px] sm:h-[82px]'
                } rounded-2xl text-[12px] sm:text-[13px] font-bold touch-none cursor-pointer border-2 transition-transform shadow-xl ${
                  gasDown
                    ? 'bg-emerald-500 text-white border-emerald-200 scale-95'
                    : 'bg-[#0a0e16]/90 border-emerald-400/80 text-white'
                }`}
              >
                Throttle
              </TouchHoldButton>
            </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

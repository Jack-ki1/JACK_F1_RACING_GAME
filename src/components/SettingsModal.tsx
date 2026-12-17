import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  LayoutGrid,
  Play,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import { getCarEraSpec } from '../data/cars';
import { getEraRuleset } from '../domain/rulesets';
import { evaluateAero } from '../simulation/AeroModel';
import {
  exportProfileBundle,
  importProfileBundle,
  triggerJsonDownload,
} from '../persistence/exportImport';
import {
  clearStoredData,
  getLastPersistenceWarning,
} from '../persistence/lapStore';
import {
  CAR_SETUP_PRESETS,
  parseCarSetupJson,
  serializeCarSetupJson,
} from '../persistence/carSetupPresets';
import {
  DEFAULT_CAR_SETUP,
  DEFAULT_SETTINGS,
  formatKeyCode,
} from '../persistence/settingsStore';
import {
  AssistLevel,
  CameraMode,
  CarTuningSetup,
  CircuitMeta,
  ControlScheme,
  ErsDeployMode,
  GameSettings,
  GearRatioPreset,
  GraphicsQuality,
  HudTier,
  KeyBindings,
  RaceConfig,
  SpeedUnit,
  SteeringSensitivity,
} from '../types/racing';
import type { PwaControlsState } from '../pwa/usePWA';
import { ModalShell } from '../ui/ModalShell';
import { PairingQrSvg } from '../ui/PairingQrSvg';
import {
  ControllerPromptBar,
  useControllerBrand,
  useSpatialNavigation,
} from '../ui/spatialNav';
import { TouchControlCalibration } from '../ui/TouchControlCalibration';

interface SettingsModalProps {
  settings: GameSettings;
  circuit: CircuitMeta;
  raceConfig: RaceConfig;
  cameraMode: CameraMode;
  steeringSensitivity: SteeringSensitivity;
  inRace?: boolean;
  performanceMode?: boolean;
  pwaControls?: PwaControlsState;
  padRoomCode?: string | null;
  padStatus?: 'waiting' | 'connecting' | 'connected' | 'closed' | null;
  onStartPadHost?: () => void;
  onStopPadHost?: () => void;
  onUpdateSettings: (next: GameSettings) => void;
  onApplyImportedBundle?: (settings: GameSettings, raceConfig: RaceConfig) => void;
  onChangeCamera: (mode: CameraMode) => void;
  onChangeSteering: (s: SteeringSensitivity) => void;
  onRestartRace: () => void;
  onBackToPaddock: () => void;
  onContinue: () => void;
}

type SettingsTab = 'tuning' | 'controls' | 'views' | 'audio';

const CONTROL_SCHEMES: { id: ControlScheme; label: string; desc: string }[] = [
  { id: 'auto', label: 'Auto Detect', desc: 'Keyboard/Gamepad on desktop, Touch on mobile' },
  { id: 'mouse', label: 'Mouse Steer', desc: 'Viewport X steering (press V) + height or button pedals' },
  { id: 'wheel', label: 'Steering Wheel', desc: 'Interactive rotary open-wheel steering wheel + pedals' },
  { id: 'buttons', label: 'Control Buttons', desc: 'On-screen directional paddles + pedals' },
  { id: 'keyboard', label: 'Keyboard', desc: 'Custom keyboard or TV D-pad bindings' },
  { id: 'gamepad', label: 'Gamepad / TV', desc: 'Xbox, PlayStation, USB wheel, or TV remote' },
  { id: 'tilt', label: 'Tilt / Gyro', desc: 'Tilt mobile/tablet device to steer' },
];

const CAMERA_OPTIONS: CameraMode[] = ['Chase', 'Nose', 'Deep', 'Overhead'];
const GEAR_RATIOS: GearRatioPreset[] = ['Short', 'Balanced', 'Tall'];
const ERS_MODES: ErsDeployMode[] = ['Harvest', 'Balanced', 'Attack', 'Quali'];

const BINDING_LABELS: { key: keyof KeyBindings; label: string }[] = [
  { key: 'throttle', label: 'Throttle / Gas' },
  { key: 'brake', label: 'Brake / Reverse' },
  { key: 'steerLeft', label: 'Steer Left' },
  { key: 'steerRight', label: 'Steer Right' },
  { key: 'ers', label: 'ERS / KERS Boost' },
  { key: 'drs', label: 'DRS Rear Wing' },
  { key: 'handbrake', label: 'Handbrake' },
  { key: 'pit', label: 'Pit Box' },
  { key: 'camera', label: 'Cycle Camera' },
];

const SliderRow: React.FC<{
  label: string;
  display: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (val: number) => void;
  boldDisplay?: boolean;
}> = ({ label, display, min, max, step, value, onChange, boldDisplay }) => (
  <div>
    <div className="flex justify-between text-[12px] text-[#334155] mb-1">
      <span>{label}</span>
      <span className={`font-mono-tabular${boldDisplay ? ' font-semibold text-[#0f172a]' : ' text-[#0f172a]'}`}>{display}</span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(+e.target.value)}
      className="w-full accent-[#0284c7] cursor-pointer"
    />
  </div>
);

const CheckTile: React.FC<{ label: string; checked: boolean; onChange: (checked: boolean) => void }> = ({
  label,
  checked,
  onChange,
}) => (
  <label className="flex items-center gap-2.5 px-3 min-h-[44px] rounded-xl bg-white/60 border border-slate-900/10 cursor-pointer text-[12.5px] text-[#0f172a] hover:bg-white/85">
    <input
      type="checkbox"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="w-5 h-5 shrink-0 accent-[#0284c7] cursor-pointer"
    />
    <span>{label}</span>
  </label>
);

function SegmentedGroup<T extends string | number | undefined>({
  colsClass,
  options,
  value,
  onChange,
  btnClass = 'min-h-[40px] py-1.5 rounded-lg text-[12px]',
}: {
  colsClass: string;
  options: readonly { value: T; label: React.ReactNode }[];
  value: T;
  onChange: (val: T) => void;
  btnClass?: string;
}) {
  return (
    <div className={`grid ${colsClass} gap-1 p-1 rounded-xl bg-slate-900/[0.08] border border-slate-900/12`}>
      {options.map((opt, idx) => (
        <button
          key={String(opt.value ?? idx)}
          type="button"
          onClick={() => onChange(opt.value)}
          className={`${btnClass} cursor-pointer transition-colors ${
            value === opt.value
              ? 'bg-[#0f172a] text-white font-semibold shadow-xs'
              : 'text-[#334155] hover:text-[#0f172a] hover:bg-white/65'
          }`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

const CardPanel: React.FC<{ className?: string; children: React.ReactNode }> = ({ className = '', children }) => (
  <div className={`p-4 rounded-xl gorace-card text-[#0f172a] ${className}`}>{children}</div>
);

const ToggleSwitch: React.FC<{
  title: string;
  subtitle?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  rowClass?: string;
  titleClass?: string;
}> = ({
  title,
  subtitle,
  checked,
  onChange,
  rowClass = 'min-h-[44px] py-1',
  titleClass = 'text-[13px] font-medium text-[#0f172a]',
}) => (
  <label className={`${rowClass} flex items-center justify-between gap-3 cursor-pointer`}>
    <div>
      <div className={titleClass}>{title}</div>
      {subtitle && <div className="text-[11px] text-[#475569]">{subtitle}</div>}
    </div>
    <input
      type="checkbox"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="w-5 h-5 shrink-0 accent-[#0284c7] cursor-pointer"
    />
  </label>
);

const CHIP_BTN_CLS = 'px-3 min-h-[38px] rounded-lg text-[11.5px] font-medium cursor-pointer';
const HEADER_PILL_CLS =
  'px-3.5 min-h-[40px] rounded-lg bg-white/75 hover:bg-white border border-slate-900/12 text-[#0f172a] text-[12.5px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer';

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  circuit,
  raceConfig,
  cameraMode,
  steeringSensitivity,
  inRace = true,
  performanceMode = false,
  pwaControls,
  padRoomCode = null,
  padStatus = null,
  onStartPadHost,
  onStopPadHost,
  onUpdateSettings,
  onApplyImportedBundle,
  onChangeCamera,
  onChangeSteering,
  onRestartRace,
  onBackToPaddock,
  onContinue,
}) => {
  const [tab, setTab] = useState<SettingsTab>(inRace ? 'tuning' : 'controls');
  const [listeningKey, setListeningKey] = useState<keyof KeyBindings | null>(null);
  const [gyroNotice, setGyroNotice] = useState<string | null>(null);
  const [storageNotice, setStorageNotice] = useState<string | null>(getLastPersistenceWarning());
  const [ffbWheelName, setFfbWheelName] = useState<string | null>(null);
  const [ffbNotice, setFfbNotice] = useState<string | null>(null);
  const [setupNotice, setSetupNotice] = useState<string | null>(null);
  const [iosGuideOpen, setIosGuideOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const setupFileInputRef = useRef<HTMLInputElement | null>(null);
  const modalNavRef = useRef<HTMLDivElement | null>(null);
  const controllerBrand = useControllerBrand();

  useSpatialNavigation({
    containerRef: modalNavRef,
    enabled: !listeningKey,
    onBack: onContinue,
  });

  const padUrl = useMemo(() => {
    if (!padRoomCode || typeof window === 'undefined') return '';
    return `${window.location.origin}/pad?room=${padRoomCode}`;
  }, [padRoomCode]);

  const eraRules = useMemo(() => getEraRuleset(raceConfig.carEra), [raceConfig.carEra]);

  const patchSettings = (patch: Partial<GameSettings>) => onUpdateSettings({ ...settings, ...patch });

  const handleSelectControlScheme = async (scheme: ControlScheme) => {
    setGyroNotice(null);
    if (scheme === 'tilt' && typeof DeviceOrientationEvent !== 'undefined') {
      const reqPerm = (
        DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<'granted' | 'denied'> }
      ).requestPermission;
      if (typeof reqPerm === 'function') {
        try {
          if ((await reqPerm()) !== 'granted') {
            setGyroNotice('Motion sensor permission was declined by the browser.');
          }
        } catch {
          setGyroNotice('Unable to request motion sensor access on this device.');
        }
      }
    }
    patchSettings({ controlScheme: scheme });
  };

  useEffect(() => {
    if (!listeningKey) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        setListeningKey(null);
        return;
      }
      onUpdateSettings({
        ...settings,
        keyBindings: {
          ...settings.keyBindings,
          [listeningKey]: e.code,
        },
      });
      setListeningKey(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [listeningKey, settings, onUpdateSettings]);

  const setHudFlag = (key: keyof GameSettings['hudLayout'], val: boolean | number) =>
    patchSettings({ hudLayout: { ...settings.hudLayout, [key]: val } });

  const setCamTune = (key: keyof GameSettings['cameraTuning'], val: number | boolean) =>
    patchSettings({ cameraTuning: { ...settings.cameraTuning, [key]: val } });

  const updateCarSetup = (patch: Partial<CarTuningSetup>) =>
    patchSettings({ carSetup: { ...settings.carSetup, ...patch } });

  const handleExportSetup = () => {
    const json = serializeCarSetupJson(settings.carSetup);
    triggerJsonDownload(`jack-race-setup-${raceConfig.carEra}-${circuit.id}.json`, JSON.parse(json));
    setSetupNotice(`Exported ${getCarEraSpec(raceConfig.carEra).code} setup JSON.`);
  };

  const handleImportSetupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    e.target.value = '';
    const parsed = parseCarSetupJson(text);
    if (!parsed.ok) {
      setSetupNotice(`Setup import error: ${parsed.error}`);
      return;
    }
    updateCarSetup(parsed.setup);
    setSetupNotice(`Applied setup from ${file.name}.`);
  };

  const handleExportProfile = () => {
    const bundle = exportProfileBundle();
    triggerJsonDownload(`jack-race-profile-${new Date().toISOString().slice(0, 10)}.json`, bundle);
    setStorageNotice(`Exported settings + ${bundle.lapRecords.length} circuit record(s).`);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const res = importProfileBundle(text);
    e.target.value = '';
    if (!res.ok) {
      setStorageNotice(`Import failed: ${res.error ?? 'Unknown error'}`);
      return;
    }
    if (onApplyImportedBundle) {
      onApplyImportedBundle(res.settings, res.raceConfig);
    } else {
      onUpdateSettings(res.settings);
    }
    setStorageNotice(`Imported profile + ${res.importedRecords} circuit record(s).`);
  };

  const handleClearScope = async (scope: 'records' | 'ghosts' | 'trackCache' | 'all', label: string) => {
    await clearStoredData(scope);
    if (scope === 'all') {
      onUpdateSettings(structuredClone(DEFAULT_SETTINGS));
    }
    setStorageNotice(`${label} cleared.`);
  };

  const setup = settings.carSetup;
  const perfMetrics = useMemo(() => {
    const topSpeed = Math.round(
      Math.max(
        35,
        Math.min(
          99,
          82 -
            (setup.rearWing - 24) * 0.65 -
            (setup.frontWing - 24) * 0.25 +
            (setup.gearRatio === 'Tall' ? 9 : setup.gearRatio === 'Short' ? -8 : 0) +
            (eraRules.hasHybridErs
              ? setup.ersMode === 'Quali'
                ? 6
                : setup.ersMode === 'Attack'
                  ? 4
                  : 0
              : 0)
        )
      )
    );
    const downforce = Math.round(
      Math.max(
        30,
        Math.min(
          99,
          55 + (setup.frontWing + setup.rearWing) * 0.42 + (28 - setup.rideHeightMm) * 0.75
        )
      )
    );
    const braking = Math.round(
      Math.max(
        40,
        Math.min(99, 72 + (setup.frontWing - 20) * 0.25 + (setup.brakeBiasPct - 54) * 2.1)
      )
    );
    const traction = Math.round(
      Math.max(
        35,
        Math.min(
          99,
          64 +
            (setup.diffLockPct - 55) * 0.45 +
            (setup.gearRatio === 'Short' ? 8 : setup.gearRatio === 'Tall' ? -5 : 2) +
            (10 - setup.antiRollStiffness) * 1.1
        )
      )
    );
    const tireLife = Math.round(
      Math.max(
        35,
        Math.min(
          99,
          84 -
            Math.abs(setup.antiRollStiffness - 5) * 2.4 -
            Math.max(0, setup.diffLockPct - 75) * 0.6 -
            (setup.ersMode === 'Quali' ? 6 : 0)
        )
      )
    );
    return [
      { label: 'Top Speed Vmax', val: topSpeed },
      { label: 'Corner Downforce', val: downforce },
      { label: 'Braking Stability', val: braking },
      { label: 'Exit Traction', val: traction },
      { label: 'Tire Preservation', val: tireLife },
    ];
  }, [setup, eraRules.hasHybridErs]);

  const aeroTelemetry = useMemo(
    () =>
      evaluateAero({
        eraId: raceConfig.carEra,
        setup,
        forwardSpeedMs: 82, // 295 km/h high-speed reference load
        lateralSpeedMs: 0,
        curvAbs: 0.002,
        grade: 0,
        drsOpen: false,
        leadGapM: Infinity,
        leadLateralDeltaM: 0,
        frontWingDamageLoss: 0,
        floorDamageLoss: 0,
        prevFloorStallFactor: 0,
      }),
    [raceConfig.carEra, setup]
  );

  return (
    <ModalShell
      titleId="settings-modal-title"
      closeDisabled={Boolean(listeningKey)}
      onClose={onContinue}
    >
      <div ref={modalNavRef} className="flex flex-col flex-1 min-h-0 overflow-hidden">
      {/* Header */}
      <div className="px-4 sm:px-6 py-3.5 border-b border-slate-900/10 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div>
          <div className="text-[10.5px] font-semibold tracking-[0.14em] uppercase text-[#475569]">
            {inRace ? 'RACE PAUSED' : 'GARAGE & CONTROLS'} · {circuit.name} · {getCarEraSpec(raceConfig.carEra).code}
          </div>
          <h2 id="settings-modal-title" className="font-display text-[20px] sm:text-[26px] font-semibold tracking-[-0.02em] leading-tight text-[#0f172a]">
            Car Setup &amp; Game Settings
          </h2>
        </div>

        {inRace && (
          <div className="flex items-center gap-2 shrink-0">
            <button type="button" onClick={onRestartRace} className={HEADER_PILL_CLS}>
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restart</span>
            </button>
            <button type="button" onClick={onBackToPaddock} className={HEADER_PILL_CLS}>
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Paddock</span>
            </button>
          </div>
        )}
      </div>

      {/* Tab Bar */}
      <div className="px-4 sm:px-6 pt-3 pb-2.5 flex items-center gap-1.5 border-b border-slate-900/10 overflow-x-auto no-scrollbar shrink-0">
        {(
          [
            { id: 'tuning', label: 'Car Tuning & Setup' },
            { id: 'controls', label: 'Controls & Assists' },
            { id: 'views', label: 'Camera & HUD' },
            { id: 'audio', label: 'Audio, Display & Data' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-4 min-h-[40px] rounded-lg text-[12.5px] sm:text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              tab === t.id
                ? 'bg-[#0f172a] text-white font-semibold'
                : 'bg-white/60 text-[#334155] hover:text-[#0f172a] hover:bg-white/90 border border-slate-900/8'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto gorace-scroll p-4 sm:p-6 space-y-5">
        {tab === 'tuning' && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {CAR_SETUP_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      updateCarSetup(preset.setup);
                      setSetupNotice(`Loaded "${preset.label}" preset.`);
                    }}
                    title={preset.desc}
                    className="px-3 min-h-[38px] rounded-lg bg-white/75 hover:bg-white text-[12px] font-medium text-[#0f172a] border border-slate-900/12 transition-colors cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleExportSetup}
                  className="px-3 min-h-[38px] rounded-lg bg-[#0f172a] text-white hover:bg-slate-800 text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export Setup</span>
                </button>
                <button
                  type="button"
                  onClick={() => setupFileInputRef.current?.click()}
                  className="px-3 min-h-[38px] rounded-lg bg-white/75 hover:bg-white border border-slate-900/12 text-[#0f172a] text-[11.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Import Setup</span>
                </button>
                <input
                  ref={setupFileInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleImportSetupFile}
                  className="hidden"
                />
              </div>
            </div>
            {setupNotice && (
              <div className="text-[11.5px] text-sky-950 bg-sky-100/90 border border-sky-400/50 rounded-lg px-3 py-1.5">
                {setupNotice}
              </div>
            )}

            <div className="p-4 rounded-xl gorace-card grid grid-cols-2 sm:grid-cols-5 gap-3">
              {perfMetrics.map((m) => (
                <div key={m.label}>
                  <div className="flex items-center justify-between text-[11px] font-medium text-[#475569]">
                    <span className="truncate">{m.label}</span>
                    <span className="font-mono-tabular font-semibold text-[#0f172a]">{m.val}</span>
                  </div>
                  <div className="h-1.5 rounded-sm bg-slate-900/10 overflow-hidden mt-1.5">
                    <div
                      className="h-full rounded-sm bg-[#0284c7] transition-[width] duration-150"
                      style={{ width: `${m.val}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="px-4 py-2.5 rounded-xl bg-white/60 border border-slate-900/10 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#334155]">
              <span>
                Aero Balance (295 km/h):{' '}
                <strong className="font-mono-tabular text-[#0f172a]">
                  {aeroTelemetry.aeroBalancePct.toFixed(1)}% Front
                </strong>
              </span>
              <span>
                Dynamic Floor Clearance:{' '}
                <strong className="font-mono-tabular text-[#0f172a]">
                  {aeroTelemetry.effectiveRideHeightMm.toFixed(1)} mm
                </strong>
              </span>
              <span>
                Underfloor Flow:{' '}
                <strong
                  className={
                    aeroTelemetry.groundEffectStalled
                      ? 'text-rose-700'
                      : aeroTelemetry.floorStallFactor > 0.05
                        ? 'text-amber-700'
                        : 'text-emerald-700'
                  }
                >
                  {aeroTelemetry.groundEffectStalled
                    ? 'Stall Risk (Raise Ride Height)'
                    : aeroTelemetry.floorStallFactor > 0.05
                      ? 'Borderline Seal'
                      : 'Sealed Venturi Suction'}
                </strong>
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <CardPanel className="space-y-3.5">
                <h4 className="text-[13px] font-semibold">Aerodynamics &amp; Underfloor</h4>
                <SliderRow label="Front Wing Angle (Turn-in Bite)" display={`${setup.frontWing} / 50`} min={1} max={50} step={1} value={setup.frontWing} onChange={(v) => updateCarSetup({ frontWing: v })} boldDisplay />
                <SliderRow label="Rear Wing Angle (Stability vs Drag)" display={`${setup.rearWing} / 50`} min={1} max={50} step={1} value={setup.rearWing} onChange={(v) => updateCarSetup({ rearWing: v })} boldDisplay />
                <SliderRow label="Underfloor Ride Height" display={`${setup.rideHeightMm} mm`} min={18} max={42} step={1} value={setup.rideHeightMm} onChange={(v) => updateCarSetup({ rideHeightMm: v })} boldDisplay />
              </CardPanel>

              <CardPanel className="space-y-3.5">
                <h4 className="text-[13px] font-semibold">Braking &amp; Suspension Geometry</h4>
                <SliderRow label="Front Brake Bias" display={`${setup.brakeBiasPct}% Front`} min={50} max={62} step={0.5} value={setup.brakeBiasPct} onChange={(v) => updateCarSetup({ brakeBiasPct: v })} boldDisplay />
                <SliderRow label="Anti-Roll Bar Stiffness (Roll vs Curbs)" display={`${setup.antiRollStiffness} / 10`} min={1} max={10} step={1} value={setup.antiRollStiffness} onChange={(v) => updateCarSetup({ antiRollStiffness: v })} boldDisplay />
                <SliderRow label="On-Throttle Differential Lock" display={`${setup.diffLockPct}%`} min={40} max={95} step={1} value={setup.diffLockPct} onChange={(v) => updateCarSetup({ diffLockPct: v })} boldDisplay />
              </CardPanel>

              <CardPanel className="space-y-2.5">
                <h4 className="text-[13px] font-semibold">Gearbox Final Drive</h4>
                <p className="text-[11.5px] text-[#475569]">
                  Short boosts corner-exit punch; Tall raises straight-line Vmax.
                </p>
                <SegmentedGroup
                  colsClass="grid-cols-3"
                  options={GEAR_RATIOS.map((gr) => ({ value: gr, label: gr }))}
                  value={setup.gearRatio}
                  onChange={(gearRatio) => updateCarSetup({ gearRatio })}
                  btnClass="min-h-[42px] py-2 rounded-lg text-[12px]"
                />
              </CardPanel>

              <CardPanel className="space-y-2.5">
                <h4 className="text-[13px] font-semibold">
                  {eraRules.ersHudLabel === 'N/A' ? 'Powertrain Rules (Era Gated)' : `${eraRules.ersHudLabel} Energy Map`}
                </h4>
                {eraRules.hasHybridErs ? (
                  <>
                    <p className="text-[11.5px] text-[#475569]">
                      Balances battery harvest on braking against electrical straight-line deployment.
                    </p>
                    <SegmentedGroup
                      colsClass="grid-cols-4"
                      options={ERS_MODES.map((m) => ({ value: m, label: m }))}
                      value={setup.ersMode}
                      onChange={(ersMode) => updateCarSetup({ ersMode })}
                      btnClass="min-h-[42px] py-2 rounded-lg text-[11.5px]"
                    />
                  </>
                ) : (
                  <p className="text-[11.5px] text-[#334155] bg-slate-900/[0.06] rounded-xl p-2.5">
                    {eraRules.hasKersOnly
                      ? 'Hybrid KERS spec: push-button electrical boost per lap with automatic harvest (no manual map).'
                      : 'Pure combustion powertrain without electrical hybrid battery deployment.'}
                  </p>
                )}
              </CardPanel>
            </div>
          </>
        )}

        {tab === 'controls' && (
          <>
            <div>
              <h3 className="text-[14px] font-semibold text-[#0f172a] mb-2.5">Preferred Control Method</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {CONTROL_SCHEMES.map((cs) => {
                  const active = settings.controlScheme === cs.id;
                  return (
                    <button
                      key={cs.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => void handleSelectControlScheme(cs.id)}
                      className={`text-left p-3.5 rounded-xl transition-colors cursor-pointer border min-h-[60px] ${
                        active
                          ? 'bg-white/95 border-[#0284c7] ring-1 ring-[#0284c7]/40 text-[#0f172a] shadow-sm'
                          : 'bg-white/55 border-slate-900/10 text-[#0f172a] hover:bg-white/80'
                      }`}
                    >
                      <div className="text-[13.5px] font-semibold text-[#0f172a]">{cs.label}</div>
                      <div className="text-[11.5px] text-[#475569] mt-0.5 leading-snug">
                        {cs.desc}
                      </div>
                    </button>
                  );
                })}
              </div>
              {gyroNotice && (
                <p className="mt-2 text-[12px] text-amber-950 bg-amber-100/90 border border-amber-400/60 rounded-lg px-3 py-1.5">
                  {gyroNotice}
                </p>
              )}
            </div>

            <TouchControlCalibration settings={settings} onUpdateSettings={onUpdateSettings} />

            {/* Haptics + Phone-as-Controller (/pad WebRTC QR Pairing) */}
            <CardPanel className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-[13.5px] font-semibold">Phone Controller &amp; Haptics</h4>
                  <p className="text-[11.5px] text-[#475569]">
                    Pair a phone over local Wi-Fi as a low-latency WebRTC steering wheel &amp; pedals controller.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 text-[12.5px] font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.hapticsEnabled ?? true}
                    onChange={(e) => patchSettings({ hapticsEnabled: e.target.checked })}
                    className="w-4 h-4 accent-[#0284c7] cursor-pointer"
                  />
                  <span>Rumble / Haptics</span>
                </label>
              </div>

              {onStartPadHost && (
                <div className="flex flex-wrap items-center gap-4 pt-1">
                  {!padRoomCode ? (
                    <button
                      type="button"
                      onClick={onStartPadHost}
                      className="px-4 min-h-[40px] rounded-xl bg-[#0f172a] hover:bg-slate-800 text-white text-[12px] font-semibold cursor-pointer"
                    >
                      Open Phone Controller QR
                    </button>
                  ) : (
                    <>
                      {padUrl && <PairingQrSvg value={padUrl} sizePx={132} />}
                      <div className="space-y-1.5 text-[12px]">
                        <div>
                          Room Code:{' '}
                          <strong className="font-mono-tabular text-[15px] tracking-widest text-[#0f172a]">
                            {padRoomCode}
                          </strong>
                        </div>
                        <div className="text-[#334155]">
                          Status:{' '}
                          <span className="font-semibold uppercase text-[#0284c7]">
                            {padStatus ?? 'waiting'}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#475569] break-all max-w-[280px]">
                          Open {padUrl} on your phone
                        </div>
                        {onStopPadHost && (
                          <button
                            type="button"
                            onClick={onStopPadHost}
                            className="px-3 min-h-[36px] rounded-lg bg-white/80 hover:bg-white border border-slate-900/12 text-[#0f172a] text-[11.5px] font-medium cursor-pointer"
                          >
                            Disconnect Phone
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}
            </CardPanel>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <CardPanel className="space-y-3.5">
                <h4 className="text-[13px] font-semibold">Steering Calibration</h4>

                <div>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span>Steering Sensitivity</span>
                    <span className="font-mono-tabular font-semibold">{steeringSensitivity} / 5</span>
                  </div>
                  <SegmentedGroup
                    colsClass="grid-cols-5"
                    options={([1, 2, 3, 4, 5] as SteeringSensitivity[]).map((v) => ({ value: v, label: v }))}
                    value={steeringSensitivity}
                    onChange={onChangeSteering}
                  />
                </div>

                <SliderRow label="Steering Linearity" display={`${settings.steeringLinearity.toFixed(2)}x`} min={0.5} max={2.0} step={0.05} value={settings.steeringLinearity} onChange={(v) => patchSettings({ steeringLinearity: v })} />
                <SliderRow label="Center Deadzone" display={`${Math.round(settings.steeringDeadzone * 100)}%`} min={0} max={0.2} step={0.01} value={settings.steeringDeadzone} onChange={(v) => patchSettings({ steeringDeadzone: v })} />
                <SliderRow label="Virtual Wheel Lock Angle" display={`${settings.wheelMaxAngleDeg}°`} min={90} max={180} step={5} value={settings.wheelMaxAngleDeg} onChange={(v) => patchSettings({ wheelMaxAngleDeg: v })} />
              </CardPanel>

              <CardPanel className="space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-[13px] font-semibold">Mouse Steering &amp; Keyboard Pedals</h4>
                  <span className="text-[11px] font-mono-tabular text-[#475569]">V Key Toggles</span>
                </div>
                <div>
                  <div className="text-[12px] font-medium mb-1">Mouse Pedal Mapping</div>
                  <SegmentedGroup
                    colsClass="grid-cols-3"
                    options={[
                      { value: 'off' as const, label: 'Off (Keys)' },
                      { value: 'height' as const, label: 'Vertical Y' },
                      { value: 'buttons' as const, label: 'LMB / RMB' },
                    ]}
                    value={settings.mousePedalMode ?? 'off'}
                    onChange={(mousePedalMode) => patchSettings({ mousePedalMode })}
                    btnClass="min-h-[36px] py-1 rounded-lg text-[11px]"
                  />
                </div>
                <SliderRow
                  label="Mouse Center Deadzone"
                  display={`${settings.mouseCenterDeadzonePct ?? 3}%`}
                  min={0}
                  max={15}
                  step={1}
                  value={settings.mouseCenterDeadzonePct ?? 3}
                  onChange={(v) => patchSettings({ mouseCenterDeadzonePct: v })}
                />
                <SliderRow
                  label="Mouse Y-Pedal Travel"
                  display={`${settings.mousePedalTravelPct ?? 60}%`}
                  min={25}
                  max={100}
                  step={5}
                  value={settings.mousePedalTravelPct ?? 60}
                  onChange={(v) => patchSettings({ mousePedalTravelPct: v })}
                />
                <SliderRow
                  label="Keyboard Throttle Ramp"
                  display={`${(settings.keyboardThrottleRise ?? 8.5).toFixed(1)}/s`}
                  min={2}
                  max={25}
                  step={0.5}
                  value={settings.keyboardThrottleRise ?? 8.5}
                  onChange={(v) => patchSettings({ keyboardThrottleRise: v })}
                />
                <SliderRow
                  label="Keyboard Brake Ramp"
                  display={`${(settings.keyboardBrakeRise ?? 11.0).toFixed(1)}/s`}
                  min={2}
                  max={25}
                  step={0.5}
                  value={settings.keyboardBrakeRise ?? 11.0}
                  onChange={(v) => patchSettings({ keyboardBrakeRise: v })}
                />
              </CardPanel>

              <CardPanel className="space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-[13px] font-semibold">WebHID Force Feedback Wheel</h4>
                    <p className="text-[11px] text-[#475569]">
                      Self-aligning rack torque, gyro damper &amp; curb impulses via USB HID
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void import('../input/webHidFfb').then(async (ffb) => {
                        if (ffbWheelName) {
                          await ffb.disconnectFfbWheel();
                          setFfbWheelName(null);
                          setFfbNotice('Wheel disconnected.');
                          return;
                        }
                        const res = await ffb.connectFfbWheel();
                        if (res.ok) {
                          setFfbWheelName(res.name ?? 'USB FFB Wheel');
                          setFfbNotice(null);
                          window.dispatchEvent(new CustomEvent('jackrace-ffb-connected'));
                        } else {
                          setFfbNotice(res.error ?? 'Connection cancelled.');
                        }
                      });
                    }}
                    className="px-3 min-h-[36px] rounded-lg bg-[#0f172a] text-white text-[11.5px] font-semibold hover:bg-slate-800 cursor-pointer"
                  >
                    {ffbWheelName ? `Disconnect (${ffbWheelName})` : 'Connect USB Wheel'}
                  </button>
                </div>
                {ffbNotice && <p className="text-[11.5px] text-amber-800">{ffbNotice}</p>}
                <SliderRow
                  label="FFB Gain"
                  display={`${Math.round((settings.ffbGain ?? 0.65) * 100)}%`}
                  min={0}
                  max={1.5}
                  step={0.05}
                  value={settings.ffbGain ?? 0.65}
                  onChange={(v) => patchSettings({ ffbGain: v })}
                />
                <SliderRow
                  label="Gyroscopic Damper"
                  display={`${Math.round((settings.ffbDamper ?? 0.25) * 100)}%`}
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.ffbDamper ?? 0.25}
                  onChange={(v) => patchSettings({ ffbDamper: v })}
                />
                <ToggleSwitch
                  title="Invert Force Feedback"
                  subtitle="Reverse steering torque sign for certain direct-drive bases"
                  checked={Boolean(settings.ffbInvert)}
                  onChange={(ffbInvert) => patchSettings({ ffbInvert })}
                />
              </CardPanel>

              <CardPanel className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-[13px] font-semibold">Driving Assists</h4>
                  <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-900/[0.08] border border-slate-900/12">
                    {(
                      [
                        ['Beginner', true, 'High', 'High', true],
                        ['Balanced', true, 'Low', 'Low', true],
                        ['Sim Pro', false, 'Off', 'Off', false],
                      ] as const
                    ).map(([id, brakingAssist, stabilityAssist, tractionControl, absEnabled]) => {
                      const active =
                        settings.brakingAssist === brakingAssist &&
                        settings.stabilityAssist === stabilityAssist &&
                        (settings.tractionControl ?? settings.stabilityAssist) === tractionControl &&
                        (settings.absEnabled ?? true) === absEnabled &&
                        !settings.autoThrottle;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() =>
                            patchSettings({
                              brakingAssist,
                              stabilityAssist,
                              tractionControl,
                              absEnabled,
                              autoThrottle: false,
                            })
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#0f172a] text-white font-semibold shadow-xs'
                              : 'text-[#334155] hover:text-[#0f172a]'
                          }`}
                        >
                          {id}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <ToggleSwitch
                  title="Auto-Accelerate"
                  subtitle="Ideal for TV remotes or one-handed steering"
                  checked={settings.autoThrottle}
                  onChange={(autoThrottle) => patchSettings({ autoThrottle })}
                />

                <ToggleSwitch
                  title="Corner Braking Assist"
                  subtitle="Automatically slows down into heavy braking zones"
                  checked={settings.brakingAssist}
                  onChange={(brakingAssist) => patchSettings({ brakingAssist })}
                />

                <ToggleSwitch
                  title="Anti-Lock Brakes (ABS)"
                  subtitle="Prevents front wheel lockup and preserves steering under heavy braking"
                  checked={settings.absEnabled ?? true}
                  onChange={(absEnabled) => patchSettings({ absEnabled })}
                />

                <div>
                  <div className="text-[12px] font-medium mb-1">Traction Control</div>
                  <SegmentedGroup
                    colsClass="grid-cols-3"
                    options={(['Off', 'Low', 'High'] as AssistLevel[]).map((lvl) => ({ value: lvl, label: lvl }))}
                    value={settings.tractionControl ?? settings.stabilityAssist}
                    onChange={(tractionControl) => patchSettings({ tractionControl })}
                  />
                </div>

                <div>
                  <div className="text-[12px] font-medium mb-1">Stability Control</div>
                  <SegmentedGroup
                    colsClass="grid-cols-3"
                    options={(['Off', 'Low', 'High'] as AssistLevel[]).map((lvl) => ({ value: lvl, label: lvl }))}
                    value={settings.stabilityAssist}
                    onChange={(stabilityAssist) => patchSettings({ stabilityAssist })}
                  />
                </div>
              </CardPanel>
            </div>

            <CardPanel>
              <div className="flex items-center justify-between mb-3">
                <h4 className="text-[13px] font-semibold">Custom Key &amp; TV D-Pad Bindings</h4>
                {listeningKey && (
                  <span className="text-[12px] font-semibold text-rose-600">
                    Press any key (Esc to cancel)…
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {BINDING_LABELS.map((item) => {
                  const isListening = listeningKey === item.key;
                  return (
                    <div
                      key={item.key}
                      className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-900/[0.05] border border-slate-900/10"
                    >
                      <span className="text-[12.5px] text-[#334155] font-medium">{item.label}</span>
                      <button
                        type="button"
                        onClick={() => setListeningKey(item.key)}
                        className={`px-3 min-h-[36px] rounded-lg text-[12px] font-mono-tabular cursor-pointer transition-colors ${
                          isListening
                            ? 'bg-[#e11d48] text-white'
                            : 'bg-white/85 text-[#0f172a] border border-slate-900/12 hover:bg-white'
                        }`}
                      >
                        {isListening ? 'Press key…' : formatKeyCode(settings.keyBindings[item.key])}
                      </button>
                    </div>
                  );
                })}
              </div>
            </CardPanel>
          </>
        )}

        {tab === 'views' && (
          <>
            <CardPanel className="space-y-4">
              <h3 className="text-[14px] font-semibold">Camera View &amp; Framing</h3>

              <div className="flex flex-wrap gap-1.5">
                {CAMERA_OPTIONS.map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={cameraMode === mode}
                    onClick={() => onChangeCamera(mode)}
                    className={`px-3.5 min-h-[40px] rounded-lg text-[12.5px] font-medium cursor-pointer transition-colors ${
                      cameraMode === mode
                        ? 'bg-[#0f172a] text-white font-semibold'
                        : 'bg-white/70 text-[#334155] hover:text-[#0f172a] hover:bg-white border border-slate-900/10'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <SliderRow label="Field of View (FOV) Offset" display={`${settings.cameraTuning.fovOffset >= 0 ? '+' : ''}${settings.cameraTuning.fovOffset}°`} min={-12} max={22} step={1} value={settings.cameraTuning.fovOffset} onChange={(v) => setCamTune('fovOffset', v)} />
                <SliderRow label="Camera Distance" display={`${settings.cameraTuning.distanceScale.toFixed(2)}x`} min={0.6} max={1.8} step={0.05} value={settings.cameraTuning.distanceScale} onChange={(v) => setCamTune('distanceScale', v)} />
                <SliderRow label="Camera Height" display={`${settings.cameraTuning.heightScale.toFixed(2)}x`} min={0.6} max={1.8} step={0.05} value={settings.cameraTuning.heightScale} onChange={(v) => setCamTune('heightScale', v)} />
                <SliderRow label="Camera Look-Ahead" display={`${settings.cameraTuning.lookAheadScale.toFixed(2)}x`} min={0.6} max={1.6} step={0.05} value={settings.cameraTuning.lookAheadScale} onChange={(v) => setCamTune('lookAheadScale', v)} />
              </div>

              <ToggleSwitch
                title="Live Virtual Rear-View Mirror"
                subtitle="Top-center live rear camera picture-in-picture (desktop hardware GPU)"
                checked={settings.cameraTuning.rearMirror}
                onChange={(c) => setCamTune('rearMirror', c)}
                rowClass="min-h-[44px] pt-1"
              />
            </CardPanel>

            <CardPanel className="space-y-4">
              <h3 className="text-[14px] font-semibold">HUD Modules &amp; Safe Zone</h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <SliderRow label="TV Overscan Safe Margin" display={`${settings.hudLayout.tvSafeMarginPct}%`} min={0} max={8} step={1} value={settings.hudLayout.tvSafeMarginPct} onChange={(v) => setHudFlag('tvSafeMarginPct', v)} />
                <SliderRow label="HUD Scale" display={`${Math.round(settings.hudLayout.hudScale * 100)}%`} min={0.8} max={1.25} step={0.05} value={settings.hudLayout.hudScale} onChange={(v) => setHudFlag('hudScale', v)} />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
                {(
                  [
                    ['showTelemetry', 'Speed & Gear Strip'],
                    ['showTiming', 'Lap & Delta Timing'],
                    ['showLeaderboard', 'Race Standings'],
                    ['showMinimap', 'Track Minimap'],
                    ['showElevation', 'Elevation Graph'],
                    ['showKeybinds', 'Keybind Legend'],
                  ] as const
                ).map(([key, label]) => (
                  <CheckTile key={key} label={label} checked={Boolean(settings.hudLayout[key])} onChange={(c) => setHudFlag(key, c)} />
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-900/10">
                <SliderRow label="HUD Text Scale" display={`${Math.round((settings.hudTextScale ?? 1) * 100)}%`} min={0.85} max={1.35} step={0.05} value={settings.hudTextScale ?? 1} onChange={(v) => patchSettings({ hudTextScale: v })} />

                <div>
                  <div className="text-[12px] font-medium mb-1">HUD Information Density</div>
                  <SegmentedGroup
                    colsClass="grid-cols-4"
                    options={[
                      { value: undefined as HudTier | undefined, label: 'Auto' },
                      { value: 'Minimal' as HudTier, label: 'Minimal' },
                      { value: 'Standard' as HudTier, label: 'Standard' },
                      { value: 'Broadcast' as HudTier, label: 'Broadcast' },
                    ]}
                    value={settings.hudTier}
                    onChange={(hudTier) => patchSettings({ hudTier })}
                    btnClass="min-h-[36px] py-1 rounded-lg text-[11px]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-900/10">
                {(
                  [
                    ['highContrastHud', 'High Contrast HUD', false],
                    ['colorBlindFlags', 'Color-Blind Symbols', false],
                    ['ghostEnabled', 'Best-Lap Ghost Car', true],
                    ['reducedMotion', 'Reduced Motion UI', false],
                    ['showTrackDebugOverlay', 'Track Design Debug', false],
                  ] as const
                ).map(([key, label, defVal]) => (
                  <CheckTile
                    key={key}
                    label={label}
                    checked={settings[key] ?? defVal}
                    onChange={(v) => patchSettings({ [key]: v })}
                  />
                ))}
              </div>
            </CardPanel>
          </>
        )}

        {tab === 'audio' && (
          <div className="space-y-5">
            {performanceMode && (
              <div className="p-3.5 rounded-xl bg-amber-100/90 border border-amber-400/60 text-amber-950 text-[12px]">
                <strong>Performance Mode Active:</strong> Render cadence is throttled to preserve the fixed 120 Hz simulation step on this device.
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <CardPanel className="space-y-4">
                <h3 className="text-[14px] font-semibold">Procedural Audio Mixer</h3>
                {(
                  [
                    ['Master Volume', 'masterVolume'],
                    ['Engine & Hybrid Synthesizer', 'engineVolume'],
                    ['Tires, Curbs & Start Lights', 'sfxVolume'],
                    ['Environment, Rain & Wind Ambience', 'envVolume'],
                    ['Paddock Ambient Synth', 'musicVolume'],
                  ] as const
                ).map(([label, key]) => (
                  <SliderRow
                    key={key}
                    label={label}
                    display={`${Math.round(settings[key] * 100)}%`}
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings[key]}
                    onChange={(v) => patchSettings({ [key]: v })}
                  />
                ))}

                <div className="pt-2 border-t border-slate-900/10 space-y-2">
                  <ToggleSwitch
                    title="Spotter Audio Callouts"
                    checked={settings.spotterCallouts ?? true}
                    onChange={(spotterCallouts) => patchSettings({ spotterCallouts })}
                    rowClass="min-h-[38px]"
                    titleClass="text-[12.5px] font-medium text-[#0f172a]"
                  />
                  <ToggleSwitch
                    title="Spoken Radio & Spotter Voice"
                    checked={Boolean(settings.radioSpeechEnabled)}
                    onChange={(radioSpeechEnabled) => patchSettings({ radioSpeechEnabled })}
                    rowClass="min-h-[38px]"
                    titleClass="text-[12.5px] font-medium text-[#0f172a]"
                  />
                </div>
              </CardPanel>

              <CardPanel className="space-y-4">
                <h3 className="text-[14px] font-semibold">Display, TV &amp; Units</h3>

                <div>
                  <div className="text-[12px] font-medium mb-1">Speed Units</div>
                  <SegmentedGroup
                    colsClass="grid-cols-2"
                    options={(['kmh', 'mph'] as SpeedUnit[]).map((u) => ({
                      value: u,
                      label: u === 'kmh' ? 'km/h (Metric)' : 'mph (Imperial)',
                    }))}
                    value={settings.speedUnit}
                    onChange={(speedUnit) => patchSettings({ speedUnit })}
                    btnClass="min-h-[40px] py-1.5 rounded-lg text-[12px] uppercase"
                  />
                </div>

                <div>
                  <div className="text-[12px] font-medium mb-1">Graphics Quality</div>
                  <SegmentedGroup
                    colsClass="grid-cols-3"
                    options={(['Auto', 'Performance', 'High'] as GraphicsQuality[]).map((q) => ({ value: q, label: q }))}
                    value={settings.graphicsQuality}
                    onChange={(graphicsQuality) => patchSettings({ graphicsQuality })}
                  />
                </div>

                <ToggleSwitch
                  title="Smart TV / Couch Mode"
                  subtitle="Applies 4% safe overscan margin & larger HUD scale"
                  checked={settings.tvMode}
                  onChange={(tv) =>
                    patchSettings({
                      tvMode: tv,
                      hudLayout: {
                        ...settings.hudLayout,
                        tvSafeMarginPct: tv ? Math.max(4, settings.hudLayout.tvSafeMarginPct) : 0,
                        hudScale: tv ? 1.1 : 1.0,
                      },
                    })
                  }
                  rowClass="min-h-[44px] pt-1"
                />

                {pwaControls && (
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-900/10">
                    <button
                      type="button"
                      onClick={() => void pwaControls.toggleFullscreen()}
                      className={`${CHIP_BTN_CLS} bg-white/80 hover:bg-white border border-slate-900/12 text-[#0f172a]`}
                    >
                      {pwaControls.isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
                    </button>
                    {!pwaControls.isInstalled && pwaControls.isInstallable && (
                      <button
                        type="button"
                        onClick={() => void pwaControls.installApp()}
                        className={`${CHIP_BTN_CLS} bg-[#0f172a] text-white font-semibold`}
                      >
                        Install App
                      </button>
                    )}
                    {!pwaControls.isInstalled && !pwaControls.isInstallable && pwaControls.isIOS && (
                      <button
                        type="button"
                        onClick={() => setIosGuideOpen((v) => !v)}
                        className={`${CHIP_BTN_CLS} bg-white/80 hover:bg-white border border-slate-900/12 text-[#0f172a]`}
                      >
                        iOS Install Steps
                      </button>
                    )}
                    {pwaControls.updateReady && (
                      <button
                        type="button"
                        onClick={pwaControls.applySwUpdate}
                        className={`${CHIP_BTN_CLS} bg-emerald-600 text-white font-semibold`}
                      >
                        Reload New Version
                      </button>
                    )}
                  </div>
                )}

                {iosGuideOpen && (
                  <div className="text-[11.5px] text-[#334155] bg-slate-900/[0.06] rounded-lg px-3 py-2 border border-slate-900/10">
                    On iOS Safari: tap the Share icon and choose <strong>Add to Home Screen</strong> to install Jack Race offline.
                  </div>
                )}
              </CardPanel>
            </div>

            {/* Profile Export / Import + Scoped IndexedDB/Cache Clear */}
            <CardPanel className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-[14px] font-semibold">Profile Backup &amp; Storage</h3>
                  <p className="text-[11.5px] text-[#475569]">
                    Personal bests &amp; telemetry traces persist locally in IndexedDB with localStorage metadata fallback.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportProfile}
                    className="px-3.5 min-h-[40px] rounded-lg bg-[#0f172a] text-white text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-slate-800"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export Profile JSON</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3.5 min-h-[40px] rounded-lg bg-white/80 border border-slate-900/12 text-[#0f172a] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer hover:bg-white"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Import Profile JSON</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={handleImportFile}
                    className="hidden"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                {(
                  [
                    ['records', 'Lap records', 'Clear Lap Records'],
                    ['trackCache', 'Track geometry/elevation cache', 'Clear Track Cache'],
                  ] as const
                ).map(([scope, msg, label]) => (
                  <button
                    key={scope}
                    type="button"
                    onClick={() => void handleClearScope(scope, msg)}
                    className={`${CHIP_BTN_CLS} bg-white/75 hover:bg-white border border-slate-900/10 text-[#334155] hover:text-[#0f172a] inline-flex items-center gap-1.5`}
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>

              {storageNotice && (
                <div className="text-[12px] text-[#0f172a] bg-slate-900/[0.06] border border-slate-900/12 rounded-lg px-3 py-1.5">
                  {storageNotice}
                </div>
              )}
            </CardPanel>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="px-4 sm:px-6 py-3.5 border-t border-slate-900/10 bg-slate-900/[0.04] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() =>
              onUpdateSettings(
                tab === 'tuning'
                  ? { ...settings, carSetup: { ...DEFAULT_CAR_SETUP } }
                  : structuredClone(DEFAULT_SETTINGS)
              )
            }
            className="px-3.5 min-h-[42px] rounded-xl bg-white/80 hover:bg-white border border-slate-900/12 text-[#0f172a] text-[12.5px] font-medium transition-colors cursor-pointer"
          >
            {tab === 'tuning' ? 'Reset Car Setup' : 'Reset Defaults'}
          </button>
          {(controllerBrand !== 'keyboard' || settings.tvMode) && (
            <div className="hidden md:block">
              <ControllerPromptBar brand={controllerBrand} />
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onContinue}
          className="px-6 min-h-[44px] rounded-xl bg-[#e11d48] hover:bg-[#be123c] text-white text-[13.5px] font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer shadow-md"
        >
          {inRace ? <Play className="w-3.5 h-3.5 fill-current" /> : <Check className="w-4 h-4" />}
          <span>{inRace ? 'Continue Race' : 'Done'}</span>
        </button>
      </div>
      </div>
    </ModalShell>
  );
};

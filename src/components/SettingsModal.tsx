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
  KeyBindings,
  RaceConfig,
  SpeedUnit,
  SteeringSensitivity,
} from '../types/racing';
import { ModalShell } from '../ui/ModalShell';
import { TouchControlCalibration } from '../ui/TouchControlCalibration';

interface SettingsModalProps {
  settings: GameSettings;
  circuit: CircuitMeta;
  raceConfig: RaceConfig;
  cameraMode: CameraMode;
  steeringSensitivity: SteeringSensitivity;
  inRace?: boolean;
  performanceMode?: boolean;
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
  { id: 'wheel', label: 'Steering Wheel', desc: 'Interactive rotary open-wheel steering wheel + pedals' },
  { id: 'buttons', label: 'Control Buttons', desc: 'On-screen directional paddles + pedals' },
  { id: 'keyboard', label: 'Keyboard', desc: 'Custom keyboard or TV D-pad bindings' },
  { id: 'gamepad', label: 'Gamepad / TV', desc: 'Xbox, PlayStation, USB wheel, or TV remote' },
  { id: 'tilt', label: 'Tilt / Gyro', desc: 'Tilt mobile/tablet device to steer' },
];

const CAMERA_OPTIONS: CameraMode[] = ['Chase', 'T-Cam', 'Cockpit', 'Hood'];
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

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  circuit,
  raceConfig,
  cameraMode,
  steeringSensitivity,
  inRace = true,
  performanceMode = false,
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
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const eraRules = useMemo(() => getEraRuleset(raceConfig.carEra), [raceConfig.carEra]);

  const handleSelectControlScheme = async (scheme: ControlScheme) => {
    setGyroNotice(null);
    if (scheme === 'tilt' && typeof DeviceOrientationEvent !== 'undefined') {
      const reqPerm = (
        DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<'granted' | 'denied'> }
      ).requestPermission;
      if (typeof reqPerm === 'function') {
        try {
          const result = await reqPerm();
          if (result !== 'granted') {
            setGyroNotice('Motion sensor permission was declined by the browser.');
          }
        } catch {
          setGyroNotice('Unable to request motion sensor access on this device.');
        }
      }
    }
    onUpdateSettings({ ...settings, controlScheme: scheme });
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

  const setHudFlag = (key: keyof GameSettings['hudLayout'], val: boolean | number) => {
    onUpdateSettings({
      ...settings,
      hudLayout: {
        ...settings.hudLayout,
        [key]: val,
      },
    });
  };

  const setCamTune = (key: keyof GameSettings['cameraTuning'], val: number | boolean) => {
    onUpdateSettings({
      ...settings,
      cameraTuning: {
        ...settings.cameraTuning,
        [key]: val,
      },
    });
  };

  const updateCarSetup = (patch: Partial<CarTuningSetup>) => {
    onUpdateSettings({
      ...settings,
      carSetup: {
        ...settings.carSetup,
        ...patch,
      },
    });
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
      {/* Header */}
      <div className="px-4 sm:px-6 py-3 sm:py-4 border-b border-black/[0.08] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div>
          <div className="text-[10px] sm:text-[11px] font-medium tracking-[0.12em] uppercase text-[#5b6269]">
            {inRace ? 'RACE PAUSED' : 'GARAGE & CONTROLS'} · {circuit.name} · {getCarEraSpec(raceConfig.carEra).code}
          </div>
          <h2 id="settings-modal-title" className="text-[19px] sm:text-[26px] font-light tracking-[-0.02em] leading-tight">
            Car Setup &amp; Game Settings
          </h2>
        </div>

        {inRace && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onRestartRace}
              className="px-3.5 min-h-[42px] rounded-full bg-black/[0.07] hover:bg-black/[0.13] text-[12.5px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restart</span>
            </button>
            <button
              type="button"
              onClick={onBackToPaddock}
              className="px-3.5 min-h-[42px] rounded-full bg-black/[0.07] hover:bg-black/[0.13] text-[12.5px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Paddock</span>
            </button>
          </div>
        )}
      </div>

      {/* Tab Bar */}
      <div className="px-4 sm:px-6 pt-3 pb-2 flex items-center gap-2 border-b border-black/[0.06] overflow-x-auto no-scrollbar shrink-0">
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
            className={`px-4 min-h-[40px] rounded-full text-[12.5px] sm:text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              tab === t.id
                ? 'bg-[#1a1d20] text-white'
                : 'bg-black/[0.05] text-[#4c5258] hover:bg-black/[0.1]'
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
            <div className="flex flex-wrap gap-1.5">
              {CAR_SETUP_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => updateCarSetup(preset.setup)}
                  title={preset.desc}
                  className="px-3 min-h-[36px] rounded-xl bg-white/75 hover:bg-white text-[12px] font-medium border border-black/10 transition-colors cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="p-4 rounded-[16px] bg-white/60 grid grid-cols-2 sm:grid-cols-5 gap-3">
              {perfMetrics.map((m) => (
                <div key={m.label}>
                  <div className="flex items-center justify-between text-[11px] font-medium text-[#3d4349]">
                    <span className="truncate">{m.label}</span>
                    <span className="font-mono-tabular font-semibold">{m.val}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-black/10 overflow-hidden mt-1.5">
                    <div
                      className="h-full rounded-full bg-[#1a1d20] transition-[width] duration-150"
                      style={{ width: `${m.val}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="px-4 py-2.5 rounded-[14px] bg-black/[0.04] flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#3d4349]">
              <span>
                Aero Balance (295 km/h):{' '}
                <strong className="font-mono-tabular text-[#1a1d20]">
                  {aeroTelemetry.aeroBalancePct.toFixed(1)}% Front
                </strong>
              </span>
              <span>
                Dynamic Floor Clearance:{' '}
                <strong className="font-mono-tabular text-[#1a1d20]">
                  {aeroTelemetry.effectiveRideHeightMm.toFixed(1)} mm
                </strong>
              </span>
              <span>
                Underfloor Flow:{' '}
                <strong
                  className={
                    aeroTelemetry.groundEffectStalled
                      ? 'text-red-600'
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
              <div className="p-4 rounded-[16px] bg-white/55 space-y-3.5">
                <h4 className="text-[13px] font-semibold">1. Aerodynamics &amp; Underfloor</h4>

                <div>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span>Front Wing Angle (Turn-in Bite)</span>
                    <span className="font-mono-tabular font-semibold">{setup.frontWing} / 50</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={50}
                    step={1}
                    value={setup.frontWing}
                    onChange={(e) => updateCarSetup({ frontWing: +e.target.value })}
                    className="w-full accent-[#1a1d20] cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span>Rear Wing Angle (Stability vs Drag)</span>
                    <span className="font-mono-tabular font-semibold">{setup.rearWing} / 50</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={50}
                    step={1}
                    value={setup.rearWing}
                    onChange={(e) => updateCarSetup({ rearWing: +e.target.value })}
                    className="w-full accent-[#1a1d20] cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span>Underfloor Ride Height</span>
                    <span className="font-mono-tabular font-semibold">{setup.rideHeightMm} mm</span>
                  </div>
                  <input
                    type="range"
                    min={18}
                    max={42}
                    step={1}
                    value={setup.rideHeightMm}
                    onChange={(e) => updateCarSetup({ rideHeightMm: +e.target.value })}
                    className="w-full accent-[#1a1d20] cursor-pointer"
                  />
                </div>
              </div>

              <div className="p-4 rounded-[16px] bg-white/55 space-y-3.5">
                <h4 className="text-[13px] font-semibold">2. Braking &amp; Suspension Geometry</h4>

                <div>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span>Front Brake Bias</span>
                    <span className="font-mono-tabular font-semibold">{setup.brakeBiasPct}% Front</span>
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={62}
                    step={0.5}
                    value={setup.brakeBiasPct}
                    onChange={(e) => updateCarSetup({ brakeBiasPct: +e.target.value })}
                    className="w-full accent-[#1a1d20] cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span>Anti-Roll Bar Stiffness (Roll vs Curbs)</span>
                    <span className="font-mono-tabular font-semibold">{setup.antiRollStiffness} / 10</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={10}
                    step={1}
                    value={setup.antiRollStiffness}
                    onChange={(e) => updateCarSetup({ antiRollStiffness: +e.target.value })}
                    className="w-full accent-[#1a1d20] cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span>On-Throttle Differential Lock</span>
                    <span className="font-mono-tabular font-semibold">{setup.diffLockPct}%</span>
                  </div>
                  <input
                    type="range"
                    min={40}
                    max={95}
                    step={1}
                    value={setup.diffLockPct}
                    onChange={(e) => updateCarSetup({ diffLockPct: +e.target.value })}
                    className="w-full accent-[#1a1d20] cursor-pointer"
                  />
                </div>
              </div>

              <div className="p-4 rounded-[16px] bg-white/55 space-y-2.5">
                <h4 className="text-[13px] font-semibold">3. Gearbox Final Drive</h4>
                <p className="text-[11.5px] text-[#555b62]">
                  Short boosts corner-exit punch; Tall raises straight-line Vmax.
                </p>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-black/[0.07]">
                  {GEAR_RATIOS.map((gr) => (
                    <button
                      key={gr}
                      type="button"
                      onClick={() => updateCarSetup({ gearRatio: gr })}
                      className={`min-h-[42px] py-2 rounded-lg text-[12px] cursor-pointer ${
                        setup.gearRatio === gr
                          ? 'bg-white font-semibold shadow-xs'
                          : 'text-[#4c5258]'
                      }`}
                    >
                      {gr}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-4 rounded-[16px] bg-white/55 space-y-2.5">
                <h4 className="text-[13px] font-semibold">
                  4. {eraRules.ersHudLabel === 'N/A' ? 'Powertrain Rules (Era Gated)' : `${eraRules.ersHudLabel} Energy Map`}
                </h4>
                {eraRules.hasHybridErs ? (
                  <>
                    <p className="text-[11.5px] text-[#555b62]">
                      Balances battery harvest on braking against electrical straight-line deployment.
                    </p>
                    <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-black/[0.07]">
                      {ERS_MODES.map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => updateCarSetup({ ersMode: mode })}
                          className={`min-h-[42px] py-2 rounded-lg text-[11.5px] cursor-pointer ${
                            setup.ersMode === mode
                              ? 'bg-white font-semibold shadow-xs'
                              : 'text-[#4c5258]'
                          }`}
                        >
                          {mode}
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="text-[11.5px] text-[#4c5258] bg-black/[0.05] rounded-xl p-2.5">
                    {eraRules.hasKersOnly
                      ? 'Hybrid KERS spec: push-button electrical boost per lap with automatic harvest (no manual map).'
                      : 'Pure combustion powertrain without electrical hybrid battery deployment.'}
                  </p>
                )}
              </div>
            </div>
          </>
        )}

        {tab === 'controls' && (
          <>
            <div>
              <h3 className="text-[14px] font-semibold mb-2.5">Preferred Control Method</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {CONTROL_SCHEMES.map((cs) => {
                  const active = settings.controlScheme === cs.id;
                  return (
                    <button
                      key={cs.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => void handleSelectControlScheme(cs.id)}
                      className={`text-left p-3.5 rounded-[14px] transition-all cursor-pointer border min-h-[60px] ${
                        active
                          ? 'bg-white/95 border-[#1a1d20] shadow-xs'
                          : 'bg-black/[0.045] border-transparent hover:bg-white/60'
                      }`}
                    >
                      <div className="text-[13.5px] font-semibold">{cs.label}</div>
                      <div className="text-[11.5px] text-[#555b62] mt-0.5 leading-snug">
                        {cs.desc}
                      </div>
                    </button>
                  );
                })}
              </div>
              {gyroNotice && (
                <p className="mt-2 text-[12px] text-amber-800 bg-amber-100/90 rounded-lg px-3 py-1.5">
                  {gyroNotice}
                </p>
              )}
            </div>

            <TouchControlCalibration settings={settings} onUpdateSettings={onUpdateSettings} />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="p-4 rounded-[16px] bg-white/55 space-y-3.5">
                <h4 className="text-[13px] font-semibold">Steering Calibration</h4>

                <div>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span>Steering Sensitivity</span>
                    <span className="font-mono-tabular">{steeringSensitivity} / 5</span>
                  </div>
                  <div className="grid grid-cols-5 gap-1 p-1 rounded-xl bg-black/[0.07]">
                    {([1, 2, 3, 4, 5] as SteeringSensitivity[]).map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => onChangeSteering(v)}
                        className={`min-h-[40px] py-1.5 rounded-lg text-[12px] cursor-pointer ${
                          steeringSensitivity === v
                            ? 'bg-white font-semibold shadow-xs'
                            : 'text-[#4c5258]'
                        }`}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span>Steering Linearity</span>
                    <span className="font-mono-tabular">{settings.steeringLinearity.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={2.0}
                    step={0.05}
                    value={settings.steeringLinearity}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, steeringLinearity: +e.target.value })
                    }
                    className="w-full accent-[#1a1d20] cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span>Center Deadzone</span>
                    <span className="font-mono-tabular">
                      {Math.round(settings.steeringDeadzone * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={0.2}
                    step={0.01}
                    value={settings.steeringDeadzone}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, steeringDeadzone: +e.target.value })
                    }
                    className="w-full accent-[#1a1d20] cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span>Virtual Wheel Lock Angle</span>
                    <span className="font-mono-tabular">{settings.wheelMaxAngleDeg}°</span>
                  </div>
                  <input
                    type="range"
                    min={90}
                    max={180}
                    step={5}
                    value={settings.wheelMaxAngleDeg}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, wheelMaxAngleDeg: +e.target.value })
                    }
                    className="w-full accent-[#1a1d20] cursor-pointer"
                  />
                </div>
              </div>

              <div className="p-4 rounded-[16px] bg-white/55 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-[13px] font-semibold">Driving Assists</h4>
                  <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-black/[0.07]">
                    {(
                      [
                        {
                          id: 'Beginner',
                          patch: {
                            brakingAssist: true,
                            stabilityAssist: 'High' as AssistLevel,
                            autoThrottle: false,
                          },
                        },
                        {
                          id: 'Balanced',
                          patch: {
                            brakingAssist: true,
                            stabilityAssist: 'Low' as AssistLevel,
                            autoThrottle: false,
                          },
                        },
                        {
                          id: 'Sim Pro',
                          patch: {
                            brakingAssist: false,
                            stabilityAssist: 'Off' as AssistLevel,
                            autoThrottle: false,
                          },
                        },
                      ] as const
                    ).map((preset) => {
                      const active =
                        settings.brakingAssist === preset.patch.brakingAssist &&
                        settings.stabilityAssist === preset.patch.stabilityAssist &&
                        settings.autoThrottle === preset.patch.autoThrottle;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => onUpdateSettings({ ...settings, ...preset.patch })}
                          className={`px-2.5 py-1 rounded-lg text-[11px] cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#1a1d20] text-white font-semibold shadow-xs'
                              : 'text-[#4c5258] hover:text-[#1a1d20]'
                          }`}
                        >
                          {preset.id}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label className="min-h-[44px] flex items-center justify-between gap-3 cursor-pointer py-1">
                  <div>
                    <div className="text-[13px] font-medium">Auto-Accelerate</div>
                    <div className="text-[11px] text-[#555b62]">
                      Ideal for TV remotes or one-handed steering
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.autoThrottle}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, autoThrottle: e.target.checked })
                    }
                    className="w-5 h-5 shrink-0 accent-[#1a1d20] cursor-pointer"
                  />
                </label>

                <label className="min-h-[44px] flex items-center justify-between gap-3 cursor-pointer py-1">
                  <div>
                    <div className="text-[13px] font-medium">Corner Braking Assist</div>
                    <div className="text-[11px] text-[#555b62]">
                      Automatically slows down into heavy braking zones
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.brakingAssist}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, brakingAssist: e.target.checked })
                    }
                    className="w-5 h-5 shrink-0 accent-[#1a1d20] cursor-pointer"
                  />
                </label>

                <div>
                  <div className="text-[12px] font-medium mb-1">Stability Control</div>
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-black/[0.07]">
                    {(['Off', 'Low', 'High'] as AssistLevel[]).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => onUpdateSettings({ ...settings, stabilityAssist: lvl })}
                        className={`min-h-[40px] py-1.5 rounded-lg text-[12px] cursor-pointer ${
                          settings.stabilityAssist === lvl
                            ? 'bg-white font-semibold shadow-xs'
                            : 'text-[#4c5258]'
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="p-4 rounded-[16px] bg-white/55">
              <div className="flex items-center justify-between mb-3">
                <h4 className="text-[13px] font-semibold">Custom Key &amp; TV D-Pad Bindings</h4>
                {listeningKey && (
                  <span className="text-[12px] font-medium text-red-600">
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
                      className="flex items-center justify-between px-3 py-2 rounded-xl bg-black/[0.045]"
                    >
                      <span className="text-[12.5px]">{item.label}</span>
                      <button
                        type="button"
                        onClick={() => setListeningKey(item.key)}
                        className={`px-3 min-h-[34px] rounded-lg text-[12px] font-mono-tabular cursor-pointer transition-colors ${
                          isListening
                            ? 'bg-red-600 text-white'
                            : 'bg-white text-[#1a1d20] border border-black/10 hover:bg-black/[0.04]'
                        }`}
                      >
                        {isListening ? 'Press key…' : formatKeyCode(settings.keyBindings[item.key])}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {tab === 'views' && (
          <>
            <div className="p-4 rounded-[16px] bg-white/55 space-y-4">
              <h3 className="text-[14px] font-semibold">Camera View &amp; Framing</h3>

              <div className="flex flex-wrap gap-1.5">
                {CAMERA_OPTIONS.map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={cameraMode === mode}
                    onClick={() => onChangeCamera(mode)}
                    className={`px-3.5 min-h-[38px] rounded-full text-[12.5px] font-medium cursor-pointer transition-colors ${
                      cameraMode === mode
                        ? 'bg-[#1a1d20] text-white'
                        : 'bg-black/[0.06] text-[#3f454b] hover:bg-black/[0.12]'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <div>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span>Field of View (FOV) Offset</span>
                    <span className="font-mono-tabular">
                      {settings.cameraTuning.fovOffset >= 0 ? '+' : ''}
                      {settings.cameraTuning.fovOffset}°
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-12}
                    max={22}
                    step={1}
                    value={settings.cameraTuning.fovOffset}
                    onChange={(e) => setCamTune('fovOffset', +e.target.value)}
                    className="w-full accent-[#1a1d20] cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span>Camera Distance</span>
                    <span className="font-mono-tabular">
                      {settings.cameraTuning.distanceScale.toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.6}
                    max={1.8}
                    step={0.05}
                    value={settings.cameraTuning.distanceScale}
                    onChange={(e) => setCamTune('distanceScale', +e.target.value)}
                    className="w-full accent-[#1a1d20] cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span>Camera Height</span>
                    <span className="font-mono-tabular">
                      {settings.cameraTuning.heightScale.toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.6}
                    max={1.8}
                    step={0.05}
                    value={settings.cameraTuning.heightScale}
                    onChange={(e) => setCamTune('heightScale', +e.target.value)}
                    className="w-full accent-[#1a1d20] cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span>Camera Look-Ahead</span>
                    <span className="font-mono-tabular">
                      {settings.cameraTuning.lookAheadScale.toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.6}
                    max={1.6}
                    step={0.05}
                    value={settings.cameraTuning.lookAheadScale}
                    onChange={(e) => setCamTune('lookAheadScale', +e.target.value)}
                    className="w-full accent-[#1a1d20] cursor-pointer"
                  />
                </div>
              </div>

              <label className="min-h-[44px] flex items-center justify-between gap-3 pt-1 cursor-pointer">
                <div>
                  <div className="text-[13px] font-medium">Live Virtual Rear-View Mirror</div>
                  <div className="text-[11px] text-[#555b62]">
                    Top-center live rear camera picture-in-picture (desktop hardware GPU)
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.cameraTuning.rearMirror}
                  onChange={(e) => setCamTune('rearMirror', e.target.checked)}
                  className="w-5 h-5 shrink-0 accent-[#1a1d20] cursor-pointer"
                />
              </label>
            </div>

            <div className="p-4 rounded-[16px] bg-white/55 space-y-4">
              <h3 className="text-[14px] font-semibold">HUD Modules &amp; Safe Zone</h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span>TV Overscan Safe Margin</span>
                    <span className="font-mono-tabular">{settings.hudLayout.tvSafeMarginPct}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={8}
                    step={1}
                    value={settings.hudLayout.tvSafeMarginPct}
                    onChange={(e) => setHudFlag('tvSafeMarginPct', +e.target.value)}
                    className="w-full accent-[#1a1d20] cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span>HUD Scale</span>
                    <span className="font-mono-tabular">
                      {Math.round(settings.hudLayout.hudScale * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.8}
                    max={1.25}
                    step={0.05}
                    value={settings.hudLayout.hudScale}
                    onChange={(e) => setHudFlag('hudScale', +e.target.value)}
                    className="w-full accent-[#1a1d20] cursor-pointer"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
                {(
                  [
                    { key: 'showTelemetry', label: 'Speed & Gear Strip' },
                    { key: 'showTiming', label: 'Lap & Delta Timing' },
                    { key: 'showLeaderboard', label: 'Race Standings' },
                    { key: 'showMinimap', label: 'Track Minimap' },
                    { key: 'showElevation', label: 'Elevation Graph' },
                    { key: 'showKeybinds', label: 'Keybind Legend' },
                  ] as const
                ).map((panel) => (
                  <label
                    key={panel.key}
                    className="flex items-center gap-2.5 px-3 min-h-[44px] rounded-xl bg-black/[0.045] cursor-pointer text-[12.5px]"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(settings.hudLayout[panel.key])}
                      onChange={(e) => setHudFlag(panel.key, e.target.checked)}
                      className="w-5 h-5 shrink-0 accent-[#1a1d20] cursor-pointer"
                    />
                    <span>{panel.label}</span>
                  </label>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-black/10">
                <label className="flex items-center gap-2.5 px-3 min-h-[44px] rounded-xl bg-black/[0.045] cursor-pointer text-[12.5px]">
                  <input
                    type="checkbox"
                    checked={Boolean(settings.highContrastHud)}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, highContrastHud: e.target.checked })
                    }
                    className="w-5 h-5 shrink-0 accent-[#1a1d20] cursor-pointer"
                  />
                  <span>High Contrast HUD</span>
                </label>

                <label className="flex items-center gap-2.5 px-3 min-h-[44px] rounded-xl bg-black/[0.045] cursor-pointer text-[12.5px]">
                  <input
                    type="checkbox"
                    checked={Boolean(settings.reducedMotion)}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, reducedMotion: e.target.checked })
                    }
                    className="w-5 h-5 shrink-0 accent-[#1a1d20] cursor-pointer"
                  />
                  <span>Reduced Motion UI</span>
                </label>

                <label className="flex items-center gap-2.5 px-3 min-h-[44px] rounded-xl bg-black/[0.045] cursor-pointer text-[12.5px]">
                  <input
                    type="checkbox"
                    checked={Boolean(settings.showTrackDebugOverlay)}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, showTrackDebugOverlay: e.target.checked })
                    }
                    className="w-5 h-5 shrink-0 accent-[#1a1d20] cursor-pointer"
                  />
                  <span>Track Design Debug</span>
                </label>
              </div>
            </div>
          </>
        )}

        {tab === 'audio' && (
          <div className="space-y-5">
            {performanceMode && (
              <div className="p-3.5 rounded-[14px] bg-amber-100/90 border border-amber-300 text-amber-950 text-[12px]">
                <strong>Performance Mode Active:</strong> Render cadence is throttled to preserve the fixed 120 Hz simulation step on this device.
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="p-4 rounded-[16px] bg-white/55 space-y-4">
                <h3 className="text-[14px] font-semibold">Procedural Audio Mixer</h3>

                <div>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span>Master Volume</span>
                    <span className="font-mono-tabular">
                      {Math.round(settings.masterVolume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.masterVolume}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, masterVolume: +e.target.value })
                    }
                    className="w-full accent-[#1a1d20] cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span>Engine &amp; Hybrid Synthesizer</span>
                    <span className="font-mono-tabular">
                      {Math.round(settings.engineVolume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.engineVolume}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, engineVolume: +e.target.value })
                    }
                    className="w-full accent-[#1a1d20] cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span>Tires, Curbs &amp; Start Lights</span>
                    <span className="font-mono-tabular">
                      {Math.round(settings.sfxVolume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.sfxVolume}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, sfxVolume: +e.target.value })
                    }
                    className="w-full accent-[#1a1d20] cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span>Environment, Rain &amp; Wind Ambience</span>
                    <span className="font-mono-tabular">
                      {Math.round(settings.envVolume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.envVolume}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, envVolume: +e.target.value })
                    }
                    className="w-full accent-[#1a1d20] cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span>Paddock Ambient Synth</span>
                    <span className="font-mono-tabular">
                      {Math.round(settings.musicVolume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.musicVolume}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, musicVolume: +e.target.value })
                    }
                    className="w-full accent-[#1a1d20] cursor-pointer"
                  />
                </div>
              </div>

              <div className="p-4 rounded-[16px] bg-white/55 space-y-4">
                <h3 className="text-[14px] font-semibold">Display, TV &amp; Units</h3>

                <div>
                  <div className="text-[12px] font-medium mb-1">Speed Units</div>
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-black/[0.07]">
                    {(['kmh', 'mph'] as SpeedUnit[]).map((u) => (
                      <button
                        key={u}
                        type="button"
                        onClick={() => onUpdateSettings({ ...settings, speedUnit: u })}
                        className={`min-h-[40px] py-1.5 rounded-lg text-[12px] uppercase cursor-pointer ${
                          settings.speedUnit === u
                            ? 'bg-white font-semibold shadow-xs'
                            : 'text-[#4c5258]'
                        }`}
                      >
                        {u === 'kmh' ? 'km/h (Metric)' : 'mph (Imperial)'}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-[12px] font-medium mb-1">Graphics Quality</div>
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-black/[0.07]">
                    {(['Auto', 'Performance', 'High'] as GraphicsQuality[]).map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => onUpdateSettings({ ...settings, graphicsQuality: q })}
                        className={`min-h-[40px] py-1.5 rounded-lg text-[12px] cursor-pointer ${
                          settings.graphicsQuality === q
                            ? 'bg-white font-semibold shadow-xs'
                            : 'text-[#4c5258]'
                        }`}
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="min-h-[44px] flex items-center justify-between gap-3 pt-1 cursor-pointer">
                  <div>
                    <div className="text-[13px] font-medium">Smart TV / Couch Mode</div>
                    <div className="text-[11px] text-[#555b62]">
                      Applies 4% safe overscan margin &amp; larger HUD scale
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.tvMode}
                    onChange={(e) => {
                      const tv = e.target.checked;
                      onUpdateSettings({
                        ...settings,
                        tvMode: tv,
                        hudLayout: {
                          ...settings.hudLayout,
                          tvSafeMarginPct: tv ? Math.max(4, settings.hudLayout.tvSafeMarginPct) : 0,
                          hudScale: tv ? 1.1 : 1.0,
                        },
                      });
                    }}
                    className="w-5 h-5 shrink-0 accent-[#1a1d20] cursor-pointer"
                  />
                </label>
              </div>
            </div>

            {/* Profile Export / Import + Scoped IndexedDB/Cache Clear */}
            <div className="p-4 rounded-[16px] bg-white/55 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-[14px] font-semibold">Profile Backup &amp; Storage</h3>
                  <p className="text-[11.5px] text-[#555b62]">
                    Personal bests &amp; telemetry traces persist locally in IndexedDB with localStorage metadata fallback.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportProfile}
                    className="px-3.5 min-h-[38px] rounded-xl bg-[#1a1d20] text-white text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export Profile JSON</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3.5 min-h-[38px] rounded-xl bg-white border border-black/15 text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer hover:bg-black/[0.04]"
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
                <button
                  type="button"
                  onClick={() => void handleClearScope('records', 'Lap records')}
                  className="px-3 min-h-[36px] rounded-lg bg-black/[0.06] hover:bg-black/[0.12] text-[11.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Clear Lap Records</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleClearScope('trackCache', 'Track geometry/elevation cache')}
                  className="px-3 min-h-[36px] rounded-lg bg-black/[0.06] hover:bg-black/[0.12] text-[11.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Clear Track Cache</span>
                </button>
              </div>

              {storageNotice && (
                <div className="text-[12px] text-[#1a1d20] bg-white/80 border border-black/10 rounded-lg px-3 py-1.5">
                  {storageNotice}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="px-4 sm:px-6 py-3.5 border-t border-black/[0.08] bg-white/40 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              onUpdateSettings(
                tab === 'tuning'
                  ? { ...settings, carSetup: { ...DEFAULT_CAR_SETUP } }
                  : structuredClone(DEFAULT_SETTINGS)
              )
            }
            className="px-3.5 min-h-[42px] rounded-full bg-black/[0.06] hover:bg-black/[0.12] text-[12.5px] font-medium transition-colors cursor-pointer"
          >
            {tab === 'tuning' ? 'Reset Car Setup' : 'Reset Defaults'}
          </button>
        </div>

        <button
          type="button"
          onClick={onContinue}
          className="px-6 min-h-[44px] rounded-full bg-[#1a1d20] hover:bg-[#2c3136] text-white text-[13.5px] font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer shadow-md"
        >
          {inRace ? <Play className="w-3.5 h-3.5 fill-current" /> : <Check className="w-4 h-4" />}
          <span>{inRace ? 'Continue Race' : 'Done'}</span>
        </button>
      </div>
    </ModalShell>
  );
};

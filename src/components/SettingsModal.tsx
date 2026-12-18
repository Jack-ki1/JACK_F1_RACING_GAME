import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  LayoutGrid,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { getCarEraSpec } from '../data/cars';
import {
  DEFAULT_SETTINGS,
  formatKeyCode,
} from '../persistence/settingsStore';
import {
  AssistLevel,
  CameraMode,
  CircuitMeta,
  ControlScheme,
  GameSettings,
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
  pwaControls?: PwaControlsState;
  padRoomCode?: string | null;
  padStatus?: 'waiting' | 'connecting' | 'connected' | 'closed' | null;
  onStartPadHost?: () => void;
  onStopPadHost?: () => void;
  onUpdateSettings: (next: GameSettings) => void;
  onChangeCamera: (mode: CameraMode) => void;
  onChangeSteering: (s: SteeringSensitivity) => void;
  onRestartRace: () => void;
  onBackToPaddock: () => void;
  onContinue: () => void;
}

type SettingsTab = 'controls' | 'views' | 'audio';

const CONTROL_SCHEMES: { id: ControlScheme; label: string; desc: string }[] = [
  { id: 'auto', label: 'Auto Detect', desc: 'Keyboard/Gamepad on desktop, Touch on mobile' },
  { id: 'mouse', label: 'Mouse Steer', desc: 'Viewport X steering (press V) + height or button pedals' },
  { id: 'wheel', label: 'Steering Wheel', desc: 'Interactive rotary open-wheel steering wheel + pedals' },
  { id: 'buttons', label: 'Control Buttons', desc: 'On-screen directional paddles + pedals' },
  { id: 'keyboard', label: 'Keyboard', desc: 'Custom keyboard or TV D-pad bindings' },
  { id: 'gamepad', label: 'Gamepad / TV', desc: 'Xbox, PlayStation, USB wheel, or TV remote' },
  { id: 'tilt', label: 'Tilt / Gyro', desc: 'Tilt mobile/tablet device to steer' },
];

const CAMERA_OPTIONS: CameraMode[] = ['Chase', 'Nose', 'Deep', 'In-Vehicle'];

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
  pwaControls,
  padRoomCode = null,
  padStatus = null,
  onStartPadHost,
  onStopPadHost,
  onUpdateSettings,
  onChangeCamera,
  onChangeSteering,
  onRestartRace,
  onBackToPaddock,
  onContinue,
}) => {
  const [tab, setTab] = useState<SettingsTab>('controls');
  const [listeningKey, setListeningKey] = useState<keyof KeyBindings | null>(null);
  const [gyroNotice, setGyroNotice] = useState<string | null>(null);
  const [ffbWheelName, setFfbWheelName] = useState<string | null>(null);
  const [ffbNotice, setFfbNotice] = useState<string | null>(null);
  const [iosGuideOpen, setIosGuideOpen] = useState(false);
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

  const setCamTune = (key: keyof GameSettings['cameraTuning'], val: number | boolean) =>
    patchSettings({ cameraTuning: { ...settings.cameraTuning, [key]: val } });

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
            {inRace ? 'RACE PAUSED' : 'CONTROLS & VIEW'} · {circuit.name} · {getCarEraSpec(raceConfig.carEra).code}
          </div>
          <h2 id="settings-modal-title" className="font-display text-[20px] sm:text-[26px] font-semibold tracking-[-0.02em] leading-tight text-[#0f172a]">
            Controls &amp; Preferences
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
            { id: 'controls', label: 'Controls & Assists' },
            { id: 'views', label: 'Camera' },
            { id: 'audio', label: 'Audio & Display' },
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
          </CardPanel>
        )}

        {tab === 'audio' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <CardPanel className="space-y-4">
              <h3 className="text-[14px] font-semibold">Audio Mixer</h3>

              <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/65 border border-slate-900/10">
                <div>
                  <div className="text-[13px] font-semibold text-[#0f172a]">Master Audio</div>
                  <div className="text-[11px] text-[#475569]">
                    {settings.audioEnabled !== false
                      ? 'Engine, tires, curbs, aero wind & weather active'
                      : 'All race audio muted'}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.audioEnabled !== false}
                  onClick={() => {
                    const nextEnabled = settings.audioEnabled === false;
                    patchSettings({ audioEnabled: nextEnabled, masterVolume: nextEnabled ? 1 : 0 });
                  }}
                  className={`min-w-[88px] min-h-[42px] px-4 rounded-xl text-[12.5px] font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 shrink-0 ${
                    settings.audioEnabled !== false
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                      : 'bg-slate-200 hover:bg-slate-300 text-[#0f172a] border border-slate-900/15'
                  }`}
                >
                  {settings.audioEnabled !== false ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                  <span>{settings.audioEnabled !== false ? 'ON' : 'OFF'}</span>
                </button>
              </div>

              {(
                [
                  ['Engine & Hybrid Synthesizer', 'engineVolume'],
                  ['Tires, Curbs & Start Lights', 'sfxVolume'],
                  ['Environment, Rain & Wind Ambience', 'envVolume'],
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

              <ToggleSwitch
                title="Smart TV / Couch Mode"
                subtitle="Applies 4% safe overscan margin & comfortable living-room sizing"
                checked={settings.tvMode}
                onChange={(tvMode) => patchSettings({ tvMode })}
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
        )}
      </div>

      {/* Footer */}
      <div className="px-4 sm:px-6 py-3.5 border-t border-slate-900/10 bg-slate-900/[0.04] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onUpdateSettings(structuredClone(DEFAULT_SETTINGS))}
            className="px-3.5 min-h-[42px] rounded-xl bg-white/80 hover:bg-white border border-slate-900/12 text-[#0f172a] text-[12.5px] font-medium transition-colors cursor-pointer"
          >
            Reset Defaults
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

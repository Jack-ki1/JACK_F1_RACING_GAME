import React, { useEffect, useState } from 'react';
import { GameSettings } from '../types/racing';

interface TouchControlCalibrationProps {
  settings: GameSettings;
  onUpdateSettings: (next: GameSettings) => void;
}

export const TouchControlCalibration: React.FC<TouchControlCalibrationProps> = ({
  settings,
  onUpdateSettings,
}) => {
  const [liveGammaDeg, setLiveGammaDeg] = useState<number>(0);
  const [sensorStatus, setSensorStatus] = useState<'idle' | 'listening' | 'denied' | 'unsupported'>(
    'idle'
  );

  useEffect(() => {
    if (settings.controlScheme !== 'tilt') return;
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      setSensorStatus('unsupported');
      return;
    }

    const onOrient = (ev: DeviceOrientationEvent) => {
      if (typeof ev.gamma === 'number' && Number.isFinite(ev.gamma)) {
        setLiveGammaDeg(ev.gamma);
        setSensorStatus('listening');
      }
    };

    window.addEventListener('deviceorientation', onOrient);
    return () => window.removeEventListener('deviceorientation', onOrient);
  }, [settings.controlScheme]);

  const requestTiltAccess = async () => {
    if (typeof DeviceOrientationEvent === 'undefined') {
      setSensorStatus('unsupported');
      return;
    }
    const reqPerm = (
      DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<'granted' | 'denied'> }
    ).requestPermission;
    if (typeof reqPerm === 'function') {
      try {
        const res = await reqPerm();
        setSensorStatus(res === 'granted' ? 'listening' : 'denied');
      } catch {
        setSensorStatus('denied');
      }
    } else {
      setSensorStatus('listening');
    }
  };

  const zeroOffset = settings.tiltZeroOffsetDeg ?? 0;
  const maxTilt = settings.tiltMaxAngleDeg ?? 34;

  return (
    <div className="p-4 rounded-xl gorace-card space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h4 className="text-[13px] font-semibold text-[#0f172a]">Touch &amp; Tilt Calibration</h4>
          <p className="text-[11.5px] text-[#475569]">
            Center your natural holding angle or adjust rotary wheel lock range.
          </p>
        </div>
        {settings.controlScheme === 'tilt' && (
          <button
            type="button"
            onClick={() => void requestTiltAccess()}
            className="min-h-[40px] px-3.5 rounded-lg bg-[#0f172a] text-white text-[11.5px] font-semibold cursor-pointer shrink-0 hover:bg-slate-800"
          >
            {sensorStatus === 'denied' ? 'Retry Sensor' : 'Enable Gyro'}
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div>
          <div className="flex justify-between text-[12px] text-[#334155] mb-1">
            <span>Max Tilt Lock Angle</span>
            <span className="font-mono-tabular font-semibold text-[#0f172a]">{maxTilt}°</span>
          </div>
          <input
            type="range"
            min={15}
            max={55}
            step={1}
            value={maxTilt}
            onChange={(e) =>
              onUpdateSettings({ ...settings, tiltMaxAngleDeg: +e.target.value })
            }
            className="w-full accent-[#0284c7] cursor-pointer"
          />
        </div>

        <div>
          <div className="flex justify-between text-[12px] text-[#334155] mb-1">
            <span>Tilt Center Zero Offset</span>
            <span className="font-mono-tabular font-semibold text-[#0f172a]">{zeroOffset.toFixed(1)}°</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  tiltZeroOffsetDeg: Math.max(-35, Math.min(35, Number(liveGammaDeg.toFixed(1)))),
                })
              }
              className="flex-1 min-h-[40px] px-3 rounded-lg bg-white/80 border border-slate-900/12 text-[#0f172a] text-[11.5px] font-medium cursor-pointer hover:bg-white"
            >
              Set Center ({liveGammaDeg.toFixed(0)}°)
            </button>
            <button
              type="button"
              onClick={() => onUpdateSettings({ ...settings, tiltZeroOffsetDeg: 0 })}
              className="min-h-[40px] px-3 rounded-lg bg-white/65 border border-slate-900/10 text-[#334155] hover:text-[#0f172a] text-[11.5px] font-medium cursor-pointer hover:bg-white"
            >
              Reset 0°
            </button>
          </div>
        </div>
      </div>

      {settings.controlScheme === 'tilt' && sensorStatus === 'denied' && (
        <div className="text-[11.5px] text-amber-950 bg-amber-100/90 border border-amber-400/60 rounded-lg px-3 py-1.5">
          Gyroscope permission was blocked. Tap Retry Sensor or switch to Wheel/Buttons above.
        </div>
      )}
    </div>
  );
};

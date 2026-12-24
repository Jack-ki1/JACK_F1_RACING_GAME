import React, { useCallback, useEffect, useRef, useState } from 'react';
import { SpeedUnit } from '../types/racing';
import { useDeviceProfile } from '../ui/useDeviceProfile';

interface OnScreenSteeringWheelProps {
  maxAngleDeg: number;
  speedKmh: number;
  speedUnit: SpeedUnit;
  gear: number;
  rpmRatio: number;
  ersEnergy: number;
  ersActive: boolean;
  ersAllowed?: boolean;
  ersLabel?: string;
  drsAvailable: boolean;
  drsOpen: boolean;
  drsAllowed?: boolean;
  liveryColor: string;
  onAnalogChange: (patch: {
    active?: boolean;
    steer?: number;
    throttle?: number;
    brake?: number;
    ersBoost?: boolean;
    drsToggle?: boolean;
  }) => void;
}

export const OnScreenSteeringWheel: React.FC<OnScreenSteeringWheelProps> = React.memo(({
  maxAngleDeg,
  speedKmh,
  speedUnit,
  gear,
  rpmRatio,
  ersEnergy,
  ersActive,
  ersAllowed = true,
  ersLabel = 'ERS',
  drsAvailable,
  drsOpen,
  drsAllowed = true,
  liveryColor,
  onAnalogChange,
}) => {
  const device = useDeviceProfile();
  const compactLandscape = device.isCompactHeight;
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const degLabelRef = useRef<HTMLSpanElement | null>(null);
  const activeWheelPointerIdRef = useRef<number | null>(null);
  const brakePointerIdRef = useRef<number | null>(null);
  const gasPointerIdRef = useRef<number | null>(null);
  const ersPointerIdRef = useRef<number | null>(null);
  const drsPointerIdRef = useRef<number | null>(null);

  const startAngleRef = useRef(0);
  const currentDegRef = useRef(0);
  const [throttleDown, setThrottleDown] = useState(false);
  const [brakeDown, setBrakeDown] = useState(false);
  const [ersDown, setErsDown] = useState(false);

  const getPointerAngle = (clientX: number, clientY: number): number => {
    const el = wheelRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    return (Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI;
  };

  const applyWheelDeg = useCallback(
    (deg: number) => {
      const clamped = Math.max(-maxAngleDeg, Math.min(maxAngleDeg, deg));
      currentDegRef.current = clamped;
      if (wheelRef.current) {
        wheelRef.current.style.transform = `rotate(${clamped.toFixed(1)}deg)`;
      }
      if (degLabelRef.current) {
        degLabelRef.current.textContent = `${Math.round(clamped)}°`;
      }
      const steer = -clamped / maxAngleDeg;
      onAnalogChange({ active: true, steer });
    },
    [maxAngleDeg, onAnalogChange]
  );

  const rafRef = useRef<number>(0);

  const stopSpring = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
  }, []);

  const startSpring = useCallback(() => {
    if (rafRef.current) return;
    const step = () => {
      if (activeWheelPointerIdRef.current !== null) {
        rafRef.current = 0;
        return;
      }
      if (Math.abs(currentDegRef.current) <= 0.25) {
        if (currentDegRef.current !== 0) {
          applyWheelDeg(0);
        }
        rafRef.current = 0;
        return;
      }
      const next = currentDegRef.current * 0.78;
      applyWheelDeg(Math.abs(next) < 0.4 ? 0 : next);
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
  }, [applyWheelDeg]);

  useEffect(() => stopSpring, [stopSpring]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (activeWheelPointerIdRef.current !== null) return;
    activeWheelPointerIdRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture unsupported
    }
    stopSpring();
    startAngleRef.current = getPointerAngle(e.clientX, e.clientY) - currentDegRef.current;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeWheelPointerIdRef.current !== e.pointerId) return;
    let delta = getPointerAngle(e.clientX, e.clientY) - startAngleRef.current;
    while (delta > 180) delta -= 360;
    while (delta < -180) delta += 360;
    applyWheelDeg(delta);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeWheelPointerIdRef.current !== e.pointerId) return;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    activeWheelPointerIdRef.current = null;
    startSpring();
  };

  const handleLostCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeWheelPointerIdRef.current !== e.pointerId) return;
    activeWheelPointerIdRef.current = null;
    startSpring();
  };

  const displaySpeed = speedUnit === 'mph' ? Math.round(speedKmh * 0.621371) : speedKmh;

  const wheelSizeCls = compactLandscape
    ? 'w-[108px] h-[108px]'
    : 'w-[128px] h-[128px] sm:w-[158px] sm:h-[158px] md:w-[180px] md:h-[180px]';

  const brakeSizeCls = compactLandscape
    ? 'w-[60px] h-[70px]'
    : 'w-[64px] h-[88px] sm:w-[72px] sm:h-[112px]';

  const gasSizeCls = compactLandscape
    ? 'w-[66px] h-[82px]'
    : 'w-[70px] h-[104px] sm:w-[78px] sm:h-[130px]';

  return (
    <div
      onContextMenu={(e) => e.preventDefault()}
      className="fixed inset-x-0 bottom-0 z-20 px-[max(12px,env(safe-area-inset-left))] pr-[max(12px,env(safe-area-inset-right))] sm:px-6 pb-[max(10px,env(safe-area-inset-bottom))] flex items-end justify-between pointer-events-none select-none"
    >
      {/* Left: Multi-Touch Captured Rotary Steering Wheel */}
      <div className="pointer-events-auto flex flex-col items-center gap-0.5">
        <div
          ref={wheelRef}
          role="slider"
          aria-label="Steering wheel angle"
          aria-valuemin={-maxAngleDeg}
          aria-valuemax={maxAngleDeg}
          aria-valuenow={Math.round(currentDegRef.current)}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onLostPointerCapture={handleLostCapture}
          className={`relative ${wheelSizeCls} touch-none cursor-grab active:cursor-grabbing flex items-center justify-center will-change-transform`}
        >
          <svg viewBox="0 0 200 200" className="w-full h-full">
            <circle cx="100" cy="100" r="84" fill="none" stroke="#1a1d22" strokeWidth="22" />
            <rect x="96" y="7" width="8" height="18" rx="3" fill={liveryColor} />
            <path d="M 24 68 A 84 84 0 0 0 24 132" fill="none" stroke="#333842" strokeWidth="24" strokeLinecap="round" />
            <path d="M 176 68 A 84 84 0 0 1 176 132" fill="none" stroke="#333842" strokeWidth="24" strokeLinecap="round" />
            <rect x="26" y="88" width="148" height="24" rx="10" fill="#181b20" />
            <rect x="86" y="100" width="28" height="82" rx="10" fill="#181b20" />
            <rect x="58" y="62" width="84" height="68" rx="10" fill="#0b0f17" stroke="#374151" strokeWidth="2" />
            {Array.from({ length: 8 }).map((_, i) => {
              const lit = rpmRatio >= (i + 1) / 8.6;
              const col = i < 3 ? '#22c55e' : i < 6 ? '#ef4444' : '#38bdf8';
              return <circle key={i} cx={70 + i * 8.5} cy="71" r="2.6" fill={lit ? col : '#1f2937'} />;
            })}
            <text x="100" y="102" textAnchor="middle" fill="#f8fafc" fontSize="24" fontWeight="700" fontFamily="JetBrains Mono, monospace">
              {gear < 0 ? 'R' : gear === 0 ? 'N' : gear}
            </text>
            <text x="100" y="121" textAnchor="middle" fill="#38bdf8" fontSize="12" fontWeight="600" fontFamily="JetBrains Mono, monospace">
              {displaySpeed} {speedUnit === 'mph' ? 'MPH' : 'KM/H'}
            </text>
          </svg>
        </div>
        <span
          ref={degLabelRef}
          className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-black/70 text-white/90 font-mono-tabular"
        >
          0°
        </span>
      </div>

      {/* Right: Multi-Touch Captured Era-Gated ERS/DRS + Pedals */}
      <div className="pointer-events-auto flex flex-col items-end gap-1.5">
        {(ersAllowed || drsAllowed) && (
          <div className="flex items-center gap-1.5">
            {ersAllowed && (
              <button
                type="button"
                aria-pressed={ersDown || ersActive}
                onPointerDown={(e) => {
                  e.preventDefault();
                  ersPointerIdRef.current = e.pointerId;
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {
                    // ignore
                  }
                  setErsDown(true);
                  onAnalogChange({ active: true, ersBoost: true });
                }}
                onPointerUp={(e) => {
                  if (ersPointerIdRef.current !== e.pointerId) return;
                  ersPointerIdRef.current = null;
                  setErsDown(false);
                  onAnalogChange({ ersBoost: false });
                }}
                onPointerCancel={(e) => {
                  if (ersPointerIdRef.current !== e.pointerId) return;
                  ersPointerIdRef.current = null;
                  setErsDown(false);
                  onAnalogChange({ ersBoost: false });
                }}
                onLostPointerCapture={(e) => {
                  if (ersPointerIdRef.current !== e.pointerId) return;
                  ersPointerIdRef.current = null;
                  setErsDown(false);
                  onAnalogChange({ ersBoost: false });
                }}
                className={`min-h-[44px] min-w-[66px] px-3 py-1.5 rounded-xl text-[11px] font-bold tracking-wide transition-colors cursor-pointer touch-none ${
                  ersDown || ersActive
                    ? 'bg-amber-400 text-[#0a0e16] border border-amber-100'
                    : 'bg-[#0a0e16]/88 text-amber-300 border border-amber-400/65'
                }`}
              >
                {ersLabel} {Math.round(ersEnergy)}%
              </button>
            )}

            {drsAllowed && (
              <button
                type="button"
                aria-pressed={drsOpen}
                onPointerDown={(e) => {
                  e.preventDefault();
                  drsPointerIdRef.current = e.pointerId;
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {
                    // ignore
                  }
                  onAnalogChange({ active: true, drsToggle: true });
                }}
                onPointerUp={(e) => {
                  if (drsPointerIdRef.current !== e.pointerId) return;
                  drsPointerIdRef.current = null;
                  onAnalogChange({ drsToggle: false });
                }}
                onPointerCancel={(e) => {
                  if (drsPointerIdRef.current !== e.pointerId) return;
                  drsPointerIdRef.current = null;
                  onAnalogChange({ drsToggle: false });
                }}
                onLostPointerCapture={(e) => {
                  if (drsPointerIdRef.current !== e.pointerId) return;
                  drsPointerIdRef.current = null;
                  onAnalogChange({ drsToggle: false });
                }}
                className={`min-h-[44px] min-w-[54px] px-3 py-1.5 rounded-xl text-[11px] font-semibold tracking-wide transition-colors cursor-pointer touch-none ${
                  drsOpen
                    ? 'bg-emerald-500 text-white'
                    : drsAvailable
                      ? 'bg-emerald-500/45 text-white border border-emerald-400'
                      : 'bg-black/60 text-white/60 border border-white/15'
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
              brakePointerIdRef.current = e.pointerId;
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // ignore
              }
              setBrakeDown(true);
              onAnalogChange({ active: true, brake: 1 });
            }}
            onPointerUp={(e) => {
              if (brakePointerIdRef.current !== e.pointerId) return;
              brakePointerIdRef.current = null;
              setBrakeDown(false);
              onAnalogChange({ brake: 0 });
            }}
            onPointerCancel={(e) => {
              if (brakePointerIdRef.current !== e.pointerId) return;
              brakePointerIdRef.current = null;
              setBrakeDown(false);
              onAnalogChange({ brake: 0 });
            }}
            onLostPointerCapture={(e) => {
              if (brakePointerIdRef.current !== e.pointerId) return;
              brakePointerIdRef.current = null;
              setBrakeDown(false);
              onAnalogChange({ brake: 0 });
            }}
            className={`${brakeSizeCls} rounded-2xl text-[11.5px] font-bold transition-transform cursor-pointer touch-none flex flex-col items-center justify-end pb-2.5 border shadow-xl ${
              brakeDown
                ? 'bg-red-600 text-white border-red-300 scale-95'
                : 'bg-[#0a0e16]/88 text-white/95 border-white/22'
            }`}
          >
            <span>{gear < 0 ? 'REV (R)' : 'BRAKE'}</span>
          </button>

          <button
            type="button"
            aria-pressed={throttleDown}
            onPointerDown={(e) => {
              e.preventDefault();
              gasPointerIdRef.current = e.pointerId;
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // ignore
              }
              setThrottleDown(true);
              onAnalogChange({ active: true, throttle: 1 });
            }}
            onPointerUp={(e) => {
              if (gasPointerIdRef.current !== e.pointerId) return;
              gasPointerIdRef.current = null;
              setThrottleDown(false);
              onAnalogChange({ throttle: 0 });
            }}
            onPointerCancel={(e) => {
              if (gasPointerIdRef.current !== e.pointerId) return;
              gasPointerIdRef.current = null;
              setThrottleDown(false);
              onAnalogChange({ throttle: 0 });
            }}
            onLostPointerCapture={(e) => {
              if (gasPointerIdRef.current !== e.pointerId) return;
              gasPointerIdRef.current = null;
              setThrottleDown(false);
              onAnalogChange({ throttle: 0 });
            }}
            className={`${gasSizeCls} rounded-2xl text-[11.5px] font-bold transition-transform cursor-pointer touch-none flex flex-col items-center justify-end pb-2.5 border-2 shadow-xl ${
              throttleDown
                ? 'bg-emerald-500 text-white border-emerald-200 scale-95'
                : 'bg-[#0a0e16]/90 text-white border-emerald-400/80'
            }`}
          >
            <span>THROTTLE</span>
          </button>
        </div>
      </div>
    </div>
  );
});

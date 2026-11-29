import React, { useCallback, useEffect, useRef, useState } from 'react';
import { SpeedUnit } from '../types/racing';

interface OnScreenSteeringWheelProps {
  maxAngleDeg: number;
  speedKmh: number;
  speedUnit: SpeedUnit;
  gear: number;
  rpmRatio: number;
  ersEnergy: number;
  ersActive: boolean;
  drsAvailable: boolean;
  drsOpen: boolean;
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
  drsAvailable,
  drsOpen,
  liveryColor,
  onAnalogChange,
}) => {
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const degLabelRef = useRef<HTMLSpanElement | null>(null);
  const draggingRef = useRef(false);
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
      // Left turn = negative wheelDeg -> positive steer (+1)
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
      if (draggingRef.current) {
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
    e.currentTarget.setPointerCapture(e.pointerId);
    stopSpring();
    draggingRef.current = true;
    startAngleRef.current = getPointerAngle(e.clientX, e.clientY) - currentDegRef.current;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    let delta = getPointerAngle(e.clientX, e.clientY) - startAngleRef.current;
    while (delta > 180) delta -= 360;
    while (delta < -180) delta += 360;
    applyWheelDeg(delta);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    draggingRef.current = false;
    startSpring();
  };

  const displaySpeed = speedUnit === 'mph' ? Math.round(speedKmh * 0.621371) : speedKmh;

  return (
    <div
      onContextMenu={(e) => e.preventDefault()}
      className="fixed inset-x-0 bottom-0 z-20 px-3 sm:px-6 md:px-8 pb-[max(12px,env(safe-area-inset-bottom))] flex items-end justify-between pointer-events-none select-none"
    >
      {/* Left: Rotary Interactive F1 Steering Wheel */}
      <div className="pointer-events-auto flex flex-col items-center gap-1">
        <div
          ref={wheelRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="relative w-[126px] h-[126px] sm:w-[164px] sm:h-[164px] md:w-[186px] md:h-[186px] touch-none cursor-grab active:cursor-grabbing flex items-center justify-center will-change-transform"
        >
          <svg viewBox="0 0 200 200" className="w-full h-full">
            {/* Outer carbon rim */}
            <circle
              cx="100"
              cy="100"
              r="84"
              fill="none"
              stroke="#1a1d22"
              strokeWidth="22"
            />
            {/* Top accent center marker */}
            <rect x="96" y="7" width="8" height="18" rx="3" fill={liveryColor} />
            {/* Grips */}
            <path
              d="M 24 68 A 84 84 0 0 0 24 132"
              fill="none"
              stroke="#333842"
              strokeWidth="24"
              strokeLinecap="round"
            />
            <path
              d="M 176 68 A 84 84 0 0 1 176 132"
              fill="none"
              stroke="#333842"
              strokeWidth="24"
              strokeLinecap="round"
            />
            {/* Spokes */}
            <rect x="26" y="88" width="148" height="24" rx="10" fill="#181b20" />
            <rect x="86" y="100" width="28" height="82" rx="10" fill="#181b20" />
            {/* Center Display Plate */}
            <rect
              x="58"
              y="62"
              width="84"
              height="68"
              rx="10"
              fill="#0b0f17"
              stroke="#374151"
              strokeWidth="2"
            />
            {/* Shift LEDs */}
            {Array.from({ length: 8 }).map((_, i) => {
              const lit = rpmRatio >= (i + 1) / 8.6;
              const col = i < 3 ? '#22c55e' : i < 6 ? '#ef4444' : '#38bdf8';
              return (
                <circle
                  key={i}
                  cx={70 + i * 8.5}
                  cy="71"
                  r="2.6"
                  fill={lit ? col : '#1f2937'}
                />
              );
            })}
            <text
              x="100"
              y="102"
              textAnchor="middle"
              fill="#f8fafc"
              fontSize="24"
              fontWeight="700"
              fontFamily="JetBrains Mono, monospace"
            >
              {gear === 0 ? 'N' : gear}
            </text>
            <text
              x="100"
              y="121"
              textAnchor="middle"
              fill="#38bdf8"
              fontSize="12"
              fontWeight="600"
              fontFamily="JetBrains Mono, monospace"
            >
              {displaySpeed} {speedUnit === 'mph' ? 'MPH' : 'KM/H'}
            </text>
          </svg>
        </div>
        <span
          ref={degLabelRef}
          className="text-[10px] sm:text-[10.5px] font-medium px-2.5 py-0.5 rounded-full bg-black/50 text-white/85"
        >
          0°
        </span>
      </div>

      {/* Right: Stacked ERS/DRS Row + F1 Pedals */}
      <div className="pointer-events-auto flex flex-col items-end gap-1.5 sm:gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onPointerDown={() => {
              setErsDown(true);
              onAnalogChange({ active: true, ersBoost: true });
            }}
            onPointerUp={() => {
              setErsDown(false);
              onAnalogChange({ ersBoost: false });
            }}
            onPointerLeave={() => {
              setErsDown(false);
              onAnalogChange({ ersBoost: false });
            }}
            onPointerCancel={() => {
              setErsDown(false);
              onAnalogChange({ ersBoost: false });
            }}
            className={`min-h-[38px] px-3 py-1.5 rounded-xl text-[11px] sm:text-[12px] font-semibold tracking-wide transition-colors cursor-pointer touch-none ${
              ersDown || ersActive
                ? 'bg-amber-400 text-[#111827]'
                : 'bg-black/70 text-white border border-white/20'
            }`}
          >
            ERS {Math.round(ersEnergy)}%
          </button>

          <button
            type="button"
            onPointerDown={() => onAnalogChange({ active: true, drsToggle: true })}
            onPointerUp={() => onAnalogChange({ drsToggle: false })}
            onPointerCancel={() => onAnalogChange({ drsToggle: false })}
            className={`min-h-[38px] px-3 py-1.5 rounded-xl text-[11px] sm:text-[12px] font-semibold tracking-wide transition-colors cursor-pointer touch-none ${
              drsOpen
                ? 'bg-emerald-500 text-white'
                : drsAvailable
                  ? 'bg-emerald-500/40 text-white border border-emerald-400'
                  : 'bg-black/55 text-white/55 border border-white/10'
            }`}
          >
            DRS
          </button>
        </div>

        <div className="flex items-end gap-2">
          <button
            type="button"
            onPointerDown={() => {
              setBrakeDown(true);
              onAnalogChange({ active: true, brake: 1 });
            }}
            onPointerUp={() => {
              setBrakeDown(false);
              onAnalogChange({ brake: 0 });
            }}
            onPointerLeave={() => {
              setBrakeDown(false);
              onAnalogChange({ brake: 0 });
            }}
            onPointerCancel={() => {
              setBrakeDown(false);
              onAnalogChange({ brake: 0 });
            }}
            className={`w-[60px] h-[84px] sm:w-[68px] sm:h-[108px] rounded-2xl text-[11px] sm:text-[12px] font-semibold transition-transform cursor-pointer touch-none flex flex-col items-center justify-end pb-2.5 sm:pb-3 border ${
              brakeDown
                ? 'bg-red-600 text-white border-red-400 scale-95'
                : 'bg-black/70 text-white/95 border-white/25'
            }`}
          >
            <span>BRAKE</span>
          </button>

          <button
            type="button"
            onPointerDown={() => {
              setThrottleDown(true);
              onAnalogChange({ active: true, throttle: 1 });
            }}
            onPointerUp={() => {
              setThrottleDown(false);
              onAnalogChange({ throttle: 0 });
            }}
            onPointerLeave={() => {
              setThrottleDown(false);
              onAnalogChange({ throttle: 0 });
            }}
            onPointerCancel={() => {
              setThrottleDown(false);
              onAnalogChange({ throttle: 0 });
            }}
            className={`w-[66px] h-[102px] sm:w-[76px] sm:h-[130px] rounded-2xl text-[11px] sm:text-[12px] font-semibold transition-transform cursor-pointer touch-none flex flex-col items-center justify-end pb-2.5 sm:pb-3 border ${
              throttleDown
                ? 'bg-emerald-500 text-white border-emerald-300 scale-95'
                : 'bg-[#1a1d20]/95 text-white border-white/25'
            }`}
          >
            <span>GAS</span>
          </button>
        </div>
      </div>
    </div>
  );
});

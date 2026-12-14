import { useEffect, useState } from 'react';
import { DEFAULT_HANDLING_TUNING, HandlingTuning } from '../simulation/HandlingTuning';
import type { RaceEngine } from '../engine/RaceEngine';

export interface HandlingLabOverlayProps {
  engine: RaceEngine | null;
}

interface SliderField {
  key: keyof HandlingTuning;
  label: string;
  min: number;
  max: number;
  step: number;
}

const SLIDER_FIELDS: SliderField[] = [
  { key: 'tirePeakGripScale', label: 'Tyre Peak Grip', min: 0.6, max: 1.4, step: 0.02 },
  { key: 'aeroDownforceScale', label: 'Aero Downforce', min: 0.5, max: 1.5, step: 0.02 },
  { key: 'steerMaxRad', label: 'Max Steer Lock (rad)', min: 0.18, max: 0.55, step: 0.01 },
  { key: 'speedSteerTaperLinear', label: 'Steer Taper Linear', min: 0.2, max: 2.0, step: 0.05 },
  { key: 'speedSteerTaperQuad', label: 'Steer Taper Quad', min: 0.0, max: 1.2, step: 0.05 },
  { key: 'lateralDamperBaseline', label: 'Lat Damper Baseline', min: 0.0, max: 0.8, step: 0.02 },
  { key: 'lateralDamperStabMult', label: 'Lat Damper Assist Mult', min: 0.0, max: 3.0, step: 0.05 },
  { key: 'kinematicYawTargetWeight', label: 'Kinematic Yaw Weight', min: 0.0, max: 1.5, step: 0.05 },
  { key: 'maxGripYawFactor', label: 'Max Grip Yaw Factor', min: 25, max: 80, step: 1 },
  { key: 'tractionFloorN', label: 'Traction Floor (N)', min: 1500, max: 8000, step: 100 },
  { key: 'tractionHeadroomN', label: 'Traction Headroom (N)', min: 1500, max: 10000, step: 100 },
  { key: 'gradeGravityFactor', label: 'Grade Gravity Factor', min: 0.5, max: 1.3, step: 0.05 },
];

export function isHandlingLabEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('lab') === '1';
}

export function HandlingLabOverlay({ engine }: HandlingLabOverlayProps) {
  const [tuning, setTuning] = useState<HandlingTuning>(() =>
    engine ? engine.getHandlingTuning() : { ...DEFAULT_HANDLING_TUNING }
  );
  const [jsonText, setJsonText] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [ggHistory, setGgHistory] = useState<Array<{ latG: number; longG: number }>>([]);
  const [snap, setSnap] = useState(() =>
    engine
      ? engine.getLiveHandlingSnapshot()
      : {
          speedKmh: 0,
          yawRateDegS: 0,
          latG: 0,
          longG: 0,
          steerDeg: 0,
          understeerDegPerG: 0,
          wheels: [0, 1, 2, 3].map((i) => ({ id: i, slipDeg: 0, loadN: 0, tempC: 70 })),
        }
  );

  useEffect(() => {
    if (!engine) return;
    setTuning(engine.getHandlingTuning());
    const id = window.setInterval(() => {
      const nextSnap = engine.getLiveHandlingSnapshot();
      setSnap(nextSnap);
      setGgHistory((prev) => {
        const pt = { latG: nextSnap.latG, longG: nextSnap.longG };
        return prev.length >= 60 ? [...prev.slice(1), pt] : [...prev, pt];
      });
    }, 80);
    return () => window.clearInterval(id);
  }, [engine]);

  const updateField = (key: keyof HandlingTuning, value: number) => {
    const next = { ...tuning, [key]: value };
    setTuning(next);
    engine?.setHandlingTuning(next);
  };

  const resetDefaults = () => {
    const next = { ...DEFAULT_HANDLING_TUNING };
    setTuning(next);
    engine?.setHandlingTuning(next);
    setJsonError(null);
  };

  const exportPreset = () => {
    setJsonText(JSON.stringify(tuning, null, 2));
    setJsonError(null);
  };

  const importPreset = () => {
    try {
      const parsed = JSON.parse(jsonText) as Partial<HandlingTuning>;
      const merged: HandlingTuning = { ...DEFAULT_HANDLING_TUNING, ...parsed };
      setTuning(merged);
      engine?.setHandlingTuning(merged);
      setJsonError(null);
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : 'Invalid JSON');
    }
  };

  const ggSize = 96;
  const ggMid = ggSize * 0.5;
  const ggScale = 12;

  return (
    <aside
      aria-label="Handling Tuning Lab"
      className="fixed right-3 top-14 z-50 w-80 max-h-[82vh] overflow-y-auto rounded-lg border border-cyan-500/40 bg-zinc-950/92 p-3 text-xs text-zinc-100 shadow-2xl backdrop-blur"
    >
      <div className="mb-2 flex items-center justify-between border-b border-zinc-800 pb-2">
        <div>
          <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-cyan-400">
            Handling Lab (?lab=1)
          </div>
          <div className="text-[10px] text-zinc-400">Live 120 Hz dynamics override</div>
        </div>
        <button
          type="button"
          onClick={resetDefaults}
          className="rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[10px] hover:bg-zinc-700"
        >
          Reset
        </button>
      </div>

      {/* Live Telemetry + g-g Plot */}
      <div className="mb-3 grid grid-cols-[1fr_auto] gap-2 rounded bg-zinc-900/90 p-2">
        <div className="space-y-1 font-mono text-[10px]">
          <div>
            Speed: <span className="text-white">{snap.speedKmh} km/h</span>
          </div>
          <div>
            Yaw Rate: <span className="text-cyan-300">{snap.yawRateDegS} deg/s</span>
          </div>
          <div>
            Understeer: <span className="text-amber-300">{snap.understeerDegPerG} deg/g</span>
          </div>
          <div className="grid grid-cols-2 gap-x-2 pt-1 text-[9px] text-zinc-300">
            {['FL', 'FR', 'RL', 'RR'].map((lbl, idx) => {
              const w = snap.wheels[idx];
              return (
                <div key={lbl}>
                  {lbl}: {w?.slipDeg ?? 0}° / {w?.loadN ?? 0}N
                </div>
              );
            })}
          </div>
        </div>

        <svg
          width={ggSize}
          height={ggSize}
          viewBox={`0 0 ${ggSize} ${ggSize}`}
          className="rounded border border-zinc-800 bg-zinc-950"
          aria-label="g-g acceleration plot"
        >
          <circle cx={ggMid} cy={ggMid} r={ggScale * 2} fill="none" stroke="#27272a" strokeWidth="1" />
          <circle cx={ggMid} cy={ggMid} r={ggScale * 3.5} fill="none" stroke="#27272a" strokeWidth="1" />
          <line x1={ggMid} y1={0} x2={ggMid} y2={ggSize} stroke="#27272a" strokeWidth="1" />
          <line x1={0} y1={ggMid} x2={ggSize} y2={ggMid} stroke="#27272a" strokeWidth="1" />
          {ggHistory.map((pt, i) => (
            <circle
              key={i}
              cx={Math.max(4, Math.min(ggSize - 4, ggMid + pt.latG * ggScale))}
              cy={Math.max(4, Math.min(ggSize - 4, ggMid - pt.longG * ggScale))}
              r={i === ggHistory.length - 1 ? 3 : 1.5}
              fill={i === ggHistory.length - 1 ? '#22d3ee' : '#0891b2'}
              opacity={0.3 + (i / Math.max(1, ggHistory.length)) * 0.7}
            />
          ))}
        </svg>
      </div>

      {/* Parameter Sliders */}
      <div className="space-y-2">
        {SLIDER_FIELDS.map((field) => {
          const val = tuning[field.key];
          return (
            <label key={field.key} className="block">
              <div className="flex justify-between text-[10px] text-zinc-300">
                <span>{field.label}</span>
                <span className="font-mono text-cyan-300">{val.toFixed(field.step >= 1 ? 0 : 2)}</span>
              </div>
              <input
                type="range"
                min={field.min}
                max={field.max}
                step={field.step}
                value={val}
                onChange={(e) => updateField(field.key, Number(e.target.value))}
                className="h-1.5 w-full cursor-pointer accent-cyan-400"
              />
            </label>
          );
        })}
      </div>

      {/* JSON Preset Save / Load */}
      <div className="mt-3 border-t border-zinc-800 pt-2">
        <div className="mb-1 flex gap-1">
          <button
            type="button"
            onClick={exportPreset}
            className="flex-1 rounded bg-zinc-800 px-2 py-1 text-[10px] hover:bg-zinc-700"
          >
            Export JSON
          </button>
          <button
            type="button"
            onClick={importPreset}
            className="flex-1 rounded bg-cyan-900/60 px-2 py-1 text-[10px] text-cyan-200 hover:bg-cyan-800/70"
          >
            Load JSON
          </button>
        </div>
        <textarea
          rows={3}
          value={jsonText}
          onChange={(e) => setJsonText(e.target.value)}
          placeholder="Paste HandlingTuning JSON..."
          className="w-full rounded border border-zinc-800 bg-zinc-900 p-1.5 font-mono text-[9px] text-zinc-200"
        />
        {jsonError && <div className="mt-1 text-[10px] text-rose-400">{jsonError}</div>}
      </div>
    </aside>
  );
}

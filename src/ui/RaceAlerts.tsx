import React from 'react';
import { AlertOctagon, AlertTriangle, Bot, Flag, Gauge, Info, Wrench } from 'lucide-react';
import { HudTelemetry } from '../types/racing';

interface RaceAlertsProps {
  telemetry: HudTelemetry;
  showLapBanner: boolean;
  onResumeManualDrive: () => void;
}

function alertStyle(severity: 'info' | 'warning' | 'danger') {
  switch (severity) {
    case 'danger':
      return {
        cls: 'bg-red-700/95 border-red-300 text-white',
        Icon: AlertOctagon,
      };
    case 'warning':
      return {
        cls: 'bg-amber-400/95 border-amber-200 text-[#111827]',
        Icon: AlertTriangle,
      };
    default:
      return {
        cls: 'bg-sky-600/95 border-sky-200 text-white',
        Icon: Info,
      };
  }
}

export const RaceAlerts: React.FC<RaceAlertsProps> = ({
  telemetry,
  showLapBanner,
  onResumeManualDrive,
}) => {
  const alert = telemetry.criticalAlert;
  const alertMeta = alert ? alertStyle(alert.severity) : null;

  return (
    <div className="flex flex-col items-center gap-1.5 pointer-events-none">
      {/* 5-Light Start Sequence */}
      {!telemetry.raceStarted && telemetry.startLightsCount >= 1 && (
        <div className="flex flex-col items-center gap-1.5 mt-0.5">
          <div className="rounded-xl bg-[#0f172a]/90 border border-white/15 px-3 py-0.5 sm:py-1 text-[10.5px] sm:text-[12px] font-medium text-white text-center">
            Grid P{telemetry.playerPosition} of {telemetry.totalCars} — wait for lights out
          </div>
          <div className="bg-[#181a1f]/95 rounded-[14px] sm:rounded-[18px] px-3.5 sm:px-5 py-2 sm:py-3 flex items-center gap-2 sm:gap-3.5 shadow-xl border border-white/15">
            {Array.from({ length: 5 }).map((_, i) => {
              const lit = i < telemetry.startLightsCount;
              return (
                <div
                  key={i}
                  aria-label={lit ? 'Start light red' : 'Start light off'}
                  className={`w-6 h-6 sm:w-8 sm:h-8 rounded-full border ${
                    lit
                      ? 'bg-red-500 border-red-200 shadow-[0_0_16px_rgba(239,68,68,0.85)]'
                      : 'bg-[#2a2d34] border-white/10'
                  }`}
                />
              );
            })}
          </div>
        </div>
      )}

      {/* Lap / Start Transition Banner */}
      {showLapBanner && (
        <div
          className={`mt-1 px-5 py-2 rounded-2xl border shadow-2xl text-center ${
            telemetry.lapEventKind === 'start'
              ? 'bg-emerald-600/95 border-emerald-300/70 text-white'
              : telemetry.lapEventKind === 'final'
                ? 'bg-amber-400/95 border-amber-200 text-[#111827]'
                : 'bg-[#0f172a]/92 border-white/20 text-white'
          }`}
        >
          <div className="text-[14px] sm:text-[16px] font-bold tracking-[0.08em] uppercase font-mono-tabular">
            {telemetry.lapEventTitle}
          </div>
          {telemetry.lapEventSub && (
            <div
              className={`text-[11px] font-medium font-mono-tabular ${
                telemetry.lapEventKind === 'final' ? 'text-[#111827]/85' : 'text-white/85'
              }`}
            >
              {telemetry.lapEventSub}
            </div>
          )}
        </div>
      )}

      {/* AI Takeover Banner with One-Tap Resume */}
      {telemetry.autopilot && (
        <button
          type="button"
          onClick={onResumeManualDrive}
          className="pointer-events-auto min-h-[40px] inline-flex items-center gap-2 bg-emerald-900/90 hover:bg-emerald-800 border border-emerald-300/70 text-white rounded-full px-4 py-1.5 text-[11.5px] font-semibold font-mono-tabular cursor-pointer shadow-lg"
        >
          <Bot className="w-4 h-4 shrink-0" />
          <span>AI DRIVING — TAP OR PRESS P TO RESUME</span>
        </button>
      )}

      {/* Pit Stop Service Box */}
      {telemetry.pitting && (
        <div className="inline-flex items-center gap-2 bg-amber-400 text-[#111827] border border-amber-200 rounded-full px-4 py-1 text-[12px] font-semibold shadow-lg">
          <Wrench className="w-3.5 h-3.5" />
          <span>
            IN PIT BOX · {telemetry.tireCompound.toUpperCase()} ({telemetry.pitTimerSec.toFixed(1)}s)
          </span>
        </div>
      )}

      {/* Track Limits Warning */}
      {telemetry.lapInvalid && telemetry.raceMode !== 'grandprix' && (
        <div className="inline-flex items-center gap-1.5 bg-red-700/95 border border-red-300 text-white rounded-full px-3.5 py-1 text-[11.5px] font-medium">
          <Flag className="w-3.5 h-3.5" />
          <span>Track limits exceeded — lap invalidated</span>
        </div>
      )}

      {/* Single Prioritized Critical Alert (Always color + icon + text) */}
      {alert && alertMeta && (
        <div
          role="status"
          className={`inline-flex items-center gap-2 rounded-full border px-4 py-1 text-[11.5px] font-semibold shadow-md ${alertMeta.cls}`}
        >
          <alertMeta.Icon className="w-3.5 h-3.5 shrink-0" />
          <span>{alert.label}</span>
        </div>
      )}

      {/* Pit Limiter badge if speeding or active */}
      {telemetry.pitLimiterActive && alert?.code !== 'LIMITER' && (
        <div className="inline-flex items-center gap-1.5 bg-amber-400/95 text-[#111827] rounded-full px-3 py-0.5 text-[11px] font-semibold">
          <Gauge className="w-3.5 h-3.5" />
          <span>Pit Limiter {telemetry.pitSpeedKmh} km/h</span>
        </div>
      )}
    </div>
  );
};

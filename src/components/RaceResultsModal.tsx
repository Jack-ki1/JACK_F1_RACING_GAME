import React, { useEffect } from 'react';
import { formatLapTime, formatSectorTime } from '../services/lapStorage';
import { CircuitMeta, GameMode, RaceResultsSummary } from '../types/racing';

interface RaceResultsModalProps {
  circuit: CircuitMeta;
  mode: GameMode;
  summary: RaceResultsSummary;
  bestLapMs: number | null;
  onRaceAgain: () => void;
  onBackToPaddock: () => void;
}

export const RaceResultsModal: React.FC<RaceResultsModalProps> = ({
  circuit,
  mode,
  summary,
  bestLapMs,
  onRaceAgain,
  onBackToPaddock,
}) => {
  const { standings, lastLapMs } = { standings: summary.standings, lastLapMs: summary.lapTimeMs };
  const player = standings.find((s) => s.isPlayer);
  const pos = player?.position ?? 1;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        onBackToPaddock();
      } else if (e.code === 'Enter' && document.activeElement?.tagName !== 'BUTTON') {
        e.preventDefault();
        onRaceAgain();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onBackToPaddock, onRaceAgain]);

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4 md:p-8 bg-black/45 backdrop-blur-[2px] pointer-events-auto">
      <div className="gorace-glass rounded-[24px] p-6 md:p-8 w-full max-w-[740px] max-h-[92dvh] overflow-y-auto gorace-scroll text-[#1a1d20] shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-[11px] font-medium tracking-[0.12em] uppercase text-[#5b6269]">
              {circuit.gpName} · {mode === 'qualifying' ? 'QUALIFYING RESULT' : 'CHECKERED FLAG — RACE END'}
            </div>
            <h2 className="mt-1 text-[32px] sm:text-[36px] font-light tracking-[-0.02em] leading-tight">
              {mode === 'qualifying'
                ? `Qualified P${pos}`
                : pos === 1
                  ? 'Grand Prix Winner'
                  : `Finished P${pos}`}
            </h2>
            <p className="mt-1 text-[13px] text-[#4c5258]">
              {circuit.name} · {circuit.country} · {circuit.lengthKm.toFixed(2)} km
            </p>
          </div>

          <div className="text-right font-mono-tabular shrink-0">
            <div className="text-[11px] uppercase tracking-wider text-[#5b6269]">Fastest Lap</div>
            <div className="text-[20px] font-semibold">
              {formatLapTime(bestLapMs ?? lastLapMs)}
            </div>
            <div className="text-[11.5px] text-[#4c5258] mt-0.5">
              Total {formatLapTime(summary.totalRaceMs)}
            </div>
          </div>
        </div>

        {/* Race Session Telemetry Breakdown */}
        <div className="mt-5 grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          <div className="rounded-[14px] bg-white/60 p-3">
            <div className="text-[10.5px] uppercase tracking-wider text-[#5b6269]">Top Speed</div>
            <div className="text-[18px] font-semibold font-mono-tabular mt-0.5">
              {summary.topSpeedKmh} <span className="text-[11px] font-normal">km/h</span>
            </div>
          </div>
          <div className="rounded-[14px] bg-white/60 p-3">
            <div className="text-[10.5px] uppercase tracking-wider text-[#5b6269]">Overtakes</div>
            <div className="text-[18px] font-semibold font-mono-tabular mt-0.5">
              +{summary.overtakes}
            </div>
          </div>
          <div className="rounded-[14px] bg-white/60 p-3">
            <div className="text-[10.5px] uppercase tracking-wider text-[#5b6269]">Pit Stops</div>
            <div className="text-[18px] font-semibold font-mono-tabular mt-0.5">
              {summary.pitStops}
            </div>
          </div>
          <div className="rounded-[14px] bg-white/60 p-3">
            <div className="text-[10.5px] uppercase tracking-wider text-[#5b6269]">Tire Life Left</div>
            <div className="text-[18px] font-semibold font-mono-tabular mt-0.5">
              {summary.remainingTireWear}%
            </div>
          </div>
          <div className="rounded-[14px] bg-white/60 p-3 col-span-2 sm:col-span-1">
            <div className="text-[10.5px] uppercase tracking-wider text-[#5b6269]">Skill Score</div>
            <div className="text-[18px] font-semibold font-mono-tabular mt-0.5">
              {summary.driverSkillScore}/100
            </div>
          </div>
        </div>

        {/* Best Sectors + Engineer Debrief */}
        <div className="mt-3.5 rounded-[14px] bg-white/55 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-[12px] text-[#3c4147] leading-snug">
            <span className="font-semibold text-[#1a1d20]">Race Engineer Debrief: </span>
            {summary.engineerDebrief}
          </div>
          <div className="flex items-center gap-1.5 shrink-0 font-mono-tabular text-[11px]">
            {summary.bestSectorsMs.map((ms, idx) => (
              <span key={idx} className="px-2 py-1 rounded-lg bg-black/[0.07]">
                S{idx + 1} {ms ? formatSectorTime(ms) : '—'}
              </span>
            ))}
          </div>
        </div>

        {mode === 'grandprix' && standings.length > 0 && (
          <div className="mt-4 max-h-[250px] overflow-y-auto gorace-scroll rounded-[14px] bg-white/55 divide-y divide-black/[0.06]">
            {standings.map((row) => (
              <div
                key={row.id}
                className={`px-4 py-2 flex items-center justify-between text-[13px] ${
                  row.isPlayer ? 'bg-white font-semibold' : ''
                }`}
              >
                <div className="flex items-center gap-3">
                  <span className="w-6 text-right font-mono-tabular text-[#5b6269]">
                    {row.position}
                  </span>
                  <span
                    className="w-1.5 h-4 rounded-full"
                    style={{ backgroundColor: row.color }}
                  />
                  <span>{row.name}</span>
                </div>
                <span className="font-mono-tabular text-[12px] text-[#4c5258]">
                  {row.position === 1
                    ? row.finishTimeMs
                      ? formatLapTime(row.finishTimeMs)
                      : 'Leader'
                    : `+${row.gapSeconds.toFixed(2)}s`}
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onBackToPaddock}
            className="px-5 py-2.5 rounded-full bg-black/[0.08] hover:bg-black/[0.14] text-[13.5px] font-medium transition-colors cursor-pointer"
          >
            Back to Paddock
          </button>
          <button
            type="button"
            onClick={onRaceAgain}
            className="px-6 py-2.5 rounded-full bg-[#dc2626] hover:bg-[#b91c1c] text-white text-[13.5px] font-semibold transition-colors cursor-pointer"
          >
            {mode === 'qualifying' ? 'Start Grand Prix ↵' : 'Race Again ↵'}
          </button>
        </div>
      </div>
    </div>
  );
};

import React, { useEffect } from 'react';
import { formatLapTime } from '../services/lapStorage';
import { CircuitMeta, DriverStanding, GameMode } from '../types/racing';

interface RaceResultsModalProps {
  circuit: CircuitMeta;
  mode: GameMode;
  standings: DriverStanding[];
  lastLapMs: number | null;
  bestLapMs: number | null;
  onRaceAgain: () => void;
  onBackToPaddock: () => void;
}

export const RaceResultsModal: React.FC<RaceResultsModalProps> = ({
  circuit,
  mode,
  standings,
  lastLapMs,
  bestLapMs,
  onRaceAgain,
  onBackToPaddock,
}) => {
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
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4 md:p-8 bg-black/35 pointer-events-auto">
      <div className="gorace-glass rounded-[24px] p-6 md:p-8 w-full max-w-[660px] text-[#1a1d20] shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-[11px] font-medium tracking-[0.12em] uppercase text-[#5b6269]">
              {circuit.gpName} · {mode === 'qualifying' ? 'QUALIFYING RESULT' : 'CHECKERED FLAG'}
            </div>
            <h2 className="mt-1 text-[34px] font-light tracking-[-0.02em] leading-tight">
              {mode === 'qualifying'
                ? `Qualified P${pos}`
                : pos === 1
                  ? 'Grand Prix Winner'
                  : `Finished P${pos}`}
            </h2>
            <p className="mt-1 text-[13px] text-[#4c5258]">
              {circuit.name} · {circuit.country}
            </p>
          </div>

          <div className="text-right font-mono-tabular">
            <div className="text-[11px] uppercase tracking-wider text-[#5b6269]">Fastest Lap</div>
            <div className="text-[20px] font-semibold">
              {formatLapTime(bestLapMs ?? lastLapMs)}
            </div>
          </div>
        </div>

        {mode === 'grandprix' && standings.length > 0 && (
          <div className="mt-5 max-h-[300px] overflow-y-auto gorace-scroll rounded-[14px] bg-white/55 divide-y divide-black/[0.06]">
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
            className="px-6 py-2.5 rounded-full bg-[#1a1d20] hover:bg-[#2c3136] text-white text-[13.5px] font-medium transition-colors cursor-pointer"
          >
            {mode === 'qualifying' ? 'Start Grand Prix ↵' : 'Race Again ↵'}
          </button>
        </div>
      </div>
    </div>
  );
};

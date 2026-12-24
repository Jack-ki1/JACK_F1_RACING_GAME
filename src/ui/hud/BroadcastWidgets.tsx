import React from 'react';
import { Flag, Flame, Zap } from 'lucide-react';
import { formatLapTime } from '../../persistence/lapStore';
import {
  DriverStanding,
  GameSettings,
  HudTier,
  RaceFlagState,
  SectorDeltaColor,
  SectorState,
  TireCompound,
} from '../../types/racing';
import { useHudSelector } from '../hudStore';

export function resolveEffectiveHudTier(
  configuredTier: HudTier | undefined,
  isMobilePhone: boolean
): HudTier {
  if (configuredTier) return configuredTier;
  return isMobilePhone ? 'Minimal' : 'Broadcast';
}

function sectorColorCls(delta: SectorDeltaColor): string {
  switch (delta) {
    case 'purple':
      return 'bg-fuchsia-600 text-white border-fuchsia-300';
    case 'green':
      return 'bg-emerald-600 text-white border-emerald-300';
    case 'yellow':
      return 'bg-amber-400 text-[#111827] border-amber-200';
    default:
      return 'bg-white/10 text-white/75 border-white/15';
  }
}

export function CompoundBadge({
  compound,
  colorBlind = false,
  size = 'sm',
}: {
  compound: TireCompound;
  colorBlind?: boolean;
  size?: 'sm' | 'lg';
}) {
  const color =
    compound === 'Soft' ? '#ef4444' : compound === 'Medium' ? '#eab308' : '#f8fafc';
  const letter = compound === 'Soft' ? 'S' : compound === 'Medium' ? 'M' : 'H';
  const shape = compound === 'Soft' ? 'rounded-full' : compound === 'Medium' ? 'rounded-xs' : 'rotate-45 rounded-none';
  if (size === 'lg') {
    return (
      <span
        className={`inline-flex items-center justify-center w-6 h-6 bg-[#0a0e16] font-mono-tabular text-[11px] font-bold shrink-0 ${
          colorBlind ? shape : 'rounded-full'
        }`}
        style={{ border: `2.5px solid ${color}`, color }}
        title={`Compound: ${compound}`}
      >
        <span className={colorBlind && compound === 'Hard' ? '-rotate-45' : ''}>{letter}</span>
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1 font-mono-tabular text-[10px] font-bold"
      title={`Compound: ${compound}`}
    >
      <span
        className={`w-2.5 h-2.5 inline-block border border-black/35 ${colorBlind ? shape : 'rounded-full'}`}
        style={{ backgroundColor: color }}
      />
      <span>{letter}</span>
    </span>
  );
}

export const BattleIndicatorWidget: React.FC = () => {
  const battle = useHudSelector((t) => t.battleRival);
  if (!battle) return null;

  return (
    <div
      role="status"
      className="pointer-events-none inline-flex items-center gap-2 rounded-lg bg-rose-600/95 border border-rose-300 px-3.5 py-1 text-[11.5px] font-bold text-white shadow-xl"
    >
      <Flame className="w-3.5 h-3.5 text-amber-200 shrink-0" />
      <span className="uppercase tracking-wider">BATTLE FOR POSITION · {battle.name}</span>
      <span className="font-mono-tabular bg-black/30 px-1.5 py-0.5 rounded-md text-[10.5px]">
        +{battle.gapSeconds.toFixed(2)}s
      </span>
    </div>
  );
};

export const FlagBannerWidget: React.FC<{ colorBlind?: boolean }> = ({ colorBlind = false }) => {
  const flagState = useHudSelector((t) => t.flagState);
  const pitOpen = useHudSelector((t) => t.pitLaneOpen ?? true);

  if (flagState === 'GREEN' && pitOpen) return null;

  const badgeText: Record<RaceFlagState, string> = {
    GREEN: 'GREEN TRACK',
    YELLOW: colorBlind ? '▲ YELLOW CAUTION' : 'YELLOW FLAG',
    VSC: colorBlind ? '◆ VIRTUAL SAFETY CAR' : 'VIRTUAL SAFETY CAR',
    SC: colorBlind ? '■ SAFETY CAR DEPLOYED' : 'SAFETY CAR',
    RED: colorBlind ? '✖ RED FLAG' : 'RED FLAG',
    BLUE: colorBlind ? '● BLUE FLAG' : 'BLUE FLAG',
    CHEQUERED: 'CHEQUERED FLAG',
  };

  return (
    <div className="pointer-events-none flex flex-wrap items-center justify-center gap-1.5">
      {flagState !== 'GREEN' && (
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-400 text-[#111827] border border-amber-200 text-[11px] font-bold tracking-wider shadow-lg">
          <Flag className="w-3.5 h-3.5" />
          <span>{badgeText[flagState]}</span>
          {!pitOpen && <span className="ml-1 px-1.5 py-0.2 rounded bg-red-700 text-white text-[9.5px]">PIT CLOSED</span>}
        </span>
      )}
    </div>
  );
};

export const DeltaBarWidget: React.FC<{ sectors: [SectorState, SectorState, SectorState] }> = ({
  sectors,
}) => {
  const deltaMs = useHudSelector((t) => t.lapDeltaMs);
  const isOutLap = useHudSelector((t) => t.isOutLap);
  if (isOutLap) return null;

  const clampedNorm =
    deltaMs === null ? 0 : Math.max(-1, Math.min(1, deltaMs / 1500));
  const fillPct = Math.abs(clampedNorm) * 50;
  const ahead = deltaMs !== null && deltaMs <= 0;

  return (
    <div className="pointer-events-none flex flex-col items-center gap-1">
      <div className="w-[178px] h-[5px] rounded-full bg-[#0a0e16]/85 border border-white/12 relative overflow-hidden">
        <div
          className={`absolute top-0 bottom-0 transition-all duration-150 ${
            deltaMs === null ? 'bg-white/30' : ahead ? 'bg-emerald-400' : 'bg-rose-500'
          }`}
          style={{
            left: ahead ? `${50 - fillPct}%` : '50%',
            width: `${Math.max(2, fillPct)}%`,
          }}
        />
        <span className="absolute left-1/2 top-0 bottom-0 w-px bg-white/70" />
      </div>
      <div className="flex items-center gap-1">
        {sectors.map((sec, idx) => (
          <span
            key={idx}
            className={`min-w-[54px] text-center px-2 py-0.5 rounded-md border text-[9.5px] font-mono-tabular font-bold tracking-tight ${sectorColorCls(
              sec.delta
            )}`}
          >
            S{idx + 1} {sec.timeMs ? (sec.timeMs / 1000).toFixed(2) : '–'}
          </span>
        ))}
      </div>
    </div>
  );
};

export const TimingTowerWidget: React.FC<{
  settings: GameSettings;
}> = () => {
  const standings: DriverStanding[] = useHudSelector((t) => t.standings);
  const raceMode = useHudSelector((t) => t.raceMode);
  const raceStarted = useHudSelector((t) => t.raceStarted);

  if (raceMode !== 'grandprix' || !raceStarted || standings.length === 0) return null;

  return (
    <div className="pointer-events-none hidden lg:flex flex-col w-[218px] rounded-xl overflow-hidden bg-[#080c14]/90 border border-white/14 border-t-amber-400/70 text-white shadow-2xl">
      <div className="flex items-center justify-between px-2.5 py-1.5 bg-white/[0.04] border-b border-white/10 text-[9.5px] font-bold tracking-[0.16em] text-amber-400 uppercase">
        <span>TIMING TOWER</span>
        <span className="text-white/55">GAP</span>
      </div>
      <div className="p-1.5 space-y-0.5">
        {standings.slice(0, 11).map((row) => (
          <div
            key={row.id}
            className={`flex items-center justify-between px-1.5 py-[3px] rounded-md text-[11px] font-mono-tabular ${
              row.isPlayer
                ? 'bg-amber-400/18 border-l-2 border-l-amber-400 font-bold text-white'
                : 'text-white/85'
            }`}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <span className={`w-4 text-right ${row.isPlayer ? 'text-amber-300' : 'text-white/55'}`}>
                {row.position}
              </span>
              <span className="w-1 h-3 rounded-[1px] shrink-0" style={{ backgroundColor: row.color }} />
              <span className="truncate max-w-[78px] tracking-wide">
                {row.isPlayer ? 'YOU' : row.name.slice(0, 3).toUpperCase()}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {row.pitting ? (
                <span className="px-1 rounded bg-amber-400 text-[#0a0e16] text-[9px] font-bold">
                  PIT
                </span>
              ) : (
                <span className={`min-w-[46px] text-right text-[10.5px] ${row.position === 1 ? 'text-amber-300 font-bold' : 'text-white/80'}`}>
                  {row.position === 1 ? 'LDR' : `+${row.gapSeconds.toFixed(2)}`}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export const TireErsMiniStrip: React.FC<{ settings: GameSettings; pbOnly?: boolean }> = ({
  settings,
  pbOnly = false,
}) => {
  const ersEnergy = useHudSelector((t) => t.ersEnergy);
  const ersAllowed = useHudSelector((t) => t.ersAllowed);
  const ersActive = useHudSelector((t) => t.ersActive);
  const drsOpen = useHudSelector((t) => t.drsOpen);
  const drsAllowed = useHudSelector((t) => t.drsAllowed);
  const drsAvailable = useHudSelector((t) => t.drsAvailable);
  const compound = useHudSelector((t) => t.tireCompound);
  const tireWear = useHudSelector((t) => t.tireWear);
  const tireTempC = useHudSelector((t) => t.liveTelemetry.tireTempC);
  const bestLapMs = useHudSelector((t) => t.bestLapMs);

  if (pbOnly && bestLapMs === null) return null;

  return (
    <div className="pointer-events-none flex items-center gap-2 text-[10.5px] font-mono-tabular text-white/90">
      {!pbOnly && ersAllowed && (
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border ${
            ersActive
              ? 'bg-amber-400 text-[#111827] border-amber-200 font-bold'
              : 'bg-[#0f172a]/90 text-white border-white/15'
          }`}
        >
          <Zap className="w-3 h-3" />
          <span>{Math.round(ersEnergy)}%</span>
        </span>
      )}
      {!pbOnly && drsAllowed && (
        <span
          className={`px-2 py-0.5 rounded-md border font-bold ${
            drsOpen
              ? 'bg-emerald-500 text-white border-emerald-300'
              : drsAvailable
                ? 'bg-emerald-500/30 text-emerald-200 border-emerald-400/60'
                : 'bg-[#0f172a]/90 text-white/55 border-white/15'
          }`}
        >
          DRS
        </span>
      )}
      {!pbOnly && (
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#0f172a]/90 border border-white/15">
          <CompoundBadge compound={compound} colorBlind={Boolean(settings.colorBlindFlags)} />
          <span>{Math.round(tireWear)}%</span>
          <span className="text-white/55">{tireTempC}°</span>
        </span>
      )}
      {bestLapMs !== null && (
        <span className="hidden sm:inline px-2 py-0.5 rounded-md bg-[#0f172a]/90 border border-white/15 text-fuchsia-300">
          PB {formatLapTime(bestLapMs)}
        </span>
      )}
    </div>
  );
};

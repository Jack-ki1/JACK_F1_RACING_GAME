import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cpu,
  RefreshCw,
} from 'lucide-react';
import { CIRCUITS } from '../data/circuits';
import { getCircuitSvgOutline } from '../data/fallbackOutlines';
import { getVisibleCircuits } from '../domain/featureFlags';
import {
  CircuitMeta,
  TrackData,
  TrackSourceStatus,
} from '../types/racing';

interface TrackPickerProps {
  selectedCircuit: CircuitMeta;
  loadedTrack: TrackData | null;
  trackLoading: boolean;
  trackError: string | null;
  onSelectCircuit: (circuit: CircuitMeta) => void;
  onRetryTrack: () => void;
}

const CIRCUIT_OUTLINES = new Map(
  CIRCUITS.map((c) => [c.id, getCircuitSvgOutline(c.id, undefined, c)])
);

type CircuitRegion = 'Europe' | 'Americas' | 'Asia-Pacific' | 'Middle East' | 'Fantasy';

const CIRCUIT_REGION: Record<string, CircuitRegion> = {
  'au-1953': 'Asia-Pacific',
  'es-1991': 'Europe',
  'ca-1978': 'Americas',
  'hu-1986': 'Europe',
  'it-1953': 'Europe',
  'br-1940': 'Americas',
  'mc-1929': 'Europe',
  'it-1922': 'Europe',
  'at-1969': 'Europe',
  'gb-1948': 'Europe',
  'be-1925': 'Europe',
  'jp-1962': 'Asia-Pacific',
  'bh-2002': 'Middle East',
  'cn-2004': 'Asia-Pacific',
  'sg-2008': 'Asia-Pacific',
  'ae-2009': 'Middle East',
  'us-2012': 'Americas',
  'mx-1962': 'Americas',
  'az-2016': 'Europe',
  'sa-2021': 'Middle East',
  'qa-2004': 'Middle East',
  'nl-1948': 'Europe',
  'us-2022': 'Americas',
  'us-2023': 'Americas',
  'es-2026': 'Europe',
};

const VENUE_LINE: Record<string, string> = {
  'au-1953': 'Lake park, gums, city beyond the water',
  'es-1991': 'Dry scrub and pale hills above Barcelona',
  'ca-1978': 'Flat island, St Lawrence on both sides',
  'hu-1986': 'Dusty valley grass, low wooded hills',
  'it-1953': 'Santerno park and the river shoulder',
  'br-1940': 'Subtropical green, lakes, yellow runoff',
  'mc-1929': 'Harbour, cliff rock, almost no lawn',
  'it-1922': 'Flat royal park and grey gravel traps',
  'at-1969': 'Alpine meadow under a high ridge',
  'gb-1948': 'Old airfield, hedgerows, pale runoff',
  'be-1925': 'Dark Ardennes forest and real elevation',
  'jp-1962': 'Cedar and pine around the figure-eight',
  'bh-2002': 'Open desert and sand traps',
  'cn-2004': 'Wetland lake and a low skyline',
  'sg-2008': 'Harbour street, palms, little grass',
  'ae-2009': 'Desert meeting the marina',
  'us-2012': 'Hill country, limestone, dry grass',
  'mx-1962': 'Volcanic basin and stadium rock',
  'az-2016': 'Old-city stone and the Caspian',
  'sa-2021': 'Corniche walls, low palms, night street',
  'qa-2004': 'Floodlit desert sand',
  'nl-1948': 'North Sea dunes and marram grass',
  'us-2022': 'Marina, palms, saturated lawn',
  'us-2023': 'Strip rock, almost no lawn',
  'es-2026': 'IFEMA park edges and dry grass',
};

const REGION_ORDER: CircuitRegion[] = ['Europe', 'Americas', 'Asia-Pacific', 'Middle East'];

function regionOf(circuit: CircuitMeta): CircuitRegion {
  if (circuit.isCustom) return 'Fantasy';
  return CIRCUIT_REGION[circuit.id] ?? 'Europe';
}

function getStatusBadge(status: TrackSourceStatus | undefined, loading: boolean) {
  if (loading) {
    return {
      icon: RefreshCw,
      label: 'Loading track geometry…',
      cls: 'text-sky-900 bg-sky-100 border-sky-300',
      spin: true,
    };
  }
  switch (status) {
    case 'baked':
      return {
        icon: CheckCircle2,
        label: 'Baked Offline Ready',
        cls: 'text-emerald-900 bg-emerald-100 border-emerald-300',
        spin: false,
      };
    case 'ready':
      return {
        icon: CheckCircle2,
        label: 'Live Geometry Ready',
        cls: 'text-emerald-900 bg-emerald-100 border-emerald-300',
        spin: false,
      };
    case 'procedural':
      return {
        icon: Cpu,
        label: 'Procedural / Embedded',
        cls: 'text-indigo-900 bg-indigo-100 border-indigo-300',
        spin: false,
      };
    case 'unavailable':
      return {
        icon: AlertTriangle,
        label: 'Track Unavailable',
        cls: 'text-red-900 bg-red-100 border-red-300',
        spin: false,
      };
    default:
      return {
        icon: Clock,
        label: 'Preparing…',
        cls: 'text-slate-800 bg-slate-100 border-slate-300',
        spin: false,
      };
  }
}

const CircuitGridCard = React.memo<{
  circuit: CircuitMeta;
  isSelected: boolean;
  onSelect: (circuit: CircuitMeta) => void;
}>(({ circuit, isSelected, onSelect }) => {
  const outline = CIRCUIT_OUTLINES.get(circuit.id) ?? getCircuitSvgOutline(circuit.id, undefined, circuit);
  return (
    <button
      type="button"
      onClick={() => onSelect(circuit)}
      aria-pressed={isSelected}
      className={`group text-left rounded-[12px] p-2 transition-all cursor-pointer flex flex-col focus-visible:outline-2 focus-visible:outline-[#1a1d20] ${
        isSelected
          ? 'bg-white/95 border-[1.5px] border-[#1a1d20] shadow-sm'
          : 'bg-black/[0.055] hover:bg-white/60 border border-transparent'
      }`}
    >
      <div className="w-full h-10 flex items-center justify-center">
        <svg viewBox="0 0 100 100" className="w-10 h-10 overflow-visible" aria-hidden="true">
          <path
            d={outline.pathD}
            fill="none"
            stroke="#2d3238"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx={outline.startX} cy={outline.startY} r="3.4" fill="#ef4444" />
        </svg>
      </div>

      <div className="mt-1">
        <div className="text-[12px] font-semibold text-[#1a1d20] leading-tight truncate">
          {circuit.name}
        </div>
        <div className="text-[10.5px] text-[#555c63] leading-tight truncate tabular-nums">
          {circuit.country} · {circuit.lengthKm.toFixed(3)} km
        </div>
        <div className="text-[10.5px] text-[#3d444b] leading-tight line-clamp-2 mt-0.5">
          {VENUE_LINE[circuit.id] ?? circuit.seasonsLabel}
        </div>
      </div>
    </button>
  );
});

export const TrackPicker: React.FC<TrackPickerProps> = ({
  selectedCircuit,
  loadedTrack,
  trackLoading,
  trackError,
  onSelectCircuit,
  onRetryTrack,
}) => {
  const visibleCircuits = useMemo(() => getVisibleCircuits(CIRCUITS), []);
  const [region, setRegion] = useState<CircuitRegion>(() => regionOf(selectedCircuit));

  useEffect(() => {
    setRegion(regionOf(selectedCircuit));
  }, [selectedCircuit]);

  const regions = useMemo(() => {
    const present = new Set(visibleCircuits.map(regionOf));
    const ordered = REGION_ORDER.filter((id) => present.has(id));
    if (present.has('Fantasy')) ordered.push('Fantasy');
    return ordered;
  }, [visibleCircuits]);

  const filteredCircuits = useMemo(
    () => visibleCircuits.filter((c) => regionOf(c) === region),
    [region, visibleCircuits]
  );

  const activeStatus: TrackSourceStatus | undefined = trackError
    ? 'unavailable'
    : loadedTrack && loadedTrack.circuit.id === selectedCircuit.id
      ? loadedTrack.sourceStatus
      : undefined;

  const badge = getStatusBadge(activeStatus, trackLoading);
  const BadgeIcon = badge.icon;
  const validation =
    loadedTrack && loadedTrack.circuit.id === selectedCircuit.id ? loadedTrack.validation : undefined;

  return (
    <section className="gorace-glass rounded-[22px] p-3.5 sm:p-5 md:p-6 flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5 py-0.5">
          {regions.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => setRegion(id)}
              aria-pressed={region === id}
              className={`min-h-[32px] px-3 py-1 rounded-full text-[12px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                region === id
                  ? 'bg-[#1a1d20] text-white'
                  : 'bg-black/[0.06] text-[#3d4349] hover:bg-black/[0.11]'
              }`}
            >
              {id}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium ${badge.cls}`}
          >
            <BadgeIcon className={`w-3.5 h-3.5 ${badge.spin ? 'animate-spin' : ''}`} />
            <span>{badge.label}</span>
          </span>
          {loadedTrack && loadedTrack.circuit.id === selectedCircuit.id && (
            <span className="text-[11px] text-[#454b52] bg-black/[0.05] px-2 py-1 rounded-lg font-mono-tabular">
              Elev: {loadedTrack.elevationSource}
            </span>
          )}
          {validation && (
            <span className="text-[11px] text-[#555c63] font-mono-tabular">
              {validation.valid ? 'Validated' : `${validation.issues.length} notice(s)`} · minR{' '}
              {validation.minRadiusM}m
            </span>
          )}
          {trackError && (
            <button
              type="button"
              onClick={onRetryTrack}
              className="min-h-[32px] px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Retry</span>
            </button>
          )}
        </div>
      </div>

      {trackError && (
        <div
          role="alert"
          className="mb-3 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-[12px] text-red-900 flex items-center justify-between gap-2 shrink-0"
        >
          <span>{trackError}</span>
          <button
            type="button"
            onClick={onRetryTrack}
            className="px-3 py-1 rounded-lg bg-red-600 text-white font-semibold text-[11.5px] cursor-pointer shrink-0"
          >
            Retry Load
          </button>
        </div>
      )}

      <div className="min-h-0 grid grid-cols-3 xl:grid-cols-4 gap-2 content-start">
        {filteredCircuits.map((circuit) => (
          <CircuitGridCard
            key={circuit.id}
            circuit={circuit}
            isSelected={circuit.id === selectedCircuit.id}
            onSelect={onSelectCircuit}
          />
        ))}
      </div>

      <footer className="pt-2 mt-auto text-[10.5px] leading-snug text-[#5b6269] shrink-0 flex flex-wrap items-center justify-between gap-2">
        <span>
          Outlines:{' '}
          <a
            href="https://github.com/bacinger/f1-circuits"
            target="_blank"
            rel="noreferrer"
            className="underline hover:text-[#1a1d20]"
          >
            bacinger/f1-circuits
          </a>{' '}
          (MIT) · © OpenStreetMap (ODbL) · Elevation: Copernicus DEM via Open-Meteo (CC BY 4.0).
        </span>
        <span className="font-mono-tabular">{filteredCircuits.length} circuits shown</span>
      </footer>
    </section>
  );
};

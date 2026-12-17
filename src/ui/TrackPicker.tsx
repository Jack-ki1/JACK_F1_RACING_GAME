import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  CheckCircle2,
  Clock,
  Cpu,
  Eye,
  RefreshCw,
  Search,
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
  onPreviewLive3d?: () => void;
}

const CIRCUIT_OUTLINES = new Map(
  CIRCUITS.map((c) => [c.id, getCircuitSvgOutline(c.id, undefined, c)])
);

type CircuitRegion = 'All' | 'Europe' | 'Americas' | 'Asia-Pacific' | 'Middle East' | 'Africa' | 'Fantasy';
type SortMode = 'featured' | 'length' | 'elevation' | 'name';

const CIRCUIT_REGION: Record<string, Exclude<CircuitRegion, 'All'>> = {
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
  'lc-rise': 'Africa',
  'us-watkins': 'Americas',
  'de-norisring': 'Europe',
  'us-roadamerica': 'Americas',
  'es-valencia': 'Europe',
  'fr-lemans82': 'Europe',
  'gb-goodwood': 'Europe',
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
  'lc-rise': 'Terracotta savanna ridges and flowing S-bends',
  'us-watkins': 'Finger Lakes woodland and high-speed Esses',
  'de-norisring': 'Nuremberg street walls and twin hairpins',
  'us-roadamerica': 'Kettle Moraine hills, Carousel, and Kink',
  'es-valencia': 'Cheste stadium bowl and sweeping apexes',
  'fr-lemans82': 'Pre-chicane Mulsanne straight and Porsche curves',
  'gb-goodwood': 'Fast Sussex Downs airfield sweepers',
};

const REGION_ORDER: CircuitRegion[] = ['All', 'Europe', 'Americas', 'Asia-Pacific', 'Middle East', 'Africa'];

function regionOf(circuit: CircuitMeta): Exclude<CircuitRegion, 'All'> {
  if (circuit.isCustom) return 'Fantasy';
  return CIRCUIT_REGION[circuit.id] ?? 'Europe';
}

function getStatusBadge(status: TrackSourceStatus | undefined, loading: boolean) {
  if (loading) {
    return {
      icon: RefreshCw,
      label: 'Loading track geometry…',
      cls: 'text-sky-900 bg-sky-500/15 border-sky-600/30',
      spin: true,
    };
  }
  switch (status) {
    case 'baked':
      return {
        icon: CheckCircle2,
        label: 'Baked Offline Ready',
        cls: 'text-emerald-900 bg-emerald-500/15 border-emerald-600/35',
        spin: false,
      };
    case 'ready':
      return {
        icon: CheckCircle2,
        label: 'Live Geometry Ready',
        cls: 'text-emerald-900 bg-emerald-500/15 border-emerald-600/35',
        spin: false,
      };
    case 'procedural':
      return {
        icon: Cpu,
        label: 'Procedural / Embedded',
        cls: 'text-indigo-900 bg-indigo-500/15 border-indigo-600/30',
        spin: false,
      };
    case 'unavailable':
      return {
        icon: AlertTriangle,
        label: 'Track Unavailable',
        cls: 'text-rose-900 bg-rose-500/15 border-rose-600/35',
        spin: false,
      };
    default:
      return {
        icon: Clock,
        label: 'Preparing…',
        cls: 'text-[#334155] bg-white/60 border-slate-900/12',
        spin: false,
      };
  }
}

const CircuitGridCard = React.memo<{
  circuit: CircuitMeta;
  isSelected: boolean;
  onSelect: (circuit: CircuitMeta) => void;
}>(({ circuit, isSelected, onSelect }) => {
  const outline =
    CIRCUIT_OUTLINES.get(circuit.id) ?? getCircuitSvgOutline(circuit.id, undefined, circuit);
  return (
    <button
      type="button"
      onClick={() => onSelect(circuit)}
      aria-pressed={isSelected}
      className={`group text-left rounded-xl p-3 transition-colors cursor-pointer flex flex-col border min-h-[144px] ${
        isSelected
          ? 'bg-white/95 border-[#0284c7] ring-1 ring-[#0284c7]/40 shadow-sm'
          : 'bg-white/55 hover:bg-white/80 border-slate-900/10'
      }`}
    >
      <div className="w-full h-12 flex items-center justify-between gap-2">
        <svg viewBox="0 0 100 100" className="w-11 h-11 overflow-visible shrink-0" aria-hidden="true">
          <path
            d={outline.pathD}
            fill="none"
            stroke={isSelected ? '#0f172a' : '#475569'}
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx={outline.startX} cy={outline.startY} r="3.8" fill="#e11d48" />
        </svg>

        <div className="text-right font-mono-tabular text-[10.5px] text-[#475569] leading-tight">
          <div className="text-[#0f172a] font-semibold">{circuit.lengthKm.toFixed(2)} km</div>
          <div>↕ {circuit.elevationDeltaM} m</div>
        </div>
      </div>

      <div className="mt-2 min-w-0">
        <div className="font-display text-[13.5px] font-semibold text-[#0f172a] leading-tight truncate">
          {circuit.name}
        </div>
        <div className="text-[11px] text-[#475569] leading-tight truncate mt-0.5">
          {circuit.country} · {circuit.city}
        </div>
        <div className="text-[11px] text-[#334155] leading-snug line-clamp-2 mt-1">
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
  onPreviewLive3d,
}) => {
  const visibleCircuits = useMemo(() => getVisibleCircuits(CIRCUITS), []);
  const [region, setRegion] = useState<CircuitRegion>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('featured');

  useEffect(() => {
    if (region !== 'All' && regionOf(selectedCircuit) !== region) {
      setRegion('All');
    }
  }, [selectedCircuit, region]);

  const regions = useMemo(() => {
    const present = new Set(visibleCircuits.map(regionOf));
    const ordered: CircuitRegion[] = REGION_ORDER.filter(
      (id) => id === 'All' || present.has(id)
    );
    if (present.has('Fantasy')) ordered.push('Fantasy');
    return ordered;
  }, [visibleCircuits]);

  const filteredCircuits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = visibleCircuits.filter((c) => {
      if (region !== 'All' && regionOf(c) !== region) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.country.toLowerCase().includes(q) ||
        c.city.toLowerCase().includes(q) ||
        c.gpName.toLowerCase().includes(q)
      );
    });
    if (sortMode === 'length') {
      return [...list].sort((a, b) => b.lengthKm - a.lengthKm);
    }
    if (sortMode === 'elevation') {
      return [...list].sort((a, b) => b.elevationDeltaM - a.elevationDeltaM);
    }
    if (sortMode === 'name') {
      return [...list].sort((a, b) => a.name.localeCompare(b.name));
    }
    return list;
  }, [region, searchQuery, sortMode, visibleCircuits]);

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
    <section className="gorace-glass rounded-2xl p-3.5 sm:p-5 flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
      {/* Header Row: Search + Sort + Live 3D Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
          <label className="relative flex-1 min-w-[180px] max-w-[260px]">
            <Search className="w-3.5 h-3.5 text-[#475569] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`Search ${visibleCircuits.length} GP circuits…`}
              aria-label="Search circuits by name, city, or country"
              className="w-full min-h-[40px] pl-8 pr-3 rounded-lg bg-white/80 border border-slate-900/12 text-[12px] text-[#0f172a] placeholder:text-[#64748b]"
            />
          </label>

          <label className="inline-flex items-center gap-1.5 rounded-lg bg-white/80 border border-slate-900/12 px-2.5 min-h-[40px]">
            <ArrowUpDown className="w-3.5 h-3.5 text-[#475569] shrink-0" />
            <select
              aria-label="Sort circuits"
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              className="bg-transparent text-[12px] font-medium text-[#0f172a] cursor-pointer focus:outline-none"
            >
              <option value="featured" className="bg-white text-[#0f172a]">Sort: Calendar</option>
              <option value="length" className="bg-white text-[#0f172a]">Sort: Longest</option>
              <option value="elevation" className="bg-white text-[#0f172a]">Sort: Elevation</option>
              <option value="name" className="bg-white text-[#0f172a]">Sort: A–Z</option>
            </select>
          </label>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 min-h-[34px] rounded-lg border text-[11px] font-semibold ${badge.cls}`}
          >
            <BadgeIcon className={`w-3.5 h-3.5 ${badge.spin ? 'animate-spin' : ''}`} />
            <span>{badge.label}</span>
          </span>

          {onPreviewLive3d && (
            <button
              type="button"
              onClick={onPreviewLive3d}
              className="min-h-[40px] px-3 rounded-lg bg-white/80 hover:bg-white border border-slate-900/12 text-[#0f172a] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Eye className="w-3.5 h-3.5 text-[#0284c7]" />
              <span>Race Setup</span>
            </button>
          )}

          {trackError && (
            <button
              type="button"
              onClick={onRetryTrack}
              className="min-h-[40px] px-3 rounded-lg bg-[#e11d48] hover:bg-[#be123c] text-white text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          )}
        </div>
      </div>

      {/* Region Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 pb-3 shrink-0 border-b border-slate-900/10">
        {regions.map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => setRegion(id)}
            aria-pressed={region === id}
            className={`min-h-[36px] px-3 py-1 rounded-lg text-[12px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
              region === id
                ? 'bg-[#0f172a] text-white font-semibold'
                : 'bg-white/55 text-[#334155] hover:text-[#0f172a] hover:bg-white/85 border border-slate-900/8'
            }`}
          >
            {id}
          </button>
        ))}

        {validation && (
          <span className="ml-auto hidden sm:inline text-[11px] text-[#475569] font-mono-tabular">
            {loadedTrack?.elevationSource ?? 'DEM'} · minR {validation.minRadiusM}m
          </span>
        )}
      </div>

      {trackError && (
        <div
          role="alert"
          className="mt-3 rounded-xl bg-rose-100/90 border border-rose-400/60 px-3.5 py-2.5 text-[12px] text-rose-950 flex items-center justify-between gap-2 shrink-0"
        >
          <span>{trackError}</span>
          <button
            type="button"
            onClick={onRetryTrack}
            className="min-h-[36px] px-3 rounded-lg bg-[#e11d48] text-white font-semibold text-[11.5px] cursor-pointer shrink-0"
          >
            Retry Load
          </button>
        </div>
      )}

      {/* Scrollable Circuit Cards Grid */}
      <div className="mt-3 flex-1 min-h-0 overflow-y-auto gorace-scroll pr-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5 content-start">
        {filteredCircuits.map((circuit) => (
          <CircuitGridCard
            key={circuit.id}
            circuit={circuit}
            isSelected={circuit.id === selectedCircuit.id}
            onSelect={onSelectCircuit}
          />
        ))}
        {filteredCircuits.length === 0 && (
          <div className="col-span-full py-12 text-center text-[13px] text-[#475569]">
            No circuits match &ldquo;{searchQuery}&rdquo;.
          </div>
        )}
      </div>

      <footer className="pt-2.5 mt-2 border-t border-slate-900/10 text-[10.5px] leading-snug text-[#475569] shrink-0 flex flex-wrap items-center justify-between gap-2">
        <span>
          Outlines:{' '}
          <a
            href="https://github.com/bacinger/f1-circuits"
            target="_blank"
            rel="noreferrer"
            className="underline hover:text-[#0f172a]"
          >
            bacinger/f1-circuits
          </a>{' '}
          (MIT) · © OpenStreetMap (ODbL) · Copernicus DEM (CC BY 4.0)
        </span>
        <span className="font-mono-tabular text-[#475569]">
          {filteredCircuits.length} of {visibleCircuits.length} circuits
        </span>
      </footer>
    </section>
  );
};

import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Flag, MapPin, Radio, Sliders, Wrench } from 'lucide-react';
import { CIRCUITS } from '../data/circuits';
import { getCarEraSpec, getCarVariantSpec } from '../data/cars';
import { getVisibleCircuits } from '../domain/featureFlags';
import { loadLapRecord } from '../persistence/lapStore';
import {
  CameraMode,
  CircuitMeta,
  LiveryOption,
  RaceConfig,
  TrackData,
} from '../types/racing';
import { LaunchBar } from '../ui/LaunchBar';
import { RaceBriefPanel } from '../ui/RaceBriefPanel';
import { RaceSetupPanel } from '../ui/RaceSetupPanel';
import {
  ControllerPromptBar,
  useControllerBrand,
  useSpatialNavigation,
} from '../ui/spatialNav';
import { TrackPicker } from '../ui/TrackPicker';
import { useDeviceProfile } from '../ui/useDeviceProfile';

const LazyGarageSection = lazy(() =>
  import('./GarageSection').then((m) => ({ default: m.GarageSection }))
);

interface MenuOverlayProps {
  selectedCircuit: CircuitMeta;
  loadedTrack: TrackData | null;
  trackLoading: boolean;
  trackError: string | null;
  cameraMode: CameraMode;
  selectedLivery: LiveryOption;
  raceConfig: RaceConfig;
  tvMode: boolean;
  spatialNavEnabled?: boolean;
  dailyDateKey?: string;
  dailyActive?: boolean;
  onApplyDaily?: () => void;
  onSelectCircuit: (circuit: CircuitMeta) => void;
  onRetryTrack: () => void;
  onStartRace: () => void;
  onOpenHome: () => void;
  onOpenControls?: () => void;
  onOpenMultiplayer?: () => void;
  p2pConnected?: boolean;
  onChangeRaceConfig: (cfg: RaceConfig) => void;
  onChangeCamera: (c: CameraMode) => void;
  onChangeLivery: (l: LiveryOption) => void;
  onGarageOpenChange?: (open: boolean) => void;
}

type PaddockTab = 'setup' | 'circuits' | 'garage';

export const MenuOverlay: React.FC<MenuOverlayProps> = ({
  selectedCircuit,
  loadedTrack,
  trackLoading,
  trackError,
  cameraMode,
  selectedLivery,
  raceConfig,
  tvMode,
  spatialNavEnabled = true,
  dailyDateKey,
  dailyActive = false,
  onApplyDaily,
  onSelectCircuit,
  onRetryTrack,
  onStartRace,
  onOpenHome,
  onOpenControls,
  onOpenMultiplayer,
  p2pConnected = false,
  onChangeRaceConfig,
  onChangeCamera,
  onChangeLivery,
  onGarageOpenChange,
}) => {
  const device = useDeviceProfile();
  const isStackedCompact = device.viewportWidth < 1024 || device.isCompactHeight;
  const [activeTab, setActiveTab] = useState<PaddockTab>(isStackedCompact ? 'circuits' : 'setup');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const controllerBrand = useControllerBrand();

  useSpatialNavigation({
    containerRef,
    enabled: spatialNavEnabled,
    onBack: activeTab === 'garage' ? () => setActiveTab('setup') : onOpenHome,
  });

  useEffect(() => {
    const isOpen = activeTab === 'garage';
    onGarageOpenChange?.(isOpen);
    return () => {
      if (isOpen) onGarageOpenChange?.(false);
    };
  }, [activeTab, onGarageOpenChange]);

  const personalBestMs = useMemo(() => {
    return loadLapRecord(selectedCircuit.id).bestLapMs;
  }, [selectedCircuit.id]);

  const activeCar = useMemo(() => getCarEraSpec(raceConfig.carEra), [raceConfig.carEra]);
  const activeVariant = useMemo(
    () => getCarVariantSpec(raceConfig.carEra, raceConfig.carVariantId),
    [raceConfig.carEra, raceConfig.carVariantId]
  );

  const visibleCircuitCount = useMemo(() => getVisibleCircuits(CIRCUITS).length, []);
  const trackUnavailable = Boolean(trackError) && loadedTrack?.circuit.id !== selectedCircuit.id;

  const navTabs = [
    { id: 'setup', label: 'Race Setup', Icon: Flag },
    { id: 'circuits', label: isStackedCompact ? 'Circuits' : 'Circuit Atlas', Icon: MapPin },
    { id: 'garage', label: '3D Garage', Icon: Wrench },
  ] as const;

  return (
    <div
      ref={containerRef}
      className={`fixed inset-0 z-20 flex flex-col overflow-hidden pointer-events-auto ${
        tvMode
          ? 'p-6 md:p-10'
          : 'px-[max(10px,env(safe-area-inset-left))] pr-[max(10px,env(safe-area-inset-right))] pt-[max(10px,env(safe-area-inset-top))] pb-[max(10px,env(safe-area-inset-bottom))] sm:p-4 md:p-5'
      }`}
    >
      <div className="w-full max-w-[1560px] h-full mx-auto flex flex-col gap-3 min-h-0">
        {/* Strict 3-Zone Top Navigation Bar */}
        <header className="gorace-glass-lite rounded-2xl px-3.5 sm:px-5 py-2 flex items-center justify-between gap-4 sm:gap-8 shrink-0">
          {/* Zone 1: Clean Single-Line Wordmark */}
          <button
            type="button"
            onClick={onOpenHome}
            aria-label="Return to Home Showcase"
            className="min-h-[40px] px-1 font-display text-[20px] sm:text-[22px] font-semibold tracking-[-0.03em] text-[#0f172a] hover:text-[#0284c7] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            jack race
          </button>

          {/* Zone 2: Concise Segmented Navigation */}
          <nav
            aria-label="Paddock sections"
            className="flex items-center gap-1 p-1 rounded-xl bg-slate-900/[0.08] border border-slate-900/12 overflow-x-auto no-scrollbar"
          >
            {navTabs.map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setActiveTab(id)}
                  className={`min-h-[40px] px-3 sm:px-4 py-1.5 rounded-lg text-[12px] sm:text-[12.5px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#0f172a] text-white font-semibold shadow-xs'
                      : 'text-[#334155] hover:text-[#0f172a] hover:bg-white/60'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Utility Action */}
          <div className="flex items-center gap-3 shrink-0">
            {(controllerBrand !== 'keyboard' || tvMode) && (
              <div className="hidden xl:flex">
                <ControllerPromptBar brand={controllerBrand} />
              </div>
            )}
            {onOpenMultiplayer && (
              <button
                type="button"
                onClick={onOpenMultiplayer}
                className={`min-h-[40px] px-3 rounded-lg border text-[12px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  p2pConnected
                    ? 'bg-emerald-500/20 border-emerald-600/40 text-emerald-900 hover:bg-emerald-500/30'
                    : 'bg-white/75 hover:bg-white border-slate-900/12 text-[#0f172a]'
                }`}
              >
                <Radio className="w-3.5 h-3.5 text-[#0284c7]" />
                <span className="hidden md:inline">{p2pConnected ? 'P2P Live' : 'P2P Room'}</span>
              </button>
            )}
            {onOpenControls ? (
              <button
                type="button"
                onClick={onOpenControls}
                className="min-h-[40px] px-3.5 rounded-lg bg-white/75 hover:bg-white border border-slate-900/12 text-[#0f172a] text-[12px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Sliders className="w-3.5 h-3.5 text-[#0284c7]" />
                <span className="hidden sm:inline">Controls &amp; Setup</span>
                <span className="sm:hidden">Controls</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenHome}
                className="min-h-[40px] px-3.5 rounded-lg bg-white/75 hover:bg-white border border-slate-900/12 text-[#0f172a] text-[12px] font-medium cursor-pointer whitespace-nowrap shrink-0"
              >
                Showcase
              </button>
            )}
          </div>
        </header>

        {/* Main Workspace */}
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {activeTab === 'setup' && (
            <section className="gorace-glass rounded-2xl w-full h-full p-3.5 sm:p-5 flex flex-col gap-3.5 min-h-0 overflow-y-auto gorace-scroll">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-slate-900/10 shrink-0">
                <div>
                  <div className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#475569]">
                    Race Setup · {visibleCircuitCount} Grand Prix Circuits Ready
                  </div>
                  <h1 className="font-display text-[18px] sm:text-[21px] font-semibold tracking-[-0.02em] text-[#0f172a]">
                    {activeCar.name} · #{activeVariant.number} ({activeVariant.name})
                  </h1>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveTab('circuits')}
                    className="min-h-[38px] px-3 rounded-lg bg-white/75 hover:bg-white border border-slate-900/12 text-[#0f172a] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <MapPin className="w-3.5 h-3.5 text-[#0284c7]" />
                    <span>All {visibleCircuitCount} Circuits</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('garage')}
                    className="min-h-[38px] px-3 rounded-lg bg-white/75 hover:bg-white border border-slate-900/12 text-[#0f172a] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Wrench className="w-3.5 h-3.5 text-[#e11d48]" />
                    <span>Inspect 3D</span>
                  </button>
                </div>
              </div>

              <RaceBriefPanel
                selectedCircuit={selectedCircuit}
                loadedTrack={loadedTrack}
                personalBestMs={personalBestMs}
                weather={raceConfig.weather}
                onSwitchCircuit={() => setActiveTab('circuits')}
              />

              <RaceSetupPanel
                raceConfig={raceConfig}
                cameraMode={cameraMode}
                selectedLivery={selectedLivery}
                dailyDateKey={dailyDateKey}
                dailyActive={dailyActive}
                onApplyDaily={onApplyDaily}
                onChangeRaceConfig={onChangeRaceConfig}
                onChangeCamera={onChangeCamera}
                onChangeLivery={onChangeLivery}
                onOpenGarage={() => setActiveTab('garage')}
              />
            </section>
          )}

          {activeTab === 'circuits' && (
            <div className="w-full h-full flex flex-col min-h-0">
              <TrackPicker
                selectedCircuit={selectedCircuit}
                loadedTrack={loadedTrack}
                trackLoading={trackLoading}
                trackError={trackError}
                onSelectCircuit={(c) => {
                  onSelectCircuit(c);
                }}
                onRetryTrack={onRetryTrack}
                onPreviewLive3d={!isStackedCompact ? () => setActiveTab('setup') : undefined}
              />
            </div>
          )}

          {activeTab === 'garage' && (
            <div className="w-full h-full flex min-h-0 overflow-hidden">
              <Suspense
                fallback={
                  <div className="gorace-glass rounded-2xl p-8 w-full flex items-center justify-center text-sm text-[#334155]">
                    Loading 3D Repair Garage…
                  </div>
                }
              >
                <LazyGarageSection
                  selectedEra={raceConfig.carEra}
                  selectedVariantId={raceConfig.carVariantId}
                  selectedLivery={selectedLivery}
                  onSelectEraAndCar={(carEra, variant, livery) => {
                    onChangeRaceConfig({
                      ...raceConfig,
                      carEra,
                      carVariantId: variant.id,
                    });
                    onChangeLivery(livery);
                  }}
                />
              </Suspense>
            </div>
          )}
        </div>

        {/* Always Pinned Sticky Pre-Grid Launch Bar */}
        <LaunchBar
          selectedCircuit={selectedCircuit}
          raceConfig={raceConfig}
          trackLoading={trackLoading}
          trackUnavailable={trackUnavailable}
          onStartRace={onStartRace}
        />
      </div>
    </div>
  );
};

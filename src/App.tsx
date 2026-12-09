import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { AppShell } from './app/AppShell';
import { buildQuickRacePreset, saveOnboardingState } from './app/onboardingStore';
import { HomePage } from './components/HomePage';
import { MenuOverlay } from './components/MenuOverlay';
import { RacingHud } from './components/RacingHud';
import { CIRCUITS, LIVERIES } from './data/circuits';
import { RaceEngine } from './engine/RaceEngine';
import { hydrateLapStoreFromIndexedDb } from './persistence/lapStore';
import {
  loadRaceConfig,
  loadSettings,
  saveRaceConfig,
  saveSettings,
} from './persistence/settingsStore';
import {
  CameraMode,
  CircuitMeta,
  GamePhase,
  GameSettings,
  HudTelemetry,
  LiveryOption,
  RaceConfig,
  RaceResultsSummary,
  SteeringSensitivity,
  TrackData,
} from './types/racing';

const LazySettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);
const LazyRaceResultsModal = lazy(() =>
  import('./components/RaceResultsModal').then((m) => ({ default: m.RaceResultsModal }))
);

const INITIAL_MONZA = CIRCUITS.find((c) => c.id === 'it-1922') ?? CIRCUITS[0];

const INITIAL_TELEMETRY: HudTelemetry = {
  speedKmh: 0,
  topSpeedKmh: 0,
  gear: 0,
  rpmRatio: 0.2,
  lapNumber: 0,
  totalLaps: 3,
  isOutLap: true,
  currentLapMs: 0,
  lastLapMs: null,
  bestLapMs: null,
  lapDeltaMs: null,
  lapInvalid: false,
  sectors: [
    { timeMs: null, delta: 'neutral' },
    { timeMs: null, delta: 'neutral' },
    { timeMs: null, delta: 'neutral' },
  ],
  progressT: 0,
  ghostProgressT: null,
  currentElevationM: 0,
  currentGradePct: 0,
  offTrack: false,
  paused: false,
  ghostEnabled: false,
  muted: false,
  hudHidden: false,
  raceMode: 'grandprix',
  carEra: '2026',
  startLightsCount: -1,
  raceStarted: true,
  reactionTimeMs: null,
  jumpStart: false,
  playerPosition: 1,
  totalCars: 11,
  standings: [],
  ersEnergy: 100,
  ersActive: false,
  ersAllowed: true,
  ersLabel: 'ERS',
  drsAvailable: false,
  drsOpen: false,
  drsAllowed: true,
  tireCompound: 'Soft',
  tireWear: 100,
  pitting: false,
  pitLimiterActive: false,
  pitSpeedKmh: 80,
  pitTimerSec: 0,
  pitStopCount: 0,
  overtakesCount: 0,
  canPitHere: false,
  steerVisualDeg: 0,
  gamepadConnected: false,
  flagState: 'GREEN',
  blueFlagWarning: false,
  trackLimitWarnings: 0,
  penaltySeconds: 0,
  damagePct: 0,
  punctureRisk: false,
  performanceMode: false,
  trackStatus: 'ready',
  criticalAlert: null,
  lapEventSeq: 0,
  lapEventKind: null,
  lapEventTitle: null,
  lapEventSub: null,
  liveTelemetry: {
    tireTempC: 86,
    tirePeakWindowPct: 92,
    dirtyAirLossPct: 0,
    slipstreamGainKmh: 0,
    trackRubberPct: 8,
    grooveGripBonusPct: 0.4,
    surfaceDrynessPct: 100,
  },
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RaceEngine | null>(null);

  const [phase, setPhase] = useState<GamePhase>('home');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [controlsModalOpen, setControlsModalOpen] = useState(false);
  const [quickRaceBusy, setQuickRaceBusy] = useState(false);
  const [selectedCircuit, setSelectedCircuit] = useState<CircuitMeta>(INITIAL_MONZA);
  const [loadedTrack, setLoadedTrack] = useState<TrackData | null>(null);
  const [trackLoading, setTrackLoading] = useState(true);
  const [trackError, setTrackError] = useState<string | null>(null);
  const [steeringSensitivity, setSteeringSensitivity] = useState<SteeringSensitivity>(3);
  const [cameraMode, setCameraMode] = useState<CameraMode>('Chase');
  const [selectedLivery, setSelectedLivery] = useState<LiveryOption>(LIVERIES[0]);
  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());
  const [raceConfig, setRaceConfig] = useState<RaceConfig>(() => loadRaceConfig());
  const [telemetry, setTelemetry] = useState<HudTelemetry>(INITIAL_TELEMETRY);
  const [finishData, setFinishData] = useState<RaceResultsSummary | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [isPortrait, setIsPortrait] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < window.innerHeight : false
  );

  useEffect(() => {
    void hydrateLapStoreFromIndexedDb();
  }, []);

  useEffect(() => {
    const updateOrientation = () => {
      const w = window.visualViewport?.width ?? window.innerWidth;
      const h = window.visualViewport?.height ?? window.innerHeight;
      setIsPortrait(w < h);
    };
    updateOrientation();
    window.addEventListener('resize', updateOrientation);
    window.addEventListener('orientationchange', updateOrientation);
    window.visualViewport?.addEventListener('resize', updateOrientation);
    return () => {
      window.removeEventListener('resize', updateOrientation);
      window.removeEventListener('orientationchange', updateOrientation);
      window.visualViewport?.removeEventListener('resize', updateOrientation);
    };
  }, []);

  useEffect(() => {
    if (phase === 'racing' && isPortrait && engineRef.current) {
      engineRef.current.setPaused(true);
    }
  }, [phase, isPortrait]);

  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const initialSettings = loadSettings();
    const initialRaceCfg = loadRaceConfig();

    const engine = new RaceEngine(mount, {
      onTelemetry: (t) => setTelemetry(t),
      onTrackLoaded: (track) => {
        setLoadedTrack(track);
        setTrackLoading(false);
        setTrackError(null);
      },
      onTrackLoadState: (loading, error) => {
        setTrackLoading(loading);
        setTrackError(error);
      },
      onRaceFinished: (summary) => {
        setFinishData(summary);
        saveOnboardingState({ hasCompletedSession: true });
        setPhase('results');
      },
      onSettingsSync: (patch) => {
        if (patch.cameraMode !== undefined) setCameraMode(patch.cameraMode);
        if (patch.steeringSensitivity !== undefined) {
          setSteeringSensitivity(patch.steeringSensitivity);
        }
        if (patch.phase !== undefined) setPhase(patch.phase);
        if (patch.paused !== undefined) setSettingsOpen(patch.paused);
      },
      onContextLost: (lost) => setContextLost(lost),
    });

    engine.applySettings(initialSettings);
    engine.applyRaceConfig(initialRaceCfg);
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleSelectCircuit = useCallback((circuit: CircuitMeta) => {
    setSelectedCircuit(circuit);
    setTrackLoading(true);
    setTrackError(null);
    void engineRef.current?.selectCircuit(circuit);
  }, []);

  const handleRetryTrack = useCallback(() => {
    setTrackLoading(true);
    setTrackError(null);
    void engineRef.current?.retryCurrentCircuit();
  }, []);

  const requestLandscapeLock = useCallback(() => {
    try {
      const ori = window.screen?.orientation as
        | (ScreenOrientation & { lock?: (orientation: string) => Promise<void> })
        | undefined;
      void ori?.lock?.('landscape')?.catch(() => {});
    } catch {
      // Orientation lock is best-effort in browsers/iframes
    }
  }, []);

  const handleStartRace = useCallback(() => {
    requestLandscapeLock();
    setFinishData(null);
    setSettingsOpen(false);
    setControlsModalOpen(false);
    saveOnboardingState({ lastPlayedCircuitId: selectedCircuit.id });
    engineRef.current?.startRace();
  }, [requestLandscapeLock, selectedCircuit.id]);

  const handleQuickRace = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine || quickRaceBusy) return;
    requestLandscapeLock();
    setQuickRaceBusy(true);
    try {
      const preset = buildQuickRacePreset(settings);
      const nextSettings: GameSettings = {
        ...settings,
        ...preset.settingsPatch,
      };
      setSelectedCircuit(preset.circuit);
      setSelectedLivery(preset.livery);
      setRaceConfig(preset.raceConfig);
      setSettings(nextSettings);
      saveRaceConfig(preset.raceConfig);
      saveSettings(nextSettings);
      saveOnboardingState({
        hasLaunchedQuickRace: true,
        lastPlayedCircuitId: preset.circuit.id,
      });

      engine.setLivery(preset.livery);
      engine.applySettings(nextSettings);
      engine.applyRaceConfig(preset.raceConfig);

      if (engine.getCurrentCircuitId() !== preset.circuit.id || !loadedTrack) {
        await engine.selectCircuit(preset.circuit);
      }

      setFinishData(null);
      setSettingsOpen(false);
      setControlsModalOpen(false);
      engine.startRace();
    } finally {
      setQuickRaceBusy(false);
    }
  }, [loadedTrack, quickRaceBusy, requestLandscapeLock, settings]);

  const handleOpenMenu = useCallback(() => {
    setFinishData(null);
    setSettingsOpen(false);
    setControlsModalOpen(false);
    engineRef.current?.openMenu();
  }, []);

  const handleOpenHome = useCallback(() => {
    setFinishData(null);
    setSettingsOpen(false);
    setControlsModalOpen(false);
    engineRef.current?.openHome();
  }, []);

  const handleUpdateSettings = useCallback((next: GameSettings) => {
    setSettings(next);
    saveSettings(next);
    engineRef.current?.applySettings(next);
  }, []);

  const handleChangeRaceConfig = useCallback((cfg: RaceConfig) => {
    setRaceConfig(cfg);
    saveRaceConfig(cfg);
    engineRef.current?.applyRaceConfig(cfg);
  }, []);

  const handleApplyImportedBundle = useCallback((nextSettings: GameSettings, nextRaceCfg: RaceConfig) => {
    setSettings(nextSettings);
    setRaceConfig(nextRaceCfg);
    saveSettings(nextSettings);
    saveRaceConfig(nextRaceCfg);
    engineRef.current?.applySettings(nextSettings);
    engineRef.current?.applyRaceConfig(nextRaceCfg);
  }, []);

  const handleChangeSteering = useCallback((s: SteeringSensitivity) => {
    setSteeringSensitivity(s);
    engineRef.current?.setSteeringSensitivity(s);
  }, []);

  const handleChangeCamera = useCallback((c: CameraMode) => {
    setCameraMode(c);
    engineRef.current?.setCameraMode(c);
  }, []);

  const handleCycleCamera = useCallback(() => {
    const order: CameraMode[] = ['Chase', 'T-Cam', 'Cockpit', 'Hood'];
    const next = order[(order.indexOf(cameraMode) + 1) % order.length];
    handleChangeCamera(next);
  }, [cameraMode, handleChangeCamera]);

  const handleChangeLivery = useCallback((l: LiveryOption) => {
    setSelectedLivery(l);
    engineRef.current?.setLivery(l);
  }, []);

  const handlePitStop = useCallback(() => {
    engineRef.current?.triggerPitStop();
  }, []);

  const handleToggleMute = useCallback(() => {
    engineRef.current?.toggleMute();
  }, []);

  const handleRestoreHud = useCallback(() => {
    engineRef.current?.setHudHidden(false);
  }, []);

  const handleTogglePause = useCallback(() => {
    engineRef.current?.togglePause();
  }, []);

  const handleContinueRace = useCallback(() => {
    setSettingsOpen(false);
    engineRef.current?.setPaused(false);
  }, []);

  const handleRestartRace = useCallback(() => {
    setSettingsOpen(false);
    engineRef.current?.setPaused(false);
    engineRef.current?.resetCar();
  }, []);

  const handleTouchInput = useCallback(
    (patch: {
      throttle?: boolean;
      brake?: boolean;
      steerLeft?: boolean;
      steerRight?: boolean;
      ersBoost?: boolean;
      drsToggle?: boolean;
    }) => {
      engineRef.current?.setTouchInput(patch);
    },
    []
  );

  const handleAnalogInput = useCallback(
    (patch: {
      active?: boolean;
      steer?: number;
      throttle?: number;
      brake?: number;
      ersBoost?: boolean;
      drsToggle?: boolean;
    }) => {
      engineRef.current?.setAnalogInput(patch);
    },
    []
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Enter' && phase === 'menu' && !settingsOpen && !controlsModalOpen) {
        if (document.activeElement?.tagName === 'BUTTON') return;
        if (trackLoading || trackError) return;
        e.preventDefault();
        handleStartRace();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, settingsOpen, controlsModalOpen, trackLoading, trackError, handleStartRace]);

  const replayRec = engineRef.current?.getReplayRecorder();

  return (
    <AppShell
      reducedMotion={settings.reducedMotion}
      highContrastHud={settings.highContrastHud}
      isPortrait={isPortrait}
      contextLost={contextLost}
      onRetryContext={() => window.location.reload()}
    >
      {/* Isolated WebGL Canvas Mount */}
      <div ref={canvasMountRef} className="absolute inset-0 w-full h-full" />

      {/* Introductory Home Showcase Page */}
      {phase === 'home' && (
        <HomePage
          onQuickRace={() => void handleQuickRace()}
          onEnterPaddock={handleOpenMenu}
          onOpenControls={() => setControlsModalOpen(true)}
          onOrbitDrag={(dx) => engineRef.current?.nudgeHomeOrbit(-dx * 0.008)}
          quickRaceBusy={quickRaceBusy}
        />
      )}

      {/* Paddock Overlay */}
      {phase === 'menu' && (
        <MenuOverlay
          selectedCircuit={selectedCircuit}
          loadedTrack={loadedTrack}
          trackLoading={trackLoading}
          trackError={trackError}
          cameraMode={cameraMode}
          selectedLivery={selectedLivery}
          raceConfig={raceConfig}
          tvMode={settings.tvMode}
          onSelectCircuit={handleSelectCircuit}
          onRetryTrack={handleRetryTrack}
          onStartRace={handleStartRace}
          onOpenHome={handleOpenHome}
          onChangeRaceConfig={handleChangeRaceConfig}
          onChangeCamera={handleChangeCamera}
          onChangeLivery={handleChangeLivery}
        />
      )}

      {/* In-Game Racing HUD */}
      {phase === 'racing' && (
        <RacingHud
          circuit={selectedCircuit}
          loadedTrack={loadedTrack}
          telemetry={telemetry}
          livery={selectedLivery}
          cameraMode={cameraMode}
          weather={raceConfig.weather}
          settings={settings}
          onTogglePause={handleTogglePause}
          onCycleCamera={handleCycleCamera}
          onToggleMute={handleToggleMute}
          onRestoreHud={handleRestoreHud}
          onPitStop={handlePitStop}
          onTouchInput={handleTouchInput}
          onAnalogInput={handleAnalogInput}
        />
      )}

      {/* Lazy-Loaded Race Results / Replay Scrubber Modal */}
      {phase === 'results' && finishData && (
        <Suspense fallback={null}>
          <LazyRaceResultsModal
            circuit={selectedCircuit}
            loadedTrack={loadedTrack}
            mode={raceConfig.mode}
            carEra={raceConfig.carEra}
            summary={finishData}
            bestLapMs={telemetry.bestLapMs}
            replayFrames={replayRec?.frames}
            replayIncidents={replayRec?.incidents}
            replayBookmarks={replayRec?.bookmarks}
            replayMetadata={replayRec?.metadata}
            onRaceAgain={handleStartRace}
            onBackToPaddock={handleOpenMenu}
          />
        </Suspense>
      )}

      {/* Lazy-Loaded Pause / Controls Modal (accessible in Race OR from Home Controls button) */}
      {((phase === 'racing' && settingsOpen) || (phase === 'home' && controlsModalOpen)) && (
        <Suspense fallback={null}>
          <LazySettingsModal
            settings={settings}
            circuit={selectedCircuit}
            raceConfig={raceConfig}
            cameraMode={cameraMode}
            steeringSensitivity={steeringSensitivity}
            inRace={phase === 'racing'}
            performanceMode={telemetry.performanceMode}
            onUpdateSettings={handleUpdateSettings}
            onApplyImportedBundle={handleApplyImportedBundle}
            onChangeCamera={handleChangeCamera}
            onChangeSteering={handleChangeSteering}
            onRestartRace={handleRestartRace}
            onBackToPaddock={handleOpenMenu}
            onContinue={() => {
              if (phase === 'racing') {
                handleContinueRace();
              } else {
                setControlsModalOpen(false);
              }
            }}
          />
        </Suspense>
      )}
    </AppShell>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { HomePage } from './components/HomePage';
import { MenuOverlay } from './components/MenuOverlay';
import { RaceResultsModal } from './components/RaceResultsModal';
import { RacingHud } from './components/RacingHud';
import { SettingsModal } from './components/SettingsModal';
import { CIRCUITS, LIVERIES } from './data/circuits';
import { RaceEngine } from './engine/RaceEngine';
import {
  loadRaceConfig,
  loadSettings,
  saveRaceConfig,
  saveSettings,
} from './services/settingsStorage';
import {
  CameraMode,
  CircuitMeta,
  DriverStanding,
  GamePhase,
  GameSettings,
  HudTelemetry,
  LiveryOption,
  RaceConfig,
  SteeringSensitivity,
  TimePreset,
  TrackData,
} from './types/racing';

const INITIAL_MONZA = CIRCUITS.find((c) => c.id === 'it-1922') ?? CIRCUITS[0];

const INITIAL_TELEMETRY: HudTelemetry = {
  speedKmh: 0,
  gear: 0,
  rpmRatio: 0.2,
  lapNumber: 0,
  totalLaps: 5,
  isOutLap: true,
  currentLapMs: 0,
  lastLapMs: null,
  bestLapMs: null,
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
  autopilot: true,
  ghostEnabled: true,
  muted: false,
  hudHidden: false,
  raceMode: 'grandprix',
  carEra: '2026',
  startLightsCount: -1,
  raceStarted: true,
  playerPosition: 1,
  totalCars: 11,
  standings: [],
  ersEnergy: 100,
  ersActive: false,
  drsAvailable: false,
  drsOpen: false,
  tireCompound: 'Soft',
  tireWear: 100,
  pitting: false,
  pitTimerSec: 0,
  canPitHere: false,
  steerVisualDeg: 0,
  gamepadConnected: false,
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RaceEngine | null>(null);

  const [phase, setPhase] = useState<GamePhase>('home');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [selectedCircuit, setSelectedCircuit] = useState<CircuitMeta>(INITIAL_MONZA);
  const [loadedTrack, setLoadedTrack] = useState<TrackData | null>(null);
  const [steeringSensitivity, setSteeringSensitivity] = useState<SteeringSensitivity>(3);
  const [timePreset, setTimePreset] = useState<TimePreset>('Auto');
  const [cameraMode, setCameraMode] = useState<CameraMode>('Chase');
  const [selectedLivery, setSelectedLivery] = useState<LiveryOption>(LIVERIES[0]);
  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());
  const [raceConfig, setRaceConfig] = useState<RaceConfig>(() => loadRaceConfig());
  const [telemetry, setTelemetry] = useState<HudTelemetry>(INITIAL_TELEMETRY);
  const [finishData, setFinishData] = useState<{
    standings: DriverStanding[];
    lapTimeMs: number | null;
  } | null>(null);
  const [contextLost, setContextLost] = useState(false);

  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const initialSettings = loadSettings();
    const initialRaceCfg = loadRaceConfig();

    const engine = new RaceEngine(mount, {
      onTelemetry: (t) => setTelemetry(t),
      onTrackLoaded: (track) => setLoadedTrack(track),
      onRaceFinished: (standings, lapTimeMs) => {
        setFinishData({ standings, lapTimeMs });
        setPhase('results');
      },
      onSettingsSync: (patch) => {
        if (patch.cameraMode !== undefined) setCameraMode(patch.cameraMode);
        if (patch.timePreset !== undefined) setTimePreset(patch.timePreset);
        if (patch.steeringSensitivity !== undefined) {
          setSteeringSensitivity(patch.steeringSensitivity);
        }
        if (patch.phase !== undefined) setPhase(patch.phase);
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
    void engineRef.current?.selectCircuit(circuit);
  }, []);

  const handleStartRace = useCallback(() => {
    setFinishData(null);
    setSettingsOpen(false);
    engineRef.current?.startRace();
  }, []);

  const handleOpenMenu = useCallback(() => {
    setFinishData(null);
    setSettingsOpen(false);
    engineRef.current?.openMenu();
  }, []);

  const handleOpenHome = useCallback(() => {
    setFinishData(null);
    setSettingsOpen(false);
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

  const handleChangeSteering = useCallback((s: SteeringSensitivity) => {
    setSteeringSensitivity(s);
    engineRef.current?.setSteeringSensitivity(s);
  }, []);

  const handleChangeTime = useCallback((t: TimePreset) => {
    setTimePreset(t);
    engineRef.current?.setTimePreset(t);
  }, []);

  const handleChangeCamera = useCallback((c: CameraMode) => {
    setCameraMode(c);
    engineRef.current?.setCameraMode(c);
  }, []);

  const handleCycleCamera = useCallback(() => {
    const order: CameraMode[] = ['Chase', 'T-cam', 'Cockpit', 'Hood', 'TV Pod', 'Top', 'Map'];
    const next = order[(order.indexOf(cameraMode) + 1) % order.length];
    handleChangeCamera(next);
  }, [cameraMode, handleChangeCamera]);

  const handleCycleTime = useCallback(() => {
    const order: TimePreset[] = ['Auto', 'Dawn', 'Day', 'Dusk', 'Night'];
    const next = order[(order.indexOf(timePreset) + 1) % order.length];
    handleChangeTime(next);
  }, [timePreset, handleChangeTime]);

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

  const handleToggleAutopilot = useCallback(() => {
    engineRef.current?.toggleAutopilot();
  }, []);

  const handleToggleGhost = useCallback(() => {
    engineRef.current?.toggleGhost();
  }, []);

  const handleResetCar = useCallback(() => {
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

  // Enter key starts race from Menu
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Enter' && phase === 'menu' && !settingsOpen) {
        if (document.activeElement?.tagName === 'BUTTON') return;
        e.preventDefault();
        handleStartRace();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, settingsOpen, handleStartRace]);

  return (
    <main className="relative w-screen h-dvh overflow-hidden bg-[#c8d6e2]">
      {/* Isolated WebGL Canvas Mount */}
      <div ref={canvasMountRef} className="absolute inset-0 w-full h-full" />

      {/* Graceful WebGL context fallback */}
      {contextLost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#d8dde1]/95 text-[#1a1d20] p-6">
          <div className="max-w-md text-center">
            <h2 className="text-2xl font-light">WebGL Context Paused</h2>
            <p className="mt-2 text-sm text-[#555b62]">
              Graphics context was interrupted by the browser. Waiting for restoration or refresh to resume.
            </p>
          </div>
        </div>
      )}

      {/* Introductory Home Showcase Page */}
      {phase === 'home' && (
        <HomePage
          onEnterPaddock={handleOpenMenu}
          onOrbitDrag={(dx) => engineRef.current?.nudgeHomeOrbit(-dx * 0.008)}
        />
      )}

      {/* Paddock Overlay */}
      {phase === 'menu' && (
        <MenuOverlay
          selectedCircuit={selectedCircuit}
          loadedTrack={loadedTrack}
          steeringSensitivity={steeringSensitivity}
          timePreset={timePreset}
          cameraMode={cameraMode}
          selectedLivery={selectedLivery}
          raceConfig={raceConfig}
          tvMode={settings.tvMode}
          onSelectCircuit={handleSelectCircuit}
          onStartRace={handleStartRace}
          onOpenHome={handleOpenHome}
          onChangeRaceConfig={handleChangeRaceConfig}
          onChangeSteering={handleChangeSteering}
          onChangeTime={handleChangeTime}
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
          timePreset={timePreset}
          settings={settings}
          onOpenMenu={handleOpenMenu}
          onOpenSettings={() => setSettingsOpen(true)}
          onCycleCamera={handleCycleCamera}
          onCycleTime={handleCycleTime}
          onToggleMute={handleToggleMute}
          onToggleAutopilot={handleToggleAutopilot}
          onToggleGhost={handleToggleGhost}
          onResetCar={handleResetCar}
          onPitStop={handlePitStop}
          onTouchInput={handleTouchInput}
          onAnalogInput={handleAnalogInput}
        />
      )}

      {/* Race Results / Checkered Flag Modal */}
      {phase === 'results' && finishData && (
        <RaceResultsModal
          circuit={selectedCircuit}
          mode={raceConfig.mode}
          standings={finishData.standings}
          lastLapMs={finishData.lapTimeMs}
          bestLapMs={telemetry.bestLapMs}
          onRaceAgain={() => {
            if (raceConfig.mode === 'qualifying') {
              const nextCfg: RaceConfig = { ...raceConfig, mode: 'grandprix' };
              handleChangeRaceConfig(nextCfg);
            }
            handleStartRace();
          }}
          onBackToPaddock={handleOpenMenu}
        />
      )}

      {/* Game Settings Modal (Accessible Exclusively in the Race Area) */}
      {phase === 'racing' && settingsOpen && (
        <SettingsModal
          settings={settings}
          cameraMode={cameraMode}
          steeringSensitivity={steeringSensitivity}
          onUpdateSettings={handleUpdateSettings}
          onChangeCamera={handleChangeCamera}
          onChangeSteering={handleChangeSteering}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </main>
  );
}

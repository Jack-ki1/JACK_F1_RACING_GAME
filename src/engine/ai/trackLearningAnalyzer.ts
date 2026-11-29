import {
  AiRecommendationItem,
  AiTuningCapabilities,
  CarTuningSetup,
  CircuitMeta,
  RaceConfig,
  TireCompound,
  TrackAiAnalysisReport,
  TrackData,
  TrackLearnedTelemetry,
} from '../../types/racing';

const STORAGE_KEY = 'jackrace_ai_track_learn_v1';
let memoryCache: Record<string, TrackLearnedTelemetry> | null = null;
let idleSaveHandle: number | null = null;
let pendingSaveEntry: TrackLearnedTelemetry | null = null;

function createEmptyTelemetry(circuitId: string): TrackLearnedTelemetry {
  return {
    circuitId,
    racesCompleted: 0,
    aiDrivenMeters: 0,
    humanDrivenMeters: 0,
    aiLapsCompleted: 0,
    peakSpeedKmh: 0,
    avgSpeedKmh: 0,
    maxTireTempC: 86,
    minCornerSpeedKmh: 340,
    slipSpikes: 0,
    lockupEvents: 0,
    curbStrikes: 0,
    dirtyAirSamples: 0,
    maxWakeLossPct: 0,
    maxTowGainKmh: 0,
    peakRubberPct: 8,
    lastRaceBestLapMs: null,
    lastRaceFinishPos: null,
    lastRaceTireLeftPct: null,
    lastRaceOvertakes: 0,
    lastRaceSkillScore: null,
    lastRacePeakSpeedKmh: 0,
    lastRaceMaxTireTempC: 86,
    lastRaceLockups: 0,
    lastRaceSlipSpikes: 0,
    lastRaceCurbStrikes: 0,
    lastRaceMaxWakeLossPct: 0,
    lastRaceUpdatedAt: null,
    lastUpdatedAt: Date.now(),
  };
}

function getAllCache(): Record<string, TrackLearnedTelemetry> {
  if (memoryCache) return memoryCache;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    memoryCache = raw ? (JSON.parse(raw) as Record<string, TrackLearnedTelemetry>) : {};
  } catch {
    memoryCache = {};
  }
  return memoryCache;
}

export function loadTrackLearnedTelemetry(circuitId: string): TrackLearnedTelemetry {
  const all = getAllCache();
  return all[circuitId]
    ? { ...createEmptyTelemetry(circuitId), ...all[circuitId] }
    : createEmptyTelemetry(circuitId);
}

export function saveTrackLearnedTelemetry(entry: TrackLearnedTelemetry): void {
  try {
    const all = getAllCache();
    all[entry.circuitId] = { ...entry, lastUpdatedAt: Date.now() };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // ignore quota errors
  }
}

function scheduleIdleTelemetryPersist(entry: TrackLearnedTelemetry): void {
  const all = getAllCache();
  all[entry.circuitId] = { ...entry, lastUpdatedAt: Date.now() };
  pendingSaveEntry = all[entry.circuitId];
  if (idleSaveHandle !== null || typeof window === 'undefined') return;

  const commit = () => {
    idleSaveHandle = null;
    if (!pendingSaveEntry) return;
    const toWrite = pendingSaveEntry;
    pendingSaveEntry = null;
    try {
      const map = getAllCache();
      map[toWrite.circuitId] = toWrite;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
    } catch {
      // ignore quota errors
    }
  };

  if (typeof window.requestIdleCallback === 'function') {
    idleSaveHandle = window.requestIdleCallback(commit, { timeout: 1500 });
  } else {
    idleSaveHandle = window.setTimeout(commit, 32);
  }
}

export class TrackLearningAnalyzer {
  private current: TrackLearnedTelemetry = createEmptyTelemetry('it-1922');
  private speedSamples = 0;
  private speedSumKmh = 0;
  private flushAccum = 0;

  // Per-race transient accumulators so every race produces a fresh telemetry delta
  private racePeakSpeedKmh = 0;
  private raceMaxTireTempC = 86;
  private raceLockups = 0;
  private raceSlipSpikes = 0;
  private raceCurbStrikes = 0;
  private raceMaxWakeLossPct = 0;
  private raceDistanceMeters = 0;

  public startCircuit(circuitId: string): void {
    this.current = loadTrackLearnedTelemetry(circuitId);
    this.speedSamples = this.current.avgSpeedKmh > 0 ? 30 : 0;
    this.speedSumKmh = this.current.avgSpeedKmh * this.speedSamples;
    this.flushAccum = 0;

    this.racePeakSpeedKmh = 0;
    this.raceMaxTireTempC = 86;
    this.raceLockups = 0;
    this.raceSlipSpikes = 0;
    this.raceCurbStrikes = 0;
    this.raceMaxWakeLossPct = 0;
    this.raceDistanceMeters = 0;
  }

  public recordStep(opts: {
    aiDriving: boolean;
    stepMeters: number;
    speedKmh: number;
    tireTempC: number;
    slipAmount: number;
    brakingHard: boolean;
    onCurb: boolean;
    inCorner: boolean;
    dirtyAirLossPct: number;
    slipstreamGainKmh: number;
    trackRubberPct: number;
    dt: number;
  }): void {
    const stepM = Math.max(0, opts.stepMeters);
    this.raceDistanceMeters += stepM;

    if (opts.aiDriving) {
      this.current.aiDrivenMeters += stepM;
    } else {
      this.current.humanDrivenMeters += stepM;
    }

    if (opts.speedKmh > this.current.peakSpeedKmh) {
      this.current.peakSpeedKmh = Math.round(opts.speedKmh);
    }
    if (opts.speedKmh > this.racePeakSpeedKmh) {
      this.racePeakSpeedKmh = Math.round(opts.speedKmh);
    }

    if (opts.inCorner && opts.speedKmh > 32 && opts.speedKmh < this.current.minCornerSpeedKmh) {
      this.current.minCornerSpeedKmh = Math.round(opts.speedKmh);
    }
    if (opts.tireTempC > this.current.maxTireTempC) {
      this.current.maxTireTempC = Math.round(opts.tireTempC);
    }
    if (opts.tireTempC > this.raceMaxTireTempC) {
      this.raceMaxTireTempC = Math.round(opts.tireTempC);
    }

    if (opts.slipAmount > 0.45) {
      this.current.slipSpikes += opts.dt;
      this.raceSlipSpikes += opts.dt;
    }
    if (opts.brakingHard && opts.slipAmount > 0.32) {
      this.current.lockupEvents += opts.dt;
      this.raceLockups += opts.dt;
    }
    if (opts.onCurb && opts.speedKmh > 120) {
      this.current.curbStrikes += opts.dt;
      this.raceCurbStrikes += opts.dt;
    }
    if (opts.dirtyAirLossPct > 4) {
      this.current.dirtyAirSamples += 1;
    }
    if (opts.dirtyAirLossPct > this.current.maxWakeLossPct) {
      this.current.maxWakeLossPct = opts.dirtyAirLossPct;
    }
    if (opts.dirtyAirLossPct > this.raceMaxWakeLossPct) {
      this.raceMaxWakeLossPct = opts.dirtyAirLossPct;
    }
    if (opts.slipstreamGainKmh > this.current.maxTowGainKmh) {
      this.current.maxTowGainKmh = opts.slipstreamGainKmh;
    }
    if (opts.trackRubberPct > this.current.peakRubberPct) {
      this.current.peakRubberPct = opts.trackRubberPct;
    }

    if (opts.speedKmh > 40) {
      this.speedSamples++;
      this.speedSumKmh += opts.speedKmh;
      this.current.avgSpeedKmh = Math.round(this.speedSumKmh / this.speedSamples);
    }

    this.flushAccum += opts.dt;
    if (this.flushAccum >= 2.0) {
      this.flushAccum = 0;
      scheduleIdleTelemetryPersist(this.current);
    }
  }

  public recordCompletedLap(aiDriving: boolean): void {
    if (aiDriving) {
      this.current.aiLapsCompleted += 1;
    }
    scheduleIdleTelemetryPersist(this.current);
  }

  public recordCompletedRace(summary: {
    bestLapMs: number | null;
    finishPos: number;
    remainingTireWear: number;
    overtakes: number;
    driverSkillScore: number;
    topSpeedKmh: number;
  }): void {
    this.current.racesCompleted += 1;
    this.current.lastRaceBestLapMs = summary.bestLapMs;
    this.current.lastRaceFinishPos = summary.finishPos;
    this.current.lastRaceTireLeftPct = summary.remainingTireWear;
    this.current.lastRaceOvertakes = summary.overtakes;
    this.current.lastRaceSkillScore = summary.driverSkillScore;
    this.current.lastRacePeakSpeedKmh = Math.max(this.racePeakSpeedKmh, summary.topSpeedKmh);
    this.current.lastRaceMaxTireTempC = Math.round(this.raceMaxTireTempC);
    this.current.lastRaceLockups = Math.round(this.raceLockups * 10) / 10;
    this.current.lastRaceSlipSpikes = Math.round(this.raceSlipSpikes * 10) / 10;
    this.current.lastRaceCurbStrikes = Math.round(this.raceCurbStrikes * 10) / 10;
    this.current.lastRaceMaxWakeLossPct = Math.round(this.raceMaxWakeLossPct);
    this.current.lastRaceUpdatedAt = Date.now();
    saveTrackLearnedTelemetry(this.current);
  }

  public getAiLearnedKm(): number {
    return Math.round((this.current.aiDrivenMeters / 1000) * 100) / 100;
  }

  public flush(): void {
    if (this.raceDistanceMeters > 250) {
      this.current.lastRacePeakSpeedKmh = Math.max(
        this.current.lastRacePeakSpeedKmh,
        Math.round(this.racePeakSpeedKmh)
      );
      this.current.lastRaceMaxTireTempC = Math.round(this.raceMaxTireTempC);
      this.current.lastRaceLockups = Math.round(this.raceLockups * 10) / 10;
      this.current.lastRaceSlipSpikes = Math.round(this.raceSlipSpikes * 10) / 10;
      this.current.lastRaceCurbStrikes = Math.round(this.raceCurbStrikes * 10) / 10;
      this.current.lastRaceMaxWakeLossPct = Math.round(this.raceMaxWakeLossPct);
    }
    saveTrackLearnedTelemetry(this.current);
  }
}

export function buildTrackAiAnalysisReport(
  circuit: CircuitMeta,
  loadedTrack: TrackData | null,
  raceConfig: RaceConfig,
  currentSetup: CarTuningSetup,
  currentAiTuning: AiTuningCapabilities,
  driverSkillScore = 74
): TrackAiAnalysisReport {
  const learned = loadTrackLearnedTelemetry(circuit.id);
  const track = loadedTrack && loadedTrack.circuit.id === circuit.id ? loadedTrack : null;

  let heavyBrakingZones = 4;
  let hairpinCorners = 2;
  let highSpeedSweepers = 4;
  let longestStraightM = 780;
  let maxGradePct = Math.min(
    18,
    Math.round((circuit.elevationDeltaM / Math.max(1000, circuit.lengthKm * 100)) * 10) / 10
  );
  const elevationDeltaM = track ? track.elevationDeltaM : circuit.elevationDeltaM;

  if (track && track.samples.length > 20) {
    const samples = track.samples;
    const ds = track.totalLength / samples.length;
    heavyBrakingZones = 0;
    hairpinCorners = 0;
    highSpeedSweepers = 0;
    longestStraightM = 0;
    maxGradePct = 0;

    let straightRun = 0;
    let inBrakeZone = false;
    let inHairpin = false;
    let inSweeper = false;

    for (let i = 0; i < samples.length; i++) {
      const c = Math.abs(samples[i].curvature);
      const g = Math.abs(samples[i].grade) * 100;
      if (g > maxGradePct) maxGradePct = Math.round(g * 10) / 10;

      if (c < 0.0022) {
        straightRun += ds;
        if (straightRun > longestStraightM) longestStraightM = Math.round(straightRun);
        inBrakeZone = false;
        inHairpin = false;
        inSweeper = false;
      } else {
        straightRun = 0;
        if (c > 0.0085 && !inBrakeZone) {
          heavyBrakingZones++;
          inBrakeZone = true;
        }
        if (c > 0.0155 && !inHairpin) {
          hairpinCorners++;
          inHairpin = true;
        }
        if (c >= 0.0032 && c <= 0.0075 && !inSweeper) {
          highSpeedSweepers++;
          inSweeper = true;
        }
      }
    }
    heavyBrakingZones = Math.max(2, heavyBrakingZones);
  }

  const isPowerTrack = longestStraightM >= 980 || (circuit.lengthKm >= 5.6 && hairpinCorners <= 2);
  const isHighDownforce = hairpinCorners >= 4 || circuit.lengthKm < 4.4 || raceConfig.weather === 'Wet';
  const isExtremeElevation = elevationDeltaM >= 80 || Boolean(circuit.isCustom);

  const archetypeLabel = isExtremeElevation
    ? 'Multi-Level High-Load Circuit'
    : isPowerTrack
      ? 'Low-Drag Power & Slipstream Track'
      : isHighDownforce
        ? 'High-Downforce Technical Street/Twist'
        : 'Balanced All-Round Grand Prix';

  const hasPostRaceData = learned.racesCompleted > 0 || learned.humanDrivenMeters + learned.aiDrivenMeters >= 150;
  const activeLockups = learned.racesCompleted > 0 ? learned.lastRaceLockups : learned.lockupEvents;
  const activeSlipSpikes = learned.racesCompleted > 0 ? learned.lastRaceSlipSpikes : learned.slipSpikes;
  const activeCurbStrikes = learned.racesCompleted > 0 ? learned.lastRaceCurbStrikes : learned.curbStrikes;
  const activeMaxTemp = learned.racesCompleted > 0 ? learned.lastRaceMaxTireTempC : learned.maxTireTempC;
  const activePeakSpeed =
    learned.racesCompleted > 0 && learned.lastRacePeakSpeedKmh > 60
      ? learned.lastRacePeakSpeedKmh
      : learned.peakSpeedKmh;
  const activeWakeLoss =
    learned.racesCompleted > 0 ? learned.lastRaceMaxWakeLossPct : learned.maxWakeLossPct;
  const effectiveSkill = learned.lastRaceSkillScore ?? driverSkillScore;

  // Post-race adaptive setup corrections
  const wetWingAdd = raceConfig.weather === 'Wet' ? 8 : raceConfig.weather === 'Overcast' ? 2 : 0;
  const slipWingTrim =
    learned.racesCompleted > 0 && activePeakSpeed > 60 && activePeakSpeed < (isPowerTrack ? 330 : 306)
      ? -3
      : activeSlipSpikes > 1.8
        ? 3
        : 0;
  const recFrontWing = Math.min(
    50,
    Math.max(8, (isPowerTrack ? 15 : isHighDownforce ? 41 : 27) + wetWingAdd + slipWingTrim)
  );
  const recRearWing = Math.min(
    50,
    Math.max(8, (isPowerTrack ? 12 : isHighDownforce ? 44 : 25) + wetWingAdd + slipWingTrim)
  );
  const recRideHeight = Math.min(
    42,
    (isExtremeElevation ? 28 : raceConfig.weather === 'Wet' ? 26 : isPowerTrack ? 21 : 23) +
      (activeCurbStrikes > 1.6 ? 3 : 0)
  );
  const recBrakeBias = Math.max(
    50,
    Math.min(62, (heavyBrakingZones >= 5 ? 58 : isHighDownforce ? 54 : 56) - (activeLockups > 0.9 ? 1 : 0))
  );
  const recArb = Math.max(
    1,
    Math.min(
      10,
      (raceConfig.weather === 'Wet' ? 4 : isHighDownforce ? 5 : highSpeedSweepers >= 5 ? 8 : 6) -
        (activeCurbStrikes > 2.0 ? 1 : 0)
    )
  );
  const recDiff = Math.max(
    40,
    Math.min(
      95,
      (raceConfig.weather === 'Wet' ? 54 : hairpinCorners >= 3 ? 62 : 76) - (activeSlipSpikes > 1.4 ? 5 : 0)
    )
  );
  const recGear = isPowerTrack && longestStraightM > 950 ? 'Tall' : isHighDownforce ? 'Short' : 'Balanced';
  const recErs =
    raceConfig.mode === 'qualifying' ? 'Quali' : isPowerTrack ? 'Attack' : 'Balanced';

  const recommendedSetup: CarTuningSetup = {
    frontWing: recFrontWing,
    rearWing: recRearWing,
    rideHeightMm: recRideHeight,
    brakeBiasPct: recBrakeBias,
    antiRollStiffness: recArb,
    diffLockPct: recDiff,
    gearRatio: recGear,
    ersMode: recErs,
  };

  // Optimal Neural AI Capabilities adapted by post-race telemetry
  const clampAi = (v: number, min = 0.5, max = 1.5) =>
    Math.round(Math.max(min, Math.min(max, v)) * 100) / 100;

  const recommendedAiTuning: AiTuningCapabilities = {
    aggression: clampAi(
      (isPowerTrack ? 1.24 : isHighDownforce ? 0.92 : 1.08) + (activeWakeLoss > 7 ? 0.08 : 0)
    ),
    brakingPrecision: clampAi(
      (heavyBrakingZones >= 4 ? 1.2 : 1.06) + Math.min(0.22, activeLockups * 0.08)
    ),
    apexAdherence: clampAi(
      (hairpinCorners >= 3 || highSpeedSweepers >= 4 ? 1.22 : 1.05) +
        Math.min(0.14, activeCurbStrikes * 0.04)
    ),
    tireConservation: clampAi(
      (raceConfig.totalLaps >= 10 || activeMaxTemp > 100 ? 1.18 : 0.96) +
        (learned.lastRaceTireLeftPct !== null && learned.lastRaceTireLeftPct < 45 ? 0.14 : 0)
    ),
    ersStrategy: clampAi(longestStraightM >= 850 ? 1.25 : 1.04),
    neuralPaceScale: clampAi(
      (raceConfig.weather === 'Wet' ? 0.96 : 1.06) +
        (learned.lastRaceFinishPos !== null && learned.lastRaceFinishPos > 3 ? 0.06 : 0),
      0.75,
      1.25
    ),
  };

  const predictedBestCompound: TireCompound =
    raceConfig.weather === 'Wet'
      ? 'Hard'
      : (learned.lastRaceTireLeftPct !== null && learned.lastRaceTireLeftPct < 36) || raceConfig.totalLaps >= 10
        ? 'Medium'
        : 'Soft';
  const pitLapStart = Math.max(2, Math.floor(raceConfig.totalLaps * 0.45));
  const pitLapEnd = Math.max(pitLapStart + 1, Math.ceil(raceConfig.totalLaps * 0.65));
  const predictedPitWindow =
    raceConfig.totalLaps <= 4 ? 'No-Stop Sprint' : `Laps ${pitLapStart}–${pitLapEnd}`;

  const aiDrivenKm = Math.round((learned.aiDrivenMeters / 1000) * 100) / 100;
  const hasLiveAiDrive = learned.aiDrivenMeters >= 150;
  const observedPeak =
    activePeakSpeed > 60 ? `${activePeakSpeed} km/h` : `${isPowerTrack ? 342 : 318} km/h est.`;
  const observedTemp = `${activeMaxTemp}°C`;
  const raceTag = learned.racesCompleted > 0 ? `Race #${learned.racesCompleted}` : 'Pre-Race Scan';
  const lastLapLabel =
    learned.lastRaceBestLapMs !== null ? `${(learned.lastRaceBestLapMs / 1000).toFixed(3)}s` : null;

  const lastRaceHeadline =
    learned.racesCompleted > 0
      ? `Race #${learned.racesCompleted}: P${learned.lastRaceFinishPos ?? 1} · Peak ${activePeakSpeed || '--'} km/h · ${
          learned.lastRaceTireLeftPct ?? '--'
        }% tire left${lastLapLabel ? ` · Best ${lastLapLabel}` : ''}`
      : null;

  const recommendations: AiRecommendationItem[] = [
    {
      id: 'aero-wing-balance',
      category: 'Aerodynamics',
      priority: Math.abs(currentSetup.rearWing - recRearWing) > 6 ? 'Critical' : 'High',
      title: `${archetypeLabel} Wing Trim (${raceTag})`,
      finding:
        learned.racesCompleted > 0
          ? `Race #${learned.racesCompleted} hit ${observedPeak} across ${longestStraightM}m straight with ${activeSlipSpikes.toFixed(1)}s corner slip.`
          : `Circuit exhibits ${longestStraightM}m peak straight with ${highSpeedSweepers} medium/high-speed sweepers and ${hairpinCorners} tight hairpins.`,
      recommendation: `Set Front Wing to ${recFrontWing} and Rear Wing to ${recRearWing} (${currentSetup.frontWing}/${currentSetup.rearWing} active) to balance cornering load against drag.`,
      targetDelta: slipWingTrim < 0 ? '+7 km/h Vmax' : '+0.42s / lap',
      actionPatch: {
        actionLabel: `Apply ${recFrontWing}/${recRearWing} Wings`,
        carSetup: { frontWing: recFrontWing, rearWing: recRearWing },
      },
    },
    {
      id: 'brake-bias-zones',
      category: 'Braking',
      priority: activeLockups > 0.9 || heavyBrakingZones >= 4 ? 'Critical' : 'High',
      title: `Braking Stability & Lockup Mitigation (${heavyBrakingZones} Zones)`,
      finding: hasPostRaceData
        ? `${raceTag} logged ${activeLockups.toFixed(1)}s of front/rear braking slip spikes at ${observedPeak} entry.`
        : `Track geometry contains ${heavyBrakingZones} deceleration events exceeding 0.0085 curvature.`,
      recommendation: `Shift Brake Bias to ${recBrakeBias}% Front (currently ${currentSetup.brakeBiasPct}%) and set AI Braking Precision to ${(recommendedAiTuning.brakingPrecision * 100).toFixed(0)}%.`,
      targetDelta: activeLockups > 0.9 ? '-16m lockup stop' : '-12m braking dist.',
      actionPatch: {
        actionLabel: `Apply ${recBrakeBias}% Bias`,
        carSetup: { brakeBiasPct: recBrakeBias },
        aiTuning: { brakingPrecision: recommendedAiTuning.brakingPrecision },
      },
    },
    {
      id: 'ride-height-venturi',
      category: 'Suspension',
      priority: activeCurbStrikes > 1.6 || isExtremeElevation ? 'Critical' : 'Optimization',
      title: `Venturi Floor & Curb Clearance (${elevationDeltaM}m ΔElev)`,
      finding: `${raceTag} saw ${activeCurbStrikes.toFixed(1)}s of high-speed curb strikes across ${maxGradePct}% max grade.`,
      recommendation: `Run ${recRideHeight}mm Ride Height (currently ${currentSetup.rideHeightMm}mm) to prevent floor stall over apex curbs while sealing underfloor suction.`,
      targetDelta: activeCurbStrikes > 1.6 ? 'Zero floor bottoming' : '+4% floor suction',
      actionPatch: {
        actionLabel: `Set ${recRideHeight}mm Height`,
        carSetup: { rideHeightMm: recRideHeight },
      },
    },
    {
      id: 'gearbox-final-drive',
      category: 'Gearbox',
      priority: currentSetup.gearRatio !== recGear ? 'High' : 'Optimization',
      title: `8-Speed Gearbox Final Drive Window`,
      finding: `Peak straight is ${longestStraightM}m; ${raceTag} recorded top velocity of ${observedPeak}.`,
      recommendation: `Select "${recGear}" Gear Ratio (active: ${currentSetup.gearRatio}) so 8th gear peaks cleanly at the primary braking zone without hitting rev limiter early.`,
      targetDelta: recGear === 'Tall' ? '+7 km/h terminal' : '+0.28s exit launch',
      actionPatch: {
        actionLabel: `Set ${recGear} Ratio`,
        carSetup: { gearRatio: recGear },
      },
    },
    {
      id: 'arb-roll-stiffness',
      category: 'Suspension',
      priority: activeCurbStrikes > 2.0 ? 'High' : 'Optimization',
      title: `Anti-Roll Bar Lateral Response vs Bump Compliance`,
      finding: `${raceConfig.weather} grip + ${highSpeedSweepers} directional sweeps logged ${activeCurbStrikes.toFixed(1)}s curb deflection.`,
      recommendation: `Set Anti-Roll Stiffness to ${recArb}/10 (currently ${currentSetup.antiRollStiffness}/10) for ${recArb <= 5 ? 'compliant curb & wet grip' : 'crisp chicane turn-in'}.`,
      targetDelta: '-8% yaw oscillation',
      actionPatch: {
        actionLabel: `Set ARB ${recArb}/10`,
        carSetup: { antiRollStiffness: recArb },
      },
    },
    {
      id: 'differential-traction',
      category: 'Differential',
      priority: activeSlipSpikes > 1.4 || hairpinCorners >= 3 ? 'High' : 'Optimization',
      title: `On-Throttle Differential Lock & Exit Wheelspin`,
      finding: hasPostRaceData
        ? `${raceTag} recorded ${activeSlipSpikes.toFixed(1)}s traction slip spikes (min corner speed ${learned.minCornerSpeedKmh} km/h).`
        : `${hairpinCorners} tight hairpins place high rotational torque load on rear tires on exit.`,
      recommendation: `Tune Differential Lock to ${recDiff}% (currently ${currentSetup.diffLockPct}%) to curb exit wheelspin while retaining mid-corner rotation.`,
      targetDelta: '-22% exit wheelspin',
      actionPatch: {
        actionLabel: `Set ${recDiff}% Diff Lock`,
        carSetup: { diffLockPct: recDiff },
      },
    },
    {
      id: 'ers-deployment-map',
      category: 'Powertrain & ERS',
      priority: 'High',
      title: `MGU-K Harvest & Straight-Line ERS Strategy`,
      finding: `${heavyBrakingZones} heavy braking zones recharge MGU-K ahead of ${longestStraightM}m full-throttle straights.`,
      recommendation: `Use ERS Map "${recErs}" and set AI ERS Strategy to ${(recommendedAiTuning.ersStrategy * 100).toFixed(0)}% for targeted overtake deployment out of corner exits.`,
      targetDelta: '+0.35s / lap boost',
      actionPatch: {
        actionLabel: `Apply ${recErs} ERS`,
        carSetup: { ersMode: recErs },
        aiTuning: { ersStrategy: recommendedAiTuning.ersStrategy },
      },
    },
    {
      id: 'tire-thermal-cliff',
      category: 'Tires & Strategy',
      priority:
        activeMaxTemp > 101 || (learned.lastRaceTireLeftPct !== null && learned.lastRaceTireLeftPct < 42)
          ? 'Critical'
          : 'High',
      title: `Thermal Window & 32% Wear Cliff Forecast`,
      finding:
        learned.lastRaceTireLeftPct !== null
          ? `Race #${learned.racesCompleted} finished with ${learned.lastRaceTireLeftPct}% rubber left and ${observedTemp} core peak.`
          : `Core thermal peak measured at ${observedTemp} (${raceConfig.tireCompound} active vs ${predictedBestCompound} optimal).`,
      recommendation: `Target ${predictedBestCompound} compound (${predictedPitWindow}) and raise AI Tire Conservation to ${(recommendedAiTuning.tireConservation * 100).toFixed(0)}% to extend stint grip.`,
      targetDelta: '+1.8 laps tire life',
      actionPatch: {
        actionLabel: `Switch to ${predictedBestCompound}`,
        tireCompound: predictedBestCompound,
        aiTuning: { tireConservation: recommendedAiTuning.tireConservation },
      },
    },
    {
      id: 'wake-dirty-air',
      category: 'Racecraft & Wake',
      priority: activeWakeLoss > 7 ? 'High' : 'Optimization',
      title: `Slipstream Tow (+${learned.maxTowGainKmh} km/h) vs Wake (-${activeWakeLoss}% DF)`,
      finding:
        learned.racesCompleted > 0
          ? `Race #${learned.racesCompleted} delivered ${learned.lastRaceOvertakes} overtakes with up to -${activeWakeLoss}% front downforce in close traffic.`
          : `Aero corridors along the ${longestStraightM}m main straight reward close slipstream drafting.`,
      recommendation: `Dial AI Overtake Aggression to ${(recommendedAiTuning.aggression * 100).toFixed(0)}% to pull out early from dirty air into braking zones.`,
      targetDelta: `+${Math.max(8, learned.maxTowGainKmh)} km/h tow pass`,
      actionPatch: {
        actionLabel: `Set ${(recommendedAiTuning.aggression * 100).toFixed(0)}% Aggression`,
        aiTuning: { aggression: recommendedAiTuning.aggression },
      },
    },
    {
      id: 'surface-rubber-evolution',
      category: 'Surface Evolution',
      priority: 'Optimization',
      title: `Groove Rubbering-In & Marble Avoidance`,
      finding: `Track groove rubber peaked at ${learned.peakRubberPct}% (+5.5% dry grip cap), while wide off-line drifts penalize grip by -6.5%.`,
      recommendation: `Hold AI Apex Adherence at ${(recommendedAiTuning.apexAdherence * 100).toFixed(0)}% to hug the dark rubbered racing line.`,
      targetDelta: '+4.8% groove grip',
      actionPatch: {
        actionLabel: `Set ${(recommendedAiTuning.apexAdherence * 100).toFixed(0)}% Apex Lock`,
        aiTuning: { apexAdherence: recommendedAiTuning.apexAdherence },
      },
    },
    {
      id: 'neural-policy-calibration',
      category: 'Neural Policy',
      priority:
        Math.abs(currentAiTuning.neuralPaceScale - recommendedAiTuning.neuralPaceScale) > 0.06
          ? 'High'
          : 'Optimization',
      title: `Neural Driver Network Policy Calibration`,
      finding: hasLiveAiDrive
        ? `Neural network drove ${aiDrivenKm.toFixed(2)} km (${learned.aiLapsCompleted} AI laps) at ${learned.avgSpeedKmh} km/h avg across ${learned.racesCompleted} races.`
        : `Completed ${learned.racesCompleted} race(s) — engage Robot AI on track for at least 1 lap to capture automated neural telemetry.`,
      recommendation: `Target Pace Scale ${recommendedAiTuning.neuralPaceScale.toFixed(2)}x with ${(recommendedAiTuning.apexAdherence * 100).toFixed(0)}% apex lock for fastest clean laps.`,
      targetDelta: hasPostRaceData ? `${raceTag} tuned` : 'Drive 1 race to refine',
      actionPatch: {
        actionLabel: `Set ${recommendedAiTuning.neuralPaceScale.toFixed(2)}x Pace`,
        aiTuning: {
          neuralPaceScale: recommendedAiTuning.neuralPaceScale,
          apexAdherence: recommendedAiTuning.apexAdherence,
        },
      },
    },
    {
      id: 'driver-coach-copilot',
      category: 'Driver Coach',
      priority: effectiveSkill < 78 ? 'High' : 'Optimization',
      title: `Human vs Neural Co-Pilot Synergy (Skill ${effectiveSkill}/100)`,
      finding:
        learned.racesCompleted > 0
          ? `Latest post-race Skill Score: ${effectiveSkill}/100${lastLapLabel ? ` (Best Lap ${lastLapLabel})` : ''}, monitoring braking & apex consistency.`
          : `Driver anomaly scoring monitors early/late braking overspeed, apex offset, and exit wheelspin.`,
      recommendation:
        effectiveSkill < 78
          ? `Enable AI Adaptive Co-Pilot in Pause Settings for subtle corner-exit spin catch until Braking & Apex scores exceed 80.`
          : `Keep Co-Pilot Off or Low for pure manual lap records; use Brake Bias ${recBrakeBias}% for sharper trail braking.`,
      targetDelta: 'Consistent S1–S3',
      actionPatch:
        effectiveSkill < 78
          ? {
              actionLabel: 'Enable Co-Pilot',
              copilotAssist: true,
            }
          : {
              actionLabel: `Manual + ${recBrakeBias}% Bias`,
              copilotAssist: false,
              carSetup: { brakeBiasPct: recBrakeBias },
            },
    },
  ];

  return {
    circuitId: circuit.id,
    circuitName: circuit.name,
    racesCompleted: learned.racesCompleted,
    lastRaceHeadline,
    hasLiveAiDrive,
    aiDrivenKm,
    aiLapsCompleted: learned.aiLapsCompleted,
    archetypeLabel,
    heavyBrakingZones,
    hairpinCorners,
    highSpeedSweepers,
    longestStraightM,
    maxGradePct,
    elevationDeltaM,
    predictedBestCompound,
    predictedPitWindow,
    recommendedSetup,
    recommendedAiTuning,
    recommendations,
  };
}

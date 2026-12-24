import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatTimePresetLabel,
  isWetWeather,
  normalizeWeatherMode,
  resolveDynamicWeatherAtProgress,
  resolveWeatherProfile,
  TIME_PRESETS_ORDERED,
  WEATHER_OPTIONS_ORDERED,
} from '../src/domain/weather';
import { SurfaceGripQuery, TrackEvolutionField } from '../src/simulation/TrackEvolution';
import {
  DEFAULT_CAR_SETUP,
  DEFAULT_SETTINGS,
  migrateRaceConfig,
  migrateSettings,
} from '../src/persistence/schema';
import { evaluateTirePatch, getSurfaceBaseFriction } from '../src/simulation/TireModel';
import {
  createVehicleState,
  stepVehicleDynamics,
  VehicleStepContext,
} from '../src/simulation/VehicleModel';
import {
  classifyWheelSurface,
  evaluateWheelCornerSurface,
  WheelCornerSampleResult,
} from '../src/simulation/WheelContact';
import { ensureTrackDesign } from '../src/track/TrackDesign';
import { buildCircularTrackData } from './helpers';

test('Weather profile resolver distinguishes Dry, Overcast, Drizzle, Wet, HeavyRain, and PostRain smoothly', () => {
  const dry = resolveWeatherProfile('Dry');
  const overcast = resolveWeatherProfile('Overcast');
  const drizzle = resolveWeatherProfile('Drizzle');
  const wet = resolveWeatherProfile('Wet');
  const heavy = resolveWeatherProfile('HeavyRain');
  const postRain = resolveWeatherProfile('PostRain');

  assert.equal(WEATHER_OPTIONS_ORDERED.length, 7);
  assert.equal(TIME_PRESETS_ORDERED.length, 9);
  assert.equal(formatTimePresetLabel('Day'), 'Midday');
  assert.equal(formatTimePresetLabel('GoldenRain'), 'Golden');

  assert.equal(isWetWeather('Dry'), false);
  assert.equal(isWetWeather('Overcast'), false);
  assert.equal(isWetWeather('Drizzle'), true);
  assert.equal(isWetWeather('Wet'), true);
  assert.equal(isWetWeather('HeavyRain'), true);
  assert.equal(isWetWeather('PostRain'), true);
  assert.equal(normalizeWeatherMode('Dynamic'), 'Dynamic');
  assert.equal(resolveDynamicWeatherAtProgress(2025, 0.05), 'Overcast');
  assert.equal(resolveDynamicWeatherAtProgress(2025, 0.55), 'Wet');
  assert.equal(resolveDynamicWeatherAtProgress(2025, 0.9), 'PostRain');

  assert.ok(dry.wetness < overcast.wetness);
  assert.ok(drizzle.wetness < wet.wetness);
  assert.ok(wet.wetness < heavy.wetness);
  assert.ok(postRain.dryingLineContrast > heavy.dryingLineContrast);
  assert.ok(heavy.rainIntensity > drizzle.rainIntensity);
  assert.ok(heavy.sprayStrength > drizzle.sprayStrength);

  // Legacy aliases normalize safely
  assert.equal(normalizeWeatherMode('Clear'), 'Dry');
  assert.equal(normalizeWeatherMode('Rain'), 'Wet');
  assert.equal(normalizeWeatherMode('unknown_mode'), 'Dry');
});

test('TrackEvolutionField updates continuously for PostRain drying line and HeavyRain soaking', () => {
  const field = new TrackEvolutionField();
  const query: SurfaceGripQuery = { gripMultiplier: 1, rubberPct: 0, grooveBonusPct: 0, drynessPct: 0 };

  field.reset('PostRain');
  field.sampleSurface(0.25, 0.5, query);
  const initialDryPct = query.drynessPct;
  for (let i = 0; i < 1024; i++) {
    field.recordCarPass((i % 256) / 256, 0.5, 75, 0.05, 1 / 20);
  }
  field.sampleSurface(0.25, 0.5, query);
  assert.ok(query.drynessPct > initialDryPct);
  assert.ok(query.gripMultiplier > 1);

  field.reset('HeavyRain');
  for (let i = 0; i < 256; i++) {
    field.recordCarPass((i % 256) / 256, 0.5, 65, 0.05, 1 / 60);
  }
  field.sampleSurface(0.25, 0.5, query);
  assert.ok(query.drynessPct < 30);
});

test('TireModel and WheelContact scale grip and wet-line behavior across Drizzle and HeavyRain', () => {
  const { track } = buildCircularTrackData(600, 360);
  track.design = ensureTrackDesign(track);

  const dryFric = getSurfaceBaseFriction('asphalt', 'Dry');
  const drizzleFric = getSurfaceBaseFriction('asphalt', 'Drizzle');
  const heavyFric = getSurfaceBaseFriction('asphalt', 'HeavyRain');
  assert.ok(dryFric > drizzleFric);
  assert.ok(drizzleFric > heavyFric);

  const patchHeavy = evaluateTirePatch(
    'Soft',
    '2026',
    'HeavyRain',
    'asphalt',
    85,
    0.9,
    3200,
    0.08,
    0.05,
    55,
    0.5,
    false,
    1 / 120
  );
  const patchDry = evaluateTirePatch(
    'Soft',
    '2026',
    'Dry',
    'asphalt',
    85,
    0.9,
    3200,
    0.08,
    0.05,
    55,
    0.5,
    false,
    1 / 120
  );
  assert.ok(patchHeavy.gripMult < patchDry.gripMult);

  const out: WheelCornerSampleResult = { surface: 'asphalt', curbLiftM: 0, inPitCorridor: false };
  evaluateWheelCornerSurface({
    track,
    carS: 120,
    carLateralOffsetM: 0,
    headingErrRad: 0,
    localOffsetForwardM: 1.75,
    localOffsetRightM: 0.82,
    weather: 'HeavyRain',
    curvature: 0.002,
    out,
  });
  assert.ok(['wet_line', 'puddle', 'asphalt', 'groove'].includes(out.surface));
});

test('Settings schema preserves and clamps envVolume, handles audioEnabled, and locks High graphics', () => {
  const migrated = migrateSettings({
    envVolume: 2.5,
    audioEnabled: false,
    graphicsQuality: 'Low',
  });
  assert.equal(migrated.envVolume, 1);
  assert.equal(migrated.audioEnabled, false);
  assert.equal(migrated.masterVolume, 0);
  assert.equal(migrated.graphicsQuality, 'High');

  const defaults = migrateSettings({});
  assert.equal(defaults.envVolume, DEFAULT_SETTINGS.envVolume);
  assert.equal(defaults.audioEnabled, true);
  assert.equal(defaults.graphicsQuality, 'High');

  const cfg = migrateRaceConfig({ weather: 'Clear' });
  assert.equal(cfg.weather, 'Dry');
  const cfgHeavy = migrateRaceConfig({ weather: 'HeavyRain' });
  assert.equal(cfgHeavy.weather, 'HeavyRain');
});

test('Vehicle physics & boundary verification: cornering, kerb bump, runoff drag, and wall containment', () => {
  const { track, spatialIndex } = buildCircularTrackData(220, 360);
  const design = ensureTrackDesign(track);
  for (const sp of design.samples) {
    sp.curbRightType = 'positive_apex';
    sp.curbRightWidthM = 1.2;
    sp.curbRightHeightM = 0.045;
    sp.runoffRightType = 'gravel';
    sp.runoffRightWidthM = 4.6;
    sp.barrierRightOffsetM = 12.2;
    sp.barrierLeftOffsetM = -12.2;
  }

  const baseCtx: VehicleStepContext = {
    track,
    spatialIndex,
    weather: 'Dry',
    setup: { ...DEFAULT_CAR_SETUP },
    stabilityAssist: 'Low',
    trackRubberLevel: 0.5,
    flagState: 'GREEN',
    raceStarted: true,
    leadGapM: 99,
    leadLateralDeltaM: 99,
    inDrsZone: false,
    drsEligible: false,
    pitSpeedLimitMs: 22.2,
  };

  // 1. Aggressive corner entry + exit remains finite and bounded
  const dryCar = createVehicleState({
    id: 'test-dry',
    name: 'Test Dry',
    color: '#ff0000',
    isPlayer: true,
    eraId: '2026',
    compound: 'Soft',
    track,
    startS: 40,
    startLateralOffsetM: 0,
  });
  dryCar.forwardSpeedMs = 68;
  dryCar.vx = Math.sin(dryCar.heading) * 68;
  dryCar.vz = Math.cos(dryCar.heading) * 68;

  for (let i = 0; i < 180; i++) {
    stepVehicleDynamics(
      dryCar,
      {
        steer: 0.38,
        throttle: i < 40 ? 0.2 : 0.85,
        brake: i < 20 ? 0.55 : 0,
        handbrake: false,
        ersDeploy: false,
        drsRequest: false,
        pitRequest: false,
      },
      baseCtx,
      1 / 120
    );
    assert.ok(Number.isFinite(dryCar.x) && Number.isFinite(dryCar.y) && Number.isFinite(dryCar.z));
    assert.ok(Math.abs(dryCar.lateralOffsetM) <= 13.0);
  }

  // 2. Kerb strike registers onCurb and vertical suspension bumpOffsetM > 0
  const kerbCar = createVehicleState({
    id: 'test-kerb',
    name: 'Test Kerb',
    color: '#00ff00',
    isPlayer: true,
    eraId: '2026',
    compound: 'Soft',
    track,
    startS: 80,
    startLateralOffsetM: 7.45,
  });
  kerbCar.forwardSpeedMs = 48;
  kerbCar.vx = Math.sin(kerbCar.heading) * 48;
  kerbCar.vz = Math.cos(kerbCar.heading) * 48;

  let sawKerb = false;
  let sawBumpLift = false;
  for (let i = 0; i < 30; i++) {
    stepVehicleDynamics(
      kerbCar,
      {
        steer: 0,
        throttle: 0.6,
        brake: 0,
        handbrake: false,
        ersDeploy: false,
        drsRequest: false,
        pitRequest: false,
      },
      baseCtx,
      1 / 120
    );
    if (kerbCar.onCurb || kerbCar.surface === 'curb') sawKerb = true;
    if (kerbCar.wheels.some((w) => (w.bumpOffsetM ?? 0) > 0.002)) sawBumpLift = true;
  }
  assert.ok(sawKerb);
  assert.ok(sawBumpLift);

  // 3. Gravel runoff excursion decelerates faster than clean asphalt coasting
  const asphaltCoast = createVehicleState({
    id: 'test-asphalt',
    name: 'Asphalt Coast',
    color: '#ffffff',
    isPlayer: true,
    eraId: '2026',
    compound: 'Soft',
    track,
    startS: 100,
    startLateralOffsetM: 0,
  });
  asphaltCoast.forwardSpeedMs = 55;
  asphaltCoast.vx = Math.sin(asphaltCoast.heading) * 55;
  asphaltCoast.vz = Math.cos(asphaltCoast.heading) * 55;

  const gravelCoast = createVehicleState({
    id: 'test-gravel',
    name: 'Gravel Coast',
    color: '#aaaaaa',
    isPlayer: true,
    eraId: '2026',
    compound: 'Soft',
    track,
    startS: 100,
    startLateralOffsetM: 9.6,
  });
  gravelCoast.forwardSpeedMs = 55;
  gravelCoast.vx = Math.sin(gravelCoast.heading) * 55;
  gravelCoast.vz = Math.cos(gravelCoast.heading) * 55;

  for (let i = 0; i < 60; i++) {
    const coastCmd = {
      steer: 0,
      throttle: 0,
      brake: 0,
      handbrake: false,
      ersDeploy: false,
      drsRequest: false,
      pitRequest: false,
    };
    stepVehicleDynamics(asphaltCoast, coastCmd, baseCtx, 1 / 120);
    stepVehicleDynamics(gravelCoast, coastCmd, baseCtx, 1 / 120);
  }
  assert.ok(gravelCoast.offTrack);
  assert.ok(gravelCoast.forwardSpeedMs < asphaltCoast.forwardSpeedMs);

  // 4. High-speed barrier collision enforces strict containment with zero pass-through
  const wallCar = createVehicleState({
    id: 'test-wall',
    name: 'Test Wall',
    color: '#0000ff',
    isPlayer: true,
    eraId: '2026',
    compound: 'Soft',
    track,
    startS: 140,
    startLateralOffsetM: 11.1,
  });
  wallCar.heading -= 0.45; // Aimed outward toward +right barrier
  wallCar.forwardSpeedMs = 64;
  wallCar.vx = Math.sin(wallCar.heading) * 64;
  wallCar.vz = Math.cos(wallCar.heading) * 64;

  let hitWall = false;
  for (let i = 0; i < 60; i++) {
    const evt = stepVehicleDynamics(
      wallCar,
      {
        steer: 0.15,
        throttle: 0.9,
        brake: 0,
        handbrake: false,
        ersDeploy: false,
        drsRequest: false,
        pitRequest: false,
      },
      baseCtx,
      1 / 120
    );
    if (evt?.type === 'wall') hitWall = true;
    assert.ok(Math.abs(wallCar.lateralOffsetM) <= 12.25);
  }
  assert.ok(hitWall);
});

test('Desert sand/dirt surface classification and ABS / Traction Control physics behave distinctly', () => {
  const { track, spatialIndex } = buildCircularTrackData(320, 360);
  const design = ensureTrackDesign(track);
  for (const sp of design.samples) {
    sp.runoffRightType = 'gravel';
    sp.runoffRightWidthM = 4.6;
  }

  // Desert biome maps gravel trap -> 'sand' and outer grass shoulder -> 'dirt'
  const desertTrapSurface = classifyWheelSurface(9.4, 'Dry', 0, 50, design.samples[0], 'desert');
  const desertEdgeSurface = classifyWheelSurface(14.0, 'Dry', 0, 50, design.samples[0], 'desert');
  assert.equal(desertTrapSurface, 'sand');
  assert.equal(desertEdgeSurface, 'dirt');
  assert.ok(getSurfaceBaseFriction('sand', 'Dry') < getSurfaceBaseFriction('gravel', 'Dry'));
  assert.ok(getSurfaceBaseFriction('dirt', 'Dry') > getSurfaceBaseFriction('grass', 'Dry'));

  // Sand trap slows car more strongly than standard gravel trap
  const makeTestCar = (id: string, latM: number, speedMs: number) => {
    const c = createVehicleState({
      id,
      name: id,
      color: '#ffffff',
      isPlayer: true,
      eraId: '2026',
      compound: 'Soft',
      track,
      startS: 80,
      startLateralOffsetM: latM,
    });
    c.forwardSpeedMs = speedMs;
    c.vx = Math.sin(c.heading) * speedMs;
    c.vz = Math.cos(c.heading) * speedMs;
    return c;
  };

  const gravelCar = makeTestCar('gravel-car', 9.4, 52);
  const sandCar = makeTestCar('sand-car', 9.4, 52);
  const coastCmd = {
    steer: 0,
    throttle: 0,
    brake: 0,
    handbrake: false,
    ersDeploy: false,
    drsRequest: false,
    pitRequest: false,
  };
  const sharedCtx: VehicleStepContext = {
    track,
    spatialIndex,
    weather: 'Dry',
    setup: { ...DEFAULT_CAR_SETUP },
    stabilityAssist: 'Low',
    trackRubberLevel: 0.4,
    flagState: 'GREEN',
    raceStarted: true,
    leadGapM: Infinity,
    leadLateralDeltaM: 0,
    inDrsZone: false,
    drsEligible: false,
    pitSpeedLimitMs: 22.2,
  };
  for (let i = 0; i < 60; i++) {
    stepVehicleDynamics(gravelCar, coastCmd, sharedCtx, 1 / 120);
    stepVehicleDynamics(sandCar, coastCmd, { ...sharedCtx, biome: 'desert' }, 1 / 120);
  }
  assert.equal(sandCar.surface, 'sand');
  assert.ok(
    sandCar.forwardSpeedMs < gravelCar.forwardSpeedMs,
    `Expected desert sand (${sandCar.forwardSpeedMs.toFixed(2)}) to drag more than gravel (${gravelCar.forwardSpeedMs.toFixed(2)})`
  );

  // ABS On vs Off under full trail-braking + turn-in
  const absOnCar = makeTestCar('abs-on', 0, 72);
  const absOffCar = makeTestCar('abs-off', 0, 72);
  const trailBrakeCmd = {
    steer: 0.45,
    throttle: 0,
    brake: 1.0,
    handbrake: false,
    ersDeploy: false,
    drsRequest: false,
    pitRequest: false,
  };
  for (let i = 0; i < 36; i++) {
    stepVehicleDynamics(absOnCar, trailBrakeCmd, { ...sharedCtx, absEnabled: true }, 1 / 120);
    stepVehicleDynamics(absOffCar, trailBrakeCmd, { ...sharedCtx, absEnabled: false }, 1 / 120);
  }
  assert.ok(
    Math.abs(absOffCar.wheels[0].slipRatio) > Math.abs(absOnCar.wheels[0].slipRatio),
    'ABS Off must induce deeper front braking lockup slip than ABS On'
  );

  // Traction Control High vs Off under full launch throttle
  const tcHighCar = makeTestCar('tc-high', 0, 18);
  const tcOffCar = makeTestCar('tc-off', 0, 18);
  const launchCmd = {
    steer: 0.15,
    throttle: 1.0,
    brake: 0,
    handbrake: false,
    ersDeploy: true,
    drsRequest: false,
    pitRequest: false,
  };
  for (let i = 0; i < 24; i++) {
    stepVehicleDynamics(tcHighCar, launchCmd, { ...sharedCtx, tractionControl: 'High' }, 1 / 120);
    stepVehicleDynamics(tcOffCar, launchCmd, { ...sharedCtx, tractionControl: 'Off' }, 1 / 120);
  }
  assert.ok(
    tcOffCar.wheels[2].slipRatio > tcHighCar.wheels[2].slipRatio,
    'TC Off must permit higher rear drive wheelspin than TC High'
  );
});

test('GP savanna (lc-rise) and rainy neon street (us-2023) build distinct environment sceneries cleanly', async () => {
  const THREE = await import('three');
  const { CIRCUITS } = await import('../src/data/circuits');
  const { loadValidatedTrack } = await import('../src/track/TrackLoader');
  const { buildTrackScene } = await import('../src/engine/trackMeshBuilder');
  const tex = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1, THREE.RGBAFormat);
  tex.needsUpdate = true;
  const ct = tex as unknown as import('three').CanvasTexture;
  const textures: import('../src/engine/proceduralTextures').ProceduralTexturePack = {
    asphaltMap: ct, asphaltNormalMap: ct, asphaltRoughnessMap: ct, asphaltAoMap: ct, curbMap: ct, curbNormalMap: ct,
    curbRoughnessMap: ct, concreteMap: ct, concreteNormalMap: ct, concreteRoughnessMap: ct,
    barrierMap: ct, barrierNormalMap: ct, tecproMap: ct, tecproNormalMap: ct, catchFenceMap: ct, chevronMap: ct,
    paintedRunoffMap: ct, grassMap: ct, grassNormalMap: ct, grassRoughnessMap: ct, sandMap: ct,
    sandNormalMap: ct, gravelMap: ct, gravelNormalMap: ct, gravelRoughnessMap: ct, vergeMap: ct,
    rockCliffMap: ct, dirtWearMap: ct, soilDirtMap: ct, terrainNormalMap: ct, barkMap: ct,
    barkNormalMap: ct, leafCardMap: ct, palmFrondMap: ct, carbonMap: ct, carbonNormalMap: ct, carbonRoughnessMap: ct, wheelSpokeMap: ct,
    wheelCoverMap: ct, brakeDiscMap: ct, startFinishMap: ct, bannerMap: ct, bannerMapTiled: ct,
    sponsorAtlasMap: ct, bannerVerticalBlueMap: ct, bannerVerticalOrangeMap: ct, gantrySignMap: ct,
    pitBuildingMap: ct, cityFacadeMap: ct, historicFacadeMap: ct, neonSignAtlasMap: ct,
    tireSidewallMap: ct, tireGroovedMap: ct, board200Map: ct, board150Map: ct, board100Map: ct,
    board50Map: ct, drsBoardMap: ct, marshalSignMap: ct, contactShadowMap: ct, particleMap: ct,
    loadTrackSurfaceMaps: () => undefined,
    dispose: () => tex.dispose(),
  };

  try {
    const riseMeta = CIRCUITS.find((c) => c.id === 'lc-rise');
    const neonMeta = CIRCUITS.find((c) => c.id === 'us-2023');
    assert.ok(riseMeta && neonMeta);

    const [riseTrack, neonTrack] = await Promise.all([
      loadValidatedTrack(riseMeta),
      loadValidatedTrack(neonMeta),
    ]);

    const riseHandle = buildTrackScene(riseTrack, textures);
    const neonHandle = buildTrackScene(neonTrack, textures);

    const summarizeNames = (root: import('three').Group) => {
      let meshCount = 0;
      const names: string[] = [];
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) meshCount++;
        if (obj.name) names.push(obj.name);
      });
      return { meshCount, names };
    };

    const riseSummary = summarizeNames(riseHandle.group);
    const neonSummary = summarizeNames(neonHandle.group);

    assert.ok(riseSummary.meshCount > 100);
    assert.ok(neonSummary.meshCount > 100);
    assert.ok(!riseSummary.names.some((n) => n.startsWith('im:neonBlade')));
    assert.ok(neonSummary.names.some((n) => n.startsWith('im:neonBlade')));
    assert.ok(neonSummary.names.includes('im:streetLampPosts'));

    const identityVp = new THREE.Matrix4();
    for (const h of [riseHandle, neonHandle]) {
      h.setWetMode(true);
      h.setNightModeFactor(0.85);
      h.setReflectionTexture?.(tex, identityVp, 0.85);
      h.setWetMode(false);
      h.dispose();
    }
  } finally {
    textures.dispose();
  }
});



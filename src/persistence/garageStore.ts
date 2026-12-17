import { CarEraId, GarageCarCondition, GaragePartId } from '../types/racing';

export interface GaragePartMeta {
  id: GaragePartId;
  label: string;
  system: string;
  description: string;
  repairActionLabel: string;
}

export type CarUpgradeDept = 'aero' | 'powertrain' | 'brakes' | 'tires';

export type CarUpgradeLevels = Record<CarUpgradeDept, number>;

export interface CarUpgradeMeta {
  dept: CarUpgradeDept;
  label: string;
  shortLabel: string;
  effectLabel: string;
  maxLevel: number;
  baseCost: number;
}

export interface CarUpgradeModifiers {
  aeroDownforceMul: number;
  aeroDragMul: number;
  powertrainMul: number;
  brakeTorqueMul: number;
  tireWearMul: number;
}

export interface RaceCreditBreakdown {
  finishBonus: number;
  fastestLapBonus: number;
  overtakesBonus: number;
  cleanBonus: number;
  total: number;
}

export const GARAGE_UPGRADE_DEPTS: CarUpgradeMeta[] = [
  {
    dept: 'aero',
    label: 'Aero Floor & Wing Package',
    shortLabel: 'Aero R&D',
    effectLabel: '+2.5% downforce · −1.2% drag / lvl',
    maxLevel: 5,
    baseCost: 450,
  },
  {
    dept: 'powertrain',
    label: 'PU Mapping & Energy Store',
    shortLabel: 'Powertrain',
    effectLabel: '+2.2% peak drive & MGU-K / lvl',
    maxLevel: 5,
    baseCost: 520,
  },
  {
    dept: 'brakes',
    label: 'Carbon Cooling & Calipers',
    shortLabel: 'Brakes',
    effectLabel: '+2.8% stopping torque / lvl',
    maxLevel: 5,
    baseCost: 380,
  },
  {
    dept: 'tires',
    label: 'Suspension Thermal Geometry',
    shortLabel: 'Tire Life',
    effectLabel: '−5.5% compound degradation / lvl',
    maxLevel: 5,
    baseCost: 420,
  },
];

export const GARAGE_PARTS: GaragePartMeta[] = [
  {
    id: 'frontAero',
    label: 'Front Wing & Splitter',
    system: 'Aero Front',
    description: 'Controls front-axle downforce, diveplane balance, and high-speed turn-in bite.',
    repairActionLabel: 'Replace Front Element',
  },
  {
    id: 'rearWing',
    label: 'Rear Wing & DRS',
    system: 'Aero Rear',
    description: 'Balances rear cornering stability and actuates hydraulic DRS low-drag flaps.',
    repairActionLabel: 'Calibrate & Rebuild Wing',
  },
  {
    id: 'suspension',
    label: 'Pushrod Suspension',
    system: 'Chassis Link',
    description: 'Tracks curb strikes, toe alignment, and ride-height stability through chicanes.',
    repairActionLabel: 'Re-align Wishbones',
  },
  {
    id: 'brakes',
    label: 'Carbon-Ceramic Brakes',
    system: 'Braking',
    description: 'Maintains peak stopping torque and thermal fade resistance at heavy braking zones.',
    repairActionLabel: 'Swap Pads & Rotors',
  },
  {
    id: 'tires',
    label: 'Tires & Wheel Rims',
    system: 'Rubber',
    description: 'Freshens compound tread grip and removes flat spots or curb sidewall abrasions.',
    repairActionLabel: 'Mount Fresh Set',
  },
  {
    id: 'powertrain',
    label: 'Engine & Hybrid PU',
    system: 'Powertrain',
    description: 'Restores full combustion output, cooling efficiency, and electrical harvest/deploy.',
    repairActionLabel: 'Service Power Unit',
  },
  {
    id: 'chassis',
    label: 'Monocoque & Floor',
    system: 'Structure',
    description: 'Seals underbody Venturi floor strakes and removes barrier scrape fatigue.',
    repairActionLabel: 'Restore Floor & Tub',
  },
];

const GARAGE_STORAGE_KEY = 'jackrace_garage_v1';
const GARAGE_CAREER_STORAGE_KEY = 'jackrace_career_v1';

interface CareerStorageState {
  credits: number;
  upgrades: Record<CarEraId, CarUpgradeLevels>;
}

const DEFAULT_UPGRADE_LEVELS: CarUpgradeLevels = {
  aero: 0,
  powertrain: 0,
  brakes: 0,
  tires: 0,
};

let memoryConditions: Record<CarEraId, GarageCarCondition> | null = null;
let cachedConditions: Record<CarEraId, GarageCarCondition> | null = null;

let memoryCareer: CareerStorageState | null = null;
let cachedCareer: CareerStorageState | null = null;
const cachedUpgradeMods: Partial<Record<CarEraId, CarUpgradeModifiers>> = {};

const DEFAULT_SEED_CONDITION: Record<CarEraId, GarageCarCondition> = {
  '2026': {
    frontAero: 84,
    rearWing: 92,
    suspension: 88,
    brakes: 79,
    tires: 72,
    powertrain: 95,
    chassis: 91,
  },
  'f1-2007': {
    frontAero: 91,
    rearWing: 93,
    suspension: 90,
    brakes: 86,
    tires: 82,
    powertrain: 97,
    chassis: 95,
  },
  lmdh: {
    frontAero: 92,
    rearWing: 91,
    suspension: 93,
    brakes: 88,
    tires: 85,
    powertrain: 96,
    chassis: 96,
  },
  'gt3-evo': {
    frontAero: 93,
    rearWing: 92,
    suspension: 91,
    brakes: 87,
    tires: 84,
    powertrain: 95,
    chassis: 94,
  },
  'fwd-touring': {
    frontAero: 94,
    rearWing: 90,
    suspension: 92,
    brakes: 88,
    tires: 86,
    powertrain: 96,
    chassis: 95,
  },
  ferrari: {
    frontAero: 90,
    rearWing: 88,
    suspension: 92,
    brakes: 82,
    tires: 78,
    powertrain: 96,
    chassis: 94,
  },
  porsche: {
    frontAero: 94,
    rearWing: 89,
    suspension: 86,
    brakes: 85,
    tires: 76,
    powertrain: 97,
    chassis: 93,
  },
  mclaren: {
    frontAero: 88,
    rearWing: 91,
    suspension: 90,
    brakes: 84,
    tires: 80,
    powertrain: 94,
    chassis: 92,
  },
  bmw: {
    frontAero: 87,
    rearWing: 83,
    suspension: 89,
    brakes: 81,
    tires: 77,
    powertrain: 92,
    chassis: 90,
  },
  valkyrie: {
    frontAero: 82,
    rearWing: 87,
    suspension: 85,
    brakes: 80,
    tires: 74,
    powertrain: 93,
    chassis: 89,
  },
};

function createDefaultCareerState(): CareerStorageState {
  return {
    credits: 1200,
    upgrades: {
      '2026': { ...DEFAULT_UPGRADE_LEVELS },
      'f1-2007': { ...DEFAULT_UPGRADE_LEVELS },
      lmdh: { ...DEFAULT_UPGRADE_LEVELS },
      'gt3-evo': { ...DEFAULT_UPGRADE_LEVELS },
      'fwd-touring': { ...DEFAULT_UPGRADE_LEVELS },
      ferrari: { ...DEFAULT_UPGRADE_LEVELS },
      porsche: { ...DEFAULT_UPGRADE_LEVELS },
      mclaren: { ...DEFAULT_UPGRADE_LEVELS },
      bmw: { ...DEFAULT_UPGRADE_LEVELS },
      valkyrie: { ...DEFAULT_UPGRADE_LEVELS },
    },
  };
}

function clampPct(n: unknown, fallback = 100): number {
  if (typeof n !== 'number' || !Number.isFinite(n)) return fallback;
  return Math.max(5, Math.min(100, Math.round(n)));
}

function clampUpgradeLvl(n: unknown): number {
  if (typeof n !== 'number' || !Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(5, Math.round(n)));
}

function readAllConditions(): Record<CarEraId, GarageCarCondition> {
  if (cachedConditions) return cachedConditions;
  const base = structuredClone(DEFAULT_SEED_CONDITION);
  try {
    if (typeof localStorage === 'undefined') {
      cachedConditions = structuredClone(memoryConditions ?? base);
      return cachedConditions;
    }
    const raw = localStorage.getItem(GARAGE_STORAGE_KEY);
    if (!raw) {
      cachedConditions = base;
      return cachedConditions;
    }
    const parsed = JSON.parse(raw) as Partial<Record<CarEraId, Partial<GarageCarCondition>>>;
    for (const carId of Object.keys(base) as CarEraId[]) {
      const entry = parsed[carId];
      if (!entry || typeof entry !== 'object') continue;
      for (const part of GARAGE_PARTS) {
        base[carId][part.id] = clampPct(entry[part.id], base[carId][part.id]);
      }
    }
    cachedConditions = base;
    return cachedConditions;
  } catch {
    cachedConditions = base;
    return cachedConditions;
  }
}

function writeAllConditions(state: Record<CarEraId, GarageCarCondition>): void {
  cachedConditions = state;
  try {
    if (typeof localStorage === 'undefined') {
      memoryConditions = structuredClone(state);
      return;
    }
    localStorage.setItem(GARAGE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

function readCareerState(): CareerStorageState {
  if (cachedCareer) return cachedCareer;
  const base = createDefaultCareerState();
  try {
    if (typeof localStorage === 'undefined') {
      cachedCareer = structuredClone(memoryCareer ?? base);
      return cachedCareer;
    }
    const raw = localStorage.getItem(GARAGE_CAREER_STORAGE_KEY);
    if (!raw) {
      cachedCareer = base;
      return cachedCareer;
    }
    const parsed = JSON.parse(raw) as Partial<CareerStorageState>;
    if (typeof parsed.credits === 'number' && Number.isFinite(parsed.credits)) {
      base.credits = Math.max(0, Math.round(parsed.credits));
    }
    if (parsed.upgrades && typeof parsed.upgrades === 'object') {
      for (const carId of Object.keys(base.upgrades) as CarEraId[]) {
        const entry = parsed.upgrades[carId];
        if (!entry || typeof entry !== 'object') continue;
        base.upgrades[carId] = {
          aero: clampUpgradeLvl(entry.aero),
          powertrain: clampUpgradeLvl(entry.powertrain),
          brakes: clampUpgradeLvl(entry.brakes),
          tires: clampUpgradeLvl(entry.tires),
        };
      }
    }
    cachedCareer = base;
    return cachedCareer;
  } catch {
    cachedCareer = base;
    return cachedCareer;
  }
}

function writeCareerState(state: CareerStorageState): void {
  cachedCareer = state;
  for (const k of Object.keys(cachedUpgradeMods) as CarEraId[]) {
    delete cachedUpgradeMods[k];
  }
  try {
    if (typeof localStorage === 'undefined') {
      memoryCareer = structuredClone(state);
      return;
    }
    localStorage.setItem(GARAGE_CAREER_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

export function loadGarageCondition(carId: CarEraId): GarageCarCondition {
  return readAllConditions()[carId] ?? readAllConditions()['2026'];
}

export function repairCarPart(carId: CarEraId, partId: GaragePartId): GarageCarCondition {
  const all = readAllConditions();
  all[carId][partId] = 100;
  writeAllConditions(all);
  return all[carId];
}

export function repairAllCarParts(carId: CarEraId): GarageCarCondition {
  const all = readAllConditions();
  for (const part of GARAGE_PARTS) {
    all[carId][part.id] = 100;
  }
  writeAllConditions(all);
  return all[carId];
}

export function simulateCarWearForDiagnostic(carId: CarEraId): GarageCarCondition {
  const all = readAllConditions();
  all[carId] = {
    frontAero: 58,
    rearWing: 74,
    suspension: 66,
    brakes: 52,
    tires: 44,
    powertrain: 79,
    chassis: 68,
  };
  writeAllConditions(all);
  return all[carId];
}

export function recordSessionWear(
  carId: CarEraId,
  params: {
    damagePct: number;
    remainingTireWearPct: number;
    peakBrakeTempC?: number;
    offTrackCount?: number;
    distanceKm?: number;
  }
): GarageCarCondition {
  const all = readAllConditions();
  const c = all[carId];
  const dmg = Math.max(0, params.damagePct);
  const tireUsed = Math.max(0, 100 - params.remainingTireWearPct);
  const distWear = Math.min(8, Math.max(0.5, (params.distanceKm ?? 5) * 0.25));
  const brakeHeatWear = (params.peakBrakeTempC ?? 350) > 780 ? 5 : 2;
  const curbWear = Math.min(8, (params.offTrackCount ?? 0) * 1.5 + distWear * 0.6);

  c.frontAero = clampPct(c.frontAero - dmg * 0.65 - distWear * 0.25, c.frontAero);
  c.rearWing = clampPct(c.rearWing - dmg * 0.35 - distWear * 0.15, c.rearWing);
  c.suspension = clampPct(c.suspension - dmg * 0.45 - curbWear, c.suspension);
  c.brakes = clampPct(c.brakes - brakeHeatWear - distWear * 0.4, c.brakes);
  c.tires = clampPct(c.tires - Math.max(2, tireUsed * 0.55), c.tires);
  c.powertrain = clampPct(c.powertrain - distWear * 0.45, c.powertrain);
  c.chassis = clampPct(c.chassis - dmg * 0.55 - curbWear * 0.5, c.chassis);

  writeAllConditions(all);
  return c;
}

export function getAverageCarConditionPct(cond: GarageCarCondition): number {
  let sum = 0;
  for (const part of GARAGE_PARTS) {
    sum += cond[part.id];
  }
  return Math.round(sum / GARAGE_PARTS.length);
}

export function loadCareerCredits(): number {
  return readCareerState().credits;
}

export function loadCarUpgrades(carId: CarEraId): CarUpgradeLevels {
  const state = readCareerState();
  return state.upgrades[carId] ?? DEFAULT_UPGRADE_LEVELS;
}

export function getUpgradeCost(dept: CarUpgradeDept, currentLevel: number): number {
  const meta = GARAGE_UPGRADE_DEPTS.find((d) => d.dept === dept);
  const base = meta?.baseCost ?? 450;
  return Math.round(base * (1 + currentLevel * 0.65));
}

export function purchaseCarUpgrade(
  carId: CarEraId,
  dept: CarUpgradeDept
): { success: boolean; credits: number; upgrades: CarUpgradeLevels } {
  const state = readCareerState();
  const current = state.upgrades[carId] ?? { ...DEFAULT_UPGRADE_LEVELS };
  const lvl = current[dept] ?? 0;
  if (lvl >= 5) {
    return { success: false, credits: state.credits, upgrades: current };
  }
  const cost = getUpgradeCost(dept, lvl);
  if (state.credits < cost) {
    return { success: false, credits: state.credits, upgrades: current };
  }
  state.credits -= cost;
  state.upgrades[carId] = { ...current, [dept]: lvl + 1 };
  writeCareerState(state);
  return { success: true, credits: state.credits, upgrades: state.upgrades[carId] };
}

export function calculateRaceCredits(params: {
  position: number;
  totalCars: number;
  fastestLap: boolean;
  overtakes: number;
  cleanRace: boolean;
  isGrandPrix: boolean;
}): RaceCreditBreakdown {
  const pos = Math.max(1, params.position);
  const baseFinish = params.isGrandPrix
    ? pos === 1
      ? 1000
      : pos === 2
        ? 760
        : pos === 3
          ? 600
          : Math.max(180, 520 - (pos - 4) * 45)
    : 240;
  const fastestLapBonus = params.fastestLap ? 220 : 0;
  const overtakesBonus = Math.min(400, Math.max(0, params.overtakes) * 45);
  const cleanBonus = params.cleanRace ? 180 : 0;
  return {
    finishBonus: baseFinish,
    fastestLapBonus,
    overtakesBonus,
    cleanBonus,
    total: baseFinish + fastestLapBonus + overtakesBonus + cleanBonus,
  };
}

export function awardRaceCredits(params: {
  position: number;
  totalCars: number;
  fastestLap: boolean;
  overtakes: number;
  cleanRace: boolean;
  isGrandPrix: boolean;
}): { breakdown: RaceCreditBreakdown; balance: number } {
  const breakdown = calculateRaceCredits(params);
  const state = readCareerState();
  state.credits += breakdown.total;
  writeCareerState(state);
  return { breakdown, balance: state.credits };
}

export function getCarUpgradeModifiers(carId: CarEraId): CarUpgradeModifiers {
  const existing = cachedUpgradeMods[carId];
  if (existing) return existing;
  const u = loadCarUpgrades(carId);
  const mods: CarUpgradeModifiers = {
    aeroDownforceMul: 1 + u.aero * 0.025,
    aeroDragMul: 1 - u.aero * 0.012,
    powertrainMul: 1 + u.powertrain * 0.022,
    brakeTorqueMul: 1 + u.brakes * 0.028,
    tireWearMul: Math.max(0.68, 1 - u.tires * 0.055),
  };
  cachedUpgradeMods[carId] = mods;
  return mods;
}

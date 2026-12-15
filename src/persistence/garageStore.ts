import { CarEraId, GarageCarCondition, GaragePartId } from '../types/racing';

export interface GaragePartMeta {
  id: GaragePartId;
  label: string;
  system: string;
  description: string;
  repairActionLabel: string;
}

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

let memoryConditions: Record<CarEraId, GarageCarCondition> | null = null;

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
  fiat: {
    frontAero: 86,
    rearWing: 80,
    suspension: 84,
    brakes: 78,
    tires: 74,
    powertrain: 90,
    chassis: 88,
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

function clampPct(n: unknown, fallback = 100): number {
  if (typeof n !== 'number' || !Number.isFinite(n)) return fallback;
  return Math.max(5, Math.min(100, Math.round(n)));
}

function readAllConditions(): Record<CarEraId, GarageCarCondition> {
  const base = structuredClone(DEFAULT_SEED_CONDITION);
  try {
    if (typeof localStorage === 'undefined') {
      return structuredClone(memoryConditions ?? base);
    }
    const raw = localStorage.getItem(GARAGE_STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<Record<CarEraId, Partial<GarageCarCondition>>>;
    for (const carId of Object.keys(base) as CarEraId[]) {
      const entry = parsed[carId];
      if (!entry || typeof entry !== 'object') continue;
      for (const part of GARAGE_PARTS) {
        base[carId][part.id] = clampPct(entry[part.id], base[carId][part.id]);
      }
    }
    return base;
  } catch {
    return base;
  }
}

function writeAllConditions(state: Record<CarEraId, GarageCarCondition>): void {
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

export function loadGarageCondition(carId: CarEraId): GarageCarCondition {
  return readAllConditions()[carId];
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

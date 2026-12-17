import { CAR_ERAS, getCarEraSpec } from '../data/cars';
import { LIVERIES } from '../data/circuits';
import { CarEraSpec, CarId, CarSpec, RulesetId } from '../types/racing';
import { EraRuleset, getEraRuleset } from './rulesets';

export const CAR_ID_TO_RULESET_ID: Record<CarId, RulesetId> = {
  '2026': 'f1-2026',
  'f1-2007': 'f1-2007',
  lmdh: 'lmdh',
  'gt3-evo': 'gt3-evo',
  'fwd-touring': 'fwd-touring',
  ferrari: 'hypercar-phev',
  porsche: 'gt3-na',
  mclaren: 'supercar-v8',
  bmw: 'touring-i4',
  valkyrie: 'hypercar-v12',
};

export const RULESET_ID_TO_CAR_ID: Record<RulesetId, CarId> = {
  'f1-2026': '2026',
  'f1-2007': 'f1-2007',
  lmdh: 'lmdh',
  'gt3-evo': 'gt3-evo',
  'fwd-touring': 'fwd-touring',
  'hypercar-phev': 'ferrari',
  'gt3-na': 'porsche',
  'supercar-v8': 'mclaren',
  'touring-i4': 'bmw',
  'hypercar-v12': 'valkyrie',
};

export const CAR_RIG_IDS: Record<CarId, string> = {
  '2026': 'jr26',
  'f1-2007': 'lc07',
  lmdh: 'lmdh',
  'gt3-evo': 'gt3evo',
  'fwd-touring': 'fwdcup',
  ferrari: 'sf90xx',
  porsche: 'gt3rs',
  mclaren: '750s',
  bmw: 'e30',
  valkyrie: 'valkyrie',
};

function buildCarSpec(eraSpec: CarEraSpec): CarSpec {
  return {
    id: eraSpec.id,
    displayName: eraSpec.name,
    rulesetId: CAR_ID_TO_RULESET_ID[eraSpec.id],
    rigConfigId: CAR_RIG_IDS[eraSpec.id],
    liveries: LIVERIES,
    eraSpec,
  };
}

export const CAR_CATALOG: Record<CarId, CarSpec> = {
  '2026': buildCarSpec(getCarEraSpec('2026')),
  'f1-2007': buildCarSpec(getCarEraSpec('f1-2007')),
  lmdh: buildCarSpec(getCarEraSpec('lmdh')),
  'gt3-evo': buildCarSpec(getCarEraSpec('gt3-evo')),
  'fwd-touring': buildCarSpec(getCarEraSpec('fwd-touring')),
  ferrari: buildCarSpec(getCarEraSpec('ferrari')),
  porsche: buildCarSpec(getCarEraSpec('porsche')),
  mclaren: buildCarSpec(getCarEraSpec('mclaren')),
  bmw: buildCarSpec(getCarEraSpec('bmw')),
  valkyrie: buildCarSpec(getCarEraSpec('valkyrie')),
};

export const CAR_SPECS: readonly CarSpec[] = CAR_ERAS.map((era) => CAR_CATALOG[era.id]);

export function resolveRulesetIdForCar(carId: CarId): RulesetId {
  return CAR_ID_TO_RULESET_ID[carId] ?? 'f1-2026';
}

export function resolveCarIdForRuleset(rulesetId: RulesetId): CarId {
  return RULESET_ID_TO_CAR_ID[rulesetId] ?? '2026';
}

export function getCarSpec(carId: CarId): CarSpec {
  return CAR_CATALOG[carId] ?? CAR_CATALOG['2026'];
}

export function getRulesetById(rulesetId: RulesetId): EraRuleset {
  return getEraRuleset(resolveCarIdForRuleset(rulesetId));
}

export { getCarEraSpec, getEraRuleset };

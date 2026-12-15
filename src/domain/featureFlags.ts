import { CarEraId, CarEraSpec, CircuitMeta } from '../types/racing';

export const FEATURE_NON_F1_CARS = true;
export const FEATURE_FANTASY_TRACKS = false;

export function getVisibleCarEras(allCars: readonly CarEraSpec[]): CarEraSpec[] {
  const withMesh = allCars.filter((car) => car.id !== 'valkyrie');
  return FEATURE_NON_F1_CARS ? withMesh : withMesh.filter((car) => car.id === '2026');
}

export function getVisibleCircuits(allCircuits: readonly CircuitMeta[]): CircuitMeta[] {
  return FEATURE_FANTASY_TRACKS
    ? [...allCircuits]
    : allCircuits.filter((circuit) => !circuit.isCustom);
}

export function resolveActiveCarEra(eraId: CarEraId): CarEraId {
  if (eraId === 'valkyrie') return '2026';
  if (!FEATURE_NON_F1_CARS && eraId !== '2026') {
    return '2026';
  }
  return eraId;
}

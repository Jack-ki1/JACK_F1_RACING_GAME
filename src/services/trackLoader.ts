import { CircuitMeta, TrackData } from '../types/racing';
import {
  clearTrackCache,
  getCircuitLoadStatus,
  loadValidatedTrack,
  TrackUnavailableError,
} from '../track/TrackLoader';

export { clearTrackCache, getCircuitLoadStatus, TrackUnavailableError };

export async function loadTrackData(circuit: CircuitMeta): Promise<TrackData> {
  return loadValidatedTrack(circuit);
}

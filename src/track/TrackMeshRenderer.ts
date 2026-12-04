import { ProceduralTexturePack } from '../engine/proceduralTextures';
import { TrackAssetPool } from '../engine/trackAssetPool';
import { buildTrackScene, TrackSceneHandle } from '../engine/trackMeshBuilder';
import { TrackData } from '../types/racing';

export type { TrackSceneHandle };

/**
 * Clean adapter boundary from canonical TrackData into the Three.js scenery builder.
 */
export function renderTrackAssetScene(
  track: TrackData,
  textures: ProceduralTexturePack,
  pool?: TrackAssetPool
): TrackSceneHandle {
  return buildTrackScene(track, textures, pool);
}

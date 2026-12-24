import * as THREE from 'three';
import { VehicleAuthoritativeState } from '../../domain/vehicleState';
import { CameraMode, EngineAudioVoice, GameMode, TrackData, WeatherMode } from '../../types/racing';
import { NearbyAudioCar, ProceduralAudioEngine } from '../audioEngine';
import { InputService } from './InputService';
import { emitExhaustBackfire } from '../../rendering/Effects';
import { RaceParticleSystem } from '../particleSystem';

export class AudioService {
  public readonly engine = new ProceduralAudioEngine();

  private prevAudioGear = 1;
  private prevAudioDrsOpen = false;
  private prevAudioThrottle = 0;
  private lastBackfireMs = 0;

  private nearbyAudioCars: NearbyAudioCar[] = [
    { distSq: 0, dx: 0, dy: 0, dz: 0, speedMs: 0, rpmRatio: 0.4, closingRateMs: 0 },
    { distSq: 0, dx: 0, dy: 0, dz: 0, speedMs: 0, rpmRatio: 0.4, closingRateMs: 0 },
    { distSq: 0, dx: 0, dy: 0, dz: 0, speedMs: 0, rpmRatio: 0.4, closingRateMs: 0 },
  ];
  private nearbyAudioSlice: NearbyAudioCar[] = [];
  private cachedGrandstandTrackId: string | null = null;
  private grandstandCoordsXZ: number[] = [];
  private landmarkCoordsXZ: number[] = [];

  public unlock(): void {
    this.engine.unlock();
  }

  public setVolumes(
    master: number,
    engineVol: number,
    sfx: number,
    env: number
  ): void {
    this.engine.setVolumes(master, engineVol, sfx, env);
  }

  public setVoice(voice: EngineAudioVoice): void {
    this.engine.setVoice(voice);
  }

  public setMuted(mute: boolean): void {
    this.engine.setMuted(mute);
  }

  public toggleMute(): boolean {
    return this.engine.toggleMute();
  }

  public isMuted(): boolean {
    return this.engine.isMuted();
  }

  public playStartLightBeep(green: boolean): void {
    this.engine.playStartLightBeep(green);
  }

  public playPitWheelGun(): void {
    this.engine.playPitWheelGun();
  }

  public playImpact(strength: number, sideBias?: number): void {
    this.engine.playImpact(strength, sideBias);
  }

  public playRadioStatic(): void {
    this.engine.playRadioStatic();
  }

  public playSpotterCalloutTone(side: 'left' | 'right'): void {
    this.engine.playSpotterCalloutTone(side);
  }

  public updatePaused(): void {
    this.engine.update(0.2, 0, 0, 0, false, false, false, { menuAmbient: false });
  }

  private ensureAcousticCache(track: TrackData | null | undefined): void {
    if (!track?.design || track.samples.length === 0) return;
    if (this.cachedGrandstandTrackId === track.circuit.id) return;
    this.cachedGrandstandTrackId = track.circuit.id;
    this.grandstandCoordsXZ.length = 0;
    this.landmarkCoordsXZ.length = 0;
    const n = track.samples.length;
    for (let i = 0; i < track.design.anchors.length; i++) {
      const anchor = track.design.anchors[i];
      if (anchor.type !== 'grandstand' && anchor.type !== 'landmark') continue;
      const idx = Math.floor((((anchor.t % 1) + 1) % 1) * n) % n;
      const sp = track.samples[idx];
      const wx = sp.position.x + sp.right.x * anchor.side * 16;
      const wz = sp.position.z + sp.right.z * anchor.side * 16;
      if (anchor.type === 'grandstand') {
        this.grandstandCoordsXZ.push(wx, wz);
      } else {
        this.landmarkCoordsXZ.push(wx, wz);
      }
    }
  }

  private computeNearestProx(coordsXZ: number[], camPos: THREE.Vector3, maxRadius: number): number {
    if (coordsXZ.length === 0) return 0;
    let minDistSq = 1e9;
    for (let i = 0; i < coordsXZ.length; i += 2) {
      const dx = coordsXZ[i] - camPos.x;
      const dz = coordsXZ[i + 1] - camPos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < minDistSq) minDistSq = d2;
    }
    if (minDistSq > maxRadius * maxRadius) return 0;
    return Math.max(0, Math.min(1, 1 - Math.sqrt(minDistSq) / maxRadius));
  }

  private computeCrowdProximity(track: TrackData | null | undefined, camPos: THREE.Vector3): number {
    this.ensureAcousticCache(track);
    return this.computeNearestProx(this.grandstandCoordsXZ, camPos, 160);
  }

  private computeEnclosureFactor(
    track: TrackData | null | undefined,
    camPos: THREE.Vector3,
    inPitLane: boolean,
    crowdProx: number
  ): number {
    if (inPitLane) return 0.85;
    this.ensureAcousticCache(track);
    const landmarkProx = this.computeNearestProx(this.landmarkCoordsXZ, camPos, 110);
    const streetBase = track?.design?.venueType === 'street_circuit' ? 0.48 : 0.0;
    return Math.max(0, Math.min(1, streetBase + crowdProx * 0.42 + landmarkProx * 0.24));
  }

  public syncFrame(params: {
    nowMs: number;
    audioLive: boolean;
    raceStarted: boolean;
    gear: number;
    rpmRatio: number;
    throttleAmount: number;
    speedMs: number;
    slipAmount: number;
    onCurb: boolean;
    ersActive: boolean;
    drsOpen: boolean;
    slipstreamGainKmh: number;
    inPitLane: boolean;
    pitLimiterActive?: boolean;
    weather: WeatherMode;
    surface: VehicleAuthoritativeState['surface'] | undefined;
    cameraMode: CameraMode;
    phase: string;
    raceMode: GameMode;
    rivalsVisible: boolean;
    rivalVehicles: readonly VehicleAuthoritativeState[];
    camPos: THREE.Vector3;
    camForward?: THREE.Vector3;
    playerPos: THREE.Vector3;
    playerForward: THREE.Vector3;
    particles: RaceParticleSystem;
    inputService: InputService;
    track?: TrackData | null;
  }): void {
    const {
      nowMs,
      audioLive,
      raceStarted,
      gear,
      rpmRatio,
      throttleAmount,
      speedMs,
      slipAmount,
      onCurb,
      ersActive,
      drsOpen,
      slipstreamGainKmh,
      inPitLane,
      pitLimiterActive,
      weather,
      surface,
      cameraMode,
      phase,
      raceMode,
      rivalsVisible,
      rivalVehicles,
      camPos,
      playerPos,
      playerForward,
      particles,
      inputService,
    } = params;

    const speedKmh = Math.abs(speedMs) * 3.6;

    if (audioLive && raceStarted) {
      if (gear !== this.prevAudioGear && speedKmh > 12) {
        this.engine.playGearShift(gear > this.prevAudioGear);
      }
      const isDownshiftPop = gear < this.prevAudioGear && rpmRatio > 0.55 && speedKmh > 65;
      const isOverrunPop =
        this.prevAudioThrottle > 0.55 && throttleAmount < 0.14 && rpmRatio > 0.58 && speedKmh > 95;
      if ((isDownshiftPop || isOverrunPop) && nowMs - this.lastBackfireMs > 145) {
        this.lastBackfireMs = nowMs;
        this.engine.playExhaustBackfire(isDownshiftPop ? 0.85 : 0.65);
        emitExhaustBackfire({
          particles,
          pos: playerPos,
          forward: playerForward,
          speedMs,
        });
      }
      if (drsOpen !== this.prevAudioDrsOpen) {
        this.engine.playDrsToggle(drsOpen);
      }
      if (onCurb && speedKmh > 45) {
        inputService.triggerRumble(0.18, 0.34, 85);
      } else if (slipAmount > 0.52 && speedKmh > 55) {
        inputService.triggerRumble(0.08, Math.min(0.55, slipAmount * 0.6), 85);
      }
    }
    this.prevAudioGear = gear;
    this.prevAudioDrsOpen = drsOpen;
    this.prevAudioThrottle = throttleAmount;

    this.nearbyAudioSlice.length = 0;
    if (audioLive && raceMode === 'grandprix' && rivalsVisible) {
      let used = 0;
      for (let i = 0; i < rivalVehicles.length; i++) {
        const rival = rivalVehicles[i];
        const dx = rival.x - camPos.x;
        const dy = rival.y - camPos.y;
        const dz = rival.z - camPos.z;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq > 85 * 85 || dSq < 0.5) continue;
        const invD = 1 / Math.sqrt(dSq);
        const rVx = Math.sin(rival.heading) * rival.forwardSpeedMs;
        const rVz = Math.cos(rival.heading) * rival.forwardSpeedMs;
        const pVx = playerForward.x * speedMs;
        const pVz = playerForward.z * speedMs;
        const closingRateMs = ((pVx - rVx) * dx + (pVz - rVz) * dz) * invD;
        if (used < 3) {
          const slot = this.nearbyAudioCars[used++];
          slot.distSq = dSq;
          slot.dx = dx;
          slot.dy = dy;
          slot.dz = dz;
          slot.speedMs = Math.abs(rival.forwardSpeedMs);
          slot.rpmRatio = rival.rpmRatio;
          slot.closingRateMs = closingRateMs;
        } else {
          let maxIdx = 0;
          if (this.nearbyAudioCars[1].distSq > this.nearbyAudioCars[maxIdx].distSq) maxIdx = 1;
          if (this.nearbyAudioCars[2].distSq > this.nearbyAudioCars[maxIdx].distSq) maxIdx = 2;
          if (dSq < this.nearbyAudioCars[maxIdx].distSq) {
            const slot = this.nearbyAudioCars[maxIdx];
            slot.distSq = dSq;
            slot.dx = dx;
            slot.dy = dy;
            slot.dz = dz;
            slot.speedMs = Math.abs(rival.forwardSpeedMs);
            slot.rpmRatio = rival.rpmRatio;
            slot.closingRateMs = closingRateMs;
          }
        }
      }
      for (let k = 0; k < used; k++) {
        this.nearbyAudioSlice.push(this.nearbyAudioCars[k]);
      }
    }

    const listenerFwd = params.camForward ?? playerForward;
    const crowdProximity = this.computeCrowdProximity(params.track, camPos);
    const enclosureFactor = this.computeEnclosureFactor(params.track, camPos, inPitLane, crowdProximity);

    this.engine.update(rpmRatio, throttleAmount, speedKmh, slipAmount, onCurb, ersActive, audioLive, {
      weather,
      surface,
      inPitLane,
      pitLimiterActive,
      preStart: phase === 'racing' && !raceStarted,
      drsOpen,
      slipstreamGainKmh,
      cameraMode,
      nearbyCars: this.nearbyAudioSlice,
      camForwardX: listenerFwd.x,
      camForwardZ: listenerFwd.z,
      crowdProximity,
      enclosureFactor,
      menuAmbient: phase === 'home' || phase === 'menu',
    });
  }

  public dispose(): void {
    this.engine.dispose();
  }
}

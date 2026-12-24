import { SurfaceMaterial } from '../domain/vehicleState';
import { resolveWeatherProfile } from '../domain/weather';
import { CameraMode, EngineAudioVoice, WeatherMode } from '../types/racing';
import { getCarSoundProfile } from './carSoundProfiles';

export interface NearbyAudioCar {
  distSq: number;
  dx: number;
  dy: number;
  dz: number;
  speedMs: number;
  rpmRatio: number;
  closingRateMs: number;
}

export interface AudioEnvOptions {
  weather?: WeatherMode;
  surface?: SurfaceMaterial;
  inPitLane?: boolean;
  pitLimiterActive?: boolean;
  preStart?: boolean;
  drsOpen?: boolean;
  slipstreamGainKmh?: number;
  cameraMode?: CameraMode;
  nearbyCars?: NearbyAudioCar[];
  camForwardX?: number;
  camForwardZ?: number;
  crowdProximity?: number;
  enclosureFactor?: number;
  menuAmbient?: boolean;
}

interface SpatialAiVoice {
  osc: OscillatorNode;
  subOsc: OscillatorNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  panner: PannerNode;
  sampleSource?: AudioBufferSourceNode;
  sampleGain?: GainNode;
}

type EngineBandKey = 'idle' | 'low' | 'mid' | 'high' | 'limiter';

interface SampleBandNodes {
  onSource: AudioBufferSourceNode | null;
  offSource: AudioBufferSourceNode | null;
  onGain: GainNode;
  offGain: GainNode;
}

const ENGINE_BAND_KEYS: readonly EngineBandKey[] = ['idle', 'low', 'mid', 'high', 'limiter'];
const ENGINE_BAND_CENTERS: Record<EngineBandKey, number> = {
  idle: 0.08,
  low: 0.30,
  mid: 0.54,
  high: 0.78,
  limiter: 0.94,
};

interface AudioManifest {
  version: number;
  samples: Record<string, string>;
}

export class ProceduralAudioEngine {
  private ctx: AudioContext | null = null;
  private masterCompressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;

  // Separate buses (engine, tyres/surface, ambience/env, UI/signals)
  private masterHighpass: BiquadFilterNode | null = null;
  private engineBusGain: GainNode | null = null;
  private engineDuckGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private tyresBusGain: GainNode | null = null;
  private envBusGain: GainNode | null = null;
  private uiBusGain: GainNode | null = null;

  // Dynamic procedural stereo acoustic reflection reverb (pit walls, grandstands, street canyons)
  private reverbConvolver: ConvolverNode | null = null;
  private reverbSendGain: GainNode | null = null;
  private reverbWetGain: GainNode | null = null;

  // Multi-layer engine voice oscillators & acoustic filters
  private oscSaw: OscillatorNode | null = null;
  private oscTri: OscillatorNode | null = null;
  private triBankGain: GainNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private subGain: GainNode | null = null;
  private oscTurbo: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;
  private turboAirFilter: BiquadFilterNode | null = null;
  private turboAirGain: GainNode | null = null;
  private oscFan: OscillatorNode | null = null;
  private fanGain: GainNode | null = null;
  private oscElectric: OscillatorNode | null = null;
  private oscElectricHarm: OscillatorNode | null = null;
  private electricGain: GainNode | null = null;
  private electricHarmGain: GainNode | null = null;
  private oscGearbox: OscillatorNode | null = null;
  private gearboxGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private formantFilter: BiquadFilterNode | null = null;
  private formantGain: GainNode | null = null;
  private formant2Filter: BiquadFilterNode | null = null;
  private formant2Gain: GainNode | null = null;
  private intakeFilter: BiquadFilterNode | null = null;
  private intakeGain: GainNode | null = null;

  private screechGain: GainNode | null = null;
  private screechFilter: BiquadFilterNode | null = null;
  private curbGain: GainNode | null = null;
  private curbOsc: OscillatorNode | null = null;
  private curbFilter: BiquadFilterNode | null = null;
  private curbSlapOsc: OscillatorNode | null = null;
  private curbSlapFilter: BiquadFilterNode | null = null;
  private curbSlapGain: GainNode | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;

  // Surface audio layers sharing noiseSource
  private roadFilter: BiquadFilterNode | null = null;
  private roadGain: GainNode | null = null;
  private wetRollFilter: BiquadFilterNode | null = null;
  private wetRollGain: GainNode | null = null;
  private puddleFilter: BiquadFilterNode | null = null;
  private puddleGain: GainNode | null = null;
  private gravelFilter: BiquadFilterNode | null = null;
  private gravelGain: GainNode | null = null;

  // Environmental ambience nodes sharing noiseSource
  private cockpitFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private ambientDuckGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private rainLowFilter: BiquadFilterNode | null = null;
  private rainLowGain: GainNode | null = null;
  private crowdFilter: BiquadFilterNode | null = null;
  private crowdGain: GainNode | null = null;

  // Cycle-locked Opus sample loop bank (lazy-loaded per active voice)
  private manifestSamples: Record<string, string> = {};
  private sampleBuffers = new Map<string, AudioBuffer>();
  private loadingSampleKeys = new Set<string>();
  private loadedVoiceLoops: EngineAudioVoice | null = null;
  private sampleEngineBus: GainNode | null = null;
  private sampleBandNodes: Partial<Record<EngineBandKey, SampleBandNodes>> = {};
  private sampleEngineActive = false;
  private sampleLoadStarted = false;
  private sampleTyreAsphaltGain: GainNode | null = null;
  private sampleTyreGravelGain: GainNode | null = null;
  private sampleTyreWetGain: GainNode | null = null;
  private sampleWindGain: GainNode | null = null;
  private sampleCrowdGain: GainNode | null = null;
  private sampleLoopSources: AudioBufferSourceNode[] = [];

  // Spatialized 3D AI opponent engine voices (max 3 closest)
  private spatialVoices: SpatialAiVoice[] = [];

  // Engine harmonic periodic waves per car voice
  private periodicWaves: Partial<Record<EngineAudioVoice, PeriodicWave>> = {};

  private muted = false;
  private initialized = false;
  private disposed = false;
  private masterVol = 0.85;
  private engineVol = 0.85;
  private sfxVol = 0.9;
  private envVol = 0.9;
  private voice: EngineAudioVoice = 'v6_hybrid';
  private appliedVoice: EngineAudioVoice | null = null;
  private shiftDipUntil = 0;
  private prevThrottleForLift = 0;
  private liftSurgeUntil = 0;
  private nextPitLimiterBeepAt = 0;
  private oscDuckSmooth = 1.0;
  private engineDuckUntil = 0;
  private lastOverrunCrackleAt = 0;

  public setVoice(voice: EngineAudioVoice): void {
    const changed = this.voice !== voice;
    this.voice = voice;
    this.applyPeriodicWave();
    if (changed && this.ctx && this.initialized) {
      void this.ensureVoiceSampleBankLoaded(this.ctx, voice);
    }
  }

  private applyPeriodicWave(): void {
    if (!this.ctx || !this.oscSaw || this.appliedVoice === this.voice) return;
    const wave = this.periodicWaves[this.voice];
    if (wave) {
      this.oscSaw.setPeriodicWave(wave);
      this.appliedVoice = this.voice;
    }
  }

  public unlock(): void {
    if (!this.initialized) {
      this.init();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setVolumes(
    master: number,
    engine: number,
    sfx: number,
    env?: number
  ): void {
    this.masterVol = Number.isFinite(master) ? Math.max(0, master) : 0.85;
    this.engineVol = Number.isFinite(engine) ? Math.max(0, engine) : 0.85;
    this.sfxVol = Number.isFinite(sfx) ? Math.max(0, sfx) : 0.9;
    if (env !== undefined && Number.isFinite(env)) {
      this.envVol = Math.max(0, env);
    }
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : 0.62 * this.masterVol,
        this.ctx.currentTime,
        0.04
      );
    }
    if (this.ctx && this.engineBusGain) {
      this.engineBusGain.gain.setTargetAtTime(this.engineVol, this.ctx.currentTime, 0.04);
    }
    if (this.ctx && this.tyresBusGain) {
      this.tyresBusGain.gain.setTargetAtTime(this.sfxVol, this.ctx.currentTime, 0.04);
    }
    if (this.ctx && this.uiBusGain) {
      this.uiBusGain.gain.setTargetAtTime(this.sfxVol, this.ctx.currentTime, 0.04);
    }
    if (this.ctx && this.envBusGain) {
      this.envBusGain.gain.setTargetAtTime(this.envVol, this.ctx.currentTime, 0.05);
    }
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(
        mute ? 0 : 0.62 * this.masterVol,
        this.ctx.currentTime,
        0.04
      );
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  private duckEngine(depth: number, holdSec: number, attackSec = 0.012): void {
    if (!this.ctx || !this.engineDuckGain) return;
    const now = this.ctx.currentTime;
    const target = Math.max(0.28, Math.min(1.0, depth));
    this.engineDuckUntil = Math.max(this.engineDuckUntil, now + holdSec);
    this.engineDuckGain.gain.cancelScheduledValues(now);
    this.engineDuckGain.gain.setTargetAtTime(target, now, attackSec);
  }

  public playStartLightBeep(isGo: boolean): void {
    if (this.muted || this.sfxVol <= 0.001 || !this.ctx || !this.uiBusGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    this.duckEngine(isGo ? 0.56 : 0.72, isGo ? 0.32 : 0.14, 0.01);

    // Warm dual-harmonic race control beep (fundamental + subtle harmonic sheen)
    const freqs = isGo ? [880, 1318.5] : [440, 880];
    const gains = isGo ? [0.34, 0.12] : [0.32, 0.07];
    const dur = isGo ? 0.38 : 0.16;
    for (let i = 0; i < freqs.length; i++) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = i === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freqs[i], now);
      g.gain.setValueAtTime(0.001, now);
      g.gain.exponentialRampToValueAtTime(gains[i], now + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(g);
      g.connect(this.uiBusGain);
      osc.start(now);
      osc.stop(now + dur + 0.025);
    }
  }

  public playPitWheelGun(): void {
    if (this.muted || this.sfxVol <= 0.001 || !this.ctx || !this.uiBusGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    this.duckEngine(0.65, 0.34, 0.015);

    // Pneumatic triple-burst impact wrench ("bzz-bzz-bzz") with metallic air hiss
    const bursts = [
      { t: 0.0, dur: 0.085, f0: 240, f1: 680, g: 0.24 },
      { t: 0.11, dur: 0.095, f0: 280, f1: 780, g: 0.28 },
      { t: 0.23, dur: 0.075, f0: 320, f1: 860, g: 0.22 },
    ];
    for (let i = 0; i < bursts.length; i++) {
      const b = bursts[i];
      const t0 = now + b.t;
      const osc = this.ctx.createOscillator();
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(b.f1 * 1.6, t0);
      bp.Q.value = 1.6;
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(b.f0, t0);
      osc.frequency.exponentialRampToValueAtTime(b.f1, t0 + b.dur * 0.65);
      osc.frequency.exponentialRampToValueAtTime(b.f0 * 1.15, t0 + b.dur);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(b.g, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + b.dur);
      osc.connect(bp);
      bp.connect(g);
      g.connect(this.uiBusGain);
      osc.start(t0);
      osc.stop(t0 + b.dur + 0.015);

      if (this.noiseBuffer) {
        const nSrc = this.ctx.createBufferSource();
        nSrc.buffer = this.noiseBuffer;
        const nBp = this.ctx.createBiquadFilter();
        nBp.type = 'bandpass';
        nBp.frequency.setValueAtTime(2600 + i * 280, t0);
        nBp.Q.value = 1.9;
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(0.001, t0);
        ng.gain.linearRampToValueAtTime(b.g * 0.55, t0 + 0.008);
        ng.gain.exponentialRampToValueAtTime(0.001, t0 + b.dur);
        nSrc.connect(nBp);
        nBp.connect(ng);
        ng.connect(this.uiBusGain);
        nSrc.start(t0, ((i * 0.17) + 0.05) % 0.6, b.dur + 0.015);
      }
    }
  }

  public playImpact(strength = 0.6, sideBias = 0): void {
    if (this.muted || this.sfxVol <= 0.001 || strength <= 0.001 || !this.ctx || !this.uiBusGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const s = Math.max(0.08, Math.min(1, strength));
    if (s > 0.25) {
      this.duckEngine(1.0 - s * 0.52, 0.12 + s * 0.22, 0.008);
    }

    const dest: AudioNode = this.ctx.createStereoPanner
      ? (() => {
          const p = this.ctx.createStereoPanner();
          p.pan.value = Math.max(-0.85, Math.min(0.85, sideBias));
          p.connect(this.uiBusGain);
          return p;
        })()
      : this.uiBusGain;

    // Low chassis/barrier thump scaled by severity
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    const thumpDur = 0.13 + s * 0.13;
    osc.frequency.setValueAtTime(175 - s * 42, now);
    osc.frequency.exponentialRampToValueAtTime(32 + (1 - s) * 18, now + thumpDur);
    g.gain.setValueAtTime(Math.max(0.004, Math.min(0.68, s * 0.58)), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + thumpDur + 0.02);
    osc.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + thumpDur + 0.04);

    // Carbon-composite/metallic crunch burst scaled by severity
    if (this.noiseBuffer) {
      const nSrc = this.ctx.createBufferSource();
      nSrc.buffer = this.noiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(720 + s * 1650, now);
      lp.frequency.exponentialRampToValueAtTime(320, now + 0.1 + s * 0.14);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(Math.max(0.004, Math.min(0.55, s * 0.48)), now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.11 + s * 0.14);
      nSrc.connect(lp);
      lp.connect(ng);
      ng.connect(dest);
      nSrc.start(now, (now * 0.13) % 0.4, 0.14 + s * 0.16);
    }
  }

  public playGearShift(isUpshift: boolean): void {
    if (this.muted || !this.ctx || !this.uiBusGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const profile = getCarSoundProfile(this.voice);
    const dipDuration =
      profile.shiftStyle === 'seamless_f1'
        ? isUpshift ? 0.036 : 0.048
        : profile.shiftStyle === 'isr_single_clutch'
          ? isUpshift ? 0.085 : 0.072
          : isUpshift ? 0.115 : 0.095;
    this.shiftDipUntil = now + dipDuration;
    if (this.engineGain) {
      this.engineGain.gain.cancelScheduledValues(now);
      this.engineGain.gain.setTargetAtTime(0.025, now, 0.01);
    }

    const customBuf = this.sampleBuffers.get(isUpshift ? 'gear_upshift' : 'gear_downshift');
    if (customBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = customBuf;
      const sg = this.ctx.createGain();
      sg.gain.value = 0.24;
      src.connect(sg);
      sg.connect(this.uiBusGain);
      src.start(now);
      return;
    }

    if (this.sfxVol <= 0.001) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    if (isUpshift) {
      if (profile.shiftStyle === 'gated_manual') {
        // Mechanical metallic dog-leg gate clack + clutch drop
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(1180, now);
        osc.frequency.exponentialRampToValueAtTime(420, now + 0.024);
        g.gain.setValueAtTime(0.22, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.036);
        osc.connect(g);
        g.connect(this.uiBusGain);
        osc.start(now);
        osc.stop(now + 0.042);

        const clack2 = this.ctx.createOscillator();
        const g2 = this.ctx.createGain();
        clack2.type = 'triangle';
        clack2.frequency.setValueAtTime(1420, now + 0.055);
        clack2.frequency.exponentialRampToValueAtTime(510, now + 0.078);
        g2.gain.setValueAtTime(0.001, now);
        g2.gain.setValueAtTime(0.24, now + 0.055);
        g2.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
        clack2.connect(g2);
        g2.connect(this.uiBusGain);
        clack2.start(now + 0.055);
        clack2.stop(now + 0.098);
        if (profile.wastegateStyle !== 'none') {
          this.liftSurgeUntil = Math.max(this.liftSurgeUntil, now + 0.28);
        }
      } else {
        // Crisp F1 seamless ignition-cut "brap" or violent Aventador ISR single-clutch gunshot snap
        const isIsr = profile.shiftStyle === 'isr_single_clutch';
        const isF1 = profile.shiftStyle === 'seamless_f1';
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(isIsr ? 215 : isF1 ? 195 : 175, now);
        osc.frequency.exponentialRampToValueAtTime(isIsr ? 52 : 70, now + (isIsr ? 0.075 : 0.045));
        g.gain.setValueAtTime(isIsr ? 0.36 : isF1 ? 0.26 : 0.24, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + (isIsr ? 0.085 : 0.055));
        osc.connect(g);
        g.connect(this.uiBusGain);
        osc.start(now);
        osc.stop(now + (isIsr ? 0.092 : 0.06));
        if (this.noiseBuffer) {
          const crackSrc = this.ctx.createBufferSource();
          crackSrc.buffer = this.noiseBuffer;
          const crackFilter = this.ctx.createBiquadFilter();
          crackFilter.type = 'bandpass';
          crackFilter.frequency.setValueAtTime(isIsr ? 920 : isF1 ? 1120 : 680, now);
          crackFilter.Q.value = isIsr ? 1.2 : isF1 ? 1.9 : 1.7;
          const crackGain = this.ctx.createGain();
          crackGain.gain.setValueAtTime(isIsr ? 0.34 : isF1 ? 0.24 : 0.22, now);
          crackGain.gain.exponentialRampToValueAtTime(0.001, now + (isIsr ? 0.07 : 0.038));
          crackSrc.connect(crackFilter);
          crackFilter.connect(crackGain);
          crackGain.connect(this.uiBusGain);
          crackSrc.start(now, (now * 0.21) % 0.5, isIsr ? 0.075 : 0.044);
        }
      }
    } else {
      // Crisp throttle-blip rev-match bark on downshift
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(145, now);
      osc.frequency.exponentialRampToValueAtTime(profile.shiftStyle === 'seamless_f1' ? 290 : 235, now + 0.048);
      osc.frequency.exponentialRampToValueAtTime(165, now + 0.088);
      g.gain.setValueAtTime(0.22, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.098);
      osc.connect(g);
      g.connect(this.uiBusGain);
      osc.start(now);
      osc.stop(now + 0.105);
    }
  }

  public playDrsToggle(open: boolean): void {
    if (this.muted || this.sfxVol <= 0.001 || !this.ctx || !this.uiBusGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const drsBuf = this.sampleBuffers.get('drs_click');
    if (drsBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = drsBuf;
      src.playbackRate.value = open ? 1.05 : 0.92;
      const g = this.ctx.createGain();
      g.gain.value = 0.28;
      src.connect(g);
      g.connect(this.uiBusGain);
      src.start(now);
      return;
    }

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(open ? 620 : 880, now);
    osc.frequency.exponentialRampToValueAtTime(open ? 1040 : 480, now + 0.08);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.2, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.098);
    osc.connect(g);
    g.connect(this.uiBusGain);
    osc.start(now);
    osc.stop(now + 0.105);
  }

  public playExhaustBackfire(intensity = 0.7): void {
    if (this.muted || this.sfxVol <= 0.001 || !this.ctx || !this.uiBusGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const clamped = Math.min(1, Math.max(0.2, intensity));
    const dest = this.uiBusGain;

    // Low exhaust pressure thump
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(118 + clamped * 26, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.08);
    og.gain.setValueAtTime(0.001, now);
    og.gain.linearRampToValueAtTime(0.28 * clamped, now + 0.005);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    osc.connect(og);
    og.connect(dest);
    osc.start(now);
    osc.stop(now + 0.09);

    // Bandpassed overrun crackle noise burst
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(760 + ((now * 193) % 440), now);
      bp.Q.value = 1.6;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.001, now);
      ng.gain.linearRampToValueAtTime(0.36 * clamped, now + 0.004);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(dest);
      src.start(now, (now * 0.37) % 0.45, 0.085);
    }
  }

  public playRadioStatic(): void {
    if (this.muted || this.sfxVol <= 0.001 || !this.ctx || !this.uiBusGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const staticBuf = this.sampleBuffers.get('radio_static');
    if (staticBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = staticBuf;
      const g = this.ctx.createGain();
      g.gain.value = 0.16;
      src.connect(g);
      g.connect(this.uiBusGain);
      src.start(now);
      return;
    }
    if (!this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1950, now);
    bp.Q.value = 2.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.08, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.uiBusGain);
    src.start(now, 0.1, 0.13);
  }

  public playSpotterCalloutTone(side: 'left' | 'right'): void {
    if (this.muted || this.sfxVol <= 0.001 || !this.ctx || !this.uiBusGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    const panner = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(side === 'left' ? 740 : 920, now);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g);
    if (panner) {
      panner.pan.value = side === 'left' ? -0.75 : 0.75;
      g.connect(panner);
      panner.connect(this.uiBusGain);
    } else {
      g.connect(this.uiBusGain);
    }
    osc.start(now);
    osc.stop(now + 0.13);
  }

  private playPitLimiterBeep(now: number): void {
    if (this.muted || !this.ctx || !this.uiBusGain) return;
    const buf = this.sampleBuffers.get('pit_limiter');
    if (buf) {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const g = this.ctx.createGain();
      g.gain.value = 0.22;
      src.connect(g);
      g.connect(this.uiBusGain);
      src.start(now);
      return;
    }
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(980, now);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.18, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(g);
    g.connect(this.uiBusGain);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  private buildHarmonicWaves(ctx: AudioContext): void {
    const voices: EngineAudioVoice[] = [
      'v6_hybrid',
      'v8_na_19k',
      'v8_gt3',
      'v8_lmdh',
      'v8_tt',
      'flat6_na',
      'v12_na',
      'i4_na',
      'v10_hybrid',
    ];
    for (const v of voices) {
      const profile = getCarSoundProfile(v);
      const partials = profile.harmonics;
      const real = new Float32Array(partials.length + 1);
      const imag = new Float32Array(partials.length + 1);
      for (let i = 0; i < partials.length; i++) {
        imag[i + 1] = partials[i];
      }
      this.periodicWaves[v] = ctx.createPeriodicWave(real, imag, { disableNormalization: false });
    }
  }

  private async fetchAndDecodeSample(ctx: AudioContext, key: string, url: string): Promise<void> {
    if (this.sampleBuffers.has(key) || this.loadingSampleKeys.has(key) || !url) return;
    this.loadingSampleKeys.add(key);
    try {
      const audioRes = await fetch(url, { cache: 'force-cache' });
      if (!audioRes.ok) return;
      const buf = await audioRes.arrayBuffer();
      if (this.disposed) return;
      const decoded = await ctx.decodeAudioData(buf);
      if (this.disposed) return;
      this.sampleBuffers.set(key, decoded);
    } catch {
      // Skip individual file cleanly; procedural fallback remains seamless
    } finally {
      this.loadingSampleKeys.delete(key);
    }
  }

  private async ensureVoiceSampleBankLoaded(ctx: AudioContext, voice: EngineAudioVoice): Promise<void> {
    if (this.disposed || typeof fetch !== 'function') return;
    if (Object.keys(this.manifestSamples).length === 0) return;

    const neededBands: string[] = [...ENGINE_BAND_KEYS, 'off'];
    const voiceTasks = neededBands.map(async (band) => {
      const key = `${voice}__${band}`;
      const url = this.manifestSamples[key];
      if (typeof url === 'string' && url) {
        await this.fetchAndDecodeSample(ctx, key, url);
      }
    });
    await Promise.all(voiceTasks);
    if (this.disposed || this.voice !== voice) return;
    this.wireVoiceEngineLoops(ctx, voice);
  }

  private stopVoiceSampleLoopNodes(): void {
    for (const band of ENGINE_BAND_KEYS) {
      const nodes = this.sampleBandNodes[band];
      if (!nodes) continue;
      try {
        nodes.onSource?.stop();
        nodes.offSource?.stop();
        nodes.onSource?.disconnect();
        nodes.offSource?.disconnect();
        nodes.onGain.disconnect();
        nodes.offGain.disconnect();
      } catch {
        // ignore stopped nodes
      }
      delete this.sampleBandNodes[band];
    }
    this.sampleEngineActive = false;
    this.loadedVoiceLoops = null;
  }

  private wireVoiceEngineLoops(ctx: AudioContext, voice: EngineAudioVoice): void {
    if (!this.sampleEngineBus || this.disposed) return;
    if (this.loadedVoiceLoops === voice && this.sampleEngineActive) return;

    // Verify all 5 RPM bands for this voice are present
    const hasPerVoice = ENGINE_BAND_KEYS.every((band) => this.sampleBuffers.has(`${voice}__${band}`));
    const hasLegacy = ENGINE_BAND_KEYS.every((band) => this.sampleBuffers.has(`engine_${band}_on`));
    if (!hasPerVoice && !hasLegacy) return;

    this.stopVoiceSampleLoopNodes();
    const offFallbackBuf = hasPerVoice ? this.sampleBuffers.get(`${voice}__off`) : undefined;

    for (const band of ENGINE_BAND_KEYS) {
      const onBuf = hasPerVoice
        ? this.sampleBuffers.get(`${voice}__${band}`)
        : this.sampleBuffers.get(`engine_${band}_on`);
      const offBuf = hasPerVoice
        ? offFallbackBuf ?? onBuf
        : this.sampleBuffers.get(`engine_${band}_off`) ?? onBuf;
      if (!onBuf || !offBuf) continue;

      const onGain = ctx.createGain();
      onGain.gain.value = 0;
      const offGain = ctx.createGain();
      offGain.gain.value = 0;

      const onSrc = ctx.createBufferSource();
      onSrc.buffer = onBuf;
      onSrc.loop = true;
      onSrc.connect(onGain);
      onGain.connect(this.sampleEngineBus);
      onSrc.start();

      const offSrc = ctx.createBufferSource();
      offSrc.buffer = offBuf;
      offSrc.loop = true;
      offSrc.connect(offGain);
      offGain.connect(this.sampleEngineBus);
      offSrc.start();

      this.sampleBandNodes[band] = { onSource: onSrc, offSource: offSrc, onGain, offGain };
    }
    this.sampleEngineActive = true;
    this.loadedVoiceLoops = voice;
  }

  private async tryLoadOptionalSampleBank(ctx: AudioContext): Promise<void> {
    if (this.sampleLoadStarted || typeof fetch !== 'function') return;
    this.sampleLoadStarted = true;
    try {
      const res = await fetch('/audio/manifest.json', { cache: 'force-cache' });
      if (!res.ok) return;
      const manifest = (await res.json()) as AudioManifest;
      this.manifestSamples = manifest.samples ?? {};
      const entries = Object.entries(this.manifestSamples);
      if (entries.length === 0) return;

      // Load active car voice first so playback upgrades almost immediately
      await this.ensureVoiceSampleBankLoaded(ctx, this.voice);

      // Load global non-voice optional SFX/env samples if mapped
      const nonVoiceEntries = entries.filter(([key]) => !key.includes('__'));
      if (nonVoiceEntries.length > 0) {
        await Promise.all(
          nonVoiceEntries.map(([key, url]) => this.fetchAndDecodeSample(ctx, key, url))
        );
        if (!this.disposed) {
          this.wireLoadedSampleLoops(ctx);
        }
      }
    } catch {
      // Manifest missing or offline; keep procedural fallback active
    }
  }

  private wireLoadedSampleLoops(ctx: AudioContext): void {
    this.wireVoiceEngineLoops(ctx, this.voice);

    const bindOptionalLoop = (
      key: string,
      dest: AudioNode | null,
      assignGain: (g: GainNode) => void
    ): void => {
      const buf = this.sampleBuffers.get(key);
      if (!buf || !dest) return;
      const g = ctx.createGain();
      g.gain.value = 0;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.connect(g);
      g.connect(dest);
      src.start();
      this.sampleLoopSources.push(src);
      assignGain(g);
    };

    bindOptionalLoop('tyre_asphalt', this.tyresBusGain, (g) => {
      this.sampleTyreAsphaltGain = g;
    });
    bindOptionalLoop('tyre_gravel', this.tyresBusGain, (g) => {
      this.sampleTyreGravelGain = g;
    });
    bindOptionalLoop('tyre_wet', this.tyresBusGain, (g) => {
      this.sampleTyreWetGain = g;
    });
    bindOptionalLoop('wind_rush', this.ambientDuckGain, (g) => {
      this.sampleWindGain = g;
    });
    bindOptionalLoop('crowd_bed', this.ambientDuckGain, (g) => {
      this.sampleCrowdGain = g;
    });

    const rivalBuf = this.sampleBuffers.get('rival_loop');
    if (rivalBuf) {
      for (let i = 0; i < this.spatialVoices.length; i++) {
        const sv = this.spatialVoices[i];
        const src = ctx.createBufferSource();
        src.buffer = rivalBuf;
        src.loop = true;
        const sg = ctx.createGain();
        sg.gain.value = 0;
        src.connect(sg);
        sg.connect(sv.panner);
        src.start();
        this.sampleLoopSources.push(src);
        sv.sampleSource = src;
        sv.sampleGain = sg;
      }
    }
  }

  private init(): void {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;
      this.buildHarmonicWaves(ctx);

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -12;
      compressor.knee.value = 10;
      compressor.ratio.value = 3.2;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.16;
      this.masterCompressor = compressor;

      const masterGain = ctx.createGain();
      masterGain.gain.value = this.muted ? 0 : 0.62 * this.masterVol;
      compressor.connect(masterGain);
      masterGain.connect(ctx.destination);
      this.masterGain = masterGain;

      // Gentle sub-bass high-pass clears sub-36 Hz rumble before bus compression
      const masterHighpass = ctx.createBiquadFilter();
      masterHighpass.type = 'highpass';
      masterHighpass.frequency.value = 36;
      masterHighpass.Q.value = 0.707;
      masterHighpass.connect(compressor);
      this.masterHighpass = masterHighpass;

      const cockpitFilter = ctx.createBiquadFilter();
      cockpitFilter.type = 'lowpass';
      cockpitFilter.frequency.value = 18000;
      cockpitFilter.Q.value = 0.85;
      cockpitFilter.connect(masterHighpass);
      this.cockpitFilter = cockpitFilter;

      // Procedural stereo acoustic reflection IR (early slapbacks + diffuse pit/grandstand tail)
      const irLen = Math.floor(ctx.sampleRate * 0.85);
      const irBuf = ctx.createBuffer(2, irLen, ctx.sampleRate);
      let irSeed = 421973;
      for (let ch = 0; ch < 2; ch++) {
        const chData = irBuf.getChannelData(ch);
        // Discrete early reflection taps for pit wall / grandstand concrete bounce
        const taps = ch === 0 ? [0.011, 0.023, 0.041, 0.067] : [0.014, 0.029, 0.047, 0.074];
        for (let t = 0; t < taps.length; t++) {
          const idx = Math.floor(taps[t] * ctx.sampleRate);
          if (idx < irLen) chData[idx] += (0.55 - t * 0.1) * (t % 2 === 0 ? 1 : -1);
        }
        let lp = 0;
        for (let i = 0; i < irLen; i++) {
          irSeed = (irSeed * 1664525 + 1013904223) | 0;
          const wn = ((irSeed >>> 0) / 4294967296) * 2 - 1;
          const env = Math.pow(1 - i / irLen, 3.1);
          lp = lp * 0.58 + wn * 0.42;
          chData[i] += lp * env * 0.28;
        }
      }
      const reverbConvolver = ctx.createConvolver();
      reverbConvolver.buffer = irBuf;
      const reverbSendGain = ctx.createGain();
      reverbSendGain.gain.value = 0.04;
      const reverbWetGain = ctx.createGain();
      reverbWetGain.gain.value = 0.24;
      reverbSendGain.connect(reverbConvolver);
      reverbConvolver.connect(reverbWetGain);
      reverbWetGain.connect(masterHighpass);
      this.reverbConvolver = reverbConvolver;
      this.reverbSendGain = reverbSendGain;
      this.reverbWetGain = reverbWetGain;

      // Dedicated audio sub-buses with isolated sidechain ducking node on engine bus
      const engineBusGain = ctx.createGain();
      engineBusGain.gain.value = this.engineVol;
      const engineDuckGain = ctx.createGain();
      engineDuckGain.gain.value = 1.0;
      engineBusGain.connect(engineDuckGain);
      engineDuckGain.connect(cockpitFilter);
      engineDuckGain.connect(reverbSendGain);
      this.engineBusGain = engineBusGain;
      this.engineDuckGain = engineDuckGain;

      const tyresBusGain = ctx.createGain();
      tyresBusGain.gain.value = this.sfxVol;
      tyresBusGain.connect(cockpitFilter);
      tyresBusGain.connect(reverbSendGain);
      this.tyresBusGain = tyresBusGain;

      const uiBusGain = ctx.createGain();
      uiBusGain.gain.value = this.sfxVol;
      uiBusGain.connect(compressor);
      this.uiBusGain = uiBusGain;

      const sampleEngineBus = ctx.createGain();
      sampleEngineBus.gain.value = 0.72;
      sampleEngineBus.connect(engineBusGain);
      this.sampleEngineBus = sampleEngineBus;

      const shaper = ctx.createWaveShaper();
      const curve = new Float32Array(256);
      for (let i = 0; i < 256; i++) {
        const x = (i * 2) / 256 - 1;
        curve[i] = ((3 + 4.5) * x * 20 * (Math.PI / 180)) / (Math.PI + 4.5 * Math.abs(x));
      }
      shaper.curve = curve;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 540;
      filter.Q.value = 2.0;
      this.engineFilter = filter;

      const engineGain = ctx.createGain();
      engineGain.gain.value = 0.0;
      this.engineGain = engineGain;

      const formantFilter = ctx.createBiquadFilter();
      formantFilter.type = 'bandpass';
      formantFilter.frequency.value = 420;
      formantFilter.Q.value = 2.4;
      const formantGain = ctx.createGain();
      formantGain.gain.value = 0.35;
      this.formantFilter = formantFilter;
      this.formantGain = formantGain;

      const formant2Filter = ctx.createBiquadFilter();
      formant2Filter.type = 'bandpass';
      formant2Filter.frequency.value = 1480;
      formant2Filter.Q.value = 2.5;
      const formant2Gain = ctx.createGain();
      formant2Gain.gain.value = 0.3;
      this.formant2Filter = formant2Filter;
      this.formant2Gain = formant2Gain;

      shaper.connect(filter);
      shaper.connect(formantFilter);
      shaper.connect(formant2Filter);
      formantFilter.connect(formantGain);
      formant2Filter.connect(formant2Gain);
      formantGain.connect(engineGain);
      formant2Gain.connect(engineGain);
      filter.connect(engineGain);
      engineGain.connect(engineBusGain);

      const oscSaw = ctx.createOscillator();
      oscSaw.type = 'sawtooth';
      oscSaw.frequency.value = 85;
      oscSaw.connect(shaper);
      oscSaw.start();
      this.oscSaw = oscSaw;
      this.applyPeriodicWave();

      const oscTri = ctx.createOscillator();
      oscTri.type = 'triangle';
      oscTri.frequency.value = 170;
      const triBankGain = ctx.createGain();
      triBankGain.gain.value = 0.45;
      oscTri.connect(triBankGain);
      triBankGain.connect(shaper);
      oscTri.start();
      this.oscTri = oscTri;
      this.triBankGain = triBankGain;

      const oscSub = ctx.createOscillator();
      oscSub.type = 'sine';
      oscSub.frequency.value = 42.5;
      const subGain = ctx.createGain();
      subGain.gain.value = 0.32;
      oscSub.connect(subGain);
      subGain.connect(filter);
      oscSub.start();
      this.oscSub = oscSub;
      this.subGain = subGain;

      const oscTurbo = ctx.createOscillator();
      oscTurbo.type = 'sine';
      oscTurbo.frequency.value = 1100;
      const turboGain = ctx.createGain();
      turboGain.gain.value = 0;
      oscTurbo.connect(turboGain);
      turboGain.connect(engineBusGain);
      oscTurbo.start();
      this.oscTurbo = oscTurbo;
      this.turboGain = turboGain;

      // Air-cooled Porsche 930 crank cooling fan turbine
      const oscFan = ctx.createOscillator();
      oscFan.type = 'triangle';
      oscFan.frequency.value = 260;
      const fanFilter = ctx.createBiquadFilter();
      fanFilter.type = 'bandpass';
      fanFilter.frequency.value = 900;
      fanFilter.Q.value = 1.8;
      const fanGain = ctx.createGain();
      fanGain.gain.value = 0;
      oscFan.connect(fanFilter);
      fanFilter.connect(fanGain);
      fanGain.connect(engineBusGain);
      oscFan.start();
      this.oscFan = oscFan;
      this.fanGain = fanGain;

      // Hybrid MGU-K / KERS dual-harmonic inverter + rotor whine
      const oscElectric = ctx.createOscillator();
      oscElectric.type = 'sine';
      oscElectric.frequency.value = 2200;
      const electricGain = ctx.createGain();
      electricGain.gain.value = 0;
      oscElectric.connect(electricGain);
      electricGain.connect(engineBusGain);
      oscElectric.start();
      this.oscElectric = oscElectric;
      this.electricGain = electricGain;

      const oscElectricHarm = ctx.createOscillator();
      oscElectricHarm.type = 'triangle';
      oscElectricHarm.frequency.value = 3300;
      const electricHarmGain = ctx.createGain();
      electricHarmGain.gain.value = 0;
      oscElectricHarm.connect(electricHarmGain);
      electricHarmGain.connect(engineBusGain);
      oscElectricHarm.start();
      this.oscElectricHarm = oscElectricHarm;
      this.electricHarmGain = electricHarmGain;

      const oscGearbox = ctx.createOscillator();
      oscGearbox.type = 'triangle';
      oscGearbox.frequency.value = 1200;
      const gearboxFilter = ctx.createBiquadFilter();
      gearboxFilter.type = 'bandpass';
      gearboxFilter.frequency.value = 2100;
      gearboxFilter.Q.value = 2.4;
      const gearboxGain = ctx.createGain();
      gearboxGain.gain.value = 0;
      oscGearbox.connect(gearboxFilter);
      gearboxFilter.connect(gearboxGain);
      gearboxGain.connect(engineBusGain);
      oscGearbox.start();
      this.oscGearbox = oscGearbox;
      this.gearboxGain = gearboxGain;

      // Dual-layer curb rumble: low chassis thump + mid-frequency rubber-slap pulse
      const curbOsc = ctx.createOscillator();
      curbOsc.type = 'sawtooth';
      curbOsc.frequency.value = 48;
      const curbFilter = ctx.createBiquadFilter();
      curbFilter.type = 'lowpass';
      curbFilter.frequency.value = 380;
      const curbGain = ctx.createGain();
      curbGain.gain.value = 0;
      curbOsc.connect(curbFilter);
      curbFilter.connect(curbGain);
      curbGain.connect(tyresBusGain);
      curbOsc.start();
      this.curbOsc = curbOsc;
      this.curbFilter = curbFilter;
      this.curbGain = curbGain;

      const curbSlapOsc = ctx.createOscillator();
      curbSlapOsc.type = 'triangle';
      curbSlapOsc.frequency.value = 148;
      const curbSlapFilter = ctx.createBiquadFilter();
      curbSlapFilter.type = 'bandpass';
      curbSlapFilter.frequency.value = 195;
      curbSlapFilter.Q.value = 2.2;
      const curbSlapGain = ctx.createGain();
      curbSlapGain.gain.value = 0;
      curbSlapOsc.connect(curbSlapFilter);
      curbSlapFilter.connect(curbSlapGain);
      curbSlapGain.connect(tyresBusGain);
      curbSlapOsc.start();
      this.curbSlapOsc = curbSlapOsc;
      this.curbSlapFilter = curbSlapFilter;
      this.curbSlapGain = curbSlapGain;

      // Shared pink-tinted noise buffer (seeded deterministic pseudo-random generator)
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let nSeed = 918273;
      for (let i = 0; i < bufferSize; i++) {
        nSeed = (nSeed * 1664525 + 1013904223) | 0;
        const white = ((nSeed >>> 0) / 4294967296) * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.58) * 0.72));
      }
      this.noiseBuffer = noiseBuffer;
      const noiseSource = ctx.createBufferSource();
      noiseSource.buffer = noiseBuffer;
      noiseSource.loop = true;

      // Tire squeal
      const screechFilter = ctx.createBiquadFilter();
      screechFilter.type = 'bandpass';
      screechFilter.frequency.value = 1350;
      screechFilter.Q.value = 2.1;
      const screechGain = ctx.createGain();
      screechGain.gain.value = 0;
      noiseSource.connect(screechFilter);
      screechFilter.connect(screechGain);
      screechGain.connect(tyresBusGain);
      this.screechFilter = screechFilter;
      this.screechGain = screechGain;

      // Surface layers routed cleanly through tyresBusGain
      const roadFilter = ctx.createBiquadFilter();
      roadFilter.type = 'bandpass';
      roadFilter.frequency.value = 260;
      roadFilter.Q.value = 0.7;
      const roadGain = ctx.createGain();
      roadGain.gain.value = 0;
      noiseSource.connect(roadFilter);
      roadFilter.connect(roadGain);
      roadGain.connect(tyresBusGain);
      this.roadFilter = roadFilter;
      this.roadGain = roadGain;

      const wetRollFilter = ctx.createBiquadFilter();
      wetRollFilter.type = 'bandpass';
      wetRollFilter.frequency.value = 2200;
      wetRollFilter.Q.value = 0.75;
      const wetRollGain = ctx.createGain();
      wetRollGain.gain.value = 0;
      noiseSource.connect(wetRollFilter);
      wetRollFilter.connect(wetRollGain);
      wetRollGain.connect(tyresBusGain);
      this.wetRollFilter = wetRollFilter;
      this.wetRollGain = wetRollGain;

      const puddleFilter = ctx.createBiquadFilter();
      puddleFilter.type = 'bandpass';
      puddleFilter.frequency.value = 820;
      puddleFilter.Q.value = 1.1;
      const puddleGain = ctx.createGain();
      puddleGain.gain.value = 0;
      noiseSource.connect(puddleFilter);
      puddleFilter.connect(puddleGain);
      puddleGain.connect(tyresBusGain);
      this.puddleFilter = puddleFilter;
      this.puddleGain = puddleGain;

      const gravelFilter = ctx.createBiquadFilter();
      gravelFilter.type = 'bandpass';
      gravelFilter.frequency.value = 1480;
      gravelFilter.Q.value = 1.3;
      const gravelGain = ctx.createGain();
      gravelGain.gain.value = 0;
      noiseSource.connect(gravelFilter);
      gravelFilter.connect(gravelGain);
      gravelGain.connect(tyresBusGain);
      this.gravelFilter = gravelFilter;
      this.gravelGain = gravelGain;

      // Environment ambience bus
      const envBusGain = ctx.createGain();
      envBusGain.gain.value = this.envVol;
      envBusGain.connect(cockpitFilter);
      this.envBusGain = envBusGain;

      const ambientDuckGain = ctx.createGain();
      ambientDuckGain.gain.value = 1.0;
      ambientDuckGain.connect(envBusGain);
      this.ambientDuckGain = ambientDuckGain;

      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 460;
      windFilter.Q.value = 0.85;
      const windGain = ctx.createGain();
      windGain.gain.value = 0;
      noiseSource.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(ambientDuckGain);
      this.windFilter = windFilter;
      this.windGain = windGain;

      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = 'highpass';
      rainFilter.frequency.value = 2600;
      rainFilter.Q.value = 0.65;
      const rainGain = ctx.createGain();
      rainGain.gain.value = 0;
      noiseSource.connect(rainFilter);
      rainFilter.connect(rainGain);
      rainGain.connect(ambientDuckGain);
      this.rainFilter = rainFilter;
      this.rainGain = rainGain;

      const rainLowFilter = ctx.createBiquadFilter();
      rainLowFilter.type = 'bandpass';
      rainLowFilter.frequency.value = 680;
      rainLowFilter.Q.value = 0.9;
      const rainLowGain = ctx.createGain();
      rainLowGain.gain.value = 0;
      noiseSource.connect(rainLowFilter);
      rainLowFilter.connect(rainLowGain);
      rainLowGain.connect(ambientDuckGain);
      this.rainLowFilter = rainLowFilter;
      this.rainLowGain = rainLowGain;

      const crowdFilter = ctx.createBiquadFilter();
      crowdFilter.type = 'lowpass';
      crowdFilter.frequency.value = 310;
      crowdFilter.Q.value = 1.2;
      const crowdGain = ctx.createGain();
      crowdGain.gain.value = 0;
      noiseSource.connect(crowdFilter);
      crowdFilter.connect(crowdGain);
      crowdGain.connect(ambientDuckGain);
      this.crowdFilter = crowdFilter;
      this.crowdGain = crowdGain;

      // Open-trumpet ITB / plenum intake induction airbox layer sharing noiseSource
      const intakeFilter = ctx.createBiquadFilter();
      intakeFilter.type = 'bandpass';
      intakeFilter.frequency.value = 780;
      intakeFilter.Q.value = 1.65;
      const intakeGain = ctx.createGain();
      intakeGain.gain.value = 0;
      noiseSource.connect(intakeFilter);
      intakeFilter.connect(intakeGain);
      intakeGain.connect(engineBusGain);
      this.intakeFilter = intakeFilter;
      this.intakeGain = intakeGain;

      // Turbo compressor air-spool & bypass whoosh noise layer sharing noiseSource
      const turboAirFilter = ctx.createBiquadFilter();
      turboAirFilter.type = 'bandpass';
      turboAirFilter.frequency.value = 3200;
      turboAirFilter.Q.value = 1.45;
      const turboAirGain = ctx.createGain();
      turboAirGain.gain.value = 0;
      noiseSource.connect(turboAirFilter);
      turboAirFilter.connect(turboAirGain);
      turboAirGain.connect(engineBusGain);
      this.turboAirFilter = turboAirFilter;
      this.turboAirGain = turboAirGain;

      noiseSource.start();
      this.noiseSource = noiseSource;

      // 3 spatialized Doppler PannerNode voices for nearby AI opponents (also feed dynamic reverb)
      for (let i = 0; i < 3; i++) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = 120;
        const subOsc = ctx.createOscillator();
        subOsc.type = 'triangle';
        subOsc.frequency.value = 240;
        const vFilter = ctx.createBiquadFilter();
        vFilter.type = 'lowpass';
        vFilter.frequency.value = 950;
        vFilter.Q.value = 1.6;
        const vGain = ctx.createGain();
        vGain.gain.value = 0;
        const panner = ctx.createPanner();
        panner.panningModel = 'equalpower';
        panner.distanceModel = 'inverse';
        panner.refDistance = 7;
        panner.maxDistance = 90;
        panner.rolloffFactor = 1.25;

        osc.connect(vFilter);
        subOsc.connect(vFilter);
        vFilter.connect(vGain);
        vGain.connect(panner);
        panner.connect(cockpitFilter);
        panner.connect(reverbSendGain);
        osc.start();
        subOsc.start();
        this.spatialVoices.push({ osc, subOsc, filter: vFilter, gain: vGain, panner });
      }

      this.initialized = true;
      void this.tryLoadOptionalSampleBank(ctx);
    } catch {
      // AudioContext blocked or unsupported
    }
  }

  public update(
    rpmRatio: number,
    throttle: number,
    speedKmh: number,
    slipAmount: number,
    onCurb: boolean,
    ersActive: boolean,
    active: boolean,
    envOpts?: AudioEnvOptions
  ): void {
    if (!this.ctx || !this.initialized || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    if (!active || this.muted) {
      this.engineGain?.gain.setTargetAtTime(0, now, 0.08);
      this.engineDuckGain?.gain.setTargetAtTime(1.0, now, 0.12);
      this.intakeGain?.gain.setTargetAtTime(0, now, 0.08);
      this.turboGain?.gain.setTargetAtTime(0, now, 0.08);
      this.turboAirGain?.gain.setTargetAtTime(0, now, 0.08);
      this.fanGain?.gain.setTargetAtTime(0, now, 0.08);
      this.electricGain?.gain.setTargetAtTime(0, now, 0.08);
      this.electricHarmGain?.gain.setTargetAtTime(0, now, 0.08);
      this.gearboxGain?.gain.setTargetAtTime(0, now, 0.08);
      this.screechGain?.gain.setTargetAtTime(0, now, 0.08);
      this.curbGain?.gain.setTargetAtTime(0, now, 0.08);
      this.curbSlapGain?.gain.setTargetAtTime(0, now, 0.08);
      this.roadGain?.gain.setTargetAtTime(0, now, 0.08);
      this.wetRollGain?.gain.setTargetAtTime(0, now, 0.08);
      this.puddleGain?.gain.setTargetAtTime(0, now, 0.08);
      this.gravelGain?.gain.setTargetAtTime(0, now, 0.08);
      this.windGain?.gain.setTargetAtTime(0, now, 0.1);
      this.rainGain?.gain.setTargetAtTime(0, now, 0.1);
      this.rainLowGain?.gain.setTargetAtTime(0, now, 0.1);
      this.crowdGain?.gain.setTargetAtTime(0, now, 0.1);
      this.reverbSendGain?.gain.setTargetAtTime(0, now, 0.12);
      this.sampleTyreAsphaltGain?.gain.setTargetAtTime(0, now, 0.08);
      this.sampleTyreGravelGain?.gain.setTargetAtTime(0, now, 0.08);
      this.sampleTyreWetGain?.gain.setTargetAtTime(0, now, 0.08);
      this.sampleWindGain?.gain.setTargetAtTime(0, now, 0.1);
      this.sampleCrowdGain?.gain.setTargetAtTime(0, now, 0.1);
      for (const band of ENGINE_BAND_KEYS) {
        const b = this.sampleBandNodes[band];
        if (b) {
          b.onGain.gain.setTargetAtTime(0, now, 0.08);
          b.offGain.gain.setTargetAtTime(0, now, 0.08);
        }
      }
      for (let i = 0; i < this.spatialVoices.length; i++) {
        const sv = this.spatialVoices[i];
        sv.gain.gain.setTargetAtTime(0, now, 0.08);
        sv.sampleGain?.gain.setTargetAtTime(0, now, 0.08);
      }
      return;
    }

    const voice = getCarSoundProfile(this.voice);
    const clampedRpm = Math.min(1, Math.max(0, rpmRatio));
    const clampedThrottle = Math.min(1, Math.max(0, throttle));

    // Detect abrupt throttle lift at boost RPM to trigger realistic wastegate/bypass chatter window
    if (this.prevThrottleForLift > 0.55 && clampedThrottle < 0.18 && clampedRpm > 0.36 && voice.wastegateStyle !== 'none') {
      this.liftSurgeUntil = now + (voice.wastegateStyle === 'surge_flutter' ? 0.55 : 0.38);
    }
    this.prevThrottleForLift = clampedThrottle;

    // Smooth sidechain release back to unity after impact / start-light / pit-gun ducking
    if (now >= this.engineDuckUntil) {
      this.engineDuckGain?.gain.setTargetAtTime(1.0, now, 0.12);
    }

    // Authentic hard-cut ignition rev-limiter bounce at peak RPM under load
    const onLimiter = clampedRpm >= 0.962 && clampedThrottle > 0.45 && speedKmh > 18;
    const limiterGate = onLimiter
      ? (Math.sin(now * Math.PI * 2 * voice.limiterCutHz) > -0.15 ? 1.0 : 0.34)
      : 1.0;

    // Cross-fade cycle-locked Opus engine loops for the active car voice when decoded
    if (this.sampleEngineActive) {
      const onMix = 0.24 + clampedThrottle * 0.76;
      const offMix = (1 - clampedThrottle * 0.88) * 0.78;
      const loopGainDip = (now < this.shiftDipUntil ? 0.18 : 1.0) * limiterGate;
      for (const band of ENGINE_BAND_KEYS) {
        const nodes = this.sampleBandNodes[band];
        if (!nodes) continue;
        const center = ENGINE_BAND_CENTERS[band];
        const dist = Math.abs(clampedRpm - center);
        const weight = Math.max(0, 1 - dist / 0.26);
        const pitch = Math.min(1.18, Math.max(0.82, 1 + (clampedRpm - center) * 0.68));
        nodes.onSource?.playbackRate.setTargetAtTime(pitch, now, 0.025);
        nodes.offSource?.playbackRate.setTargetAtTime(pitch, now, 0.025);
        nodes.onGain.gain.setTargetAtTime(weight * onMix * loopGainDip, now, 0.025);
        nodes.offGain.gain.setTargetAtTime(weight * offMix * loopGainDip, now, 0.025);
      }
    }

    // Smoothly cross-fade synthetic cylinder body when Opus sample loops finish loading
    const targetOscDuck = this.sampleEngineActive ? 0.28 : 1.0;
    this.oscDuckSmooth += (targetOscDuck - this.oscDuckSmooth) * 0.12;
    const oscDuck = this.oscDuckSmooth;

    const baseFreq = voice.idleHz + clampedRpm * (voice.redlineHz - voice.idleHz);
    this.oscSaw?.frequency.setTargetAtTime(baseFreq, now, 0.018);
    this.oscTri?.frequency.setTargetAtTime(baseFreq * voice.bankRatio, now, 0.018);
    this.triBankGain?.gain.setTargetAtTime(voice.bankGain, now, 0.03);
    this.oscSub?.frequency.setTargetAtTime(Math.max(26, baseFreq * voice.subRatio), now, 0.018);
    this.subGain?.gain.setTargetAtTime(voice.subGain * (1.0 + (1.0 - clampedThrottle) * 0.18), now, 0.03);

    const filterFreq = voice.lowpassBaseHz + clampedRpm * voice.lowpassSlopeHz + clampedThrottle * 680;
    this.engineFilter?.frequency.setTargetAtTime(filterFreq, now, 0.025);

    this.formantFilter?.frequency.setTargetAtTime(
      voice.formant1Hz + clampedRpm * voice.formant1SlopeHz + clampedThrottle * 140,
      now,
      0.03
    );
    this.formantFilter?.Q.setTargetAtTime(voice.formant1Q, now, 0.04);
    this.formantGain?.gain.setTargetAtTime(voice.formant1Gain, now, 0.04);

    this.formant2Filter?.frequency.setTargetAtTime(
      voice.formant2Hz + clampedRpm * voice.formant2SlopeHz + clampedThrottle * 190,
      now,
      0.03
    );
    this.formant2Filter?.Q.setTargetAtTime(voice.formant2Q, now, 0.04);
    this.formant2Gain?.gain.setTargetAtTime(voice.formant2Gain, now, 0.04);

    const targetEngineGain =
      (0.14 + clampedThrottle * 0.24 + clampedRpm * 0.14) * voice.overallGain * oscDuck * limiterGate;
    if (now >= this.shiftDipUntil) {
      this.engineGain?.gain.setTargetAtTime(targetEngineGain, now, 0.03);
    }

    // Subtle stochastic overrun exhaust crackles on high-RPM throttle lift (in addition to major backfires)
    if (
      clampedThrottle < 0.12 &&
      clampedRpm > 0.52 &&
      speedKmh > 70 &&
      voice.overrunGain > 0.25 &&
      now - this.lastOverrunCrackleAt > 0.11
    ) {
      const hash = Math.sin(now * 91.7) * 0.5 + 0.5;
      if (hash > 0.68) {
        this.lastOverrunCrackleAt = now;
        this.playExhaustBackfire(0.22 + voice.overrunGain * 0.25 * (clampedRpm - 0.35));
      }
    }

    // Open-trumpet ITB / plenum induction roar (dominant when butterfly valves open on NA cars)
    const cam = envOpts?.cameraMode ?? 'Chase';
    const cockpitCutoff = cam === 'Nose' ? 2800 : cam === 'In-Vehicle' ? 3200 : cam === 'Deep' ? 14500 : 14000;
    this.cockpitFilter?.frequency.setTargetAtTime(cockpitCutoff, now, 0.06);
    const cockpitTurboMul = cam === 'Nose' || cam === 'In-Vehicle' ? 1.25 : cam === 'Deep' ? 0.92 : 1.0;
    const cockpitWindMul = cam === 'Nose' ? 1.15 : cam === 'In-Vehicle' ? 0.72 : cam === 'Deep' ? 1.25 : 1.0;

    const intakeLvl =
      voice.intakeGain * (0.04 + Math.pow(clampedThrottle, 1.3) * (0.14 + clampedRpm * 0.22));
    this.intakeFilter?.frequency.setTargetAtTime(
      voice.intakeBandHz + clampedRpm * voice.intakeBandSlopeHz,
      now,
      0.035
    );
    this.intakeGain?.gain.setTargetAtTime(intakeLvl, now, 0.03);

    // Forced induction spool + air-spool hiss + signature wastegate chatter / bypass blow-off
    const surging = now < this.liftSurgeUntil && voice.wastegateStyle !== 'none';
    let turboFreq = voice.hasTurbo
      ? voice.turboBaseHz + clampedThrottle * (voice.turboSpanHz * 0.55) + clampedRpm * (voice.turboSpanHz * 0.45)
      : 1600;
    let targetTurboGain = 0;
    let targetTurboAirGain = 0;
    let turboAirFreq = 2800 + clampedRpm * 2400;
    if (voice.hasTurbo) {
      const boostThreshold = Math.max(0, clampedRpm - 0.22) * 1.28;
      targetTurboGain = voice.turboGain * (0.2 + clampedThrottle * 0.8) * Math.min(1, boostThreshold) * cockpitTurboMul;
      targetTurboAirGain =
        voice.turboNoiseGain * (0.15 + clampedThrottle * 0.85) * Math.min(1, boostThreshold) * cockpitTurboMul;
      if (surging) {
        if (voice.wastegateStyle === 'surge_flutter') {
          // Twin-wastegate compressor surge chatter ("stu-tu-tu" at ~14 Hz)
          const pulse = Math.max(0, Math.sin(now * 88));
          turboFreq = 460 + pulse * 290;
          turboAirFreq = 1800 + pulse * 1400;
          targetTurboGain = Math.max(targetTurboGain, 0.085 * (0.25 + 0.75 * pulse) * cockpitTurboMul);
          targetTurboAirGain = Math.max(targetTurboAirGain, 0.095 * (0.2 + 0.8 * pulse) * cockpitTurboMul);
        } else if (voice.wastegateStyle === 'blowoff_whoosh') {
          // Single KKK bypass drop + compressed-air vent hiss
          const remain = Math.max(0, (this.liftSurgeUntil - now) / 0.38);
          turboFreq = 620 + remain * 1400;
          turboAirFreq = 2100 + remain * 1900;
          targetTurboGain = Math.max(targetTurboGain, 0.068 * remain * cockpitTurboMul);
          targetTurboAirGain = Math.max(targetTurboAirGain, 0.11 * remain * cockpitTurboMul);
        }
      }
    }
    this.oscTurbo?.frequency.setTargetAtTime(Math.max(80, turboFreq), now, 0.03);
    this.turboGain?.gain.setTargetAtTime(targetTurboGain, now, 0.03);
    this.turboAirFilter?.frequency.setTargetAtTime(turboAirFreq, now, 0.035);
    this.turboAirGain?.gain.setTargetAtTime(targetTurboAirGain, now, 0.03);

    // Air-cooled Porsche 930 crank-driven cooling fan turbine whir
    if (voice.coolingFanGain > 0.001) {
      const fanFreq = Math.max(120, baseFreq * voice.coolingFanRatio * 2.2);
      const fanLvl = voice.coolingFanGain * (0.35 + clampedRpm * 0.65);
      this.oscFan?.frequency.setTargetAtTime(fanFreq, now, 0.04);
      this.fanGain?.gain.setTargetAtTime(fanLvl, now, 0.04);
    } else {
      this.fanGain?.gain.setTargetAtTime(0, now, 0.05);
    }

    // Hybrid 350 kW MGU-K / KERS dual-harmonic electric rotor + inverter whine
    if (voice.electricDeployGain > 0.001 || voice.electricRegenGain > 0.001) {
      const isRegen = !ersActive && clampedThrottle < 0.16 && speedKmh > 45;
      const ePitch =
        voice.electricWhineBaseHz +
        clampedRpm * voice.electricWhineSpanHz +
        (ersActive ? 420 : isRegen ? -280 : 0);
      const eLvl = ersActive
        ? voice.electricDeployGain
        : isRegen
          ? voice.electricRegenGain * Math.min(1, speedKmh / 180)
          : speedKmh > 20
            ? voice.electricDeployGain * 0.25 * clampedRpm
            : 0;
      this.oscElectric?.frequency.setTargetAtTime(ePitch, now, 0.03);
      this.electricGain?.gain.setTargetAtTime(eLvl * cockpitTurboMul, now, 0.04);
      this.oscElectricHarm?.frequency.setTargetAtTime(ePitch * 1.5, now, 0.03);
      this.electricHarmGain?.gain.setTargetAtTime(eLvl * 0.34 * cockpitTurboMul, now, 0.04);
    } else {
      this.electricGain?.gain.setTargetAtTime(0, now, 0.05);
      this.electricHarmGain?.gain.setTargetAtTime(0, now, 0.05);
    }

    const speedRatio = Math.min(1, Math.max(0, speedKmh / 330));
    const gboxPitch = voice.gearboxBaseHz + speedRatio * voice.gearboxSpanHz + clampedRpm * 380;
    const gboxLvl =
      speedKmh > 30 && voice.gearboxWhineGain > 0.001
        ? voice.gearboxWhineGain *
          (0.35 + speedRatio * 0.85) *
          (0.4 + clampedThrottle * 0.6) *
          (cam === 'Nose' || cam === 'In-Vehicle' ? 1.3 : 0.85)
        : 0;
    this.oscGearbox?.frequency.setTargetAtTime(gboxPitch, now, 0.04);
    this.gearboxGain?.gain.setTargetAtTime(gboxLvl, now, 0.05);
    const wp = resolveWeatherProfile(envOpts?.weather);
    const surf = envOpts?.surface ?? 'asphalt';

    // Tire screech with dynamic Q sharpening for incipient lock-up / threshold braking read
    const clampedSlip = Math.min(1, Math.max(0, slipAmount));
    const wetScreechScale = 1 - wp.wetness * 0.45;
    this.screechFilter?.frequency.setTargetAtTime(1120 + clampedSlip * 690, now, 0.04);
    this.screechFilter?.Q.setTargetAtTime(2.0 + clampedSlip * 1.45, now, 0.05);
    this.screechGain?.gain.setTargetAtTime(clampedSlip * 0.36 * wetScreechScale, now, 0.04);
    this.sampleTyreAsphaltGain?.gain.setTargetAtTime(clampedSlip * 0.28 * wetScreechScale, now, 0.04);

    // Distinct tire-road roll & surface audio layers
    const onLoose = surf === 'gravel' || surf === 'sand' || surf === 'dirt' || surf === 'grass';
    const rollBase = speedKmh > 6 ? Math.pow(speedRatio, 0.85) * (onLoose ? 0.05 : 0.19) : 0;
    this.roadFilter?.frequency.setTargetAtTime(175 + speedRatio * 340, now, 0.05);
    this.roadGain?.gain.setTargetAtTime(rollBase, now, 0.05);

    // Wet tire water-shearing spray hiss
    const lineDryMask = surf === 'wet_line' ? 0.6 : surf === 'puddle' ? 1.35 : 1.0;
    const wetRollLvl =
      wp.wetness > 0.08 && speedKmh > 14 && !onLoose
        ? Math.pow(speedRatio, 1.05) * wp.wetness * lineDryMask * 0.24
        : 0;
    this.wetRollFilter?.frequency.setTargetAtTime(1550 + speedRatio * 2100, now, 0.06);
    this.wetRollGain?.gain.setTargetAtTime(wetRollLvl, now, 0.05);
    this.sampleTyreWetGain?.gain.setTargetAtTime(wetRollLvl * 1.4, now, 0.05);

    // Standing water puddle hydroplane roar (deeper broadband rush)
    const puddleLvl = surf === 'puddle' && speedKmh > 18 ? 0.22 + speedRatio * 0.24 : 0;
    this.puddleFilter?.frequency.setTargetAtTime(560 + speedRatio * 420, now, 0.04);
    this.puddleFilter?.Q.setTargetAtTime(0.85, now, 0.06);
    this.puddleGain?.gain.setTargetAtTime(puddleLvl, now, 0.03);

    // Gravel / sand / dirt / grass surface sound with rhythmic stone-patter grain modulation
    const looseMul =
      surf === 'gravel'
        ? 1.18
        : surf === 'sand'
          ? 0.96
          : surf === 'dirt'
            ? 0.88
            : 0.72;
    const grainFlutter =
      surf === 'gravel'
        ? 0.84 + 0.16 * Math.sin(now * (28 + speedRatio * 42)) * Math.cos(now * 17.3)
        : 0.92 + 0.08 * Math.sin(now * 21.1);
    const looseLvl = onLoose && speedKmh > 6 ? (0.16 + speedRatio * 0.22) * looseMul * grainFlutter : 0;
    const looseFreq =
      surf === 'gravel'
        ? 1650 + speedRatio * 650
        : surf === 'sand'
          ? 1180 + speedRatio * 460
          : surf === 'dirt'
            ? 1060 + speedRatio * 420
            : 920 + speedRatio * 340;
    this.gravelFilter?.frequency.setTargetAtTime(looseFreq, now, 0.04);
    this.gravelGain?.gain.setTargetAtTime(looseLvl, now, 0.04);
    this.sampleTyreGravelGain?.gain.setTargetAtTime(looseLvl * 1.35, now, 0.04);

    // Dual-layer corrugated curb rumble: deep chassis thump + speed-tracked rubber slap
    const curbActive = onCurb && speedKmh > 20;
    const curbLevel = curbActive ? Math.min(1, speedKmh / 160) * 0.34 : 0;
    this.curbOsc?.frequency.setTargetAtTime(36 + (speedKmh / 290) * 54, now, 0.035);
    this.curbGain?.gain.setTargetAtTime(curbLevel, now, 0.025);
    const curbSlapMod = curbActive ? 0.65 + 0.35 * Math.sin(now * (34 + speedRatio * 52)) : 0;
    this.curbSlapOsc?.frequency.setTargetAtTime(115 + speedRatio * 105, now, 0.03);
    this.curbSlapFilter?.frequency.setTargetAtTime(170 + speedRatio * 140, now, 0.03);
    this.curbSlapGain?.gain.setTargetAtTime(curbLevel * 0.42 * curbSlapMod, now, 0.02);

    // Pit-lane speed limiter rhythmic tone
    if ((envOpts?.pitLimiterActive || (envOpts?.inPitLane && speedKmh > 18)) && !envOpts?.preStart && now >= this.nextPitLimiterBeepAt) {
      this.playPitLimiterBeep(now);
      this.nextPitLimiterBeepAt = now + 0.34;
    }

    // Dynamic trackside acoustic reflection send (pit lane, street canyon walls, grandstands)
    const enclosure = Math.max(0, Math.min(1, envOpts?.enclosureFactor ?? (envOpts?.inPitLane ? 0.85 : (envOpts?.crowdProximity ?? 0) * 0.38)));
    const camReverbScale = cam === 'In-Vehicle' ? 0.45 : cam === 'Nose' ? 0.65 : 1.0;
    this.reverbSendGain?.gain.setTargetAtTime((0.03 + enclosure * 0.28) * camReverbScale, now, 0.14);

    // Environmental ambience (wind rush, DRS/slipstream airflow, multi-band rain, breathing grandstand crowd)
    const duckScale = Math.max(0.74, 1.0 - throttle * 0.18 - clampedSlip * 0.08);
    this.ambientDuckGain?.gain.setTargetAtTime(duckScale, now, 0.08);

    const drsAeroBoost = envOpts?.drsOpen ? 0.26 : 0;
    const slipstreamAeroBoost = Math.min(0.24, (envOpts?.slipstreamGainKmh ?? 0) / 35);
    const windLevel =
      Math.pow(speedRatio, 1.4) *
      (0.22 + wp.windStrength * 0.065 + drsAeroBoost * 0.1 + slipstreamAeroBoost * 0.09) *
      cockpitWindMul;
    this.windFilter?.frequency.setTargetAtTime(380 + speedRatio * 980 + (envOpts?.drsOpen ? 320 : 0), now, 0.06);
    this.windGain?.gain.setTargetAtTime(windLevel, now, 0.06);
    this.sampleWindGain?.gain.setTargetAtTime(windLevel * 1.25, now, 0.06);

    const rainAmt = wp.rainIntensity;
    const rainHighLvl = rainAmt > 0.03 ? 0.09 + rainAmt * 0.18 + speedRatio * 0.11 * wp.wetness : 0;
    const rainBodyLvl = rainAmt > 0.03 ? 0.06 + rainAmt * 0.12 : 0;
    this.rainFilter?.frequency.setTargetAtTime(2200 + speedRatio * 1200, now, 0.08);
    this.rainGain?.gain.setTargetAtTime(rainHighLvl, now, 0.08);
    this.rainLowGain?.gain.setTargetAtTime(rainBodyLvl, now, 0.08);

    const standProx = envOpts?.crowdProximity ?? 0;
    const crowdSwell = 0.88 + 0.12 * Math.sin(now * 0.65) + 0.06 * Math.sin(now * 1.7);
    const crowdOrPitLevel =
      (envOpts?.preStart
        ? 0.19
        : envOpts?.inPitLane
          ? 0.12
          : (0.04 + standProx * 0.16) * (1 - speedRatio * 0.35)) * crowdSwell;
    this.crowdFilter?.frequency.setTargetAtTime(envOpts?.inPitLane ? 240 : 340 + standProx * 160, now, 0.1);
    this.crowdGain?.gain.setTargetAtTime(crowdOrPitLevel, now, 0.12);
    this.sampleCrowdGain?.gain.setTargetAtTime(crowdOrPitLevel * 1.35, now, 0.12);

    // Spatialized Doppler AI rival cars
    const listener = this.ctx.listener;
    if (listener.forwardX) {
      const fx = envOpts?.camForwardX ?? 0;
      const fz = envOpts?.camForwardZ ?? 1;
      listener.forwardX.setTargetAtTime(fx, now, 0.04);
      listener.forwardY.setTargetAtTime(0, now, 0.04);
      listener.forwardZ.setTargetAtTime(fz, now, 0.04);
      listener.upX.setTargetAtTime(0, now, 0.04);
      listener.upY.setTargetAtTime(1, now, 0.04);
      listener.upZ.setTargetAtTime(0, now, 0.04);
    }

    const nearby = envOpts?.nearbyCars;
    for (let i = 0; i < this.spatialVoices.length; i++) {
      const sv = this.spatialVoices[i];
      const car = nearby && i < nearby.length ? nearby[i] : null;
      if (!car) {
        sv.gain.gain.setTargetAtTime(0, now, 0.08);
        sv.sampleGain?.gain.setTargetAtTime(0, now, 0.08);
        continue;
      }
      const dist = Math.sqrt(Math.max(1, car.distSq));
      const prox = Math.max(0, 1 - dist / 85);
      // Distinct per-slot harmonic spread & distance-based air-absorption lowpass damping
      const slotHarmonicSpread = i === 0 ? 1.495 : i === 1 ? 2.004 : 1.506;
      const airAbsorbScale = 0.55 + prox * 0.45;
      const doppler = Math.min(1.36, Math.max(0.72, 1 / Math.max(0.65, 1 - car.closingRateMs / 343)));
      const aiFreq = (voice.idleHz + car.rpmRatio * (voice.redlineHz - voice.idleHz)) * doppler;
      sv.osc.frequency.setTargetAtTime(aiFreq, now, 0.035);
      sv.subOsc.frequency.setTargetAtTime(aiFreq * slotHarmonicSpread, now, 0.035);
      sv.filter.frequency.setTargetAtTime((360 + car.rpmRatio * 1650) * airAbsorbScale, now, 0.05);
      if (sv.panner.positionX) {
        sv.panner.positionX.setTargetAtTime(car.dx, now, 0.04);
        sv.panner.positionY.setTargetAtTime(car.dy, now, 0.04);
        sv.panner.positionZ.setTargetAtTime(car.dz, now, 0.04);
      } else {
        sv.panner.setPosition(car.dx, car.dy, car.dz);
      }
      const aiGain = prox * 0.14;
      if (sv.sampleSource && sv.sampleGain) {
        sv.sampleSource.playbackRate.setTargetAtTime(Math.min(1.35, Math.max(0.7, (0.85 + car.rpmRatio * 0.3) * doppler)), now, 0.035);
        sv.sampleGain.gain.setTargetAtTime(aiGain * 1.4, now, 0.05);
        sv.gain.gain.setTargetAtTime(0, now, 0.05);
      } else {
        sv.gain.gain.setTargetAtTime(aiGain, now, 0.05);
      }
    }
  }

  public dispose(): void {
    this.disposed = true;
    try {
      this.stopVoiceSampleLoopNodes();
      this.oscSaw?.stop();
      this.oscTri?.stop();
      this.oscSub?.stop();
      this.oscTurbo?.stop();
      this.oscFan?.stop();
      this.oscElectric?.stop();
      this.oscElectricHarm?.stop();
      this.oscGearbox?.stop();
      this.curbOsc?.stop();
      this.curbSlapOsc?.stop();
      this.noiseSource?.stop();
      this.reverbConvolver?.disconnect();
      this.reverbSendGain?.disconnect();
      this.reverbWetGain?.disconnect();
      this.masterHighpass?.disconnect();
      for (const s of this.sampleLoopSources) {
        s.stop();
      }
      for (let i = 0; i < this.spatialVoices.length; i++) {
        this.spatialVoices[i].osc.stop();
        this.spatialVoices[i].subOsc.stop();
      }
      void this.ctx?.close();
    } catch {
      // ignore
    }
  }
}

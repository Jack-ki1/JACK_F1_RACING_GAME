import { WeatherMode } from '../types/racing';

export interface AudioEnvOptions {
  weather?: WeatherMode;
  inPitLane?: boolean;
  preStart?: boolean;
}

export class ProceduralAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private oscSaw: OscillatorNode | null = null;
  private oscTri: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private oscTurbo: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private screechGain: GainNode | null = null;
  private screechFilter: BiquadFilterNode | null = null;
  private curbGain: GainNode | null = null;
  private curbOsc: OscillatorNode | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;

  // Environmental ambience nodes sharing noiseSource
  private ambientDuckGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private crowdFilter: BiquadFilterNode | null = null;
  private crowdGain: GainNode | null = null;

  private muted = false;
  private initialized = false;
  private masterVol = 0.8;
  private engineVol = 0.85;
  private sfxVol = 0.8;
  private voice: 'v6_hybrid' | 'v8_scream' | 'v10_classic' = 'v6_hybrid';

  public setVoice(voice: 'v6_hybrid' | 'v8_scream' | 'v10_classic'): void {
    this.voice = voice;
  }

  public unlock(): void {
    if (!this.initialized) {
      this.init();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setVolumes(master: number, engine: number, sfx: number): void {
    this.masterVol = Number.isFinite(master) ? Math.max(0, master) : 0.8;
    this.engineVol = Number.isFinite(engine) ? Math.max(0, engine) : 0.85;
    this.sfxVol = Number.isFinite(sfx) ? Math.max(0, sfx) : 0.8;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : 0.42 * this.masterVol,
        this.ctx.currentTime,
        0.04
      );
    }
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(
        mute ? 0 : 0.42 * this.masterVol,
        this.ctx.currentTime,
        0.04
      );
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public playStartLightBeep(isGo: boolean): void {
    if (this.muted || this.sfxVol <= 0.001 || !this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    const peakGain = Math.max(0.002, 0.28 * this.sfxVol);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isGo ? 880 : 440, now);
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(peakGain, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + (isGo ? 0.36 : 0.14));
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + (isGo ? 0.38 : 0.16));
  }

  public playPitWheelGun(): void {
    if (this.muted || this.sfxVol <= 0.001 || !this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.12);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.25);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(Math.max(0.002, 0.22 * this.sfxVol), now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  public playImpact(strength = 0.6): void {
    if (this.muted || this.sfxVol <= 0.001 || strength <= 0.001 || !this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(125, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.16);
    g.gain.setValueAtTime(Math.max(0.002, Math.min(0.4, strength * 0.35) * this.sfxVol), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  private init(): void {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      const masterGain = ctx.createGain();
      masterGain.gain.value = this.muted ? 0 : 0.42 * this.masterVol;
      masterGain.connect(ctx.destination);
      this.masterGain = masterGain;

      const shaper = ctx.createWaveShaper();
      const curve = new Float32Array(256);
      for (let i = 0; i < 256; i++) {
        const x = (i * 2) / 256 - 1;
        curve[i] = ((3 + 4) * x * 20 * (Math.PI / 180)) / (Math.PI + 4 * Math.abs(x));
      }
      shaper.curve = curve;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 500;
      filter.Q.value = 2.4;
      this.engineFilter = filter;

      const engineGain = ctx.createGain();
      engineGain.gain.value = 0.0;
      this.engineGain = engineGain;

      shaper.connect(filter);
      filter.connect(engineGain);
      engineGain.connect(masterGain);

      const oscSaw = ctx.createOscillator();
      oscSaw.type = 'sawtooth';
      oscSaw.frequency.value = 85;
      oscSaw.connect(shaper);
      oscSaw.start();
      this.oscSaw = oscSaw;

      const oscTri = ctx.createOscillator();
      oscTri.type = 'triangle';
      oscTri.frequency.value = 170;
      oscTri.connect(shaper);
      oscTri.start();
      this.oscTri = oscTri;

      const oscSub = ctx.createOscillator();
      oscSub.type = 'sine';
      oscSub.frequency.value = 42.5;
      oscSub.connect(filter);
      oscSub.start();
      this.oscSub = oscSub;

      const oscTurbo = ctx.createOscillator();
      oscTurbo.type = 'sine';
      oscTurbo.frequency.value = 1100;
      const turboGain = ctx.createGain();
      turboGain.gain.value = 0;
      oscTurbo.connect(turboGain);
      turboGain.connect(masterGain);
      oscTurbo.start();
      this.oscTurbo = oscTurbo;
      this.turboGain = turboGain;

      // Curb rumble oscillator
      const curbOsc = ctx.createOscillator();
      curbOsc.type = 'sawtooth';
      curbOsc.frequency.value = 48;
      const curbGain = ctx.createGain();
      curbGain.gain.value = 0;
      curbOsc.connect(curbGain);
      curbGain.connect(masterGain);
      curbOsc.start();
      this.curbOsc = curbOsc;
      this.curbGain = curbGain;

      // Shared white-noise buffer for tire screech, wind rush, rain hiss, and crowd/pit ambience
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      const noiseSource = ctx.createBufferSource();
      noiseSource.buffer = noiseBuffer;
      noiseSource.loop = true;

      const screechFilter = ctx.createBiquadFilter();
      screechFilter.type = 'bandpass';
      screechFilter.frequency.value = 1350;
      screechFilter.Q.value = 3.5;
      this.screechFilter = screechFilter;

      const screechGain = ctx.createGain();
      screechGain.gain.value = 0;
      this.screechGain = screechGain;

      noiseSource.connect(screechFilter);
      screechFilter.connect(screechGain);
      screechGain.connect(masterGain);

      // Ambient duck bus (wind, rain, crowd/pit)
      const ambientDuckGain = ctx.createGain();
      ambientDuckGain.gain.value = 1.0;
      ambientDuckGain.connect(masterGain);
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
      rainFilter.frequency.value = 2400;
      rainFilter.Q.value = 0.7;
      const rainGain = ctx.createGain();
      rainGain.gain.value = 0;
      noiseSource.connect(rainFilter);
      rainFilter.connect(rainGain);
      rainGain.connect(ambientDuckGain);
      this.rainFilter = rainFilter;
      this.rainGain = rainGain;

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

      noiseSource.start();
      this.noiseSource = noiseSource;

      this.initialized = true;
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
      this.turboGain?.gain.setTargetAtTime(0, now, 0.08);
      this.screechGain?.gain.setTargetAtTime(0, now, 0.08);
      this.curbGain?.gain.setTargetAtTime(0, now, 0.08);
      this.windGain?.gain.setTargetAtTime(0, now, 0.1);
      this.rainGain?.gain.setTargetAtTime(0, now, 0.1);
      this.crowdGain?.gain.setTargetAtTime(0, now, 0.1);
      return;
    }

    const voiceScale = this.voice === 'v10_classic' ? 1.62 : this.voice === 'v8_scream' ? 1.36 : 1.0;
    const baseFreq = (68 + rpmRatio * 248) * voiceScale;
    this.oscSaw?.frequency.setTargetAtTime(baseFreq, now, 0.025);
    this.oscTri?.frequency.setTargetAtTime(baseFreq * (this.voice === 'v10_classic' ? 2.48 : 1.98), now, 0.025);
    this.oscSub?.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.025);

    const filterFreq = (320 + rpmRatio * 1850 + throttle * 520) * (this.voice === 'v6_hybrid' ? 1.0 : 1.25);
    this.engineFilter?.frequency.setTargetAtTime(filterFreq, now, 0.03);

    const targetEngineGain = (0.16 + throttle * 0.18 + rpmRatio * 0.1) * this.engineVol;
    this.engineGain?.gain.setTargetAtTime(targetEngineGain, now, 0.04);

    // ERS + Turbo whine
    const turboFreq = 950 + (speedKmh / 350) * 2600 + rpmRatio * 450 + (ersActive ? 650 : 0);
    this.oscTurbo?.frequency.setTargetAtTime(turboFreq, now, 0.05);
    const targetTurboGain =
      (Math.max(0, (speedKmh - 40) / 300) * 0.025 * (0.4 + throttle * 0.6) +
        (ersActive ? 0.038 : 0)) *
      this.engineVol;
    this.turboGain?.gain.setTargetAtTime(targetTurboGain, now, 0.05);

    // Tire screech
    const clampedSlip = Math.min(1, Math.max(0, slipAmount));
    this.screechFilter?.frequency.setTargetAtTime(1150 + clampedSlip * 550, now, 0.04);
    this.screechGain?.gain.setTargetAtTime(clampedSlip * 0.12 * this.sfxVol, now, 0.04);

    // Curb rumble
    const curbLevel = onCurb && speedKmh > 25 ? Math.min(1, speedKmh / 180) * 0.09 * this.sfxVol : 0;
    this.curbOsc?.frequency.setTargetAtTime(36 + (speedKmh / 300) * 42, now, 0.04);
    this.curbGain?.gain.setTargetAtTime(curbLevel, now, 0.03);

    // Environmental ambience (wind rush, rain ambient hiss, grid crowd murmur / pit lane hum)
    const speedRatio = Math.min(1, Math.max(0, speedKmh / 330));
    const duckScale = Math.max(0.45, 1.0 - throttle * 0.42 - clampedSlip * 0.2);
    this.ambientDuckGain?.gain.setTargetAtTime(duckScale, now, 0.08);

    const windLevel = Math.pow(speedRatio, 1.55) * 0.085 * this.sfxVol;
    this.windFilter?.frequency.setTargetAtTime(380 + speedRatio * 980, now, 0.06);
    this.windGain?.gain.setTargetAtTime(windLevel, now, 0.06);

    const isWet = envOpts?.weather === 'Wet';
    const rainLevel = isWet ? (0.045 + speedRatio * 0.055) * this.sfxVol : 0;
    this.rainFilter?.frequency.setTargetAtTime(2200 + speedRatio * 1200, now, 0.08);
    this.rainGain?.gain.setTargetAtTime(rainLevel, now, 0.08);

    const crowdOrPitLevel =
      envOpts?.preStart
        ? 0.09 * this.sfxVol
        : envOpts?.inPitLane
          ? 0.055 * this.sfxVol
          : 0.014 * (1 - speedRatio * 0.7) * this.sfxVol;
    this.crowdFilter?.frequency.setTargetAtTime(envOpts?.inPitLane ? 220 : 320, now, 0.1);
    this.crowdGain?.gain.setTargetAtTime(crowdOrPitLevel, now, 0.12);
  }

  public dispose(): void {
    try {
      this.oscSaw?.stop();
      this.oscTri?.stop();
      this.oscSub?.stop();
      this.oscTurbo?.stop();
      this.curbOsc?.stop();
      this.noiseSource?.stop();
      void this.ctx?.close();
    } catch {
      // ignore
    }
  }
}

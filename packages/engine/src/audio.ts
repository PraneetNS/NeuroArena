/**
 * Pure Web Audio API procedural sound engine with zero audio asset dependencies.
 * Generates:
 * - UI interaction sounds: micro-ticks, panel open/close, harvest chimes, training success, error hums
 * - Surface-adaptive footsteps: grass, sand, rock, water with speed-dependent cadence
 * - Dynamic procedural multi-biome ambience:
 *   - Meadow: gentle prairie wind with procedural birdsong chirps
 *   - Shoreline: rhythmic ocean surf wash and shoreline foam
 *   - Ridge / Billboard: gusting ridge wind and whistling breeze
 *   - Archive / Hollow: resonant harmonic shimmer and muffled cavern ambience
 * - Master, Ambience, and SFX volume channels with click-free mute control
 */

export type SurfaceType = 'grass' | 'sand' | 'rock' | 'water';

type UiVoice = { oscillator: OscillatorNode; gain: GainNode; availableAt: number };

export class SoundEngine {
  private uiVoices: UiVoice[] = [];
  private uiGain: GainNode | null = null;
  private uiVolume = .65;
  private ctx: AudioContext | null = null;
  private isMutedState = false;
  private masterGain: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;

  private masterVolume = 0.8;
  private sfxVolume = 0.85;
  private ambientVolume = 0.6;

  // Ambience generators & pooled buffers/nodes (avoid per-footstep GC churn)
  private isAmbientPlaying = false;
  private windSource: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private waveGain: GainNode | null = null;
  private ambientNoiseBuffer: AudioBuffer | null = null;
  private footstepNoiseBuffer: AudioBuffer | null = null;
  private footstepFilter: BiquadFilterNode | null = null;
  private footstepGain: GainNode | null = null;
  private currentBiome = 'meadow_of_verse';
  private birdIntervalId: any = null;

  private getContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();

        // 1. Master Channel with DynamicsCompressor Limiter
        this.limiter = this.ctx.createDynamicsCompressor();
        this.limiter.threshold.setValueAtTime(-1.0, this.ctx.currentTime);
        this.limiter.knee.setValueAtTime(12.0, this.ctx.currentTime);
        this.limiter.ratio.setValueAtTime(16.0, this.ctx.currentTime);
        this.limiter.attack.setValueAtTime(0.003, this.ctx.currentTime);
        this.limiter.release.setValueAtTime(0.25, this.ctx.currentTime);
        this.limiter.connect(this.ctx.destination);

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.setValueAtTime(this.isMutedState ? 0 : this.masterVolume, this.ctx.currentTime);
        this.masterGain.connect(this.limiter);

        // 2. SFX Channel
        this.sfxGain = this.ctx.createGain();
        this.sfxGain.gain.setValueAtTime(this.sfxVolume, this.ctx.currentTime);
        this.sfxGain.connect(this.masterGain);

        // 3. Ambience Channel
        this.ambientGain = this.ctx.createGain();
        this.ambientGain.gain.setValueAtTime(this.ambientVolume, this.ctx.currentTime);
        this.ambientGain.connect(this.masterGain);

        // 4. Pooled Footstep Nodes & Precomputed Noise Buffer (zero per-step buffer allocation)
        const fsLen = Math.max(1, Math.floor(this.ctx.sampleRate * 0.08));
        this.footstepNoiseBuffer = this.ctx.createBuffer(1, fsLen, this.ctx.sampleRate);
        const fsData = this.footstepNoiseBuffer.getChannelData(0);
        for (let i = 0; i < fsLen; i++) {
          fsData[i] = (Math.random() * 2 - 1) * Math.exp(-i / (fsLen * 0.3));
        }
        this.footstepFilter = this.ctx.createBiquadFilter();
        this.footstepGain = this.ctx.createGain();
        this.footstepGain.gain.setValueAtTime(0.0001, this.ctx.currentTime);
        this.footstepFilter.connect(this.footstepGain);
        this.footstepGain.connect(this.sfxGain);
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  // --- Spatial 3D Audio Attenuation ---

  /**
   * Calculates distance attenuation gain using a quadratic falloff curve with soft cutoff.
   */
  public calculateSpatialGain(
    listenerPos: { x: number; y: number; z: number },
    emitterPos: { x: number; y: number; z: number },
    maxRadius: number = 35.0,
    rolloff: number = 1.8
  ): number {
    const dx = listenerPos.x - emitterPos.x;
    const dy = listenerPos.y - emitterPos.y;
    const dz = listenerPos.z - emitterPos.z;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (dist >= maxRadius) return 0.0;
    if (dist <= 1.5) return 1.0;
    const normDist = (dist - 1.5) / (maxRadius - 1.5);
    return Math.max(0.0, Math.pow(1.0 - normDist, rolloff));
  }

  /**
   * Plays a distance-attenuated celestial chime at a specific 3D location.
   */
  public playSpatialChime(
    listenerPos: { x: number; y: number; z: number },
    emitterPos: { x: number; y: number; z: number },
    basePitch = 880,
    listenerRight?: { x: number; z: number }
  ): void {
    if (this.isMutedState) return;
    const spatialGain = this.calculateSpatialGain(listenerPos, emitterPos, 40.0, 1.6);
    if (spatialGain <= 0.005) return;

    const ctx = this.getContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(basePitch, now);
    osc.frequency.exponentialRampToValueAtTime(basePitch * 1.5, now + 0.35);

    const targetVol = 0.12 * spatialGain;
    gain.gain.setValueAtTime(targetVol, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);

    osc.connect(gain);
    if (listenerRight && typeof ctx.createStereoPanner === 'function') {
      const dx = emitterPos.x - listenerPos.x;
      const dz = emitterPos.z - listenerPos.z;
      const pan = (dx * listenerRight.x + dz * listenerRight.z) / Math.max(0.5, Math.hypot(dx, dz));
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), now);
      gain.connect(panner);
      panner.connect(this.sfxGain);
      osc.onended = () => panner.disconnect();
    } else {
      gain.connect(this.sfxGain);
    }

    osc.start(now);
    osc.stop(now + 0.45);
  }

  // --- Volume & Mute Controls ---

  public setMuted(muted: boolean): void {
    this.isMutedState = muted;
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.linearRampToValueAtTime(muted ? 0.0001 : this.masterVolume, now + 0.04);
    }
  }

  public isMuted(): boolean {
    return this.isMutedState;
  }

  public setVolume(vol: number): void {
    this.setMasterVolume(vol);
  }

  public getVolume(): number {
    return this.masterVolume;
  }

  public setMasterVolume(vol: number): void {
    this.masterVolume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx && !this.isMutedState) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.linearRampToValueAtTime(this.masterVolume, now + 0.03);
    }
  }

  public setAmbienceVolume(vol: number): void {
    this.ambientVolume = Math.max(0, Math.min(1, vol));
    if (this.ambientGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.ambientGain.gain.cancelScheduledValues(now);
      this.ambientGain.gain.linearRampToValueAtTime(this.ambientVolume, now + 0.03);
    }
  }

  public getAmbienceVolume(): number {
    return this.ambientVolume;
  }

  public setSFXVolume(vol: number): void {
    this.sfxVolume = Math.max(0, Math.min(1, vol));
    if (this.sfxGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.sfxGain.gain.cancelScheduledValues(now);
      this.sfxGain.gain.linearRampToValueAtTime(this.sfxVolume, now + 0.03);
    }
  }

  public getSFXVolume(): number {
    return this.sfxVolume;
  }

  // Interface voices run silently between cues. Scheduling a cue allocates no audio nodes.
  public setUIVolume(volume: number): void {
    this.uiVolume = Math.min(1, Math.max(0, volume));
    if (this.ctx && this.uiGain) this.uiGain.gain.setTargetAtTime(this.uiVolume, this.ctx.currentTime, .025);
  }

  private playUITone(from: number, to: number, level: number, seconds: number): void {
    if (this.isMutedState || this.uiVolume === 0) return;
    const ctx = this.getContext();
    if (!ctx || !this.masterGain || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    if (!this.uiGain) {
      const group = ctx.createGain();
      group.gain.value = this.uiVolume;
      group.connect(this.masterGain);
      this.uiGain = group;
      for (let i = 0; i < 4; i++) {
        const oscillator = ctx.createOscillator();
        const gain = ctx.createGain();
        gain.gain.value = 0;
        oscillator.connect(gain).connect(group);
        oscillator.start();
        this.uiVoices.push({ oscillator, gain, availableAt: 0 });
      }
    }
    const voice = this.uiVoices.find(candidate => candidate.availableAt <= now);
    if (!voice) return;
    const end = now + seconds;
    voice.availableAt = end;
    voice.oscillator.frequency.setValueAtTime(from, now);
    voice.oscillator.frequency.exponentialRampToValueAtTime(to, end);
    voice.gain.gain.setValueAtTime(0, now);
    voice.gain.gain.linearRampToValueAtTime(level, now + .004);
    voice.gain.gain.exponentialRampToValueAtTime(.0001, end);
    voice.gain.gain.setValueAtTime(0, end);
  }

  public playUITick(): void { this.playUITone(1400, 700, .04, .025); }
  public playUIClick(): void { this.playUITone(510, 760, .065, .045); }
  public playUIOpen(): void { this.playUITone(320, 680, .095, .16); }
  public playUIClose(): void { this.playUITone(540, 260, .07, .11); }
  public playUISuccess(): void {
    this.playUITone(587, 880, .09, .23);
    this.playUITone(880, 1174, .04, .31);
  }
  public playUIWarning(): void { this.playUITone(430, 320, .065, .26); }
  public playHarvestChime(): void {
    if (this.isMutedState) return;
    const ctx = this.getContext();
    if (!ctx || !this.sfxGain) return;

    // Harmonic crystalline chord (D5, F#5, A5, C#6, E6)
    const freqs = [587.33, 739.99, 880.0, 1108.73, 1318.51];
    const now = ctx.currentTime;

    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.04);

      gain.gain.setValueAtTime(0.12 / (idx + 1), now + idx * 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.04 + 0.55);

      osc.connect(gain);
      gain.connect(this.sfxGain!);

      osc.start(now + idx * 0.04);
      osc.stop(now + idx * 0.04 + 0.55);
    });
  }

  public playTrainingSuccess(): void {
    if (this.isMutedState) return;
    const ctx = this.getContext();
    if (!ctx || !this.sfxGain) return;

    // Triumphant rising Lydian arpeggio
    const chord = [392.0, 493.88, 587.33, 739.99, 783.99, 987.77];
    const now = ctx.currentTime;

    chord.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.06);

      gain.gain.setValueAtTime(0.15, now + idx * 0.06);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.06 + 0.85);

      osc.connect(gain);
      gain.connect(this.sfxGain!);

      osc.start(now + idx * 0.06);
      osc.stop(now + idx * 0.06 + 0.85);
    });
  }

  public playErrorHum(): void {
    if (this.isMutedState) return;
    const ctx = this.getContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    // Dissonant dual-sine buzz
    [110, 116.5].forEach(freq => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);

      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

      osc.connect(gain);
      gain.connect(this.sfxGain!);

      osc.start(now);
      osc.stop(now + 0.28);
    });
  }

  // --- Surface Footsteps ---

  public playFootstep(surface: SurfaceType = 'grass'): void {
    if (this.isMutedState) return;
    const ctx = this.getContext();
    if (!ctx || !this.sfxGain || !this.footstepNoiseBuffer || !this.footstepFilter || !this.footstepGain) return;

    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.footstepNoiseBuffer;

    const filter = this.footstepFilter;
    const gain = this.footstepGain;
    gain.gain.cancelScheduledValues(now);

    if (surface === 'grass') {
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(750, now);
      gain.gain.setValueAtTime(0.07, now);
    } else if (surface === 'sand') {
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1300, now);
      gain.gain.setValueAtTime(0.09, now);
    } else if (surface === 'rock') {
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(1800, now);
      gain.gain.setValueAtTime(0.06, now);
    } else {
      // water
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(500, now);
      gain.gain.setValueAtTime(0.12, now);
    }

    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);

    noise.connect(filter);
    noise.onended = () => { try { noise.disconnect(); } catch {} };

    noise.start(now);
    noise.stop(now + 0.08);
  }

  // --- Dynamic Procedural Ambience & Biome Landscapes ---

  public startAmbientLoop(): void {
    if (this.isAmbientPlaying) return;
    const ctx = this.getContext();
    if (!ctx || !this.ambientGain) return;

    try {
      // 1. Continuous Brownian/Pink Noise Wind (cached buffer reused across restarts)
      if (!this.ambientNoiseBuffer) {
        const sampleRate = ctx.sampleRate;
        const bufferLength = sampleRate * 5; // 5-second seamless buffer
        this.ambientNoiseBuffer = ctx.createBuffer(1, bufferLength, sampleRate);
        const data = this.ambientNoiseBuffer.getChannelData(0);

        let b0 = 0, b1 = 0, b2 = 0;
        for (let i = 0; i < bufferLength; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.96900 * b2 + white * 0.1538520;
          data[i] = (b0 + b1 + b2) * 0.15;
        }
      }

      this.windSource = ctx.createBufferSource();
      this.windSource.buffer = this.ambientNoiseBuffer;
      this.windSource.loop = true;

      // Lowpass wind filter
      this.windFilter = ctx.createBiquadFilter();
      this.windFilter.type = 'lowpass';
      this.windFilter.frequency.setValueAtTime(280, ctx.currentTime);
      this.windFilter.Q.setValueAtTime(1.2, ctx.currentTime);

      // Low-frequency oscillator for wind gusts
      const windLFO = ctx.createOscillator();
      windLFO.type = 'sine';
      windLFO.frequency.setValueAtTime(0.12, ctx.currentTime); // ~8s gust cycle

      const lfoGain = ctx.createGain();
      lfoGain.gain.setValueAtTime(140, ctx.currentTime);
      windLFO.connect(lfoGain);
      lfoGain.connect(this.windFilter.frequency);

      const windGain = ctx.createGain();
      windGain.gain.setValueAtTime(0.045, ctx.currentTime);

      this.windSource.connect(this.windFilter);
      this.windFilter.connect(windGain);
      windGain.connect(this.ambientGain);

      this.windSource.start();
      windLFO.start();

      // 2. Shoreline Wave Surf Generator (filtered resonant surf wash)
      const waveFilter = ctx.createBiquadFilter();
      waveFilter.type = 'bandpass';
      waveFilter.frequency.setValueAtTime(320, ctx.currentTime);
      waveFilter.Q.setValueAtTime(2.2, ctx.currentTime);

      this.waveGain = ctx.createGain();
      this.waveGain.gain.setValueAtTime(0.02, ctx.currentTime);

      const waveLFO = ctx.createOscillator();
      waveLFO.type = 'sine';
      waveLFO.frequency.setValueAtTime(0.22, ctx.currentTime); // ~4.5s surf cycle

      const waveLFOGain = ctx.createGain();
      waveLFOGain.gain.setValueAtTime(0.035, ctx.currentTime);
      waveLFO.connect(waveLFOGain);
      waveLFOGain.connect(this.waveGain.gain);

      this.windSource.connect(waveFilter);
      waveFilter.connect(this.waveGain);
      this.waveGain.connect(this.ambientGain);

      waveLFO.start();

      // 3. Periodic Wildlife Sweeps (birdsong / crickets)
      this.scheduleWildlifeChirps();

      this.isAmbientPlaying = true;
    } catch (e) {
      console.warn('[SoundEngine] Could not start ambient loop:', e);
    }
  }

  private scheduleWildlifeChirps(): void {
    if (this.birdIntervalId) clearInterval(this.birdIntervalId);

    this.birdIntervalId = setInterval(() => {
      if (this.isMutedState || !this.isAmbientPlaying) return;
      if (this.currentBiome !== 'meadow_of_verse' && this.currentBiome !== 'weathered_archive' && this.currentBiome !== 'mine-forest') return;

      const ctx = this.getContext();
      if (!ctx || !this.ambientGain) return;

      // Soft randomized melodic bird chirp
      const now = ctx.currentTime;
      const baseFreq = 2600 + Math.random() * 800;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.35, now + 0.05);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.9, now + 0.11);

      gain.gain.setValueAtTime(0.015, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);

      osc.connect(gain);
      gain.connect(this.ambientGain);

      osc.start(now);
      osc.stop(now + 0.12);
    }, 6500 + Math.random() * 4000);
  }

  public setBiome(biomeId: string): void {
    this.currentBiome = biomeId;
    const ctx = this.getContext();
    if (!ctx || !this.windFilter || !this.waveGain) return;

    const now = ctx.currentTime;
    if (biomeId === 'foreign_shore') {
      this.windFilter.frequency.linearRampToValueAtTime(320, now + 1.5);
      this.waveGain.gain.linearRampToValueAtTime(0.065, now + 1.5);
    } else if (biomeId === 'meadow_of_verse') {
      this.windFilter.frequency.linearRampToValueAtTime(260, now + 1.5);
      this.waveGain.gain.linearRampToValueAtTime(0.01, now + 1.5);
    } else if (biomeId === 'billboard_flats') {
      this.windFilter.frequency.linearRampToValueAtTime(460, now + 1.5);
      this.waveGain.gain.linearRampToValueAtTime(0.0, now + 1.5);
    } else if (biomeId === 'echo_hollow') {
      this.windFilter.frequency.linearRampToValueAtTime(190, now + 1.5);
      this.waveGain.gain.linearRampToValueAtTime(0.0, now + 1.5);
    } else if (biomeId === 'mine-forest') {
      this.windFilter.frequency.linearRampToValueAtTime(230, now + 1.5); // leaves, birds
      this.waveGain.gain.linearRampToValueAtTime(0.0, now + 1.5);
    } else if (biomeId === 'mine-swamp') {
      this.windFilter.frequency.linearRampToValueAtTime(150, now + 1.5); // still air, lapping water
      this.waveGain.gain.linearRampToValueAtTime(0.035, now + 1.5);
    } else if (biomeId === 'mine-ruins') {
      this.windFilter.frequency.linearRampToValueAtTime(560, now + 1.5); // wind whistling through columns
      this.waveGain.gain.linearRampToValueAtTime(0.0, now + 1.5);
    } else {
      // weathered_archive
      this.windFilter.frequency.linearRampToValueAtTime(210, now + 1.5);
      this.waveGain.gain.linearRampToValueAtTime(0.0, now + 1.5);
    }
  }

  // --- Data Mines, Tokenizer Forge and Attention Reactor ---

  private burstBuffer: AudioBuffer | null = null;

  /** One shaped tone on the effects channel. */
  private tone(freq: number, endFreq: number, type: OscillatorType, delay: number, duration: number, peak: number): void {
    const ctx = this.getContext();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq !== freq) osc.frequency.exponentialRampToValueAtTime(endFreq, t + duration);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(peak, t + Math.min(0.02, duration / 4));
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  /** Filtered noise: clicks, hisses and thuds. */
  private burst(filter: BiquadFilterType, freq: number, endFreq: number, delay: number, duration: number, peak: number): void {
    const ctx = this.getContext();
    if (!ctx || !this.sfxGain) return;
    if (!this.burstBuffer) {
      const length = Math.floor(ctx.sampleRate * 1.5);
      this.burstBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = this.burstBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    }
    const t = ctx.currentTime + delay;
    const source = ctx.createBufferSource();
    const band = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    source.buffer = this.burstBuffer;
    band.type = filter;
    band.frequency.setValueAtTime(freq, t);
    band.frequency.exponentialRampToValueAtTime(endFreq, t + duration);
    gain.gain.setValueAtTime(peak, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    source.connect(band);
    band.connect(gain);
    gain.connect(this.sfxGain);
    source.start(t, Math.random() * 0.5, duration + 0.05);
  }

  /** A pick on crystal; the last strike shatters it. */
  public playCrystalStrike(shatter: boolean): void {
    if (this.isMutedState) return;
    const pitch = 1250 + Math.random() * 300;
    this.burst('highpass', 3000, 6000, 0, 0.05, 0.12);
    this.tone(pitch, pitch * 0.98, 'triangle', 0, 0.35, 0.08);
    this.tone(pitch * 2.76, pitch * 2.7, 'sine', 0, 0.22, 0.03);
    if (!shatter) return;
    [1.5, 1.26, 1.12, 0.94, 0.84].forEach((k, i) => this.tone(pitch * k, pitch * k * 0.9, 'triangle', 0.04 + i * 0.045, 0.4, 0.05));
    this.burst('bandpass', 4500, 1500, 0.02, 0.35, 0.09);
  }

  /** Pages melting, then the anvil ringing. */
  public playForgeMelt(): void {
    if (this.isMutedState) return;
    this.burst('lowpass', 300, 2200, 0, 0.7, 0.14);
    // A struck metal bar has inharmonic partials.
    [220, 563, 912, 1340].forEach((f, i) => this.tone(f, f, 'sine', 0.62, 1.1 - i * 0.18, 0.09 / (i + 1)));
    this.burst('highpass', 2500, 4000, 0.62, 0.06, 0.1);
  }

  /** Amber query, teal key, violet value: each beam has its own note. */
  public playBeam(kind: 'query' | 'key' | 'value'): void {
    if (this.isMutedState) return;
    const base = { query: 392, key: 587.33, value: 783.99 }[kind];
    this.tone(base * 0.75, base, 'sine', 0, 0.3, 0.1);
    this.tone(base * 1.5, base * 1.5, 'sine', 0.08, 0.35, 0.04);
  }

  /** A hallucination ghost, somewhere near. */
  public playGhostWail(volume = 1): void {
    if (this.isMutedState || volume <= 0.01) return;
    this.tone(520, 250, 'sine', 0, 1.6, 0.05 * volume);
    this.tone(533, 244, 'sine', 0.05, 1.6, 0.04 * volume);
    this.tone(1040, 500, 'triangle', 0.1, 1.2, 0.012 * volume);
  }

  /** The ghost's noise striking the player. */
  public playGhostHit(): void {
    if (this.isMutedState) return;
    this.burst('bandpass', 1400, 300, 0, 0.3, 0.2);
    this.tone(140, 60, 'sine', 0, 0.3, 0.12);
  }

  /** A layer of the ghost torn away, or the ghost gone for good. */
  public playGhostLayer(final: boolean): void {
    if (this.isMutedState) return;
    const notes = final ? [392, 493.88, 587.33, 783.99, 987.77, 1174.66] : [440, 554.37, 659.25];
    notes.forEach((f, i) => this.tone(f, f, 'triangle', i * 0.07, final ? 1.2 : 0.6, 0.09));
    this.burst('highpass', 5000, 9000, 0, final ? 0.9 : 0.4, 0.04);
  }

  // --- Tokens landing, training and milestones ---

  private lastTokenLand = -1;
  private hum: { oscs: OscillatorNode[]; filter: BiquadFilterNode; gain: GainNode; tunedAt: number } | null = null;

  /** Major pentatonic: any two notes sound well together, so a burst can never clash. */
  private pentatonic(step: number): number {
    return Math.pow(2, Math.floor(step / 5) + [0, 2, 4, 7, 9][step % 5] / 12);
  }

  /** A token dropping into the backpack. The pitch climbs two octaves through the burst. */
  public playTokenLand(index: number, total: number): void {
    if (this.isMutedState) return;
    const now = performance.now();
    if (now - this.lastTokenLand < 45) return; // a big sweep would otherwise buzz
    this.lastTokenLand = now;
    const step = Math.round(Math.max(0, Math.min(1, index / Math.max(1, total - 1))) * 10) || 0;
    const pitch = 392 * this.pentatonic(step);
    this.tone(pitch, pitch, 'sine', 0, 0.14, 0.055);
    this.tone(pitch * 2, pitch * 2, 'sine', 0, 0.05, 0.014);
  }

  /** A low hum while a model trains; higher and brighter as `progress01` rises. Safe to call every step. */
  public setTrainingHum(active: boolean, progress01 = 0): void {
    if (!active) {
      const hum = this.hum;
      if (!hum || !this.ctx) return;
      this.hum = null;
      const now = this.ctx.currentTime;
      // Fade from wherever it is now, and stop only once it is far below hearing.
      hum.gain.gain.setTargetAtTime(0, now, 0.25);
      for (const osc of hum.oscs) osc.stop(now + 2.5);
      hum.oscs[0].onended = () => hum.gain.disconnect();
      return;
    }
    const ctx = this.getContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    const p = Math.max(0, Math.min(1, progress01)) || 0;
    const pitch = 65.4 * Math.pow(2, p * 0.75);
    const brightness = 170 + 520 * p * p;
    if (!this.hum) {
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(brightness, now);
      gain.gain.setValueAtTime(0, now);
      gain.gain.setTargetAtTime(0.045, now, 0.5);
      // The fifth and the slightly sharp unison keep it alive without a noticeable beat.
      const oscs = [1, 1.004, 1.5].map((ratio, i) => {
        const osc = ctx.createOscillator();
        osc.type = i === 2 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(pitch * ratio, now);
        osc.connect(filter);
        osc.start(now);
        return osc;
      });
      filter.connect(gain);
      gain.connect(this.sfxGain);
      this.hum = { oscs, filter, gain, tunedAt: now };
      return;
    }
    if (now - this.hum.tunedAt < 0.1) return;
    this.hum.tunedAt = now;
    this.hum.oscs.forEach((osc, i) => osc.frequency.setTargetAtTime(pitch * [1, 1.004, 1.5][i], now, 0.4));
    this.hum.filter.frequency.setTargetAtTime(brightness, now, 0.4);
  }

  /** A chime for getting better: the higher `level01` (accuracy), the higher it rings. */
  public playMilestone(level01: number): void {
    if (this.isMutedState) return;
    const base = Math.round((Math.max(0, Math.min(1, level01)) || 0) * 7);
    [0, 2, 4].forEach((up, i) => {
      const pitch = 392 * this.pentatonic(base + up);
      this.tone(pitch, pitch, 'sine', i * 0.09, 0.9, 0.07);
      this.tone(pitch * 2, pitch * 2, 'sine', i * 0.09, 0.35, 0.015);
    });
  }

  /** A small shower of sparks: an evaluation passed. */
  public playSpark(): void {
    if (this.isMutedState) return;
    this.burst('bandpass', 5200, 2600, 0, 0.3, 0.035);
    for (let i = 0; i < 5; i++) {
      const pitch = 784 * this.pentatonic(Math.floor(Math.random() * 6));
      this.tone(pitch, pitch, 'sine', i * 0.045 + Math.random() * 0.03, 0.28, 0.03);
    }
  }

  // --- Legacy and convenience aliases ---

  public playShardCollect(): void {
    this.playHarvestChime();
  }

  public playTerminalInteract(): void {
    this.playUIOpen();
  }

  public playCompanionAwaken(): void {
    this.playTrainingSuccess();
  }

  /**
   * Subtle pooled audio cues for Gradient companion (reuses sfxGain, zero buffer allocations).
   */
  public playCompanionCue(cue: 'happy' | 'alert' | 'eat' | 'celebrate'): void {
    if (this.isMutedState) return;
    const ctx = this.getContext();
    if (!ctx || !this.sfxGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = cue === 'alert' ? 'triangle' : 'sine';
    const startHz = cue === 'eat' ? 520 : cue === 'happy' ? 660 : cue === 'alert' ? 280 : 587.33;
    const endHz = cue === 'eat' ? 880 : cue === 'happy' ? 990 : cue === 'alert' ? 190 : 1174.66;
    const dur = cue === 'celebrate' ? 0.28 : 0.12;
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(endHz, now + dur);
    gain.gain.setValueAtTime(cue === 'alert' ? 0.045 : 0.035, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.onended = () => { try { osc.disconnect(); gain.disconnect(); } catch {} };
    osc.start(now);
    osc.stop(now + dur);
  }

  public playTrainingStep(): void {
    if (this.isMutedState) return;
    const ctx = this.getContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(70, now + 0.06);

    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);

    osc.connect(gain);
    gain.connect(this.sfxGain);

    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playTokenTick(): void {
    this.playUITick();
  }

  public playAwakenSurge(): void {
    this.playTrainingSuccess();
  }

  /**
   * Procedural resonant celestial chime when communing with the Oracle Stone.
   * Synthesizes a pure harmonic overtone series (216 Hz, 324 Hz, 432 Hz, 648 Hz).
   */
  public playOracleCommune(): void {
    if (this.isMutedState) return;
    const ctx = this.getContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    const freqs = [216, 324, 432, 648];
    const duration = 2.2;

    const masterChimeGain = ctx.createGain();
    masterChimeGain.gain.setValueAtTime(0.18, now);
    masterChimeGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    masterChimeGain.connect(this.sfxGain);

    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      // Subtle pitch bend upwards giving an ethereal quality
      osc.frequency.exponentialRampToValueAtTime(freq * 1.008, now + duration);

      const amp = 0.25 / (idx + 1);
      oscGain.gain.setValueAtTime(amp, now);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + duration - idx * 0.2);

      osc.connect(oscGain);
      oscGain.connect(masterChimeGain);

      osc.start(now);
      osc.stop(now + duration);
    });
  }

  /**
   * Subtle ambient resonance hum when standing in proximity to the Oracle Stone.
   * Supports smooth inverse distance spatial attenuation (audible within 12 meters).
   */
  public playOracleHum(distance = 3.0): void {
    if (this.isMutedState) return;
    const ctx = this.getContext();
    if (!ctx || !this.sfxGain) return;

    const maxAudibleDist = 12.0;
    const attenuation = Math.max(0.0, Math.min(1.0, 1.0 - distance / maxAudibleDist));
    if (attenuation <= 0.01) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(108, now);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(180 + attenuation * 120, now);

    const peakGain = 0.055 * attenuation;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(peakGain, now + 0.3);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + 1.2);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);

    osc.start(now);
    osc.stop(now + 1.2);
  }

  /**
   * Crystalline shimmer chime when branching / forking dialogue from an alternative token.
   * Multi-stage harmonic resonance: fundamental (864 Hz), perfect fifth (1296 Hz),
   * octave overtone (1728 Hz), and celestial shimmer (2592 Hz) with exponential decay.
   */
  public playOracleBranchFork(): void {
    if (this.isMutedState) return;
    const ctx = this.getContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    const sfxGain = this.sfxGain;
    const harmonics = [
      { freq: 864, delay: 0.0, gain: 0.085, dur: 0.45 },
      { freq: 1296, delay: 0.03, gain: 0.065, dur: 0.42 },
      { freq: 1728, delay: 0.06, gain: 0.045, dur: 0.38 },
      { freq: 2592, delay: 0.09, gain: 0.025, dur: 0.32 },
    ];

    harmonics.forEach(({ freq, delay, gain: peakGain, dur }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const startTime = now + delay;
      osc.frequency.setValueAtTime(freq, startTime);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.03, startTime + dur);

      gain.gain.setValueAtTime(peakGain, startTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

      osc.connect(gain);
      gain.connect(sfxGain);

      osc.start(startTime);
      osc.stop(startTime + dur);
    });
  }

  /**
   * Procedural resonant shimmer when passing close to an uncollected knowledge shard.
   * Subtle high-frequency pure sine sparkle (1760 Hz) with soft envelope and pitch scaling.
   */
  public playShardResonate(pitchMultiplier = 1.0): void {
    if (this.isMutedState) return;
    const ctx = this.getContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    const sfxGain = this.sfxGain;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    const baseFreq = 1760 * Math.max(0.5, Math.min(2.0, pitchMultiplier));
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.25, now + 0.18);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.035, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

    osc.connect(gain);
    gain.connect(sfxGain);

    osc.start(now);
    osc.stop(now + 0.28);
  }

  /**
   * Procedural deep resonant sub-bass harmonic pulse for Oracle communion shocks.
   */
  public playOraclePulse(intensity = 1.0): void {
    if (this.isMutedState) return;
    const ctx = this.getContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    const sfxGain = this.sfxGain;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(86.4, now);
    osc.frequency.exponentialRampToValueAtTime(43.2, now + 0.6);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(320, now);
    filter.frequency.exponentialRampToValueAtTime(90, now + 0.6);
    filter.Q.value = 4.0;

    const targetGain = Math.min(0.25, 0.14 * intensity);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(targetGain, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.75);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(sfxGain);

    osc.start(now);
    osc.stop(now + 0.75);
  }

  /**
   * Procedural major-third chime when unlocking or discovering a new Codex concept.
   * D5 (587.33 Hz) transitioning into F#5 (739.99 Hz) with soft bell envelope.
   */
  public playCodexDiscovery(): void {
    if (this.isMutedState) return;
    const ctx = this.getContext();
    if (!ctx || !this.sfxGain) return;

    const now = ctx.currentTime;
    const sfxGain = this.sfxGain;
    const notes = [587.33, 739.99];

    notes.forEach((freq, idx) => {
      const startTime = now + idx * 0.12;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, startTime);

      gain.gain.setValueAtTime(0.001, startTime);
      gain.gain.linearRampToValueAtTime(0.12, startTime + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.85);

      osc.connect(gain);
      gain.connect(sfxGain);

      osc.start(startTime);
      osc.stop(startTime + 0.85);
    });
  }

  /**
   * Spatial stereo audio pulse for directional world events.
   * Uses Web Audio StereoPannerNode with pan in [-1.0 (left), 1.0 (right)].
   */
  public playSpatialPulse(pan: number, frequency = 220, duration = 0.4): void {
    if (this.isMutedState) return;
    const ctx = this.getContext();
    if (!ctx || !this.sfxGain) return;

    const clampedPan = Math.max(-1.0, Math.min(1.0, pan));
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(frequency, now);
    osc.frequency.exponentialRampToValueAtTime(frequency * 0.8, now + duration);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.08, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    // Stereo panning if supported by browser Web Audio API
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(clampedPan, now);
      osc.connect(gain);
      gain.connect(panner);
      panner.connect(this.sfxGain);
    } else {
      osc.connect(gain);
      gain.connect(this.sfxGain);
    }

    osc.start(now);
    osc.stop(now + duration);
  }
}

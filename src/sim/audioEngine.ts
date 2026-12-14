import { SurfaceType, VehicleTelemetry } from '../types/simulator';

export interface DecodedEngineAudioInfo {
  format: 'wav' | 'mp3' | 'ogg';
  mimeType: string;
  durationSec: number;
  arrayBuffer: ArrayBuffer;
  audioBuffer: AudioBuffer;
}

export interface AudioSpatialState {
  pan: number; // -1 (left) .. +1 (right) relative to camera
  distanceM: number; // distance from camera to car
  rearAspect: number; // 0 (front of car) .. 1 (behind exhaust)
  inCockpit: boolean; // inside enclosed cabin perspective
  lateralG: number; // lateral cornering G for L/R tire squeal load balance
}

const DEFAULT_SPATIAL: AudioSpatialState = {
  pan: 0,
  distanceM: 5,
  rearAspect: 0.85,
  inCockpit: false,
  lateralG: 0,
};

const AUDIO_EXT_MAP: Record<string, { format: 'wav' | 'mp3' | 'ogg'; mime: string }> = {
  wav: { format: 'wav', mime: 'audio/wav' },
  mp3: { format: 'mp3', mime: 'audio/mpeg' },
  ogg: { format: 'ogg', mime: 'audio/ogg' },
};

const AUDIO_MIME_MAP: Record<string, 'wav' | 'mp3' | 'ogg'> = {
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/vnd.wave': 'wav',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/ogg': 'ogg',
  'application/ogg': 'ogg',
};

const safeNum = (v: number, fallback = 0): number => (Number.isFinite(v) ? v : fallback);

export function detectSupportedAudioFormat(
  fileName: string,
  mimeType: string
): { format: 'wav' | 'mp3' | 'ogg'; mimeType: string } | null {
  const dot = fileName.lastIndexOf('.');
  const ext = dot >= 0 ? fileName.slice(dot + 1).toLowerCase() : '';
  if (ext && AUDIO_EXT_MAP[ext]) {
    return {
      format: AUDIO_EXT_MAP[ext].format,
      mimeType: mimeType || AUDIO_EXT_MAP[ext].mime,
    };
  }
  const cleanMime = mimeType.toLowerCase().split(';')[0].trim();
  if (cleanMime && AUDIO_MIME_MAP[cleanMime]) {
    return { format: AUDIO_MIME_MAP[cleanMime], mimeType: cleanMime };
  }
  return null;
}

export async function decodeEngineAudioFile(
  file: File,
  sharedCtx?: AudioContext | null
): Promise<DecodedEngineAudioInfo> {
  const detected = detectSupportedAudioFormat(file.name, file.type);
  if (!detected) {
    throw new Error(
      `Unsupported audio format "${file.name}". Please select a WAV, MP3, or OGG file.`
    );
  }
  if (file.size === 0) {
    throw new Error(`The selected audio file "${file.name}" is empty (0 bytes).`);
  }
  if (file.size > 35 * 1024 * 1024) {
    throw new Error(
      `Audio file "${file.name}" is too large (${(file.size / (1024 * 1024)).toFixed(1)} MB). Please choose a clip under 35 MB.`
    );
  }

  const arrayBuffer = await file.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Web Audio API is not supported in this browser.');
  }

  const tempCtx = sharedCtx ?? new AudioCtx();
  const shouldClose = !sharedCtx;
  try {
    const audioBuffer = await tempCtx.decodeAudioData(arrayBuffer.slice(0));
    if (!audioBuffer || audioBuffer.duration < 0.05 || audioBuffer.numberOfChannels === 0) {
      throw new Error(`Audio file "${file.name}" contains no playable sound data.`);
    }
    return {
      format: detected.format,
      mimeType: detected.mimeType,
      durationSec: audioBuffer.duration,
      arrayBuffer,
      audioBuffer,
    };
  } catch (err) {
    if (err instanceof Error && err.message.includes('no playable sound')) {
      throw err;
    }
    throw new Error(
      `Could not decode "${file.name}". Ensure it is a valid, uncorrupted ${detected.format.toUpperCase()} audio file.`
    );
  } finally {
    if (shouldClose) {
      tempCtx.close().catch(() => {});
    }
  }
}

export class VehicleAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterLimiter: DynamicsCompressorNode | null = null;

  // Spatial Stereo Car Bus (pans & attenuates car relative to camera without phase comb-filtering)
  private carPerspectiveFilter: BiquadFilterNode | null = null;
  private carDistanceGain: GainNode | null = null;
  private carMasterPanner: StereoPannerNode | null = null;

  // Built-in Multi-Layer GT Engine Synth Nodes (phase-locked, zero beat-warble)
  private oscFund: OscillatorNode | null = null;
  private oscMidHarm: OscillatorNode | null = null;
  private oscRumble: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private lopeLfo: OscillatorNode | null = null;
  private lopeGain: GainNode | null = null;

  private exhaustLowFilter: BiquadFilterNode | null = null;
  private exhaustFormantFilter: BiquadFilterNode | null = null;
  private exhaustLowGain: GainNode | null = null;
  private exhaustSnarlGain: GainNode | null = null;
  private subGain: GainNode | null = null;
  private engineGain: GainNode | null = null;

  // Throttle Air Intake / Induction Growl Layer (clean stereo filtered noise, no AM buzz)
  private intakeFilter: BiquadFilterNode | null = null;
  private intakeGain: GainNode | null = null;

  // Starter Motor Cranking Cadence Layer
  private crankMotorOsc: OscillatorNode | null = null;
  private crankPulseLfo: OscillatorNode | null = null;
  private crankGain: GainNode | null = null;

  // Gearbox Straight-Cut Whine
  private oscWhine: OscillatorNode | null = null;
  private whineGain: GainNode | null = null;

  // Custom Imported Engine Audio Chain
  private customEngineSource: AudioBufferSourceNode | null = null;
  private customEngineFilter: BiquadFilterNode | null = null;
  private customEngineGain: GainNode | null = null;
  private customAudioBuffer: AudioBuffer | null = null;
  private pendingRawAudioBuffer: ArrayBuffer | null = null;
  private customBaseRpm = 1800;
  private customLoadVersion = 0;

  // Seamless Stereo Noise Channels (Tire Squeal L/R, Road/Gravel, Wind)
  private noiseBufferStereo: AudioBuffer | null = null;
  private squealFilterL: BiquadFilterNode | null = null;
  private squealFilterR: BiquadFilterNode | null = null;
  private squealGainL: GainNode | null = null;
  private squealGainR: GainNode | null = null;
  private roadNoiseFilter: BiquadFilterNode | null = null;
  private roadNoiseGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  // Horn Oscillators
  private hornOscA: OscillatorNode | null = null;
  private hornOscB: OscillatorNode | null = null;
  private hornGain: GainNode | null = null;

  private enabled = true;
  private volume = 0.7;
  private initialized = false;
  private prevSignalBlink = false;
  private prevThrottle = 0;
  private prevRpm = 0;
  private lastPopTime = 0;
  private lastLimiterPopTime = 0;
  private lastSpatial: AudioSpatialState = { ...DEFAULT_SPATIAL };

  public getContext(): AudioContext | null {
    return this.ctx;
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.setupGraph();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.ctx && this.pendingRawAudioBuffer && !this.customAudioBuffer) {
      const buf = this.pendingRawAudioBuffer;
      const baseRpm = this.customBaseRpm;
      this.setCustomEngineSoundBuffer(buf, baseRpm).catch(() => {});
    }
  }

  private createStereoPanNode(ctx: AudioContext, pan: number): StereoPannerNode {
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    return p;
  }

  private buildCombustionWave(
    ctx: AudioContext,
    harmonics: number[],
    skew = 0.35
  ): PeriodicWave {
    const len = harmonics.length + 1;
    const real = new Float32Array(len);
    const imag = new Float32Array(len);
    for (let i = 0; i < harmonics.length; i++) {
      const n = i + 1;
      const amp = harmonics[i];
      real[n] = amp * Math.sin(n * skew) * 0.58;
      imag[n] = amp * Math.cos(n * skew * 0.5);
    }
    return ctx.createPeriodicWave(real, imag, { disableNormalization: false });
  }

  private buildSeamlessStereoPinkNoise(ctx: AudioContext, durationSec = 3.0): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const len = Math.floor(sampleRate * durationSec);
    const crossLen = Math.min(4096, Math.floor(len * 0.1));
    const buf = ctx.createBuffer(2, len, sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const raw = new Float32Array(len + crossLen);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < raw.length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        raw[i] = (b0 + b1 + b2 + white * 0.16) * 0.72;
      }
      // Equal-power crossfade at loop boundary so continuous loops never click
      const out = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        if (i < crossLen) {
          const t = i / crossLen;
          const fadeIn = Math.sin(t * Math.PI * 0.5);
          const fadeOut = Math.cos(t * Math.PI * 0.5);
          out[i] = raw[i] * fadeIn + raw[len + i] * fadeOut;
        } else {
          out[i] = raw[i];
        }
      }
    }
    return buf;
  }

  private setupGraph(): void {
    if (!this.ctx || this.initialized) return;
    const ctx = this.ctx;

    // Gentle Protective Output Limiter (high threshold so normal engine & shifts NEVER duck/cut out)
    this.masterLimiter = ctx.createDynamicsCompressor();
    this.masterLimiter.threshold.value = -3.5;
    this.masterLimiter.knee.value = 6;
    this.masterLimiter.ratio.value = 6;
    this.masterLimiter.attack.value = 0.005;
    this.masterLimiter.release.value = 0.12;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.enabled ? this.volume : 0;
    this.masterLimiter.connect(this.masterGain).connect(ctx.destination);

    // Spatial Stereo Vehicle Bus (preserves internal L/R stereo stage while panning/attenuating cleanly)
    this.carPerspectiveFilter = ctx.createBiquadFilter();
    this.carPerspectiveFilter.type = 'lowpass';
    this.carPerspectiveFilter.frequency.value = 7200;
    this.carPerspectiveFilter.Q.value = 0.55;

    this.carDistanceGain = ctx.createGain();
    this.carDistanceGain.gain.value = 1.0;

    this.carMasterPanner = this.createStereoPanNode(ctx, 0);

    this.carPerspectiveFilter
      .connect(this.carDistanceGain)
      .connect(this.carMasterPanner)
      .connect(this.masterLimiter);

    // 1. Multi-Layer GT Sports Engine Synth (Phase-coherent L/R Stereo Spectral Width)
    const combustWave = this.buildCombustionWave(
      ctx,
      [1.0, 0.84, 0.62, 0.44, 0.29, 0.19, 0.12, 0.075, 0.045, 0.025, 0.014],
      0.42
    );
    const snarlWave = this.buildCombustionWave(
      ctx,
      [0.32, 0.85, 0.90, 0.70, 0.52, 0.36, 0.24, 0.15, 0.095, 0.055, 0.03],
      0.76
    );

    // Warm Asymmetric Soft-Clip Saturation (no 2x oversampling CPU spike on mobile)
    const headerShaper = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i * 2) / 256 - 1;
      curve[i] = Math.tanh(x * 1.95 + 0.12 * x * x) * 0.9;
    }
    headerShaper.curve = curve;

    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineGain.connect(this.carPerspectiveFilter);

    // Exhaust Muffler Warm Body (slightly left-centered) & Header Snarl Formant (slightly right-centered)
    // Using complementary L/R stereo spectral balance gives wide stereo body WITHOUT pitch beat-warbling
    this.exhaustLowFilter = ctx.createBiquadFilter();
    this.exhaustLowFilter.type = 'lowpass';
    this.exhaustLowFilter.frequency.value = 260;
    this.exhaustLowFilter.Q.value = 1.8;
    this.exhaustLowGain = ctx.createGain();
    this.exhaustLowGain.gain.value = 0.65;
    const lowPan = this.createStereoPanNode(ctx, -0.22);

    this.exhaustFormantFilter = ctx.createBiquadFilter();
    this.exhaustFormantFilter.type = 'bandpass';
    this.exhaustFormantFilter.frequency.value = 500;
    this.exhaustFormantFilter.Q.value = 1.35;
    this.exhaustSnarlGain = ctx.createGain();
    this.exhaustSnarlGain.gain.value = 0.42;
    const snarlPan = this.createStereoPanNode(ctx, 0.24);

    headerShaper
      .connect(this.exhaustLowFilter)
      .connect(this.exhaustLowGain)
      .connect(lowPan)
      .connect(this.engineGain);
    headerShaper
      .connect(this.exhaustFormantFilter)
      .connect(this.exhaustSnarlGain)
      .connect(snarlPan)
      .connect(this.engineGain);

    // Core Combustion Oscillators (locked frequency ratios = pure clean growl, zero warble)
    this.oscFund = ctx.createOscillator();
    this.oscFund.setPeriodicWave(combustWave);
    this.oscFund.frequency.value = 40;

    this.oscMidHarm = ctx.createOscillator();
    this.oscMidHarm.setPeriodicWave(snarlWave);
    this.oscMidHarm.frequency.value = 80;

    this.oscRumble = ctx.createOscillator();
    this.oscRumble.setPeriodicWave(combustWave);
    this.oscRumble.frequency.value = 20;

    this.oscSub = ctx.createOscillator();
    this.oscSub.type = 'sine';
    this.oscSub.frequency.value = 20;

    const subFilter = ctx.createBiquadFilter();
    subFilter.type = 'lowpass';
    subFilter.frequency.value = 135;
    this.subGain = ctx.createGain();
    this.subGain.gain.value = 0.48;

    // Subtle Camshaft Idle Lope LFO
    this.lopeLfo = ctx.createOscillator();
    this.lopeLfo.type = 'sine';
    this.lopeLfo.frequency.value = 4.4;
    this.lopeGain = ctx.createGain();
    this.lopeGain.gain.value = 0.85;
    this.lopeLfo.connect(this.lopeGain);
    this.lopeGain.connect(this.oscFund.frequency);
    this.lopeGain.connect(this.oscRumble.frequency);

    const fundGain = ctx.createGain();
    fundGain.gain.value = 0.56;
    const midHarmGain = ctx.createGain();
    midHarmGain.gain.value = 0.34;
    const rumbleGain = ctx.createGain();
    rumbleGain.gain.value = 0.26;

    // Gentle stereo spread between fundamental, midrange snarl, and rumble
    const fundPan = this.createStereoPanNode(ctx, -0.14);
    const midPan = this.createStereoPanNode(ctx, 0.16);

    this.oscFund.connect(fundGain).connect(fundPan).connect(headerShaper);
    this.oscMidHarm.connect(midHarmGain).connect(midPan).connect(this.exhaustFormantFilter);
    this.oscRumble.connect(rumbleGain).connect(headerShaper);
    this.oscSub.connect(subFilter).connect(this.subGain).connect(this.engineGain);

    this.oscFund.start();
    this.oscMidHarm.start();
    this.oscRumble.start();
    this.oscSub.start();
    this.lopeLfo.start();

    // 2. Seamless 2-Channel Decorrelated Stereo Pink Noise Buffer
    this.noiseBufferStereo = this.buildSeamlessStereoPinkNoise(ctx, 3.0);

    // Throttle Air Intake / Induction Growl Layer (smooth resonant stereo noise, zero AM buzz)
    const intakeSrc = ctx.createBufferSource();
    intakeSrc.buffer = this.noiseBufferStereo;
    intakeSrc.loop = true;

    this.intakeFilter = ctx.createBiquadFilter();
    this.intakeFilter.type = 'bandpass';
    this.intakeFilter.frequency.value = 440;
    this.intakeFilter.Q.value = 1.4;

    this.intakeGain = ctx.createGain();
    this.intakeGain.gain.value = 0;

    intakeSrc
      .connect(this.intakeFilter)
      .connect(this.intakeGain)
      .connect(this.carPerspectiveFilter);
    intakeSrc.start();

    // Starter Motor Cranking Cadence Layer
    this.crankMotorOsc = ctx.createOscillator();
    this.crankMotorOsc.type = 'triangle';
    this.crankMotorOsc.frequency.value = 285;
    const crankFilter = ctx.createBiquadFilter();
    crankFilter.type = 'bandpass';
    crankFilter.frequency.value = 540;
    crankFilter.Q.value = 1.8;

    this.crankGain = ctx.createGain();
    this.crankGain.gain.value = 0;

    const crankCarrier = ctx.createGain();
    crankCarrier.gain.value = 0.55;
    this.crankPulseLfo = ctx.createOscillator();
    this.crankPulseLfo.type = 'sine';
    this.crankPulseLfo.frequency.value = 5.4;
    const crankLfoDepth = ctx.createGain();
    crankLfoDepth.gain.value = 0.4;
    const crankPitchDepth = ctx.createGain();
    crankPitchDepth.gain.value = 34;
    this.crankPulseLfo.connect(crankLfoDepth).connect(crankCarrier.gain);
    this.crankPulseLfo.connect(crankPitchDepth).connect(this.crankMotorOsc.frequency);

    this.crankMotorOsc
      .connect(crankFilter)
      .connect(crankCarrier)
      .connect(this.crankGain)
      .connect(this.carPerspectiveFilter);
    this.crankMotorOsc.start();
    this.crankPulseLfo.start();

    // Straight-cut Gearbox / Differential Whine Layer
    this.oscWhine = ctx.createOscillator();
    this.oscWhine.type = 'sine';
    this.oscWhine.frequency.value = 220;
    this.whineGain = ctx.createGain();
    this.whineGain.gain.value = 0;
    const whinePan = this.createStereoPanNode(ctx, -0.08);
    this.oscWhine.connect(this.whineGain).connect(whinePan).connect(this.carPerspectiveFilter);
    this.oscWhine.start();

    // 1b. Custom Imported Engine Audio Chain (routed through spatial car bus)
    this.customEngineFilter = ctx.createBiquadFilter();
    this.customEngineFilter.type = 'lowpass';
    this.customEngineFilter.frequency.value = 1600;
    this.customEngineFilter.Q.value = 0.8;

    this.customEngineGain = ctx.createGain();
    this.customEngineGain.gain.value = 0;
    this.customEngineFilter.connect(this.customEngineGain).connect(this.carPerspectiveFilter);

    // 3. Stereo Tire Squeal (L/R balanced by lateral cornering load)
    const squealSrcL = ctx.createBufferSource();
    squealSrcL.buffer = this.noiseBufferStereo;
    squealSrcL.loop = true;
    const squealSrcR = ctx.createBufferSource();
    squealSrcR.buffer = this.noiseBufferStereo;
    squealSrcR.loop = true;

    this.squealFilterL = ctx.createBiquadFilter();
    this.squealFilterL.type = 'bandpass';
    this.squealFilterL.frequency.value = 1040;
    this.squealFilterL.Q.value = 6.8;
    this.squealGainL = ctx.createGain();
    this.squealGainL.gain.value = 0;
    const squealPanL = this.createStereoPanNode(ctx, -0.55);
    squealSrcL
      .connect(this.squealFilterL)
      .connect(this.squealGainL)
      .connect(squealPanL)
      .connect(this.masterLimiter);

    this.squealFilterR = ctx.createBiquadFilter();
    this.squealFilterR.type = 'bandpass';
    this.squealFilterR.frequency.value = 1085;
    this.squealFilterR.Q.value = 6.8;
    this.squealGainR = ctx.createGain();
    this.squealGainR.gain.value = 0;
    const squealPanR = this.createStereoPanNode(ctx, 0.55);
    squealSrcR
      .connect(this.squealFilterR)
      .connect(this.squealGainR)
      .connect(squealPanR)
      .connect(this.masterLimiter);

    squealSrcL.start(0, 0);
    squealSrcR.start(0, 1.1);

    // True Stereo Road / Gravel / Dirt Texture Noise
    const roadSrc = ctx.createBufferSource();
    roadSrc.buffer = this.noiseBufferStereo;
    roadSrc.loop = true;
    this.roadNoiseFilter = ctx.createBiquadFilter();
    this.roadNoiseFilter.type = 'lowpass';
    this.roadNoiseFilter.frequency.value = 320;
    this.roadNoiseGain = ctx.createGain();
    this.roadNoiseGain.gain.value = 0;
    roadSrc.connect(this.roadNoiseFilter).connect(this.roadNoiseGain).connect(this.masterLimiter);
    roadSrc.start(0, 0.4);

    // True Stereo Wind Ambience
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = this.noiseBufferStereo;
    windSrc.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 420;
    this.windFilter.Q.value = 1.0;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    windSrc.connect(this.windFilter).connect(this.windGain).connect(this.masterLimiter);
    windSrc.start(0, 1.8);

    // 4. Dual-Tone Automotive Horn (spatialized with car)
    this.hornGain = ctx.createGain();
    this.hornGain.gain.value = 0;
    const hornFilter = ctx.createBiquadFilter();
    hornFilter.type = 'lowpass';
    hornFilter.frequency.value = 1950;

    this.hornOscA = ctx.createOscillator();
    this.hornOscA.type = 'sawtooth';
    this.hornOscA.frequency.value = 410;
    this.hornOscB = ctx.createOscillator();
    this.hornOscB.type = 'sawtooth';
    this.hornOscB.frequency.value = 515;

    this.hornOscA.connect(hornFilter);
    this.hornOscB.connect(hornFilter);
    hornFilter.connect(this.hornGain).connect(this.carDistanceGain);
    this.hornOscA.start();
    this.hornOscB.start();

    this.initialized = true;

    if (this.customAudioBuffer) {
      this.startCustomSourceNode();
    }
  }

  private stopCustomSourceNode(): void {
    if (this.customEngineSource) {
      try {
        this.customEngineSource.stop();
        this.customEngineSource.disconnect();
      } catch {
        // ignore if already stopped
      }
      this.customEngineSource = null;
    }
  }

  private startCustomSourceNode(): void {
    if (!this.ctx || !this.customEngineFilter || !this.customAudioBuffer) return;
    this.stopCustomSourceNode();
    const src = this.ctx.createBufferSource();
    src.buffer = this.customAudioBuffer;
    src.loop = true;
    src.playbackRate.value = 0.5;
    src.connect(this.customEngineFilter);
    src.start(0);
    this.customEngineSource = src;
  }

  public async setCustomEngineSoundBuffer(
    rawBuffer: ArrayBuffer,
    baseRpm = 1800
  ): Promise<void> {
    this.customBaseRpm = Math.max(600, baseRpm);
    this.pendingRawAudioBuffer = rawBuffer;
    const version = ++this.customLoadVersion;

    if (!this.ctx) {
      return;
    }

    const decoded = await this.ctx.decodeAudioData(rawBuffer.slice(0));
    if (version !== this.customLoadVersion || !this.ctx) return;

    this.customAudioBuffer = decoded;
    this.pendingRawAudioBuffer = null;
    this.startCustomSourceNode();
  }

  public setCustomDecodedAudio(audioBuffer: AudioBuffer, baseRpm = 1800): void {
    this.customLoadVersion++;
    this.customBaseRpm = Math.max(600, baseRpm);
    this.pendingRawAudioBuffer = null;
    this.customAudioBuffer = audioBuffer;
    if (this.ctx) {
      this.startCustomSourceNode();
    }
  }

  public setCustomBaseRpm(baseRpm: number): void {
    this.customBaseRpm = Math.max(600, baseRpm);
  }

  public clearCustomEngineSound(): void {
    this.customLoadVersion++;
    this.pendingRawAudioBuffer = null;
    this.customAudioBuffer = null;
    this.stopCustomSourceNode();
    if (this.customEngineGain && this.ctx) {
      this.customEngineGain.gain.setTargetAtTime(0, this.ctx.currentTime + 0.006, 0.04);
    }
  }

  public setSettings(enabled: boolean, volume: number): void {
    this.enabled = enabled;
    this.volume = volume;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        enabled ? safeNum(volume, 0.7) : 0,
        this.ctx.currentTime + 0.006,
        0.05
      );
    }
  }

  public update(
    t: VehicleTelemetry,
    hornActive: boolean,
    bumpImpulse: number,
    spatial: AudioSpatialState = DEFAULT_SPATIAL
  ): void {
    if (!this.ctx || !this.initialized || this.ctx.state !== 'running') return;
    // Slight lookahead prevents sample-quantum timing glitches on continuous AudioParam updates
    const now = this.ctx.currentTime;
    const tAt = now + 0.008;
    this.lastSpatial = spatial;

    const rpm = safeNum(t.rpm, 0);
    const speedKmh = safeNum(t.speedKmh, 0);
    const throttle = safeNum(t.throttle, 0);
    const wheelSlip = safeNum(t.wheelSlip, 0);
    const pan = Math.max(-0.9, Math.min(0.9, safeNum(spatial.pan, 0)));
    const distanceM = Math.max(0, safeNum(spatial.distanceM, 5));
    const rearAspect = Math.max(0, Math.min(1, safeNum(spatial.rearAspect, 0.85)));
    const latG = safeNum(spatial.lateralG, 0);

    // 0. Update Stereo Car Spatial Stage (3D camera panning, distance attenuation & cabin filter)
    if (this.carMasterPanner && this.carDistanceGain && this.carPerspectiveFilter) {
      this.carMasterPanner.pan.setTargetAtTime(pan, tAt, 0.04);

      const distOver = Math.max(0, distanceM - 7.5);
      const distAtten = spatial.inCockpit ? 0.94 : Math.max(0.08, 1 / (1 + distOver * 0.085));
      this.carDistanceGain.gain.setTargetAtTime(distAtten, tAt, 0.045);

      const perspCutoff = spatial.inCockpit
        ? 2450
        : Math.max(1200, 7600 - distOver * 85);
      this.carPerspectiveFilter.frequency.setTargetAtTime(perspCutoff, tAt, 0.05);
    }

    const usingCustom = Boolean(this.customEngineSource && this.customAudioBuffer);

    // 1. Engine RPM, Load, Cranking & Induction Synth (or Custom Sample Playback)
    if (t.engineRunning || t.engineCranking) {
      const rpmNorm = Math.min(1, Math.max(0, rpm / 7200));
      const engineBraking = throttle < 0.06 && t.clutchBitePct > 40 && rpm > 1700;

      if (usingCustom && this.customEngineSource && this.customEngineFilter && this.customEngineGain) {
        this.engineGain!.gain.setTargetAtTime(0, tAt, 0.03);
        this.intakeGain!.gain.setTargetAtTime(0, tAt, 0.03);
        this.crankGain!.gain.setTargetAtTime(0, tAt, 0.03);

        const rawRate = t.engineCranking ? 0.42 : rpm / Math.max(600, this.customBaseRpm);
        const playbackRate = Math.min(3.2, Math.max(0.38, rawRate));
        this.customEngineSource.playbackRate.setTargetAtTime(playbackRate, tAt, 0.04);

        const cutoff = 520 + rpmNorm * 4400 + throttle * 3400 + (engineBraking ? 450 : 0);
        this.customEngineFilter.frequency.setTargetAtTime(cutoff, tAt, 0.045);

        const customAmp = t.engineCranking
          ? 0.34
          : 0.42 + rpmNorm * 0.28 + throttle * 0.28 + (engineBraking ? 0.08 : 0);
        this.customEngineGain.gain.setTargetAtTime(customAmp, tAt, 0.045);
      } else {
        if (this.customEngineGain) {
          this.customEngineGain.gain.setTargetAtTime(0, tAt, 0.04);
        }

        // Rich V6/V8 GT firing cadence: (RPM / 60) * 3.0 -> ~40 Hz idle up to ~360 Hz redline
        const crankPulseMod = t.engineCranking ? 1 + 0.14 * Math.sin(now * 34.0) : 1.0;
        const fireHz = Math.max(16, (rpm / 60) * 3.0) * crankPulseMod;

        this.oscFund!.frequency.setTargetAtTime(fireHz, tAt, 0.025);
        this.oscMidHarm!.frequency.setTargetAtTime(fireHz * 2.0, tAt, 0.025);
        this.oscRumble!.frequency.setTargetAtTime(fireHz * 0.502, tAt, 0.028);
        this.oscSub!.frequency.setTargetAtTime(fireHz * 0.5, tAt, 0.028);

        // Camshaft idle lope fades out smoothly once revs climb
        const idleLopeDepth = t.engineCranking ? 0 : Math.max(0, 1 - (rpm - 750) / 1400) * 1.1;
        this.lopeGain!.gain.setTargetAtTime(idleLopeDepth, tAt, 0.06);

        // Dynamic Exhaust Low-Pass + Header Snarl Formant tuned by load & camera angle
        const exhaustPresence = 0.6 + rearAspect * 0.45;
        const lowCutoff = 185 + rpmNorm * 1250 + throttle * 780 + (engineBraking ? 240 : 0);
        this.exhaustLowFilter!.frequency.setTargetAtTime(lowCutoff, tAt, 0.035);

        const formantHz = 400 + rpmNorm * 1350 + throttle * 440;
        this.exhaustFormantFilter!.frequency.setTargetAtTime(formantHz, tAt, 0.035);
        this.exhaustSnarlGain!.gain.setTargetAtTime(
          (0.22 + throttle * 0.36 + rpmNorm * 0.28) * exhaustPresence,
          tAt,
          0.04
        );

        this.subGain!.gain.setTargetAtTime(spatial.inCockpit ? 0.54 : 0.42, tAt, 0.045);

        const baseAmp = t.engineCranking
          ? 0.13
          : 0.14 + rpmNorm * 0.15 + throttle * 0.12 + (engineBraking ? 0.05 : 0);
        this.engineGain!.gain.setTargetAtTime(baseAmp, tAt, 0.035);

        // Air Intake / Induction Growl (smooth filtered broadband roar, zero AM buzz)
        const intakeFrontBoost = spatial.inCockpit ? 1.2 : 1.1 - rearAspect * 0.35;
        const intakeCutoff = 340 + rpmNorm * 1150 + throttle * 520;
        this.intakeFilter!.frequency.setTargetAtTime(intakeCutoff, tAt, 0.035);
        const intakeAmp = t.engineCranking
          ? 0
          : (0.015 + throttle * (0.085 + rpmNorm * 0.095)) * intakeFrontBoost;
        this.intakeGain!.gain.setTargetAtTime(intakeAmp, tAt, 0.035);

        // Starter Motor Cranking Solenoid + Whir
        this.crankGain!.gain.setTargetAtTime(t.engineCranking ? 0.12 : 0, tAt, 0.03);

        // Subtle high-RPM fuel-cut limiter chatter near 7000 RPM
        if (
          t.engineRunning &&
          rpm > 6860 &&
          throttle > 0.65 &&
          now - this.lastLimiterPopTime > 0.11
        ) {
          this.lastLimiterPopTime = now;
          this.playExhaustPop(0.65, 0, (Math.random() - 0.5) * 0.5);
        }
      }

      // Transmission Straight-Cut Whine when in gear & moving
      if (this.oscWhine && this.whineGain) {
        const inDriveGear = t.gear !== 'P' && t.gear !== 'N' && t.clutchBitePct > 45;
        const whineHz = 185 + speedKmh * 5.9 + (t.gear === 'R' ? 220 : 0);
        const whineScale = spatial.inCockpit ? 1.25 : 0.72;
        const whineAmp =
          inDriveGear && speedKmh > 10
            ? Math.min(
                0.04,
                ((speedKmh / 160) * 0.024 + (t.gear === 'R' || t.gear === '1' ? 0.012 : 0)) *
                  whineScale
              )
            : 0;
        this.oscWhine.frequency.setTargetAtTime(whineHz, tAt, 0.05);
        this.whineGain.gain.setTargetAtTime(whineAmp, tAt, 0.05);
      }

      // Overrun Exhaust Crackle & Pops when lifting off throttle at mid/high RPM
      const sharpLift = this.prevThrottle > 0.42 && throttle < 0.08 && rpm > 3300;
      const sharpDownshiftDecel =
        engineBraking && rpm - this.prevRpm > 450 && rpm > 3700;
      if (
        !usingCustom &&
        t.engineRunning &&
        (sharpLift || sharpDownshiftDecel) &&
        now - this.lastPopTime > 0.55
      ) {
        this.lastPopTime = now;
        this.playExhaustPopCluster(rpm);
      }
    } else {
      this.engineGain!.gain.setTargetAtTime(0, tAt, 0.08);
      this.intakeGain!.gain.setTargetAtTime(0, tAt, 0.06);
      this.crankGain!.gain.setTargetAtTime(0, tAt, 0.04);
      if (this.customEngineGain) {
        this.customEngineGain.gain.setTargetAtTime(0, tAt, 0.08);
      }
      if (this.whineGain) {
        this.whineGain.gain.setTargetAtTime(0, tAt, 0.06);
      }
    }
    this.prevThrottle = throttle;
    this.prevRpm = rpm;

    // 2. Stereo Tire Squeal (balanced dynamically L/R by cornering lateral G)
    const onPaved = t.surfaceType === 'asphalt' || t.surfaceType === 'wet_asphalt';
    const squealThreshold = t.surfaceType === 'wet_asphalt' ? 0.35 : 0.25;
    const baseSqueal =
      onPaved && wheelSlip > squealThreshold && speedKmh > 6
        ? Math.min(0.18, (wheelSlip - squealThreshold) * 0.32)
        : 0;
    const latBias = Math.max(-0.42, Math.min(0.42, latG * 0.3));
    const squealFreq = 910 + wheelSlip * 340;
    this.squealGainL!.gain.setTargetAtTime(baseSqueal * (1 - latBias), tAt, 0.045);
    this.squealGainR!.gain.setTargetAtTime(baseSqueal * (1 + latBias), tAt, 0.045);
    this.squealFilterL!.frequency.setTargetAtTime(squealFreq * 0.985, tAt, 0.05);
    this.squealFilterR!.frequency.setTargetAtTime(squealFreq * 1.015, tAt, 0.05);

    // 3. Stereo Road & Off-Road Surface Texture Noise
    const speedFrac = Math.min(1, speedKmh / 110);
    let surfaceMult = 0.07;
    let roadCutoff = 260;
    if (t.surfaceType === 'gravel') {
      surfaceMult = 0.22;
      roadCutoff = 920;
    } else if (t.surfaceType === 'dirt') {
      surfaceMult = 0.19;
      roadCutoff = 600;
    } else if (t.surfaceType === 'grass') {
      surfaceMult = 0.16;
      roadCutoff = 460;
    } else if (t.surfaceType === 'wet_asphalt') {
      surfaceMult = 0.14;
      roadCutoff = 1100;
    }
    this.roadNoiseFilter!.frequency.setTargetAtTime(roadCutoff + speedFrac * 380, tAt, 0.06);
    this.roadNoiseGain!.gain.setTargetAtTime(speedFrac * surfaceMult, tAt, 0.055);

    // 4. Stereo Wind Ambience
    const windLvl =
      speedKmh > 35
        ? Math.min(0.11, ((speedKmh - 35) / 140) * 0.11) * (spatial.inCockpit ? 0.6 : 1.0)
        : 0;
    this.windFilter!.frequency.setTargetAtTime(360 + speedFrac * 320, tAt, 0.08);
    this.windGain!.gain.setTargetAtTime(windLvl, tAt, 0.08);

    // 5. Dual-Tone Horn
    this.hornGain!.gain.setTargetAtTime(hornActive ? 0.19 : 0, tAt, 0.025);

    // 6. Cabin Turn Signal Relay Click
    if ((t.leftSignal || t.rightSignal) && t.signalBlinkOn !== this.prevSignalBlink) {
      this.playSignalTick(t.signalBlinkOn);
    }
    this.prevSignalBlink = t.signalBlinkOn;

    // 7. Suspension / Collision Thud
    if (bumpImpulse > 0.15) {
      this.playBump(bumpImpulse);
    }
  }

  public playGearShift(): void {
    if (!this.ctx || !this.masterLimiter || !this.enabled || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const pan = this.createStereoPanNode(this.ctx, this.lastSpatial.inCockpit ? -0.18 : 0);
    pan.connect(this.masterLimiter);

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.075);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.18, now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    osc.connect(g).connect(pan);
    osc.onended = () => {
      osc.disconnect();
      g.disconnect();
      pan.disconnect();
    };
    osc.start(now);
    osc.stop(now + 0.09);

    const click = this.ctx.createOscillator();
    const cg = this.ctx.createGain();
    click.type = 'triangle';
    click.frequency.setValueAtTime(1320, now + 0.012);
    click.frequency.exponentialRampToValueAtTime(520, now + 0.036);
    cg.gain.setValueAtTime(0.001, now + 0.012);
    cg.gain.linearRampToValueAtTime(0.045, now + 0.015);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    click.connect(cg).connect(pan);
    click.onended = () => {
      click.disconnect();
      cg.disconnect();
    };
    click.start(now + 0.012);
    click.stop(now + 0.045);
  }

  public playBump(intensity: number): void {
    if (!this.ctx || !this.masterLimiter || !this.enabled || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const panVal = Math.max(-0.5, Math.min(0.5, safeNum(this.lastSpatial.pan, 0)));
    const pan = this.createStereoPanNode(this.ctx, panVal);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    const amp = Math.min(0.24, safeNum(intensity, 0.2) * 0.24);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(30, now + 0.12);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(amp, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(g).connect(pan).connect(this.masterLimiter);
    osc.onended = () => {
      osc.disconnect();
      g.disconnect();
      pan.disconnect();
    };
    osc.start(now);
    osc.stop(now + 0.14);
  }

  private playExhaustPop(scale = 1.0, offsetSec = 0, exhaustPan = 0): void {
    if (
      !this.ctx ||
      !this.carDistanceGain ||
      !this.noiseBufferStereo ||
      !this.enabled ||
      this.ctx.state !== 'running'
    ) {
      return;
    }
    const t0 = this.ctx.currentTime + offsetSec;
    const rearBoost = 0.55 + safeNum(this.lastSpatial.rearAspect, 0.85) * 0.55;
    const amp = 0.14 * scale * rearBoost;

    const tipPan = this.createStereoPanNode(
      this.ctx,
      Math.max(-0.75, Math.min(0.75, exhaustPan))
    );
    tipPan.connect(this.carDistanceGain);

    // Snappy exhaust crackle noise burst (clean 4ms attack ramp avoids hard click)
    const nSrc = this.ctx.createBufferSource();
    nSrc.buffer = this.noiseBufferStereo;
    const nFilt = this.ctx.createBiquadFilter();
    nFilt.type = 'bandpass';
    nFilt.frequency.setValueAtTime(720 + Math.random() * 480, t0);
    nFilt.Q.value = 1.3;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.001, t0);
    nGain.gain.linearRampToValueAtTime(amp * 0.85, t0 + 0.004);
    nGain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.065);
    nSrc.connect(nFilt).connect(nGain).connect(tipPan);
    nSrc.onended = () => {
      nSrc.disconnect();
      nFilt.disconnect();
      nGain.disconnect();
    };
    nSrc.start(t0, Math.random() * 1.8, 0.075);

    // Resonant tailpipe sub-pop
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(135 + Math.random() * 55, t0);
    osc.frequency.exponentialRampToValueAtTime(38, t0 + 0.08);
    g.gain.setValueAtTime(0.001, t0);
    g.gain.linearRampToValueAtTime(amp * 0.75, t0 + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.085);
    osc.connect(g).connect(tipPan);
    osc.onended = () => {
      osc.disconnect();
      g.disconnect();
      tipPan.disconnect();
    };
    osc.start(t0);
    osc.stop(t0 + 0.09);
  }

  private playExhaustPopCluster(rpm: number): void {
    const count = rpm > 4800 ? 2 : 1;
    let delay = 0;
    for (let i = 0; i < count; i++) {
      const tipSide = i % 2 === 0 ? -0.38 : 0.38;
      const scale = i === 0 ? 1.0 : 0.72;
      this.playExhaustPop(scale, delay, tipSide);
      delay += 0.075 + Math.random() * 0.06;
    }
  }

  public playFootstep(surface: SurfaceType, sprinting: boolean): void {
    if (!this.ctx || !this.masterLimiter || !this.enabled || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    const baseFreq =
      surface === 'gravel' || surface === 'dirt' ? 140 : surface === 'grass' ? 95 : 115;
    osc.frequency.setValueAtTime(baseFreq * (sprinting ? 1.15 : 1.0), now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.055);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(sprinting ? 0.11 : 0.07, now + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(g).connect(this.masterLimiter);
    osc.onended = () => {
      osc.disconnect();
      g.disconnect();
    };
    osc.start(now);
    osc.stop(now + 0.065);
  }

  public playDoorToggle(entering: boolean): void {
    if (!this.ctx || !this.masterLimiter || !this.enabled || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const pan = this.createStereoPanNode(this.ctx, entering ? -0.35 : 0.35);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(entering ? 120 : 165, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.11);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.18, now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g).connect(pan).connect(this.masterLimiter);
    osc.onended = () => {
      osc.disconnect();
      g.disconnect();
      pan.disconnect();
    };
    osc.start(now);
    osc.stop(now + 0.13);
  }

  private playSignalTick(on: boolean): void {
    if (!this.ctx || !this.masterLimiter || !this.enabled) return;
    const now = this.ctx.currentTime;
    const pan = this.createStereoPanNode(this.ctx, this.lastSpatial.inCockpit ? 0.16 : 0);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(on ? 880 : 660, now);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.04, now + 0.003);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.025);
    osc.connect(g).connect(pan).connect(this.masterLimiter);
    osc.onended = () => {
      osc.disconnect();
      g.disconnect();
      pan.disconnect();
    };
    osc.start(now);
    osc.stop(now + 0.03);
  }

  public dispose(): void {
    this.stopCustomSourceNode();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
      this.initialized = false;
    }
  }
}

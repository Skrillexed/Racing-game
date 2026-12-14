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
  private masterCompressor: DynamicsCompressorNode | null = null;

  // Spatial Stereo Car Bus (pans & attenuates car relative to camera)
  private carPerspectiveFilter: BiquadFilterNode | null = null;
  private carDistanceGain: GainNode | null = null;
  private carMasterPanner: StereoPannerNode | null = null;

  // Built-in Multi-Layer GT Engine Synth Nodes
  private oscBankL: OscillatorNode | null = null;
  private oscBankR: OscillatorNode | null = null;
  private oscSnarlL: OscillatorNode | null = null;
  private oscSnarlR: OscillatorNode | null = null;
  private oscRumble: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private lopeLfo: OscillatorNode | null = null;
  private lopeGain: GainNode | null = null;

  private exhaustLowFilter: BiquadFilterNode | null = null;
  private exhaustFormantFilter: BiquadFilterNode | null = null;
  private exhaustLowGain: GainNode | null = null;
  private exhaustSnarlGain: GainNode | null = null;
  private subFilter: BiquadFilterNode | null = null;
  private subGain: GainNode | null = null;
  private engineGain: GainNode | null = null;

  // Throttle Intake / Induction Bark Layer (Noise pulse-modulated by firing cadence)
  private intakeFilter: BiquadFilterNode | null = null;
  private intakeModOsc: OscillatorNode | null = null;
  private intakePulseGain: GainNode | null = null;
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

  // Stereo Noise Channels (Tire Squeal L/R, Road/Gravel, Wind)
  private noiseBufferStereo: AudioBuffer | null = null;
  private squealFilterL: BiquadFilterNode | null = null;
  private squealFilterR: BiquadFilterNode | null = null;
  private squealGainL: GainNode | null = null;
  private squealGainR: GainNode | null = null;
  private roadNoiseFilter: BiquadFilterNode | null = null;
  private roadNoiseGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  // Horn Oscillators (routed through spatial car bus)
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
      // Phase-offset harmonics produce realistic asymmetric combustion pressure spikes
      real[n] = amp * Math.sin(n * skew) * 0.65;
      imag[n] = amp * Math.cos(n * skew * 0.5);
    }
    return ctx.createPeriodicWave(real, imag, { disableNormalization: false });
  }

  private setupGraph(): void {
    if (!this.ctx || this.initialized) return;
    const ctx = this.ctx;

    // Master Limiter/Compressor -> Master Volume -> Stereo Output
    this.masterCompressor = ctx.createDynamicsCompressor();
    this.masterCompressor.threshold.value = -14;
    this.masterCompressor.knee.value = 12;
    this.masterCompressor.ratio.value = 4.2;
    this.masterCompressor.attack.value = 0.004;
    this.masterCompressor.release.value = 0.14;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.enabled ? this.volume : 0;
    this.masterCompressor.connect(this.masterGain).connect(ctx.destination);

    // Spatial Stereo Vehicle Bus (preserves internal L/R stereo width while panning/attenuating in 3D)
    this.carPerspectiveFilter = ctx.createBiquadFilter();
    this.carPerspectiveFilter.type = 'lowpass';
    this.carPerspectiveFilter.frequency.value = 7200;
    this.carPerspectiveFilter.Q.value = 0.6;

    this.carDistanceGain = ctx.createGain();
    this.carDistanceGain.gain.value = 1.0;

    this.carMasterPanner = this.createStereoPanNode(ctx, 0);

    // Subtle Stereo Room Early Reflections (Haas L/R cross-delay for wide physical body)
    const splitter = ctx.createChannelSplitter(2);
    const merger = ctx.createChannelMerger(2);
    const reflDelayL = ctx.createDelay(0.05);
    const reflDelayR = ctx.createDelay(0.05);
    reflDelayL.delayTime.value = 0.009;
    reflDelayR.delayTime.value = 0.013;
    const reflGainL = ctx.createGain();
    const reflGainR = ctx.createGain();
    reflGainL.gain.value = 0.14;
    reflGainR.gain.value = 0.14;

    this.carPerspectiveFilter.connect(this.carDistanceGain).connect(this.carMasterPanner);
    this.carMasterPanner.connect(this.masterCompressor);
    this.carMasterPanner.connect(splitter);
    splitter.connect(reflDelayL, 1);
    splitter.connect(reflDelayR, 0);
    reflDelayL.connect(reflGainL).connect(merger, 0, 0);
    reflDelayR.connect(reflGainR).connect(merger, 0, 1);
    merger.connect(this.masterCompressor);

    // 1. Multi-Layer GT Sports Engine Synth
    // Sculpted harmonic combustion waves (rich punch without buzzsaw harshness)
    const combustWave = this.buildCombustionWave(
      ctx,
      [1.0, 0.86, 0.64, 0.45, 0.30, 0.21, 0.14, 0.09, 0.055, 0.032, 0.018, 0.01],
      0.42
    );
    const snarlWave = this.buildCombustionWave(
      ctx,
      [0.35, 0.85, 0.92, 0.72, 0.56, 0.40, 0.28, 0.18, 0.12, 0.075, 0.045, 0.025],
      0.78
    );

    // Warm Asymmetric Tube/Header Soft-Clip Saturation
    const headerShaper = ctx.createWaveShaper();
    const curve = new Float32Array(512);
    for (let i = 0; i < 512; i++) {
      const x = (i * 2) / 512 - 1;
      curve[i] = Math.tanh(x * 2.25 + 0.14 * x * x) * 0.92;
    }
    headerShaper.curve = curve;
    headerShaper.oversample = '2x';

    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineGain.connect(this.carPerspectiveFilter);

    // Parallel Exhaust Body (Low-Mid Muffler) & Header Snarl Formant
    this.exhaustLowFilter = ctx.createBiquadFilter();
    this.exhaustLowFilter.type = 'lowpass';
    this.exhaustLowFilter.frequency.value = 260;
    this.exhaustLowFilter.Q.value = 2.2;
    this.exhaustLowGain = ctx.createGain();
    this.exhaustLowGain.gain.value = 0.72;

    this.exhaustFormantFilter = ctx.createBiquadFilter();
    this.exhaustFormantFilter.type = 'bandpass';
    this.exhaustFormantFilter.frequency.value = 520;
    this.exhaustFormantFilter.Q.value = 1.5;
    this.exhaustSnarlGain = ctx.createGain();
    this.exhaustSnarlGain.gain.value = 0.48;

    headerShaper.connect(this.exhaustLowFilter).connect(this.exhaustLowGain).connect(this.engineGain);
    headerShaper
      .connect(this.exhaustFormantFilter)
      .connect(this.exhaustSnarlGain)
      .connect(this.engineGain);

    // Dual Stereo Exhaust Cylinder Banks (L & R bank detuned for stereo depth)
    this.oscBankL = ctx.createOscillator();
    this.oscBankL.setPeriodicWave(combustWave);
    this.oscBankL.frequency.value = 40;

    this.oscBankR = ctx.createOscillator();
    this.oscBankR.setPeriodicWave(combustWave);
    this.oscBankR.frequency.value = 40.3;

    this.oscSnarlL = ctx.createOscillator();
    this.oscSnarlL.setPeriodicWave(snarlWave);
    this.oscSnarlL.frequency.value = 80;

    this.oscSnarlR = ctx.createOscillator();
    this.oscSnarlR.setPeriodicWave(snarlWave);
    this.oscSnarlR.frequency.value = 80.5;

    // Half-Order V8 Burble / Rumble + Deep Sub-Bass Body
    this.oscRumble = ctx.createOscillator();
    this.oscRumble.setPeriodicWave(combustWave);
    this.oscRumble.frequency.value = 20;

    this.oscSub = ctx.createOscillator();
    this.oscSub.type = 'sine';
    this.oscSub.frequency.value = 20;

    this.subFilter = ctx.createBiquadFilter();
    this.subFilter.type = 'lowpass';
    this.subFilter.frequency.value = 145;
    this.subGain = ctx.createGain();
    this.subGain.gain.value = 0.56;

    // Camshaft Idle Lope LFO (subtle organic RPM breathing at idle)
    this.lopeLfo = ctx.createOscillator();
    this.lopeLfo.type = 'sine';
    this.lopeLfo.frequency.value = 4.6;
    this.lopeGain = ctx.createGain();
    this.lopeGain.gain.value = 1.1;
    this.lopeLfo.connect(this.lopeGain);
    this.lopeGain.connect(this.oscBankL.frequency);
    this.lopeGain.connect(this.oscBankR.frequency);
    this.lopeGain.connect(this.oscRumble.frequency);

    const bankGainL = ctx.createGain();
    bankGainL.gain.value = 0.36;
    const bankGainR = ctx.createGain();
    bankGainR.gain.value = 0.36;
    const snarlGainL = ctx.createGain();
    snarlGainL.gain.value = 0.22;
    const snarlGainR = ctx.createGain();
    snarlGainR.gain.value = 0.22;
    const rumbleGain = ctx.createGain();
    rumbleGain.gain.value = 0.28;

    const panL = this.createStereoPanNode(ctx, -0.42);
    const panR = this.createStereoPanNode(ctx, 0.42);
    const panSnarlL = this.createStereoPanNode(ctx, -0.52);
    const panSnarlR = this.createStereoPanNode(ctx, 0.52);

    this.oscBankL.connect(bankGainL).connect(panL).connect(headerShaper);
    this.oscBankR.connect(bankGainR).connect(panR).connect(headerShaper);
    this.oscSnarlL.connect(snarlGainL).connect(panSnarlL).connect(this.exhaustFormantFilter);
    this.oscSnarlR.connect(snarlGainR).connect(panSnarlR).connect(this.exhaustFormantFilter);
    this.oscRumble.connect(rumbleGain).connect(headerShaper);

    this.oscSub.connect(this.subFilter).connect(this.subGain).connect(this.engineGain);

    this.oscBankL.start();
    this.oscBankR.start();
    this.oscSnarlL.start();
    this.oscSnarlR.start();
    this.oscRumble.start();
    this.oscSub.start();
    this.lopeLfo.start();

    // 2. Shared Decorrelated 2-Channel Stereo Pink Noise Buffer (2.5s seamless loop)
    const sampleRate = ctx.sampleRate;
    const bufferLen = Math.floor(sampleRate * 2.5);
    this.noiseBufferStereo = ctx.createBuffer(2, bufferLen, sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = this.noiseBufferStereo.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < bufferLen; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        data[i] = (b0 + b1 + b2 + white * 0.18) * 0.8;
      }
    }

    // Throttle Air Intake / Induction Growl Layer (pulse-modulated stereo noise)
    const intakeSrc = ctx.createBufferSource();
    intakeSrc.buffer = this.noiseBufferStereo;
    intakeSrc.loop = true;

    this.intakeFilter = ctx.createBiquadFilter();
    this.intakeFilter.type = 'bandpass';
    this.intakeFilter.frequency.value = 460;
    this.intakeFilter.Q.value = 1.7;

    this.intakePulseGain = ctx.createGain();
    this.intakePulseGain.gain.value = 0.65;

    this.intakeModOsc = ctx.createOscillator();
    this.intakeModOsc.type = 'sine';
    this.intakeModOsc.frequency.value = 40;
    const intakeModDepth = ctx.createGain();
    intakeModDepth.gain.value = 0.35;
    this.intakeModOsc.connect(intakeModDepth).connect(this.intakePulseGain.gain);

    this.intakeGain = ctx.createGain();
    this.intakeGain.gain.value = 0;

    intakeSrc
      .connect(this.intakeFilter)
      .connect(this.intakePulseGain)
      .connect(this.intakeGain)
      .connect(this.carPerspectiveFilter);
    intakeSrc.start();
    this.intakeModOsc.start();

    // Starter Motor Cranking Cadence Layer (rhythmic compression-stroke pulses)
    this.crankMotorOsc = ctx.createOscillator();
    this.crankMotorOsc.type = 'sawtooth';
    this.crankMotorOsc.frequency.value = 315;
    const crankFilter = ctx.createBiquadFilter();
    crankFilter.type = 'bandpass';
    crankFilter.frequency.value = 620;
    crankFilter.Q.value = 2.0;

    this.crankGain = ctx.createGain();
    this.crankGain.gain.value = 0;

    const crankCarrier = ctx.createGain();
    crankCarrier.gain.value = 0.55;
    this.crankPulseLfo = ctx.createOscillator();
    this.crankPulseLfo.type = 'sine';
    this.crankPulseLfo.frequency.value = 5.6;
    const crankLfoDepth = ctx.createGain();
    crankLfoDepth.gain.value = 0.45;
    const crankPitchDepth = ctx.createGain();
    crankPitchDepth.gain.value = 42;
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

    // 3. Stereo Tire Squeal (Independent L & R Channels balanced by lateral cornering load)
    const squealSrcL = ctx.createBufferSource();
    squealSrcL.buffer = this.noiseBufferStereo;
    squealSrcL.loop = true;
    const squealSrcR = ctx.createBufferSource();
    squealSrcR.buffer = this.noiseBufferStereo;
    squealSrcR.loop = true;
    squealSrcR.loopStart = 0.7;

    this.squealFilterL = ctx.createBiquadFilter();
    this.squealFilterL.type = 'bandpass';
    this.squealFilterL.frequency.value = 1040;
    this.squealFilterL.Q.value = 7.2;
    this.squealGainL = ctx.createGain();
    this.squealGainL.gain.value = 0;
    const squealPanL = this.createStereoPanNode(ctx, -0.58);
    squealSrcL
      .connect(this.squealFilterL)
      .connect(this.squealGainL)
      .connect(squealPanL)
      .connect(this.masterCompressor);

    this.squealFilterR = ctx.createBiquadFilter();
    this.squealFilterR.type = 'bandpass';
    this.squealFilterR.frequency.value = 1090;
    this.squealFilterR.Q.value = 7.2;
    this.squealGainR = ctx.createGain();
    this.squealGainR.gain.value = 0;
    const squealPanR = this.createStereoPanNode(ctx, 0.58);
    squealSrcR
      .connect(this.squealFilterR)
      .connect(this.squealGainR)
      .connect(squealPanR)
      .connect(this.masterCompressor);

    squealSrcL.start();
    squealSrcR.start();

    // True Stereo Road / Gravel / Dirt Texture Noise
    const roadSrc = ctx.createBufferSource();
    roadSrc.buffer = this.noiseBufferStereo;
    roadSrc.loop = true;
    this.roadNoiseFilter = ctx.createBiquadFilter();
    this.roadNoiseFilter.type = 'lowpass';
    this.roadNoiseFilter.frequency.value = 320;
    this.roadNoiseGain = ctx.createGain();
    this.roadNoiseGain.gain.value = 0;
    roadSrc.connect(this.roadNoiseFilter).connect(this.roadNoiseGain).connect(this.masterCompressor);
    roadSrc.start();

    // True Stereo Wind Ambience
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = this.noiseBufferStereo;
    windSrc.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 420;
    this.windFilter.Q.value = 1.1;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    windSrc.connect(this.windFilter).connect(this.windGain).connect(this.masterCompressor);
    windSrc.start();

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
      this.customEngineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    }
  }

  public setSettings(enabled: boolean, volume: number): void {
    this.enabled = enabled;
    this.volume = volume;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(enabled ? volume : 0, this.ctx.currentTime, 0.05);
    }
  }

  public update(
    t: VehicleTelemetry,
    hornActive: boolean,
    bumpImpulse: number,
    spatial: AudioSpatialState = DEFAULT_SPATIAL
  ): void {
    if (!this.ctx || !this.initialized || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    this.lastSpatial = spatial;

    // 0. Update Stereo Car Spatial Stage (3D camera panning, distance attenuation & cabin filter)
    if (this.carMasterPanner && this.carDistanceGain && this.carPerspectiveFilter) {
      const clampedPan = Math.max(-0.92, Math.min(0.92, spatial.pan));
      this.carMasterPanner.pan.setTargetAtTime(clampedPan, now, 0.03);

      const distOver = Math.max(0, spatial.distanceM - 7.5);
      const distAtten = spatial.inCockpit ? 0.92 : Math.max(0.08, 1 / (1 + distOver * 0.085));
      this.carDistanceGain.gain.setTargetAtTime(distAtten, now, 0.04);

      const perspCutoff = spatial.inCockpit
        ? 2350
        : Math.max(1200, 7800 - distOver * 85);
      this.carPerspectiveFilter.frequency.setTargetAtTime(perspCutoff, now, 0.05);
    }

    const usingCustom = Boolean(this.customEngineSource && this.customAudioBuffer);

    // 1. Engine RPM, Load, Cranking & Induction Synth (or Custom Sample Playback)
    if (t.engineRunning || t.engineCranking) {
      const rpmNorm = Math.min(1, t.rpm / 7200);
      const engineBraking = t.throttle < 0.06 && t.clutchBitePct > 40 && t.rpm > 1700;

      if (usingCustom && this.customEngineSource && this.customEngineFilter && this.customEngineGain) {
        this.engineGain!.gain.setTargetAtTime(0, now, 0.03);
        this.intakeGain!.gain.setTargetAtTime(0, now, 0.03);
        this.crankGain!.gain.setTargetAtTime(0, now, 0.03);

        const rawRate = t.engineCranking ? 0.42 : t.rpm / Math.max(600, this.customBaseRpm);
        const playbackRate = Math.min(3.2, Math.max(0.38, rawRate));
        this.customEngineSource.playbackRate.setTargetAtTime(playbackRate, now, 0.035);

        const cutoff = 520 + rpmNorm * 4400 + t.throttle * 3400 + (engineBraking ? 450 : 0);
        this.customEngineFilter.frequency.setTargetAtTime(cutoff, now, 0.04);

        const customAmp = t.engineCranking
          ? 0.34
          : 0.42 + rpmNorm * 0.28 + t.throttle * 0.28 + (engineBraking ? 0.08 : 0);
        this.customEngineGain.gain.setTargetAtTime(customAmp, now, 0.04);
      } else {
        if (this.customEngineGain) {
          this.customEngineGain.gain.setTargetAtTime(0, now, 0.04);
        }

        // Rich 6/V8-style GT firing cadence: (RPM / 60) * 3.0 -> ~40 Hz idle up to ~360 Hz redline
        const crankPulseMod = t.engineCranking
          ? 1 + 0.16 * Math.sin(now * 35.0)
          : 1.0;
        const fireHz = Math.max(16, (t.rpm / 60) * 3.0) * crankPulseMod;

        this.oscBankL!.frequency.setTargetAtTime(fireHz * 0.995, now, 0.02);
        this.oscBankR!.frequency.setTargetAtTime(fireHz * 1.005, now, 0.02);
        this.oscSnarlL!.frequency.setTargetAtTime(fireHz * 1.99, now, 0.02);
        this.oscSnarlR!.frequency.setTargetAtTime(fireHz * 2.01, now, 0.02);
        this.oscRumble!.frequency.setTargetAtTime(fireHz * 0.502, now, 0.022);
        this.oscSub!.frequency.setTargetAtTime(fireHz * 0.5, now, 0.022);
        this.intakeModOsc!.frequency.setTargetAtTime(fireHz, now, 0.022);

        // Camshaft idle lope fades out cleanly once revs climb
        const idleLopeDepth = t.engineCranking ? 0 : Math.max(0, 1 - (t.rpm - 750) / 1400) * 1.35;
        this.lopeGain!.gain.setTargetAtTime(idleLopeDepth, now, 0.06);

        // Dynamic Exhaust Low-Pass + Header Snarl Formant tuned by load & camera angle
        const exhaustPresence = 0.55 + spatial.rearAspect * 0.55;
        const lowCutoff =
          185 +
          rpmNorm * 1350 +
          t.throttle * 820 +
          (engineBraking ? 260 : 0);
        this.exhaustLowFilter!.frequency.setTargetAtTime(lowCutoff, now, 0.03);

        const formantHz = 410 + rpmNorm * 1450 + t.throttle * 460;
        this.exhaustFormantFilter!.frequency.setTargetAtTime(formantHz, now, 0.03);
        this.exhaustSnarlGain!.gain.setTargetAtTime(
          (0.24 + t.throttle * 0.44 + rpmNorm * 0.34) * exhaustPresence,
          now,
          0.035
        );

        this.subGain!.gain.setTargetAtTime(
          spatial.inCockpit ? 0.68 : 0.52,
          now,
          0.04
        );

        const baseAmp = t.engineCranking
          ? 0.14
          : 0.16 + rpmNorm * 0.19 + t.throttle * 0.15 + (engineBraking ? 0.075 : 0);
        this.engineGain!.gain.setTargetAtTime(baseAmp, now, 0.03);

        // Air Intake / Induction Bark (stronger under heavy throttle, front aspect & cockpit)
        const intakeFrontBoost = spatial.inCockpit ? 1.25 : 1.15 - spatial.rearAspect * 0.35;
        const intakeCutoff = 380 + rpmNorm * 1350 + t.throttle * 580;
        this.intakeFilter!.frequency.setTargetAtTime(intakeCutoff, now, 0.03);
        const intakeAmp = t.engineCranking
          ? 0
          : (0.025 + t.throttle * (0.14 + rpmNorm * 0.16)) * intakeFrontBoost;
        this.intakeGain!.gain.setTargetAtTime(intakeAmp, now, 0.03);

        // Starter Motor Cranking Solenoid + Whir
        this.crankGain!.gain.setTargetAtTime(t.engineCranking ? 0.16 : 0, now, 0.025);

        // Subtle high-RPM fuel-cut limiter chatter near 7000 RPM
        if (
          t.engineRunning &&
          t.rpm > 6850 &&
          t.throttle > 0.6 &&
          now - this.lastLimiterPopTime > 0.075
        ) {
          this.lastLimiterPopTime = now;
          this.playExhaustPop(0.75);
        }
      }

      // Transmission Straight-Cut Whine when in gear & moving
      if (this.oscWhine && this.whineGain) {
        const inDriveGear = t.gear !== 'P' && t.gear !== 'N' && t.clutchBitePct > 45;
        const whineHz = 185 + t.speedKmh * 5.9 + (t.gear === 'R' ? 220 : 0);
        const whineScale = spatial.inCockpit ? 1.35 : 0.75;
        const whineAmp =
          inDriveGear && t.speedKmh > 10
            ? Math.min(
                0.048,
                ((t.speedKmh / 160) * 0.028 + (t.gear === 'R' || t.gear === '1' ? 0.014 : 0)) *
                  whineScale
              )
            : 0;
        this.oscWhine.frequency.setTargetAtTime(whineHz, now, 0.05);
        this.whineGain.gain.setTargetAtTime(whineAmp, now, 0.05);
      }

      // Overrun Exhaust Crackle & Pops when lifting off throttle at mid/high RPM
      const sharpLift = this.prevThrottle > 0.38 && t.throttle < 0.08 && t.rpm > 3100;
      const sharpDownshiftDecel =
        engineBraking && t.rpm - this.prevRpm > 420 && t.rpm > 3600;
      if (!usingCustom && t.engineRunning && (sharpLift || sharpDownshiftDecel) && now - this.lastPopTime > 0.42) {
        this.lastPopTime = now;
        this.playExhaustPopCluster(t.rpm);
      }
    } else {
      this.engineGain!.gain.setTargetAtTime(0, now, 0.08);
      this.intakeGain!.gain.setTargetAtTime(0, now, 0.06);
      this.crankGain!.gain.setTargetAtTime(0, now, 0.04);
      if (this.customEngineGain) {
        this.customEngineGain.gain.setTargetAtTime(0, now, 0.08);
      }
      if (this.whineGain) {
        this.whineGain.gain.setTargetAtTime(0, now, 0.06);
      }
    }
    this.prevThrottle = t.throttle;
    this.prevRpm = t.rpm;

    // 2. Stereo Tire Squeal (balanced dynamically L/R by cornering lateral G)
    const onPaved = t.surfaceType === 'asphalt' || t.surfaceType === 'wet_asphalt';
    const squealThreshold = t.surfaceType === 'wet_asphalt' ? 0.35 : 0.25;
    const baseSqueal =
      onPaved && t.wheelSlip > squealThreshold && t.speedKmh > 6
        ? Math.min(0.26, (t.wheelSlip - squealThreshold) * 0.42)
        : 0;
    const latBias = Math.max(-0.45, Math.min(0.45, spatial.lateralG * 0.32));
    const squealFreq = 910 + t.wheelSlip * 350;
    this.squealGainL!.gain.setTargetAtTime(baseSqueal * (1 - latBias), now, 0.04);
    this.squealGainR!.gain.setTargetAtTime(baseSqueal * (1 + latBias), now, 0.04);
    this.squealFilterL!.frequency.setTargetAtTime(squealFreq * 0.985, now, 0.05);
    this.squealFilterR!.frequency.setTargetAtTime(squealFreq * 1.015, now, 0.05);

    // 3. Stereo Road & Off-Road Surface Texture Noise
    const speedFrac = Math.min(1, t.speedKmh / 110);
    let surfaceMult = 0.08;
    let roadCutoff = 260;
    if (t.surfaceType === 'gravel') {
      surfaceMult = 0.28;
      roadCutoff = 950;
    } else if (t.surfaceType === 'dirt') {
      surfaceMult = 0.24;
      roadCutoff = 620;
    } else if (t.surfaceType === 'grass') {
      surfaceMult = 0.20;
      roadCutoff = 480;
    } else if (t.surfaceType === 'wet_asphalt') {
      surfaceMult = 0.16;
      roadCutoff = 1150;
    }
    this.roadNoiseFilter!.frequency.setTargetAtTime(roadCutoff + speedFrac * 400, now, 0.06);
    this.roadNoiseGain!.gain.setTargetAtTime(speedFrac * surfaceMult, now, 0.05);

    // 4. Stereo Wind Ambience
    const windLvl =
      t.speedKmh > 35
        ? Math.min(0.14, ((t.speedKmh - 35) / 140) * 0.14) * (spatial.inCockpit ? 0.65 : 1.0)
        : 0;
    this.windFilter!.frequency.setTargetAtTime(360 + speedFrac * 340, now, 0.08);
    this.windGain!.gain.setTargetAtTime(windLvl, now, 0.08);

    // 5. Dual-Tone Horn
    this.hornGain!.gain.setTargetAtTime(hornActive ? 0.22 : 0, now, 0.02);

    // 6. Cabin Turn Signal Relay Click (slightly right/center in cockpit)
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
    if (!this.ctx || !this.masterCompressor || !this.enabled || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const pan = this.createStereoPanNode(this.ctx, this.lastSpatial.inCockpit ? -0.18 : 0);

    // Mechanical linkage thunk
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(155, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.075);
    g.gain.setValueAtTime(0.26, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    osc.connect(g).connect(pan).connect(this.masterCompressor);
    osc.start(now);
    osc.stop(now + 0.09);

    // Metallic H-gate clack
    const click = this.ctx.createOscillator();
    const cg = this.ctx.createGain();
    click.type = 'square';
    click.frequency.setValueAtTime(1420, now + 0.012);
    click.frequency.exponentialRampToValueAtTime(520, now + 0.036);
    cg.gain.setValueAtTime(0.045, now + 0.012);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    click.connect(cg).connect(pan);
    click.start(now + 0.012);
    click.stop(now + 0.045);
  }

  public playBump(intensity: number): void {
    if (!this.ctx || !this.masterCompressor || !this.enabled || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const pan = this.createStereoPanNode(
      this.ctx,
      Math.max(-0.5, Math.min(0.5, this.lastSpatial.pan + (Math.random() - 0.5) * 0.25))
    );
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(98, now);
    osc.frequency.exponentialRampToValueAtTime(30, now + 0.12);
    g.gain.setValueAtTime(Math.min(0.36, intensity * 0.36), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(g).connect(pan).connect(this.masterCompressor);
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
    const rearBoost = 0.55 + this.lastSpatial.rearAspect * 0.65;
    const amp = 0.22 * scale * rearBoost;

    const tipPan = this.createStereoPanNode(
      this.ctx,
      Math.max(-0.85, Math.min(0.85, exhaustPan))
    );
    tipPan.connect(this.carDistanceGain);

    // Snappy exhaust crackle noise burst
    const nSrc = this.ctx.createBufferSource();
    nSrc.buffer = this.noiseBufferStereo;
    const nFilt = this.ctx.createBiquadFilter();
    nFilt.type = 'bandpass';
    nFilt.frequency.setValueAtTime(750 + Math.random() * 550, t0);
    nFilt.Q.value = 1.4;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(amp * 0.9, t0);
    nGain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.065);
    nSrc.connect(nFilt).connect(nGain).connect(tipPan);
    nSrc.start(t0, Math.random() * 1.4, 0.075);

    // Resonant tailpipe sub-pop
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(140 + Math.random() * 60, t0);
    osc.frequency.exponentialRampToValueAtTime(38, t0 + 0.085);
    g.gain.setValueAtTime(amp * 0.75, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.09);
    osc.connect(g).connect(tipPan);
    osc.start(t0);
    osc.stop(t0 + 0.095);
  }

  private playExhaustPopCluster(rpm: number): void {
    const count = rpm > 4900 ? 3 : 2;
    let delay = 0;
    for (let i = 0; i < count; i++) {
      const tipSide = i % 2 === 0 ? -0.45 : 0.45;
      const scale = i === 0 ? 1.0 : 0.65 + Math.random() * 0.25;
      this.playExhaustPop(scale, delay, tipSide);
      delay += 0.065 + Math.random() * 0.085;
    }
  }

  public playFootstep(surface: SurfaceType, sprinting: boolean): void {
    if (!this.ctx || !this.masterCompressor || !this.enabled || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    const baseFreq =
      surface === 'gravel' || surface === 'dirt' ? 140 : surface === 'grass' ? 95 : 115;
    osc.frequency.setValueAtTime(baseFreq * (sprinting ? 1.15 : 1.0), now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.055);
    g.gain.setValueAtTime(sprinting ? 0.13 : 0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(g).connect(this.masterCompressor);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  public playDoorToggle(entering: boolean): void {
    if (!this.ctx || !this.masterCompressor || !this.enabled || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const pan = this.createStereoPanNode(this.ctx, entering ? -0.35 : 0.35);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(entering ? 120 : 165, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.11);
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g).connect(pan).connect(this.masterCompressor);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  private playSignalTick(on: boolean): void {
    if (!this.ctx || !this.masterCompressor || !this.enabled) return;
    const now = this.ctx.currentTime;
    const pan = this.createStereoPanNode(this.ctx, this.lastSpatial.inCockpit ? 0.16 : 0);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(on ? 880 : 660, now);
    g.gain.setValueAtTime(0.04, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.025);
    osc.connect(g).connect(pan).connect(this.masterCompressor);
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

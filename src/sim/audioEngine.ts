import { SurfaceType, VehicleTelemetry } from '../types/simulator';

export interface DecodedEngineAudioInfo {
  format: 'wav' | 'mp3' | 'ogg';
  mimeType: string;
  durationSec: number;
  arrayBuffer: ArrayBuffer;
  audioBuffer: AudioBuffer;
}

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

  // Built-in Engine synth nodes
  private oscFund: OscillatorNode | null = null;
  private oscHarm: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private oscWhine: OscillatorNode | null = null;
  private whineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  // Custom Imported Engine Audio nodes
  private customEngineSource: AudioBufferSourceNode | null = null;
  private customEngineFilter: BiquadFilterNode | null = null;
  private customEngineGain: GainNode | null = null;
  private customAudioBuffer: AudioBuffer | null = null;
  private pendingRawAudioBuffer: ArrayBuffer | null = null;
  private customBaseRpm = 1800;
  private customLoadVersion = 0;

  // Noise sources (tire squeal, road/gravel noise, wind ambience)
  private squealGain: GainNode | null = null;
  private squealFilter: BiquadFilterNode | null = null;
  private roadNoiseGain: GainNode | null = null;
  private roadNoiseFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  // Horn oscillators
  private hornOscA: OscillatorNode | null = null;
  private hornOscB: OscillatorNode | null = null;
  private hornGain: GainNode | null = null;

  private enabled = true;
  private volume = 0.7;
  private initialized = false;
  private prevSignalBlink = false;
  private prevThrottle = 0;
  private lastPopTime = 0;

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

  private setupGraph(): void {
    if (!this.ctx || this.initialized) return;
    const ctx = this.ctx;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.enabled ? this.volume : 0;
    this.masterGain.connect(ctx.destination);

    // 1. Built-in Multi-Harmonic Sports Exhaust & Transmission Synth
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 260;
    this.engineFilter.Q.value = 2.4;

    // Gentle asymmetric soft-clip saturation for authentic combustion rasp
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i * 2) / 256 - 1;
      curve[i] = Math.tanh(x * 2.1);
    }
    shaper.curve = curve;

    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;

    this.oscFund = ctx.createOscillator();
    this.oscFund.type = 'sawtooth';
    this.oscFund.frequency.value = 28;

    this.oscHarm = ctx.createOscillator();
    this.oscHarm.type = 'triangle';
    this.oscHarm.frequency.value = 56;

    this.oscSub = ctx.createOscillator();
    this.oscSub.type = 'sine';
    this.oscSub.frequency.value = 14;

    const fundGain = ctx.createGain();
    fundGain.gain.value = 0.45;
    const harmGain = ctx.createGain();
    harmGain.gain.value = 0.28;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.42;

    this.oscFund.connect(fundGain).connect(shaper);
    this.oscHarm.connect(harmGain).connect(shaper);
    this.oscSub.connect(subGain).connect(shaper);
    shaper.connect(this.engineFilter).connect(this.engineGain).connect(this.masterGain);

    this.oscFund.start();
    this.oscHarm.start();
    this.oscSub.start();

    // Straight-cut Gearbox / Differential Whine Layer
    this.oscWhine = ctx.createOscillator();
    this.oscWhine.type = 'sine';
    this.oscWhine.frequency.value = 220;
    this.whineGain = ctx.createGain();
    this.whineGain.gain.value = 0;
    this.oscWhine.connect(this.whineGain).connect(this.masterGain);
    this.oscWhine.start();

    // 1b. Custom Imported Engine Audio Chain
    this.customEngineFilter = ctx.createBiquadFilter();
    this.customEngineFilter.type = 'lowpass';
    this.customEngineFilter.frequency.value = 1600;
    this.customEngineFilter.Q.value = 0.8;

    this.customEngineGain = ctx.createGain();
    this.customEngineGain.gain.value = 0;
    this.customEngineFilter.connect(this.customEngineGain).connect(this.masterGain);

    // 2. Shared Pink-ish Noise Buffer (2s looping)
    const sampleRate = ctx.sampleRate;
    const bufferLen = sampleRate * 2;
    const noiseBuffer = ctx.createBuffer(1, bufferLen, sampleRate);
    const data = noiseBuffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < bufferLen; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.18) * 0.8;
    }

    // Tire Squeal Bandpass
    const squealSrc = ctx.createBufferSource();
    squealSrc.buffer = noiseBuffer;
    squealSrc.loop = true;
    this.squealFilter = ctx.createBiquadFilter();
    this.squealFilter.type = 'bandpass';
    this.squealFilter.frequency.value = 1050;
    this.squealFilter.Q.value = 7.5;
    this.squealGain = ctx.createGain();
    this.squealGain.gain.value = 0;
    squealSrc.connect(this.squealFilter).connect(this.squealGain).connect(this.masterGain);
    squealSrc.start();

    // Surface Road / Gravel / Dirt Noise
    const roadSrc = ctx.createBufferSource();
    roadSrc.buffer = noiseBuffer;
    roadSrc.loop = true;
    this.roadNoiseFilter = ctx.createBiquadFilter();
    this.roadNoiseFilter.type = 'lowpass';
    this.roadNoiseFilter.frequency.value = 320;
    this.roadNoiseGain = ctx.createGain();
    this.roadNoiseGain.gain.value = 0;
    roadSrc.connect(this.roadNoiseFilter).connect(this.roadNoiseGain).connect(this.masterGain);
    roadSrc.start();

    // Wind Ambience
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuffer;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 420;
    windFilter.Q.value = 1.1;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    windSrc.connect(windFilter).connect(this.windGain).connect(this.masterGain);
    windSrc.start();

    // 3. Dual-Tone Automotive Horn
    this.hornGain = ctx.createGain();
    this.hornGain.gain.value = 0;
    const hornFilter = ctx.createBiquadFilter();
    hornFilter.type = 'lowpass';
    hornFilter.frequency.value = 1800;

    this.hornOscA = ctx.createOscillator();
    this.hornOscA.type = 'sawtooth';
    this.hornOscA.frequency.value = 410;
    this.hornOscB = ctx.createOscillator();
    this.hornOscB.type = 'sawtooth';
    this.hornOscB.frequency.value = 515;

    this.hornOscA.connect(hornFilter);
    this.hornOscB.connect(hornFilter);
    hornFilter.connect(this.hornGain).connect(this.masterGain);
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
      // Will automatically decode & start once user unlocks Web Audio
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

  public update(t: VehicleTelemetry, hornActive: boolean, bumpImpulse: number): void {
    if (!this.ctx || !this.initialized || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const usingCustom = Boolean(this.customEngineSource && this.customAudioBuffer);

    // 1. Engine RPM & Load Synth (or Custom Sample Playback)
    if (t.engineRunning || t.engineCranking) {
      const rpmNorm = Math.min(1, t.rpm / 7000);
      const engineBraking = t.throttle < 0.06 && t.clutchBitePct > 40 && t.rpm > 1800;

      if (usingCustom && this.customEngineSource && this.customEngineFilter && this.customEngineGain) {
        this.engineGain!.gain.setTargetAtTime(0, now, 0.03);

        const rawRate = t.engineCranking ? 0.42 : t.rpm / Math.max(600, this.customBaseRpm);
        const playbackRate = Math.min(3.2, Math.max(0.38, rawRate));
        this.customEngineSource.playbackRate.setTargetAtTime(playbackRate, now, 0.035);

        const cutoff = 520 + rpmNorm * 4200 + t.throttle * 3400 + (engineBraking ? 450 : 0);
        this.customEngineFilter.frequency.setTargetAtTime(cutoff, now, 0.04);

        const customAmp = t.engineCranking
          ? 0.32
          : 0.40 + rpmNorm * 0.28 + t.throttle * 0.28 + (engineBraking ? 0.08 : 0);
        this.customEngineGain.gain.setTargetAtTime(customAmp, now, 0.04);
      } else {
        if (this.customEngineGain) {
          this.customEngineGain.gain.setTargetAtTime(0, now, 0.04);
        }
        // 4-cylinder firing frequency: (RPM / 60) * 2
        const fireHz = Math.max(12, (t.rpm / 60) * 2);
        this.oscFund!.frequency.setTargetAtTime(fireHz, now, 0.025);
        this.oscHarm!.frequency.setTargetAtTime(fireHz * 2.01, now, 0.025);
        this.oscSub!.frequency.setTargetAtTime(fireHz * 0.5, now, 0.025);

        const cutoff = 190 + rpmNorm * 1150 + t.throttle * 780 + (engineBraking ? 280 : 0);
        this.engineFilter!.frequency.setTargetAtTime(cutoff, now, 0.035);

        const amp = t.engineCranking
          ? 0.14
          : 0.105 + rpmNorm * 0.145 + t.throttle * 0.125 + (engineBraking ? 0.06 : 0);
        this.engineGain!.gain.setTargetAtTime(amp, now, 0.035);
      }

      // Transmission whine when in gear & moving
      if (this.oscWhine && this.whineGain) {
        const inDriveGear = t.gear !== 'P' && t.gear !== 'N' && t.clutchBitePct > 45;
        const whineHz = 180 + t.speedKmh * 5.8 + (t.gear === 'R' ? 210 : 0);
        const whineAmp =
          inDriveGear && t.speedKmh > 10
            ? Math.min(0.038, (t.speedKmh / 160) * 0.025 + (t.gear === 'R' || t.gear === '1' ? 0.014 : 0))
            : 0;
        this.oscWhine.frequency.setTargetAtTime(whineHz, now, 0.05);
        this.whineGain.gain.setTargetAtTime(whineAmp, now, 0.05);
      }

      // Overrun exhaust crackle/pop when lifting throttle from high RPM
      if (
        !usingCustom &&
        t.engineRunning &&
        this.prevThrottle > 0.45 &&
        t.throttle < 0.08 &&
        t.rpm > 3900 &&
        now - this.lastPopTime > 0.45
      ) {
        this.lastPopTime = now;
        this.playExhaustPop();
      }
    } else {
      this.engineGain!.gain.setTargetAtTime(0, now, 0.08);
      if (this.customEngineGain) {
        this.customEngineGain.gain.setTargetAtTime(0, now, 0.08);
      }
      if (this.whineGain) {
        this.whineGain.gain.setTargetAtTime(0, now, 0.06);
      }
    }
    this.prevThrottle = t.throttle;

    // 2. Tire Squeal (only on asphalt / wet_asphalt when slipping)
    const onPaved = t.surfaceType === 'asphalt' || t.surfaceType === 'wet_asphalt';
    const squealThreshold = t.surfaceType === 'wet_asphalt' ? 0.35 : 0.25;
    const squealLevel =
      onPaved && t.wheelSlip > squealThreshold && t.speedKmh > 6
        ? Math.min(0.28, (t.wheelSlip - squealThreshold) * 0.45)
        : 0;
    this.squealGain!.gain.setTargetAtTime(squealLevel, now, 0.04);
    this.squealFilter!.frequency.setTargetAtTime(920 + t.wheelSlip * 340, now, 0.05);

    // 3. Road & Off-Road Surface Texture Noise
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

    // 4. Wind Ambience
    const windLvl = t.speedKmh > 35 ? Math.min(0.14, ((t.speedKmh - 35) / 140) * 0.14) : 0;
    this.windGain!.gain.setTargetAtTime(windLvl, now, 0.08);

    // 5. Horn
    this.hornGain!.gain.setTargetAtTime(hornActive ? 0.22 : 0, now, 0.02);

    // 6. Turn Signal Relay Click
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
    if (!this.ctx || !this.masterGain || !this.enabled || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.07);
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playBump(intensity: number): void {
    if (!this.ctx || !this.masterGain || !this.enabled || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.11);
    g.gain.setValueAtTime(Math.min(0.35, intensity * 0.35), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  private playExhaustPop(): void {
    if (!this.ctx || !this.masterGain || !this.enabled || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(125 + Math.random() * 45, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.075);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playFootstep(surface: SurfaceType, sprinting: boolean): void {
    if (!this.ctx || !this.masterGain || !this.enabled || this.ctx.state !== 'running') return;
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
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  public playDoorToggle(entering: boolean): void {
    if (!this.ctx || !this.masterGain || !this.enabled || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(entering ? 120 : 165, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.11);
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  private playSignalTick(on: boolean): void {
    if (!this.ctx || !this.masterGain || !this.enabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(on ? 880 : 660, now);
    g.gain.setValueAtTime(0.04, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.025);
    osc.connect(g).connect(this.masterGain);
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


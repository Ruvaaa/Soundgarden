import { clamp } from '../math';
import { FeatureExtractor } from '../dsp/FeatureExtractor';
import type { AudioFeatures } from '../dsp/types';
import type { SourceKind } from '../types';
import { AudioInputError, describeError } from './errors';
import type { AudioSource, SourceInfo, Transport } from './AudioSource';
import { detectSupport } from './support';
import type { SupportMap } from './support';
import { DemoSource } from './sources/DemoSource';
import { DisplaySource } from './sources/DisplaySource';
import { FileSource } from './sources/FileSource';
import { MicSource } from './sources/MicSource';

export type Phase = 'idle' | 'starting' | 'live' | 'paused' | 'error' | 'ended';

/** Immutable snapshot: a new object is created on every change (safe for useSyncExternalStore). */
export interface EngineStatus {
  phase: Phase;
  source: SourceKind | null;
  message: string;
  detail: string;
  code: string;
  info: SourceInfo;
}

const IDLE: EngineStatus = { phase: 'idle', source: null, message: 'Ambient preview', detail: '', code: '', info: {} };

/**
 * Owns the AudioContext, the single active source and the analyser.
 *
 *   source node -> AnalyserNode                       (analysis tap, always)
 *   source node -> monitor gain -> speakers           (only for file and demo)
 *
 * The analyser sits BEFORE the volume control, so turning the volume down does
 * not dim the visuals. Mic, tab and system audio are never routed to the
 * speakers. Only one source can be active: setSource() tears the previous one
 * down completely (tracks stopped, nodes disconnected, object URLs revoked)
 * before the next starts, and a token discards superseded start requests.
 *
 * This class knows nothing about rendering. `tick()` is called by whoever
 * drives the frame loop and returns the latest AudioFeatures.
 */
export class AudioEngine {
  readonly support: SupportMap = detectSupport();
  volume = 0.7;

  /** Re-created when the AudioContext appears, because it needs the real sample rate and FFT size. */
  private extractor = new FeatureExtractor({ sampleRate: 48000, fftSize: 2048 });
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private monitor: GainNode | null = null;
  /** Between the source and the analyser. Unity for files/demo/tab/system; adaptive for the microphone (see applyInputGain). */
  private inputGain: GainNode | null = null;
  private agc = false;
  private gainDb = 0;
  private peakPre = -120;
  /** Level the analyser is receiving before the adaptive gain, in dBFS (for the on-screen input meter). */
  inputDb = -120;
  private source: AudioSource | null = null;
  private tapped: AudioNode | null = null;
  private offs: Array<() => void> = [];
  private token = 0;
  private status: EngineStatus = IDLE;
  private readonly listeners = new Set<() => void>();
  private lastNow = 0;
  private clock = 0;
  private freqDb = new Float32Array(1024).fill(-140);
  private td = new Float32Array(2048);
  private silentDb = new Float32Array(1024).fill(-140);
  private silentTd = new Float32Array(2048);

  get features(): AudioFeatures {
    return this.extractor.features;
  }

  /** True while a real source feeds the analyser (otherwise the visuals are an ambient idle, not audio). */
  get live(): boolean {
    return this.source !== null;
  }

  get sourceId(): SourceKind | null {
    return this.source?.id ?? null;
  }

  get transport(): Transport | null {
    return this.source?.transport ?? null;
  }

  get contextState(): AudioContextState | 'none' {
    return this.ctx ? this.ctx.state : 'none';
  }

  /** Test hook: the active source (for inspecting media tracks). */
  get activeSource(): AudioSource | null {
    return this.source;
  }

  getStatus = (): EngineStatus => this.status;

  /** Subscribes to status / transport / context changes. Returns an unsubscribe function. */
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private setStatus(patch: Partial<EngineStatus>): void {
    this.status = { ...IDLE, ...patch };
    this.notify();
  }

  private notify(): void {
    this.listeners.forEach((fn) => fn());
  }

  private ensureContext(): AudioContext {
    if (this.ctx) return this.ctx;
    const w = window as unknown as { webkitAudioContext?: typeof AudioContext };
    const AC = window.AudioContext ?? w.webkitAudioContext;
    if (!AC) throw new AudioInputError('unsupported', 'Web Audio is not available in this browser.');
    const ctx = new AC({ latencyHint: 'interactive' });
    const an = ctx.createAnalyser();
    an.fftSize = 2048;
    an.smoothingTimeConstant = 0; // all temporal smoothing is done in the analysis and interpretation stages
    const monitor = ctx.createGain();
    monitor.gain.value = this.volume;
    monitor.connect(ctx.destination);
    const inputGain = ctx.createGain();
    inputGain.connect(an);
    this.inputGain = inputGain;
    this.ctx = ctx;
    this.analyser = an;
    this.monitor = monitor;
    this.freqDb = new Float32Array(an.frequencyBinCount);
    this.silentDb = new Float32Array(an.frequencyBinCount).fill(-140);
    this.td = new Float32Array(an.fftSize);
    this.silentTd = new Float32Array(an.fftSize);
    this.extractor = new FeatureExtractor({ sampleRate: ctx.sampleRate, fftSize: an.fftSize });
    ctx.addEventListener('statechange', () => this.notify());
    return ctx;
  }

  /** Browsers keep the context suspended until a user gesture. Call from a click handler. */
  async resume(): Promise<AudioContextState | 'none'> {
    if (this.ctx && this.ctx.state !== 'running') {
      try {
        await this.ctx.resume();
      } catch {
        /* still blocked: the UI shows its "tap to enable sound" gate */
      }
    }
    this.notify();
    return this.contextState;
  }

  setVolume(v: number): void {
    this.volume = clamp(v);
    if (this.monitor && this.ctx) this.monitor.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
  }

  private create(kind: SourceKind, file?: File): AudioSource {
    const ctx = this.ctx;
    if (!ctx) throw new AudioInputError('no-context', 'Audio is not ready.');
    switch (kind) {
      case 'demo':
        return new DemoSource(ctx);
      case 'file':
        if (!file) throw new AudioInputError('no-file', 'No file was chosen.');
        return new FileSource(ctx, file);
      case 'mic':
        return new MicSource(ctx);
      case 'tab':
      case 'system':
        return new DisplaySource(ctx, kind);
    }
  }

  /**
   * Switch to `kind`, or pass null to stop. Resolves true when the source is live.
   * Never throws: failures land in the status (phase 'error').
   */
  async setSource(kind: SourceKind | null, file?: File): Promise<boolean> {
    const token = ++this.token;
    await this.teardown();
    if (token !== this.token) return false;
    if (!kind) {
      this.setStatus(IDLE);
      return false;
    }

    let src: AudioSource | null = null;
    try {
      this.ensureContext();
      this.setStatus({ phase: 'starting', source: kind, message: 'Starting…' });
      await this.resume();
      src = this.create(kind, file);
      const { node, monitor } = await src.start();
      if (token !== this.token) {
        src.stop(); // a newer request superseded this one while a permission prompt or file load was open
        return false;
      }
      const analyser = this.analyser;
      if (!analyser || !this.monitor) throw new AudioInputError('no-context', 'Audio is not ready.');
      void analyser;
      node.connect(this.inputGain ?? analyser);
      if (monitor) node.connect(this.monitor);
      // Laptop and headset microphones are often very quiet with auto-gain off, so the mic gets an adaptive input gain.
      this.agc = kind === 'mic';
      this.gainDb = 0;
      this.peakPre = -120;
      this.inputDb = -120;
      if (this.inputGain) this.inputGain.gain.value = 1;
      this.tapped = node;
      this.source = src;
      this.extractor.reset();

      const active = src;
      this.offs.push(
        src.onEnded((reason) => {
          if (this.source !== active) return;
          const id = active.id;
          void this.teardown().then(() => this.setStatus({ phase: 'ended', source: id, message: 'Input ended', detail: reason, code: 'interrupted' }));
        }),
        src.onTransport(() => {
          if (this.source === active) this.publishLive();
        }),
      );
      this.publishLive(src.autoplayBlocked ? 'Press play to start.' : '');
      return true;
    } catch (err) {
      try {
        src?.stop();
      } catch {
        /* ignore */
      }
      if (token !== this.token) return false;
      const d = describeError(err, kind);
      console.warn(`[soundgarden] ${kind} failed:`, err);
      await this.teardown();
      this.setStatus({ phase: 'error', source: kind, message: 'Could not start', detail: d.message, code: d.code });
      return false;
    }
  }

  private publishLive(extraDetail = ''): void {
    const src = this.source;
    if (!src) return;
    const playing = src.transport ? src.transport.playing : true;
    const names: Record<SourceKind, string> = {
      demo: 'Demo sound',
      file: src.info.name ?? src.label,
      mic: 'Listening to microphone',
      tab: 'Listening to tab audio',
      system: 'Listening to system audio',
    };
    this.setStatus({
      phase: playing ? 'live' : 'paused',
      source: src.id,
      message: names[src.id],
      detail: extraDetail || src.info.warning || (src.info.sharing ? `Sharing ${src.info.sharing}` : (src.info.device ?? '')),
      info: src.info,
    });
  }

  private async teardown(): Promise<void> {
    const src = this.source;
    this.source = null;
    this.offs.forEach((off) => off());
    this.offs = [];
    if (this.tapped) {
      try {
        this.tapped.disconnect(); // from analyser and monitor
      } catch {
        /* already disconnected */
      }
      this.tapped = null;
    }
    if (src) {
      try {
        src.stop();
      } catch (err) {
        console.warn('[soundgarden] error while stopping source', err);
      }
    }
    this.agc = false;
    this.gainDb = 0;
    this.inputDb = -120;
    if (this.inputGain) this.inputGain.gain.value = 1;
    this.extractor.reset();
  }

  /**
   * Adaptive input gain for the microphone. The loudest recent level (slowly decaying peak of the RMS, measured before the gain)
   * is brought toward -20 dBFS, with at most +36 dB. Room noise below about -62 dBFS is never amplified, so silence stays silent.
   * Rises slowly (12 dB/s), falls fast (40 dB/s) so a sudden loud sound is not clipped. Never routed to the speakers.
   */
  private applyInputGain(dt: number): void {
    let sum = 0;
    for (let i = 0; i < this.td.length; i++) sum += this.td[i] * this.td[i];
    const postDb = 10 * Math.log10(sum / this.td.length + 1e-12);
    const preDb = postDb - this.gainDb;
    this.inputDb = preDb;
    if (!this.agc || !this.inputGain || !this.ctx) return;
    this.peakPre = Math.max(preDb, this.peakPre - 2.5 * dt);
    const wanted = this.peakPre > -62 ? clamp(-20 - this.peakPre, 0, 36) : 0;
    const rate = (wanted > this.gainDb ? 12 : 40) * dt;
    this.gainDb += clamp(wanted - this.gainDb, -rate, rate);
    this.inputGain.gain.setTargetAtTime(Math.pow(10, this.gainDb / 20), this.ctx.currentTime, 0.03);
  }

  get inputGainDb(): number {
    return this.gainDb;
  }

  /** Analyse one frame. Call once per animation frame with the rAF timestamp (ms). */
  tick(nowMs: number): AudioFeatures {
    const dt = this.lastNow ? clamp((nowMs - this.lastNow) / 1000, 0.001, 0.1) : 1 / 60;
    this.lastNow = nowMs;
    this.clock += dt;
    if (this.source && this.analyser) {
      this.analyser.getFloatFrequencyData(this.freqDb);
      this.analyser.getFloatTimeDomainData(this.td);
      this.applyInputGain(dt);
      this.extractor.process({ spectrumDb: this.freqDb, samples: this.td }, dt, this.clock);
    } else {
      // no source: feed silence so every tracker relaxes instead of freezing on the last frame
      this.extractor.process({ spectrumDb: this.silentDb, samples: this.silentTd }, dt, this.clock);
    }
    return this.extractor.features;
  }

  async dispose(): Promise<void> {
    this.token++;
    await this.teardown();
    this.listeners.clear();
    const ctx = this.ctx;
    this.ctx = null;
    this.analyser = null;
    this.monitor = null;
    this.inputGain = null;
    if (ctx && ctx.state !== 'closed') await ctx.close().catch(() => undefined);
  }
}

import { mulberry32 } from '../../math';
import { AudioSource } from '../AudioSource';
import type { SourceStart } from '../AudioSource';

const midi = (n: number): number => 440 * Math.pow(2, (n - 69) / 12);

// A minor loop: Am - F - C - G. Pad voicings (MIDI) and bass roots.
const CHORDS = [
  { root: 45, pad: [57, 60, 64] },
  { root: 41, pad: [53, 57, 60] },
  { root: 48, pad: [60, 64, 67] },
  { root: 43, pad: [55, 59, 62] },
] as const;
const ARP = [0, 2, 1, 3, 2, 4, 1, 5];

interface NoiseHit {
  type: BiquadFilterType;
  freq: number;
  q?: number;
  amp: number;
  decay: number;
}

/**
 * A small generative piece synthesised live with the Web Audio API.
 *
 * It goes through exactly the same analyser and translation engine as a real
 * file or microphone, so the demo exercises the real pipeline instead of faking
 * values. It has a 16-bar arc (sparse intro, groove, breakdown) so the engine
 * sees genuine dynamics and a steady tempo.
 */
export class DemoSource extends AudioSource {
  private readonly ctx: AudioContext;
  private readonly bpm = 94;
  private readonly rnd = mulberry32(11);
  private readonly voices = new Set<AudioScheduledSourceNode>();
  private out: GainNode | null = null;
  private fx: GainNode | null = null;
  private fxNodes: AudioNode[] = [];
  private noise: AudioBuffer | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private playing = false;
  private step = 0;
  private nextTime = 0;

  constructor(ctx: AudioContext) {
    super('demo', 'Demo sound');
    this.ctx = ctx;
  }

  async start(): Promise<SourceStart> {
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0.85;
    this.out = out;

    // soft echo for the arpeggio and bells
    const fx = ctx.createGain();
    const delay = ctx.createDelay(1);
    delay.delayTime.value = (60 / this.bpm) * 0.75;
    const fb = ctx.createGain();
    fb.gain.value = 0.36;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 2600;
    fx.connect(delay);
    delay.connect(tone);
    tone.connect(fb);
    fb.connect(delay);
    tone.connect(out);
    this.fx = fx;
    this.fxNodes = [delay, fb, tone];

    const len = ctx.sampleRate;
    const noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = this.rnd() * 2 - 1;
    this.noise = noise;

    const self = this;
    this.transport = {
      kind: 'demo',
      get playing() {
        return self.playing;
      },
      currentTime: 0,
      duration: 0,
      play: async () => self.play(),
      pause: () => self.pause(),
    };
    this.info = { bpm: this.bpm };
    this.begin();
    return { node: out, monitor: true };
  }

  private begin(): void {
    if (!this.out) return;
    this.nextTime = this.ctx.currentTime + 0.06;
    this.playing = true;
    this.timer = setInterval(() => this.schedule(), 25);
    this.out.gain.cancelScheduledValues(this.ctx.currentTime);
    this.out.gain.setTargetAtTime(0.85, this.ctx.currentTime, 0.05);
    this.emitTransport();
  }

  play(): void {
    if (!this.playing && !this.stopped) this.begin();
  }

  pause(): void {
    if (!this.playing || !this.out) return;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.playing = false;
    this.out.gain.cancelScheduledValues(this.ctx.currentTime);
    this.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
    this.emitTransport();
  }

  private schedule(): void {
    const ctx = this.ctx;
    const stepDur = 60 / this.bpm / 4;
    if (this.nextTime < ctx.currentTime - 0.5) this.nextTime = ctx.currentTime + 0.05; // don't replay a backlog after a backgrounded page
    while (this.nextTime < ctx.currentTime + 0.15) {
      this.playStep(this.step, this.nextTime, stepDur);
      this.nextTime += stepDur;
      this.step++;
    }
  }

  private playStep(step: number, t: number, stepDur: number): void {
    const out = this.out;
    const fx = this.fx;
    if (!out || !fx) return;
    const s = step % 16;
    const bar = Math.floor(step / 16);
    const section = bar % 16; // 0-3 intro, 4-11 groove, 12-15 breakdown
    const chord = CHORDS[bar % 4]!;
    const beat = stepDur * 4;
    const groove = section >= 4 && section < 12;

    if (s === 0) {
      for (const n of chord.pad) this.pad(midi(n), t, beat * 4.2, section >= 12 ? 0.07 : 0.05);
      this.tone('sine', midi(chord.root), t, beat * 3.8, groove ? 0.34 : 0.2, out, 0.02, 0.5);
      if (bar % 2 === 0) this.tone('sine', midi(chord.pad[2] + 24), t + stepDur * 2, beat * 3, 0.05, fx, 0.01, 1.4);
    }
    if (groove) {
      if (s % 4 === 0 || (section >= 8 && s === 10)) this.kick(t, s === 10 ? 0.5 : 1);
      if (s === 4 || s === 12) this.noiseHit(t, { type: 'bandpass', freq: 1900, q: 0.8, amp: 0.2, decay: 0.16 });
      if (s === 6 || s === 14) this.tone('sine', midi(chord.root), t, stepDur * 1.6, 0.26, out, 0.005, 0.12);
    }
    if (section >= 2 && section < 15) {
      const sixteenths = section >= 8 && section < 12;
      if (s % 2 === 0 || sixteenths) this.noiseHit(t, { type: 'highpass', freq: 7500, amp: s % 4 === 2 ? 0.05 : 0.028, decay: s % 8 === 6 ? 0.16 : 0.05 });
    }
    if (s % 2 === 0 && !(section === 15 && s > 8)) {
      const pool = [...chord.pad, chord.pad[0] + 12, chord.pad[1] + 12, chord.pad[2] + 12];
      const note = pool[ARP[(s / 2 + bar) % 8]!]!;
      this.tone('triangle', midi(note), t, stepDur * 2.5, 0.075, fx, 0.004, 0.35);
    }
  }

  private register(node: AudioScheduledSourceNode, cleanup: AudioNode[]): void {
    this.voices.add(node);
    node.onended = () => {
      this.voices.delete(node);
      try {
        node.disconnect();
        cleanup.forEach((n) => n.disconnect());
      } catch {
        /* already disconnected */
      }
    };
  }

  private tone(type: OscillatorType, freq: number, t: number, dur: number, amp: number, dest: AudioNode, attack = 0.01, release = 0.2): void {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(amp, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + release);
    osc.connect(g).connect(dest);
    this.register(osc, [g]);
    osc.start(t);
    osc.stop(t + dur + release + 0.05);
  }

  private pad(freq: number, t: number, dur: number, amp: number): void {
    const ctx = this.ctx;
    if (!this.out) return;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(500, t);
    filter.frequency.linearRampToValueAtTime(1700, t + dur * 0.6);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.7);
    g.gain.linearRampToValueAtTime(amp * 0.8, t + dur);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 1.2);
    filter.connect(g).connect(this.out);
    for (const detune of [-9, 8]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      osc.detune.value = detune;
      osc.connect(filter);
      this.register(osc, [filter, g]);
      osc.start(t);
      osc.stop(t + dur + 1.25);
    }
  }

  private kick(t: number, vel = 1): void {
    const ctx = this.ctx;
    if (!this.out) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.frequency.setValueAtTime(130, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.9 * vel, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
    osc.connect(g).connect(this.out);
    this.register(osc, [g]);
    osc.start(t);
    osc.stop(t + 0.45);
  }

  private noiseHit(t: number, h: NoiseHit): void {
    const ctx = this.ctx;
    if (!this.out || !this.noise) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = h.type;
    f.frequency.value = h.freq;
    f.Q.value = h.q ?? 0.7;
    const g = ctx.createGain();
    g.gain.setValueAtTime(h.amp, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + h.decay);
    src.connect(f).connect(g).connect(this.out);
    this.register(src, [f, g]);
    src.start(t, this.rnd() * 0.5);
    src.stop(t + h.decay + 0.05);
  }

  override stop(): void {
    super.stop();
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.playing = false;
    for (const v of this.voices) {
      try {
        v.stop();
      } catch {
        /* not started or already stopped */
      }
    }
    this.voices.clear();
    try {
      this.out?.disconnect();
      this.fxNodes.forEach((n) => n.disconnect());
      this.fx?.disconnect();
    } catch {
      /* already disconnected */
    }
    this.out = null;
    this.fx = null;
    this.noise = null;
  }
}

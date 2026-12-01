import { FeatureExtractor } from '../../src/soundgarden/dsp/FeatureExtractor';
import { ReferenceAnalyser } from '../../src/soundgarden/dsp/fft';
import type { AudioFeatures } from '../../src/soundgarden/dsp/types';

export const SR = 44100;
export const FFT = 2048;

export interface Frame { t: number; f: AudioFeatures }

/** Deep-ish copy of the fields tests care about. */
export function snapshot(f: AudioFeatures): AudioFeatures {
  return { ...f, bands: { ...f.bands }, spectrum: new Float32Array(f.spectrum) };
}

/** Runs the real FeatureExtractor over a mono signal at 60 analysis frames per second. */
export function analyse(signal: Float32Array, fps = 60): Frame[] {
  const ref = new ReferenceAnalyser(FFT);
  const ex = new FeatureExtractor({ sampleRate: SR, fftSize: FFT });
  const db = new Float32Array(FFT / 2);
  const win = new Float32Array(FFT);
  const out: Frame[] = [];
  const dt = 1 / fps;
  for (let t = FFT / SR; t < signal.length / SR; t += dt) {
    const end = Math.floor(t * SR);
    win.set(signal.subarray(end - FFT, end));
    ref.analyse(win, db);
    const f = ex.process({ spectrumDb: db, samples: win }, dt, t);
    out.push({ t, f: snapshot(f) });
  }
  return out;
}

export const mean = (fr: Frame[], pick: (f: AudioFeatures) => number, a = 0, b = Infinity): number => {
  const xs = fr.filter((x) => x.t >= a && x.t < b).map((x) => pick(x.f));
  return xs.reduce((p, q) => p + q, 0) / Math.max(1, xs.length);
};
export const last = (fr: Frame[]): AudioFeatures => fr[fr.length - 1].f;

// ---------------- signal generators (deterministic) ----------------
export function rng(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const buf = (sec: number): Float32Array => new Float32Array(Math.floor(sec * SR));
export function tone(sec: number, freqs: number[], amp: number, harmonics = 1): Float32Array {
  const x = buf(sec);
  for (let i = 0; i < x.length; i++) {
    let s = 0;
    for (const f of freqs) for (let h = 1; h <= harmonics; h++) s += Math.sin((2 * Math.PI * f * h * i) / SR) / h;
    x[i] = (s / freqs.length) * amp;
  }
  return x;
}
export function noise(sec: number, amp: number, seed = 1): Float32Array {
  const r = rng(seed);
  const x = buf(sec);
  for (let i = 0; i < x.length; i++) x[i] = (r() * 2 - 1) * amp;
  return x;
}
export function addAt(dst: Float32Array, src: Float32Array, startSec: number): void {
  const s = Math.floor(startSec * SR);
  for (let i = 0; i < src.length && s + i < dst.length; i++) dst[s + i] += src[i];
}
export function kick(amp = 0.9): Float32Array {
  const x = buf(0.25);
  let ph = 0;
  for (let i = 0; i < x.length; i++) {
    const t = i / SR;
    ph += (2 * Math.PI * (45 + 90 * Math.exp(-t * 30))) / SR;
    x[i] = Math.sin(ph) * Math.exp(-t * 14) * amp;
  }
  return x;
}
export function hat(amp = 0.3, seed = 5): Float32Array {
  const r = rng(seed);
  const x = buf(0.06);
  let prev = 0;
  for (let i = 0; i < x.length; i++) {
    const n = r() * 2 - 1;
    x[i] = (n - prev * 0.5) * Math.exp(-(i / SR) * 70) * amp; // crude high-pass
    prev = n;
  }
  return x;
}
export function kicksAt(sec: number, times: number[]): Float32Array {
  const x = buf(sec);
  const k = kick();
  for (const t of times) addAt(x, k, t);
  return x;
}

// ---------------- mini test framework ----------------
const results: { name: string; ok: boolean; detail: string }[] = [];
export function check(name: string, ok: boolean, detail = ''): void {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `   [${detail}]` : ''}`);
}
export function summary(): number {
  const bad = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - bad}/${results.length} passed`);
  return bad ? 1 : 0;
}

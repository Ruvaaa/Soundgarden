import { clamp01, LinearPeak } from './mathutil';

const HIST = 60; // ~1 s of analysis frames at 60 Hz

export interface OnsetResult {
  /** flux relative to recent peak, 0..1 */
  level: number;
  /** how far above its recent local mean, 0..1 */
  strength: number;
  fired: boolean;
}

/**
 * Peak-picking onset detector on a spectral-flux stream.
 * Threshold = local mean + k * local std (so steady noise, which has constantly high flux,
 * does not trigger), with a refractory period and a minimum level relative to the recent peak.
 */
export class OnsetDetector {
  private readonly hist = new Float32Array(HIST);
  private pos = 0;
  private prevLevel = 0;
  private lastFire = -10;
  private readonly peak: LinearPeak;
  private readonly k: number;
  private readonly refractory: number;
  private readonly minRelative: number;
  readonly result: OnsetResult = { level: 0, strength: 0, fired: false };

  constructor(opts: { floor: number; k?: number; refractory?: number; minRelative?: number }) {
    this.peak = new LinearPeak(opts.floor, 6);
    this.k = opts.k ?? 2;
    this.refractory = opts.refractory ?? 0.09;
    this.minRelative = opts.minRelative ?? 0.22;
  }

  reset(): void {
    this.hist.fill(0);
    this.pos = 0;
    this.prevLevel = 0;
    this.lastFire = -10;
    this.peak.reset();
    this.result.level = this.result.strength = 0;
    this.result.fired = false;
  }

  update(fluxRaw: number, gate: number, dt: number, time: number): OnsetResult {
    const peak = this.peak.update(fluxRaw, dt);
    const level = clamp01(fluxRaw / peak) * gate;

    let mean = 0;
    for (let i = 0; i < HIST; i++) mean += this.hist[i];
    mean /= HIST;
    let v = 0;
    for (let i = 0; i < HIST; i++) v += (this.hist[i] - mean) * (this.hist[i] - mean);
    const std = Math.sqrt(v / HIST);
    const thr = Math.max(this.minRelative, mean + this.k * std);

    this.hist[this.pos] = level;
    this.pos = (this.pos + 1) % HIST;

    const r = this.result;
    r.level = level;
    r.strength = clamp01((level - mean) / 0.45);
    r.fired = false;
    // the rise over the local mean must be substantial in absolute terms: steady noise has
    // constantly high flux with small random wobble, which must not count as onsets
    if (level > thr && level - mean > 0.35 && level >= this.prevLevel && time - this.lastFire > this.refractory && gate > 0.3) {
      r.fired = true;
      this.lastFire = time;
    }
    this.prevLevel = level;
    return r;
  }
}

const ENV_RATE = 50; // onset-envelope samples per second for tempo analysis
const ENV_LEN = ENV_RATE * 6; // 6 s window
const MIN_LAG = Math.round((ENV_RATE * 60) / 200); // 200 BPM
const MAX_LAG = Math.round((ENV_RATE * 60) / 55); // 55 BPM

/**
 * Tempo and rhythmic-regularity estimation from the onset-strength envelope.
 * Autocorrelates the envelope over the last 6 s; the strongest periodicity (with a mild
 * prior toward 70–170 BPM to resolve octave ambiguity) gives tempo, and the normalised
 * height of that peak gives regularity. Few onsets -> low confidence.
 */
export class TempoTracker {
  private readonly env = new Float32Array(ENV_LEN);
  private pos = 0;
  private filled = 0;
  private acc = 0;
  private sinceEstimate = 0;
  private recentOnsets: number[] = [];
  private tempoHist: number[] = [];
  tempoBpm = 0;
  regularity = 0;

  reset(): void {
    this.env.fill(0);
    this.pos = this.filled = 0;
    this.acc = this.sinceEstimate = 0;
    this.recentOnsets = [];
    this.tempoHist = [];
    this.tempoBpm = 0;
    this.regularity = 0;
  }

  update(onsetStrength: number, fired: boolean, dt: number, time: number): void {
    // resample the envelope to a fixed rate (max-hold between samples)
    this.acc = Math.max(this.acc, onsetStrength);
    this.sinceEstimate += dt;
    if (fired) this.recentOnsets.push(time);
    while (this.recentOnsets.length && time - this.recentOnsets[0] > 6) this.recentOnsets.shift();

    this.hopAcc += dt;
    while (this.hopAcc >= 1 / ENV_RATE) {
      this.hopAcc -= 1 / ENV_RATE;
      this.env[this.pos] = this.acc;
      this.acc = 0;
      this.pos = (this.pos + 1) % ENV_LEN;
      this.filled = Math.min(ENV_LEN, this.filled + 1);
    }

    if (this.sinceEstimate >= 0.5) {
      this.sinceEstimate = 0;
      this.estimate();
    }
  }

  private hopAcc = 0;

  private estimate(): void {
    const n = this.filled;
    if (n < ENV_RATE * 3 || this.recentOnsets.length < 4) {
      this.regularity += (0 - this.regularity) * 0.3;
      if (this.recentOnsets.length < 3) this.tempoBpm = 0;
      return;
    }
    // unroll ring into time order, remove mean
    const x = new Float32Array(n);
    let mean = 0;
    for (let i = 0; i < n; i++) {
      x[i] = this.env[(this.pos - n + i + ENV_LEN * 2) % ENV_LEN];
      mean += x[i];
    }
    mean /= n;
    let e0 = 0;
    for (let i = 0; i < n; i++) {
      x[i] -= mean;
      e0 += x[i] * x[i];
    }
    if (e0 < 1e-6) {
      this.regularity += (0 - this.regularity) * 0.3;
      return;
    }
    let bestLag = 0;
    let bestScore = -1;
    let bestR = 0;
    for (let lag = MIN_LAG; lag <= Math.min(MAX_LAG, n >> 1); lag++) {
      let s = 0;
      for (let i = 0; i + lag < n; i++) s += x[i] * x[i + lag];
      const r = s / e0;
      const bpm = (60 * ENV_RATE) / lag;
      // log-gaussian prior around 115 BPM, sigma ~0.75 octave: only breaks near-ties between octaves
      const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 115) / 0.75, 2));
      const score = r * (0.65 + 0.35 * prior);
      if (score > bestScore) {
        bestScore = score;
        bestLag = lag;
        bestR = r;
      }
    }
    if (bestLag === 0) return;
    // parabolic refinement of the lag using neighbours
    const rAt = (lag: number): number => {
      let s = 0;
      for (let i = 0; i + lag < n; i++) s += x[i] * x[i + lag];
      return s / e0;
    };
    let lag = bestLag;
    if (bestLag > MIN_LAG && bestLag < MAX_LAG) {
      const a = rAt(bestLag - 1);
      const c = rAt(bestLag + 1);
      const denom = a - 2 * bestR + c;
      if (Math.abs(denom) > 1e-9) lag = bestLag + (0.5 * (a - c)) / denom;
    }
    const bpm = (60 * ENV_RATE) / lag;
    this.tempoHist.push(bpm);
    if (this.tempoHist.length > 5) this.tempoHist.shift();
    const sorted = [...this.tempoHist].sort((p, q) => p - q);
    this.tempoBpm = sorted[sorted.length >> 1];

    // confidence grows with the number of onsets in the window (sparse -> uncertain)
    const density = clamp01(this.recentOnsets.length / 10);
    const target = clamp01(bestR * 1.25) * density;
    this.regularity += (target - this.regularity) * 0.35;
  }
}

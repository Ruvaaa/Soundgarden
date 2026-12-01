import { PeriodicityDetector } from './harmonicity';
import { clamp01, ema, LinearPeak, PeakTracker, smoothstep } from './mathutil';
import { OnsetDetector, TempoTracker } from './rhythm';
import { type AudioFeatures, type BandEnergies, createFeatures, SPECTRUM_BINS } from './types';

/** Analysis runs on a fixed ~60 Hz grid regardless of display refresh rate. */
const HOP = 1 / 60;

const BAND_EDGES: Record<keyof BandEnergies, [number, number]> = {
  sub: [20, 60],
  bass: [60, 250],
  lowMid: [250, 800],
  mid: [800, 2500],
  highMid: [2500, 6000],
  treble: [6000, 16000],
};
const BAND_KEYS = Object.keys(BAND_EDGES) as (keyof BandEnergies)[];
/** dB below the loudest band at which a band is considered "full" (typical spectral tilt). */
const BAND_TILT: Record<keyof BandEnergies, number> = { sub: 6, bass: 0, lowMid: 8, mid: 14, highMid: 20, treble: 26 };

export interface ExtractorInput {
  /** AnalyserNode.getFloatFrequencyData output (dB per bin, length fftSize/2). */
  spectrumDb: Float32Array;
  /** AnalyserNode.getFloatTimeDomainData output (length fftSize). */
  samples: Float32Array;
}

/**
 * Turns raw spectra and waveform snapshots into measured audio features.
 * Pure computation: no Web Audio, no DOM. It runs in the browser fed by an AnalyserNode and
 * in Node (tests) fed by a ReferenceAnalyser, with identical results for identical input.
 *
 * Features: band energies, RMS/loudness, spectral centroid/spread/rolloff/flatness, zero-crossing
 * rate, spectral flux, onset events (full-band, low, high), tempo + rhythmic regularity,
 * periodicity (harmonicity) and fundamental estimate.
 */
export class FeatureExtractor {
  readonly features: AudioFeatures = createFeatures();

  private readonly sampleRate: number;
  private readonly binHz: number;
  private readonly n: number;
  private readonly lmTmp: Float32Array;
  private readonly power: Float32Array;
  private readonly mag: Float32Array;
  private readonly prevLm: Float32Array;
  private readonly bandRange: Record<keyof BandEnergies, [number, number]>;
  private readonly specEdges: Uint16Array;
  private readonly fluxLo: [number, number];
  private readonly fluxMid: [number, number];
  private readonly fluxHi: [number, number];
  private readonly centroidRange: [number, number];
  private readonly flatRange: [number, number];

  private readonly rmsPeak = new PeakTracker(-50, 0.3, 1.2);
  private readonly bandRef = new PeakTracker(-80, 0.3, 1.2);
  private readonly bandDb: Record<keyof BandEnergies, number> = { sub: 0, bass: 0, lowMid: 0, mid: 0, highMid: 0, treble: 0 };
  private readonly specPeak = new PeakTracker(-70, 0.3, 1.2);
  private readonly fluxPeak = new LinearPeak(0.02, 6);
  private readonly onsetAll = new OnsetDetector({ floor: 0.015 });
  private readonly onsetLow = new OnsetDetector({ floor: 0.4, minRelative: 0.3 });
  private readonly onsetHigh = new OnsetDetector({ floor: 0.3, minRelative: 0.3 });
  private readonly tempo = new TempoTracker();
  private readonly periodicity = new PeriodicityDetector();

  private acc = 0;
  private presence = 0;
  private frame = 0;
  private initialised = false;

  constructor(opts: { sampleRate: number; fftSize: number }) {
    this.sampleRate = opts.sampleRate;
    this.n = opts.fftSize / 2;
    this.lmTmp = new Float32Array(this.n);
    this.binHz = opts.sampleRate / opts.fftSize;
    this.power = new Float32Array(this.n);
    this.mag = new Float32Array(this.n);
    this.prevLm = new Float32Array(this.n);

    const idx = (f: number): number => Math.max(1, Math.min(this.n - 1, Math.round(f / this.binHz)));
    this.bandRange = {} as Record<keyof BandEnergies, [number, number]>;
    for (const k of BAND_KEYS) {
      const a = idx(BAND_EDGES[k][0]);
      this.bandRange[k] = [a, Math.max(a + 1, idx(BAND_EDGES[k][1]))];
    }
    this.fluxLo = [idx(30), idx(250)];
    this.fluxMid = [idx(40), idx(10000)];
    this.fluxHi = [idx(4000), idx(14000)];
    this.centroidRange = [idx(40), idx(12000)];
    this.flatRange = [idx(100), idx(8000)];

    const lo = 30;
    const hi = Math.min(16000, (opts.sampleRate / 2) * 0.95);
    this.specEdges = new Uint16Array(SPECTRUM_BINS + 1);
    for (let i = 0; i <= SPECTRUM_BINS; i++) this.specEdges[i] = idx(lo * Math.pow(hi / lo, i / SPECTRUM_BINS));
  }

  reset(): void {
    this.prevLm.fill(0);
    this.rmsPeak.reset();
    this.specPeak.reset();
    this.fluxPeak.reset();
    this.bandRef.reset();
    this.onsetAll.reset();
    this.onsetLow.reset();
    this.onsetHigh.reset();
    this.tempo.reset();
    const f = this.features;
    f.signal = f.rms = f.loudness = f.lowShare = f.highShare = 0;
    f.rmsDb = -120;
    for (const k of BAND_KEYS) f.bands[k] = 0;
    f.spectrum.fill(0);
    f.centroid = 0.3;
    f.centroidHz = f.spread = f.rolloff = f.flatness = f.zcr = f.flux = f.onsetStrength = 0;
    f.onset = f.onsetLow = f.onsetHigh = false;
    f.harmonicity = f.pitchHz = f.tempoBpm = f.rhythmRegularity = 0;
    this.acc = 0;
    this.presence = 0;
    this.initialised = false;
  }

  /** `dt` seconds since the previous call, `time` is a monotonic clock in seconds. */
  process(input: ExtractorInput, dt: number, time: number): AudioFeatures {
    this.acc += dt;
    if (this.initialised && this.acc < HOP * 0.9) {
      this.features.onset = this.features.onsetLow = this.features.onsetHigh = false;
      return this.features; // faster than the analysis grid: reuse the last frame
    }
    const h = Math.min(this.acc, 0.1);
    this.acc = 0;
    this.initialised = true;
    this.frame++;

    const f = this.features;
    const { spectrumDb, samples } = input;
    const { n, power, mag } = this;
    f.time = time;

    // ---- waveform: RMS, loudness, gate, zero-crossings -----------------------------------
    let s2 = 0;
    let zc = 0;
    for (let i = 0; i < samples.length; i++) {
      s2 += samples[i] * samples[i];
      if (i > 0 && samples[i] * samples[i - 1] < 0) zc++;
    }
    const rms = Math.sqrt(s2 / samples.length);
    const rmsDb = 20 * Math.log10(rms + 1e-9);
    const gate = smoothstep(-56, -44, rmsDb);
    f.rms = rms;
    f.rmsDb = rmsDb;
    f.signal = gate;
    const peakDb = this.rmsPeak.update(rmsDb, h);
    const abs = clamp01((rmsDb + 52) / 40);
    const rel = clamp01((rmsDb - (peakDb - 30)) / 30);
    f.loudness = gate * (0.5 * abs + 0.5 * rel);
    f.zcr = clamp01((zc / (samples.length - 1)) * 2) * gate;

    // ---- spectrum -> linear magnitude / power ---------------------------------------------
    let total = 0;
    let low = 0;
    let high = 0;
    const lowEnd = Math.round(250 / this.binHz);
    const highStart = Math.round(4000 / this.binHz);
    for (let k = 0; k < n; k++) {
      const db = Math.max(-120, spectrumDb[k]);
      const m = Math.pow(10, db / 20);
      mag[k] = m;
      const p = m * m;
      power[k] = p;
      if (k > 0) {
        total += p;
        if (k < lowEnd) low += p;
        else if (k >= highStart) high += p;
      }
    }
    f.lowShare = total > 1e-14 ? low / total : 0;
    f.highShare = total > 1e-14 ? high / total : 0;

    // ---- band energies -------------------------------------------------------------------
    // Referenced to the strongest band's recent peak (not each band's own peak, which would
    // promote spectral leakage in an empty band to "full scale"). BAND_TILT gives each band the
    // headroom music typically has below its loudest band, so highs are not permanently dim.
    const bandDb = this.bandDb;
    let loudestDb = -200;
    for (const k of BAND_KEYS) {
      const [a, z] = this.bandRange[k];
      let sum = 0;
      for (let i = a; i < z; i++) sum += power[i];
      const db = 10 * Math.log10(sum + 1e-12);
      bandDb[k] = db;
      if (db > loudestDb) loudestDb = db;
    }
    const ref = this.bandRef.update(loudestDb, h);
    for (const k of BAND_KEYS) {
      f.bands[k] = gate * clamp01((bandDb[k] - (ref - BAND_TILT[k] - 32)) / 32);
    }

    // ---- log-spaced spectrum -------------------------------------------------------------
    const tmp = this.specTmp;
    let frameMax = -200;
    for (let b = 0; b < SPECTRUM_BINS; b++) {
      const a = this.specEdges[b];
      const z = Math.max(a + 1, this.specEdges[b + 1]);
      let mx = 0;
      let sum = 0;
      for (let i = a; i < z; i++) {
        sum += power[i];
        if (power[i] > mx) mx = power[i];
      }
      const db = 10 * Math.log10(0.5 * mx + 0.5 * (sum / (z - a)) + 1e-12);
      tmp[b] = db;
      if (db > frameMax) frameMax = db;
    }
    const specPk = this.specPeak.update(frameMax, h);
    for (let b = 0; b < SPECTRUM_BINS; b++) {
      const v = clamp01((tmp[b] - (specPk - 50)) / 50);
      f.spectrum[b] = gate * Math.pow(v, 1.3);
    }

    // ---- centroid, spread, rolloff, flatness ---------------------------------------------
    const [c0, c1] = this.centroidRange;
    let sm = 0;
    let sfm = 0;
    let sl = 0;
    for (let k = c0; k < c1; k++) {
      sm += mag[k];
      sfm += mag[k] * k;
      sl += mag[k] * Math.log2(k * this.binHz);
    }
    if (sm > 1e-9 && gate > 0.02) {
      const cHz = (sfm / sm) * this.binHz;
      f.centroidHz = cHz;
      f.centroid = clamp01(Math.log2(cHz / 110) / Math.log2(6000 / 110));
      const lc = sl / sm;
      let v = 0;
      let cum = 0;
      let totalP = 0;
      for (let k = c0; k < c1; k++) totalP += power[k];
      let roll = c1;
      for (let k = c0; k < c1; k++) {
        const d = Math.log2(k * this.binHz) - lc;
        v += mag[k] * d * d;
        cum += power[k];
        if (cum >= 0.85 * totalP) {
          roll = k;
          break;
        }
      }
      f.spread = clamp01(Math.sqrt(v / sm) / 2.2);
      f.rolloff = clamp01(Math.log2((roll * this.binHz) / 200) / Math.log2(12000 / 200));
    } else {
      f.spread = f.rolloff = 0;
    }
    const [f0, f1] = this.flatRange;
    let logSum = 0;
    let pSum = 0;
    for (let k = f0; k < f1; k++) {
      logSum += Math.log(power[k] + 1e-14);
      pSum += power[k];
    }
    const cnt = f1 - f0;
    const flat = pSum > 1e-14 ? Math.exp(logSum / cnt) / (pSum / cnt) : 0;
    f.flatness = gate * clamp01(Math.sqrt(flat / 0.5));

    // ---- spectral flux and onsets ---------------------------------------------------------
    const lm = this.lmTmp;
    for (let k = 0; k < n; k++) lm[k] = Math.log(1 + 2000 * mag[k]);
    const fluxOver = (r: [number, number]): number => {
      let s = 0;
      for (let k = r[0]; k < r[1]; k++) {
        const d = lm[k] - this.prevLm[k];
        if (d > 0) s += d;
      }
      return s / (r[1] - r[0]);
    };
    const fAll = this.frame > 1 ? fluxOver(this.fluxMid) : 0;
    const fLow = this.frame > 1 ? fluxOver(this.fluxLo) : 0;
    const fHigh = this.frame > 1 ? fluxOver(this.fluxHi) : 0;
    this.prevLm.set(lm);

    const fluxPeak = this.fluxPeak.update(fAll, h);
    f.flux = clamp01(fAll / fluxPeak) * gate;

    const oa = this.onsetAll.update(fAll, gate, h, time);
    const ol = this.onsetLow.update(fLow, gate, h, time);
    const oh = this.onsetHigh.update(fHigh, gate, h, time);
    f.onsetStrength = oa.strength * gate;
    f.onset = oa.fired;
    // band onsets must also show a genuine energy rise (>= 9 dB over the last ~130 ms):
    // narrow bands have high random variance, so flux alone would fire on steady noise
    const riseLo = this.energyRise(this.lowHist, this.fluxLo);
    const riseHi = this.energyRise(this.highHist, this.fluxHi);
    f.onsetLow = ol.fired && riseLo >= 9 && (f.bands.bass > 0.25 || f.bands.sub > 0.25);
    f.onsetHigh = oh.fired && riseHi >= 9 && f.bands.treble > 0.2;
    if (f.onsetLow || f.onsetHigh) f.onset = true; // a band onset is also an onset
    if (f.onset) f.onsetCount++;
    this.histPos++;

    // ---- periodicity (every other frame; it is the most expensive step) --------------------
    if (this.frame % 2 === 0) {
      const p = this.periodicity.update(samples, this.sampleRate);
      f.harmonicity = gate * p.harmonicity;
      f.pitchHz = gate > 0.3 ? p.f0 : 0;
    }

    // ---- tempo / regularity ----------------------------------------------------------------
    this.tempo.update(f.onsetStrength, f.onset, h, time);
    f.tempoBpm = this.tempo.tempoBpm;
    // regularity is a multi-second property: scale by slow presence, not the instantaneous gate
    this.presence = ema(this.presence, gate, h, 1.5);
    f.rhythmRegularity = this.tempo.regularity * smoothstep(0.1, 0.4, this.presence);

    return f;
  }

  private readonly specTmp = new Float32Array(SPECTRUM_BINS);
  private readonly lowHist = new Float32Array(8).fill(-120);
  private readonly highHist = new Float32Array(8).fill(-120);
  private histPos = 0;

  /** dB rise of the power in `range` over the minimum of the last 8 frames (updates the history). */
  private energyRise(hist: Float32Array, range: [number, number]): number {
    let sum = 0;
    for (let k = range[0]; k < range[1]; k++) sum += this.power[k];
    const db = 10 * Math.log10(sum + 1e-12);
    let min = Infinity;
    for (let i = 0; i < hist.length; i++) if (hist[i] < min) min = hist[i];
    hist[this.histPos % hist.length] = db;
    return db - min;
  }
}

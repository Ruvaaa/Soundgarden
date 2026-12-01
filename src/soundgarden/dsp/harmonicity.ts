export interface PeriodicityResult {
  /** 0..1, normalised autocorrelation peak (1 = perfectly periodic) */
  harmonicity: number;
  /** fundamental in Hz, or 0 */
  f0: number;
}

/**
 * Periodicity via normalised autocorrelation on a 2x-decimated frame.
 * The search starts after the first negative lobe of the autocorrelation so that low-pass
 * signals (which correlate strongly at tiny lags) are not mistaken for periodic ones.
 * Noise gives ~0.1, a clean tone ~0.95, polyphonic music typically 0.4–0.8.
 */
export class PeriodicityDetector {
  private work: Float32Array = new Float32Array(0);
  private prefix: Float64Array = new Float64Array(0);
  readonly result: PeriodicityResult = { harmonicity: 0, f0: 0 };

  update(samples: Float32Array, sampleRate: number): PeriodicityResult {
    const m = samples.length >> 1;
    if (this.work.length !== m) {
      this.work = new Float32Array(m);
      this.prefix = new Float64Array(m + 1);
    }
    const x = this.work;
    let mean = 0;
    for (let i = 0; i < m; i++) {
      x[i] = 0.5 * (samples[2 * i] + samples[2 * i + 1]);
      mean += x[i];
    }
    mean /= m;
    const pre = this.prefix;
    pre[0] = 0;
    for (let i = 0; i < m; i++) {
      x[i] -= mean;
      pre[i + 1] = pre[i] + x[i] * x[i];
    }
    const out = this.result;
    if (pre[m] < 1e-9) {
      out.harmonicity = 0;
      out.f0 = 0;
      return out;
    }
    const sr = sampleRate / 2;
    const lagMin = Math.max(2, Math.floor(sr / 1000));
    const lagMax = Math.min(Math.floor(sr / 70), m - 256);

    const corr = (lag: number): number => {
      let s = 0;
      const lim = m - lag;
      for (let i = 0; i < lim; i++) s += x[i] * x[i + lag];
      const e = Math.sqrt(pre[lim] * (pre[m] - pre[lag]));
      return e > 1e-12 ? s / e : 0;
    };

    // skip the main lobe: first lag where the correlation goes negative
    let start = lagMin;
    while (start < lagMax && corr(start) > 0) start++;
    let best = 0;
    let bestLag = 0;
    let prev = corr(start);
    let cur = corr(start + 1);
    for (let lag = start + 1; lag < lagMax; lag++) {
      const next = corr(lag + 1);
      if (cur > prev && cur >= next && cur > best) {
        best = cur;
        bestLag = lag;
      }
      prev = cur;
      cur = next;
    }
    out.harmonicity = Math.max(0, Math.min(1, best));
    out.f0 = best > 0.5 && bestLag > 0 ? sr / bestLag : 0;
    return out;
  }
}

/**
 * Radix-2 FFT and a reference spectrum analyser that mimics the Web Audio AnalyserNode
 * (Blackman window, |X|/N magnitude, dB output, no temporal smoothing).
 *
 * The browser pipeline reads spectra from a real AnalyserNode; this reference exists so the
 * exact same feature extractor can be tested offline in Node on known signals.
 */
export function fftInPlace(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < half; k++) {
        const a = i + k;
        const b = a + half;
        const xr = re[b] * cr - im[b] * ci;
        const xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

export class ReferenceAnalyser {
  readonly fftSize: number;
  readonly binCount: number;
  private readonly window: Float64Array;
  private readonly re: Float64Array;
  private readonly im: Float64Array;

  constructor(fftSize = 2048) {
    this.fftSize = fftSize;
    this.binCount = fftSize / 2;
    this.window = new Float64Array(fftSize);
    for (let i = 0; i < fftSize; i++) {
      const x = i / fftSize;
      this.window[i] = 0.42 - 0.5 * Math.cos(2 * Math.PI * x) + 0.08 * Math.cos(4 * Math.PI * x);
    }
    this.re = new Float64Array(fftSize);
    this.im = new Float64Array(fftSize);
  }

  /** `samples` must hold `fftSize` values. Writes `binCount` dB values to `outDb`. */
  analyse(samples: Float32Array, outDb: Float32Array): void {
    const n = this.fftSize;
    for (let i = 0; i < n; i++) {
      this.re[i] = samples[i] * this.window[i];
      this.im[i] = 0;
    }
    fftInPlace(this.re, this.im);
    for (let k = 0; k < this.binCount; k++) {
      const mag = Math.hypot(this.re[k], this.im[k]) / n;
      outDb[k] = 20 * Math.log10(mag + 1e-12);
    }
  }
}

export const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);
export const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Frame-rate independent exponential moving average with time constant `tau` (seconds). */
export const ema = (prev: number, x: number, dt: number, tau: number): number =>
  prev + (x - prev) * (1 - Math.exp(-dt / Math.max(tau, 1e-6)));

export const wrapDeg = (d: number): number => ((d % 360) + 360) % 360;

/** Small deterministic PRNG: the same seed always yields the same sequence. */
export function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Tracks a slowly-decaying peak so values can be expressed relative to recent history.
 * Attack is smoothed (so one spike cannot dominate), release is linear in the tracked unit.
 */
export class PeakTracker {
  peak: number;
  private readonly attackTau: number;
  private readonly releasePerSec: number;
  private readonly floor: number;

  constructor(floor: number, attackTau: number, releasePerSec: number) {
    this.floor = floor;
    this.peak = floor;
    this.attackTau = attackTau;
    this.releasePerSec = releasePerSec;
  }

  update(x: number, dt: number): number {
    if (x > this.peak) this.peak = ema(this.peak, x, dt, this.attackTau);
    else this.peak = Math.max(this.floor, this.peak - this.releasePerSec * dt);
    return this.peak;
  }

  reset(): void {
    this.peak = this.floor;
  }
}

/** Multiplicative-decay peak tracker for linear (non-dB) quantities. */
export class LinearPeak {
  peak: number;
  private readonly halfLife: number;
  private readonly floor: number;

  constructor(floor: number, halfLife: number) {
    this.floor = floor;
    this.peak = floor;
    this.halfLife = halfLife;
  }

  update(x: number, dt: number): number {
    this.peak = Math.max(x, this.floor, this.peak * Math.pow(0.5, dt / this.halfLife));
    return this.peak;
  }

  reset(): void {
    this.peak = this.floor;
  }
}

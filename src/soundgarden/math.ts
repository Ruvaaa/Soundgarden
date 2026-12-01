export const TAU = Math.PI * 2;

export const clamp = (v: number, lo = 0, hi = 1): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Frame-rate independent one-pole smoothing factor for time constant `tau` seconds. */
export const expAlpha = (dt: number, tau: number): number => 1 - Math.exp(-dt / Math.max(tau, 1e-4));
export const wrapDeg = (d: number): number => ((d % 360) + 360) % 360;
/** Signed shortest angular difference b - a in degrees, in (-180, 180]. */
export const angleDiffDeg = (a: number, b: number): number => ((((b - a) % 360) + 540) % 360) - 180;

/** Attack/release follower: rises with `attack` seconds, falls with `release` seconds. */
export const follow = (cur: number, target: number, dt: number, attack: number, release: number): number =>
  cur + (target - cur) * expAlpha(dt, target > cur ? attack : release);

/** Small deterministic hash -> 0..1. */
export function hash01(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/** Smooth 1-D value noise in -1..1 (deterministic, seedable). */
export function noise1(x: number, seed = 0): number {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  const a = hash01(i + seed * 17.13) * 2 - 1;
  const b = hash01(i + 1 + seed * 17.13) * 2 - 1;
  return a + (b - a) * u;
}

/** Seeded PRNG (mulberry32) for reproducible procedural variation. */
export function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

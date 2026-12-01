import { clamp01, ema, lerp, wrapDeg } from '../dsp/mathutil';
import type { MusicalInterpretation, PaletteColours, Rgb } from './types';

/**
 * Autonomous colour generation in OKLCH (a perceptually uniform space, so equal numeric changes
 * look like equal changes in colour).
 *
 *   hue          <- where the spectrum's weight sits over the long term (dark -> violet/blue,
 *                   bright -> amber/gold), nudged cooler by heavy low-frequency weight, then
 *                   wandering around that anchor at a rate set by spectral change
 *   hue spread   <- harmonic instability: a stable, tonal passage gets an analogous palette
 *                   (colours close together); an unstable or noisy one gets a wider split
 *   lightness    <- brightness (centroid) and loudness
 *   chroma       <- loudness (more energy = more saturated), reduced by noisiness
 *   continuity   <- everything is low-pass filtered; hue uses a circular filter so it never jumps
 *
 * Manual palettes (experimental) replace only the hue anchor / chroma scale; lightness, chroma
 * dynamics and wander stay music-driven, so even overridden colour still follows the music.
 */

export interface PaletteOverride {
  id: string;
  name: string;
  hue: number;
  chromaScale: number;
  swatch: string;
}

export const PALETTE_OVERRIDES: readonly PaletteOverride[] = [
  { id: 'bloom', name: 'Night Bloom', hue: 330, chromaScale: 1, swatch: 'linear-gradient(135deg,#4a2ad0,#c548c0,#ffb28a)' },
  { id: 'moss', name: 'Moss Aurora', hue: 160, chromaScale: 1, swatch: 'linear-gradient(135deg,#127a8c,#27c9a2,#e0f7a0)' },
  { id: 'ember', name: 'Ember Orchard', hue: 38, chromaScale: 1, swatch: 'linear-gradient(135deg,#8a1c3e,#e8502c,#ffd56a)' },
  { id: 'glass', name: 'Glasshouse', hue: 235, chromaScale: 1, swatch: 'linear-gradient(135deg,#2a52d8,#3fb2ff,#cffff2)' },
  { id: 'ink', name: 'Ink & Ivory', hue: 265, chromaScale: 0.12, swatch: 'linear-gradient(135deg,#4a4e66,#a8abbd,#f5f0e2)' },
];

export const HUE_MAP = { base: 262, span: 168, lowWeightShift: 22 } as const;

// ---- OKLCH -> sRGB ------------------------------------------------------------------------
function oklchToLinear(L: number, C: number, hDeg: number): Rgb {
  const h = (hDeg * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}
const encode = (x: number): number => {
  const c = clamp01(x);
  return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
};
const inGamut = (c: Rgb): boolean => c[0] >= -0.001 && c[0] <= 1.001 && c[1] >= -0.001 && c[1] <= 1.001 && c[2] >= -0.001 && c[2] <= 1.001;

/** Converts OKLCH to display sRGB, reducing chroma until the colour fits the gamut. */
export function oklchToSrgb(L: number, C: number, h: number, out: Rgb): Rgb {
  let chroma = C;
  let lin = oklchToLinear(L, chroma, h);
  for (let i = 0; i < 14 && !inGamut(lin); i++) {
    chroma *= 0.86;
    lin = oklchToLinear(L, chroma, h);
  }
  out[0] = encode(lin[0]);
  out[1] = encode(lin[1]);
  out[2] = encode(lin[2]);
  return out;
}

export function createPalette(): PaletteColours {
  const z = (): Rgb => [0, 0, 0];
  return { stops: [z(), z(), z(), z(), z()], bg0: z(), bg1: z(), accent: z(), hue: 300, chroma: 0.1 };
}

export class ColourEngine {
  private hx = Math.cos((300 * Math.PI) / 180);
  private hy = Math.sin((300 * Math.PI) / 180);
  private phase = 0;
  private spread = 30;
  private lightLow = 0.4;
  private lightHigh = 0.8;
  private chroma = 0.1;
  private bgL = 0.12;

  reset(): void {
    this.hx = Math.cos((300 * Math.PI) / 180);
    this.hy = Math.sin((300 * Math.PI) / 180);
    this.phase = 0;
    this.spread = 30;
    this.lightLow = 0.4;
    this.lightHigh = 0.8;
    this.chroma = 0.1;
    this.bgL = 0.12;
  }

  /** Hue the music alone would choose right now (degrees). */
  static anchorHue(i: Pick<MusicalInterpretation, 'sustainedBrightness' | 'brightness' | 'lowWeight'>): number {
    const bright = 0.65 * i.sustainedBrightness + 0.35 * i.brightness;
    return wrapDeg(HUE_MAP.base + HUE_MAP.span * bright - HUE_MAP.lowWeightShift * i.lowWeight);
  }

  update(i: MusicalInterpretation, dt: number, out: PaletteColours, override: PaletteOverride | null): void {
    const target = override ? override.hue : ColourEngine.anchorHue(i);
    const tr = (target * Math.PI) / 180;
    this.hx = ema(this.hx, Math.cos(tr), dt, 6);
    this.hy = ema(this.hy, Math.sin(tr), dt, 6);
    const anchor = (Math.atan2(this.hy, this.hx) * 180) / Math.PI;

    // wander around the anchor: faster and wider when the spectrum is changing quickly
    this.phase += dt * (0.05 + 0.5 * i.change);
    const wander = 42 * Math.sin(this.phase) * (0.35 + i.change);
    const hue = wrapDeg(anchor + wander);

    const instability = 1 - i.stability;
    this.spread = ema(this.spread, 22 + 110 * instability, dt, 4);

    const e = i.energy;
    this.lightLow = ema(this.lightLow, 0.3 + 0.12 * e + 0.05 * i.brightness, dt, 1.2);
    this.lightHigh = ema(this.lightHigh, Math.min(0.97, 0.66 + 0.2 * i.brightness + 0.1 * e), dt, 1.2);
    const sat = clamp01(0.3 + 0.7 * Math.pow(e, 0.8)) * (1 - 0.3 * i.roughness) * (override ? override.chromaScale : 1);
    this.chroma = ema(this.chroma, 0.235 * sat, dt, 1.0);
    this.bgL = ema(this.bgL, 0.095 + 0.09 * e + 0.03 * i.brightness, dt, 1.5);

    for (let k = 0; k < 5; k++) {
      const t = k / 4;
      const h = hue + (t - 0.5) * this.spread;
      const L = lerp(this.lightLow, this.lightHigh, Math.pow(t, 0.9));
      const C = this.chroma * (1 - 0.45 * t * t * t) * (0.85 + 0.15 * Math.sin(Math.PI * t));
      oklchToSrgb(L, C, h, out.stops[k]);
    }
    oklchToSrgb(this.bgL * 0.8, 0.03 + 0.06 * e, hue - 35, out.bg0);
    oklchToSrgb(this.bgL * 1.5, 0.045 + 0.07 * e, hue + 10, out.bg1);
    oklchToSrgb(Math.min(0.95, this.lightHigh + 0.04), this.chroma * 0.55, hue + 40, out.accent);
    out.hue = hue;
    out.chroma = this.chroma;
  }

  /** Plain-language account of the current colour decisions. */
  static explain(i: MusicalInterpretation, palette: PaletteColours, override: PaletteOverride | null): string[] {
    const lines: string[] = [];
    lines.push(
      override
        ? `Hue is pinned to ${override.name} (${Math.round(override.hue)}°); lightness and saturation still follow the music.`
        : `Hue ${Math.round(palette.hue)}° follows the sustained spectral brightness (${pct(i.sustainedBrightness)}), shifted cooler by low-frequency weight (${pct(i.lowWeight)}).`,
    );
    lines.push(`Colours sit ${i.stability > 0.6 ? 'close together' : 'further apart'} because the harmony has been ${i.stability > 0.6 ? 'stable' : 'changeable'} (stability ${pct(i.stability)}).`);
    lines.push(`Saturation ${pct(palette.chroma / 0.235)} tracks loudness (${pct(i.energy)}), softened by noisiness (${pct(i.roughness)}); the hue drifts at a pace set by spectral change (${pct(i.change)}).`);
    return lines;
  }
}

const pct = (x: number): string => `${Math.round(x * 100)}%`;

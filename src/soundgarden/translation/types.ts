import type { AudioFeatures } from '../dsp/types';

export type Rgb = [number, number, number];

/** Number of bins in the coarse spectral contour that carries the shape of the spectrum to the renderer. */
export const CONTOUR_BINS = 16;

/**
 * Layer 2 output: what the audio *means* musically, expressed on three time scales.
 * Everything is 0..1 unless noted. This is the stable vocabulary the visual mapping is written in,
 * so a future machine-learning interpreter only has to produce this object.
 */
export interface MusicalInterpretation {
  /** Slow presence of real audio: 0 = idle / silent, 1 = music is playing. */
  listening: number;

  // ---- short term (~0.05–0.3 s): transients and the immediate body of the sound -------------
  impact: number;
  impactLow: number;
  impactHigh: number;
  /** monotonic count of impacts (for edge detection) */
  impactCount: number;
  momentary: number;
  /** low-frequency (sub + bass) envelope */
  body: number;
  /** high-frequency (treble) envelope */
  air: number;

  // ---- medium term (~1–4 s): rhythmic and textural behaviour ---------------------------------
  energy: number;
  /** note/hit density combined with spectral change */
  activity: number;
  /** activity that does not follow a regular pulse */
  irregularity: number;
  /** perceived speed of the music: max(activity, tempo × regularity) */
  pace: number;
  rhythmicity: number;
  /** tempo mapped 55–200 BPM -> 0..1 (0 when unknown) */
  tempoNorm: number;
  brightness: number;
  /** noisiness / harshness of the spectrum */
  roughness: number;
  /** sustained pitched content */
  tonalness: number;
  /** weight of low frequencies in the overall sound */
  lowWeight: number;
  spectralWidth: number;
  sparkle: number;
  /** average rate of spectral change */
  change: number;

  // ---- long term (~10–20 s): sustained character of the passage -----------------------------
  sustainedEnergy: number;
  sustainedBrightness: number;
  sustainedTonalness: number;
  /** how steady the harmonic/spectral identity of the music has been */
  stability: number;
  /** how different "now" is from the longer-term spectral character (section change) */
  novelty: number;
  /** signed -1..1: medium energy minus long-term energy (building vs falling) */
  momentum: number;
  /** |momentum| */
  dynamism: number;

  /** coarse spectral contour (CONTOUR_BINS values, low -> high frequency), lightly smoothed */
  contour: Float32Array;
}
export type DescriptorKey = keyof MusicalInterpretation;

export type EnvironmentId = 'ribbons' | 'garden' | 'waves';
export const ENVIRONMENTS: readonly EnvironmentId[] = ['ribbons', 'garden', 'waves'];

export interface PaletteColours {
  /** five stops, dark/cool -> bright/warm; gamma-encoded sRGB 0..1 */
  stops: [Rgb, Rgb, Rgb, Rgb, Rgb];
  bg0: Rgb;
  bg1: Rgb;
  accent: Rgb;
  /** current hue (degrees) and chroma, for display and explanation */
  hue: number;
  chroma: number;
}

/** Continuous visual parameters, all generated from the interpretation. */
export interface VisualScalars {
  // geometry
  /** 0 = organic, flowing  ->  1 = angular, faceted */
  angularity: number;
  /** 0 = continuous  ->  1 = fragmented / shattered */
  fragmentation: number;
  /** 0 = single plane  ->  1 = many stacked layers */
  layering: number;
  complexity: number;
  /** size of the dominant structures */
  scale: number;
  /** amount of fine detail */
  detail: number;
  /** 0 = asymmetric composition  ->  1 = mirrored, ordered composition */
  symmetry: number;
  // motion
  /** time-scale multiplier of all motion, 0.15..2.2 */
  speed: number;
  /** flow direction in radians (0 = right, π/2 = up) */
  flowAngle: number;
  /** unpredictability of movement */
  turbulence: number;
  /** coherent, continuous flow (sustained harmonic content) */
  flow: number;
  /** lateral swaying of organic forms */
  sway: number;
  // particles
  density: number;
  particleEnergy: number;
  particleSize: number;
  /** 0 = particles scatter independently  ->  1 = they follow ordered arms */
  cohesion: number;
  sparkle: number;
  // light and texture
  intensity: number;
  glow: number;
  contrast: number;
  texture: number;
  softness: number;
  // composition
  focusX: number;
  focusY: number;
  spread: number;
  horizon: number;
}
export type ScalarKey = keyof VisualScalars;

export interface VisualParameters extends VisualScalars {
  listening: number;
  colour: PaletteColours;
  /** spectral contour for geometry that follows the shape of the spectrum (CONTOUR_BINS values) */
  contour: Float32Array;
  /** procedural composition seed: same seed + same music = same visuals */
  seed: number;
  /** monotonic count of transient events (lets renderers detect each new one exactly once) */
  eventCount: number;
  // short-term events and envelopes
  pulse: number;
  pulseLow: number;
  pulseHigh: number;
  /** transient-driven structural break-up (stronger when the music is angular) */
  shatter: number;
  swell: number;
  air: number;
  /** blend weights of the three environments (sum to 1) */
  environment: Record<EnvironmentId, number>;
  dominant: EnvironmentId;
}

/** Creative overrides. `null`/undefined = autonomous. */
export interface Overrides {
  environment: EnvironmentId | null;
  palette: string | null;
  /** pinned values, all normalised 0..1 across the parameter's range */
  motion: number | null;
  density: number | null;
  complexity: number | null;
  shape: number | null;
  /** gain on how strongly the engine reacts, 0.4..2 (1 = neutral) */
  sensitivity: number;
  /** composition seed (procedural layout); changing it re-rolls the arrangement, not the music mapping */
  seed: number;
}

export const NO_OVERRIDES: Overrides = {
  environment: null,
  palette: null,
  motion: null,
  density: null,
  complexity: null,
  shape: null,
  sensitivity: 1,
  seed: 1,
};

/** Layer 2: swap this to change how audio features are understood (e.g. an ML model). */
export interface Interpreter {
  interpret(features: AudioFeatures, dt: number): MusicalInterpretation;
  reset(): void;
}

/** Layer 3: swap this to change how understanding becomes visuals. */
export interface VisualMapper {
  map(interp: MusicalInterpretation, dt: number, time: number, out: VisualParameters): void;
  reset(): void;
}

export interface Contribution {
  label: string;
  /** signed contribution to the 0..1 raw value */
  value: number;
}
export interface Explanation {
  key: ScalarKey;
  label: string;
  value: number;
  contributions: Contribution[];
  /** time constant in seconds, i.e. how quickly this parameter responds */
  responseSeconds: number;
}

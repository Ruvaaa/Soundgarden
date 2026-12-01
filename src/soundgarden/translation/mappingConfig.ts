import type { DescriptorKey, EnvironmentId, ScalarKey } from './types';

/**
 * The visual mapping, written as data so it is tunable, reproducible and explainable.
 *
 *   raw   = clamp01( bias + Σ weight × f(descriptor) )          f: identity, or 1−x ("inv")
 *   value = lo + raw × (hi − lo)                                 then low-pass filtered
 *
 * Each parameter has a response time `tau` (seconds): structural parameters (geometry, layering)
 * move over many seconds so the composition evolves rather than flickers; motion and light follow
 * the medium-term feel; transients are handled separately as short pulses.
 * `maxRate` caps how fast the normalised value may change per second (anti-jitter slew limit).
 */
export interface Term {
  src: DescriptorKey;
  w: number;
  inv?: boolean;
}
export interface ParamSpec {
  key: ScalarKey;
  label: string;
  bias: number;
  terms: Term[];
  lo: number;
  hi: number;
  tau: number;
  maxRate: number;
}

export const MAPPING: readonly ParamSpec[] = [
  // ---- geometry: organic <-> angular, continuous <-> fragmented, layered, complex -------------
  { key: 'angularity', label: 'Angular vs organic', bias: 0.04, lo: 0, hi: 1, tau: 3.5, maxRate: 0.2,
    terms: [{ src: 'roughness', w: 0.48 }, { src: 'tonalness', w: 0.2, inv: true }, { src: 'stability', w: 0.18, inv: true }, { src: 'activity', w: 0.1 }] },
  { key: 'fragmentation', label: 'Fragmentation', bias: 0.0, lo: 0, hi: 1, tau: 3, maxRate: 0.25,
    terms: [{ src: 'irregularity', w: 0.5 }, { src: 'roughness', w: 0.25 }, { src: 'novelty', w: 0.25 }] },
  { key: 'layering', label: 'Layering', bias: 0.1, lo: 0, hi: 1, tau: 5, maxRate: 0.15,
    terms: [{ src: 'spectralWidth', w: 0.42 }, { src: 'sustainedEnergy', w: 0.25 }, { src: 'rhythmicity', w: 0.2 }] },
  { key: 'complexity', label: 'Structural complexity', bias: 0.1, lo: 0, hi: 1, tau: 4, maxRate: 0.2,
    terms: [{ src: 'activity', w: 0.3 }, { src: 'spectralWidth', w: 0.25 }, { src: 'novelty', w: 0.2 }, { src: 'sustainedEnergy', w: 0.15 }, { src: 'roughness', w: 0.1 }] },
  { key: 'scale', label: 'Size of structures', bias: 0.28, lo: 0, hi: 1, tau: 3, maxRate: 0.25,
    terms: [{ src: 'lowWeight', w: 0.45 }, { src: 'sustainedEnergy', w: 0.25 }, { src: 'brightness', w: 0.15, inv: true }] },
  { key: 'symmetry', label: 'Symmetry', bias: 0.08, lo: 0, hi: 1, tau: 6, maxRate: 0.1,
    terms: [{ src: 'rhythmicity', w: 0.42 }, { src: 'stability', w: 0.3 }, { src: 'tonalness', w: 0.15 }] },
  { key: 'detail', label: 'Fine detail', bias: 0.06, lo: 0, hi: 1, tau: 2, maxRate: 0.4,
    terms: [{ src: 'brightness', w: 0.55 }, { src: 'sparkle', w: 0.25 }, { src: 'roughness', w: 0.12 }] },

  // ---- motion --------------------------------------------------------------------------------
  { key: 'speed', label: 'Motion speed', bias: 0.04, lo: 0.15, hi: 2.2, tau: 1.2, maxRate: 0.6,
    terms: [{ src: 'energy', w: 0.36 }, { src: 'pace', w: 0.5 }] },
  { key: 'flow', label: 'Coherent flow', bias: 0.1, lo: 0, hi: 1, tau: 3, maxRate: 0.25,
    terms: [{ src: 'tonalness', w: 0.4 }, { src: 'stability', w: 0.3 }, { src: 'sustainedEnergy', w: 0.1 }, { src: 'roughness', w: 0.1, inv: true }] },
  { key: 'sway', label: 'Sway', bias: 0.14, lo: 0, hi: 1, tau: 1.6, maxRate: 0.5,
    terms: [{ src: 'energy', w: 0.32 }, { src: 'tonalness', w: 0.25 }, { src: 'lowWeight', w: 0.15 }] },
  { key: 'turbulence', label: 'Unpredictability', bias: 0.06, lo: 0, hi: 1, tau: 2.5, maxRate: 0.3,
    terms: [{ src: 'irregularity', w: 0.45 }, { src: 'roughness', w: 0.3 }, { src: 'stability', w: 0.2, inv: true }] },

  // ---- particles -----------------------------------------------------------------------------
  { key: 'density', label: 'Particle density', bias: 0.1, lo: 0, hi: 1, tau: 1.8, maxRate: 0.4,
    terms: [{ src: 'activity', w: 0.45 }, { src: 'energy', w: 0.3 }, { src: 'stability', w: 0.1, inv: true }] },
  { key: 'particleEnergy', label: 'Particle velocity', bias: 0.1, lo: 0, hi: 1, tau: 1.2, maxRate: 0.5,
    terms: [{ src: 'energy', w: 0.5 }, { src: 'pace', w: 0.3 }] },
  { key: 'particleSize', label: 'Particle size', bias: 0.3, lo: 0, hi: 1, tau: 2.5, maxRate: 0.3,
    terms: [{ src: 'lowWeight', w: 0.35 }, { src: 'brightness', w: 0.3, inv: true }] },
  { key: 'cohesion', label: 'Particle cohesion', bias: 0.1, lo: 0, hi: 1, tau: 2.5, maxRate: 0.3,
    terms: [{ src: 'tonalness', w: 0.4 }, { src: 'stability', w: 0.35 }, { src: 'roughness', w: 0.15, inv: true }] },
  { key: 'sparkle', label: 'Sparkle', bias: 0.04, lo: 0, hi: 1, tau: 0.8, maxRate: 0.8,
    terms: [{ src: 'sparkle', w: 0.65 }, { src: 'brightness', w: 0.25 }] },

  // ---- light and texture ---------------------------------------------------------------------
  { key: 'intensity', label: 'Light intensity', bias: 0.1, lo: 0, hi: 1, tau: 0.35, maxRate: 1.2,
    terms: [{ src: 'energy', w: 0.45 }, { src: 'momentary', w: 0.3 }, { src: 'sustainedEnergy', w: 0.15 }] },
  { key: 'glow', label: 'Glow', bias: 0.22, lo: 0, hi: 1, tau: 2.5, maxRate: 0.3,
    terms: [{ src: 'tonalness', w: 0.25 }, { src: 'lowWeight', w: 0.3 }, { src: 'roughness', w: 0.2, inv: true }] },
  { key: 'contrast', label: 'Contrast', bias: 0.28, lo: 0, hi: 1, tau: 2, maxRate: 0.3,
    terms: [{ src: 'roughness', w: 0.3 }, { src: 'dynamism', w: 0.3 }] },
  { key: 'texture', label: 'Texture', bias: 0.04, lo: 0, hi: 1, tau: 2.5, maxRate: 0.3,
    terms: [{ src: 'roughness', w: 0.9 }] },
  { key: 'softness', label: 'Softness', bias: 0.12, lo: 0, hi: 1, tau: 3, maxRate: 0.25,
    terms: [{ src: 'tonalness', w: 0.35 }, { src: 'stability', w: 0.3 }, { src: 'roughness', w: 0.2, inv: true }] },

  // ---- composition ---------------------------------------------------------------------------
  { key: 'focusY', label: 'Vertical focus', bias: 0.4, lo: 0, hi: 1, tau: 5, maxRate: 0.1,
    terms: [{ src: 'sustainedBrightness', w: 0.35 }, { src: 'lowWeight', w: -0.2 }] },
  { key: 'spread', label: 'Spatial spread', bias: 0.25, lo: 0, hi: 1, tau: 4, maxRate: 0.15,
    terms: [{ src: 'spectralWidth', w: 0.5 }, { src: 'activity', w: 0.2 }] },
  { key: 'horizon', label: 'Horizon height', bias: 0.24, lo: 0, hi: 1, tau: 6, maxRate: 0.08,
    terms: [{ src: 'sustainedEnergy', w: 0.28 }, { src: 'brightness', w: 0.14 }] },
];

/** `flowAngle` and `focusX` are generated procedurally from slow musical drift, see VisualMapper. */
export const FLOW = {
  /** radians; up */
  base: Math.PI / 2,
  brightnessTilt: 1.4,
  momentumPush: 0.9,
  wobble: 0.35,
  wobbleRate: { slow: 0.05, tempo: 0.2 },
} as const;

/** How well each environment's geometry suits the current character of the music. */
export const AFFINITY: Record<EnvironmentId, Term[]> = {
  // sustained, harmonic, coherent -> flowing fronds
  ribbons: [{ src: 'tonalness', w: 0.42 }, { src: 'stability', w: 0.3 }, { src: 'activity', w: 0.16, inv: true }, { src: 'roughness', w: 0.12, inv: true }],
  // percussive, busy, sparkling or irregular -> scattering particles
  garden: [{ src: 'activity', w: 0.38 }, { src: 'sparkle', w: 0.24 }, { src: 'roughness', w: 0.2 }, { src: 'irregularity', w: 0.18 }],
  // wide spectrum, pulse-driven, weighty -> layered ridges
  waves: [{ src: 'spectralWidth', w: 0.32 }, { src: 'rhythmicity', w: 0.3 }, { src: 'lowWeight', w: 0.28 }, { src: 'sustainedEnergy', w: 0.1 }],
};

export const DIRECTOR = {
  /** a challenger must lead by this much ... */
  margin: 0.07,
  /** ... for this long (seconds) ... */
  challengeSeconds: 8,
  /** ... and the current environment must have been shown at least this long */
  minDwellSeconds: 18,
  /** crossfade time constant (seconds) */
  fadeTau: 1.3,
  /** seconds of music before the first, immediate choice */
  warmup: 4,
} as const;

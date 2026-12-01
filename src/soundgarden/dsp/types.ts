/** Number of log-spaced bins in the normalised spectrum exposed to the translation engine. */
export const SPECTRUM_BINS = 48;

export interface BandEnergies {
  /** 20–60 Hz */
  sub: number;
  /** 60–250 Hz */
  bass: number;
  /** 250–800 Hz */
  lowMid: number;
  /** 800–2.5 kHz */
  mid: number;
  /** 2.5–6 kHz */
  highMid: number;
  /** 6–16 kHz */
  treble: number;
}

/**
 * Measured properties of the audio at one moment. Produced by the FeatureExtractor,
 * consumed by the translation engine. Contains NO musical interpretation, only measurement.
 *
 * All "0..1" values are normalised: relative to recent history where noted, and gated
 * to 0 when the signal is below the audibility threshold. The extractor reuses one object
 * (and its arrays) between frames, so consumers must copy anything they keep.
 */
export interface AudioFeatures {
  time: number;
  /** 0..1 audibility gate: 0 = silence / room noise, 1 = clearly audible. */
  signal: number;
  /** Linear RMS amplitude of the last analysis window (0..1 full-scale). */
  rms: number;
  rmsDb: number;
  /** 0..1 perceptual loudness: half absolute level, half relative to recent peak. */
  loudness: number;
  /** 0..1 per band, relative to each band's own recent peak. */
  bands: BandEnergies;
  /** Fraction of total spectral power below 250 Hz (0..1). Not history-normalised. */
  lowShare: number;
  /** Fraction of total spectral power above 4 kHz (0..1). Not history-normalised. */
  highShare: number;
  /** SPECTRUM_BINS log-spaced bins from 30 Hz to ~16 kHz, 0..1. */
  spectrum: Float32Array;
  centroidHz: number;
  /** Spectral centroid on a log-frequency scale: 110 Hz -> 0, 6 kHz -> 1. */
  centroid: number;
  /** Spectral spread (bandwidth around the centroid, log-frequency), 0..1. */
  spread: number;
  /** Frequency below which 85% of the energy lies, log scale, 0..1. */
  rolloff: number;
  /** Spectral flatness: 0 = pure tone, 1 = noise. */
  flatness: number;
  /** Zero-crossing rate scaled to 0..1 (1 = white-noise-like). */
  zcr: number;
  /** Spectral flux relative to recent peak, 0..1. */
  flux: number;
  /** How far the current flux exceeds its recent local average, 0..1. */
  onsetStrength: number;
  /** True on the single frame an onset (note / hit) begins. */
  onset: boolean;
  /** Onset event confined to < 250 Hz (kick, bass note). */
  onsetLow: boolean;
  /** Onset event confined to > 4 kHz (hat, consonant, pick attack). */
  onsetHigh: boolean;
  /** Monotonic count of onsets so far. */
  onsetCount: number;
  /** Periodicity of the waveform (normalised autocorrelation peak), 0..1. */
  harmonicity: number;
  /** Estimated fundamental frequency in Hz, or 0 if not periodic. */
  pitchHz: number;
  /** Estimated tempo in BPM, or 0 while unknown. */
  tempoBpm: number;
  /** How regular the onset pattern is (0 = irregular, 1 = metronomic). */
  rhythmRegularity: number;
}

export function createFeatures(): AudioFeatures {
  return {
    time: 0,
    signal: 0,
    rms: 0,
    rmsDb: -120,
    loudness: 0,
    bands: { sub: 0, bass: 0, lowMid: 0, mid: 0, highMid: 0, treble: 0 },
    lowShare: 0,
    highShare: 0,
    spectrum: new Float32Array(SPECTRUM_BINS),
    centroidHz: 0,
    centroid: 0.3,
    spread: 0,
    rolloff: 0,
    flatness: 0,
    zcr: 0,
    flux: 0,
    onsetStrength: 0,
    onset: false,
    onsetLow: false,
    onsetHigh: false,
    onsetCount: 0,
    harmonicity: 0,
    pitchHz: 0,
    tempoBpm: 0,
    rhythmRegularity: 0,
  };
}

/**
 * Shared contracts. Soundgarden is four independent stages that talk only through plain data:
 *
 *   audio capture ─▶ dsp (AudioFeatures) ─▶ translation (MusicalInterpretation ─▶ VisualParameters) ─▶ render
 *
 * Nothing re-exported here depends on the DOM, Web Audio, React or Three.js.
 */
export type { AudioFeatures } from './dsp/types';
export type { EnvironmentId, Explanation, MusicalInterpretation, Overrides, PaletteColours, Rgb, VisualParameters, ScalarKey } from './translation/types';
export { CONTOUR_BINS, ENVIRONMENTS, NO_OVERRIDES } from './translation/types';

import type { VisualParameters } from './translation/types';

export type SourceKind = 'demo' | 'file' | 'mic' | 'tab' | 'system';

/** Draws VisualParameters. Implemented by SceneRenderer (Three.js, with a raw-WebGL2 fallback backend). */
export interface VisualRenderer {
  /** Which graphics backend is drawing. */
  readonly backendKind: 'three' | 'webgl2';
  /** A message when drawing has failed and cannot recover (null while healthy). */
  readonly error: string | null;
  mount(container: HTMLElement): void;
  resize(): void;
  render(params: Readonly<VisualParameters>, dt: number): void;
  /** 0.4 .. 1: adaptive resolution / particle budget. */
  setQuality(quality: number): void;
  dispose(): void;
}

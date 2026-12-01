import type { EnvironmentId, VisualParameters } from '../types';

/**
 * Renderer-agnostic scene description.
 *
 * Each environment is described as plain data (GLSL source, vertex attributes,
 * uniforms). A backend turns that into draw calls. There are two backends that
 * draw exactly the same data: Three.js (the app default) and a small raw
 * WebGL2 one (a fallback, and what lets the shaders be exercised without
 * Three.js). Shader sources omit the `#version` line; backends add it.
 */
export type UniformValue = number | number[] | Float32Array;

export interface Uniform {
  value: UniformValue;
}

export type Uniforms = Record<string, Uniform>;

export interface AttributeData {
  array: Float32Array;
  itemSize: number;
}

export interface MeshDescriptor {
  name: string;
  mode: 'triangles' | 'points';
  vertex: string;
  fragment: string;
  /** Must contain `position`. Shaders read it as generic per-vertex data, not as a model-space position. */
  attributes: Record<string, AttributeData>;
  index?: Uint16Array;
  /** Mutable: how many vertices (points) or indices (triangles) to draw this frame. */
  draw: { count: number };
  blending: 'none' | 'normal' | 'additive';
  /** Drawing order, ascending. */
  order: number;
  uniforms: Uniforms;
  /** Mutable: backends skip invisible meshes. */
  visible: boolean;
}

export interface Environment {
  id: EnvironmentId | 'atmosphere';
  meshes: MeshDescriptor[];
  /** Cross-fade weight 0..1 (also written to the `uWeight` uniform of its meshes). */
  setWeight(w: number): void;
  /** Per-frame work specific to this environment (draw counts, etc.). `quality` is 0.4..1; `clock` is the shared animation time. */
  update(p: Readonly<VisualParameters>, quality: number, clock: number): void;
}

/** What a backend must be able to do. */
export interface GLBackend {
  readonly kind: 'three' | 'webgl2';
  /** Set when the backend detected a problem it cannot recover from (for example a shader that failed to compile). */
  readonly error: string | null;
  setSize(width: number, height: number, pixelRatio: number): void;
  render(meshes: readonly MeshDescriptor[]): void;
  dispose(): void;
}

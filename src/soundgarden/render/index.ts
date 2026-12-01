import { createWebGL2Backend } from './backend/webgl2';
import { SceneRenderer } from './SceneRenderer';
import type { GLBackend } from './types';

export { SceneRenderer } from './SceneRenderer';
export type { GLBackend, MeshDescriptor, Environment } from './types';

export interface CreatedRenderer {
  renderer: SceneRenderer;
  /** Why Three.js was not used, when the WebGL2 fallback is drawing instead. */
  fallbackReason: string | null;
}

/** Builds a canvas + backend + renderer. Prefers Three.js; falls back to raw WebGL2 if it cannot start. */
export async function createRenderer(prefer: 'three' | 'webgl2' = 'three'): Promise<CreatedRenderer> {
  let fallbackReason: string | null = null;
  if (prefer === 'three') {
    const canvas = document.createElement('canvas');
    try {
      const { createThreeBackend } = await import('./backend/three');
      const backend: GLBackend = await createThreeBackend(canvas);
      return { renderer: new SceneRenderer(backend, canvas), fallbackReason };
    } catch (err) {
      fallbackReason = err instanceof Error ? err.message : String(err);
      console.warn('[soundgarden] Three.js unavailable, using the WebGL2 backend:', err);
    }
  }
  const canvas = document.createElement('canvas');
  const backend = createWebGL2Backend(canvas);
  return { renderer: new SceneRenderer(backend, canvas), fallbackReason };
}

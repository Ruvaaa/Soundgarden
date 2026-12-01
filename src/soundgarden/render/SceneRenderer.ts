import { clamp } from '../math';
import type { EnvironmentId, VisualParameters, VisualRenderer } from '../types';
import { createAtmosphere } from './environments/atmosphere';
import { createParticleGarden } from './environments/garden';
import { createRibbonBloom } from './environments/ribbon';
import { createGenerativeWaves } from './environments/waves';
import type { Environment, GLBackend, MeshDescriptor } from './types';
import { createCommonUniforms, writeUniforms } from './uniforms';

/**
 * Renders VisualParameters. It knows nothing about audio: it turns generated
 * parameters into uniforms, cross-fades the three environments by the weights the
 * translation engine chose, and hands the meshes to a backend (Three.js or WebGL2).
 */
export class SceneRenderer implements VisualRenderer {
  readonly backendKind: 'three' | 'webgl2';
  private readonly backend: GLBackend;
  private readonly canvas: HTMLCanvasElement;
  private readonly common = createCommonUniforms();
  private readonly environments: Record<EnvironmentId, Environment>;
  private readonly meshes: MeshDescriptor[];
  private quality = 1;
  /** Animation clock: advances by dt x the generated speed, so speed changes are always smooth. */
  private clock = 0;
  private cssWidth = 1;
  private cssHeight = 1;
  private pixelRatio = 1;
  private observer: ResizeObserver | null = null;
  private container: HTMLElement | null = null;
  private failure: string | null = null;

  constructor(backend: GLBackend, canvas: HTMLCanvasElement) {
    this.backend = backend;
    this.canvas = canvas;
    this.backendKind = backend.kind;
    const atmosphere = createAtmosphere(this.common);
    this.environments = {
      ribbons: createRibbonBloom(this.common),
      garden: createParticleGarden(this.common),
      waves: createGenerativeWaves(this.common),
    };
    this.meshes = [atmosphere, ...Object.values(this.environments)].flatMap((e) => e.meshes).sort((a, b) => a.order - b.order);
  }

  get error(): string | null {
    return this.failure ?? this.backend.error;
  }

  mount(container: HTMLElement): void {
    this.container = container;
    container.appendChild(this.canvas);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    this.resize();
  }

  resize(): void {
    const host = this.container ?? this.canvas.parentElement;
    if (!host) return;
    const rect = host.getBoundingClientRect();
    this.cssWidth = Math.max(1, Math.round(rect.width));
    this.cssHeight = Math.max(1, Math.round(rect.height));
    const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
    this.pixelRatio = Math.min(dpr, 2) * (0.55 + 0.45 * this.quality);
    this.backend.setSize(this.cssWidth, this.cssHeight, this.pixelRatio);
  }

  /** 0.4 .. 1: lowers render resolution and particle budgets when frames run long. */
  setQuality(quality: number): void {
    const q = clamp(quality, 0.4, 1);
    if (Math.abs(q - this.quality) < 0.02) return;
    this.quality = q;
    this.resize();
  }

  render(params: Readonly<VisualParameters>, dt: number): void {
    if (this.failure) return;
    try {
      this.clock += Math.min(dt, 0.1) * params.speed;
      const e = params.environment;
      this.environments.ribbons.setWeight(e.ribbons);
      this.environments.garden.setWeight(e.garden);
      this.environments.waves.setWeight(e.waves);
      writeUniforms(this.common, params, this.clock, Math.round(this.cssWidth * this.pixelRatio), Math.round(this.cssHeight * this.pixelRatio), this.pixelRatio);
      for (const env of Object.values(this.environments)) env.update(params, this.quality, this.clock);
      this.backend.render(this.meshes);
    } catch (err) {
      this.failure = err instanceof Error ? err.message : String(err);
      console.error('[soundgarden] rendering failed:', err);
    }
  }

  dispose(): void {
    this.observer?.disconnect();
    this.observer = null;
    this.backend.dispose();
    this.canvas.remove();
  }
}

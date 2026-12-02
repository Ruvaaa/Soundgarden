import { AudioEngine } from './audio';
import { createRenderer } from './render';
import { LineRenderer } from './render/LineRenderer';
import type { SceneRenderer } from './render';
import { LineModel } from './translation/lineModel';
import { TranslationEngine } from './translation/TranslationEngine';
import type { AudioFeatures, MusicalInterpretation, Overrides, VisualParameters } from './types';

/** What a per-frame listener receives. The objects are live and mutated in place: read, do not keep. */
export interface FrameInfo {
  features: Readonly<AudioFeatures>;
  interpretation: Readonly<MusicalInterpretation>;
  params: Readonly<VisualParameters>;
  dt: number;
}

export interface RendererInfo {
  kind: 'three' | 'webgl2' | 'canvas2d' | 'none';
  /** Why Three.js is not drawing, if it is not. */
  note: string;
  /** Drawing has failed and cannot recover. */
  error: string | null;
}

/** `line`: one formula-driven line in dark space (default). `gardens`: the three WebGL environments. */
export type Scene = 'line' | 'gardens';

const NO_RENDERER: RendererInfo = { kind: 'none', note: '', error: null };

/**
 * Wires the four independent stages together and drives the frame loop:
 *
 *   AudioEngine.tick  ->  TranslationEngine.update  ->  SceneRenderer.render
 *   (features)            (interpret + generate)        (Three.js / WebGL2)
 *
 * It is the only place that knows about all three. React components talk to it
 * but never run per-frame work themselves.
 */
export class SoundgardenRuntime {
  readonly audio = new AudioEngine();
  readonly translation = new TranslationEngine();
  /** The formula model behind the line scene. Always updated, so switching scenes never starts cold. */
  readonly line = new LineModel();
  private scene: Scene = 'line';
  private lineRenderer: LineRenderer | null = null;

  private renderer: SceneRenderer | null = null;
  private rendererInfo: RendererInfo = NO_RENDERER;
  private raf = 0;
  private last = 0;
  private running = false;
  private mountToken = 0;
  private quality = 1;
  private frameAvg = 1 / 60;
  private govTimer = 0;
  private govCooldown = 0;
  private fallbackBusy = false;
  private container: HTMLElement | null = null;
  private readonly frameListeners = new Set<(f: FrameInfo) => void>();
  private readonly infoListeners = new Set<() => void>();
  private readonly frame: FrameInfo;

  constructor() {
    const params = this.translation.update(this.audio.features, 0.016);
    this.frame = { features: this.audio.features, interpretation: this.translation.interpretation, params, dt: 0.016 };
  }

  getRendererInfo = (): RendererInfo => this.rendererInfo;

  subscribeRenderer = (fn: () => void): (() => void) => {
    this.infoListeners.add(fn);
    return () => this.infoListeners.delete(fn);
  };

  /** Calls `fn` once per animation frame (after the visuals are drawn). */
  onFrame(fn: (f: FrameInfo) => void): () => void {
    this.frameListeners.add(fn);
    return () => this.frameListeners.delete(fn);
  }

  setOverrides(patch: Partial<Overrides>): void {
    this.translation.setOverrides(patch);
    if (patch.sensitivity !== undefined) this.line.overrides.sensitivity = patch.sensitivity;
    if (patch.seed !== undefined) this.line.setSeed(patch.seed);
  }

  getScene = (): Scene => this.scene;

  /** Swaps the picture without touching audio. */
  async setScene(scene: Scene): Promise<void> {
    if (scene === this.scene) return;
    this.scene = scene;
    const container = this.container;
    if (container) {
      this.releaseRenderers();
      await this.mount(container);
    }
    this.notifyInfo();
  }

  private releaseRenderers(): void {
    this.renderer?.dispose();
    this.renderer = null;
    this.lineRenderer?.dispose();
    this.lineRenderer = null;
  }

  /** Attaches a canvas to `container` and starts the frame loop. Safe to call again after `unmount()`. */
  async mount(container: HTMLElement, prefer: 'three' | 'webgl2' = 'three'): Promise<void> {
    const token = ++this.mountToken;
    this.container = container;
    if (this.scene === 'line') {
      const lr = new LineRenderer();
      lr.mount(container);
      lr.setQuality(this.quality);
      this.lineRenderer = lr;
      this.rendererInfo = { kind: 'canvas2d', note: '', error: lr.error };
      this.notifyInfo();
      this.start();
      return;
    }
    try {
      const { renderer, fallbackReason } = await createRenderer(prefer);
      if (token !== this.mountToken) {
        renderer.dispose(); // unmounted (or remounted) while Three.js was loading
        return;
      }
      this.renderer = renderer;
      this.rendererInfo = { kind: renderer.backendKind, note: fallbackReason ? `Three.js unavailable (${fallbackReason}); using WebGL2.` : '', error: null };
      renderer.mount(container);
      renderer.setQuality(this.quality);
    } catch (err) {
      if (token !== this.mountToken) return;
      this.rendererInfo = { kind: 'none', note: '', error: err instanceof Error ? err.message : String(err) };
      console.error('[soundgarden] could not start rendering:', err);
    }
    this.notifyInfo();
    this.start();
  }

  /** Stops the loop, releases the renderer and ends any audio input. */
  unmount(): void {
    this.mountToken++;
    this.stop();
    this.releaseRenderers();
    this.rendererInfo = NO_RENDERER;
    this.container = null;
    void this.audio.setSource(null);
  }

  /** Full teardown, including the AudioContext. */
  async dispose(): Promise<void> {
    this.unmount();
    this.frameListeners.clear();
    await this.audio.dispose();
  }

  private notifyInfo(): void {
    this.infoListeners.forEach((fn) => fn());
  }

  private start(): void {
    if (this.running) return;
    this.running = true;
    this.last = 0;
    this.raf = requestAnimationFrame(this.loop);
  }

  private stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  private loop = (now: number): void => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 1 / 60;
    this.last = now;

    const features = this.audio.tick(now);
    const params = this.translation.update(features, dt);
    this.line.update(features, this.translation.interpretation, dt);
    if (this.scene === 'line') this.lineRenderer?.draw(this.line);
    else this.renderer?.render(params, dt);

    const f = this.frame;
    f.features = features;
    f.params = params;
    f.interpretation = this.translation.interpretation;
    f.dt = dt;
    this.frameListeners.forEach((fn) => fn(f));

    this.checkRenderer();
    this.govern(dt);
  };

  /** Adaptive quality: lower render resolution and particle budgets if frames run long, recover when there is headroom. */
  private govern(dt: number): void {
    this.frameAvg += (dt - this.frameAvg) * 0.05;
    this.govTimer += dt;
    this.govCooldown = Math.max(0, this.govCooldown - dt);
    if (this.govTimer < 1) return;
    this.govTimer = 0;
    let q = this.quality;
    if (this.frameAvg > 0.026 && q > 0.45) {
      q = Math.max(0.45, q - 0.12);
      this.govCooldown = 4;
    } else if (this.frameAvg < 0.0185 && q < 1 && this.govCooldown === 0) {
      q = Math.min(1, q + 0.06);
    }
    if (q !== this.quality) {
      this.quality = q;
      this.renderer?.setQuality(q);
      this.lineRenderer?.setQuality(q);
    }
  }

  /** If Three.js could not draw (shader error), switch to the WebGL2 backend once; surface any unrecoverable failure. */
  private checkRenderer(): void {
    const r = this.renderer;
    if (!r || !r.error || this.fallbackBusy) return;
    const reason = r.error;
    if (r.backendKind === 'three' && this.container) {
      this.fallbackBusy = true;
      const container = this.container;
      const token = ++this.mountToken;
      console.warn('[soundgarden] Three.js failed, switching to WebGL2:', reason);
      r.dispose();
      this.renderer = null;
      void createRenderer('webgl2')
        .then(({ renderer }) => {
          if (token !== this.mountToken) {
            renderer.dispose();
            return;
          }
          this.renderer = renderer;
          this.rendererInfo = { kind: 'webgl2', note: `Three.js failed (${reason}); using WebGL2.`, error: null };
          renderer.mount(container);
          renderer.setQuality(this.quality);
        })
        .catch((err: unknown) => {
          this.rendererInfo = { kind: 'none', note: '', error: err instanceof Error ? err.message : String(err) };
        })
        .finally(() => {
          this.fallbackBusy = false;
          this.notifyInfo();
        });
    } else if (this.rendererInfo.error !== reason) {
      this.rendererInfo = { ...this.rendererInfo, error: reason };
      this.notifyInfo();
    }
  }
}

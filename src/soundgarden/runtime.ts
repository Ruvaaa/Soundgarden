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
  /**
   * The line: the origin of everything. In silence it is the whole picture. As the music develops, `line.emergence` rises
   * and the world (Ribbon Bloom / Particle Garden / Generative Waves) grows out of it, layered on top.
   */
  readonly line = new LineModel();
  private lineRenderer: LineRenderer | null = null;
  private lineHost: HTMLElement | null = null;
  private worldHost: HTMLElement | null = null;
  /** Scratch copy of the generated parameters, scaled by emergence before the world draws them (no per-frame allocation). */
  private worldParams: VisualParameters | null = null;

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

  private releaseRenderers(): void {
    this.renderer?.dispose();
    this.renderer = null;
    this.lineRenderer?.dispose();
    this.lineRenderer = null;
    this.lineHost?.remove();
    this.worldHost?.remove();
    this.lineHost = null;
    this.worldHost = null;
  }

  /** Attaches the layers to `container` and starts the frame loop. Safe to call again after `unmount()`. */
  async mount(container: HTMLElement, prefer: 'three' | 'webgl2' = 'three'): Promise<void> {
    const token = ++this.mountToken;
    const layer = (blend: boolean): HTMLElement => {
      const el = document.createElement('div');
      el.style.cssText = 'position:absolute;inset:0;' + (blend ? 'pointer-events:none;mix-blend-mode:screen;opacity:0;' : '');
      container.appendChild(el);
      return el;
    };
    // layer 1: the line and its dark space (always drawn). layer 2: the world, faded in by emergence.
    this.lineHost = layer(false);
    this.worldHost = layer(true);
    const lr = new LineRenderer();
    lr.mount(this.lineHost);
    lr.setQuality(this.quality);
    this.lineRenderer = lr;
    this.start();
    try {
      const { renderer, fallbackReason } = await createRenderer(prefer);
      if (token !== this.mountToken || !this.worldHost) {
        renderer.dispose(); // unmounted (or remounted) while Three.js was loading
        return;
      }
      this.renderer = renderer;
      this.rendererInfo = { kind: renderer.backendKind, note: fallbackReason ? `Three.js unavailable (${fallbackReason}); using WebGL2.` : '', error: null };
      renderer.mount(this.worldHost);
      renderer.setQuality(this.quality);
    } catch (err) {
      if (token !== this.mountToken) return;
      // the line still works without WebGL; only the world is unavailable
      this.rendererInfo = { kind: 'none', note: '', error: err instanceof Error ? err.message : String(err) };
      console.error('[soundgarden] could not start the world renderer:', err);
    }
    this.notifyInfo();
  }

  /** Stops the loop, releases the renderer and ends any audio input. */
  unmount(): void {
    this.mountToken++;
    this.stop();
    this.releaseRenderers();
    this.rendererInfo = NO_RENDERER;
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
    this.line.harmonise(params.colour.accent, params.colour.stops[4]);
    this.lineRenderer?.draw(this.line);
    this.drawWorld(params, dt);

    const f = this.frame;
    f.features = features;
    f.params = params;
    f.interpretation = this.translation.interpretation;
    f.dt = dt;
    this.frameListeners.forEach((fn) => fn(f));

    this.checkRenderer();
    this.govern(dt);
  };

  /** The world grows out of the line: its opacity and intensity follow `line.emergence`; at 0 it is not drawn at all. */
  private drawWorld(params: Readonly<VisualParameters>, dt: number): void {
    const host = this.worldHost;
    const r = this.renderer;
    if (!host || !r) return;
    const em = this.line.emergence;
    host.style.opacity = em < 0.004 ? '0' : String(Math.min(1, em * 1.15));
    if (em < 0.004) return;
    const w = (this.worldParams ??= { ...(params as VisualParameters) });
    Object.assign(w, params);
    w.intensity *= (0.3 + 0.7 * em) * 0.55;
    w.density *= em;
    w.particleEnergy *= em;
    w.complexity *= Math.pow(em, 0.7);
    w.layering *= em;
    w.glow *= em * 0.6;
    r.render(w, dt);
  }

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
    if (r.backendKind === 'three' && this.worldHost) {
      this.fallbackBusy = true;
      const container = this.worldHost;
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

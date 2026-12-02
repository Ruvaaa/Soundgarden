import type { LineModel } from '../translation/lineModel';
import type { Rgb } from '../types';

const css = (c: Rgb, a = 1): string => `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${a})`;

/**
 * Draws the LineModel: a coloured dark space and one horizontal line. Canvas 2D, so it needs no WebGL or Three.js.
 * It only reads the model (height function + style); it knows nothing about audio.
 */
export class LineRenderer {
  readonly backendKind = 'canvas2d' as const;
  error: string | null = null;
  private canvas = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D | null = null;
  private observer: ResizeObserver | null = null;
  private container: HTMLElement | null = null;
  private w = 1;
  private h = 1;
  private dpr = 1;
  private quality = 1;

  mount(container: HTMLElement): void {
    this.container = container;
    this.ctx = this.canvas.getContext('2d', { alpha: false });
    if (!this.ctx) this.error = 'Canvas 2D is not available in this browser.';
    this.canvas.style.cssText = 'display:block;width:100%;height:100%';
    container.appendChild(this.canvas);
    this.resize();
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
  }

  resize(): void {
    if (!this.container) return;
    const r = this.container.getBoundingClientRect();
    this.w = Math.max(1, Math.round(r.width));
    this.h = Math.max(1, Math.round(r.height));
    this.dpr = Math.min(2, window.devicePixelRatio || 1) * (0.6 + 0.4 * this.quality);
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
  }

  setQuality(q: number): void {
    this.quality = q;
    this.resize();
  }

  draw(model: LineModel): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const { w, h } = this;
    const s = model.style;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';

    // space: colour across (the spread of the spectrum), fading to black above and below the line
    const across = ctx.createLinearGradient(0, 0, w, 0);
    across.addColorStop(0, css(s.bgLeft));
    across.addColorStop(0.5, css(s.bgMid));
    across.addColorStop(1, css(s.bgRight));
    ctx.fillStyle = across;
    ctx.fillRect(0, 0, w, h);
    const cy = h * (0.5 + s.centreY * 0.5);
    const down = ctx.createLinearGradient(0, 0, 0, h);
    const mid = Math.min(0.95, Math.max(0.05, cy / h));
    down.addColorStop(0, css(s.bgEdge, 1));
    down.addColorStop(Math.max(0.01, mid - 0.42), css(s.bgEdge, 0.9));
    down.addColorStop(mid, css(s.bgEdge, 0));
    down.addColorStop(Math.min(0.99, mid + 0.42), css(s.bgEdge, 0.9));
    down.addColorStop(1, css(s.bgEdge, 1));
    ctx.fillStyle = down;
    ctx.fillRect(0, 0, w, h);

    // the line
    const step = this.quality > 0.7 ? 2 : 4;
    const n = Math.max(8, Math.ceil(w / step));
    const half = h * 0.42;
    const path = new Path2D();
    for (let k = 0; k <= n; k++) {
      const u = k / n;
      const y = cy - model.sample(u) * half;
      if (k === 0) path.moveTo(0, y);
      else path.lineTo(u * w, y);
    }
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = css(s.glow, 0.1);
    ctx.lineWidth = s.lineWidth + s.glowRadius * 1.1;
    ctx.stroke(path);
    ctx.strokeStyle = css(s.glow, 0.22);
    ctx.lineWidth = s.lineWidth + s.glowRadius * 0.4;
    ctx.stroke(path);
    ctx.strokeStyle = css(s.line, 0.55);
    ctx.lineWidth = s.lineWidth * 2;
    ctx.stroke(path);
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = css(s.line, 1);
    ctx.lineWidth = s.lineWidth;
    ctx.stroke(path);
  }

  dispose(): void {
    this.observer?.disconnect();
    this.observer = null;
    this.canvas.remove();
    this.ctx = null;
    this.container = null;
  }
}

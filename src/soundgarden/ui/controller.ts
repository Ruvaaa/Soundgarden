import type { SoundgardenRuntime } from '../runtime';
import type { EnvironmentId, Overrides, SourceKind } from '../types';
import { NO_OVERRIDES } from '../types';
import { rgbCss } from './format';
import { UiStore } from './store';
import type { Mode } from './store';

/** Keys 1-4. `null` = the engine chooses (autonomous). */
const ENVIRONMENT_ORDER: ReadonlyArray<EnvironmentId | null> = [null, 'ribbons', 'garden', 'waves'];

/**
 * Interaction logic, kept out of the React components: which source is selected,
 * mode changes, fullscreen, keyboard shortcuts, drag and drop, creative overrides.
 * Components read `store` and call these methods; none of this runs per frame.
 */
export class Controller {
  readonly runtime: SoundgardenRuntime;
  readonly store = new UiStore();
  private toastTimer = 0;
  private hudTimer = 0;
  private hudHover = false;
  private toastSeq = 0;
  private lastReported: unknown = null;

  constructor(runtime: SoundgardenRuntime) {
    this.runtime = runtime;
  }

  // ---------------------------------------------------------------- lifecycle

  /** Wires global listeners (keyboard, fullscreen, drag and drop, error toasts). Returns the cleanup. */
  attach(root: HTMLElement): () => void {
    const offs: Array<() => void> = [];
    const on = <K extends keyof WindowEventMap>(target: Window, type: K, fn: (e: WindowEventMap[K]) => void, opts?: AddEventListenerOptions): void => {
      target.addEventListener(type, fn, opts);
      offs.push(() => target.removeEventListener(type, fn, opts));
    };

    // Errors and interrupted inputs are announced once each.
    offs.push(
      this.runtime.audio.subscribe(() => {
        const s = this.runtime.audio.getStatus();
        if ((s.phase === 'error' || s.phase === 'ended') && s !== this.lastReported) {
          this.lastReported = s;
          if (s.detail) this.toast(s.detail);
        }
      }),
    );

    for (const type of ['pointermove', 'pointerdown', 'touchstart'] as const) {
      on(window, type, () => this.pokeHud(), { passive: true });
    }
    on(window, 'keydown', (e) => this.onKey(e));

    const onFullscreen = (): void => {
      if (!document.fullscreenElement && this.store.getState().mode === 'immersive') this.exitImmersive(true);
    };
    document.addEventListener('fullscreenchange', onFullscreen);
    offs.push(() => document.removeEventListener('fullscreenchange', onFullscreen));

    // Drag an audio file anywhere onto the page.
    let depth = 0;
    const hasFiles = (e: DragEvent): boolean => Array.from(e.dataTransfer?.types ?? []).includes('Files');
    on(window, 'dragenter', (e) => {
      if (!hasFiles(e)) return;
      depth++;
      this.store.set({ dropping: true });
    });
    on(window, 'dragleave', (e) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) this.store.set({ dropping: false });
    });
    on(window, 'dragover', (e) => {
      if (hasFiles(e)) e.preventDefault();
    });
    on(window, 'drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      this.store.set({ dropping: false });
      const file = e.dataTransfer?.files?.[0];
      if (file) void this.loadFile(file);
    });

    // The accent colour of the interface follows the colour the engine generates (a few times a second).
    let lastAccent = 0;
    offs.push(
      this.runtime.onFrame((f) => {
        const now = performance.now();
        if (now - lastAccent < 250) return;
        lastAccent = now;
        const line = this.store.getState().scene === 'line';
        root.style.setProperty('--sg-accent', rgbCss(line ? this.runtime.line.style.glow : f.params.colour.accent));
        root.style.setProperty('--sg-accent-soft', rgbCss(line ? this.runtime.line.style.glow : f.params.colour.stops[2], 0.35));
      }),
    );

    return () => offs.forEach((off) => off());
  }

  dispose(): void {
    clearTimeout(this.toastTimer);
    clearTimeout(this.hudTimer);
  }

  // ------------------------------------------------------------------- sound

  toast(text: string, ms = 6500): void {
    if (!text) return;
    const id = ++this.toastSeq;
    this.store.set({ toast: { id, text } });
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      if (this.store.getState().toast?.id === id) this.store.set({ toast: null });
    }, ms);
  }

  /** Picks a source in the selector. Only the demo starts by itself: microphone, tab and system audio need an explicit click (and a permission prompt). */
  async selectSource(kind: SourceKind): Promise<void> {
    const support = this.runtime.audio.support[kind];
    if (!support.ok) {
      this.toast(support.reason ?? 'That input is not available here.');
      return;
    }
    const already = this.store.getState().selected === kind;
    this.store.set({ selected: kind });
    if (already && this.runtime.audio.sourceId === kind) return;
    // Only the selected source may drive the visuals: anything else stops now.
    await this.runtime.audio.setSource(kind === 'demo' ? 'demo' : null);
  }

  startSource(kind: SourceKind): Promise<boolean> {
    return this.runtime.audio.setSource(kind);
  }

  stopSource(): Promise<boolean> {
    return this.runtime.audio.setSource(null);
  }

  async loadFile(file: File): Promise<void> {
    this.store.set({ selected: 'file' });
    if (this.store.getState().mode === 'hero') this.setMode('playground');
    await this.runtime.audio.setSource('file', file);
  }

  togglePlay(): void {
    const t = this.runtime.audio.transport;
    if (!t) return;
    const work = t.playing ? Promise.resolve(t.pause()) : t.play();
    work.catch((err: unknown) => {
      const name = err instanceof Error ? err.name : '';
      this.toast(name === 'NotAllowedError' ? 'The browser needs a click before it will play sound.' : 'Could not start playback.');
    });
    void this.runtime.audio.resume();
  }

  seek(fraction: number): void {
    const t = this.runtime.audio.transport;
    if (t?.seek && t.duration > 0) t.seek(Math.max(0, Math.min(1, fraction)) * t.duration);
  }

  setVolume(v: number): void {
    this.runtime.audio.setVolume(v);
  }

  // ------------------------------------------------------------------- modes

  setMode(mode: Mode): void {
    this.store.set({ mode, hudVisible: false });
    if (mode === 'immersive') this.pokeHud(3500);
    else clearTimeout(this.hudTimer);
  }

  private ensureSomeSound(): void {
    const s = this.store.getState();
    if (!s.selected && !this.runtime.audio.sourceId && this.runtime.audio.getStatus().phase !== 'starting') {
      void this.selectSource('demo');
    }
  }

  async enterImmersive(): Promise<void> {
    this.ensureSomeSound();
    this.setMode('immersive');
    try {
      await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
    } catch {
      /* fullscreen refused (iOS, embedded frames): stay immersive in the page */
    }
  }

  exitImmersive(fromFullscreenEvent = false): void {
    if (this.store.getState().mode !== 'immersive') return;
    this.setMode('playground');
    if (!fromFullscreenEvent && document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  }

  enterPlayground(): void {
    this.ensureSomeSound();
    this.setMode('playground');
  }

  togglePanel(force?: boolean): void {
    const hide = typeof force === 'boolean' ? force : !this.store.getState().panelHidden;
    this.store.set({ panelHidden: hide });
  }

  pokeHud(ms = 2800): void {
    if (this.store.getState().mode !== 'immersive') return;
    this.store.set({ hudVisible: true });
    clearTimeout(this.hudTimer);
    this.hudTimer = window.setTimeout(() => {
      if (!this.hudHover) this.store.set({ hudVisible: false });
    }, ms);
  }

  setHudHover(hover: boolean): void {
    this.hudHover = hover;
    this.pokeHud(hover ? 60000 : 2800);
  }

  // --------------------------------------------------------------- overrides

  setOverrides(patch: Partial<Overrides>): void {
    this.runtime.setOverrides(patch);
    this.store.set({ overrides: { ...this.store.getState().overrides, ...patch } });
  }

  /** Back to fully autonomous: every creative nudge returns to neutral (the composition seed is kept). */
  resetOverrides(): void {
    const seed = this.store.getState().overrides.seed;
    this.setOverrides({ ...NO_OVERRIDES, seed });
  }

  rerollComposition(): void {
    this.setOverrides({ seed: Math.floor(Math.random() * 1_000_000) + 1 });
  }

  setScene(scene: 'line' | 'gardens'): void {
    if (this.store.getState().scene === scene) return;
    this.store.set({ scene });
    void this.runtime.setScene(scene);
  }

  /** `null` returns control to the autonomous environment director. */
  setEnvironment(env: EnvironmentId | null): void {
    this.setOverrides({ environment: env });
  }

  // ---------------------------------------------------------------- keyboard

  private onKey(e: KeyboardEvent): void {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const state = this.store.getState();
    if (state.mode === 'immersive') this.pokeHud();
    if (e.key === 'Escape' && state.mode === 'immersive') {
      this.exitImmersive();
      return;
    }
    const target = e.target as HTMLElement | null;
    const tag = target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const k = e.key.toLowerCase();
    if (k === 'i') {
      if (state.mode === 'immersive') this.exitImmersive();
      else void this.enterImmersive();
    } else if (k === 'h' && state.mode === 'playground') {
      this.togglePanel();
    } else if (k >= '1' && k <= '4' && state.mode !== 'hero') {
      const env = ENVIRONMENT_ORDER[Number(k) - 1];
      if (env !== undefined) this.setEnvironment(env);
    } else if (k === ' ' && tag !== 'BUTTON' && this.runtime.audio.transport) {
      e.preventDefault();
      this.togglePlay();
    }
  }
}

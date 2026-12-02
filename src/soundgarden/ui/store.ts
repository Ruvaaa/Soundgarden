import type { Overrides, SourceKind } from '../types';
import { NO_OVERRIDES } from '../types';

/** studio: the main view. playground: studio with the creative drawer open. immersive: full screen, minimal UI. */
export type Mode = 'studio' | 'playground' | 'immersive';

export interface ToastMessage {
  id: number;
  text: string;
}

/** Coarse interface state. Per-frame values never live here (they would re-render React 60 times a second). */
export interface UiState {
  mode: Mode;
  /** The source the person picked in the selector (it is only live once started). */
  selected: SourceKind | null;
  panelHidden: boolean;
  hudVisible: boolean;
  dropping: boolean;
  toast: ToastMessage | null;
  /** Mirror of the translation engine's creative overrides (the engine has no subscription of its own). */
  overrides: Overrides;
}

/** Minimal external store for useSyncExternalStore: state objects are replaced, never mutated. */
export class UiStore {
  private state: UiState = {
    mode: 'studio',
    selected: null,
    panelHidden: false,
    hudVisible: false,
    dropping: false,
    toast: null,
    overrides: { ...NO_OVERRIDES },
  };
  private readonly listeners = new Set<() => void>();

  getState = (): UiState => this.state;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  set(patch: Partial<UiState>): void {
    let changed = false;
    for (const key of Object.keys(patch) as Array<keyof UiState>) {
      if (this.state[key] !== patch[key]) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((fn) => fn());
  }
}

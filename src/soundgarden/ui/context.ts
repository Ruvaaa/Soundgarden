import { createContext, useContext, useSyncExternalStore } from 'react';
import type { EngineStatus } from '../audio';
import type { RendererInfo, SoundgardenRuntime } from '../runtime';
import type { Controller } from './controller';
import type { UiState } from './store';

export interface SoundgardenContextValue {
  runtime: SoundgardenRuntime;
  controller: Controller;
}

export const SoundgardenContext = createContext<SoundgardenContextValue | null>(null);

export function useSoundgarden(): SoundgardenContextValue {
  const value = useContext(SoundgardenContext);
  if (!value) throw new Error('useSoundgarden must be used inside <Soundgarden>.');
  return value;
}

/** Coarse interface state (mode, selection, overrides, toast). */
export function useUi(): UiState {
  const { controller } = useSoundgarden();
  return useSyncExternalStore(controller.store.subscribe, controller.store.getState);
}

/** Audio input status. A new object is published on every change. */
export function useEngineStatus(): EngineStatus {
  const { runtime } = useSoundgarden();
  return useSyncExternalStore(runtime.audio.subscribe, runtime.audio.getStatus);
}

/** 'suspended' until the browser lets audio start (needs a click). */
export function useAudioContextState(): AudioContextState | 'none' {
  const { runtime } = useSoundgarden();
  return useSyncExternalStore(runtime.audio.subscribe, () => runtime.audio.contextState);
}

export function useRendererInfo(): RendererInfo {
  const { runtime } = useSoundgarden();
  return useSyncExternalStore(runtime.subscribeRenderer, runtime.getRendererInfo);
}

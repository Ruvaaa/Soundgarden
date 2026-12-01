import type { SourceKind } from '../types';

export interface SourceStart {
  /** The node the engine analyses. */
  node: AudioNode;
  /** True if the engine should also route it to the speakers. Live captures never are (no feedback, no doubled sound). */
  monitor: boolean;
}

export interface Transport {
  readonly kind: 'file' | 'demo';
  readonly playing: boolean;
  readonly currentTime: number;
  readonly duration: number;
  play(): Promise<void>;
  pause(): void;
  seek?(seconds: number): void;
}

export interface SourceInfo {
  name?: string;
  size?: number;
  device?: string;
  bpm?: number;
  /** What the browser reports was shared (tab / window / screen). */
  sharing?: string;
  surface?: string;
  warning?: string;
}

/**
 * One audio input. A source produces a single AudioNode for analysis and owns
 * every resource behind it (media tracks, elements, object URLs, oscillators).
 * `stop()` must release all of them.
 */
export abstract class AudioSource {
  readonly id: SourceKind;
  readonly label: string;
  info: SourceInfo = {};
  transport: Transport | null = null;
  /** The browser refused to start playback without a click; the user can press play. */
  autoplayBlocked = false;
  protected stopped = false;
  private readonly endedHandlers = new Set<(reason: string) => void>();
  private readonly transportHandlers = new Set<() => void>();

  constructor(id: SourceKind, label: string) {
    this.id = id;
    this.label = label;
  }

  abstract start(): Promise<SourceStart>;

  stop(): void {
    this.stopped = true;
  }

  onEnded(fn: (reason: string) => void): () => void {
    this.endedHandlers.add(fn);
    return () => this.endedHandlers.delete(fn);
  }

  onTransport(fn: () => void): () => void {
    this.transportHandlers.add(fn);
    return () => this.transportHandlers.delete(fn);
  }

  /** Called when the browser or user ends the input (device unplugged, "Stop sharing"). */
  protected interrupted(reason: string): void {
    if (this.stopped) return;
    this.endedHandlers.forEach((fn) => fn(reason));
  }

  protected emitTransport(): void {
    this.transportHandlers.forEach((fn) => fn());
  }
}

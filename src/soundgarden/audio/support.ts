import type { SourceKind } from '../types';

export interface Support {
  ok: boolean;
  reason?: string;
  caveat?: string;
}

export type SupportMap = Record<SourceKind, Support>;

/**
 * Feature detection only. Whether a given OS/browser will actually deliver tab
 * or system audio can't be known until the user picks a source, so the UI
 * reports what the browser really returned rather than promising it up front.
 */
export function detectSupport(): SupportMap {
  const md = typeof navigator === 'undefined' ? undefined : navigator.mediaDevices;
  const secure = typeof window !== 'undefined' && window.isSecureContext;
  const needSecure = 'Needs a secure page (https or localhost).';
  const mic: Support = md?.getUserMedia && secure ? { ok: true } : { ok: false, reason: secure ? 'This browser does not expose microphone input.' : needSecure };
  const tab: Support = md?.getDisplayMedia && secure ? { ok: true } : { ok: false, reason: secure ? 'This browser cannot share a tab’s audio.' : needSecure };
  const system: Support =
    md?.getDisplayMedia && secure
      ? { ok: true, caveat: 'Support varies by browser and operating system.' }
      : { ok: false, reason: secure ? 'This browser cannot share system audio.' : needSecure };
  return { demo: { ok: true }, file: { ok: true }, mic, tab, system };
}

export function webAudioAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as { webkitAudioContext?: unknown };
  return typeof window.AudioContext !== 'undefined' || typeof w.webkitAudioContext !== 'undefined';
}

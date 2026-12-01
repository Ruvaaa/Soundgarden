import { AudioInputError } from '../errors';
import { AudioSource } from '../AudioSource';
import type { SourceStart } from '../AudioSource';

/**
 * Microphone input.
 *
 * The stream is analysed only. It is never connected to the speakers (that is
 * what would cause a feedback loop) and never recorded or sent anywhere.
 * Echo cancellation, noise suppression and auto-gain are off so the analysis
 * hears the real signal, for example music playing in the room.
 */
export class MicSource extends AudioSource {
  private readonly ctx: AudioContext;
  private stream: MediaStream | null = null;
  private node: MediaStreamAudioSourceNode | null = null;

  constructor(ctx: AudioContext) {
    super('mic', 'Microphone');
    this.ctx = ctx;
  }

  async start(): Promise<SourceStart> {
    const md = navigator.mediaDevices;
    if (!md?.getUserMedia) throw new AudioInputError('unsupported', 'This browser does not expose microphone input.');
    const stream = await md.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: false });
    const track = stream.getAudioTracks()[0];
    if (!track) {
      stream.getTracks().forEach((t) => t.stop());
      throw new AudioInputError('no-device', 'No audio track was provided by the microphone.');
    }
    this.stream = stream;
    track.addEventListener('ended', () => this.interrupted('The microphone was disconnected or its access was revoked.'));
    this.node = this.ctx.createMediaStreamSource(stream);
    this.info = { device: track.label || 'Default microphone' };
    return { node: this.node, monitor: false };
  }

  override stop(): void {
    super.stop();
    try {
      this.node?.disconnect();
    } catch {
      /* already disconnected */
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.node = null;
  }

  /** Test hook: the live stream (so tests can verify every track ends). */
  get mediaStream(): MediaStream | null {
    return this.stream;
  }
}

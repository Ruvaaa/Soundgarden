import { AudioInputError } from '../errors';
import { AudioSource } from '../AudioSource';
import type { SourceStart, Transport } from '../AudioSource';

const AUDIO_EXT = /\.(mp3|wav|wave|ogg|oga|opus|m4a|aac|flac|webm|weba|mp4)$/i;

/** Plays a user-selected file and exposes it for analysis. The file never leaves the device. */
export class FileSource extends AudioSource {
  private readonly ctx: AudioContext;
  private readonly file: File;
  private el: HTMLAudioElement | null = null;
  private url: string | null = null;
  private node: MediaElementAudioSourceNode | null = null;

  constructor(ctx: AudioContext, file: File) {
    super('file', file.name || 'Audio file');
    this.ctx = ctx;
    this.file = file;
  }

  async start(): Promise<SourceStart> {
    const file = this.file;
    const okType = file.type.startsWith('audio/') || file.type === 'video/mp4' || file.type === 'video/webm' || AUDIO_EXT.test(file.name);
    if (!okType) throw new AudioInputError('bad-type', `“${file.name}” doesn’t look like an audio file.`);

    this.url = URL.createObjectURL(file);
    const el = new Audio();
    this.el = el;
    el.preload = 'auto';
    el.src = this.url;

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new AudioInputError('timeout', 'The file took too long to load.')), 20000);
      el.addEventListener('loadedmetadata', () => (clearTimeout(timer), resolve()), { once: true });
      el.addEventListener(
        'error',
        () => {
          clearTimeout(timer);
          reject(new AudioInputError('decode', `This browser can’t play “${file.name}”. Its format may not be supported (try MP3, WAV, OGG or M4A).`));
        },
        { once: true },
      );
    });

    // A MediaElementSource can only be created once per element; a fresh element is made per file.
    this.node = this.ctx.createMediaElementSource(el);
    for (const ev of ['play', 'pause', 'ended', 'durationchange', 'seeked']) el.addEventListener(ev, () => this.emitTransport());

    const transport: Transport = {
      kind: 'file',
      get playing() {
        return !el.paused && !el.ended;
      },
      get currentTime() {
        return el.currentTime;
      },
      get duration() {
        return Number.isFinite(el.duration) ? el.duration : 0;
      },
      play: async () => {
        if (el.ended) el.currentTime = 0;
        await el.play();
      },
      pause: () => el.pause(),
      seek: (t) => {
        el.currentTime = Math.max(0, Math.min(t, el.duration || t));
      },
    };
    this.transport = transport;
    this.info = { name: file.name, size: file.size };

    try {
      await el.play();
    } catch (err) {
      if (err instanceof Error && err.name === 'NotAllowedError') this.autoplayBlocked = true; // user can press play
      else throw err;
    }
    return { node: this.node, monitor: true };
  }

  override stop(): void {
    super.stop();
    const el = this.el;
    if (el) {
      el.pause();
      el.removeAttribute('src');
      el.load(); // releases the decoder
    }
    try {
      this.node?.disconnect();
    } catch {
      /* already disconnected */
    }
    if (this.url) URL.revokeObjectURL(this.url);
    this.el = null;
    this.url = null;
    this.node = null;
  }
}

import { AudioInputError } from '../errors';
import { AudioSource } from '../AudioSource';
import type { SourceStart } from '../AudioSource';

const SURFACE_NAME: Record<string, string> = { browser: 'a browser tab', window: 'a window', monitor: 'the entire screen' };

/**
 * Browser tab audio and system audio, both through getDisplayMedia().
 *
 * The browser decides what is offered; we never bypass its picker. After the
 * user chooses, we report what was really shared (displaySurface) and fail
 * clearly if no audio track came back, rather than assuming success.
 *
 * Typical behaviour (varies by browser and OS version): Chromium desktop offers
 * tab audio via "Also share tab audio"; Chromium on Windows / ChromeOS can offer
 * system audio when sharing the entire screen; macOS and Linux usually offer tab
 * audio only; Firefox and Safari offer no audio capture.
 */
export class DisplaySource extends AudioSource {
  private readonly ctx: AudioContext;
  private readonly tab: boolean;
  private stream: MediaStream | null = null;
  private node: MediaStreamAudioSourceNode | null = null;

  constructor(ctx: AudioContext, kind: 'tab' | 'system') {
    super(kind, kind === 'tab' ? 'Browser tab audio' : 'System audio');
    this.ctx = ctx;
    this.tab = kind === 'tab';
  }

  async start(): Promise<SourceStart> {
    const md = navigator.mediaDevices;
    if (!md?.getDisplayMedia) throw new AudioInputError('unsupported', 'This browser cannot capture tab or system audio.');
    const tab = this.tab;

    // Members a browser doesn't implement are ignored.
    const options = {
      video: { displaySurface: tab ? 'browser' : 'monitor' },
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      systemAudio: tab ? 'exclude' : 'include',
      selfBrowserSurface: 'exclude',
      surfaceSwitching: 'include',
      preferCurrentTab: false,
    } as unknown as DisplayMediaStreamOptions;
    const stream = await md.getDisplayMedia(options);

    const audioTracks = stream.getAudioTracks();
    const videoTracks = stream.getVideoTracks();
    if (!audioTracks.length) {
      stream.getTracks().forEach((t) => t.stop());
      throw new AudioInputError(
        'no-audio',
        tab
          ? 'The tab was shared without audio. Choose a tab again and tick “Also share tab audio” in the browser dialog.'
          : 'No system audio was shared. Choose “Entire screen” and tick “Also share system audio”. Browsers on macOS and Linux often can’t offer this; tab audio may work instead.',
      );
    }

    const surface = (videoTracks[0]?.getSettings() as { displaySurface?: string } | undefined)?.displaySurface;
    this.stream = stream;
    // Only the audio is analysed. Keep the video track (ending it can end the share) but switch it off.
    videoTracks.forEach((t) => {
      t.enabled = false;
    });
    stream.getTracks().forEach((t) => t.addEventListener('ended', () => this.interrupted('Sharing was stopped.'), { once: true }));
    this.node = this.ctx.createMediaStreamSource(new MediaStream(audioTracks));

    let warning = '';
    if (!tab && surface && surface !== 'monitor') {
      warning = `You shared ${SURFACE_NAME[surface] ?? 'something else'} rather than the entire screen, so only that source’s audio is captured.`;
    } else if (tab && surface === 'monitor') {
      warning = 'You shared the entire screen, so this is system audio rather than a single tab.';
    }
    this.info = { surface: surface ?? 'unknown', sharing: (surface && SURFACE_NAME[surface]) || 'a source', warning };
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

  get mediaStream(): MediaStream | null {
    return this.stream;
  }
}

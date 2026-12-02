import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, CSSProperties, DragEvent, ReactNode } from 'react';
import { useEngineStatus, useSoundgarden, useUi } from './context';
import { fmtTime, rangeFill } from './format';
import { Icon } from './icons';
import { Range } from './Range';

const FILE_ACCEPT = 'audio/*,.mp3,.wav,.ogg,.oga,.opus,.m4a,.aac,.flac,.webm';

/** Instructions and controls for whichever source is selected. */
export function SourceCard() {
  const { controller } = useSoundgarden();
  const { selected } = useUi();
  const status = useEngineStatus();
  const fileInput = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  const live = status.source === selected && (status.phase === 'live' || status.phase === 'paused');
  const busy = status.phase === 'starting';

  const action = (label: string, onClick: () => void, kind: 'primary' | 'ghost' = 'primary'): ReactNode => (
    <button type="button" className={`sg-btn ${kind} small`} onClick={onClick} disabled={busy}>
      {label}
    </button>
  );

  const pickFile = (): void => fileInput.current?.click();
  const onFileChosen = (e: ChangeEvent<HTMLInputElement>): void => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void controller.loadFile(file);
  };

  let body: ReactNode;
  switch (selected) {
    case null:
      body = <p>Choose where the sound comes from. Until you do, the garden drifts on its own and is not listening to anything.</p>;
      break;

    case 'demo':
      body = (
        <>
          <p>A short piece synthesised in your browser. It goes through exactly the same analysis as any other input, and passes through calm, rhythmic, flurried and scattered sections.</p>
          <TransportRow seekable={false} />
          <VolumeRow />
        </>
      );
      break;

    case 'file':
      body = live ? (
        <>
          <div className="sg-filename">{status.message}</div>
          <TransportRow seekable />
          <VolumeRow />
          <div className="sg-row spaced">{action('Choose another file', pickFile, 'ghost')}</div>
        </>
      ) : (
        <>
          <div
            className={`sg-dropzone${over ? ' over' : ''}`}
            onDragOver={(e: DragEvent<HTMLDivElement>) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={() => setOver(false)}
          >
            {busy ? 'Loading…' : 'Drop an audio file here'}
          </div>
          <div className="sg-row">{action('Choose audio file', pickFile)}</div>
          <p className="sg-note">Plays inside Soundgarden and is analysed as it plays. Nothing is uploaded: the file stays on your device.</p>
        </>
      );
      break;

    case 'mic':
      body = (
        <>
          <p>
            {live
              ? 'The microphone is on. Sound is analysed live on this device. It is not recorded, saved, or played back through your speakers.'
              : 'Your browser will ask for permission. Sound is analysed live on this device and never recorded or played back, so there is no feedback loop.'}
          </p>
          {live && <MicMeter />}
          <div className="sg-row">{live ? action('Stop microphone', () => void controller.stopSource(), 'ghost') : action('Enable microphone', () => void controller.startSource('mic'))}</div>
        </>
      );
      break;

    case 'tab':
      body = (
        <>
          {live ? (
            <p>Listening to the shared tab. Keep that tab playing, and keep Soundgarden visible (a second window works well).</p>
          ) : (
            <ol>
              <li>Open your music in another tab (YouTube, the Spotify web player…).</li>
              <li>Press “Share a tab” and pick that tab in the browser’s dialog.</li>
              <li>Tick “Also share tab audio”, then Share.</li>
            </ol>
          )}
          <div className="sg-row">{live ? action('Stop sharing', () => void controller.stopSource(), 'ghost') : action('Share a tab', () => void controller.startSource('tab'))}</div>
          <p className="sg-note">Works in Chromium-based desktop browsers (Chrome, Edge…). Firefox and Safari do not offer tab audio. Some services protect their audio, and a capture can come back silent.</p>
        </>
      );
      break;

    case 'system':
      body = (
        <>
          {live ? (
            <p>Listening to what the browser is sharing.</p>
          ) : (
            <ol>
              <li>Press “Share system audio” and choose “Entire screen”.</li>
              <li>Tick “Also share system audio”, then Share.</li>
            </ol>
          )}
          <div className="sg-row">{live ? action('Stop sharing', () => void controller.stopSource(), 'ghost') : action('Share system audio', () => void controller.startSource('system'))}</div>
          <p className="sg-note">Not available everywhere. Chromium on Windows and ChromeOS usually offers it. On macOS and Linux the browser often only offers tab audio, and Firefox and Safari offer none. Soundgarden reports what the browser actually shared.</p>
        </>
      );
      break;
  }

  return (
    <div className="sg-source-card" aria-busy={busy}>
      {body}
      <input ref={fileInput} type="file" accept={FILE_ACCEPT} hidden tabIndex={-1} aria-hidden="true" onChange={onFileChosen} />
    </div>
  );
}

/** Play/pause, seek (files only) and the elapsed time. Position updates bypass React. */
export function TransportRow({ seekable }: { seekable: boolean }) {
  const { runtime, controller } = useSoundgarden();
  const status = useEngineStatus();
  const playing = status.phase === 'live';
  const seekRef = useRef<HTMLInputElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const dragging = useRef(false);

  useEffect(() => {
    if (!seekable) return;
    return runtime.onFrame(() => {
      const t = runtime.audio.transport;
      if (!t) return;
      const seek = seekRef.current;
      if (seek && !dragging.current && t.duration > 0) {
        const value = (t.currentTime / t.duration) * 1000;
        seek.value = String(value);
        seek.style.setProperty('--p', rangeFill(value, 0, 1000));
      }
      if (timeRef.current) timeRef.current.textContent = `${fmtTime(t.currentTime)} / ${fmtTime(t.duration)}`;
    });
  }, [runtime, seekable]);

  return (
    <div className="sg-transport">
      <button type="button" className="sg-play" aria-label={playing ? 'Pause' : 'Play'} onClick={() => controller.togglePlay()}>
        <Icon name={playing ? 'pause' : 'play'} />
      </button>
      {seekable ? (
        <input
          ref={seekRef}
          className="sg-range"
          type="range"
          min={0}
          max={1000}
          step={1}
          defaultValue={0}
          aria-label="Seek"
          style={{ '--p': '0%' } as CSSProperties}
          onPointerDown={() => {
            dragging.current = true;
          }}
          onPointerUp={() => {
            dragging.current = false;
          }}
          onChange={(e: ChangeEvent<HTMLInputElement>) => {
            e.target.style.setProperty('--p', rangeFill(Number(e.target.value), 0, 1000));
            controller.seek(Number(e.target.value) / 1000);
          }}
        />
      ) : (
        <span className="sg-muted">Looping generated piece</span>
      )}
      {seekable ? <span ref={timeRef} className="sg-time">0:00 / 0:00</span> : <span />}
    </div>
  );
}

export function VolumeRow() {
  const { runtime, controller } = useSoundgarden();
  const [volume, setVolume] = useState(runtime.audio.volume);
  return (
    <div className="sg-volume">
      <Icon name="volume" />
      <Range
        value={volume}
        min={0}
        max={1}
        step={0.01}
        label="Volume"
        onChange={(v) => {
          setVolume(v);
          controller.setVolume(v);
        }}
      />
    </div>
  );
}

/**
 * Shows what the microphone is actually delivering, so a silent or wrong device is obvious.
 * Updated from the frame loop, not through React.
 */
function MicMeter() {
  const { runtime } = useSoundgarden();
  const bar = useRef<HTMLElement>(null);
  const text = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let last = 0;
    return runtime.onFrame(() => {
      const now = performance.now();
      if (now - last < 80) return;
      last = now;
      const db = runtime.audio.inputDb;
      const level = Math.max(0, Math.min(1, (db + 80) / 70));
      if (bar.current) bar.current.style.transform = `scaleX(${level})`;
      if (text.current) text.current.textContent = db < -100 ? 'no signal' : `${Math.round(db)} dB · gain +${Math.round(runtime.audio.inputGainDb)} dB`;
    });
  }, [runtime]);
  return (
    <div className="sg-mic-meter">
      <div className="sg-stat">
        <span>Input level</span>
        <span ref={text}>…</span>
      </div>
      <span className="sg-bar">
        <i ref={bar} />
      </span>
      <p className="sg-note">If this bar never moves, the browser is using a different or muted microphone: check the device in the browser’s site settings and in Windows Sound → Input.</p>
    </div>
  );
}

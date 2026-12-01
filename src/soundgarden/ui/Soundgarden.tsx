import { useEffect, useRef, useState } from 'react';
import { SoundgardenRuntime } from '../runtime';
import { Controller } from './controller';
import { SoundgardenContext, useAudioContextState, useEngineStatus, useRendererInfo, useSoundgarden, useUi } from './context';
import type { SoundgardenContextValue } from './context';
import { Icon } from './icons';
import { Playground } from './Playground';
import { SourceCard } from './SourceCard';
import { SourcePicker } from './SourcePicker';
import './soundgarden.css';

/**
 * The whole application. It owns one runtime (audio -> translation -> renderer) and one controller.
 * Creation and teardown happen in effects so React StrictMode's double-mount is harmless.
 */
export function Soundgarden() {
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [value, setValue] = useState<SoundgardenContextValue | null>(null);

  useEffect(() => {
    document.title = 'Soundgarden';
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const runtime = new SoundgardenRuntime();
    const controller = new Controller(runtime);
    const detach = controller.attach(root);
    setValue({ runtime, controller });
    return () => {
      detach();
      controller.dispose();
      void runtime.dispose();
      setValue(null);
    };
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!value || !stage) return;
    void value.runtime.mount(stage);
    return () => value.runtime.unmount();
  }, [value]);

  return (
    <div className="sg-root" ref={rootRef}>
      <div className="sg-stage" ref={stageRef} aria-hidden="true" />
      {value && (
        <SoundgardenContext.Provider value={value}>
          <Shell />
        </SoundgardenContext.Provider>
      )}
    </div>
  );
}

function Shell() {
  const { mode, toast, dropping } = useUi();
  return (
    <div className="sg-shell" data-mode={mode}>
      {mode === 'hero' && <Hero />}
      {mode === 'playground' && <Playground />}
      {mode === 'immersive' && <Hud />}
      <RendererNotice />
      <SoundGate />
      {toast && (
        <div className="sg-toast" role="status" key={toast.id}>
          {toast.text}
        </div>
      )}
      {dropping && <div className="sg-drop">Drop an audio file to listen</div>}
    </div>
  );
}

function Hero() {
  const { controller, runtime } = useSoundgarden();
  const sup = runtime.audio.support;
  return (
    <main className="sg-hero">
      <p className="sg-eyebrow">ruvaaa.xyz</p>
      <h1>Soundgarden</h1>
      <p className="sg-lede">
        Soundgarden does not ask what your music should look like. It listens, works out what it is hearing, and grows a garden of light to match.
      </p>
      <div className="sg-row">
        <button type="button" className="sg-btn primary" onClick={() => void controller.enterImmersive()}>
          <Icon name="expand" /> Enter immersive
        </button>
        <button type="button" className="sg-btn ghost" onClick={() => controller.enterPlayground()}>
          <Icon name="sliders" /> Open playground
        </button>
      </div>
      <div className="sg-hero-sources">
        <button type="button" className="sg-chip" onClick={() => controller.enterPlayground()}>
          Bring your own sound: file{sup.mic.ok ? ', microphone' : ''}
          {sup.tab.ok ? ', tab' : ''}
        </button>
      </div>
    </main>
  );
}

/** Minimal controls while immersive: appears on movement, fades after a moment. */
function Hud() {
  const { controller, runtime } = useSoundgarden();
  const { hudVisible } = useUi();
  const status = useEngineStatus();
  const hasTransport = !!runtime.audio.transport;
  return (
    <div className={`sg-hud${hudVisible ? ' show' : ''}`} onPointerEnter={() => controller.setHudHover(true)} onPointerLeave={() => controller.setHudHover(false)}>
      <span className="sg-hud-status">{status.source ? status.message : 'Not listening: choose a sound in the playground'}</span>
      {hasTransport && (
        <button type="button" className="sg-icon-btn" aria-label={status.phase === 'live' ? 'Pause' : 'Play'} onClick={() => controller.togglePlay()}>
          <Icon name={status.phase === 'live' ? 'pause' : 'play'} />
        </button>
      )}
      <button type="button" className="sg-icon-btn" aria-label="Leave immersive mode" onClick={() => controller.exitImmersive()}>
        <Icon name="close" />
      </button>
    </div>
  );
}

/** Browsers keep audio suspended until a gesture; offer the click when that is what is blocking sound. */
function SoundGate() {
  const { runtime } = useSoundgarden();
  const state = useAudioContextState();
  const status = useEngineStatus();
  if (state !== 'suspended' || status.phase !== 'live') return null;
  return (
    <button type="button" className="sg-gate" onClick={() => void runtime.audio.resume()}>
      Tap to enable sound
    </button>
  );
}

function RendererNotice() {
  const info = useRendererInfo();
  if (info.error) return <div className="sg-fail">Graphics could not start: {info.error}. Soundgarden needs WebGL2.</div>;
  return null;
}

/** Source selector + its instructions. Used by the playground panel. */
export function SourceSection() {
  const status = useEngineStatus();
  return (
    <section className="sg-section">
      <h2>Sound</h2>
      <SourcePicker />
      <SourceCard />
      <p className="sg-status" data-phase={status.phase}>
        {status.message}
      </p>
    </section>
  );
}

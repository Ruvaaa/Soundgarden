import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { EnvironmentId } from '../types';
import { useEngineStatus, useSoundgarden, useUi } from './context';
import { rgbCss } from './format';
import { Icon } from './icons';
import { SourceSection } from './Soundgarden';
import { TransportRow, VolumeRow } from './SourceCard';

const EXPERIENCE: Record<EnvironmentId, { name: string; blurb: string }> = {
  ribbons: { name: 'Ribbon Bloom', blurb: 'Organic ribbons unfolding from the line' },
  garden: { name: 'Particle Garden', blurb: 'Particles gathering, drifting and blooming' },
  waves: { name: 'Generative Waves', blurb: 'Layered ridges and undulating surfaces' },
};

/** The main view: brand, intelligence, experience, now playing and the playback bar around the artwork. */
export function Studio() {
  return (
    <>
      <Brand />
      <TopControls />
      <IntelligencePanel />
      <ExperiencePanel />
      <NowPlaying />
      <PlaybackBar />
    </>
  );
}

function Brand() {
  return (
    <header className="sg-brand">
      <svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true" className="sg-logo">
        <path d="M2 16h28" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" fill="none" />
        <path d="M16 15c-4-3-6-7-5-11 4 1 6 5 5 11Zm0 0c4-3 6-7 5-11-4 1-6 5-5 11Zm0 1c-5 1-9 4-10 9 5 0 9-3 10-9Zm0 0c5 1 9 4 10 9-5 0-9-3-10-9Z" fill="currentColor" opacity=".8" />
      </svg>
      <div>
        <h1>Soundgarden</h1>
        <p>Music. Transformed.</p>
      </div>
    </header>
  );
}

function TopControls() {
  const { controller } = useSoundgarden();
  const { mode } = useUi();
  return (
    <div className="sg-top">
      <button type="button" className="sg-glass-btn" onClick={() => void controller.enterImmersive()}>
        <Icon name="expand" /> Immersive Mode
      </button>
      <button type="button" className="sg-glass-btn round" aria-label="Playground" aria-pressed={mode === 'playground'} onClick={() => controller.enterPlayground()}>
        <Icon name="sliders" />
      </button>
    </div>
  );
}

/** What is being measured right now. Everything is written to the DOM from the frame loop. */
function IntelligencePanel() {
  const { runtime } = useSoundgarden();
  const { panelHidden } = useUi();
  const canvas = useRef<HTMLCanvasElement>(null);
  const sub = useRef<HTMLParagraphElement>(null);
  const bars = useRef<Array<HTMLElement | null>>([]);
  const vals = useRef<Array<HTMLElement | null>>([]);
  const beat = useRef<HTMLDivElement>(null);
  const beatText = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext('2d');
    let flash = 0;
    let lastOnsets = 0;
    let last = 0;
    return runtime.onFrame((f) => {
      const now = performance.now();
      if (now - last < 33) return;
      last = now;
      const a = f.features;
      const i = f.interpretation;
      const live = i.listening > 0.3;
      if (sub.current) sub.current.textContent = live ? 'Interpreting your music' : i.listening > 0.05 ? 'Fading to silence' : 'Waiting for sound';
      if (c && ctx) {
        const w = c.clientWidth;
        const h = c.clientHeight;
        if (c.width !== w * 2) {
          c.width = w * 2;
          c.height = h * 2;
        }
        ctx.setTransform(2, 0, 0, 2, 0, 0);
        ctx.clearRect(0, 0, w, h);
        const n = a.spectrum.length;
        const bw = w / n;
        ctx.fillStyle = rgbCss(runtime.line.style.glow);
        for (let k = 0; k < n; k++) {
          const v = Math.max(0.02, a.spectrum[k] ?? 0);
          const bh = Math.max(1.5, v * h);
          ctx.globalAlpha = 0.35 + 0.65 * v;
          ctx.fillRect(k * bw + 0.5, h - bh, Math.max(1, bw - 1.5), bh);
        }
        ctx.globalAlpha = 1;
      }
      const levels = [Math.max(a.bands.sub, a.bands.bass), Math.max(a.bands.lowMid, a.bands.mid), Math.max(a.bands.highMid, a.bands.treble), i.energy];
      levels.forEach((v, k) => {
        const p = Math.max(0, Math.min(1, v));
        const bar = bars.current[k];
        if (bar) bar.style.transform = `scaleX(${p})`;
        const el = vals.current[k];
        if (el) el.textContent = `${Math.round(p * 100)}%`;
      });
      if (a.onsetCount !== lastOnsets) {
        lastOnsets = a.onsetCount;
        flash = 1;
      }
      flash = Math.max(0, flash - 0.06);
      if (beat.current) beat.current.style.setProperty('--flash', flash.toFixed(2));
      if (beatText.current) beatText.current.textContent = live ? (a.tempoBpm > 0 ? `${Math.round(a.tempoBpm)} BPM` : 'tempo unknown') : 'no signal';
    });
  }, [runtime]);

  if (panelHidden) return null;
  const rows = ['Bass', 'Mid', 'Treble', 'Energy'];
  return (
    <aside className="sg-glass sg-intel" aria-label="Visual Intelligence">
      <div className="sg-glass-head">
        <Icon name="demo" />
        <div>
          <h2>Visual Intelligence</h2>
          <p ref={sub}>Waiting for sound</p>
        </div>
      </div>
      <canvas ref={canvas} className="sg-spectrum" aria-label="Live frequency spectrum" />
      <ul className="sg-levels">
        {rows.map((name, k) => (
          <li key={name}>
            <span>{name}</span>
            <span className="sg-bar">
              <i ref={(el: HTMLElement | null) => void (bars.current[k] = el)} />
            </span>
            <b ref={(el: HTMLElement | null) => void (vals.current[k] = el)}>0%</b>
          </li>
        ))}
      </ul>
      <div className="sg-beat" ref={beat}>
        <span className="sg-beat-dot" />
        <div>
          <strong>Beat detected</strong>
          <span ref={beatText}>no signal</span>
        </div>
      </div>
    </aside>
  );
}

/** Which expression the engine has grown, and how far the line has developed. */
function ExperiencePanel() {
  const { runtime } = useSoundgarden();
  const { panelHidden } = useUi();
  const name = useRef<HTMLElement>(null);
  const blurb = useRef<HTMLParagraphElement>(null);
  const pct = useRef<HTMLSpanElement>(null);
  const dots = useRef<Array<HTMLElement | null>>([]);
  const prev = useRef('');
  useEffect(() => {
    let last = 0;
    return runtime.onFrame((f) => {
      const now = performance.now();
      if (now - last < 100) return;
      last = now;
      const em = runtime.line.emergence;
      const key = em < 0.05 ? 'line' : f.params.dominant;
      if (key !== prev.current) {
        prev.current = key;
        const info = key === 'line' ? { name: 'The Line', blurb: 'Silence: one line, waiting' } : EXPERIENCE[key];
        if (name.current) name.current.textContent = info.name;
        if (blurb.current) blurb.current.textContent = info.blurb;
        (['ribbons', 'garden', 'waves'] as const).forEach((id, k) => dots.current[k]?.classList.toggle('on', id === key));
      }
      if (pct.current) pct.current.textContent = `${Math.round(em * 100)}% grown`;
    });
  }, [runtime]);
  if (panelHidden) return null;
  return (
    <aside className="sg-glass sg-exp" aria-label="Experience">
      <div className="sg-exp-head">
        <span>Experience</span>
        <span ref={pct} className="sg-muted">
          0% grown
        </span>
      </div>
      <div className="sg-exp-body">
        <div className="sg-exp-preview" style={{ '--c': rgbCss(runtime.line.style.glow) } as CSSProperties} />
        <div>
          <strong ref={name}>The Line</strong>
          <p ref={blurb}>Silence: one line, waiting</p>
        </div>
      </div>
      <div className="sg-dots" aria-hidden="true">
        {[0, 1, 2].map((k) => (
          <i key={k} ref={(el: HTMLElement | null) => void (dots.current[k] = el)} />
        ))}
      </div>
    </aside>
  );
}

function NowPlaying() {
  const status = useEngineStatus();
  const { panelHidden } = useUi();
  if (panelHidden) return null;
  const live = status.phase === 'live' || status.phase === 'paused';
  return (
    <div className="sg-glass sg-now">
      <Icon name={live ? 'volume' : 'demo'} />
      <div>
        <span className="sg-muted">{live ? 'Now playing' : 'Silence'}</span>
        <strong>{live ? status.message : 'Choose a sound to begin'}</strong>
        <small>{live ? 'Visuals generated from your music' : 'The line waits for sound'}</small>
      </div>
    </div>
  );
}

function PlaybackBar() {
  const { controller } = useSoundgarden();
  const { selected } = useUi();
  const status = useEngineStatus();
  const [open, setOpen] = useState(false);
  const label = selected === null ? 'Choose source' : { demo: 'Demo mode', file: 'Audio file', mic: 'Microphone', tab: 'Browser tab', system: 'System audio' }[selected];
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  const busy = status.phase === 'starting';
  return (
    <div className="sg-bar-wrap">
      {open && (
        <>
          <div className="sg-scrim" onClick={() => setOpen(false)} />
          <div className="sg-glass sg-pop" role="dialog" aria-label="Audio source">
            <SourceSection />
          </div>
        </>
      )}
      <div className="sg-glass sg-playback">
        <div className="sg-pb-main">
          {selected === 'demo' || selected === 'file' ? (
            <TransportRow seekable={selected === 'file'} />
          ) : (
            <div className="sg-transport">
              <button type="button" className="sg-play" aria-label="Play demo" disabled={busy} onClick={() => void controller.selectSource('demo')}>
                <Icon name="play" />
              </button>
              <span className="sg-muted">{selected === null ? 'Silence. Play the demo or choose a source.' : status.message}</span>
              <span />
            </div>
          )}
        </div>
        <div className="sg-pb-vol">
          <VolumeRow />
        </div>
        <button type="button" className="sg-source-btn" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
          {label} <span aria-hidden="true">▾</span>
        </button>
        <button type="button" className="sg-source-btn" onClick={() => void controller.selectSource('demo')} disabled={busy || selected === 'demo'}>
          <Icon name="demo" /> Demo
        </button>
      </div>
    </div>
  );
}

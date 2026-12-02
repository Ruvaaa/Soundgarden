import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { PALETTE_OVERRIDES } from '../translation/colour';
import { LINE_FORMULAS } from '../translation/lineModel';
import type { Explanation, ScalarKey } from '../types';
import { useSoundgarden, useUi } from './context';
import { hueName } from './format';
import { Icon } from './icons';
import { Range } from './Range';
import { SourceSection } from './Soundgarden';

const ENV_CHOICES = [
  { id: null, label: 'Auto' },
  { id: 'ribbons', label: 'Ribbon Bloom' },
  { id: 'garden', label: 'Particle Garden' },
  { id: 'waves', label: 'Generative Waves' },
] as const;

/** Shown in the inspector: the generated parameters people can read at a glance. */
const WATCHED: ReadonlyArray<{ key: ScalarKey; label: string }> = [
  { key: 'angularity', label: 'Angular ↔ organic' },
  { key: 'fragmentation', label: 'Fragmentation' },
  { key: 'layering', label: 'Layering' },
  { key: 'complexity', label: 'Complexity' },
  { key: 'speed', label: 'Motion speed' },
  { key: 'turbulence', label: 'Turbulence' },
  { key: 'flow', label: 'Flow' },
  { key: 'density', label: 'Particle density' },
  { key: 'intensity', label: 'Light intensity' },
  { key: 'texture', label: 'Texture' },
];

export function Playground() {
  const { controller } = useSoundgarden();
  const { panelHidden, scene } = useUi();
  return (
    <>
      <div className="sg-topbar">
        <strong>Soundgarden</strong>
        <span className="sg-grow" />
        <button type="button" className="sg-btn ghost small" onClick={() => controller.togglePanel()}>
          <Icon name="sliders" /> {panelHidden ? 'Show panel' : 'Hide panel'}
        </button>
        <button type="button" className="sg-btn primary small" onClick={() => void controller.enterImmersive()}>
          <Icon name="expand" /> Immersive
        </button>
        <button type="button" className="sg-btn ghost small" onClick={() => controller.setMode('hero')}>
          Home
        </button>
      </div>
      {!panelHidden && (
        <aside className="sg-panel" aria-label="Playground">
          <SourceSection />
          <SceneSection />
          {scene === 'line' ? <LineFormulas /> : <Interpretation />}
          <Overrides />
        </aside>
      )}
    </>
  );
}

function Section({ title, children, note }: { title: string; children: ReactNode; note?: string }) {
  return (
    <section className="sg-section">
      <h2>{title}</h2>
      {note && <p className="sg-note">{note}</p>}
      {children}
    </section>
  );
}

/**
 * Live view of what the engine hears and what it generates from it.
 * Meter values are written straight to the DOM from the frame loop (React is not re-rendered per frame).
 */
function Interpretation() {
  const { runtime } = useSoundgarden();
  const bars = useRef(new Map<string, HTMLElement>());
  const vals = useRef(new Map<string, HTMLElement>());
  const text = useRef(new Map<string, HTMLElement>());
  const [explain, setExplain] = useState<Explanation[] | null>(null);
  const [colourNotes, setColourNotes] = useState<string[]>([]);
  const [open, setOpen] = useState<ScalarKey | null>(null);

  useEffect(() => {
    let last = 0;
    return runtime.onFrame((f) => {
      const now = performance.now();
      if (now - last < 100) return;
      last = now;
      const p = f.params as unknown as Record<string, number>;
      for (const w of WATCHED) {
        const v = p[w.key] ?? 0;
        const bar = bars.current.get(w.key);
        if (bar) bar.style.transform = `scaleX(${Math.max(0, Math.min(1, w.key === 'speed' ? (v - 0.15) / 2.05 : v))})`;
        const el = vals.current.get(w.key);
        if (el) el.textContent = v.toFixed(2);
      }
      const a = f.features;
      const set = (k: string, s: string): void => {
        const el = text.current.get(k);
        if (el) el.textContent = s;
      };
      set('rms', `${a.rmsDb.toFixed(0)} dB`);
      set('centroid', `${Math.round(a.centroidHz)} Hz`);
      set('flux', a.flux.toFixed(2));
      set('zcr', a.zcr.toFixed(2));
      set('tempo', a.tempoBpm > 0 ? `${Math.round(a.tempoBpm)} BPM` : '—');
      set('regular', a.rhythmRegularity.toFixed(2));
      set('harm', a.harmonicity.toFixed(2));
      set('onset', String(a.onsetCount));
      const c = f.params.colour;
      set('colour', `${hueName(c.hue)} · hue ${Math.round(c.hue)}°`);
      set('env', f.params.dominant);
    });
  }, [runtime]);

  // The written explanation allocates, so it is refreshed twice a second and only while open.
  useEffect(() => {
    if (!open) return;
    const read = (): void => {
      const e = runtime.translation.explain();
      setExplain(e.parameters);
      setColourNotes(e.colour);
    };
    read();
    const id = window.setInterval(read, 500);
    return () => window.clearInterval(id);
  }, [runtime, open]);

  const reg = (map: { current: Map<string, HTMLElement> }, key: string) => (el: HTMLElement | null) => {
    if (el) map.current.set(key, el);
    else map.current.delete(key);
  };
  const stat = (key: string, label: string) => (
    <div className="sg-stat" key={key}>
      <span>{label}</span>
      <b ref={reg(text, key)}>—</b>
    </div>
  );
  const current = explain?.find((e) => e.key === open);

  return (
    <Section title="What it hears" note="Measured from the audio. Nothing here is chosen by you.">
      <div className="sg-stats">
        {stat('rms', 'Loudness')}
        {stat('centroid', 'Brightness')}
        {stat('flux', 'Change')}
        {stat('zcr', 'Noisiness')}
        {stat('tempo', 'Tempo')}
        {stat('regular', 'Regularity')}
        {stat('harm', 'Harmonicity')}
        {stat('onset', 'Onsets')}
      </div>
      <h3>What it generates</h3>
      <div className="sg-stats one">
        {stat('colour', 'Colour')}
        {stat('env', 'Environment')}
      </div>
      <ul className="sg-meters">
        {WATCHED.map((w) => (
          <li key={w.key}>
            <button type="button" className="sg-meter" aria-expanded={open === w.key} onClick={() => setOpen(open === w.key ? null : w.key)}>
              <span className="sg-meter-label">{w.label}</span>
              <span className="sg-bar">
                <i ref={reg(bars, w.key)} />
              </span>
              <span className="sg-meter-val" ref={reg(vals, w.key)}>
                0.00
              </span>
            </button>
          </li>
        ))}
      </ul>
      {open && (
        <div className="sg-why">
          <h3>Why {current?.label ?? open}?</h3>
          {current ? (
            <>
              <ul>
                {[...current.contributions]
                  .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
                  .slice(0, 6)
                  .map((c) => (
                    <li key={c.label}>
                      <span>{c.label}</span>
                      <b>{c.value >= 0 ? '+' : ''}{c.value.toFixed(2)}</b>
                    </li>
                  ))}
              </ul>
              <p className="sg-note">Responds over about {current.responseSeconds.toFixed(1)} s.</p>
            </>
          ) : (
            <p className="sg-note">Reading…</p>
          )}
          {open === 'complexity' || colourNotes.length === 0 ? null : (
            <details>
              <summary>How the colour is generated</summary>
              <ul>
                {colourNotes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </Section>
  );
}

function Overrides() {
  const { runtime, controller } = useSoundgarden();
  const { overrides, scene } = useUi();
  const gardens = scene === 'gardens';
  const pin = (key: 'motion' | 'density' | 'complexity' | 'shape', label: string) => {
    const v = overrides[key];
    return (
      <div className="sg-pin" key={key}>
        <div className="sg-pin-head">
          <span>{label}</span>
          <button type="button" className={`sg-tag-btn${v === null ? ' on' : ''}`} disabled={v === null} onClick={() => controller.setOverrides({ [key]: null })}>
            {v === null ? 'autonomous' : 'pinned · release'}
          </button>
        </div>
        <Range value={v ?? 0.5} min={0} max={1} step={0.01} label={label} onChange={(x) => controller.setOverrides({ [key]: x })} />
      </div>
    );
  };
  return (
    <Section title="Creative overrides" note="Optional. Left alone, Soundgarden decides everything from the music. These only nudge or pin the result.">
      {gardens && (
      <>
      <div className="sg-seg" role="radiogroup" aria-label="Environment">
        {ENV_CHOICES.map((e) => (
          <button key={e.label} type="button" role="radio" aria-checked={overrides.environment === e.id} className="sg-seg-btn" onClick={() => controller.setEnvironment(e.id)}>
            {e.label}
          </button>
        ))}
      </div>
      {pin('motion', 'Motion')}
      {pin('density', 'Particle density')}
      {pin('complexity', 'Complexity')}
      {pin('shape', 'Shape (organic → angular)')}
      </>
      )}
      <div className="sg-pin">
        <div className="sg-pin-head">
          <span>Sensitivity</span>
          <span className="sg-muted">{overrides.sensitivity.toFixed(2)}×</span>
        </div>
        <Range value={overrides.sensitivity} min={0.4} max={2} step={0.01} label="Sensitivity" onChange={(x) => controller.setOverrides({ sensitivity: x })} />
      </div>
      {gardens && (
      <div className="sg-pin">
        <div className="sg-pin-head">
          <span>Palette</span>
          <span className="sg-tag">experimental</span>
        </div>
        <div className="sg-swatches">
          <button type="button" className={`sg-swatch auto${overrides.palette === null ? ' on' : ''}`} onClick={() => controller.setOverrides({ palette: null })}>
            Generated
          </button>
          {PALETTE_OVERRIDES.map((p) => (
            <button key={p.id} type="button" title={p.name} aria-label={p.name} className={`sg-swatch${overrides.palette === p.id ? ' on' : ''}`} style={{ background: p.swatch }} onClick={() => controller.setOverrides({ palette: p.id })} />
          ))}
        </div>
      </div>
      )}
      <div className="sg-row spaced">
        <button type="button" className="sg-btn ghost small" onClick={() => controller.rerollComposition()}>
          Re-roll composition
        </button>
        <button type="button" className="sg-btn ghost small" onClick={() => controller.resetOverrides()}>
          Back to autonomous
        </button>
      </div>
      <p className="sg-note">Keys: I immersive · H panel · 1–4 environment · Space play/pause. {runtime.audio.sourceId ? '' : 'No source is playing.'}</p>
    </Section>
  );
}

function SceneSection() {
  const { controller } = useSoundgarden();
  const { scene } = useUi();
  return (
    <Section title="Picture">
      <div className="sg-seg" role="radiogroup" aria-label="Picture">
        <button type="button" role="radio" aria-checked={scene === 'line'} className="sg-seg-btn" onClick={() => controller.setScene('line')}>
          The line
        </button>
        <button type="button" role="radio" aria-checked={scene === 'gardens'} className="sg-seg-btn" onClick={() => controller.setScene('gardens')}>
          Gardens
        </button>
      </div>
    </Section>
  );
}

/**
 * The line scene: what is measured, and the formula behind every property of the line and the space.
 * Values are written to the DOM from the frame loop (no React re-render per frame).
 */
function LineFormulas() {
  const { runtime } = useSoundgarden();
  const els = useRef(new Map<string, HTMLElement>());
  const hear = useRef(new Map<string, HTMLElement>());
  useEffect(() => {
    let last = 0;
    return runtime.onFrame((f) => {
      const now = performance.now();
      if (now - last < 100) return;
      last = now;
      for (const fm of LINE_FORMULAS) {
        const el = els.current.get(fm.id);
        const v = runtime.line.values[fm.id] ?? 0;
        if (el) el.textContent = fm.unit === '°' ? `${Math.round(v)}°` : fm.id === 'beat' ? `${v.toFixed(2)} Hz` : v.toFixed(2);
      }
      const a = f.features;
      const i = f.interpretation;
      const set = (k: string, s: string): void => {
        const el = hear.current.get(k);
        if (el) el.textContent = s;
      };
      set('tempo', a.tempoBpm > 0 ? `${Math.round(a.tempoBpm)} BPM` : '—');
      set('energy', i.energy.toFixed(2));
      set('brightness', i.brightness.toFixed(2));
      set('roughness', i.roughness.toFixed(2));
      set('change', i.change.toFixed(2));
      set('stability', i.stability.toFixed(2));
      set('width', i.spectralWidth.toFixed(2));
      set('irregularity', i.irregularity.toFixed(2));
    });
  }, [runtime]);
  const reg = (m: { current: Map<string, HTMLElement> }, key: string) => (el: HTMLElement | null) => {
    if (el) m.current.set(key, el);
    else m.current.delete(key);
  };
  const heard: Array<[string, string]> = [
    ['tempo', 'Tempo'], ['energy', 'Energy E'], ['brightness', 'Brightness B'], ['roughness', 'Roughness R'],
    ['change', 'Change X'], ['stability', 'Stability S'], ['width', 'Spectral width W'], ['irregularity', 'Irregularity I'],
  ];
  const group = (g: 'line' | 'space', title: string) => (
    <>
      <h3>{title}</h3>
      <ul className="sg-formulas">
        {LINE_FORMULAS.filter((fm) => fm.group === g).map((fm) => (
          <li key={fm.id}>
            <div className="sg-formula-head">
              <span>{fm.label}</span>
              <b ref={reg(els, fm.id)}>0.00</b>
            </div>
            <code>{fm.text}</code>
          </li>
        ))}
      </ul>
    </>
  );
  return (
    <Section title="What it hears" note="Measured from the audio. Each reading below feeds the formulas that draw the line and colour the space.">
      <div className="sg-stats">
        {heard.map(([k, label]) => (
          <div className="sg-stat" key={k}>
            <span>{label}</span>
            <b ref={reg(hear, k)}>—</b>
          </div>
        ))}
      </div>
      {group('line', 'Formulas: the line')}
      {group('space', 'Formulas: the space')}
    </Section>
  );
}

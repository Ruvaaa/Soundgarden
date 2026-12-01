import { createFeatures } from '../../src/soundgarden/dsp/types';
import type { AudioFeatures } from '../../src/soundgarden/dsp/types';
import { TranslationEngine } from '../../src/soundgarden/translation/TranslationEngine';
import type { Overrides, VisualParameters } from '../../src/soundgarden/translation/types';
import { addAt, analyse, check, hat, kick, kicksAt, noise, rng, summary, tone } from './harness';

const DT = 1 / 60;
type Frames = ReturnType<typeof analyse>;

function run(frames: Frames, ov: Partial<Overrides> = {}, engine = new TranslationEngine()) {
  engine.setOverrides(ov);
  let maxStep = 0;
  let prevSpeed = -1;
  const trace: VisualParameters[] = [];
  for (const fr of frames) {
    const p = engine.update(fr.f, DT);
    if (prevSpeed >= 0) maxStep = Math.max(maxStep, Math.abs(p.speed - prevSpeed));
    prevSpeed = p.speed;
    trace.push(structuredClone({ ...p, contour: Array.from(p.contour) }) as unknown as VisualParameters);
  }
  return { engine, p: engine.params, trace, maxStep };
}

const seq = (n: number, f: (i: number) => number): number[] => Array.from({ length: n }, (_, i) => f(i));
const fast = (): Float32Array => {
  const s = kicksAt(12, seq(28, (i) => 0.5 + i * 0.4)); // 150 BPM
  for (let i = 0; i < 55; i++) addAt(s, hat(0.35, i + 3), 0.5 + i * 0.2);
  return s;
};
const slowQuiet = (): Float32Array => tone(12, [196, 294], 0.025, 3);

// ---- reproducibility ----
{
  const frames = analyse(fast());
  const a = run(frames).p;
  const b = run(frames).p;
  check('reproducible: same audio -> identical parameters', a.speed === b.speed && a.colour.hue === b.colour.hue && a.density === b.density && a.complexity === b.complexity,
    `speed ${a.speed.toFixed(3)}/${b.speed.toFixed(3)}`);
}

// ---- music decides the visuals ----
const F = run(analyse(fast())).p;
const Q = run(analyse(slowQuiet())).p;
check('fast energetic music moves faster than slow quiet music', F.speed > Q.speed + 0.3, `fast=${F.speed.toFixed(2)} quiet=${Q.speed.toFixed(2)}`);
check('energetic music is denser', F.density > Q.density, `dens ${F.density.toFixed(2)}>${Q.density.toFixed(2)}`);
{
  const loud = run(analyse(tone(10, [196, 294], 0.4, 3))).p;
  const soft = run(analyse(tone(10, [196, 294], 0.004, 3))).p;
  check('louder sound is lit more intensely than a very quiet one', loud.intensity > soft.intensity + 0.2, `loud=${loud.intensity.toFixed(2)} soft=${soft.intensity.toFixed(2)}`);
}

// ---- colour is generated from the sound ----
{
  const dark = run(analyse(tone(10, [90], 0.4, 2))).p;
  const bright = run(analyse(tone(10, [5000], 0.4, 1))).p;
  const dh = Math.abs(((dark.colour.hue - bright.colour.hue + 540) % 360) - 180);
  check('colour: low vs high frequency content gives clearly different hue', dh > 25, `${dark.colour.hue.toFixed(0)}° vs ${bright.colour.hue.toFixed(0)}°`);
  const lum = (c: number[]): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const mid = (p: VisualParameters): number => lum(p.colour.stops[2]);
  check('colour: brighter timbre gives a lighter palette', mid(bright) > mid(dark) - 0.001, `${mid(bright).toFixed(2)} vs ${mid(dark).toFixed(2)}`);
}

// ---- geometry ----
{
  const irregular = kicksAt(12, seq(22, (i) => 0.4 + i * 0.5 + 0.22 * Math.sin(i * 7.3) + (i % 3) * 0.11));
  const regular = kicksAt(12, seq(22, (i) => 0.5 + i * 0.5));
  const ti = run(analyse(irregular)).p;
  const tr = run(analyse(regular)).p;
  check('irregular rhythm is more turbulent than a steady pulse', ti.turbulence > tr.turbulence, `irr=${ti.turbulence.toFixed(2)} reg=${tr.turbulence.toFixed(2)}`);
  const chord = run(analyse(tone(12, [220, 277, 330], 0.3, 4))).p;
  const nz = run(analyse(noise(12, 0.3))).p;
  check('sustained harmonic sound flows; noise does not', chord.flow > nz.flow, `chord=${chord.flow.toFixed(2)} noise=${nz.flow.toFixed(2)}`);
  check('noisy sound has more texture than a pure tone', nz.texture > chord.texture, `noise=${nz.texture.toFixed(2)} chord=${chord.texture.toFixed(2)}`);
  const lo = run(analyse(tone(10, [60, 90], 0.5, 2))).p;
  const hi = run(analyse(tone(10, [3500, 5200], 0.5, 1))).p;
  check('low-frequency weight builds larger structures', lo.scale > hi.scale, `lo=${lo.scale.toFixed(2)} hi=${hi.scale.toFixed(2)}`);
}

// ---- short-term events ----
{
  const s = new Float32Array(44100 * 8);
  addAt(s, tone(8, [200], 0.02), 0);
  addAt(s, kick(0.95), 4);
  const { trace } = run(analyse(s));
  const at = (t: number): VisualParameters => trace[Math.min(trace.length - 1, Math.round(t * 60))];
  const peak = Math.max(...trace.slice(235, 290).map((p) => p.pulse));
  check('a transient raises pulse', peak > 0.4 && peak > at(3.5).pulse + 0.3, `peak=${peak.toFixed(2)}`);
  check('the pulse decays afterwards', at(7.5).pulse < peak * 0.4, `after=${at(7.5).pulse.toFixed(2)}`);
  check('eventCount increments on a transient', at(7.5).eventCount > at(3.5).eventCount, `${at(3.5).eventCount} -> ${at(7.5).eventCount}`);
}

// ---- time: parameters change smoothly; silence relaxes ----
{
  const s = new Float32Array(44100 * 14);
  addAt(s, tone(6, [180], 0.1), 0);
  addAt(s, fast().subarray(0, 44100 * 8), 6);
  const r = run(analyse(s));
  check('speed never jumps (slew limited)', r.maxStep < 0.06, `max step ${r.maxStep.toFixed(3)}/frame`);
  const quiet = run(analyse(new Float32Array(44100 * 6)), {}, r.engine).p;
  check('silence relaxes: no longer "listening"', quiet.listening < 0.25, `listening=${quiet.listening.toFixed(2)}`);
}

// ---- robustness ----
{
  const e = new TranslationEngine();
  const rnd = rng(42);
  const f: AudioFeatures = createFeatures();
  let bad = '';
  for (let i = 0; i < 3000 && !bad; i++) {
    for (const k of ['rms', 'loudness', 'centroid', 'spread', 'flatness', 'zcr', 'flux', 'onsetStrength', 'harmonicity', 'rhythmRegularity', 'lowShare', 'highShare'] as const) (f[k] as number) = rnd();
    f.rmsDb = -90 + 90 * rnd();
    f.centroidHz = 50 + 9000 * rnd();
    f.tempoBpm = rnd() < 0.3 ? 0 : 50 + 160 * rnd();
    f.onset = rnd() < 0.1;
    if (f.onset) f.onsetCount++;
    f.signal = rnd() < 0.9;
    for (let b = 0; b < f.spectrum.length; b++) f.spectrum[b] = rnd();
    f.time = i * DT;
    const p = e.update(f, DT * (0.5 + rnd()));
    const nums = [p.speed, p.density, p.complexity, p.angularity, p.intensity, p.pulse, p.colour.hue, ...p.colour.stops.flat(), ...p.colour.bg0, ...p.colour.bg1, ...p.colour.accent];
    if (nums.some((n) => !Number.isFinite(n))) bad = `non-finite at frame ${i}`;
    else if ([...p.colour.stops.flat(), ...p.colour.bg0, ...p.colour.bg1].some((c) => c < -1e-6 || c > 1 + 1e-6)) bad = `colour out of gamut at frame ${i}`;
    const w = p.environment;
    if (!bad && Math.abs(w.ribbons + w.garden + w.waves - 1) > 1e-3) bad = `environment weights sum to ${w.ribbons + w.garden + w.waves}`;
  }
  check('3000 random frames: finite, in gamut, environment weights sum to 1', bad === '', bad);
}

// ---- overrides ----
{
  const frames = analyse(fast());
  const base = run(frames).p;
  const pinnedLow = run(frames, { motion: 0 });
  const pinnedHigh = run(frames, { motion: 1 });
  check('pinning motion overrides the autonomous value', pinnedLow.p.speed < base.speed && pinnedHigh.p.speed > pinnedLow.p.speed + 1, `0:${pinnedLow.p.speed.toFixed(2)} 1:${pinnedHigh.p.speed.toFixed(2)}`);
  check('autonomous value is still reported while pinned', Math.abs((pinnedLow.engine.autonomous.speed ?? -1) - base.speed) < 0.15, `auto=${(pinnedLow.engine.autonomous.speed ?? -1).toFixed(2)} base=${base.speed.toFixed(2)}`);
  const forced = run(analyse(slowQuiet()).concat(analyse(slowQuiet())), { environment: 'waves' }).p;
  check('environment override takes over', forced.dominant === 'waves' && forced.environment.waves > 0.9, `waves=${forced.environment.waves.toFixed(2)}`);
  const seeded = run(frames, { seed: 77 }).p;
  check('seed override changes the composition seed only', seeded.seed === 77 && Math.abs(seeded.speed - base.speed) < 1e-9, `seed=${seeded.seed}`);
  const pal = run(frames, { palette: 'ember' }).p;
  check('palette override changes colour (experimental)', Math.abs(pal.colour.hue - base.colour.hue) > 5, `${base.colour.hue.toFixed(0)}° -> ${pal.colour.hue.toFixed(0)}°`);
  const calm = run(frames, { sensitivity: 0.4 }).p;
  const keen = run(frames, { sensitivity: 2 }).p;
  check('sensitivity scales how strongly the engine reacts', keen.intensity >= calm.intensity, `0.4×=${calm.intensity.toFixed(2)} 2×=${keen.intensity.toFixed(2)}`);
}

process.exit(summary());

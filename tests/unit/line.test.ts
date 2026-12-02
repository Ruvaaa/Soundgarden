import { TranslationEngine } from '../../src/soundgarden/translation/TranslationEngine';
import { LineModel } from '../../src/soundgarden/translation/lineModel';
import { LINE_FORMULAS } from '../../src/soundgarden/translation/lineModel';
import { addAt, analyse, check, hat, kick, kicksAt, noise, summary, tone } from './harness';

const DT = 1 / 60;
function run(signal: Float32Array, ov = { sensitivity: 1, seed: 1 }, upTo = Infinity) {
  const eng = new TranslationEngine();
  const m = new LineModel();
  m.overrides = { ...ov };
  const frames = analyse(signal);
  let n = 0;
  for (const fr of frames) {
    if (n++ > upTo) break;
    eng.update(fr.f, DT);
    m.update(fr.f, eng.interpretation, DT);
  }
  return m;
}
const curve = (m: LineModel): number[] => Array.from({ length: 200 }, (_, k) => m.sample(k / 199));
const lum = (c: number[]): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const hueGap = (a: number, b: number): number => Math.abs(((a - b + 540) % 360) - 180);
const seq = (n: number, f: (i: number) => number): number[] => Array.from({ length: n }, (_, i) => f(i));
const beats = (bpm: number): Float32Array => kicksAt(12, seq(Math.floor(11.4 * bpm / 60), (i) => 0.4 + (i * 60) / bpm));

check('every formula row has a live value', LINE_FORMULAS.every((f) => f.id in new LineModel().values));

{
  const a = curve(run(beats(120)));
  const b = curve(run(beats(120)));
  check('reproducible: same audio -> identical line', a.every((v, i) => v === b[i]));
}
{
  const slow = run(beats(90));
  const quick = run(beats(150));
  const ratio = quick.values.beat / slow.values.beat;
  check('tempo sets the travel speed (ν ≈ BPM/60)', Math.abs(slow.values.beat - 1.5) < 0.25 && Math.abs(quick.values.beat - 2.5) < 0.35 && ratio > 1.4,
    `90 BPM → ${slow.values.beat.toFixed(2)} Hz, 150 BPM → ${quick.values.beat.toFixed(2)} Hz`);
}
{
  const low = run(tone(10, [80, 120], 0.4, 2));
  const high = run(tone(10, [4200, 6000], 0.4, 1));
  check('brightness sets the wave count', high.values.cycles > low.values.cycles + 1.5, `${low.values.cycles.toFixed(1)} vs ${high.values.cycles.toFixed(1)}`);
  check('brightness sets the space hue', hueGap(low.values.bgHue, high.values.bgHue) > 40, `${low.values.bgHue.toFixed(0)}° vs ${high.values.bgHue.toFixed(0)}°`);
}
{
  // measured early in the sound, before the world has emerged and taken over the atmosphere
  const loud = run(tone(10, [220, 330], 0.5, 3), undefined, 75);
  const soft = run(tone(10, [220, 330], 0.01, 3), undefined, 75);
  check('loudness sets the height of the line', loud.values.amp > soft.values.amp + 0.05, `${soft.values.amp.toFixed(2)} → ${loud.values.amp.toFixed(2)}`);
  check('loudness lights the space', lum(loud.style.bgMid) > lum(soft.style.bgMid) * 1.4, `${lum(soft.style.bgMid).toFixed(4)} → ${lum(loud.style.bgMid).toFixed(4)}`);
}
{
  const pure = run(tone(10, [220], 0.3, 1));
  const harsh = run(noise(10, 0.3));
  check('noisy sound is more angular and jittery than a pure tone', harsh.values.angular > pure.values.angular + 0.1 && harsh.values.jitter > pure.values.jitter, `a ${pure.values.angular.toFixed(2)}→${harsh.values.angular.toFixed(2)} j ${pure.values.jitter.toFixed(2)}→${harsh.values.jitter.toFixed(3)}`);
}
{
  const s = new Float32Array(44100 * 6);
  addAt(s, tone(6, [200], 0.02), 0);
  addAt(s, kick(0.95), 3);
  const before = run(s, undefined, 170);
  const after = run(s, undefined, 190);
  const energy = (m: LineModel): number => curve(m).reduce((t, v) => t + v * v, 0);
  check('a hit adds a spike to the line', energy(after) > energy(before) * 1.5, `${energy(before).toFixed(3)} → ${energy(after).toFixed(3)}`);
}
{
  const m = run(new Float32Array(44100 * 4));
  check('silence: space is black and the line is nearly flat', lum(m.style.bgMid) < 0.01 && Math.max(...curve(m).map(Math.abs)) < 0.12, `bg ${lum(m.style.bgMid).toFixed(4)}, max ${Math.max(...curve(m).map(Math.abs)).toFixed(3)}`);
}
{
  const a = curve(run(beats(120), { sensitivity: 1, seed: 1 }));
  const b = curve(run(beats(120), { sensitivity: 1, seed: 9 }));
  check('seed changes only the harmonic phases, not the character', a.some((v, i) => v !== b[i]) && Math.abs(Math.max(...a) - Math.max(...b)) < 0.25);
}
{
  const hi = run(beats(120), { sensitivity: 2, seed: 1 });
  const lo = run(beats(120), { sensitivity: 0.4, seed: 1 });
  check('sensitivity scales the reaction', hi.values.amp > lo.values.amp, `${lo.values.amp.toFixed(2)} → ${hi.values.amp.toFixed(2)}`);
}
{
  const m = run(addNoiseHits());
  const ys = curve(m);
  const colours = [m.style.bgMid, m.style.bgLeft, m.style.bgRight, m.style.line, m.style.glow, m.style.bgEdge].flat();
  check('line is finite and within the stage; colours in gamut', ys.every((v) => Number.isFinite(v) && Math.abs(v) <= 0.95) && colours.every((c) => c >= -1e-6 && c <= 1 + 1e-6));
}
function addNoiseHits(): Float32Array {
  const s = noise(8, 0.4);
  for (let i = 0; i < 16; i++) addAt(s, hat(0.6, i + 1), i * 0.5);
  return s;
}
{
  // silence -> sound -> silence: the world grows out of the line, then returns to it, gradually
  const eng = new TranslationEngine();
  const m = new LineModel();
  const music = analyse(addNoiseHits());
  const silence = analyse(new Float32Array(44100 * 30));
  const at = (frames: typeof music, n: number): number[] => {
    const out: number[] = [];
    for (let k = 0; k < frames.length; k++) {
      eng.update(frames[k].f, DT);
      m.update(frames[k].f, eng.interpretation, DT);
      if (k % n === 0) out.push(m.emergence);
    }
    return out;
  };
  const before = at(analyse(new Float32Array(44100 * 3)), 30);
  check('silence: nothing has emerged, only the line', Math.max(...before) < 0.02, `max ${Math.max(...before).toFixed(3)}`);
  const up = at(music, 30);
  check('sound: emergence rises gradually (no jump)', up[up.length - 1] > 0.3 && Math.max(...up.slice(1).map((v, i) => Math.abs(v - up[i]))) < 0.25, `end ${up[up.length - 1].toFixed(2)}`);
  const down = at(silence, 60);
  check('quiet: emergence decays back toward the line, slowly', down[down.length - 1] < 0.05 && down[2] > down[down.length - 1] && down[1] > 0.5 * up[up.length - 1] * 0.3, `${down.map((v) => v.toFixed(2)).join(' ')}`);
}
process.exit(summary());

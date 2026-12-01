import { addAt, analyse, check, hat, kick, kicksAt, last, mean, noise, rng, SR, summary, tone } from './harness';

// ---- pure tone vs noise ----
{
  const t = analyse(tone(5, [440], 0.4));
  const f = last(t);
  check('tone: high harmonicity', f.harmonicity > 0.85, `h=${f.harmonicity.toFixed(2)}`);
  check('tone: f0 ≈ 440 Hz', Math.abs(f.pitchHz - 440) < 8, `f0=${f.pitchHz.toFixed(1)}`);
  check('tone: low flatness', f.flatness < 0.2, `flat=${f.flatness.toFixed(2)}`);
  check('tone: centroid near 440 Hz', f.centroidHz > 330 && f.centroidHz < 650, `c=${f.centroidHz.toFixed(0)}Hz`);
  check('tone: low zero-crossing rate', f.zcr < 0.1, `zcr=${f.zcr.toFixed(3)}`);
}
{
  const t = analyse(noise(5, 0.3));
  const f = last(t);
  check('noise: high flatness', f.flatness > 0.85, `flat=${f.flatness.toFixed(2)}`);
  check('noise: low harmonicity', f.harmonicity < 0.35, `h=${f.harmonicity.toFixed(2)}`);
  check('noise: high zero-crossing rate', f.zcr > 0.8, `zcr=${f.zcr.toFixed(2)}`);
  check('noise: steady noise does not trigger onsets', f.onsetCount <= 3, `onsets=${f.onsetCount}`);
  check('noise: bright centroid', f.centroid > 0.6, `c=${f.centroid.toFixed(2)}`);
}
// ---- band separation ----
for (const [name, hz, key] of [['bass', 120, 'bass'], ['mid', 1500, 'mid'], ['treble', 9000, 'treble']] as const) {
  const t = analyse(tone(4, [hz], 0.5));
  const b = last(t).bands;
  const others = Object.entries(b).filter(([k]) => k !== key).map(([, v]) => v);
  check(`bands: ${name} tone drives ${key}`, b[key] > 0.7 && Math.max(...others) < 0.25, `${key}=${b[key].toFixed(2)} max-other=${Math.max(...others).toFixed(2)}`);
}
// ---- silence / room noise gate ----
{
  const f = last(analyse(noise(4, 0.0012)));
  check('gate: room noise is silent', f.signal < 0.05 && f.loudness < 0.02 && f.onsetCount === 0, `signal=${f.signal.toFixed(3)} onsets=${f.onsetCount}`);
}
// ---- rhythm ----
{
  const times = Array.from({ length: 20 }, (_, i) => 0.25 + i * 0.5);
  const fr = analyse(kicksAt(11, times));
  const f = last(fr);
  const regOf = (frames: typeof fr): number => mean(frames, (x) => x.rhythmRegularity, 7, 9.6);
  check('rhythm: 20 kicks @120 BPM → ~20 onsets', f.onsetCount >= 18 && f.onsetCount <= 22, `onsets=${f.onsetCount}`);
  check('rhythm: tempo ≈ 120 BPM', Math.abs(f.tempoBpm - 120) < 4, `bpm=${f.tempoBpm.toFixed(1)}`);
  check('rhythm: metronomic kicks → high regularity', regOf(fr) > 0.55, `reg=${regOf(fr).toFixed(2)}`);
  const lows = fr.filter((x) => x.f.onsetLow).length;
  check('rhythm: kicks are classified as low-band onsets', lows >= 16, `lowOnsets=${lows}`);

  // same number of hits at irregular intervals
  const r = rng(9);
  const irr: number[] = [];
  let tt = 0.25;
  for (let i = 0; i < 20; i++) { irr.push(tt); tt += 0.18 + r() * 0.75; }
  const fri = analyse(kicksAt(Math.max(11, tt + 1), irr));
  const regIrr = mean(fri, (x) => x.rhythmRegularity, 7, 9.6);
  check('rhythm: irregular hits → lower regularity than metronome', regIrr < regOf(fr) - 0.2, `irregular=${regIrr.toFixed(2)} vs ${regOf(fr).toFixed(2)}`);

  for (const bpm of [90, 150]) {
    const step = 60 / bpm;
    const ts = Array.from({ length: Math.floor(10 / step) }, (_, i) => 0.25 + i * step);
    const fb = last(analyse(kicksAt(11, ts)));
    check(`rhythm: tempo ≈ ${bpm} BPM`, Math.abs(fb.tempoBpm - bpm) < 5, `bpm=${fb.tempoBpm.toFixed(1)}`);
  }
}
// ---- high-band onsets (hats) ----
{
  const x = new Float32Array(Math.floor(8 * SR));
  const h = hat();
  for (let i = 0; i < 16; i++) addAt(x, h, 0.3 + i * 0.5);
  addAt(x, tone(8, [220], 0.05), 0); // faint bed so the gate is open
  const fr = analyse(x);
  const highs = fr.filter((v) => v.f.onsetHigh).length;
  check('onsets: hats register as high-band onsets', highs >= 10, `highOnsets=${highs}`);
}
// ---- loudness distinguishes quiet from loud ----
{
  const loud = mean(analyse(tone(5, [220, 330, 440], 0.6, 3)), (f) => f.loudness, 2);
  const quiet = mean(analyse(tone(5, [220, 330, 440], 0.02, 3)), (f) => f.loudness, 2);
  check('loudness: a quiet passage reads quieter than a loud one', quiet < loud - 0.2, `quiet=${quiet.toFixed(2)} loud=${loud.toFixed(2)}`);
}
// ---- sustained harmonic content vs percussive noise: harmonicity ----
{
  const pad = mean(analyse(tone(5, [196, 247, 294], 0.4, 4)), (f) => f.harmonicity, 2);
  const nz = mean(analyse(noise(5, 0.3, 4)), (f) => f.harmonicity, 2);
  check('harmonicity: chord with overtones > noise', pad > nz + 0.25, `chord=${pad.toFixed(2)} noise=${nz.toFixed(2)}`);
}
void kick;
process.exit(summary());

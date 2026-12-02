# Soundgarden (inside the Vite + React + TypeScript scaffold)

Soundgarden does not ask what your music should look like. It interprets the music and expresses it visually.

## Install (only what is missing)

```
npm i three
npm i -D @types/three
npm run dev
```

Everything else (react, react-dom, vite, typescript) is already in the scaffold. `src/App.tsx`, `src/App.css` and `src/index.css`
are replaced; `src/main.tsx`, `package.json`, `vite.config.ts`, tsconfigs and eslint config are untouched.

## From silence to a living world

Soundgarden opens in silence: a black screen with one thin horizontal line. That line is the origin of everything.

1. **Silence**: only the line, drifting almost imperceptibly. Nothing else is drawn (the world layer is not even rendered).
2. **Sound**: the line vibrates. Its shape and the colour of the space are explicit formulas of named aspects of the sound
   (`src/soundgarden/translation/lineModel.ts`, listed live in Playground → "Formulas: the line / the space").
3. **Emergence**: a slow value `emergence` (formula: `drive = 0.45·E + 0.35·activity + 0.2·W`, `smoothstep(0.12, 0.62, drive)`, rising over ~3 s, fading over ~9 s) fades in the world:
   Ribbon Bloom, Particle Garden or Generative Waves, chosen autonomously by the translation engine, growing out of the line. The line takes on the world's palette so they read as one picture.
4. **Quiet again**: emergence decays, the world dims and stops being drawn, and the picture returns to the line. Nothing resets abruptly.

| Aspect of the sound | Drives (the line and its space) |
|---|---|
| Tempo (BPM) | travel speed: ν = tempo/60, one wavelength passes per beat |
| Spectral centroid (brightness) B | number of waves k = 1+7B, harmonic roll-off, **hue of the space** (265° − 300°·B) |
| Loudness (energy E, momentary M) | height of the line, lightness of the space |
| Spectral width W | number of harmonics |
| Roughness R, flux X | angularity (sine → triangle → square), line hue offset |
| Zero-crossing rate Z | jitter on the line |
| Rhythmic irregularity I | warping of the line |
| Hits | a spike at x = 2B−1, travelling outward |
| Stability S | how slowly the hue of the space glides |
| Energy trend | direction of travel |
| Spectrum contour | height envelope along the line |

No presets and no randomness: identical audio gives an identical picture (the seed only offsets harmonic phases). The line is drawn with Canvas 2D; the world with Three.js (WebGL2 fallback).

Studio layout (after your mockup): branding top-left, Immersive Mode and Playground top-right, a **Visual Intelligence** panel (live spectrum, bass/mid/treble/energy, beat and tempo), an **Experience** panel (which expression has grown and how far), a **Now playing** card and a bottom playback bar (play/pause, seek, volume, source menu, demo).

**Honest notes on the reference images:** the flowing translucent ribbons (classical image) and angular forms (rock image) are produced by the same shaders with different generated `angularity`, `fragmentation`, `complexity` and colour; they are *not* literal copies of those images. The angular/crystalline look is a bent-ribbon approximation, not shattered-glass geometry, and the starfield/botanical richness of the mockup is not reached. These were judged only from software-rendered headless screenshots. Lucide React is not used (it is not installed and could not be installed here); the interface uses a small inline icon set.

## Architecture: four stages that only exchange plain data

```
audio capture ──▶ dsp/ ──────────▶ translation/ ───────────────────────▶ render/
(audio/)          AudioFeatures    Interpreter ▶ VisualMapper ▶ colour     SceneRenderer
Web Audio only    no DOM           MusicalInterpretation ▶ VisualParameters Three.js (+ WebGL2 fallback)
```

- `src/soundgarden/audio/` AudioContext, one active source (file, mic, tab, system, demo), AnalyserNode (no temporal smoothing). Mic/tab/system are never routed to the speakers; tracks are stopped on end.
- `src/soundgarden/dsp/` Feature extraction: 48-bin spectrum, six band energies, RMS/dB/loudness, spectral centroid/spread/rolloff/flatness, zero-crossing rate, spectral flux, onset strength + low/high onset classification, autocorrelation harmonicity/pitch, tempo and rhythmic regularity.
- `src/soundgarden/translation/` **The core.** Independent TypeScript module (no DOM, no Three.js, no Web Audio).
  - `Interpreter.ts`: features → `MusicalInterpretation` on three time scales (short ≈0.05–0.3 s transients, medium ≈1–4 s rhythm/texture, long ≈10–20 s character).
  - `mappingConfig.ts` + `VisualMapper.ts`: a declarative table, `raw = clamp01(bias + Σ w·descriptor)` with range, time constant and slew limit per parameter. No genre presets, no randomness (reproducible: same audio → same visuals; `seed` only varies layout).
  - `colour.ts`: OKLCH colour generated from the sound (centroid → lightness, spectral distribution → hue, energy → chroma, harmonic stability → hue continuity/spread, flux → transitions), gamut-mapped.
  - `EnvironmentDirector.ts`: chooses/crossfades Ribbon Bloom, Particle Garden, Generative Waves by affinity scores with dwell and hysteresis.
  - `TranslationEngine.explain()`: per-parameter contribution breakdown, shown in the Playground ("What it generates" → click a meter).
  - `types.ts`: `Interpreter` and `VisualMapper` interfaces; an ML interpreter can be swapped in via `new TranslationEngine({ interpreter })`.
- `src/soundgarden/render/` Shaders consume one shared uniform block, so all three environments are driven by the same parameters. Three.js backend (lazy import) with a raw WebGL2 fallback backend.
- `src/soundgarden/ui/` React. Per-frame values never go through React state (DOM refs / `runtime.onFrame`). Playground overrides are optional: Autonomous is the default; pins can be released individually; palette override is labelled experimental.

Modes: **Immersive** (full screen, HUD appears on movement, Esc/I to leave) and **Playground** (panel with sound source, live inspector, overrides). Keys: I, H, 1–4, Space.

## Status

Implemented and tested in this sandbox:
- DSP feature extraction: 24 unit tests (tone f0/flatness, band separation, gate, tempo 90/120/150 BPM, onsets, harmonicity).
- Line model: 16 unit tests (emergence up and down, tempo→speed, brightness→waves and hue, loudness→height and lightness, noise→angularity/jitter, hits→spike, silence→black and flat, reproducibility, gamut).
- Translation engine: 22 unit tests (reproducibility, music → visual relationships, colour, transient decay, smooth change, silence relaxation, 3000 random frames finite/in gamut, every override).
- Real app bundle in Chrome (headless, WebGL2 backend): hero, playground, all three environments, demo, audio file (play/seek/onsets/tempo ≈118 BPM for a 120 BPM fixture), microphone with Chrome's fake device, stop, immersive enter/leave, resize to phone width, no console errors (`tests/e2e/run_e2e.py`, 18/18, including silence → sound → silence).

Not verified (be aware):
- **The Three.js backend (the world layer) has never run**: `three` is not installable in the sandbox, so tests used the WebGL2 fallback, which draws the same shaders. `npm i three` then run the app; if Three fails the app falls back to WebGL2 automatically and says why.
- `tsc` was checked against hand-written shims for react/react-dom and without `three` types; run `npm run build` after installing `@types/three` to get the real check. ESLint was not run.
- **Tab and system audio capture were not tested with real capture** (headless Chrome has no display). The code path from a `getDisplayMedia` audio track onward is the same as the mic's. Expected browser behaviour: Chromium desktop offers tab audio; system audio mainly Windows/ChromeOS Chromium; Firefox/Safari neither.
- Physical microphone, mobile devices, Safari/Firefox, and long-run performance were not tested. Visual quality was judged only from headless software-rendered screenshots.

Planned / not built: ML-based interpreter (the interface exists), playlists/accounts/social (out of scope), recording/export, saving presets.

## Microphone level

The mic has an adaptive input gain (up to +36 dB, targets peaks near -20 dBFS, never amplifies noise below about -62 dBFS) and an on-screen input-level meter. Verified with Chrome's fake mic playing a very quiet voice-like WAV (`tests/e2e/run_mic.py`). Not verified on a physical microphone.

## Tests

```
node tests/run-unit.mjs tests/unit/dsp.test.ts
node tests/run-unit.mjs tests/unit/translation.test.ts
node tests/run-unit.mjs tests/unit/line.test.ts
node tests/e2e/build-app.mjs dist-e2e && python3 tests/e2e/run_e2e.py dist-e2e shots   # needs Playwright + Chrome
```
(`tests/shims`, `tests/support/three-stub.js` and `tsconfig.verify.json` exist only for the sandbox check.)

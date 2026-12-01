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
- Translation engine: 22 unit tests (reproducibility, music → visual relationships, colour, transient decay, smooth change, silence relaxation, 3000 random frames finite/in gamut, every override).
- Real app bundle in Chrome (headless, WebGL2 backend): hero, playground, all three environments, demo, audio file (play/seek/onsets/tempo ≈118 BPM for a 120 BPM fixture), microphone with Chrome's fake device, stop, immersive enter/leave, resize to phone width, no console errors (`tests/e2e/run_e2e.py`, 16/16).

Not verified (be aware):
- **The Three.js backend has never run**: `three` is not installable in the sandbox, so tests used the WebGL2 fallback, which draws the same shaders. `npm i three` then run the app; if Three fails the app falls back to WebGL2 automatically and says why.
- `tsc` was checked against hand-written shims for react/react-dom and without `three` types; run `npm run build` after installing `@types/three` to get the real check. ESLint was not run.
- **Tab and system audio capture were not tested with real capture** (headless Chrome has no display). The code path from a `getDisplayMedia` audio track onward is the same as the mic's. Expected browser behaviour: Chromium desktop offers tab audio; system audio mainly Windows/ChromeOS Chromium; Firefox/Safari neither.
- Physical microphone, mobile devices, Safari/Firefox, and long-run performance were not tested. Visual quality was judged only from headless software-rendered screenshots.

Planned / not built: ML-based interpreter (the interface exists), playlists/accounts/social (out of scope), recording/export, saving presets.

## Tests

```
node tests/run-unit.mjs tests/unit/dsp.test.ts
node tests/run-unit.mjs tests/unit/translation.test.ts
node tests/e2e/build-app.mjs dist-e2e && python3 tests/e2e/run_e2e.py dist-e2e shots   # needs Playwright + Chrome
```
(`tests/shims`, `tests/support/three-stub.js` and `tsconfig.verify.json` exist only for the sandbox check.)

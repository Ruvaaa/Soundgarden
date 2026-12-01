// Bundles a TS test with esbuild and runs it in Node:  node tests/run-unit.mjs tests/unit/dsp.test.ts
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const require = createRequire(import.meta.url);
let esbuild;
for (const p of ['esbuild', '/opt/npm-tools/node_modules/esbuild']) { try { esbuild = require(p); break; } catch { /* try next */ } }
if (!esbuild) throw new Error('esbuild not found (it ships with Vite).');
const entry = process.argv[2];
const out = path.join(mkdtempSync(path.join(tmpdir(), 'sgtest-')), 'test.cjs');
esbuild.buildSync({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', outfile: out, logLevel: 'error' });
try { execFileSync('node', [out], { stdio: 'inherit' }); } catch (e) { process.exit(e.status ?? 1); }

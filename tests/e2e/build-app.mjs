// Bundles the REAL app (src/main.tsx) with esbuild for the browser tests, without Vite.
// `three` is aliased to a stub (the package is not installed in the sandbox), so the app takes its WebGL2 fallback path.
// Usage: node tests/e2e/build-app.mjs <outDir>
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
let esbuild;
for (const p of ['esbuild', '/opt/npm-tools/node_modules/esbuild']) { try { esbuild = require(p); break; } catch { /* next */ } }
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.resolve(process.argv[2] ?? 'dist-e2e');
mkdirSync(out, { recursive: true });
const useStub = !process.env.REAL_THREE;
esbuild.buildSync({
  entryPoints: [path.join(root, 'src/main.tsx')], bundle: true, format: 'esm', outdir: out, target: 'es2022', jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"development"' }, nodePaths: ['/opt/npm-tools/node_modules'],
  alias: useStub ? { three: path.join(root, 'tests/support/three-stub.js') } : {}, logLevel: 'warning', loader: { '.png': 'dataurl', '.svg': 'dataurl' },
});
writeFileSync(path.join(out, 'index.html'), '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="main.css"></head><body><div id="root"></div><script type="module" src="main.js"></script></body></html>');
console.log('built', out);

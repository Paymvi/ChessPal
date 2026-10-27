// Copies the single-threaded "lite" Stockfish WASM build out of node_modules into
// public/engine so Vite serves it as a static asset (and Vercel deploys it).
// The single-threaded build needs no SharedArrayBuffer / cross-origin isolation,
// which is what makes it work on iOS Safari and any static host.
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkgDir = dirname(require.resolve('stockfish/package.json'));
const { buildVersion } = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));

const base = `stockfish-${buildVersion}-lite-single`;
const outDir = join(root, 'public', 'engine');
mkdirSync(outDir, { recursive: true });

// The worker script derives its .wasm URL from its own file name, so both files
// keep the same stem. Names are stable so src/engine/createWorker.ts can reference them.
const files = [
  [`bin/${base}.js`, 'stockfish.js'],
  [`bin/${base}.wasm`, 'stockfish.wasm'],
  ['Copying.txt', 'STOCKFISH-LICENSE.txt'],
];

for (const [from, to] of files) {
  const src = join(pkgDir, from);
  if (!existsSync(src)) {
    console.error(`[engine:copy] missing ${src} — is the "stockfish" package installed?`);
    process.exit(1);
  }
  copyFileSync(src, join(outDir, to));
}
console.log(`[engine:copy] Stockfish ${buildVersion} (lite, single-threaded) -> public/engine/`);

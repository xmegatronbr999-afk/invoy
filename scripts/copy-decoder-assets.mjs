// scripts/copy-decoder-assets.mjs
// Copies the Draco + KTX2/Basis transcoder binaries shipped with three.js into
// public/vendor so the GLTFLoader can decode compressed geometry / textures
// fully offline (PWA-friendly, no external CDN at runtime).
//
// This runs as a postinstall hook. It is intentionally defensive: if three.js
// is not present yet (e.g. offline install) it simply warns and exits 0 so it
// never breaks `npm install`.

import { existsSync, mkdirSync, readdirSync, copyFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const threeLibs = join(root, 'node_modules', 'three', 'examples', 'jsm', 'libs');
const outRoot = join(root, 'public', 'vendor');

function copyDir(src, dest) {
  if (!existsSync(src)) return false;
  mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(src)) {
    const s = join(src, entry);
    const d = join(dest, entry);
    if (statSync(s).isDirectory()) {
      copyDir(s, d);
    } else {
      copyFileSync(s, d);
    }
  }
  return true;
}

function main() {
  if (!existsSync(threeLibs)) {
    console.warn('[copy-decoder-assets] three.js libs not found — skipping (will retry on next install).');
    process.exit(0);
  }

  mkdirSync(outRoot, { recursive: true });

  const draco = join(threeLibs, 'draco');
  const basis = join(threeLibs, 'basis');
  const meshopt = join(threeLibs, 'meshopt_decoder.module.js');

  let copied = 0;
  if (copyDir(draco, join(outRoot, 'draco'))) copied++;
  if (copyDir(basis, join(outRoot, 'basis'))) copied++;
  if (existsSync(meshopt)) {
    copyFileSync(meshopt, join(outRoot, 'meshopt_decoder.module.js'));
    copied++;
  }

  if (copied === 0) {
    console.warn('[copy-decoder-assets] No decoder assets found in three.js libs.');
  } else {
    console.log(`[copy-decoder-assets] Copied ${copied} decoder asset set(s) to public/vendor.`);
  }
}

main();

// Génère les icônes PNG de l'application (PWA) à partir du motif du favicon.
// Usage : node scripts/prepare-icons.mjs   → src/assets/img/app-icon-*.png + apple-touch-icon.png
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const outDir = path.join(root, 'src', 'assets', 'img');
fs.mkdirSync(outDir, { recursive: true });

async function loadSharp() {
  try { return (await import('sharp')).default; } catch {}
  const require = createRequire(path.join(root, 'scripts', 'noop.js'));
  const candidates = [
    path.resolve(root, '..', 'tools', 'node_modules', 'sharp'),
    path.resolve(root, 'node_modules', 'sharp'),
  ];
  for (const c of candidates) if (fs.existsSync(c)) return require(c);
  throw new Error('sharp introuvable (npm i -D sharp ou dossier tools/node_modules).');
}

// Motif : fond encre, soleil et vagues (même dessin que favicon.svg / login-sun).
function motif({ rx = 14, scale = 1 } = {}) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffd97a"/><stop offset=".55" stop-color="#f2b33d"/><stop offset="1" stop-color="#d98c1b"/>
    </linearGradient>
  </defs>
  <rect width="64" height="64" rx="${rx}" fill="#17120e"/>
  <g transform="translate(32 32) scale(${scale}) translate(-32 -32)">
    <circle cx="32" cy="32" r="24" fill="url(#g)"/>
    <circle cx="32" cy="26" r="8" fill="#3a2406"/>
    <path d="M15 39c4.2-3 8.4-3 12.6 0s8.4 3 12.6 0 8.4-3 12.6 0" fill="none" stroke="#3a2406" stroke-width="3.4" stroke-linecap="round"/>
    <path d="M19 47c3.4-2.2 6.8-2.2 10.2 0s6.8 2.2 10.2 0 6.8-2.2 10.2 0" fill="none" stroke="#3a2406" stroke-width="3" stroke-linecap="round" opacity=".55"/>
  </g>
</svg>`;
}

const icons = [
  { file: 'app-icon-192.png', size: 192, svg: motif({ rx: 14 }) },
  { file: 'app-icon-512.png', size: 512, svg: motif({ rx: 14 }) },
  // maskable : fond plein (pas de coins transparents) et motif réduit dans la zone sûre (80 %)
  { file: 'app-icon-maskable-512.png', size: 512, svg: motif({ rx: 0, scale: 0.78 }) },
  // iOS applique lui-même le masque arrondi : fond plein
  { file: 'apple-touch-icon.png', size: 180, svg: motif({ rx: 0 }) },
];

const sharp = await loadSharp();
for (const it of icons) {
  const out = path.join(outDir, it.file);
  await sharp(Buffer.from(it.svg)).resize(it.size, it.size).png({ compressionLevel: 9 }).toFile(out);
  console.log('  ' + it.file + ' (' + it.size + '×' + it.size + ', ' + Math.round(fs.statSync(out).size / 1024 * 10) / 10 + ' Ko)');
}
console.log('Icônes PWA générées dans src/assets/img/');

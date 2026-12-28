// Optimise les photos réelles du dossier ../assets/site vers src/assets/img (WebP + cover OG).
// Usage : node scripts/prepare-images.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const srcDir = path.resolve(root, '..', 'assets', 'site');
const outDir = path.join(root, 'src', 'assets', 'img');
fs.mkdirSync(outDir, { recursive: true });

async function loadSharp() {
  try { return (await import('sharp')).default; } catch {}
  const require = createRequire(path.join(root, 'scripts', 'noop.js'));
  const candidates = [
    path.resolve(root, '..', 'tools', 'node_modules', 'sharp'),
    path.resolve(root, 'node_modules', 'sharp'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return require(c);
  }
  throw new Error('sharp introuvable (npm i -D sharp ou dossier tools/node_modules).');
}

const sharp = await loadSharp();

const pool = [
  ['site_15.jpg', 'hero-pool'],
  ['site_02.jpg', 'pool-sunset'],
  ['site_00.jpg', 'pool-house'],
];
const squares = [
  ['site_03.jpg', 'dish-burger'],
  ['site_04.jpg', 'dish-pizza'],
  ['site_05.jpg', 'dish-fish'],
  ['site_06.jpg', 'dish-cameron'],
  ['site_07.jpg', 'dish-mixgrill'],
  ['site_08.jpg', 'dish-yassa'],
];
const drinks = [
  ['site_09.jpg', 'drink-mojito'],
  ['site_10.jpg', 'drink-strawberry'],
  ['site_11.jpg', 'drink-mango'],
  ['site_12.jpg', 'drink-sunrise'],
  ['site_13.jpg', 'drink-bissap'],
  ['site_14.jpg', 'drink-duo'],
];

const report = [];
const info = (f) => { const s = fs.statSync(path.join(outDir, f)); report.push(`${f.padEnd(28)} ${(s.size / 1024).toFixed(1).padStart(7)} Ko`); };

for (const [src, name] of pool) {
  const input = path.join(srcDir, src);
  await sharp(input).resize({ width: 1400, withoutEnlargement: true }).webp({ quality: 78 }).toFile(path.join(outDir, `${name}.webp`));
  info(`${name}.webp`);
  await sharp(input).resize({ width: 800, withoutEnlargement: true }).webp({ quality: 74 }).toFile(path.join(outDir, `${name}-sm.webp`));
  info(`${name}-sm.webp`);
}
for (const [src, name] of [...squares, ...drinks]) {
  const input = path.join(srcDir, src);
  await sharp(input).resize({ width: 640, withoutEnlargement: true }).webp({ quality: 80 }).toFile(path.join(outDir, `${name}.webp`));
  info(`${name}.webp`);
}
// Affiche BelleView (fond du héros de la carte) : on ne garde que le haut (piscine, logo, cocktails)
// et on coupe juste avant « Évadez-vous au rythme des vagues » (ligne 1060 sur 1600).
const flyer = path.join(srcDir, 'site_flyer.jpg');
if (fs.existsSync(flyer)) {
  const flyerMeta = await sharp(flyer).metadata();
  const cut = { left: 0, top: 0, width: flyerMeta.width, height: Math.round(flyerMeta.height * (1060 / 1600)) };
  await sharp(flyer).extract(cut).webp({ quality: 80, effort: 5 }).toFile(path.join(outDir, 'hero-flyer-bg.webp'));
  info('hero-flyer-bg.webp');
  await sharp(flyer).extract(cut).resize({ width: 800 }).webp({ quality: 76, effort: 5 }).toFile(path.join(outDir, 'hero-flyer-bg-sm.webp'));
  info('hero-flyer-bg-sm.webp');
}

await sharp(path.join(srcDir, 'site_15.jpg')).resize(1200, 630, { fit: 'cover', position: 'attention' }).jpeg({ quality: 82, mozjpeg: true }).toFile(path.join(outDir, 'og-cover.jpg'));
info('og-cover.jpg');

console.log(report.join('\n'));

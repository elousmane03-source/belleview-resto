// BelleView Resto — build statique (aucun framework)
// Usage : node scripts/build.mjs   → génère dist/ + functions/_lib/catalog.js
//   dist/index.html            carte + commande (table choisie au moment de commander)
//   dist/t/<n>.html            carte avec table pré-remplie (cible des QR codes : /t/<n>)
//   dist/merci.html            suivi de commande en direct
//   dist/paiement.html         page de paiement (mode démo ; en direct : redirection Wave / Orange Money)
//   dist/admin.html            tableau de bord caisse / propriétaire
//   dist/404.html, robots.txt, sitemap.xml, manifest, favicon, _headers
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const src = path.join(root, 'src');
const dist = path.join(root, 'dist');
const functionsLib = path.join(root, 'functions', '_lib');

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const menu = readJson(path.join(src, 'data', 'menu.json'));
const site = readJson(path.join(src, 'data', 'site.json'));
const tablesCfg = readJson(path.join(src, 'data', 'tables.json'));

const YEAR = new Date().getFullYear();
const ORIGIN = String(site.url || 'https://belleview-resto.pages.dev').replace(/\/+$/, '');
const TABLE_FIRST = Math.max(1, Number(tablesCfg.first) || 1);
const TABLE_LAST = Math.max(TABLE_FIRST, Number(tablesCfg.last) || 20);
const TABLE_MAX = Math.max(TABLE_LAST, Number(tablesCfg.max) || 200);
const TABLE_LIST = Array.from({ length: TABLE_LAST }, (_, i) => i + 1);

/* ------------------------------------------------------------------ utils */
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, ' ').replace(/\s+/g, ' ').trim();
const moneyFr = (n) => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f') + '\u00a0F';
// JSON sûr à l'intérieur d'une balise <script>
const scriptJson = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const fill = (tpl, map) => tpl.replace(/%%([A-Z_]+)%%/g, (m, k) => (Object.prototype.hasOwnProperty.call(map, k) ? map[k] : m));

function write(rel, content) {
  const file = path.join(dist, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return file;
}
function copyFile(from, rel) {
  const file = path.join(dist, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.copyFileSync(from, file);
}
function copyDirFiles(fromDir, toRel, exts) {
  for (const name of fs.readdirSync(fromDir)) {
    const full = path.join(fromDir, name);
    if (!fs.statSync(full).isFile()) continue;
    if (exts && !exts.some((e) => name.endsWith(e))) continue;
    copyFile(full, path.join(toRel, name).replace(/\\/g, '/'));
  }
}

/* ------------------------------------------------------------------ clean */
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });

/* ------------------------------------------------------ copie des assets */
copyDirFiles(path.join(src, 'assets', 'img'), 'assets/img');
copyDirFiles(path.join(src, 'assets', 'fonts'), 'assets/fonts');
copyDirFiles(path.join(src, 'assets', 'css'), 'assets/css', ['.css']);
for (const f of ['i18n.js', 'app.js', 'track.js', 'admin.js', 'pwa.js', '404.js']) copyFile(path.join(src, 'assets', 'js', f), 'assets/js/' + f);
copyFile(path.join(src, 'assets', 'js', 'vendor', 'qrcode.js'), 'assets/js/vendor/qrcode.js');
copyFile(path.join(src, 'sw.js'), 'sw.js');

/* --------------------------------------------------------- données client */
const sitePublic = {
  name: `${site.name} ${site.suffix}`,
  url: ORIGIN + '/',
  phone: site.phone,
  phoneHref: site.phoneHref,
  whatsapp: site.whatsapp,
  hoursShort: site.hoursShort,
  address: site.address,
  mapsUrl: site.mapsUrl,
  currency: site.currency,
};
write('assets/js/site-data.js',
  '/* Généré par scripts/build.mjs — ne pas modifier à la main. */\n' +
  'window.BV_SITE = ' + scriptJson(sitePublic) + ';\n' +
  'window.BV_TABLES = ' + scriptJson(TABLE_LIST) + ';\n' +
  'window.BV_DEFAULT_LANG = "fr";\n'
);

const menuPublic = {
  categories: menu.categories.map((c) => ({
    id: c.id,
    fr: { name: c.fr.name, sub: c.fr.sub || '' },
    en: { name: c.en.name, sub: c.en.sub || '' },
    ...(c.note ? { note: { fr: c.note.fr, en: c.note.en } } : {}),
    ...(c.noPrice ? { noPrice: true } : {}),
    items: c.items.map((it) => ({
      id: it.id,
      price: it.price == null ? null : it.price,
      signature: !!it.signature,
      veg: !!it.veg,
      photo: it.photo || null,
      fr: { name: it.fr.name, desc: it.fr.desc || '', ...(it.fr.priceText ? { priceText: it.fr.priceText } : {}) },
      en: { name: it.en.name, desc: it.en.desc || '', ...(it.en.priceText ? { priceText: it.en.priceText } : {}) },
    })),
  })),
};
write('assets/js/menu-data.js', '/* Généré par scripts/build.mjs à partir de src/data/menu.json. */\nwindow.BV_MENU = ' + scriptJson(menuPublic) + ';\n');

/* ---------------------------------------- catalogue serveur (prix sûrs) */
const catalog = {};
for (const c of menu.categories) {
  for (const it of c.items) {
    if (typeof it.price === 'number' && Number.isInteger(it.price) && it.price > 0) {
      catalog[it.id] = { name_fr: it.fr.name, name_en: it.en.name, price: it.price };
    }
  }
}
fs.mkdirSync(functionsLib, { recursive: true });
fs.writeFileSync(path.join(functionsLib, 'catalog.js'),
  '/* Généré par scripts/build.mjs à partir de src/data/menu.json — source de vérité des prix côté serveur.\n' +
  '   Ne pas modifier à la main : relancer `npm run build` après toute modification de la carte. */\n' +
  'export const TABLE_MAX = ' + TABLE_MAX + ';\n' +
  'export const ITEMS = ' + JSON.stringify(catalog, null, 0) + ';\n'
);

/* ---------------------------------------------------- pré-rendu de la carte */
const ICON_PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
const ICON_SPARKLE = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l1.9 6.1L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.9L12 2z"/></svg>';
const ICON_LEAF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 19c0-8 5-13 14-13 0 9-5 14-13 14"/><path d="M5 19c3-5 7-8 11-9.5"/></svg>';

// Même balisage que src/assets/js/app.js (FR) pour que le client prenne le relais sans changement visuel.
function itemHtml(it, cat) {
  const tr = it.fr;
  const photo = it.photo ? '/assets/img/' + encodeURIComponent(it.photo) + '.webp' : '';
  const search = norm([it.fr.name, it.fr.desc, it.en.name, it.en.desc, cat.fr.name, cat.en.name].join(' '));
  const canAdd = it.price != null;
  const classes = 'item' + (photo ? ' has-media' : '') + (canAdd ? '' : ' item--no-add');
  let tags = '';
  if (it.signature || it.veg) {
    tags = '<div class="item-tags">' +
      (it.signature ? '<span class="tag tag--sig">' + ICON_SPARKLE + 'Signature</span>' : '') +
      (it.veg ? '<span class="tag tag--veg">' + ICON_LEAF + 'Végétarien</span>' : '') +
      '</div>';
  }
  const price = it.price != null
    ? '<span class="item-price">' + esc(moneyFr(it.price)) + '</span>'
    : '<span class="item-price item-price--ask">' + esc(it.fr.priceText || 'Prix à confirmer') + '</span>';
  return '<article class="' + classes + '" data-item="' + esc(it.id) + '" data-cat="' + esc(cat.id) + '" data-sig="' + (it.signature ? '1' : '0') + '" data-search="' + esc(search) + '">' +
    (photo ? '<div class="item-media"><img src="' + photo + '" alt="' + esc(tr.name) + '" width="92" height="92" loading="lazy" decoding="async"></div>' : '') +
    '<div class="item-body">' +
      '<div class="item-top"><h3 class="item-name">' + esc(tr.name) + '</h3><span class="item-dots" aria-hidden="true"></span>' + price + '</div>' +
      (tr.desc ? '<p class="item-desc">' + esc(tr.desc) + '</p>' : '') + tags +
    '</div>' +
    (canAdd ? '<button class="add-btn" type="button" data-add="' + esc(it.id) + '" aria-label="' + esc('Ajouter ' + tr.name + ' à ma commande') + '">' + ICON_PLUS + '</button>' : '') +
  '</article>';
}

function renderMenu() {
  return menu.categories.map((cat, i) =>
    '<section class="menu-sec" data-cat="' + esc(cat.id) + '" aria-labelledby="sec-' + esc(cat.id) + '">' +
      '<header class="sec-head">' +
        '<span class="sec-num">' + String(i + 1).padStart(2, '0') + '</span>' +
        '<div class="sec-titles"><p class="sec-kicker">' + esc(cat.fr.sub || '') + '</p><h2 class="sec-title" id="sec-' + esc(cat.id) + '">' + esc(cat.fr.name) + '</h2></div>' +
        (cat.note ? '<span class="sec-note">' + esc(cat.note.fr) + '</span>' : '') +
      '</header>' +
      '<div class="items">' + cat.items.map((it) => itemHtml(it, cat)).join('') + '</div>' +
    '</section>'
  ).join('');
}

/* Sélection « signatures » : mêmes plats réels et même balisage que renderSigs() dans app.js (FR). */
const SIG_CARDS = ['pizza-belleview', 'cameron-grillee', 'cocktail-sunrise', 'mix-grill-terre', 'mojito-classique'];
const SIG_LIST = ['salade-belleview', 'thieboudienne-rouge', 'moelleux-chocolat'];
const ALL_ITEMS = {};
for (const c of menu.categories) for (const it of c.items) ALL_ITEMS[it.id] = { ...it, catRef: c };

function sigAddBtn(it, cls) {
  return '<button class="' + cls + '" type="button" data-add="' + esc(it.id) + '" aria-label="' + esc('Ajouter ' + it.fr.name + ' à ma commande') + '">' + ICON_PLUS + '</button>';
}
function sigCardHtml(id, idx) {
  const it = ALL_ITEMS[id];
  if (!it) return '';
  const photo = it.photo ? '/assets/img/' + encodeURIComponent(it.photo) + '.webp' : '';
  return '<article class="sig-card sig-card--' + (idx + 1) + '" data-sig-id="' + esc(id) + '">' +
    (photo ? '<div class="sig-media"><img src="' + photo + '" alt="' + esc(it.fr.name) + '" width="600" height="600" loading="lazy" decoding="async"></div>' : '') +
    '<div class="sig-body">' +
      '<p class="sig-cat">' + esc(it.catRef.fr.name) + '</p>' +
      '<h3 class="sig-name">' + esc(it.fr.name) + '</h3>' +
      (it.fr.desc ? '<p class="sig-desc">' + esc(it.fr.desc) + '</p>' : '') +
      '<div class="sig-foot"><span class="sig-price">' + esc(moneyFr(it.price)) + '</span>' + sigAddBtn(it, 'sig-add') + '</div>' +
    '</div>' +
  '</article>';
}
function sigRowHtml(id) {
  const it = ALL_ITEMS[id];
  if (!it) return '';
  return '<li class="sig-li" data-sig-id="' + esc(id) + '">' +
    '<div class="sig-li-main">' +
      '<p class="sig-cat">' + esc(it.catRef.fr.name) + '</p>' +
      '<div class="sig-top"><h3 class="sig-name">' + esc(it.fr.name) + '</h3><span class="item-dots" aria-hidden="true"></span><span class="sig-price">' + esc(moneyFr(it.price)) + '</span></div>' +
      (it.fr.desc ? '<p class="sig-desc">' + esc(it.fr.desc) + '</p>' : '') +
    '</div>' +
    sigAddBtn(it, 'sig-add sig-add--line') +
  '</li>';
}
function renderSigs() {
  return SIG_CARDS.map(sigCardHtml).join('') + '<div class="sig-listwrap"><ul class="sig-list">' + SIG_LIST.map(sigRowHtml).join('') + '</ul></div>';
}

/* Ballet des signatures : mêmes plats réels et même balisage que renderBallet() dans app.js (FR). */
const BALLET_IDS = ['pizza-belleview', 'cameron-grillee', 'cocktail-sunrise', 'mix-grill-terre', 'daurade-grillee', 'mojito-classique', 'hamburger', 'smoothie-mangue-passion'];
function balItemHtml(id) {
  const it = ALL_ITEMS[id];
  if (!it) return '';
  const photo = it.photo ? '/assets/img/' + encodeURIComponent(it.photo) + '.webp' : '';
  return '<div class="bal-item' + (id === 'pizza-belleview' ? ' bal-item--center' : '') + '" data-bal="' + esc(id) + '">' +
    '<div class="bal-disc">' + (photo ? '<img src="' + photo + '" alt="' + esc(it.fr.name) + '" width="600" height="600" loading="lazy" decoding="async">' : '') + '</div>' +
  '</div>';
}
function balTagHtml(id) {
  const it = ALL_ITEMS[id];
  if (!it) return '';
  return '<div class="bal-tag" data-bal="' + esc(id) + '"><span class="bal-name">' + esc(it.fr.name) + '</span><span class="bal-price">' + esc(moneyFr(it.price)) + '</span></div>';
}
const PRERENDER_BALLET = BALLET_IDS.map(balItemHtml).join('');
const PRERENDER_BALLET_TAGS = BALLET_IDS.map(balTagHtml).join('');
const PRERENDER_BALLET_CAPTION = esc(ALL_ITEMS[BALLET_IDS[0]].fr.name + ' · ' + moneyFr(ALL_ITEMS[BALLET_IDS[0]].price));

function jsonLd() {
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'Restaurant',
    '@id': ORIGIN + '/#restaurant',
    name: 'BelleView Resto',
    url: ORIGIN + '/',
    image: ORIGIN + '/assets/img/og-cover.jpg',
    telephone: site.phone,
    servesCuisine: ['Sénégalaise', 'Française', 'Pizzas', 'Poissons & crustacés', 'Grillades'],
    address: {
      '@type': 'PostalAddress',
      streetAddress: site.plusCode ? 'Sendou (' + site.plusCode + ')' : 'Sendou',
      addressLocality: 'Sendou, Petite Côte',
      addressRegion: 'Dakar',
      addressCountry: 'SN',
    },
    hasMap: site.mapsUrl,
    openingHours: 'Mo-Su 10:00-19:00',
    priceRange: 'FCFA',
    currenciesAccepted: 'XOF',
    paymentAccepted: 'Espèces, Wave, Orange Money',
    acceptsReservations: false,
    hasMenu: {
      '@type': 'Menu',
      name: 'La carte BelleView Resto',
      inLanguage: 'fr',
      hasMenuSection: menu.categories.map((c) => ({
        '@type': 'MenuSection',
        name: c.fr.name,
        ...(c.fr.sub ? { description: c.fr.sub } : {}),
        hasMenuItem: c.items.map((it) => {
          const o = { '@type': 'MenuItem', name: it.fr.name };
          if (it.fr.desc) o.description = it.fr.desc;
          if (it.price != null) o.offers = { '@type': 'Offer', price: String(it.price), priceCurrency: 'XOF' };
          if (it.veg) o.suitableForDiet = 'https://schema.org/VegetarianDiet';
          return o;
        }),
      })),
    },
  };
  if (site.rating && site.rating.value && site.rating.count) {
    ld.aggregateRating = { '@type': 'AggregateRating', ratingValue: site.rating.value, reviewCount: site.rating.count };
  }
  return scriptJson(ld);
}

const indexTpl = fs.readFileSync(path.join(src, 'index.html'), 'utf8');
const PRERENDER = renderMenu();
const PRERENDER_SIGS = renderSigs();
const JSONLD = jsonLd();

function menuPage(table) {
  const canonical = ORIGIN + (table ? '/t/' + table : '/');
  const title = table
    ? `Table ${table} — La carte & commande · BelleView Resto`
    : 'La carte & commande à table — BelleView Resto · Sendou, Dakar';
  const desc = table
    ? `Table ${table} — commandez directement depuis votre table chez BelleView Resto (Sendou, Petite Côte, Dakar) : carte complète, commande envoyée en caisse, paiement Wave, Orange Money ou sur place.`
    : 'Découvrez la carte de BelleView Resto à Sendou (Petite Côte, Dakar) et commandez directement depuis votre table : petit-déjeuner, pizzas, poissons, grillades, cocktails. Paiement Wave, Orange Money ou sur place.';
  return fill(indexTpl, {
    TITLE: esc(title),
    DESC: esc(desc),
    CANONICAL: esc(canonical),
    ORIGIN: esc(ORIGIN),
    JSONLD,
    TABLE: table ? String(table) : '',
    PRERENDER,
    SIGS: PRERENDER_SIGS,
    BALLET: PRERENDER_BALLET,
    BALLET_TAGS: PRERENDER_BALLET_TAGS,
    BALLET_CAPTION: PRERENDER_BALLET_CAPTION,
    YEAR: String(YEAR),
  });
}

write('index.html', menuPage(null));
for (let n = TABLE_FIRST; n <= TABLE_LAST; n++) write('t/' + n + '.html', menuPage(n));

/* -------------------------------------------------- autres pages & fichiers */
for (const [from, to] of [['merci.html', 'merci.html'], ['paiement.html', 'paiement.html'], ['404.html', '404.html'], ['admin.html', 'admin.html']]) {
  write(to, fill(fs.readFileSync(path.join(src, from), 'utf8'), { YEAR: String(YEAR), ORIGIN: esc(ORIGIN) }));
}

write('favicon.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffd97a"/><stop offset=".55" stop-color="#f2b33d"/><stop offset="1" stop-color="#d98c1b"/>
    </linearGradient>
  </defs>
  <circle cx="32" cy="32" r="32" fill="#18130f"/>
  <circle cx="32" cy="32" r="24" fill="url(#g)"/>
  <circle cx="32" cy="26" r="8" fill="#3a2406"/>
  <path d="M15 39c4.2-3 8.4-3 12.6 0s8.4 3 12.6 0 8.4-3 12.6 0" fill="none" stroke="#3a2406" stroke-width="3.4" stroke-linecap="round"/>
  <path d="M19 47c3.4-2.2 6.8-2.2 10.2 0s6.8 2.2 10.2 0 6.8-2.2 10.2 0" fill="none" stroke="#3a2406" stroke-width="3" stroke-linecap="round" opacity=".55"/>
</svg>
`);

const PWA_ICONS = [
  { src: '/assets/img/app-icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
  { src: '/assets/img/app-icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
  { src: '/assets/img/app-icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  { src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
];

write('manifest.webmanifest', JSON.stringify({
  id: '/',
  name: 'BelleView Resto — Carte & commande',
  short_name: 'BelleView',
  description: 'La carte et la commande à table de BelleView Resto (Sendou, Dakar).',
  lang: 'fr',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  background_color: '#fbf7ef',
  theme_color: '#18130f',
  icons: PWA_ICONS,
}, null, 2) + '\n');

// Application séparée pour l'équipe : s'installe sur l'écran d'accueil (téléphone, tablette, ordinateur)
// et s'ouvre directement sur le tableau de bord /admin.
write('admin.webmanifest', JSON.stringify({
  id: '/admin',
  name: 'BelleView Admin — Caisse & tableau de bord',
  short_name: 'BelleView Admin',
  description: 'Caisse, commandes en direct, statistiques et QR codes des tables — BelleView Resto.',
  lang: 'fr',
  start_url: '/admin',
  scope: '/admin',
  display: 'standalone',
  orientation: 'any',
  background_color: '#17120e',
  theme_color: '#17120e',
  icons: PWA_ICONS,
}, null, 2) + '\n');

write('robots.txt', `User-agent: *
Allow: /
Disallow: /admin.html
Disallow: /admin
Disallow: /merci.html
Disallow: /merci
Disallow: /paiement.html
Disallow: /paiement
Disallow: /api/

Sitemap: ${ORIGIN}/sitemap.xml
`);

const urls = ['<url><loc>' + ORIGIN + '/</loc><changefreq>weekly</changefreq><priority>1.0</priority></url>'];
for (let n = TABLE_FIRST; n <= TABLE_LAST; n++) {
  urls.push('<url><loc>' + ORIGIN + '/t/' + n + '</loc><changefreq>monthly</changefreq><priority>0.3</priority></url>');
}
write('sitemap.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  ' + urls.join('\n  ') + '\n</urlset>\n');

// CSP stricte : aucun script inline exécutable (les scripts sont externes et servis par le site).
// Seul le bloc de données JSON-LD (application/ld+json, non exécuté) est autorisé par son empreinte SHA-256.
const JSONLD_HASH = crypto.createHash('sha256').update(JSONLD, 'utf8').digest('base64');
const CSP = [
  "default-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self' 'sha256-" + JSONLD_HASH + "'",
  "connect-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "worker-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

write('_headers', `# En-têtes de sécurité et de cache (Cloudflare Pages)
/*
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()
  Cross-Origin-Opener-Policy: same-origin
  Cross-Origin-Resource-Policy: same-origin
  Strict-Transport-Security: max-age=31536000
  Content-Security-Policy: ${CSP}

/admin.html
  X-Robots-Tag: noindex, nofollow
  Cache-Control: no-store

/admin
  X-Robots-Tag: noindex, nofollow
  Cache-Control: no-store

/merci.html
  X-Robots-Tag: noindex, nofollow
  Cache-Control: no-store

/merci
  X-Robots-Tag: noindex, nofollow
  Cache-Control: no-store

/paiement.html
  X-Robots-Tag: noindex, nofollow
  Cache-Control: no-store

/paiement
  X-Robots-Tag: noindex, nofollow
  Cache-Control: no-store

/assets/*
  Cache-Control: public, max-age=3600, stale-while-revalidate=86400

/assets/css/admin.css
  Cache-Control: no-cache

/assets/js/admin.js
  Cache-Control: no-cache

/assets/js/vendor/qrcode.js
  Cache-Control: no-cache

/sw.js
  Cache-Control: no-cache

/manifest.webmanifest
  Cache-Control: no-cache

/admin.webmanifest
  Cache-Control: no-cache
`);

/* -------------------------------------- cache-busting CSS/JS (hash de contenu) */
// Ajoute ?v=<hash> aux liens /assets/**.css et /assets/**.js des pages HTML :
// chaque nouveau déploiement recharge donc immédiatement les styles et scripts.
function listHtml(dir) {
  const out = [];
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) out.push(...listHtml(full));
    else if (name.endsWith('.html')) out.push(full);
  }
  return out;
}
const hashCache = new Map();
function assetVersion(rel) {
  if (hashCache.has(rel)) return hashCache.get(rel);
  const file = path.join(dist, rel.replace(/^\/+/, ''));
  let v = '';
  if (fs.existsSync(file) && fs.statSync(file).isFile()) v = crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex').slice(0, 8);
  hashCache.set(rel, v);
  return v;
}
let versioned = 0;
for (const file of listHtml(dist)) {
  const before = fs.readFileSync(file, 'utf8');
  const after = before.replace(/(\/assets\/[A-Za-z0-9_\/.\-]+\.(?:css|js))(?=["'?])/g, (m, rel) => {
    const v = assetVersion(rel);
    if (!v) return m;
    versioned++;
    return rel + '?v=' + v;
  });
  if (after !== before) fs.writeFileSync(file, after);
}

/* ------------------------------------------------------------- vérifications */
const missingPhotos = [];
for (const c of menu.categories) for (const it of c.items) if (it.photo && !fs.existsSync(path.join(src, 'assets', 'img', it.photo + '.webp'))) missingPhotos.push(it.id + ' → ' + it.photo + '.webp');
const itemCount = menu.categories.reduce((n, c) => n + c.items.length, 0);
const orderable = Object.keys(catalog).length;
console.log(`BelleView Resto — build terminé`);
console.log(`  ${menu.categories.length} catégories, ${itemCount} plats/boissons (${orderable} commandables, ${itemCount - orderable} sans prix)`);
console.log(`  pages table : /t/${TABLE_FIRST} … /t/${TABLE_LAST} (+ /, merci, paiement, admin, 404)`);
console.log(`  catalogue serveur : functions/_lib/catalog.js (TABLE_MAX=${TABLE_MAX})`);
console.log(`  URL publique (canonical/sitemap) : ${ORIGIN}`);
if (missingPhotos.length) console.warn('  ⚠ Photos manquantes : ' + missingPhotos.join(', '));

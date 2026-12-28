// BelleView Resto — aperçu local SANS workerd (pratique si `wrangler pages dev` plante sous Windows).
// Sert dist/ + exécute le VRAI routeur functions/api/[[route]].js avec un adaptateur D1 local (node:sqlite).
// Usage : node scripts/preview.mjs [--reset] [--port 8788]
//   --reset  repart d'une base locale vide (.wrangler/preview.sqlite)
// Variables lues dans .dev.vars (ADMIN_PIN, PAYMENT_MODE…) puis dans l'environnement.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');
const args = process.argv.slice(2);
const RESET = args.includes('--reset');
const PORT = Number((args.includes('--port') && args[args.indexOf('--port') + 1]) || process.env.PORT || 8788);

if (!fs.existsSync(path.join(dist, 'index.html'))) {
  console.error('dist/ est absent : lancez d’abord `npm run build`.');
  process.exit(1);
}

/* ----------------------------------------------------------- .dev.vars */
function loadDevVars() {
  const out = {};
  const file = path.join(root, '.dev.vars');
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

/* ------------------------------------------------- adaptateur D1 local */
function normalizeParams(params) {
  return params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? (p ? 1 : 0) : p));
}

class LocalStatement {
  constructor(db, sql, params = []) { this.db = db; this.sql = sql; this.params = params; }
  bind(...params) { return new LocalStatement(this.db, this.sql, normalizeParams(params)); }
  _stmt() { return this.db.prepare(this.sql); }
  async first(col) {
    const row = this._stmt().get(...this.params);
    if (!row) return null;
    if (col) return row[col] === undefined ? null : row[col];
    return { ...row };
  }
  async all() {
    const rows = this._stmt().all(...this.params).map((r) => ({ ...r }));
    return { results: rows, success: true, meta: { changes: 0 } };
  }
  async run() {
    const info = this._stmt().run(...this.params);
    return { results: [], success: true, meta: { changes: Number(info.changes || 0), last_row_id: Number(info.lastInsertRowid || 0) } };
  }
  _execSync() {
    if (/^\s*(select|with|pragma)\s/i.test(this.sql) || /\breturning\b/i.test(this.sql)) {
      const rows = this._stmt().all(...this.params).map((r) => ({ ...r }));
      return { results: rows, success: true, meta: { changes: rows.length } };
    }
    const info = this._stmt().run(...this.params);
    return { results: [], success: true, meta: { changes: Number(info.changes || 0), last_row_id: Number(info.lastInsertRowid || 0) } };
  }
}

class LocalD1 {
  constructor(file) { this.db = new DatabaseSync(file); this.db.exec('PRAGMA foreign_keys = ON;'); }
  prepare(sql) { return new LocalStatement(this.db, sql); }
  async batch(stmts) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const out = stmts.map((s) => s._execSync());
      this.db.exec('COMMIT');
      return out;
    } catch (err) {
      try { this.db.exec('ROLLBACK'); } catch {}
      throw err;
    }
  }
  async exec(sql) { this.db.exec(sql); return { count: 1 }; }
}

const stateDir = path.join(root, '.wrangler');
fs.mkdirSync(stateDir, { recursive: true });
const dbFile = process.env.PREVIEW_DB ? path.resolve(root, process.env.PREVIEW_DB) : path.join(stateDir, 'preview.sqlite');
if (RESET) {
  for (const suffix of ['', '-wal', '-shm']) { try { fs.rmSync(dbFile + suffix, { force: true }); } catch {} }
  console.log('Base locale réinitialisée.');
}
const d1 = new LocalD1(dbFile);
d1.db.exec(fs.readFileSync(path.join(root, 'schema.sql'), 'utf8'));

const devVars = loadDevVars();
const env = {
  ...devVars,
  ...process.env,
  DB: d1,
  ADMIN_PIN: process.env.ADMIN_PIN || devVars.ADMIN_PIN || '',
  PAYMENT_MODE: process.env.PAYMENT_MODE || devVars.PAYMENT_MODE || 'demo',
};
if (env.SITE_URL === '') delete env.SITE_URL;

const routerPath = path.join(root, 'functions', 'api', '[[route]].js');
const { onRequest } = await import(pathToFileURL(routerPath).href);

/* --------------------------------------------------------------- statique */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8', '.ico': 'image/x-icon',
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function sendFile(req, res, file, status = 200, extra = {}) {
  const stat = fs.statSync(file);
  res.writeHead(status, {
    'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Content-Length': stat.size,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cache-Control': extra.cache || (file.endsWith('.html') ? 'no-cache' : 'public, max-age=10'),
  });
  if (req.method === 'HEAD') { res.end(); return; }
  fs.createReadStream(file).pipe(res);
}

function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { 'Content-Type': 'text/plain' }); res.end('Method Not Allowed'); return; }
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { pathname = '/'; }
  if (pathname.includes('\0')) { res.writeHead(400); res.end('Bad Request'); return; }
  const rel = pathname.replace(/^\/+/, '');
  const base = path.resolve(dist, rel);
  if (base !== dist && !base.startsWith(dist + path.sep)) { res.writeHead(400); res.end('Bad Request'); return; }
  const candidates = [];
  if (pathname.endsWith('/')) candidates.push(path.join(base, 'index.html'));
  else { candidates.push(base, base + '.html', path.join(base, 'index.html')); }
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) { sendFile(req, res, c, 200); return; }
  }
  sendFile(req, res, path.join(dist, '404.html'), 404);
}

/* ------------------------------------------------------------------ serveur */
const server = http.createServer(async (req, res) => {
  let url;
  try { url = new URL(req.url, 'http://' + (req.headers.host || 'localhost')); } catch { res.writeHead(400); res.end('Bad Request'); return; }

  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    try {
      const hasBody = !['GET', 'HEAD'].includes(String(req.method || 'GET').toUpperCase());
      const body = hasBody ? await readBody(req) : null;
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (v == null) continue;
        headers.set(k, Array.isArray(v) ? v.join(', ') : String(v));
      }
      const request = new Request(url.href, { method: req.method, headers, body: body && body.length ? body : undefined });
      const response = await onRequest({ request, env, params: {} });
      res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
      const buf = Buffer.from(await response.arrayBuffer());
      res.end(req.method === 'HEAD' ? undefined : buf);
    } catch (err) {
      console.error('[preview] api error', err);
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'preview_error', message: String((err && err.message) || err) }));
    }
    return;
  }

  serveStatic(req, res, url);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('');
  console.log('  BelleView Resto — aperçu local (routeur Functions réel + D1 local)');
  console.log(`  Carte            http://localhost:${PORT}/`);
  console.log(`  Table 12 (QR)    http://localhost:${PORT}/t/12`);
  console.log(`  Tableau de bord  http://localhost:${PORT}/admin.html   (code : ${env.ADMIN_PIN || '⚠ ADMIN_PIN non défini dans .dev.vars'})`);
  console.log(`  Paiement         ${env.PAYMENT_MODE === 'live' ? 'LIVE (clés réelles si présentes)' : 'démo (simulation)'} · base : ${path.relative(root, dbFile)}`);
  console.log('');
});
server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') console.error(`Le port ${PORT} est déjà utilisé. Essayez : node scripts/preview.mjs --port 8789`);
  else console.error(err);
  process.exit(1);
});

/* ==========================================================================
   BelleView Resto — API (Cloudflare Pages Function)
   Routeur unique : functions/api/[[route]].js  →  /api/*

   Public
     GET    /api/config
     POST   /api/orders                       (la caisse reçoit la commande + n° de table)
     GET    /api/orders/:ref
     POST   /api/orders/:ref/pay              (Wave / Orange Money — ou page de démo)
     POST   /api/orders/:ref/pay/verify       (vérifie une session Wave au retour)
     POST   /api/orders/:ref/demo-confirm     (mode démo uniquement)
     POST   /api/orders/:ref/demo-cancel      (mode démo uniquement)
     POST   /api/pay/wave                     (webhook Wave)
     POST   /api/pay/om-callback              (notif_url Orange Money)

   Admin (en-tête X-Admin-Pin)
     POST   /api/admin/login
     GET    /api/admin/me
     GET    /api/admin/orders?range=today|7d|all
     PATCH  /api/admin/orders/:id
     GET    /api/admin/stats?range=today|7d|30d|all

   Variables d'environnement : DB (D1), ADMIN_PIN, PAYMENT_MODE (demo|live),
   WAVE_API_KEY, WAVE_WEBHOOK_SECRET, WAVE_API_BASE,
   OM_CONSUMER_KEY, OM_CONSUMER_SECRET, OM_MERCHANT_KEY, OM_API_BASE, SITE_URL.
   ========================================================================== */

import { ITEMS as CATALOG, TABLE_MAX } from '../_lib/catalog.js';

const REF_RE = /^BV-\d{6}-[A-Z0-9]{4}$/;
const REF_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const STATUSES = ['new', 'preparing', 'served', 'cancelled'];
const PAY_STATUSES = ['unpaid', 'pending', 'paid', 'failed'];
const PAY_METHODS = ['wave', 'orange_money', 'cash'];
const MAX_LINES = 40;
const MAX_QTY_PER_ITEM = 20;
const MAX_QTY_TOTAL = 80;

let omTokenCache = null;
const throttleMap = new Map();
const loginFails = new Map();

/* ------------------------------------------------------------------ utils */

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extra,
    },
  });
}

function nowSql() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

function readJson(request) {
  return request.text().then((text) => {
    if (!text || text.length > 40000) return null;
    try {
      const v = JSON.parse(text);
      return v && typeof v === 'object' ? v : null;
    } catch {
      return null;
    }
  });
}

function cleanText(v, max) {
  if (v == null) return '';
  const s = String(v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max).trim() : s;
}

function pinEqual(a, b) {
  const x = String(a == null ? '' : a);
  const y = String(b == null ? '' : b);
  if (!x || !y) return false;
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) {
    diff |= x.charCodeAt(i % x.length) ^ y.charCodeAt(i % y.length);
  }
  return diff === 0;
}

function safeEqual(a, b) {
  const x = String(a == null ? '' : a);
  const y = String(b == null ? '' : b);
  if (!x || !y || x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

function b64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function hmacHex(secret, message) {
  return crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    .then((key) => crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message)))
    .then((sig) => {
      const bytes = new Uint8Array(sig);
      let hex = '';
      for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
      return hex;
    });
}

/* ------------------------------------------------------- configuration env */

function paymentMode(env) {
  return String(env.PAYMENT_MODE || 'demo').trim().toLowerCase() === 'live' ? 'live' : 'demo';
}

function waveLive(env) {
  return paymentMode(env) === 'live' && !!env.WAVE_API_KEY;
}

function orangeLive(env) {
  return paymentMode(env) === 'live' && !!(env.OM_CONSUMER_KEY && env.OM_CONSUMER_SECRET && env.OM_MERCHANT_KEY);
}

function methodLive(env, method) {
  if (method === 'wave') return waveLive(env);
  if (method === 'orange_money') return orangeLive(env);
  return false;
}

function configPayload(env) {
  const mode = paymentMode(env);
  const wave = waveLive(env);
  const orange = orangeLive(env);
  return {
    payment_mode: mode,
    wave,
    orange,
    demo: mode !== 'live',
    currency: 'XOF',
  };
}

function publicOrigin(env, url) {
  const fromEnv = env.SITE_URL ? String(env.SITE_URL).trim().replace(/\/+$/, '') : '';
  return fromEnv || url.origin;
}

/* --------------------------------------------------------------- referals */

function makeRef() {
  const d = new Date();
  const yy = String(d.getUTCFullYear()).slice(-2);
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const buf = new Uint8Array(4);
  crypto.getRandomValues(buf);
  let code = '';
  for (let i = 0; i < 4; i++) code += REF_ALPHABET[buf[i] % REF_ALPHABET.length];
  return 'BV-' + yy + mm + dd + '-' + code;
}

function rangeSince(range) {
  if (range === 'today') return new Date().toISOString().slice(0, 10) + ' 00:00:00';
  if (range === '7d') return new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 19).replace('T', ' ');
  if (range === '30d') return new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 19).replace('T', ' ');
  return null;
}

function dayList(n) {
  const now = new Date();
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    out.push(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i)).toISOString().slice(0, 10));
  }
  return out;
}

/* ============================================================ PUBLIC API */

function getConfig(env) {
  return json(configPayload(env));
}

async function createOrder(request, env) {
  // Anti-abus simple (par isolat) : 25 commandes / minute / IP.
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const nowMs = Date.now();
  let bucket = throttleMap.get(ip);
  if (!bucket || bucket.reset < nowMs) { bucket = { count: 0, reset: nowMs + 60000 }; throttleMap.set(ip, bucket); }
  bucket.count++;
  if (throttleMap.size > 2000) throttleMap.clear();
  if (bucket.count > 25) return json({ error: 'rate_limited', message: 'Trop de commandes envoyées. Patientez une minute.' }, 429);

  const body = await readJson(request);
  if (!body) return json({ error: 'bad_request' }, 400);

  // Table : obligatoire (vient du QR code scanné).
  const rawTable = body.table;
  const table = typeof rawTable === 'number' ? rawTable : (typeof rawTable === 'string' && rawTable.trim() !== '' ? Number(rawTable) : NaN);
  if (rawTable == null || rawTable === '') return json({ error: 'table_required' }, 400);
  if (!Number.isInteger(table) || table < 1 || table > TABLE_MAX) return json({ error: 'invalid_table' }, 400);

  // Articles : les prix et les noms viennent TOUJOURS du catalogue serveur.
  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (!rawItems.length) return json({ error: 'empty_cart' }, 400);
  if (rawItems.length > MAX_LINES) return json({ error: 'too_many_items' }, 400);

  const lines = [];
  const seen = new Map();
  let qtyTotal = 0;
  for (const it of rawItems) {
    const id = it && typeof it.id === 'string' ? it.id : '';
    const qty = Number(it && it.qty);
    const cat = Object.prototype.hasOwnProperty.call(CATALOG, id) ? CATALOG[id] : null;
    if (!cat || !Number.isInteger(cat.price) || cat.price <= 0) return json({ error: 'invalid_item', item: id }, 400);
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY_PER_ITEM) return json({ error: 'invalid_qty', item: id }, 400);
    qtyTotal += qty;
    if (seen.has(id)) {
      const line = seen.get(id);
      line.qty += qty;
      if (line.qty > MAX_QTY_PER_ITEM) return json({ error: 'invalid_qty', item: id }, 400);
      line.line_total = line.qty * line.price;
    } else {
      const line = { id, name_fr: cat.name_fr, name_en: cat.name_en, price: cat.price, qty, line_total: cat.price * qty };
      seen.set(id, line);
      lines.push(line);
    }
  }
  if (qtyTotal > MAX_QTY_TOTAL) return json({ error: 'too_many_items' }, 400);

  let payMethod = body.payment_method == null || body.payment_method === '' ? 'cash' : String(body.payment_method);
  if (!PAY_METHODS.includes(payMethod)) return json({ error: 'invalid_method' }, 400);
  if (payMethod !== 'cash' && paymentMode(env) === 'live' && !methodLive(env, payMethod)) {
    return json({ error: 'method_unavailable', message: 'Ce moyen de paiement en ligne n’est pas disponible.' }, 400);
  }

  const name = cleanText(body.name, 60);
  const note = cleanText(body.note, 280);
  const subtotal = lines.reduce((n, l) => n + l.line_total, 0);
  const total = subtotal;
  const payStatus = payMethod === 'cash' ? 'unpaid' : 'pending';
  const now = nowSql();

  let ref = '';
  let id = '';
  let lastErr = null;
  for (let attempt = 0; attempt < 6; attempt++) {
    ref = makeRef();
    id = crypto.randomUUID();
    const stmts = [
      env.DB.prepare(
        'INSERT INTO orders (id, ref, table_id, customer_name, note, subtotal, total, payment_method, payment_status, status, payment_ref, paid_at, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
      ).bind(id, ref, table, name || null, note || null, subtotal, total, payMethod, payStatus, 'new', null, null, now, now),
      ...lines.map((l) =>
        env.DB.prepare('INSERT INTO order_items (order_id, item_id, name_fr, name_en, price, qty, line_total) VALUES (?,?,?,?,?,?,?)')
          .bind(id, l.id, l.name_fr, l.name_en, l.price, l.qty, l.line_total)
      ),
    ];
    try {
      await env.DB.batch(stmts);
      lastErr = null;
      break;
    } catch (err) {
      lastErr = err;
      const msg = String((err && err.message) || err);
      if (!/UNIQUE constraint failed: orders\.ref/i.test(msg)) throw err;
    }
  }
  if (lastErr) throw lastErr;

  return json({ ok: true, id, ref, table, subtotal, total, payment_method: payMethod, payment_status: payStatus, status: 'new', created_at: now, items: lines }, 201);
}

async function getPublicOrder(env, ref) {
  if (!REF_RE.test(ref)) return json({ error: 'not_found' }, 404);
  const [oRes, iRes] = await env.DB.batch([
    env.DB.prepare('SELECT id, ref, table_id, note, subtotal, total, payment_method, payment_status, status, created_at, paid_at FROM orders WHERE ref = ?').bind(ref),
    env.DB.prepare('SELECT item_id, name_fr, name_en, price, qty, line_total FROM order_items WHERE order_id = (SELECT id FROM orders WHERE ref = ?) ORDER BY id').bind(ref),
  ]);
  const o = oRes.results && oRes.results[0];
  if (!o) return json({ error: 'not_found' }, 404);
  return json({
    ref: o.ref,
    table: o.table_id,
    note: o.note || '',
    subtotal: o.subtotal,
    total: o.total,
    payment_method: o.payment_method,
    payment_status: o.payment_status,
    status: o.status,
    created_at: o.created_at,
    paid_at: o.paid_at || null,
    items: (iRes.results || []).map((it) => ({
      item_id: it.item_id, name_fr: it.name_fr, name_en: it.name_en, price: it.price, qty: it.qty, line_total: it.line_total,
    })),
  });
}

/* ------------------------------------------------------------- paiements */

async function markPaid(env, ref, opts = {}) {
  const now = nowSql();
  const r = await env.DB.prepare(
    "UPDATE orders SET payment_status = 'paid', paid_at = ?, updated_at = ?, payment_method = COALESCE(?, payment_method), payment_ref = COALESCE(?, payment_ref) WHERE ref = ? AND payment_status <> 'paid'"
  ).bind(now, now, opts.method || null, opts.paymentRef || null, ref).run();
  return !!(r.meta && r.meta.changes);
}

async function markFailed(env, ref) {
  const now = nowSql();
  const r = await env.DB.prepare(
    "UPDATE orders SET payment_status = 'failed', updated_at = ? WHERE ref = ? AND payment_status = 'pending' AND payment_method <> 'cash'"
  ).bind(now, ref).run();
  return !!(r.meta && r.meta.changes);
}

async function startPayment(request, env, url, ref) {
  if (!REF_RE.test(ref)) return json({ error: 'not_found' }, 404);
  const body = await readJson(request);
  if (!body) return json({ error: 'bad_request' }, 400);
  const method = body.method === 'wave' ? 'wave' : body.method === 'orange_money' ? 'orange_money' : null;
  if (!method) return json({ error: 'invalid_method' }, 400);

  const order = await env.DB.prepare('SELECT ref, total, payment_method, payment_status, status, payment_ref FROM orders WHERE ref = ?').bind(ref).first();
  if (!order) return json({ error: 'not_found' }, 404);
  if (order.status === 'cancelled') return json({ error: 'cancelled', message: 'Cette commande a été annulée.' }, 409);
  if (order.payment_status === 'paid') {
    return json({ ok: true, already_paid: true, paid: true, payment_url: '/merci.html?ref=' + encodeURIComponent(ref) + '&paid=1' });
  }

  const now = nowSql();
  const live = methodLive(env, method);

  if (!live) {
    if (paymentMode(env) === 'live') return json({ error: 'method_unavailable', message: 'Ce moyen de paiement en ligne n’est pas disponible.' }, 400);
    // Mode démo : page de paiement simulée, clairement identifiée.
    await env.DB.prepare("UPDATE orders SET payment_method = ?, payment_status = 'pending', payment_ref = NULL, updated_at = ? WHERE ref = ? AND payment_status <> 'paid'")
      .bind(method, now, ref).run();
    return json({ ok: true, demo: true, method, payment_url: '/paiement.html?ref=' + encodeURIComponent(ref) + '&method=' + method });
  }

  const origin = publicOrigin(env, url);
  let session;
  try {
    session = method === 'wave' ? await waveCreate(env, order, origin) : await omCreate(env, order, origin);
  } catch (err) {
    console.error('[pay] provider error', method, (err && err.message) || err);
    return json({ error: 'payment_provider_error', message: 'Le paiement en ligne est momentanément indisponible. Réessayez ou réglez sur place.' }, 502);
  }
  const pref = method === 'wave' ? 'wave:' + session.ref : 'om:' + session.ref;
  await env.DB.prepare("UPDATE orders SET payment_method = ?, payment_status = 'pending', payment_ref = ?, updated_at = ? WHERE ref = ? AND payment_status <> 'paid'")
    .bind(method, pref, now, ref).run();
  return json({ ok: true, live: true, method, payment_url: session.url });
}

async function verifyPayment(env, ref) {
  if (!REF_RE.test(ref)) return json({ error: 'not_found' }, 404);
  const order = await env.DB.prepare('SELECT ref, payment_status, status, payment_ref FROM orders WHERE ref = ?').bind(ref).first();
  if (!order) return json({ error: 'not_found' }, 404);
  if (order.payment_status === 'paid') return json({ ok: true, paid: true, payment_status: 'paid', status: order.status });

  const pref = order.payment_ref || '';
  if (pref.startsWith('wave:') && waveLive(env)) {
    const sid = pref.slice(5);
    try {
      const st = await waveSessionStatus(env, sid);
      if (st.paid && (!st.clientRef || st.clientRef.toUpperCase() === ref)) {
        await markPaid(env, ref, { method: 'wave', paymentRef: 'wave:' + sid });
      } else if (st.failed) {
        await markFailed(env, ref);
      }
    } catch (err) {
      console.error('[verify] wave', (err && err.message) || err);
    }
  }
  // Orange Money : la confirmation fait foi via le callback serveur (notif_url).
  const fresh = await env.DB.prepare('SELECT payment_status, status, paid_at FROM orders WHERE ref = ?').bind(ref).first();
  return json({ ok: true, paid: fresh.payment_status === 'paid', payment_status: fresh.payment_status, status: fresh.status, paid_at: fresh.paid_at || null });
}

async function demoConfirm(env, ref, body) {
  if (!REF_RE.test(ref)) return json({ error: 'not_found' }, 404);
  const method = body && body.method === 'orange_money' ? 'orange_money' : body && body.method === 'wave' ? 'wave' : null;
  if (!method) return json({ error: 'invalid_method' }, 400);
  if (paymentMode(env) === 'live' || methodLive(env, method)) {
    return json({ error: 'live_mode', message: 'Le paiement en ligne est actif : impossible de simuler un paiement.' }, 403);
  }
  const order = await env.DB.prepare('SELECT ref, payment_status, status FROM orders WHERE ref = ?').bind(ref).first();
  if (!order) return json({ error: 'not_found' }, 404);
  if (order.status === 'cancelled') return json({ error: 'cancelled' }, 409);
  if (order.payment_status === 'paid') return json({ ok: true, paid: true, already_paid: true });
  await markPaid(env, ref, { method, paymentRef: 'demo' });
  return json({ ok: true, paid: true, demo: true, method });
}

async function demoCancel(env, ref, body) {
  if (!REF_RE.test(ref)) return json({ error: 'not_found' }, 404);
  const method = body && body.method === 'orange_money' ? 'orange_money' : 'wave';
  if (paymentMode(env) === 'live' || methodLive(env, method)) return json({ error: 'live_mode' }, 403);
  const order = await env.DB.prepare('SELECT payment_status, status FROM orders WHERE ref = ?').bind(ref).first();
  if (!order) return json({ error: 'not_found' }, 404);
  if (order.payment_status === 'paid' || order.status === 'cancelled') return json({ ok: true, changed: false });
  const changed = await markFailed(env, ref);
  return json({ ok: true, changed });
}

/* -------------------------------------------------------------- Wave API */

function waveBase(env) {
  return String(env.WAVE_API_BASE || 'https://api.wave.com').replace(/\/+$/, '');
}

async function waveCreate(env, order, origin) {
  const ref = order.ref;
  const res = await fetch(waveBase(env) + '/v1/checkout/sessions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.WAVE_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      amount: String(order.total),
      currency: 'XOF',
      error_url: origin + '/merci.html?ref=' + encodeURIComponent(ref) + '&pay=error',
      success_url: origin + '/merci.html?ref=' + encodeURIComponent(ref) + '&pay=return',
      client_reference: ref,
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || !data.wave_launch_url) {
    throw new Error('Wave checkout: HTTP ' + res.status + ' ' + ((data && (data.message || data.error)) || ''));
  }
  return { url: data.wave_launch_url, ref: String(data.id || '') };
}

async function waveSessionStatus(env, sessionId) {
  const res = await fetch(waveBase(env) + '/v1/checkout/sessions/' + encodeURIComponent(sessionId), {
    headers: { Authorization: 'Bearer ' + env.WAVE_API_KEY, Accept: 'application/json' },
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error('Wave session: HTTP ' + res.status);
  const ps = String(data.payment_status || '').toLowerCase();
  const cs = String(data.checkout_status || '').toLowerCase();
  return {
    paid: ps === 'succeeded',
    failed: ['failed', 'cancelled'].includes(ps) || cs === 'expired',
    clientRef: data.client_reference ? String(data.client_reference) : '',
    raw: data,
  };
}

async function verifyWaveSignature(header, raw, secret) {
  // En-tête attendu : « t=<timestamp>,v1=<hex> » ; signature HMAC-SHA256 de "<timestamp>.<corps brut>".
  const parts = {};
  String(header || '').split(',').forEach((p) => {
    const i = p.indexOf('=');
    if (i > 0) parts[p.slice(0, i).trim()] = p.slice(i + 1).trim();
  });
  if (!parts.t || !parts.v1) return false;
  const ts = Number(parts.t);
  if (Number.isFinite(ts)) {
    const nowSec = Math.floor(Date.now() / 1000);
    const tsSec = ts > 1e12 ? Math.floor(ts / 1000) : ts;
    if (Math.abs(nowSec - tsSec) > 600) return false;
  }
  const expected = await hmacHex(secret, parts.t + '.' + raw);
  return safeEqual(expected, String(parts.v1).toLowerCase());
}

async function waveWebhook(request, env) {
  const raw = await request.text();
  if (!raw || raw.length > 64000) return json({ error: 'bad_request' }, 400);

  const secret = env.WAVE_WEBHOOK_SECRET;
  if (secret) {
    const sig = request.headers.get('Wave-Signature') || request.headers.get('wave-signature') || '';
    if (!(await verifyWaveSignature(sig, raw, secret))) {
      return json({ error: 'invalid_signature' }, 401);
    }
  }

  let body;
  try { body = JSON.parse(raw); } catch { return json({ ok: true, ignored: true }); }
  if (!body || typeof body !== 'object') return json({ ok: true, ignored: true });

  const data = body.data && typeof body.data === 'object' ? body.data : body;
  const sid = String(data.id || body.session_id || (data.checkout_session && data.checkout_session.id) || '').trim();
  const clientRef = String(data.client_reference || body.client_reference || '').trim().toUpperCase();

  let order = null;
  if (sid) {
    order = await env.DB.prepare('SELECT ref, payment_ref, payment_status, status FROM orders WHERE payment_ref = ?').bind('wave:' + sid).first();
  }
  if (!order && REF_RE.test(clientRef)) {
    order = await env.DB.prepare("SELECT ref, payment_ref, payment_status, status FROM orders WHERE ref = ? AND payment_ref LIKE 'wave:%'").bind(clientRef).first();
  }
  if (!order) return json({ ok: true, ignored: true });
  if (order.payment_status === 'paid') return json({ ok: true, paid: true, changed: false });
  if (!waveLive(env)) return json({ ok: true, ignored: 'wave_not_configured' });
  if (!(order.payment_ref || '').startsWith('wave:')) return json({ ok: true, ignored: true });

  // On ne fait jamais confiance au contenu du webhook seul : on reconfirme la session auprès de Wave.
  const sessionId = order.payment_ref.slice(5);
  let st;
  try {
    st = await waveSessionStatus(env, sessionId);
  } catch (err) {
    console.error('[wave webhook] verify', (err && err.message) || err);
    return json({ error: 'verification_unavailable' }, 502);
  }
  if (!st.paid || (st.clientRef && st.clientRef.toUpperCase() !== order.ref)) return json({ ok: true, ignored: true });
  const changed = await markPaid(env, order.ref, { method: 'wave', paymentRef: 'wave:' + sessionId });
  return json({ ok: true, paid: true, changed });
}

/* -------------------------------------------------------- Orange Money SN */

function omBase(env) {
  return String(env.OM_API_BASE || 'https://api.orange.com').replace(/\/+$/, '');
}

async function omAccessToken(env, force) {
  const now = Date.now();
  if (!force && omTokenCache && omTokenCache.exp > now + 30000) return omTokenCache.token;
  const res = await fetch(omBase(env) + '/oauth/v3/token', {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + b64(env.OM_CONSUMER_KEY + ':' + env.OM_CONSUMER_SECRET),
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: 'grant_type=client_credentials',
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || !data.access_token) throw new Error('OM token: HTTP ' + res.status);
  const ttl = Number(data.expires_in) || 300;
  omTokenCache = { token: data.access_token, exp: now + ttl * 1000 };
  return omTokenCache.token;
}

function omPostWebpayment(env, token, payload) {
  return fetch(omBase(env) + '/orange-money-webpay/sn/v1/webpayment', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
  });
}

async function omCreate(env, order, origin) {
  const ref = order.ref;
  const payload = {
    merchant_key: env.OM_MERCHANT_KEY,
    currency: 'XOF',
    order_id: ref,
    amount: order.total,
    return_url: origin + '/merci.html?ref=' + encodeURIComponent(ref) + '&pay=return',
    cancel_url: origin + '/merci.html?ref=' + encodeURIComponent(ref) + '&pay=error',
    notif_url: origin + '/api/pay/om-callback',
    lang: 'fr',
    reference: ref,
  };
  let token = await omAccessToken(env, false);
  let res = await omPostWebpayment(env, token, payload);
  if (res.status === 401) {
    token = await omAccessToken(env, true);
    res = await omPostWebpayment(env, token, payload);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || Number(data.status) !== 200 || !data.payment_url) {
    throw new Error('OM webpayment: HTTP ' + res.status + ' ' + ((data && (data.message || data.description)) || ''));
  }
  return { url: data.payment_url, ref: JSON.stringify({ p: String(data.pay_token || ''), n: String(data.notif_token || '') }) };
}

async function omCallback(request, env) {
  const text = await request.text();
  if (!text || text.length > 20000) return json({ error: 'bad_request' }, 400);
  let data = {};
  const ct = (request.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('json') || text.trim().startsWith('{')) {
    try { data = JSON.parse(text); } catch { data = {}; }
  } else {
    try { data = Object.fromEntries(new URLSearchParams(text)); } catch { data = {}; }
  }
  if (!data || typeof data !== 'object') return json({ error: 'bad_request' }, 400);

  const ref = String(data.order_id || data.orderId || data.reference || data.merchant_reference || '').trim().toUpperCase();
  if (!REF_RE.test(ref)) return json({ error: 'invalid_order' }, 400);

  const order = await env.DB.prepare('SELECT ref, total, payment_status, payment_ref, status FROM orders WHERE ref = ?').bind(ref).first();
  if (!order) return json({ ok: true, ignored: true });
  // On n'accepte un callback Orange Money que si le paiement en ligne Orange Money est actif
  // et qu'une session Orange Money a bien été ouverte pour cette commande.
  if (!orangeLive(env)) return json({ ok: true, ignored: 'om_not_configured' });
  if (!(order.payment_ref || '').startsWith('om:')) return json({ ok: true, ignored: true });

  // Vérifie le jeton de notification émis lors de la création du paiement.
  let stored = null;
  try { stored = JSON.parse(order.payment_ref.slice(3)); } catch { stored = null; }
  if (!stored || (!stored.n && !stored.p)) return json({ error: 'invalid_token' }, 401);
  const notif = String(data.notif_token || '');
  const payTok = String(data.pay_token || '');
  const ok = (stored.n && notif && safeEqual(notif, stored.n)) || (stored.p && payTok && safeEqual(payTok, stored.p)) || (stored.p && notif && safeEqual(notif, stored.p));
  if (!ok) return json({ error: 'invalid_token' }, 401);

  if (data.amount != null && Number(data.amount) !== Number(order.total)) {
    console.error('[om callback] amount mismatch', ref, data.amount, order.total);
    return json({ error: 'amount_mismatch' }, 400);
  }

  const status = String(data.status || '').trim().toUpperCase();
  if (['SUCCESS', 'SUCCEEDED', 'PAID', 'SUCCESSFULL'].includes(status)) {
    await markPaid(env, ref, { method: 'orange_money', paymentRef: order.payment_ref });
    return json({ status: 200, message: 'success', paid: true });
  }
  if (['FAILED', 'CANCELLED', 'CANCELED', 'EXPIRED', 'ERROR', 'REFUSED'].includes(status)) {
    await markFailed(env, ref);
    return json({ status: 200, message: 'success', paid: false });
  }
  // PENDING / INITIATED : rien à faire, on acquitte.
  return json({ status: 200, message: 'success', ignored: true });
}

/* ============================================================= ADMIN API */

function adminGuard(request, env) {
  if (!env.ADMIN_PIN) return json({ error: 'admin_disabled', message: 'ADMIN_PIN n’est pas configuré côté serveur.' }, 503);
  const pin = request.headers.get('X-Admin-Pin') || '';
  if (!pinEqual(pin, env.ADMIN_PIN)) return json({ error: 'unauthorized' }, 401);
  return null;
}

function loginBucket(ip) {
  const now = Date.now();
  let r = loginFails.get(ip);
  if (!r || now - r.first > 10 * 60000) { r = { count: 0, first: now, until: 0 }; loginFails.set(ip, r); }
  if (loginFails.size > 1000) loginFails.clear();
  return r;
}

async function adminLogin(request, env) {
  if (!env.ADMIN_PIN) return json({ error: 'admin_disabled', message: 'ADMIN_PIN n’est pas configuré côté serveur.' }, 503);
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const rec = loginBucket(ip);
  if (rec.until && rec.until > Date.now()) {
    return json({ error: 'too_many_attempts', message: 'Trop d’essais. Réessayez dans quelques minutes.' }, 429);
  }
  const body = await readJson(request);
  const pin = body && body.pin != null ? String(body.pin).trim() : '';
  if (!pin) return json({ error: 'pin_required' }, 400);
  if (!pinEqual(pin, env.ADMIN_PIN)) {
    rec.count++;
    if (rec.count >= 8) rec.until = Date.now() + 5 * 60000;
    await new Promise((r) => setTimeout(r, 350));
    return json({ error: 'invalid_pin' }, 401);
  }
  loginFails.delete(ip);
  return json({ ok: true, config: configPayload(env) });
}

async function adminOrders(env, range) {
  range = ['today', '7d', 'all'].includes(range) ? range : 'today';
  const since = rangeSince(range);
  const where = since ? 'WHERE created_at >= ?' : '';
  const rows = await env.DB.prepare(
    "SELECT id, ref, table_id, customer_name, note, subtotal, total, payment_method, payment_status, status, paid_at, created_at, updated_at FROM orders " +
    where + " ORDER BY (status IN ('new','preparing')) DESC, created_at DESC LIMIT 100"
  ).bind(...(since ? [since] : [])).all();
  const list = rows.results || [];
  const itemsBy = new Map();
  if (list.length) {
    const ids = list.map((o) => o.id);
    const its = await env.DB.prepare(
      'SELECT order_id, item_id, name_fr, name_en, price, qty, line_total FROM order_items WHERE order_id IN (' + ids.map(() => '?').join(',') + ') ORDER BY id'
    ).bind(...ids).all();
    for (const it of (its.results || [])) {
      if (!itemsBy.has(it.order_id)) itemsBy.set(it.order_id, []);
      itemsBy.get(it.order_id).push({ item_id: it.item_id, name_fr: it.name_fr, name_en: it.name_en, price: it.price, qty: it.qty, line_total: it.line_total });
    }
  }
  const orders = list.map((o) => ({
    id: o.id,
    ref: o.ref,
    table: o.table_id,
    customer_name: o.customer_name || '',
    note: o.note || '',
    subtotal: o.subtotal,
    total: o.total,
    payment_method: o.payment_method,
    payment_status: o.payment_status,
    status: o.status,
    paid_at: o.paid_at || null,
    created_at: o.created_at,
    updated_at: o.updated_at,
    items: itemsBy.get(o.id) || [],
  }));
  return json({ orders, config: configPayload(env), range, server_time: nowSql() });
}

async function adminPatchOrder(request, env, id) {
  const body = await readJson(request);
  if (!body) return json({ error: 'bad_request' }, 400);
  const sets = [];
  const binds = [];
  const now = nowSql();
  if (body.status !== undefined) {
    if (!STATUSES.includes(body.status)) return json({ error: 'invalid_status' }, 400);
    sets.push('status = ?'); binds.push(body.status);
  }
  if (body.payment_status !== undefined) {
    if (!PAY_STATUSES.includes(body.payment_status)) return json({ error: 'invalid_payment_status' }, 400);
    sets.push('payment_status = ?'); binds.push(body.payment_status);
    if (body.payment_status === 'paid') { sets.push('paid_at = COALESCE(paid_at, ?)'); binds.push(now); }
    else { sets.push('paid_at = NULL'); }
  }
  if (!sets.length) return json({ error: 'nothing_to_update' }, 400);
  sets.push('updated_at = ?'); binds.push(now);
  const r = await env.DB.prepare('UPDATE orders SET ' + sets.join(', ') + ' WHERE id = ?').bind(...binds, id).run();
  if (!r.meta || !r.meta.changes) {
    const exists = await env.DB.prepare('SELECT id FROM orders WHERE id = ?').bind(id).first();
    if (!exists) return json({ error: 'not_found' }, 404);
  }
  return json({ ok: true, id, updated_at: now });
}

async function adminStats(env, range) {
  range = ['today', '7d', '30d', 'all'].includes(range) ? range : 'today';
  const since = rangeSince(range);
  const cond = since ? ' AND o.created_at >= ?' : '';
  const binds = since ? [since] : [];

  const totalsStmt = env.DB.prepare(
    "SELECT COUNT(*) AS all_orders," +
    " COALESCE(SUM(CASE WHEN o.status <> 'cancelled' THEN 1 ELSE 0 END), 0) AS orders," +
    " COALESCE(SUM(CASE WHEN o.status <> 'cancelled' THEN o.total ELSE 0 END), 0) AS revenue_total," +
    " COALESCE(SUM(CASE WHEN o.status <> 'cancelled' AND o.payment_status = 'paid' THEN o.total ELSE 0 END), 0) AS revenue_paid," +
    " COALESCE(SUM(CASE WHEN o.status <> 'cancelled' AND o.payment_status <> 'paid' THEN o.total ELSE 0 END), 0) AS revenue_pending," +
    " COALESCE(SUM(CASE WHEN o.status <> 'cancelled' AND o.payment_status = 'paid' THEN 1 ELSE 0 END), 0) AS paid_orders" +
    ' FROM orders o WHERE 1 = 1' + cond
  ).bind(...binds);

  const itemsStmt = env.DB.prepare(
    'SELECT COALESCE(SUM(oi.qty), 0) AS items_sold, COALESCE(SUM(oi.line_total), 0) AS items_revenue' +
    ' FROM order_items oi JOIN orders o ON o.id = oi.order_id' +
    " WHERE o.status <> 'cancelled'" + cond
  ).bind(...binds);

  const paymentsStmt = env.DB.prepare(
    'SELECT o.payment_method AS method, COUNT(*) AS count, COALESCE(SUM(o.total), 0) AS amount' +
    ' FROM orders o' +
    " WHERE o.status <> 'cancelled' AND o.payment_status = 'paid'" + cond +
    ' GROUP BY o.payment_method ORDER BY amount DESC'
  ).bind(...binds);

  const topStmt = env.DB.prepare(
    'SELECT oi.item_id AS item_id, oi.name_fr AS name_fr, COALESCE(SUM(oi.qty), 0) AS qty, COALESCE(SUM(oi.line_total), 0) AS revenue' +
    ' FROM order_items oi JOIN orders o ON o.id = oi.order_id' +
    " WHERE o.status <> 'cancelled'" + cond +
    ' GROUP BY oi.item_id ORDER BY qty DESC, revenue DESC LIMIT 8'
  ).bind(...binds);

  const days = dayList(range === '30d' ? 30 : range === 'all' ? 14 : 7);
  const dayStart = days[0] + ' 00:00:00';
  const paidDayStmt = env.DB.prepare(
    'SELECT date(COALESCE(o.paid_at, o.created_at)) AS day, COALESCE(SUM(o.total), 0) AS paid' +
    ' FROM orders o' +
    " WHERE o.status <> 'cancelled' AND o.payment_status = 'paid' AND date(COALESCE(o.paid_at, o.created_at)) >= ?" +
    ' GROUP BY day'
  ).bind(days[0]);
  const ordDayStmt = env.DB.prepare(
    'SELECT date(o.created_at) AS day, COUNT(*) AS orders FROM orders o' +
    " WHERE o.status <> 'cancelled' AND date(o.created_at) >= ? GROUP BY day"
  ).bind(days[0]);

  const res = await env.DB.batch([totalsStmt, itemsStmt, paymentsStmt, topStmt, paidDayStmt, ordDayStmt]);
  const rows = res.map((r) => (r && r.results) || []);
  const t = rows[0][0] || {};
  const it = rows[1][0] || {};
  const ordersCount = Number(t.orders) || 0;
  const revenueTotal = Number(t.revenue_total) || 0;
  const paidByDay = new Map();
  for (const r of rows[4]) paidByDay.set(String(r.day), Number(r.paid) || 0);
  const ordByDay = new Map();
  for (const r of rows[5]) ordByDay.set(String(r.day), Number(r.orders) || 0);
  const byDay = days.map((d) => ({ day: d, paid: paidByDay.get(d) || 0, orders: ordByDay.get(d) || 0 }));

  return json({
    range,
    totals: {
      all_orders: Number(t.all_orders) || 0,
      orders: ordersCount,
      cancelled: (Number(t.all_orders) || 0) - ordersCount,
      revenue_total: revenueTotal,
      revenue_paid: Number(t.revenue_paid) || 0,
      revenue_pending: Number(t.revenue_pending) || 0,
      paid_orders: Number(t.paid_orders) || 0,
      avg_ticket: ordersCount ? Math.round(revenueTotal / ordersCount) : 0,
      items_sold: Number(it.items_sold) || 0,
    },
    payments: rows[2].map((r) => ({ method: r.method, count: Number(r.count) || 0, amount: Number(r.amount) || 0 })),
    top_items: rows[3].map((r) => ({ item_id: r.item_id, name_fr: r.name_fr, qty: Number(r.qty) || 0, revenue: Number(r.revenue) || 0 })),
    by_day: byDay,
    config: configPayload(env),
    generated_at: nowSql(),
  });
}

/* ================================================================ ROUTEUR */

async function route(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const m = request.method.toUpperCase();
  const seg = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean).map((s) => decodeURIComponent(s));

  if (m === 'OPTIONS') return new Response(null, { status: 204, headers: { Allow: 'GET,POST,PATCH,OPTIONS' } });

  if (seg.length === 0) return json({ ok: true, service: 'belleview-resto-api' });

  // ---- public
  if (seg[0] === 'config' && seg.length === 1 && m === 'GET') return getConfig(env);

  if (!env.DB) return json({ error: 'db_not_configured', message: 'Base D1 non liée (binding DB manquant).' }, 503);

  if (seg[0] === 'orders') {
    if (seg.length === 1 && m === 'POST') return createOrder(request, env);
    const ref = (seg[1] || '').toUpperCase();
    if (seg.length === 2 && m === 'GET') return getPublicOrder(env, ref);
    if (seg.length === 3 && m === 'POST') {
      if (seg[2] === 'pay') return startPayment(request, env, url, ref);
      if (seg[2] === 'demo-confirm') return demoConfirm(env, ref, await readJson(request));
      if (seg[2] === 'demo-cancel') return demoCancel(env, ref, await readJson(request));
    }
    if (seg.length === 4 && seg[2] === 'pay' && seg[3] === 'verify' && m === 'POST') return verifyPayment(env, ref);
  }

  if (seg[0] === 'pay' && seg.length === 2 && m === 'POST') {
    if (seg[1] === 'wave') return waveWebhook(request, env);
    if (seg[1] === 'om-callback') return omCallback(request, env);
  }

  // ---- admin
  if (seg[0] === 'admin') {
    if (seg.length === 2 && seg[1] === 'login' && m === 'POST') return adminLogin(request, env);
    const guard = adminGuard(request, env);
    if (guard) return guard;
    if (seg.length === 2 && seg[1] === 'me' && m === 'GET') return json({ ok: true, config: configPayload(env) });
    if (seg.length === 2 && seg[1] === 'orders' && m === 'GET') return adminOrders(env, url.searchParams.get('range') || 'today');
    if (seg.length === 3 && seg[1] === 'orders' && m === 'PATCH') return adminPatchOrder(request, env, seg[2]);
    if (seg.length === 2 && seg[1] === 'stats' && m === 'GET') return adminStats(env, url.searchParams.get('range') || 'today');
    if (seg.length === 1 && m === 'GET') return json({ ok: true, service: 'belleview-resto-admin' });
  }

  return json({ error: 'not_found' }, 404);
}

export async function onRequest(context) {
  try {
    return await route(context);
  } catch (err) {
    console.error('[api] unhandled', (err && err.stack) || err);
    return json({ error: 'server_error', message: 'Erreur serveur. Merci de réessayer.' }, 500);
  }
}

/* BelleView Resto — tableau de bord propriétaire / caisse */
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function money(n) { return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f') + '\u00a0F'; }
  function sum(arr, key) { return arr.reduce(function (n, o) { return n + (Number(o[key]) || 0); }, 0); }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function ssGet(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function ssSet(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} }
  function ssDel(k) { try { sessionStorage.removeItem(k); } catch (e) {} }

  var STATUS = {
    new: { label: 'Nouvelle', cls: 'new' },
    preparing: { label: 'En préparation', cls: 'preparing' },
    served: { label: 'Servie', cls: 'served' },
    cancelled: { label: 'Annulée', cls: 'cancelled' }
  };
  var PERIOD_LABEL = { today: 'Aujourd’hui', '7d': '7 derniers jours', '30d': '30 derniers jours', all: 'Depuis le début' };

  var S = {
    token: '',
    tab: 'orders',
    orders: [],
    known: {},
    firstLoad: true,
    resetKnown: false,
    filter: 'all',
    range: 'today',
    statsRange: 'today',
    sound: lsGet('bv_admin_sound') !== '0',
    pollTimer: null,
    nextRefresh: null,
    loading: false,
    sig: '',
    freshIds: {},
    audioCtx: null,
    config: { wave: false, orange: false },
    qrRendered: false,
    qrBase: lsGet('bv_admin_qr_base') || '',
    titleTimer: null,
    unseen: 0
  };

  /* ---------------- API ---------------- */
  // Jeton de session aléatoire délivré par /api/admin/login (valable 12 h, révocable).
  // Le code d'accès PIN n'est jamais conservé ni renvoyé à chaque requête.
  var TOKEN_KEY = 'bv_admin_token';
  function getToken() { return S.token || ssGet(TOKEN_KEY) || ''; }

  async function api(path, opts) {
    opts = opts || {};
    var headers = { 'Accept': 'application/json', 'Authorization': 'Bearer ' + getToken() };
    if (opts.body) headers['Content-Type'] = 'application/json';
    var res = await fetch(path, { method: opts.method || 'GET', headers: headers, body: opts.body ? JSON.stringify(opts.body) : undefined, cache: 'no-store' });
    var data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (res.status === 401) { logout(true, 'Session expirée. Entrez à nouveau le code d’accès.'); var err = new Error('unauthorized'); err.unauthorized = true; throw err; }
    if (!res.ok) {
      var e2 = new Error((data && (data.message || data.error)) || ('Erreur ' + res.status));
      e2.code = data && data.error;
      e2.status = res.status;
      throw e2;
    }
    return data || {};
  }

  /* ---------------- Connexion ---------------- */
  function showLogin(message) {
    stopPolling();
    $('#appView').hidden = true;
    $('#loginView').hidden = false;
    var e = $('#loginError');
    if (message) { e.textContent = message; e.hidden = false; } else { e.hidden = true; }
    setTimeout(function () { var p = $('#pin'); if (p) p.focus(); }, 60);
  }

  function showApp() {
    $('#loginView').hidden = true;
    $('#appView').hidden = false;
    S.firstLoad = true;
    S.known = {};
    S.sig = '';
    S.unseen = 0;
    updateSoundBtn();
    updateLive(true);
    startPolling();
    switchTab('orders');
    setTimeout(function () { refreshOrders(); }, 50);
  }

  function logout(expired, message) {
    stopPolling();
    var t = getToken();
    if (t) {
      try { fetch('/api/admin/logout', { method: 'POST', headers: { 'Authorization': 'Bearer ' + t } }).catch(function () {}); } catch (e) {}
    }
    ssDel(TOKEN_KEY);
    S.token = '';
    S.orders = [];
    showLogin(message || '');
  }

  async function onLogin(e) {
    e.preventDefault();
    var input = $('#pin'), btn = $('#loginBtn'), errEl = $('#loginError');
    var p = (input.value || '').trim();
    if (!p) { errEl.textContent = 'Entrez le code d’accès.'; errEl.hidden = false; input.focus(); return; }
    btn.disabled = true; btn.textContent = 'Connexion…'; errEl.hidden = true;
    try {
      var res = await fetch('/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin: p }) });
      var data = null; try { data = await res.json(); } catch (e2) {}
      if (res.ok && data && data.token) {
        S.token = data.token; ssSet(TOKEN_KEY, data.token); input.value = '';
        initAudio();
        showApp();
      } else if (res.status === 503) {
        errEl.textContent = 'Le tableau de bord n’est pas encore activé (code d’accès ADMIN_PIN manquant côté serveur).';
        errEl.hidden = false;
      } else if (res.status === 401) {
        errEl.textContent = 'Code d’accès incorrect.'; errEl.hidden = false; input.select();
      } else if (res.status === 429) {
        errEl.textContent = 'Trop d’essais incorrects. Réessayez dans quelques minutes.'; errEl.hidden = false;
      } else {
        errEl.textContent = 'Connexion impossible pour le moment. Réessayez.'; errEl.hidden = false;
      }
    } catch (e3) {
      errEl.textContent = 'Connexion impossible. Vérifiez votre réseau.'; errEl.hidden = false;
    } finally {
      btn.disabled = false; btn.textContent = 'Se connecter';
    }
  }

  /* ---------------- Direct / polling ---------------- */
  function updateLive(ok) {
    var pill = $('#livePill');
    if (!pill) return;
    pill.classList.toggle('is-off', !ok);
    $('#liveText').textContent = ok ? 'En direct' : 'Hors ligne';
  }

  function startPolling() {
    stopPolling();
    S.pollTimer = setInterval(function () {
      if (document.hidden) return;
      if (S.tab === 'orders') refreshOrders();
      else if (S.tab === 'stats') loadStats(true);
    }, 4000);
  }
  function stopPolling() { if (S.pollTimer) { clearInterval(S.pollTimer); S.pollTimer = null; } }

  async function refreshOrders() {
    if (S.loading || !getToken()) return;
    S.loading = true;
    try {
      var d = await api('/api/admin/orders?range=' + encodeURIComponent(S.range));
      S.loading = false;
      updateLive(true);
      if (d.config) S.config = d.config;
      var orders = d.orders || [];
      var news = [];
      if (S.firstLoad || S.resetKnown) {
        orders.forEach(function (o) { S.known[o.id] = true; });
        S.firstLoad = false; S.resetKnown = false;
      } else {
        orders.forEach(function (o) { if (!S.known[o.id]) { S.known[o.id] = true; if (o.status !== 'cancelled') news.push(o); } });
      }
      S.orders = orders;
      // les nouvelles commandes restent en tête
      if (news.length) {
        news.forEach(function (o) { S.freshIds[o.id] = true; S.unseen++; });
        if (S.filter !== 'all' && news.some(function (o) { return o.status !== S.filter; })) { /* garde le filtre courant */ }
        news.forEach(notifyNew);
        updateTitle();
      }
      renderKpis();
      renderOrders();
      updateNewBadge();
    } catch (e) {
      S.loading = false;
      if (!e.unauthorized) updateLive(false);
    }
  }

  function updateTitle() {
    var base = 'Tableau de bord — BelleView Resto';
    if (S.unseen > 0 && document.hidden) document.title = '(' + S.unseen + ') Nouvelle commande — BelleView Resto';
    else document.title = base;
  }

  /* ---------------- Notifications ---------------- */
  function initAudio() {
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!S.audioCtx && Ctx) S.audioCtx = new Ctx();
      if (S.audioCtx && S.audioCtx.state === 'suspended') S.audioCtx.resume();
    } catch (e) {}
  }

  function beep() {
    if (!S.sound) return;
    try {
      initAudio();
      var ctx = S.audioCtx;
      if (!ctx) return;
      var now = ctx.currentTime;
      [880, 1174.66, 1567.98].forEach(function (freq, i) {
        var o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine'; o.frequency.value = freq;
        var t0 = now + i * 0.17;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(0.3, t0 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.34);
        o.connect(g); g.connect(ctx.destination);
        o.start(t0); o.stop(t0 + 0.36);
      });
    } catch (e) {}
  }

  function updateSoundBtn() {
    var b = $('#soundBtn');
    if (!b) return;
    b.setAttribute('aria-pressed', S.sound ? 'true' : 'false');
    b.textContent = S.sound ? '🔔 Son activé' : '🔕 Son coupé';
  }

  function notifyNew(o) {
    beep();
    admToast('Nouvelle commande — Table ' + (o.table || '?'), o.ref + ' · ' + money(o.total) + ' · ' + (o.items || []).reduce(function (n, it) { return n + it.qty; }, 0) + ' article(s)', o.id);
    try {
      if ('Notification' in window && Notification.permission === 'granted') {
        var n = new Notification('Nouvelle commande — Table ' + (o.table || '?'), { body: o.ref + ' · ' + money(o.total) + ' — ' + (o.payment_method === 'cash' ? 'paiement sur place' : o.payment_method === 'wave' ? 'Wave' : 'Orange Money'), tag: 'bv-order-' + o.id });
        n.onclick = function () { window.focus(); jumpToOrder(o.id); n.close(); };
      }
    } catch (e) {}
  }

  function admToast(title, text, orderId) {
    var wrap = $('#admToasts');
    if (!wrap) return;
    var el = document.createElement('div');
    el.className = 'adm-toast adm-toast--new';
    el.innerHTML = '<div style="flex:1;min-width:0"><b>' + esc(title) + '</b><span>' + esc(text) + '</span></div>' +
      '<button type="button">Voir</button>';
    el.querySelector('button').addEventListener('click', function () { jumpToOrder(orderId); dismiss(); });
    wrap.appendChild(el);
    var timer = setTimeout(dismiss, 9000);
    function dismiss() { clearTimeout(timer); el.classList.add('is-out'); setTimeout(function () { el.remove(); }, 260); }
  }

  function jumpToOrder(orderId) {
    S.filter = 'all';
    syncFilters();
    if (S.tab !== 'orders') switchTab('orders');
    renderOrders();
    var el = $('.ocard[data-id="' + orderId + '"]');
    if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.classList.add('is-fresh'); setTimeout(function () { el.classList.remove('is-fresh'); }, 2400); }
  }

  /* ---------------- Rendu : KPI + commandes ---------------- */
  function renderKpis() {
    var orders = S.orders;
    var valid = orders.filter(function (o) { return o.status !== 'cancelled'; });
    var paid = valid.filter(function (o) { return o.payment_status === 'paid'; });
    var due = valid.filter(function (o) { return o.payment_status !== 'paid'; });
    var active = valid.filter(function (o) { return o.status === 'new' || o.status === 'preparing'; });
    var news = valid.filter(function (o) { return o.status === 'new'; });
    var cancelled = orders.length - valid.length;
    var scope = PERIOD_LABEL[S.range] || '';
    $('#ordersKpis').innerHTML =
      '<div class="kpi kpi--terra"><small>Encaissé · ' + esc(scope) + '</small><strong>' + esc(money(sum(paid, 'total'))) + '</strong><em>' + paid.length + ' commande' + (paid.length > 1 ? 's' : '') + ' payée' + (paid.length > 1 ? 's' : '') + '</em></div>' +
      '<div class="kpi"><small>À encaisser</small><strong>' + esc(money(sum(due, 'total'))) + '</strong><em>' + due.length + ' commande' + (due.length > 1 ? 's' : '') + ' en attente de règlement</em></div>' +
      '<div class="kpi"><small>Commandes</small><strong>' + valid.length + '</strong><em>' + (cancelled ? cancelled + ' annulée' + (cancelled > 1 ? 's' : '') : 'aucune annulation') + '</em></div>' +
      '<div class="kpi"><small>En cours</small><strong>' + active.length + '</strong><em>' + news.length + ' nouvelle' + (news.length > 1 ? 's' : '') + ' à accepter</em></div>';
  }

  function updateNewBadge() {
    var badge = $('#tabNewBadge');
    if (!badge) return;
    var n = S.orders.filter(function (o) { return o.status === 'new'; }).length;
    badge.hidden = n === 0;
    badge.textContent = n;
  }

  function methodLabel(m) { return m === 'wave' ? 'Wave' : m === 'orange_money' ? 'Orange Money' : 'Sur place'; }

  function timeHtml(o) {
    try {
      var d = new Date(String(o.created_at).replace(' ', 'T') + 'Z');
      var now = new Date();
      var time = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' });
      var sameDay = d.toLocaleDateString('fr-FR', { timeZone: 'Africa/Dakar' }) === now.toLocaleDateString('fr-FR', { timeZone: 'Africa/Dakar' });
      return (sameDay ? '' : d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', timeZone: 'Africa/Dakar' }) + ' · ') + time;
    } catch (e) { return ''; }
  }

  function payChip(o) {
    if (o.payment_status === 'paid') return '<span class="ochip ochip--paid">✓ Payé · ' + esc(methodLabel(o.payment_method)) + '</span>';
    if (o.payment_status === 'pending') return '<span class="ochip ochip--pending">⏳ Paiement ' + esc(methodLabel(o.payment_method)) + ' en attente</span>';
    if (o.payment_status === 'failed') return '<span class="ochip ochip--failed">✕ Paiement ' + esc(methodLabel(o.payment_method)) + ' échoué</span>';
    return '<span class="ochip ochip--unpaid">À encaisser sur place</span>';
  }

  function cardHtml(o) {
    var st = STATUS[o.status] || STATUS.new;
    var actions = '';
    var id = esc(o.id);
    if (o.status === 'new') actions += '<button class="abtn abtn--primary abtn--sm" type="button" data-act="status" data-status="preparing" data-id="' + id + '">Accepter · en préparation</button>';
    if (o.status === 'new' || o.status === 'preparing') actions += '<button class="abtn abtn--ok abtn--sm" type="button" data-act="status" data-status="served" data-id="' + id + '">Marquer servie</button>';
    if (o.payment_status !== 'paid' && o.status !== 'cancelled') actions += '<button class="abtn abtn--soft abtn--sm" type="button" data-act="paid" data-id="' + id + '">Encaissé' + (o.payment_method !== 'cash' ? ' (' + esc(methodLabel(o.payment_method)) + ')' : '') + '</button>';
    if (o.status !== 'cancelled' && o.status !== 'served') actions += '<button class="abtn abtn--danger abtn--sm" type="button" data-act="status" data-status="cancelled" data-id="' + id + '">Annuler</button>';
    if (o.status === 'cancelled' && o.payment_status !== 'paid') actions += '<button class="abtn abtn--soft abtn--sm" type="button" data-act="status" data-status="new" data-id="' + id + '">Rétablir</button>';
    var items = (o.items || []).map(function (it) {
      return '<li><span><b>' + it.qty + '×</b>' + esc(it.name_fr) + '</span><span>' + esc(money(it.line_total)) + '</span></li>';
    }).join('');
    var payInfo = (o.customer_name ? 'Client : ' + esc(o.customer_name) + ' · ' : '') + 'Règlement : ' + esc(o.payment_method === 'cash' ? 'espèces / sur place' : methodLabel(o.payment_method));
    if (o.paid_at && o.payment_status === 'paid') payInfo += ' · payé à ' + timeHtml({ created_at: o.paid_at });
    return '<article class="ocard st-' + st.cls + (S.freshIds[o.id] ? ' is-fresh' : '') + '" data-id="' + id + '">' +
      '<div class="ocard-head">' +
        '<div class="ocard-table"><span>Table</span><strong>' + (o.table ? esc(o.table) : '—') + '</strong></div>' +
        '<div class="ocard-meta"><div class="ocard-ref">' + esc(o.ref) + ' <span>· ' + esc(timeHtml(o)) + '</span></div>' +
          '<div class="ochips"><span class="ochip ochip--' + st.cls + '">' + (o.status === 'new' ? '● ' : '') + esc(st.label) + '</span>' + payChip(o) + '</div></div>' +
        '<div class="ocard-total">' + esc(money(o.total)) + '<small>' + (o.items || []).reduce(function (n, it) { return n + it.qty; }, 0) + ' article(s)</small></div>' +
      '</div>' +
      '<ul class="ocard-items">' + items + '</ul>' +
      (o.note ? '<p class="ocard-note"><strong>Note cuisine :</strong> ' + esc(o.note) + '</p>' : '') +
      '<p class="ocard-pay">' + payInfo + '</p>' +
      '<div class="ocard-actions">' + actions + '</div>' +
    '</article>';
  }

  function renderOrders() {
    var list = $('#ordersList'), empty = $('#ordersEmpty');
    if (!list) return;
    var orders = S.orders.filter(function (o) { return S.filter === 'all' || o.status === S.filter; });
    var sig = S.filter + '|' + orders.map(function (o) { return [o.id, o.status, o.payment_status, o.updated_at].join(':'); }).join(',') + '|' + Object.keys(S.freshIds).join(',');
    if (sig === S.sig) return;
    S.sig = sig;
    list.innerHTML = orders.map(cardHtml).join('');
    empty.hidden = orders.length > 0;
    list.hidden = orders.length === 0;
    // les commandes "fresh" ne clignotent qu'une fois
    if (Object.keys(S.freshIds).length) {
      var ids = Object.keys(S.freshIds);
      setTimeout(function () { ids.forEach(function (id) { delete S.freshIds[id]; }); S.sig = ''; }, 1500);
    }
  }

  function syncFilters() {
    $$('#orderFilters .filter').forEach(function (b) { b.classList.toggle('is-active', b.getAttribute('data-status') === S.filter); });
  }

  async function changeOrder(id, patch) {
    try {
      await api('/api/admin/orders/' + encodeURIComponent(id), { method: 'PATCH', body: patch });
      S.sig = '';
      await refreshOrders();
      if (S.tab === 'stats') loadStats(true);
    } catch (e) {
      if (!e.unauthorized) admToast('Action impossible', e.message || 'Réessayez.', null);
    }
  }

  /* ---------------- Statistiques ---------------- */
  async function loadStats(silent) {
    var root = $('#statsRoot');
    if (!root || !getToken()) return;
    if (!silent) root.innerHTML = '<div class="empty-adm">Chargement des statistiques…</div>';
    try {
      var d = await api('/api/admin/stats?range=' + encodeURIComponent(S.statsRange));
      renderStats(d);
    } catch (e) {
      if (!e.unauthorized && !silent) root.innerHTML = '<div class="empty-adm">Statistiques indisponibles pour le moment.</div>';
    }
  }

  function renderStats(d) {
    var root = $('#statsRoot');
    if (!root) return;
    var t = d.totals || {};
    var payments = d.payments || [];
    var top = d.top_items || [];
    var days = d.by_day || [];
    var maxDay = Math.max.apply(null, [1].concat(days.map(function (x) { return Number(x.paid) || 0; })));
    var payTotal = payments.reduce(function (n, p) { return n + (Number(p.amount) || 0); }, 0) || 1;
    var maxTop = Math.max.apply(null, [1].concat(top.map(function (x) { return Number(x.qty) || 0; })));
    var cfg = d.config || S.config || {};

    var payRows = payments.map(function (p) {
      var pct = Math.round((Number(p.amount) || 0) / payTotal * 100);
      return '<div class="bar-row"><span>' + esc(methodLabel(p.method)) + ' <small style="color:var(--muted);font-weight:600">(' + p.count + ')</small></span>' +
        '<div class="bar-track"><div class="bar-fill bar-fill--' + esc(p.method) + '" style="width:' + pct + '%"></div></div>' +
        '<span class="bar-val">' + esc(money(p.amount)) + '</span></div>';
    }).join('') || '<p class="stats-note" style="margin:0">Aucun paiement sur cette période.</p>';

    var topRows = top.map(function (it, i) {
      var pct = Math.round((Number(it.qty) || 0) / maxTop * 100);
      return '<div class="bar-row"><span>' + (i + 1) + '. ' + esc(it.name_fr) + '</span>' +
        '<div class="bar-track"><div class="bar-fill" style="width:' + pct + '%"></div></div>' +
        '<span class="bar-val">' + it.qty + ' × · ' + esc(money(it.revenue)) + '</span></div>';
    }).join('') || '<p class="stats-note" style="margin:0">Aucune vente sur cette période.</p>';

    var chart = days.length ? '<div class="chart" role="img" aria-label="Chiffre d’affaires encaissé par jour">' + days.map(function (x) {
      var v = Number(x.paid) || 0;
      var h = v > 0 ? Math.max(4, Math.round(v / maxDay * 100)) : 2;
      var dt = String(x.day || '').slice(8, 10) + '/' + String(x.day || '').slice(5, 7);
      return '<div class="chart-col" title="' + esc(x.day) + ' — ' + esc(money(v)) + ' encaissés · ' + (x.orders || 0) + ' commande(s)">' +
        '<div class="chart-bar' + (v > 0 ? '' : ' is-zero') + '" style="height:' + h + '%">' + (v > 0 ? '<b>' + esc(money(v).replace(/\u00a0F$/, '')) + '</b>' : '') + '</div>' +
        '<small>' + esc(dt) + '</small></div>';
    }).join('') + '</div>' : '';

    var onlineLine = (cfg.wave || cfg.orange)
      ? 'Paiement en ligne actif : ' + [cfg.wave ? 'Wave ✓' : 'Wave ✗', cfg.orange ? 'Orange Money ✓' : 'Orange Money ✗'].join(' · ')
      : 'Paiement en ligne en mode démonstration (clés marchands Wave / Orange Money non configurées).';

    root.innerHTML =
      '<div class="kpis">' +
        '<div class="kpi kpi--terra"><small>Encaissé · ' + esc(PERIOD_LABEL[S.statsRange]) + '</small><strong>' + esc(money(t.revenue_paid)) + '</strong><em>' + (t.paid_orders || 0) + ' commande(s) payée(s)</em></div>' +
        '<div class="kpi"><small>Chiffre d’affaires</small><strong>' + esc(money(t.revenue_total)) + '</strong><em>' + (t.orders || 0) + ' commande(s) valide(s)</em></div>' +
        '<div class="kpi"><small>Panier moyen</small><strong>' + esc(money(t.avg_ticket)) + '</strong><em>' + (t.items_sold || 0) + ' article(s) vendu(s)</em></div>' +
        '<div class="kpi"><small>Reste à encaisser</small><strong>' + esc(money(t.revenue_pending)) + '</strong><em>' + (t.cancelled || 0) + ' commande(s) annulée(s)</em></div>' +
      '</div>' +
      '<div class="stats-sec"><h3>Chiffre d’affaires encaissé par jour</h3>' + (chart || '<p class="stats-note" style="margin:0">Aucune donnée.</p>') + '</div>' +
      '<div class="stats-two">' +
        '<div class="stats-sec"><h3>Moyens de paiement</h3><div class="bars">' + payRows + '</div></div>' +
        '<div class="stats-sec"><h3>Plats les plus vendus</h3><div class="bars">' + topRows + '</div></div>' +
      '</div>' +
      '<p class="stats-note">' + esc(onlineLine) + ' — Les montants regroupent les commandes non annulées. « Encaissé » = paiements confirmés (Wave, Orange Money ou espèces marquées payées). Les statistiques sont mises à jour automatiquement.</p>';
  }

  /* ---------------- QR codes ---------------- */
  function initQr() {
    var base = $('#qrBase');
    if (base && !base.value) base.value = S.qrBase || location.origin;
    renderQr();
  }

  // QR stylisé : points arrondis, yeux terracotta, monogramme « BV » au centre (niveau de correction H).
  function buildQrSvg(url, n) {
    var qr = qrcode(0, 'H');
    qr.addData(url);
    qr.make();
    var N = qr.getModuleCount();
    var Z = 3; // marge blanche (quiet zone) en modules
    var S = N + Z * 2;
    var INK = '#17120e', TERRA = '#a8370b';
    var inFinder = function (r, c) {
      return (r < 7 && c < 7) || (r < 7 && c >= N - 7) || (r >= N - 7 && c < 7);
    };
    var hasAlign = N >= 25;
    var inAlign = function (r, c) {
      return hasAlign && r >= N - 9 && r <= N - 5 && c >= N - 9 && c <= N - 5;
    };
    var dots = [];
    for (var r = 0; r < N; r++) {
      for (var c = 0; c < N; c++) {
        if (!qr.isDark(r, c) || inFinder(r, c) || inAlign(r, c)) continue;
        dots.push('<circle cx="' + (c + 0.5) + '" cy="' + (r + 0.5) + '" r="0.44"/>');
      }
    }
    var eye = function (x, y) {
      return '<rect x="' + (x + 0.5) + '" y="' + (y + 0.5) + '" width="6" height="6" rx="1.7" fill="none" stroke="' + TERRA + '" stroke-width="1"/>' +
        '<rect x="' + (x + 2) + '" y="' + (y + 2) + '" width="3" height="3" rx="0.95" fill="' + TERRA + '"/>';
    };
    var align = '';
    if (hasAlign) {
      align = '<rect x="' + (N - 8.5) + '" y="' + (N - 8.5) + '" width="4" height="4" rx="1.25" fill="none" stroke="' + INK + '" stroke-width="1"/>' +
        '<rect x="' + (N - 7) + '" y="' + (N - 7) + '" width="1" height="1" rx="0.34" fill="' + INK + '"/>';
    }
    var cx = N / 2;
    var b = N >= 41 ? 6.8 : (N >= 33 ? 5.8 : 5.4);
    var badge = '<rect x="' + (cx - b / 2) + '" y="' + (cx - b / 2) + '" width="' + b + '" height="' + b + '" rx="' + (b * 0.29) + '" fill="#fbf7ef" stroke="' + TERRA + '" stroke-width="0.32"/>' +
      '<text x="' + cx + '" y="' + (cx + b * 0.17) + '" text-anchor="middle" font-family="\'Playfair Display\', Georgia, \'Times New Roman\', serif" font-style="italic" font-weight="700" font-size="' + (b * 0.48) + '" fill="' + TERRA + '">BV</text>';
    return '<svg class="qr-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + S + ' ' + S + '" role="img" aria-label="QR code pour la table ' + n + '">' +
      '<rect width="' + S + '" height="' + S + '" rx="2.4" fill="#ffffff"/>' +
      '<g transform="translate(' + Z + ' ' + Z + ')">' +
        '<g fill="' + INK + '">' + dots.join('') + '</g>' +
        eye(0, 0) + eye(N - 7, 0) + eye(0, N - 7) + align + badge +
      '</g>' +
    '</svg>';
  }

  function renderQr() {
    var baseEl = $('#qrBase');
    if (!baseEl) return;
    var base = (baseEl.value || location.origin).trim().replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(base)) base = 'https://' + base;
    baseEl.value = base;
    var from = parseInt($('#qrFrom').value, 10); if (!(from >= 1)) from = 1;
    var to = parseInt($('#qrTo').value, 10); if (!(to >= 1)) to = 20;
    from = Math.min(from, 200); to = Math.min(to, 200);
    if (to < from) { var tmp = from; from = to; to = tmp; }
    if (to - from > 49) to = from + 49;
    $('#qrFrom').value = from; $('#qrTo').value = to;
    var area = $('#qrPrintArea');
    var html = '';
    var sun = '<span class="qr-sun" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="10" r="4" fill="#3a2406"/><path d="M4 16c2.2-1.6 4.4-1.6 6.6 0s4.4 1.6 6.6 0M6.5 19.5c1.6-1.1 3.1-1.1 4.7 0s3.1 1.1 4.7 0" stroke="#3a2406" stroke-width="1.8" stroke-linecap="round"/></svg></span>';
    for (var n = from; n <= to; n++) {
      var url = base + '/t/' + n;
      var svg = '';
      try { svg = buildQrSvg(url, n); } catch (e) { svg = '<p style="font-size:.7rem;color:#b3261e">QR code impossible pour cette adresse.</p>'; }
      html += '<article class="qr-card">' +
        '<header class="qr-head">' + sun +
          '<div class="qr-brand"><span class="qr-brand-name">BelleView <em>Resto</em></span><span class="qr-brand-sub">Carte &amp; commande</span></div>' +
        '</header>' +
        '<div class="qr-body">' +
          '<div class="qr-code">' + svg + '</div>' +
          '<p class="qr-step">Scannez et commandez</p>' +
        '</div>' +
        '<footer class="qr-foot"><span>Sendou, Petite Côte — Dakar</span><span>+221 78 431 99 99</span></footer>' +
      '</article>';
    }
    area.innerHTML = html;
    var hint = $('#qrHint');
    if (hint) hint.textContent = (to - from + 1) + ' QR code' + (to - from > 0 ? 's' : '') + ' généré' + (to - from > 0 ? 's' : '') + ' vers ' + base + '/t/… — imprimez-les, plastifiez-les et posez-les sur les tables.';
    S.qrRendered = true;
    S.qrBase = base;
    lsSet('bv_admin_qr_base', base);
  }

  /* ---------------- Onglets ---------------- */
  function switchTab(name) {
    if (['orders', 'stats', 'qr'].indexOf(name) === -1) name = 'orders';
    S.tab = name;
    $$('.adm-tab').forEach(function (b) { b.classList.toggle('is-active', b.getAttribute('data-tab') === name); b.setAttribute('aria-selected', b.getAttribute('data-tab') === name ? 'true' : 'false'); });
    ['orders', 'stats', 'qr'].forEach(function (t) { var p = $('#panel-' + t); if (p) p.hidden = t !== name; });
    if (name === 'stats') loadStats();
    if (name === 'qr' && !S.qrRendered) initQr();
  }

  /* ---------------- Événements ---------------- */
  function bind() {
    $('#loginForm').addEventListener('submit', onLogin);
    $('#logoutBtn').addEventListener('click', function () { logout(false, ''); });

    $('#admTabs').addEventListener('click', function (e) {
      var b = e.target.closest('[data-tab]');
      if (b) switchTab(b.getAttribute('data-tab'));
    });

    $('#soundBtn').addEventListener('click', function () {
      S.sound = !S.sound;
      lsSet('bv_admin_sound', S.sound ? '1' : '0');
      updateSoundBtn();
      if (S.sound) {
        initAudio(); beep();
        try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } catch (e) {}
      }
    });

    $('#refreshBtn').addEventListener('click', function () {
      if (S.tab === 'orders') refreshOrders(); else if (S.tab === 'stats') loadStats(); else if (S.tab === 'qr') renderQr();
    });

    $('#orderFilters').addEventListener('click', function (e) {
      var b = e.target.closest('[data-status]');
      if (!b) return;
      S.filter = b.getAttribute('data-status');
      syncFilters();
      renderOrders();
    });

    $('#orderRange').addEventListener('change', function (e) {
      S.range = e.target.value;
      S.resetKnown = true;
      S.sig = '';
      refreshOrders();
    });

    $('#ordersList').addEventListener('click', function (e) {
      var b = e.target.closest('[data-act]');
      if (!b) return;
      var id = b.getAttribute('data-id');
      var act = b.getAttribute('data-act');
      $$('button', b.parentNode).forEach(function (x) { x.disabled = true; });
      if (act === 'status') changeOrder(id, { status: b.getAttribute('data-status') });
      else if (act === 'paid') changeOrder(id, { payment_status: 'paid' });
    });

    $('#statsRange').addEventListener('click', function (e) {
      var b = e.target.closest('[data-range]');
      if (!b) return;
      S.statsRange = b.getAttribute('data-range');
      $$('#statsRange button').forEach(function (x) { x.classList.toggle('is-active', x === b); });
      loadStats();
    });

    var qrBase = $('#qrBase'), qrFrom = $('#qrFrom'), qrTo = $('#qrTo');
    $('#qrGenerate').addEventListener('click', renderQr);
    $('#qrPrint').addEventListener('click', function () { if (!S.qrRendered) renderQr(); setTimeout(function () { window.print(); }, 120); });
    $('.qr-form').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); renderQr(); } });

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) {
        S.unseen = 0; updateTitle();
        if (getToken() && S.tab === 'orders') refreshOrders();
      }
    });
  }

  /* ---------------- Démarrage ---------------- */
  async function boot() {
    bind();
    updateSoundBtn();
    ssDel('bv_admin_pin'); // purge des anciennes versions qui conservaient le PIN en session
    var saved = ssGet(TOKEN_KEY);
    if (!saved) { showLogin(''); return; }
    S.token = saved;
    try {
      var res = await fetch('/api/admin/me', { headers: { 'Accept': 'application/json', 'Authorization': 'Bearer ' + saved } });
      if (res.ok) { showApp(); }
      else if (res.status === 401) { S.token = ''; ssDel(TOKEN_KEY); showLogin(''); }
      else { showLogin('Le tableau de bord n’est pas encore activé (code d’accès manquant côté serveur).'); }
    } catch (e) { showLogin('Connexion impossible. Vérifiez votre réseau puis rechargez la page.'); }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

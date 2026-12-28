/* BelleView Resto — suivi de commande (merci.html) et page de paiement (paiement.html) */
(function () {
  'use strict';

  var SITE = window.BV_SITE || {};
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  function t(k, v) { return window.bvT(k, v); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  var LS_LANG = 'bv_lang_v1';

  var I = {
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12.5l5 5L20 6.5"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    route: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h9a3 3 0 010 6H8a3 3 0 000 6h12"/><path d="M17 15l3 3-3 3"/></svg>',
    fire: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3c1 3.5-3 5-3 9a4 4 0 008 0c0-2-1-3-2-4 0 2-1 3-2 3 1-3 0-6-1-8z"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>',
    alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4l9 16H3L12 4z"/><path d="M12 10v4M12 17h.01"/></svg>',
    bag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8h12l1 12H5L6 8z"/><path d="M9 8V6a3 3 0 016 0v2"/></svg>',
    heart: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 20.6s-7.6-4.6-9.5-9.2C1.1 7.6 3.3 4 6.9 4c2 0 3.9 1 5.1 2.6C13.2 5 15.1 4 17.1 4c3.6 0 5.8 3.6 4.4 7.4-1.9 4.6-9.5 9.2-9.5 9.2z"/></svg>'
  };

  var page = document.body.getAttribute('data-page');
  var params = new URLSearchParams(location.search);
  var state = {
    lang: 'fr',
    ref: (params.get('ref') || '').trim(),
    method: (params.get('method') || 'wave').trim(),
    payParam: params.get('pay') || '',
    paidParam: params.get('paid') || '',
    order: null,
    error: '',
    loading: true,
    verifying: false,
    busy: false,
    banner: '',
    celebrate: false,
    config: { mode: 'demo', wave: false, orange: false }
  };

  try { var sl = localStorage.getItem(LS_LANG); state.lang = sl === '"en"' || sl === 'en' ? 'en' : 'fr'; } catch (e) {}

  function money(n) {
    var v = Number(n) || 0;
    if (state.lang === 'en') return v.toLocaleString('en-US') + ' FCFA';
    return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f') + '\u00a0F';
  }
  function methodLabel(m) { return m === 'wave' ? 'Wave' : m === 'orange_money' ? 'Orange Money' : (state.lang === 'en' ? 'On site' : 'Sur place'); }
  function itemName(it) { return state.lang === 'en' ? it.name_en : it.name_fr; }
  function timeLabel(iso) {
    try { return new Date(String(iso).replace(' ', 'T') + (String(iso).indexOf('Z') === -1 && String(iso).indexOf('+') === -1 ? 'Z' : '')).toLocaleTimeString(state.lang === 'en' ? 'en-GB' : 'fr-FR', { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; }
  }

  function applyI18n() {
    window.BV_LANG = state.lang;
    document.documentElement.lang = state.lang;
    $$('[data-i18n]').forEach(function (el) { el.textContent = t(el.getAttribute('data-i18n')); });
    $$('[data-i18n-aria]').forEach(function (el) { el.setAttribute('aria-label', t(el.getAttribute('data-i18n-aria'))); });
    if (page === 'pay') document.title = t('meta.pay');
    else if (page === 'track') document.title = t('meta.track');
    syncLangSwitch();
  }

  // Sélecteur de langue FR | EN : la langue active est celle de la page (FR en français, EN en anglais).
  function syncLangSwitch() {
    var sw = $('#langSwitch');
    if (!sw) return;
    $$('.lang-opt', sw).forEach(function (b) {
      var code = b.getAttribute('data-lang');
      var on = code === state.lang;
      var key = code === 'fr' ? (on ? 'lang.frCurrent' : 'lang.frSwitch') : (on ? 'lang.enCurrent' : 'lang.enSwitch');
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.setAttribute('aria-label', t(key));
      b.setAttribute('title', t(key));
    });
  }

  async function api(url, options) {
    var res = await fetch(url, options);
    var data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    return { ok: res.ok, status: res.status, data: data || {} };
  }

  function setOrderFromResponse(data) {
    if (data && data.order) state.order = data.order; else state.order = data || null;
  }

  async function loadOrder(showLoading) {
    if (!state.ref) { state.loading = false; state.error = 'notfound'; render(); return; }
    var prevStatus = state.order ? state.order.status : '';
    try {
      var r = await api('/api/orders/' + encodeURIComponent(state.ref));
      if (r.ok && r.data && r.data.ref) {
        // La caisse vient de marquer la commande « servie » → message de remerciement au client
        if (page === 'track' && prevStatus && prevStatus !== 'served' && r.data.status === 'served') state.celebrate = true;
        state.order = r.data; state.error = '';
      }
      else if (r.status === 404) { state.error = 'notfound'; }
      else { state.error = 'generic'; }
    } catch (e) { if (!state.order) state.error = 'network'; }
    state.loading = false;
    var celebrateNow = state.celebrate;
    render();
    if (celebrateNow) celebrateServed();
  }

  /* ---------- Remerciement quand la commande est servie ---------- */
  var audioCtx = null;
  function unlockAudio() {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch (e) {}
  }
  function thanksChime() {
    try {
      if (!audioCtx) return;
      if (audioCtx.state === 'suspended') audioCtx.resume();
      if (audioCtx.state !== 'running') return;
      var now = audioCtx.currentTime + 0.03;
      [523.25, 659.25, 783.99, 1046.5].forEach(function (freq, i) {
        var t0 = now + i * 0.13;
        var osc = audioCtx.createOscillator();
        var gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(0.14, t0 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.62);
        osc.connect(gain); gain.connect(audioCtx.destination);
        osc.start(t0); osc.stop(t0 + 0.68);
      });
    } catch (e) {}
  }
  function showServedToast() {
    var old = document.querySelector('.tserved-toast');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var el = document.createElement('div');
    el.className = 'tserved-toast';
    el.setAttribute('role', 'status');
    el.innerHTML = I.heart + '<span>' + esc(t('merci.thanksToast')) + '</span>';
    var closed = false;
    var dismiss = function () {
      if (closed || !el.parentNode) return;
      closed = true;
      el.classList.add('is-out');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 280);
    };
    el.addEventListener('click', dismiss);
    document.body.appendChild(el);
    setTimeout(dismiss, 10000);
  }
  function celebrateServed() {
    try { if (navigator.vibrate) navigator.vibrate([90, 60, 90]); } catch (e) {}
    thanksChime();
    showServedToast();
  }
  document.addEventListener('pointerdown', unlockAudio, { passive: true });

  async function verifyPaymentOnce() {
    var key = 'bv_verify_' + state.ref;
    var done = false;
    try { done = sessionStorage.getItem(key) === '1'; } catch (e) {}
    if (done || state.payParam !== 'return') return;
    try { sessionStorage.setItem(key, '1'); } catch (e) {}
    state.verifying = true; render();
    try {
      await api('/api/orders/' + encodeURIComponent(state.ref) + '/pay/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    } catch (e) {}
    state.verifying = false;
    await loadOrder();
  }

  /* ====================== Page suivi (merci.html) ====================== */
  function badgeHtml(o) {
    if (o.status === 'cancelled') return '<span class="tbadge tbadge--cancelled">' + esc(state.lang === 'en' ? 'Cancelled' : 'Annulée') + '</span>';
    if (o.payment_status === 'paid') return '<span class="tbadge tbadge--paid">' + ICON_CHECK_SM + esc(t('merci.paidBy', { method: methodLabel(o.payment_method) })) + '</span>';
    if (o.payment_method === 'cash') return '<span class="tbadge tbadge--unpaid">' + esc(t('merci.unpaid')) + '</span>';
    return '<span class="tbadge tbadge--pending">' + esc(t('merci.paymentPending')) + '</span>';
  }
  var ICON_CHECK_SM = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12.5l5 5L20 6.5"/></svg>';

  function stepsHtml(o) {
    var idx = o.status === 'served' ? 3 : o.status === 'preparing' ? 2 : 1;
    var labels = [t('merci.stepNew'), t('merci.stepPreparing'), t('merci.stepServed')];
    var icons = [ICON_STEP_RECEIVED, I.fire, I.check];
    return '<div class="steps" role="list" aria-label="' + esc(t('merci.status')) + '">' + labels.map(function (lab, i) {
      var n = i + 1;
      var cls = n < idx ? 'is-done' : n === idx ? 'is-active' : '';
      return '<div class="step ' + cls + '" role="listitem"><span class="step-dot">' + (n < idx ? I.check : icons[i]) + '</span><span class="step-label">' + esc(lab) + '</span></div>';
    }).join('') + '</div>';
  }
  var ICON_STEP_RECEIVED = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9l8-5 8 5v11H4V9z"/><path d="M9 13h6"/></svg>';

  function methodAvail(m) {
    if (state.config.mode !== 'live') return true;
    return m === 'wave' ? !!state.config.wave : !!state.config.orange;
  }

  function payButtonsHtml(o) {
    var canPay = o.payment_status !== 'paid' && o.status !== 'cancelled';
    if (!canPay) return '';
    var disabled = state.busy ? ' disabled' : '';
    var btns = '';
    if (methodAvail('wave')) btns += '<button class="tpay-btn" type="button" data-pay="wave"' + disabled + '><span class="pm-logo pm-logo--wave" aria-hidden="true">wave</span><span>' + esc(t('merci.payNow')) + ' · Wave</span>' + I.arrow + '</button>';
    if (methodAvail('orange_money')) btns += '<button class="tpay-btn" type="button" data-pay="orange_money"' + disabled + '><span class="pm-logo pm-logo--om" aria-hidden="true"><i>orange</i><b>money</b></span><span>' + esc(t('merci.payNow')) + ' · Orange Money</span>' + I.arrow + '</button>';
    if (!btns) return '';
    return '<div class="tblock"><h2>' + esc(t('merci.payNow')) + '</h2><div class="tpay-actions">' + btns + '</div></div>';
  }

  function renderTrack() {
    var root = $('#trackRoot');
    if (!root) return;
    if (state.loading) { root.innerHTML = '<div class="tloading"><span class="spinner"></span><span>' + esc(t('merci.loading')) + '</span></div>'; return; }
    if (state.error || !state.order) {
      var msg = state.error === 'notfound' ? t('merci.notFound') : state.error === 'network' ? t('err.network') : t('err.generic');
      root.innerHTML = '<div class="tcard"><div class="tcard-body tcenter" style="padding:38px 22px">' +
        '<span class="tcard-icon tcard-icon--pending" style="margin-bottom:12px">' + I.alert + '</span>' +
        '<h1 style="font:700 1.6rem/1.15 var(--serif);margin:0 0 8px">' + esc(msg) + '</h1>' +
        '<a class="btn" href="/">' + esc(t('merci.back')) + '</a></div></div>';
      return;
    }
    var o = state.order;
    var fresh = state.celebrate;
    state.celebrate = false;
    var served = o.status === 'served';
    var cancelled = o.status === 'cancelled';
    var paid = o.payment_status === 'paid';
    var pending = !paid && !cancelled && o.payment_method !== 'cash';
    var title = cancelled ? t('merci.cancelled') : paid ? t('merci.titlePaid') : pending ? t('merci.titlePending') : t('merci.titleCash');
    var lead = cancelled ? '' : paid ? t('merci.leadPaid') : pending ? t('merci.leadPending') : t('merci.leadCash', { total: money(o.total) });
    var iconCls = paid ? 'tcard-icon tcard-icon--paid' : (pending || cancelled) ? 'tcard-icon tcard-icon--pending' : 'tcard-icon';
    var icon = paid ? I.check : cancelled ? I.alert : pending ? I.clock : I.check;
    var backHref = o.table ? '/t/' + encodeURIComponent(o.table) : '/';

    var thanks = served ?
      '<div class="tthanks' + (fresh ? ' tthanks--fresh' : '') + '" role="status">' +
        '<span class="tthanks-icon" aria-hidden="true">' + I.heart + '</span>' +
        '<div>' +
          '<h2>' + esc(t('merci.thanksTitle')) + '</h2>' +
          '<p>' + esc(t('merci.thanksText')) + '</p>' +
          '<span class="tthanks-sign">' + esc(t('merci.thanksSign')) + '</span>' +
        '</div>' +
      '</div>' : '';

    var banner = '';
    if (state.payParam === 'error' && !paid && !cancelled) banner = '<div class="tbanner tbanner--error">' + I.alert + '<span>' + esc(t('merci.payError')) + '</span></div>';
    if (state.verifying) banner = '<div class="tbanner tbanner--warn">' + I.clock + '<span>' + esc(t('merci.payReturn')) + '</span></div>';

    var items = (o.items || []).map(function (it) {
      return '<div class="titem"><span><b>' + it.qty + '×</b>' + esc(itemName(it)) + '</span><span>' + esc(money(it.line_total)) + '</span></div>';
    }).join('');

    root.innerHTML = '<div class="tcard">' +
      '<div class="tcard-hero">' +
        '<span class="' + iconCls + '">' + icon + '</span>' +
        '<h1>' + esc(title) + '</h1>' +
        (lead ? '<p>' + esc(lead) + '</p>' : '') +
      '</div>' +
      '<div class="tcard-body">' +
        thanks +
        '<div class="tmeta">' +
          '<div><small>' + esc(t('merci.order')) + '</small><strong>' + esc(o.ref) + '</strong></div>' +
          '<div><small>' + esc(t('merci.table')) + '</small><strong>' + (o.table ? esc(t('hero.tableChip', { n: o.table })) : '—') + '</strong></div>' +
          '<div><small>' + esc(t('cart.total')) + '</small><strong class="tmeta-total">' + esc(money(o.total)) + '</strong></div>' +
        '</div>' +
        '<div class="tprod"><div>' + badgeHtml(o) + '</div>' + (o.created_at ? '<span class="tprod-date">' + esc(timeLabel(o.created_at)) + '</span>' : '') + '</div>' +
        banner +
        payButtonsHtml(o) +
        (cancelled ? '' : '<div class="tblock"><h2>' + esc(t('merci.status')) + '</h2>' + stepsHtml(o) + '</div>') +
        '<div class="tblock"><h2>' + esc(t('merci.items')) + '</h2><div class="titems">' + items + '</div>' +
          (o.note ? '<p class="tnote"><strong>' + esc(t('cart.note')) + '</strong> ' + esc(o.note) + '</p>' : '') +
          '<div class="tsum"><span>' + esc(t('cart.total')) + '</span><strong>' + esc(money(o.total)) + '</strong></div>' +
        '</div>' +
        '<div class="tactions"><a class="btn btn--ghost" href="' + backHref + '">' + I.back + esc(t('merci.back')) + '</a></div>' +
        '<p class="tfoot">' + esc(t('merci.trackHint')) + '</p>' +
      '</div>' +
    '</div>';
  }

  async function startPay(method) {
    if (state.busy) return;
    state.busy = true; state.banner = ''; render();
    try {
      var r = await api('/api/orders/' + encodeURIComponent(state.ref) + '/pay', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ method: method }) });
      state.busy = false;
      if (r.ok && r.data.payment_url) { window.location.href = r.data.payment_url; return; }
      state.payParam = 'error'; render();
    } catch (e) { state.busy = false; state.payParam = 'error'; render(); }
  }

  /* ====================== Page paiement (paiement.html) ====================== */
  function payLogo(method) {
    return method === 'orange_money'
      ? '<span class="pm-logo pm-logo--om" aria-hidden="true"><i>orange</i><b>money</b></span>'
      : '<span class="pm-logo pm-logo--wave" aria-hidden="true">wave</span>';
  }

  function renderPay() {
    var root = $('#payRoot');
    if (!root) return;
    if (state.loading) { root.innerHTML = '<div class="tloading"><span class="spinner"></span><span>' + esc(t('pay.loading')) + '</span></div>'; return; }
    if (state.error || !state.order) {
      var msg = state.error === 'notfound' ? t('pay.notFound') : state.error === 'network' ? t('err.network') : t('err.generic');
      root.innerHTML = '<div class="paycard"><div class="paycard-body tcenter"><p style="margin:0 0 14px;font-weight:600">' + esc(msg) + '</p><a class="btn" href="/">' + esc(t('merci.back')) + '</a></div></div>';
      return;
    }
    var o = state.order;
    var method = state.method === 'orange_money' ? 'orange_money' : 'wave';
    var back = '/merci.html?ref=' + encodeURIComponent(o.ref);
    if (o.payment_status === 'paid') {
      root.innerHTML = '<div class="paycard"><div class="paycard-head">' + payLogo(o.payment_method) + '<h1>' + esc(t('pay.alreadyPaid')) + '</h1></div>' +
        '<div class="paycard-body tcenter"><p style="margin:0 0 16px;color:var(--muted);font-size:.88rem">' + esc(o.ref) + ' · ' + esc(money(o.total)) + '</p><a class="btn" href="' + back + '">' + esc(t('pay.viewOrder')) + '</a></div></div>';
      return;
    }
    var error = state.banner ? '<p class="form-error" role="alert">' + esc(state.banner) + '</p>' : '';
    root.innerHTML = '<div class="paycard">' +
      '<div class="paycard-head">' + payLogo(method) + '<h1>' + esc(t('pay.title', { method: methodLabel(method) })) + '</h1><p>' + esc(t('pay.secure')) + '</p></div>' +
      '<div class="paycard-body">' +
        '<div class="pay-amount"><small>' + esc(t('pay.amount')) + '</small><strong>' + esc(money(o.total)) + '</strong></div>' +
        '<div class="pay-meta"><div><small>' + esc(t('pay.ref')) + '</small><strong>' + esc(o.ref) + '</strong></div><div><small>' + esc(t('pay.table')) + '</small><strong>' + (o.table ? esc(t('hero.tableChip', { n: o.table })) : '—') + '</strong></div></div>' +
        '<div class="tbanner tbanner--warn" style="margin:0 0 14px">' + I.info + '<span><strong>' + esc(t('pay.demoBadge')) + ' — </strong>' + esc(t('pay.demoText')) + '</span></div>' +
        error +
        '<button class="btn btn--lg" type="button" id="demoConfirm"' + (state.busy ? ' disabled' : '') + '>' + esc(state.busy ? t('pay.processing') : t('pay.confirm')) + '</button>' +
        '<a class="btn btn--ghost" href="' + back + '">' + esc(t('pay.cancel')) + '</a>' +
      '</div>' +
    '</div>';
  }

  async function demoConfirm() {
    if (state.busy || !state.order) return;
    state.busy = true; state.banner = ''; render();
    try {
      var r = await api('/api/orders/' + encodeURIComponent(state.ref) + '/demo-confirm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ method: state.method }) });
      state.busy = false;
      if (r.ok) { window.location.href = '/merci.html?ref=' + encodeURIComponent(state.ref) + '&paid=1'; return; }
      state.banner = r.status === 403 ? (state.lang === 'en' ? 'Online payment is live: please return to your order to pay.' : 'Le paiement en ligne est actif : revenez à votre commande pour payer.') : t('err.generic');
      render();
    } catch (e) { state.busy = false; state.banner = t('err.network'); render(); }
  }

  function render() {
    applyI18n();
    if (page === 'pay') renderPay(); else renderTrack();
  }

  /* ====================== Événements ====================== */
  var langSwitch = $('#langSwitch');
  if (langSwitch) langSwitch.addEventListener('click', function (e) {
    var b = e.target.closest('[data-lang]');
    if (!b) return;
    var next = b.getAttribute('data-lang');
    if ((next !== 'fr' && next !== 'en') || next === state.lang) return;
    state.lang = next;
    try { localStorage.setItem(LS_LANG, JSON.stringify(state.lang)); } catch (e2) {}
    render();
    var liveToast = document.querySelector('.tserved-toast span');
    if (liveToast) liveToast.textContent = t('merci.thanksToast');
  });

  var main = $('#trackRoot') || $('#payRoot');
  if (main) main.addEventListener('click', function (e) {
    var payBtn = e.target.closest('[data-pay]');
    if (payBtn) { startPay(payBtn.getAttribute('data-pay')); return; }
    if (e.target.closest('#demoConfirm')) demoConfirm();
  });

  function start() {
    applyI18n();
    if (page === 'pay') {
      state.method = state.method === 'orange_money' ? 'orange_money' : 'wave';
      loadOrder();
    } else {
      render();
      Promise.resolve().then(async function () {
        api('/api/config').then(function (r) {
          if (r.ok && r.data) {
            state.config = { mode: r.data.payment_mode === 'live' ? 'live' : 'demo', wave: !!r.data.wave, orange: !!r.data.orange };
            if (state.order) render();
          }
        }).catch(function () {});
        await loadOrder();
        await verifyPaymentOnce();
        if (state.paidParam === '1' && state.order) await loadOrder();
        setInterval(function () { if (!document.hidden && !state.busy && !state.verifying) loadOrder(); }, 4500);
        document.addEventListener('visibilitychange', function () { if (!document.hidden && !state.busy) loadOrder(); });
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();

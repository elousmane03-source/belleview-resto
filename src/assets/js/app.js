/* BelleView Resto — application client (menu QR, panier, commande, paiement) */
(function () {
  'use strict';

  var MENU = window.BV_MENU || { categories: [] };
  var SITE = window.BV_SITE || {};
  var CATS = MENU.categories || [];
  var TABLES = window.BV_TABLES || [];
  var MAX_QTY = 20;
  var LS_CART = 'bv_cart_v1';
  var LS_NOTE = 'bv_note_v1';
  var LS_LANG = 'bv_lang_v1';

  var ITEMS = {};
  var CAT_BY_ID = {};
  CATS.forEach(function (c) {
    CAT_BY_ID[c.id] = c;
    c.items.forEach(function (it) {
      ITEMS[it.id] = Object.assign({}, it, { cat: c.id });
    });
  });

  var state = {
    lang: 'fr',
    table: Number(document.body && document.body.getAttribute('data-table')) || Number(window.BV_TABLE) || null,
    cart: {},
    note: '',
    filter: { cat: 'all', q: '' },
    view: 'cart',
    paymode: 'online',
    method: 'wave',
    config: { mode: 'demo', wave: false, orange: false },
    submitting: false,
    lastFocus: null
  };

  var ICON = {
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12.5l5 5L20 6.5"/></svg>',
    bag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8h12l1 12H5L6 8z"/><path d="M9 8V6a3 3 0 016 0v2"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/></svg>',
    arrowLeft: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>',
    arrowRight: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/></svg>',
    sparkle: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l1.9 6.1L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.9L12 2z"/></svg>',
    leaf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 19c0-8 5-13 14-13 0 9-5 14-13 14"/><path d="M5 19c3-5 7-8 11-9.5"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>'
  };
  var SUN_LOGO = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="10" r="4" fill="#3a2406"/><path d="M4 16c2.2-1.6 4.4-1.6 6.6 0s4.4 1.6 6.6 0M6.5 19.5c1.6-1.1 3.1-1.1 4.7 0s3.1 1.1 4.7 0" stroke="#3a2406" stroke-width="1.8" stroke-linecap="round"/></svg>';

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  function t(key, vars) { return window.bvT(key, vars); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/[’']/g, ' ').replace(/\s+/g, ' ').trim(); }
  function money(n) {
    var v = Number(n) || 0;
    if (state.lang === 'en') return v.toLocaleString('en-US') + ' FCFA';
    return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f') + '\u00a0F';
  }
  function itemName(it) { return it[state.lang].name; }
  function store(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }
  function read(key, fallback) { try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; } }

  /* ---------------- Langue ---------------- */
  function applyI18n() {
    window.BV_LANG = state.lang;
    document.documentElement.lang = state.lang;
    $$('[data-i18n]').forEach(function (el) { el.textContent = t(el.getAttribute('data-i18n')); });
    $$('[data-i18n-html]').forEach(function (el) { el.innerHTML = t(el.getAttribute('data-i18n-html')); });
    $$('[data-i18n-placeholder]').forEach(function (el) { el.setAttribute('placeholder', t(el.getAttribute('data-i18n-placeholder'))); });
    $$('[data-i18n-aria]').forEach(function (el) { el.setAttribute('aria-label', t(el.getAttribute('data-i18n-aria'))); });
    $$('[data-i18n-alt]').forEach(function (el) { el.setAttribute('alt', t(el.getAttribute('data-i18n-alt'))); });
    syncLangSwitch();
    // Titre + métadonnées (description, partage) dans la langue active : aucune trace de l'autre langue.
    var docTitle = t('meta.menuTitle') + (state.table ? ' — Table ' + state.table : '');
    document.title = docTitle;
    var docDesc = state.table ? t('meta.menuDescTable', { n: state.table }) : t('meta.menuDesc');
    var setMeta = function (sel, val) { var el = document.head && document.head.querySelector(sel); if (el) el.setAttribute('content', val); };
    setMeta('meta[name="description"]', docDesc);
    setMeta('meta[property="og:title"]', docTitle);
    setMeta('meta[property="og:description"]', docDesc);
    setMeta('meta[property="og:locale"]', state.lang === 'en' ? 'en_SN' : 'fr_SN');
    renderTableChips();
  }

  // Sélecteur de langue FR | EN : la langue de la page est toujours celle surlignée (FR sur une page française, EN sur une page anglaise).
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

  function renderTableChips() {
    var chip = $('#tableChip');
    if (chip) {
      if (state.table) { chip.textContent = t('hero.tableChip', { n: state.table }); chip.hidden = false; } else { chip.hidden = true; }
    }
    var heroTable = $('#heroTable');
    if (heroTable) { if (state.table) { heroTable.textContent = t('hero.tableChip', { n: state.table }); heroTable.hidden = false; } else { heroTable.hidden = true; } }
  }

  /* ---------------- Menu ---------------- */
  function priceHtml(it) {
    if (it.price != null) return '<span class="item-price">' + esc(money(it.price)) + '</span>';
    var txt = (it[state.lang] && it[state.lang].priceText) || t('item.priceRequest');
    return '<span class="item-price item-price--ask">' + esc(txt) + '</span>';
  }

  function itemHtml(it, cat, idx) {
    var tr = it[state.lang];
    var photo = it.photo ? '/assets/img/' + encodeURIComponent(it.photo) + '.webp' : '';
    var search = norm([it.fr.name, it.fr.desc, it.en.name, it.en.desc, cat.fr.name, cat.en.name].join(' '));
    var canAdd = it.price != null;
    var classes = 'item' + (photo ? ' has-media' : '') + (canAdd ? '' : ' item--no-add');
    var tags = '';
    if (it.signature || it.veg) {
      tags = '<div class="item-tags">' +
        (it.signature ? '<span class="tag tag--sig">' + ICON.sparkle + t('item.signature') + '</span>' : '') +
        (it.veg ? '<span class="tag tag--veg">' + ICON.leaf + t('item.veg') + '</span>' : '') + '</div>';
    }
    return '<article class="' + classes + '" data-item="' + esc(it.id) + '" data-idx="' + idx + '" data-cat="' + esc(cat.id) + '" data-sig="' + (it.signature ? '1' : '0') + '" data-name="' + esc(norm(it.fr.name) + '|' + norm(it.en.name)) + '" data-search="' + esc(search) + '">' +
      (photo ? '<div class="item-media"><img src="' + photo + '" alt="' + esc(tr.name) + '" width="92" height="92" loading="lazy" decoding="async"></div>' : '') +
      '<div class="item-body">' +
        '<div class="item-top"><h3 class="item-name">' + esc(tr.name) + '</h3><span class="item-dots" aria-hidden="true"></span>' + priceHtml(it) + '</div>' +
        (tr.desc ? '<p class="item-desc">' + esc(tr.desc) + '</p>' : '') + tags +
      '</div>' +
      (canAdd ? '<button class="add-btn" type="button" data-add="' + esc(it.id) + '" aria-label="' + esc(t('item.addAria', { name: tr.name })) + '">' + ICON.plus + '</button>' : '') +
    '</article>';
  }

  function renderMenu() {
    var root = $('#menuRoot');
    if (!root) return;
    var html = '';
    CATS.forEach(function (cat, i) {
      html += '<section class="menu-sec" data-cat="' + esc(cat.id) + '" data-idx="' + i + '" data-catnames="' + esc(norm(cat.fr.name + ' ' + cat.en.name)) + '" aria-labelledby="sec-' + esc(cat.id) + '">' +
        '<header class="sec-head">' +
          '<span class="sec-num">' + String(i + 1).padStart(2, '0') + '</span>' +
          '<div class="sec-titles"><p class="sec-kicker">' + esc(cat[state.lang].sub || '') + '</p><h2 class="sec-title" id="sec-' + esc(cat.id) + '">' + esc(cat[state.lang].name) + '</h2></div>' +
          (cat.note ? '<span class="sec-note">' + esc(cat.note[state.lang]) + '</span>' : '') +
        '</header>' +
        '<div class="items">' + cat.items.map(function (it, j) { return itemHtml(it, cat, j); }).join('') + '</div>' +
      '</section>';
    });
    root.innerHTML = html;
    reordered = false;
    applyFilter();
  }

  /* ---------------- Signatures (sélection éditoriale, uniquement des plats réels de la carte) ---------------- */
  var SIG_CARDS = ['pizza-belleview', 'cameron-grillee', 'cocktail-sunrise', 'mix-grill-terre', 'mojito-classique'];
  var SIG_LIST = ['salade-belleview', 'thieboudienne-rouge', 'moelleux-chocolat'];

  function sigAddBtn(it, cls) {
    return '<button class="' + cls + '" type="button" data-add="' + esc(it.id) + '" aria-label="' + esc(t('item.addAria', { name: itemName(it) })) + '">' + ICON.plus + '</button>';
  }

  function sigCardHtml(id, idx) {
    var it = ITEMS[id];
    if (!it) return '';
    var cat = CAT_BY_ID[it.cat];
    var tr = it[state.lang];
    var photo = it.photo ? '/assets/img/' + encodeURIComponent(it.photo) + '.webp' : '';
    return '<article class="sig-card sig-card--' + (idx + 1) + '" data-sig-id="' + esc(id) + '">' +
      (photo ? '<div class="sig-media"><img src="' + photo + '" alt="' + esc(tr.name) + '" width="600" height="600" loading="lazy" decoding="async"></div>' : '') +
      '<div class="sig-body">' +
        (cat ? '<p class="sig-cat">' + esc(cat[state.lang].name) + '</p>' : '') +
        '<h3 class="sig-name">' + esc(tr.name) + '</h3>' +
        (tr.desc ? '<p class="sig-desc">' + esc(tr.desc) + '</p>' : '') +
        '<div class="sig-foot"><span class="sig-price">' + esc(money(it.price)) + '</span>' + sigAddBtn(it, 'sig-add') + '</div>' +
      '</div>' +
    '</article>';
  }

  function sigRowHtml(id) {
    var it = ITEMS[id];
    if (!it) return '';
    var cat = CAT_BY_ID[it.cat];
    var tr = it[state.lang];
    return '<li class="sig-li" data-sig-id="' + esc(id) + '">' +
      '<div class="sig-li-main">' +
        (cat ? '<p class="sig-cat">' + esc(cat[state.lang].name) + '</p>' : '') +
        '<div class="sig-top"><h3 class="sig-name">' + esc(tr.name) + '</h3><span class="item-dots" aria-hidden="true"></span><span class="sig-price">' + esc(money(it.price)) + '</span></div>' +
        (tr.desc ? '<p class="sig-desc">' + esc(tr.desc) + '</p>' : '') +
      '</div>' +
      sigAddBtn(it, 'sig-add sig-add--line') +
    '</li>';
  }

  function renderSigs() {
    var root = $('#sigRoot');
    if (!root) return;
    root.innerHTML = SIG_CARDS.map(sigCardHtml).join('') +
      '<div class="sig-listwrap"><ul class="sig-list">' + SIG_LIST.map(sigRowHtml).join('') + '</ul></div>';
    setupReveal();
  }

  /* ---------------- Ballet des signatures (défilement scénarisé, uniquement de vrais plats et photos) ---------------- */
  var BALLET_IDS = ['pizza-belleview', 'cameron-grillee', 'cocktail-sunrise', 'mix-grill-terre', 'daurade-grillee', 'mojito-classique', 'hamburger', 'smoothie-mangue-passion'];
  var BAL = { el: null, stage: null, path: null, cap: null, items: [], tags: {}, len: 0, w: 0, on: false, bound: false, measure: true, lastCap: '', act: '' };
  var BAL_SPIRAL_END = 0.54, BAL_MORPH_END = 0.82, BAL_SPEED = 1.05, RING_RX = 34, RING_RY = 31;

  function balItemHtml(id) {
    var it = ITEMS[id];
    if (!it) return '';
    var tr = it[state.lang];
    var photo = it.photo ? '/assets/img/' + encodeURIComponent(it.photo) + '.webp' : '';
    return '<div class="bal-item' + (id === BALLET_IDS[0] ? ' bal-item--center' : '') + '" data-bal="' + esc(id) + '">' +
      '<div class="bal-disc">' + (photo ? '<img src="' + photo + '" alt="' + esc(tr.name) + '" width="600" height="600" loading="lazy" decoding="async">' : '') + '</div>' +
    '</div>';
  }
  function balTagHtml(id) {
    var it = ITEMS[id];
    if (!it) return '';
    var tr = it[state.lang];
    return '<div class="bal-tag" data-bal="' + esc(id) + '"><span class="bal-name">' + esc(tr.name) + '</span><span class="bal-price">' + esc(money(it.price)) + '</span></div>';
  }
  function balCaptionText(id) { var it = ITEMS[id]; return it ? itemName(it) + ' · ' + money(it.price) : ''; }

  function renderBallet() {
    var root = $('#balletItems'), tags = $('#balletTags');
    if (!root) return;
    root.innerHTML = BALLET_IDS.map(balItemHtml).join('');
    if (tags) tags.innerHTML = BALLET_IDS.map(balTagHtml).join('');
    setupBallet();
  }

  function setupBallet() {
    var el = $('#ballet');
    if (!el) return;
    BAL.el = el; BAL.stage = $('#balletStage'); BAL.path = $('#balletPath'); BAL.cap = $('#balletCaption');
    BAL.items = $$('.bal-item', el).map(function (node) {
      var id = node.getAttribute('data-bal');
      return { id: id, node: node, center: id === BALLET_IDS[0] };
    });
    BAL.tags = {};
    $$('.bal-tag', el).forEach(function (node) { BAL.tags[node.getAttribute('data-bal')] = node; });
    if (BAL.cap) { BAL.cap.textContent = balCaptionText(BALLET_IDS[0]); BAL.lastCap = BAL.cap.textContent; }
    if (!BAL.items.length || !motionOK() || !window.requestAnimationFrame || !BAL.path || !BAL.path.getTotalLength) return;
    if (!BAL.bound) {
      BAL.bound = true;
      window.addEventListener('resize', function () { BAL.measure = true; scheduleFx(); });
    }
    document.documentElement.classList.add('has-ballet');
    BAL.on = true;
    BAL.measure = true;
    scheduleFx();
  }

  function updateBallet(vh) {
    var el = BAL.el, st = BAL.stage, path = BAL.path;
    if (!el || !st || !path) return;
    var w = st.clientWidth;
    if (!w) return;
    if (BAL.measure || w !== BAL.w) {
      BAL.w = w; BAL.len = path.getTotalLength(); BAL.measure = false;
      st.style.setProperty('--bd', Math.max(52, Math.min(98, w * 0.185)).toFixed(1) + 'px');
    }
    var top = el.getBoundingClientRect().top;
    var span = Math.max(1, el.offsetHeight - vh);
    var p = clamp01(-top / span);
    var n = BAL.items.length, len = BAL.len;
    var unit = 100 / 600; // 1 unité du viewBox 600×600 = 1/6 % de la largeur de la scène
    var pA = Math.min(p, BAL_SPIRAL_END);
    var t = p <= BAL_SPIRAL_END ? 0 : easeIO(clamp01((p - BAL_SPIRAL_END) / (BAL_MORPH_END - BAL_SPIRAL_END)));
    var bestD = 9, bestId = BALLET_IDS[0];
    for (var i = 0; i < n; i++) {
      var it = BAL.items[i];
      var u = frac(i / n + pA * BAL_SPEED);
      var d = Math.abs(u - 0.5);
      if (d < bestD) { bestD = d; bestId = it.id; }
      var edge = smooth01(0, 0.09, u) * (1 - smooth01(0.91, 1, u));
      var pt = path.getPointAtLength(len * Math.min(0.9999, u));
      var sx = pt.x - 300, sy = pt.y - 300;
      // Tangente de la courbe : légère rotation de la photo, comme un ingrédient qui tourne.
      var pa = path.getPointAtLength(len * Math.max(0, u - 0.012));
      var pb = path.getPointAtLength(len * Math.min(1, u + 0.012));
      var rot = Math.atan2(pb.y - pa.y, pb.x - pa.x) * 180 / Math.PI * 0.26;
      // Sur le S : plus grand à droite (premier plan), plus petit à gauche, fondu aux extrémités.
      var scaleS = (0.68 + 0.38 * (sx + 154) / 308) * (it.center ? 1.14 : 1) * (0.72 + 0.28 * edge);
      var zS = 2 + Math.round((sx / 154 + 1) * 2) + (it.center ? 1 : 0);
      var x, yp, s, o, lo, z;
      // Étiquette seulement sur les flancs du S (jamais au croisement central, où elle toucherait l'assiette voisine).
      var loS = edge * smooth01(64, 104, Math.abs(sx));
      if (t <= 0) {
        x = sx * unit; yp = sy * unit; s = scaleS; o = edge; z = zS; lo = loS;
      } else {
        var rx = 0, ry = 0, sr = 1.72, zr = 9;
        if (!it.center) {
          var a = (-90 + (i - 1) * 360 / 7) * Math.PI / 180;
          rx = RING_RX * Math.cos(a); ry = RING_RY * Math.sin(a);
          // Tourbillon : la cible pivote puis se pose, les assiettes s'envolent en spirale autour de la Pizza Belleview.
          var sw = (1 - t) * 0.9;
          var cx = rx * Math.cos(sw) - ry * Math.sin(sw);
          var cy = rx * Math.sin(sw) + ry * Math.cos(sw);
          rx = cx; ry = cy;
          sr = 0.80 + 0.20 * (Math.sin(a) + 1) / 2;
          zr = 2 + Math.round((Math.sin(a) + 1) * 1.5);
        }
        x = lerp(sx * unit, rx, t);
        yp = lerp(sy * unit, ry, t) - Math.sin(Math.PI * t) * (it.center ? 2.4 : 1.2);
        s = lerp(scaleS, sr, t) * (1 + Math.sin(Math.PI * t) * 0.07);
        o = lerp(edge, 1, smooth01(0, 0.5, t));
        z = Math.round(lerp(zS, zr, t));
        lo = loS * (1 - smooth01(0, 0.14, t));
        rot = rot * (1 - t);
      }
      var px = x.toFixed(3) + '%', py = yp.toFixed(3) + '%';
      var ss = it.node.style;
      ss.setProperty('--px', px);
      ss.setProperty('--py', py);
      ss.setProperty('--s', s.toFixed(3));
      ss.setProperty('--o', o.toFixed(3));
      ss.setProperty('--z', String(z));
      ss.setProperty('--lo', lo.toFixed(3));
      ss.setProperty('--rot', rot.toFixed(1) + 'deg');
      if ((x < 0) !== it.node.classList.contains('is-left')) it.node.classList.toggle('is-left', x < 0);
      // Étiquettes dans une couche au-dessus des assiettes : jamais masquées par une autre assiette.
      var tag = BAL.tags[it.id];
      if (tag) {
        var ts = tag.style;
        ts.setProperty('--px', px);
        ts.setProperty('--py', py);
        ts.setProperty('--s', s.toFixed(3));
        ts.setProperty('--lo', lo.toFixed(3));
        if ((x < 0) !== tag.classList.contains('is-left')) tag.classList.toggle('is-left', x < 0);
      }
    }
    var act = p < BAL_SPIRAL_END - 0.03 ? '1' : p < BAL_MORPH_END - 0.04 ? '2' : '3';
    if (act !== BAL.act) {
      BAL.act = act;
      el.setAttribute('data-act', act);
      el.classList.toggle('is-act1', act === '1');
      el.classList.toggle('is-act2', act === '2');
      el.classList.toggle('is-act3', act === '3');
    }
    el.style.setProperty('--spine-o', (1 - smooth01(BAL_SPIRAL_END - 0.03, BAL_SPIRAL_END + 0.08, p)).toFixed(3));
    if (BAL.cap) {
      var txt = balCaptionText(act === '3' ? BALLET_IDS[0] : bestId);
      if (txt !== BAL.lastCap) { BAL.lastCap = txt; BAL.cap.textContent = txt; }
    }
  }

  /* ---------------- Animations liées au défilement (variables CSS --hp / --fp + ballet) ---------------- */
  function motionOK() { return !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function frac(v) { return v - Math.floor(v); }
  function easeIO(t) { return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function smooth01(a, b, v) { var t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); }

  var fxTicking = false;
  function scheduleFx() {
    if (fxTicking || !window.requestAnimationFrame) return;
    fxTicking = true;
    window.requestAnimationFrame(function () { fxTicking = false; runFx(); });
  }
  function setupFx() {
    if (!motionOK() || !window.requestAnimationFrame || !window.addEventListener) return;
    document.documentElement.classList.add('has-fx');
    window.addEventListener('scroll', scheduleFx, { passive: true });
    window.addEventListener('resize', scheduleFx);
    window.addEventListener('load', scheduleFx);
    scheduleFx();
  }
  function runFx() {
    var vh = window.innerHeight || document.documentElement.clientHeight || 800;
    var y = window.scrollY || window.pageYOffset || 0;
    if (document.documentElement.classList.contains('has-fx')) {
      var hero = $('.hero');
      if (hero) hero.style.setProperty('--hp', clamp01(y / (hero.offsetHeight || vh)).toFixed(4));
      var fin = $('.finale');
      if (fin) { var fr = fin.getBoundingClientRect(); fin.style.setProperty('--fp', clamp01((vh - fr.top) / (vh + (fr.height || vh))).toFixed(4)); }
    }
    if (BAL.on) updateBallet(vh);
  }

  // Apparition douce des blocs éditoriaux au défilement (jamais sur la carte ni la barre d’outils).
  var revealIO = null;
  function setupReveal() {
    var els = $$('.sig-card, .sig-listwrap, .finale-in');
    if (!els.length) return;
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || !('IntersectionObserver' in window)) return;
    document.documentElement.classList.add('has-reveal');
    if (!revealIO) {
      revealIO = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('is-in'); revealIO.unobserve(en.target); } });
      }, { rootMargin: '0px 0px -6% 0px', threshold: 0.06 });
    }
    els.forEach(function (el) { if (!el.classList.contains('is-in')) revealIO.observe(el); });
  }

  function renderChips() {
    var wrap = $('#chips');
    if (!wrap) return;
    var html = '<button class="chip" type="button" data-chip="all">' + esc(t('chips.all')) + '</button>' +
      '<button class="chip" type="button" data-chip="signature"><span class="star" aria-hidden="true">✦</span>' + esc(t('chips.signature')) + '</button>';
    CATS.forEach(function (c) { html += '<button class="chip" type="button" data-chip="' + esc(c.id) + '">' + esc(c[state.lang].name) + '</button>'; });
    wrap.innerHTML = html;
    syncActiveChip();
  }

  function syncActiveChip() {
    $$('.chip', $('#chips')).forEach(function (b) { b.classList.toggle('is-active', b.getAttribute('data-chip') === state.filter.cat); });
  }

  // Un mot de recherche correspond aussi à sa forme au singulier (« salades » trouve « Salade César », « jus » trouve « Jus… »).
  function hasToken(hay, tk) {
    if (hay.indexOf(tk) !== -1) return true;
    return tk.length > 3 && /[sx]$/.test(tk) && hay.indexOf(tk.slice(0, -1)) !== -1;
  }
  // Pertinence : le nom du plat passe avant sa description ou le nom de sa catégorie
  // (ex. « jus orange » → « Jus d’orange pressée » en premier, pas la formule petit déjeuner).
  function itemScore(el, sec, q, tokens) {
    var names = (el.getAttribute('data-name') || '').split('|');
    var catNames = sec.getAttribute('data-catnames') || '';
    var score = 0;
    for (var i = 0; i < names.length; i++) {
      var n = names[i];
      if (n === q) score += 1000;
      if (n.indexOf(q) === 0) score += 120;
      else if (n.indexOf(q) !== -1) score += 60;
    }
    tokens.forEach(function (tk) {
      if (names.some(function (n) { return hasToken(n, tk); })) score += 100;
      else if (hasToken(catNames, tk)) score += 20;
    });
    if (tokens.every(function (tk) { return names.some(function (n) { return hasToken(n, tk); }); })) score += 300;
    return score;
  }

  function reorderChildren(parent, selector, scoreMap) {
    if (!parent) return;
    var list = $$(selector, parent);
    list.sort(function (a, b) {
      var d = (scoreMap.get(b) || 0) - (scoreMap.get(a) || 0);
      if (d) return d;
      return (Number(a.getAttribute('data-idx')) || 0) - (Number(b.getAttribute('data-idx')) || 0);
    });
    list.forEach(function (el) { parent.appendChild(el); });
  }

  var reordered = false;

  function applyFilter() {
    var raw = state.filter.q;
    var q = norm(raw);
    // Recherche par mots : chaque mot (dans n'importe quel ordre, sans accent) doit être présent dans le plat,
    // sa description ou sa catégorie (FR et EN) — ex. « poulet yassa » trouve « Yassa poulet ».
    var tokens = q ? q.split(' ').filter(Boolean) : [];
    var cat = state.filter.cat;
    var visibleTotal = 0;
    var root = $('#menuRoot');
    var secs = $$('.menu-sec');
    var secScores = new Map();
    secs.forEach(function (sec) {
      var secCat = sec.getAttribute('data-cat');
      var secVisible = 0, secBest = 0;
      var itemScores = new Map();
      $$('.item', sec).forEach(function (el) {
        var okCat = cat === 'all' || cat === secCat || (cat === 'signature' && el.getAttribute('data-sig') === '1');
        var hay = el.getAttribute('data-search') || '';
        var okQ = !tokens.length || tokens.every(function (tk) { return hasToken(hay, tk); });
        var show = okCat && okQ;
        el.classList.toggle('is-hidden', !show);
        if (show) {
          secVisible++;
          if (tokens.length) {
            var sc = itemScore(el, sec, q, tokens);
            itemScores.set(el, sc);
            if (sc > secBest) secBest = sc;
          }
        }
      });
      sec.classList.toggle('is-hidden', secVisible === 0);
      visibleTotal += secVisible;
      if (tokens.length) secScores.set(sec, secBest);
      if (tokens.length) reorderChildren($('.items', sec), '.item', itemScores);
    });
    if (root) {
      if (tokens.length) {
        reorderChildren(root, '.menu-sec', secScores);
        reordered = true;
      } else if (reordered) {
        var none = new Map();
        secs.forEach(function (sec) { reorderChildren($('.items', sec), '.item', none); });
        reorderChildren(root, '.menu-sec', none);
        reordered = false;
      }
    }
    var empty = $('#empty');
    if (empty) {
      empty.hidden = visibleTotal > 0;
      var emptyText = $('#emptyText');
      if (emptyText && visibleTotal === 0) emptyText.textContent = q ? t('empty.search', { q: String(raw).trim() }) : t('chips.all');
    }
  }

  // Amène un élément juste sous la barre collante (en-tête + recherche + catégories), où qu'on soit sur la page.
  function scrollUnderToolbar(el) {
    if (!el) return;
    var topbar = $('#topbar'), tool = $('.toolbar');
    var offset = (topbar ? topbar.offsetHeight : 62) + (tool ? tool.offsetHeight : 0) + 12;
    var r = el.getBoundingClientRect();
    var vh = window.innerHeight || document.documentElement.clientHeight;
    // Déjà confortablement visible sous la barre : on ne bouge pas (évite les sauts pendant la frappe).
    if (r.top >= offset - 4 && r.bottom <= vh - 24 && r.top <= vh * 0.6) return;
    var y = Math.max(0, window.scrollY + r.top - offset);
    // Saut direct et immédiat : le résultat doit se retrouver tout de suite sous la barre. Pas d'animation de
    // défilement ici : elle retarderait l'affichage et entrerait en conflit avec la frappe suivante ou le filtrage.
    try { window.scrollTo({ top: y, left: 0, behavior: 'instant' }); }
    catch (e) { window.scrollTo(0, y); }
  }

  // Le plat tapé « sort » directement sous la barre de recherche, sans avoir à parcourir tout le menu.
  function revealFirstResult() {
    if (!norm(state.filter.q)) return;
    var firstSec = $$('.menu-sec').filter(function (s) { return !s.classList.contains('is-hidden') && $('.item:not(.is-hidden)', s); })[0];
    if (firstSec) {
      var firstItem = $('.item:not(.is-hidden)', firstSec);
      var secTop = firstSec.getBoundingClientRect().top;
      // Si le plat est en tête de section, on montre le titre de la section avec lui ; sinon on va droit au plat.
      var target = (firstItem.getBoundingClientRect().top - secTop <= 160) ? firstSec : firstItem;
      scrollUnderToolbar(target);
      return;
    }
    var empty = $('#empty');
    if (empty && !empty.hidden) scrollUnderToolbar(empty);
  }

  function applySearchNow() {
    var input = $('#search');
    if (input && input.value.trim() && state.filter.cat !== 'all') { state.filter.cat = 'all'; syncActiveChip(); }
    state.filter.q = input ? input.value : '';
    applyFilter();
    revealFirstResult();
  }

  /* ---------------- Panier ---------------- */
  function cleanCart() {
    var c = read(LS_CART, {});
    var out = {};
    Object.keys(c || {}).forEach(function (id) {
      var q = Math.floor(Number(c[id]));
      if (ITEMS[id] && ITEMS[id].price != null && q > 0) out[id] = Math.min(q, MAX_QTY);
    });
    state.cart = out;
  }
  function cartLines() {
    return Object.keys(state.cart).map(function (id) { return { id: id, qty: state.cart[id], item: ITEMS[id], line: ITEMS[id].price * state.cart[id] }; });
  }
  function cartCount() { return Object.keys(state.cart).reduce(function (n, id) { return n + state.cart[id]; }, 0); }
  function cartTotal() { return cartLines().reduce(function (n, l) { return n + l.line; }, 0); }
  function persistCart() { store(LS_CART, state.cart); store(LS_NOTE, state.note); }

  function addToCart(id, btn) {
    var it = ITEMS[id];
    if (!it || it.price == null) return;
    var q = state.cart[id] || 0;
    if (q >= MAX_QTY) { toast(state.lang === 'en' ? 'Maximum quantity reached for this item.' : 'Quantité maximale atteinte pour cet article.'); return; }
    state.cart[id] = q + 1;
    persistCart();
    renderFab();
    if (btn) {
      btn.classList.add('is-added');
      btn.innerHTML = ICON.check;
      clearTimeout(btn._tm);
      btn._tm = setTimeout(function () { btn.classList.remove('is-added'); btn.innerHTML = ICON.plus; }, 900);
    }
    toast(t('toast.added', { name: itemName(it) }));
    if (state.view === 'cart' && $('#drawer').classList.contains('is-open')) renderDrawer();
  }

  function renderFab() {
    var fab = $('#cartFab');
    if (!fab) return;
    var n = cartCount();
    if (!n) { fab.hidden = true; return; }
    fab.hidden = false;
    $('#fabCount').textContent = n;
    $('#fabTotal').textContent = money(cartTotal());
    fab.setAttribute('aria-label', t('cart.fab') + ' — ' + t(n === 1 ? 'cart.countOne' : 'cart.countMany', { n: n }) + ' — ' + money(cartTotal()));
  }

  /* ---------------- Toasts ---------------- */
  function toast(msg) {
    var wrap = $('#toasts');
    if (!wrap) return;
    var el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = ICON.check + '<span>' + esc(msg) + '</span>';
    wrap.appendChild(el);
    setTimeout(function () { el.classList.add('is-out'); setTimeout(function () { el.remove(); }, 240); }, 2100);
  }

  /* ---------------- Tiroir ---------------- */
  function openDrawer(view) {
    if (view !== 'checkout') view = 'cart';
    if (view === 'checkout' && !cartCount()) view = 'cart';
    state.view = view;
    state.lastFocus = document.activeElement;
    var drawer = $('#drawer'), scrim = $('#scrim');
    renderDrawer();
    document.body.classList.add('drawer-open');
    drawer.classList.add('is-open');
    drawer.setAttribute('aria-hidden', 'false');
    scrim.hidden = false;
    requestAnimationFrame(function () { scrim.classList.add('is-open'); });
    setTimeout(function () { var f = $('#drawerClose'); if (f) f.focus(); }, 60);
  }

  function closeDrawer() {
    var drawer = $('#drawer'), scrim = $('#scrim');
    if (!drawer.classList.contains('is-open')) return;
    drawer.classList.remove('is-open');
    drawer.setAttribute('aria-hidden', 'true');
    scrim.classList.remove('is-open');
    document.body.classList.remove('drawer-open');
    setTimeout(function () { scrim.hidden = true; }, 300);
    state.view = 'cart';
    if (state.lastFocus && state.lastFocus.focus && document.contains(state.lastFocus)) state.lastFocus.focus();
  }

  function cartPanelHtml() {
    var lines = cartLines();
    if (!lines.length) {
      return '<div class="cart-empty">' +
        '<span class="empty-icon">' + ICON.bag + '</span>' +
        '<h3>' + esc(t('cart.emptyTitle')) + '</h3><p>' + esc(t('cart.emptyText')) + '</p>' +
        '<button class="btn" type="button" data-action="browse">' + esc(t('cart.emptyCta')) + '</button>' +
      '</div>';
    }
    var items = lines.map(function (l) {
      var tr = l.item[state.lang];
      var thumb = l.item.photo ? '<img src="/assets/img/' + encodeURIComponent(l.item.photo) + '.webp" alt="" width="54" height="54">' : esc(itemName(l.item).charAt(0));
      return '<div class="ci" data-id="' + esc(l.id) + '">' +
        '<div class="ci-thumb" aria-hidden="true">' + thumb + '</div>' +
        '<div class="ci-info"><span class="ci-name">' + esc(tr.name) + '</span><span class="ci-unit">' + esc(money(l.item.price)) + '</span>' +
          '<button class="ci-remove" type="button" data-action="remove" data-id="' + esc(l.id) + '">' + esc(t('cart.remove', { name: tr.name })) + '</button></div>' +
        '<div class="ci-side"><div class="qty">' +
          '<button type="button" data-action="minus" data-id="' + esc(l.id) + '" aria-label="' + esc(t('cart.minus', { name: tr.name })) + '">−</button>' +
          '<output aria-label="' + esc(t(l.qty === 1 ? 'cart.countOne' : 'cart.countMany', { n: l.qty })) + '">' + l.qty + '</output>' +
          '<button type="button" data-action="plus" data-id="' + esc(l.id) + '" aria-label="' + esc(t('cart.plus', { name: tr.name })) + '">+</button>' +
        '</div><span class="ci-line">' + esc(money(l.line)) + '</span></div>' +
      '</div>';
    }).join('');
    return '<div class="cart-list">' + items + '</div>' +
      '<div class="note-field"><label for="cartNote">' + esc(t('cart.note')) + '</label>' +
      '<textarea id="cartNote" maxlength="280" placeholder="' + esc(t('cart.notePlaceholder')) + '">' + esc(state.note) + '</textarea></div>' +
      '<div class="sum"><div class="sum-row"><span>' + esc(t('cart.subtotal')) + '</span><strong>' + esc(money(cartTotal())) + '</strong></div>' +
      '<div class="sum-row sum-row--total"><span>' + esc(t('cart.total')) + '</span><strong>' + esc(money(cartTotal())) + '</strong></div></div>';
  }

  function tableSelectHtml() {
    if (state.table) return '';
    var opts = '<option value="">' + esc(t('co.tableSelect')) + '</option>';
    TABLES.forEach(function (n) { opts += '<option value="' + n + '">' + esc(t('hero.tableChip', { n: n })) + '</option>'; });
    return '<div class="field" id="tableField"><label for="coTable">' + esc(t('co.tableLabel')) + '</label><select id="coTable" name="table" required>' + opts + '</select></div>';
  }

  function checkoutPanelHtml() {
    var lines = cartLines();
    if (!lines.length) return cartPanelHtml();
    var recap = lines.map(function (l) {
      return '<div class="co-recap-row"><span><b>' + l.qty + '×</b>' + esc(itemName(l.item)) + '</span><span>' + esc(money(l.line)) + '</span></div>';
    }).join('');
    var anyOnline = anyOnlineAvailable();
    var online = state.paymode === 'online' && anyOnline;
    var waveOff = state.config.mode === 'live' && !state.config.wave;
    var orangeOff = state.config.mode === 'live' && !state.config.orange;
    var methods = '<label class="method' + (waveOff ? ' is-off' : '') + '"><input type="radio" name="method" value="wave"' + (state.method === 'wave' ? ' checked' : '') + (waveOff ? ' disabled' : '') + '>' +
        '<span class="method-card"><span class="pm-logo pm-logo--wave" aria-hidden="true">wave</span><span><strong>Wave</strong><small>' + esc(t(waveOff ? 'co.methodUnavailable' : 'co.waveHint')) + '</small></span></span></label>' +
      '<label class="method' + (orangeOff ? ' is-off' : '') + '"><input type="radio" name="method" value="orange_money"' + (state.method === 'orange_money' ? ' checked' : '') + (orangeOff ? ' disabled' : '') + '>' +
        '<span class="method-card"><span class="pm-logo pm-logo--om" aria-hidden="true"><i>orange</i><b>money</b></span><span><strong>Orange Money</strong><small>' + esc(t(orangeOff ? 'co.methodUnavailable' : 'co.orangeHint')) + '</small></span></span></label>';
    var submitLabel = online ? t('co.submitOnline', { total: money(cartTotal()) }) : t('co.submitCash');
    return '<div class="co">' +
      '<div class="co-recap" aria-label="' + esc(t('co.itemsTitle')) + '">' + recap +
        '<div class="co-recap-row co-recap-row--total"><span>' + esc(t('cart.total')) + (state.table ? ' · ' + esc(t('hero.tableChip', { n: state.table })) : '') + '</span><span>' + esc(money(cartTotal())) + '</span></div>' +
      '</div>' +
      '<form id="coForm" novalidate>' + tableSelectHtml() +
        '<div class="field"><label for="coName">' + esc(t('co.name')) + '</label><input id="coName" name="name" type="text" maxlength="60" autocomplete="given-name" placeholder="' + esc(t('co.namePlaceholder')) + '"></div>' +
        '<fieldset class="pay"><legend class="pay-legend">' + esc(t('co.payTitle')) + '</legend>' +
          (anyOnline ? '<label class="pay-opt"><input type="radio" name="paymode" value="online"' + (online ? ' checked' : '') + '><span class="pay-card"><span class="pay-radio" aria-hidden="true"></span><span><strong>' + esc(t('co.payOnline')) + '</strong><small>' + esc(t('co.payOnlineDesc')) + '</small></span></span></label>' +
          '<div class="pay-methods' + (online ? '' : ' is-disabled') + '" id="payMethods">' + methods + '</div>' : '') +
          '<label class="pay-opt"><input type="radio" name="paymode" value="cash"' + (!online ? ' checked' : '') + '><span class="pay-card"><span class="pay-radio" aria-hidden="true"></span><span><strong>' + esc(t('co.payCash')) + '</strong><small>' + esc(t('co.payCashDesc')) + '</small></span></span></label>' +
        '</fieldset>' +
        '<p class="demo-note" id="demoNote"' + (online && state.config.mode !== 'live' ? '' : ' hidden') + '>' + ICON.info + ' ' + esc(t('co.demo')) + '</p>' +
        '<p class="form-error" id="coError" role="alert" hidden></p>' +
        '<button class="btn btn--block btn--lg" id="coSubmit" type="submit">' + esc(submitLabel) + '</button>' +
        '<p class="secure-line">' + ICON.lock + esc(t('co.secure')) + ' · Wave / Orange Money</p>' +
      '</form></div>';
  }

  function renderDrawer() {
    var drawer = $('#drawer');
    if (!drawer) return;
    var body = $('#drawerBody'), foot = $('#drawerFoot'), title = $('#drawerTitle'), back = $('#drawerBack');
    var checkout = state.view === 'checkout';
    var lines = cartLines();
    if (checkout && lines.length) {
      title.textContent = t('co.title');
      back.hidden = false;
      back.innerHTML = ICON.arrowLeft;
      back.setAttribute('aria-label', t('co.back'));
      body.innerHTML = checkoutPanelHtml();
      foot.hidden = true;
    } else {
      title.textContent = t('cart.title') + (lines.length ? ' · ' + t(lines.length && cartCount() === 1 ? 'cart.countOne' : 'cart.countMany', { n: cartCount() }) : '');
      back.hidden = true;
      body.innerHTML = cartPanelHtml();
      if (lines.length) {
        foot.hidden = false;
        foot.innerHTML = '<button class="btn btn--ghost" type="button" data-action="close">' + esc(t('cart.continue')) + '</button>' +
          '<button class="btn" type="button" data-action="checkout">' + esc(t('cart.checkout')) + ' ' + ICON.arrowRight + '</button>';
      } else { foot.hidden = true; foot.innerHTML = ''; }
    }
    body.scrollTop = 0;
  }

  function anyOnlineAvailable() {
    return state.config.mode !== 'live' || state.config.wave || state.config.orange;
  }

  function setConfig(cfg) {
    var mode = cfg && cfg.payment_mode === 'live' ? 'live' : 'demo';
    state.config = { mode: mode, wave: !!(cfg && cfg.wave), orange: !!(cfg && cfg.orange) };
    if (mode === 'live') {
      var availWave = state.config.wave, availOrange = state.config.orange;
      if ((state.method === 'wave' && !availWave) || (state.method === 'orange_money' && !availOrange)) {
        if (availWave) state.method = 'wave';
        else if (availOrange) state.method = 'orange_money';
      }
      if (!availWave && !availOrange) state.paymode = 'cash';
    }
  }

  function updateCheckoutMode() {
    var online = state.paymode === 'online' && anyOnlineAvailable();
    var methods = $('#payMethods');
    if (methods) methods.classList.toggle('is-disabled', !online);
    var note = $('#demoNote');
    if (note) note.hidden = !(online && state.config.mode !== 'live');
    var btn = $('#coSubmit');
    if (btn) btn.textContent = online ? t('co.submitOnline', { total: money(cartTotal()) }) : t('co.submitCash');
    var err = $('#coError');
    if (err) { err.hidden = true; err.textContent = ''; }
  }

  function showFormError(msg) {
    var err = $('#coError');
    if (err) { err.textContent = msg; err.hidden = false; err.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  }

  async function submitOrder(e) {
    e.preventDefault();
    if (state.submitting) return;
    var err = $('#coError');
    if (err) { err.hidden = true; err.textContent = ''; }
    var table = state.table;
    var tableField = $('#tableField');
    if (!table) {
      var sel = $('#coTable');
      table = sel ? Number(sel.value) || null : null;
      if (!table) {
        if (tableField) tableField.classList.add('has-error');
        showFormError(t('co.tableRequired'));
        if (sel) sel.focus();
        return;
      }
    }
    if (tableField) tableField.classList.remove('has-error');
    var lines = cartLines();
    if (!lines.length) { renderDrawer(); return; }
    if (lines.length > 40) { showFormError(t('co.errTooMany')); return; }
    var nameEl = $('#coName');
    var payload = {
      table: table,
      items: lines.map(function (l) { return { id: l.id, qty: l.qty }; }),
      name: nameEl ? nameEl.value.trim().slice(0, 60) : '',
      note: String(state.note || '').trim().slice(0, 280),
      locale: state.lang,
      payment_method: state.paymode === 'online' ? state.method : 'cash'
    };
    var btn = $('#coSubmit');
    state.submitting = true;
    if (btn) { btn.disabled = true; btn.textContent = t('co.sending'); }
    try {
      var res = await fetch('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok || !data.ref) {
        var code = data && data.error;
        var msg = (code === 'table_required' || code === 'invalid_table') ? t(code === 'invalid_table' ? 'err.table' : 'co.tableRequired') : t('err.generic');
        if (code === 'too_many_items') msg = t('co.errTooMany');
        if (code === 'method_unavailable') msg = t('co.methodUnavailable');
        throw new Error(msg);
      }
      var ref = data.ref;
      var target = '/merci.html?ref=' + encodeURIComponent(ref);
      if (payload.payment_method !== 'cash') {
        try {
          var pres = await fetch('/api/orders/' + encodeURIComponent(ref) + '/pay', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ method: payload.payment_method }) });
          var pdata = await pres.json().catch(function () { return {}; });
          if (pres.ok && pdata.payment_url) target = pdata.payment_url;
          else target += '&pay=error&method=' + encodeURIComponent(payload.payment_method);
        } catch (pe) { target += '&pay=error&method=' + encodeURIComponent(payload.payment_method); }
      }
      state.cart = {}; state.note = '';
      persistCart();
      window.location.href = target;
    } catch (ex) {
      state.submitting = false;
      if (btn) { btn.disabled = false; updateCheckoutMode(); }
      showFormError(ex && ex.message && ex.message !== 'Failed to fetch' ? ex.message : t('err.network'));
    }
  }

  /* ---------------- Événements ---------------- */
  function bindEvents() {
    var drawer = $('#drawer');
    var scrim = $('#scrim');

    var langSwitch = $('#langSwitch');
    if (langSwitch) langSwitch.addEventListener('click', function (e) {
      var b = e.target.closest('[data-lang]');
      if (!b) return;
      var next = b.getAttribute('data-lang');
      if ((next !== 'fr' && next !== 'en') || next === state.lang) return;
      state.lang = next;
      store(LS_LANG, state.lang);
      applyI18n(); renderChips(); renderMenu(); renderSigs(); renderBallet(); renderFab();
      if (drawer.classList.contains('is-open')) renderDrawer();
    });

    var topbar = $('#topbar');
    if (topbar && !topbar.hasAttribute('data-solid')) {
      var onScroll = function () { topbar.classList.toggle('is-stuck', window.scrollY > 24); };
      window.addEventListener('scroll', onScroll, { passive: true });
      onScroll();
    }

    var search = $('#search'), clearBtn = $('#searchClear');
    var tm;
    if (search) {
      search.addEventListener('input', function () {
        if (clearBtn) clearBtn.hidden = !search.value;
        clearTimeout(tm);
        tm = setTimeout(applySearchNow, 110);
      });
      // Entrée (ou bouton « Rechercher » du clavier du téléphone) : résultat immédiat.
      search.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); clearTimeout(tm); applySearchNow(); }
      });
    }
    if (clearBtn) clearBtn.addEventListener('click', function () {
      if (search) { search.value = ''; search.focus(); }
      clearBtn.hidden = true;
      state.filter.q = ''; applyFilter();
    });

    // Liens « Voir la carte » (héros, finale) : défilement fluide sur courte distance, saut direct au-delà.
    $$('a[href="#carte"]:not(.skip)').forEach(function (a) {
      a.addEventListener('click', function (e) {
        var c = $('#carte');
        if (!c) return;
        e.preventDefault();
        var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        var dist = Math.abs(c.getBoundingClientRect().top);
        var vh = window.innerHeight || 800;
        c.scrollIntoView({ behavior: reduce || dist > vh * 3 ? 'auto' : 'smooth', block: 'start' });
      });
    });

    var chips = $('#chips');
    if (chips) chips.addEventListener('click', function (e) {
      var b = e.target.closest('[data-chip]');
      if (!b) return;
      state.filter.cat = b.getAttribute('data-chip');
      syncActiveChip(); applyFilter();
    });

    // Délégation globale : les boutons « + » de la carte comme ceux de la sélection signatures.
    document.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-add]') : null;
      if (b) addToCart(b.getAttribute('data-add'), b);
    });

    var emptyReset = $('#emptyReset');
    if (emptyReset) emptyReset.addEventListener('click', function () {
      state.filter = { cat: 'all', q: '' };
      if (search) search.value = '';
      if (clearBtn) clearBtn.hidden = true;
      syncActiveChip(); applyFilter();
    });

    var fab = $('#cartFab');
    if (fab) fab.addEventListener('click', function () { openDrawer('cart'); });
    var closeBtn = $('#drawerClose');
    if (closeBtn) closeBtn.addEventListener('click', closeDrawer);
    var backBtn = $('#drawerBack');
    if (backBtn) backBtn.addEventListener('click', function () { state.view = 'cart'; renderDrawer(); });
    if (scrim) scrim.addEventListener('click', closeDrawer);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeDrawer(); });

    drawer.addEventListener('click', function (e) {
      var b = e.target.closest('[data-action]');
      if (!b) return;
      var action = b.getAttribute('data-action');
      if (action === 'close') { closeDrawer(); return; }
      if (action === 'browse') { closeDrawer(); var c = $('#carte'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
      if (action === 'checkout') { state.view = 'checkout'; renderDrawer(); return; }
      if (action === 'remove') { delete state.cart[b.getAttribute('data-id')]; persistCart(); renderFab(); renderDrawer(); return; }
      if (action === 'plus' || action === 'minus') {
        var id = b.getAttribute('data-id');
        var q = (state.cart[id] || 0) + (action === 'plus' ? 1 : -1);
        if (q <= 0) delete state.cart[id]; else state.cart[id] = Math.min(q, MAX_QTY);
        persistCart(); renderFab(); renderDrawer();
      }
    });

    drawer.addEventListener('input', function (e) {
      if (e.target && e.target.id === 'cartNote') { state.note = e.target.value; store(LS_NOTE, state.note); }
    });

    drawer.addEventListener('change', function (e) {
      var el = e.target;
      if (!el || !el.name) return;
      if (el.name === 'paymode') { state.paymode = el.value === 'cash' ? 'cash' : 'online'; updateCheckoutMode(); }
      else if (el.name === 'method') { state.method = el.value; }
      else if (el.name === 'table') {
        var tf = $('#tableField');
        if (tf) tf.classList.toggle('has-error', !el.value);
      }
    });

    drawer.addEventListener('submit', function (e) {
      if (e.target && e.target.id === 'coForm') submitOrder(e);
    });
  }

  /* ---------------- Démarrage ---------------- */
  function init() {
    cleanCart();
    var savedLang = read(LS_LANG, 'fr');
    var browserLang = (navigator.language || 'fr').toLowerCase().indexOf('en') === 0 ? 'en' : 'fr';
    // Langue : choix mémorisé, sinon français par défaut (ou anglais si navigateur anglophone et pas de préférence)
    state.lang = (savedLang === 'en' || savedLang === 'fr') ? savedLang : (window.BV_DEFAULT_LANG || browserLang);
    state.note = read(LS_NOTE, '') || '';
    applyI18n();
    renderChips();
    renderMenu();
    renderSigs();
    renderBallet();
    renderFab();
    bindEvents();
    setupFx();
    fetch('/api/config', { headers: { Accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (cfg) {
        if (!cfg) return;
        setConfig(cfg);
        if (drawerOpen()) renderDrawer();
        else if (state.view === 'checkout') updateCheckoutMode();
      })
      .catch(function () {});
  }
  function drawerOpen() { var d = $('#drawer'); return !!(d && d.classList.contains('is-open')); }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

/* BelleView Resto — page 404 : applique la langue mémorisée puis traduit la page */
(function () {
  'use strict';
  var lang = 'fr';
  try { var s = localStorage.getItem('bv_lang_v1'); if (s === '"en"' || s === 'en') lang = 'en'; } catch (e) {}
  window.BV_LANG = lang;
  document.documentElement.lang = lang;
  var i, els = document.querySelectorAll('[data-i18n]');
  for (i = 0; i < els.length; i++) els[i].textContent = window.bvT(els[i].getAttribute('data-i18n'));
  var ars = document.querySelectorAll('[data-i18n-aria]');
  for (i = 0; i < ars.length; i++) ars[i].setAttribute('aria-label', window.bvT(ars[i].getAttribute('data-i18n-aria')));
  document.title = window.bvT('e404.title');
})();

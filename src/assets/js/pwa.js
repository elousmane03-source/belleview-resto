/* BelleView Resto — installation sur l'écran d'accueil (PWA).
   Enregistre /sw.js et anime les boutons [data-install-app] (cachés tant que l'installation n'est pas possible).
   Fonctionne pour la carte (/, /t/<n>) comme pour le tableau de bord (/admin). */
(function () {
  'use strict';
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js').catch(function () {});
    });
  }

  var deferred = null; // événement beforeinstallprompt (Chrome, Edge, Android…)
  var ua = navigator.userAgent || '';
  var isIOS = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var isAndroid = /android/i.test(ua);

  function isStandalone() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
  }
  function buttons() {
    return Array.prototype.slice.call(document.querySelectorAll('[data-install-app]'));
  }
  function refresh() {
    var show = !isStandalone() && (!!deferred || isIOS);
    buttons().forEach(function (b) { b.hidden = !show; });
  }
  function tipText() {
    var key = isIOS ? 'install.ios' : (isAndroid ? 'install.android' : 'install.desktop');
    var lang = (document.documentElement.lang || 'fr').toLowerCase().indexOf('en') === 0 ? 'en' : 'fr';
    // Pages publiques : textes FR/EN de i18n.js (suivent la langue active). Admin (français uniquement) : textes intégrés.
    if (typeof window.bvT === 'function' && window.BV_I18N) return window.bvT(key);
    if (lang === 'en') {
      if (isIOS) return 'On iPhone / iPad: tap Share (bottom or top), then “Add to Home Screen”.';
      if (isAndroid) return 'In your browser menu, choose “Install app” or “Add to Home screen”.';
      return 'In your browser menu (or the address bar), choose “Install BelleView…” — on Safari Mac: File → Add to Dock.';
    }
    if (isIOS) return 'Sur iPhone / iPad : touchez Partager (en bas ou en haut), puis « Sur l’écran d’accueil ».';
    if (isAndroid) return 'Dans le menu du navigateur, choisissez « Installer l’application » ou « Ajouter à l’écran d’accueil ».';
    return 'Dans le menu du navigateur (ou la barre d’adresse), choisissez « Installer BelleView… » — sur Safari Mac : Fichier → Ajouter au Dock.';
  }
  function showTip(text) {
    var tip = document.getElementById('bvInstallTip');
    if (!tip) {
      tip = document.createElement('div');
      tip.id = 'bvInstallTip';
      tip.className = 'install-tip';
      tip.setAttribute('role', 'status');
      document.body.appendChild(tip);
    }
    tip.textContent = text;
    tip.classList.add('is-on');
    clearTimeout(tip._timer);
    tip._timer = setTimeout(function () { tip.classList.remove('is-on'); }, 8000);
  }

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferred = e;
    refresh();
  });
  window.addEventListener('appinstalled', function () {
    deferred = null;
    buttons().forEach(function (b) { b.hidden = true; });
    var tip = document.getElementById('bvInstallTip');
    if (tip) tip.classList.remove('is-on');
  });

  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest ? e.target.closest('[data-install-app]') : null;
    if (!b) return;
    if (deferred) {
      var p = deferred;
      deferred = null;
      p.prompt();
      if (p.userChoice && p.userChoice.then) p.userChoice.then(refresh);
      return;
    }
    showTip(b.getAttribute('data-install-tip') || tipText());
  });

  // Changement de langue (bouton FR/EN) : on masque l'astuce en cours pour ne jamais mélanger FR et EN.
  if (window.MutationObserver) {
    new MutationObserver(function () {
      var tip = document.getElementById('bvInstallTip');
      if (tip && tip.classList.contains('is-on')) tip.classList.remove('is-on');
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', refresh);
  else refresh();
  window.BV_PWA = { refresh: refresh, isInstalled: isStandalone, tip: showTip };
})();

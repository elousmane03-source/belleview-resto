/* BelleView Resto / Admin — service worker minimal.
   Aucun cache : le réseau reste la seule source de vérité (menus, commandes et stats toujours à jour).
   Sa présence rend le site et l'admin installables sur l'écran d'accueil (téléphone, tablette, ordinateur). */
self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  if (new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(fetch(req));
});

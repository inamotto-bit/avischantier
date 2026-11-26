/* Service worker AvisChantier : hors ligne pour l'application uniquement.
 * - Seuls les fichiers de l'appli sont mis en cache (pas index.html, site.css, blog/, legal/, tarifs.html).
 * - Réseau d'abord (avec repli sur le cache hors ligne) pour la page et le code : une mise à jour est visible
 *   dès le rechargement. Cache d'abord seulement pour les fichiers statiques (vendor, icônes).
 * - Incrémentez CACHE à chaque déploiement : les anciens caches sont supprimés à l'activation. */
var CACHE = 'avischantier-v3';
var NETWORK_FIRST = ['app.html', 'app.js', 'core.js', 'config.js', 'style.css', 'manifest.webmanifest'];
var CACHE_FIRST = ['vendor/qrcode.js', 'icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
var BASE = self.registration.scope; // ex. https://site.fr/
function rel(url) { var u = new URL(url); return u.href.indexOf(BASE) === 0 ? u.pathname.slice(new URL(BASE).pathname.length) : null; }

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(NETWORK_FIRST.concat(CACHE_FIRST)); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  var p = rel(e.request.url);
  if (p == null) return;
  var nf = NETWORK_FIRST.indexOf(p) >= 0, cf = CACHE_FIRST.indexOf(p) >= 0;
  if (!nf && !cf) return; // tout le reste (site, blog, légal) : réseau normal, sans cache
  if (cf) {
    e.respondWith(caches.match(p).then(function (hit) { return hit || fetch(e.request); }));
    return;
  }
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(function (res) {
    if (res && res.ok) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(p, copy); }); }
    return res;
  }).catch(function () { return caches.match(p); }));
});

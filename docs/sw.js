/* YouGo service worker: caches the app shell so it opens instantly; data always comes fresh. */
var V = 'yougo-v33';
var SHELL = ['./', 'index.html', 'style.css?v=5', 'app.js?v=31', 'app-android.js?v=2', 'manifest.json', 'icons/icon-180.png', 'icons/icon-192.png'];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(V).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== V; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // API + video go straight to the network
  // ask the site every time (GitHub lets phones keep pages for 10 minutes, which held back new versions)
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(function (r) {
    var copy = r.clone(); caches.open(V).then(function (c) { c.put(e.request, copy); }).catch(function () {});
    return r;
  }).catch(function () { return caches.match(e.request).then(function (m) { return m || caches.match('index.html'); }); }));
});

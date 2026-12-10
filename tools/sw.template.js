/* CLI service worker: keeps the whole site available offline.
   GENERATED into /sw.js by tools/build-sw.js (version = hash of every file, so updates arrive automatically).
   Learning content lives in the site files, so nothing here talks to any other server. */
const VERSION = '__VERSION__';
const CACHE = 'cli-' + VERSION;
const FILES = __FILES__;

self.addEventListener('install', function (e) {
  /* No automatic skipWaiting: an update waits until the learner chooses to reload (see js/offline.js), so nobody is cut off mid-lesson. */
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }));
});
self.addEventListener('message', function (e) { if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting(); });
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('cli-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;                       /* external links are never cached */
  if (url.pathname.indexOf('/api/') === 0) return;                  /* accounts, billing and sync always go to the server, never the cache */
  if (url.pathname.indexOf('/releases/') === 0) return;             /* app downloads are never cached by the page */
  if (/\/data\/vocab-updates\.json$/.test(url.pathname)) {          /* live dictionary updates: network first */
    e.respondWith(fetch(req).then(function (r) { var copy = r.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); return r; })
      .catch(function () { return caches.match(req, { ignoreSearch: true }); }));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(function (hit) {
    if (hit) return hit;
    if (req.mode === 'navigate') {                                  /* clean URLs: /legal/terms is saved as legal/terms.html; /legal/ as legal/index.html */
      var alt;
      alt = url.pathname.slice(-1) === '/' ? url.pathname + 'index.html' : url.pathname + '.html';
      return caches.match(alt.replace(/^\//, ''), { ignoreSearch: true }).then(function (h2) { return h2 || network(); });
    }
    return network();
    function network() {
    return fetch(req).catch(function () {
      if (req.mode !== 'navigate') return Response.error();
      /* offline page for a static page that was not saved; the app itself for everything else */
      return caches.match(url.pathname.indexOf('/legal/') === 0 || /\.html$/.test(url.pathname) ? 'offline.html' : 'index.html');
    });
    }
  }));
});

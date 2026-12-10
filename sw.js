/* CLI service worker: keeps the whole site available offline.
   GENERATED into /sw.js by tools/build-sw.js (version = hash of every file, so updates arrive automatically).
   Learning content lives in the site files, so nothing here talks to any other server. */
const VERSION = '8746845f0d';
const CACHE = 'cli-' + VERSION;
const FILES = [
 "./",
 ".claude/settings.local.json",
 "css/account.css",
 "css/calculator.css",
 "css/content.css",
 "css/formulas.css",
 "css/graph.css",
 "css/learn.css",
 "css/pages.css",
 "css/science.css",
 "css/styles.css",
 "css/tokens.css",
 "css/vocab.css",
 "data/vocab-updates.json",
 "download.html",
 "favicon.png",
 "icons/icon-192.png",
 "icons/icon-512.png",
 "icons/maskable-192.png",
 "icons/maskable-512.png",
 "index.html",
 "js/account.js",
 "js/api.js",
 "js/boot.js",
 "js/calculator.js",
 "js/core.js",
 "js/data/branches.js",
 "js/data/business.js",
 "js/data/constants.js",
 "js/data/elements.js",
 "js/data/formulas-1.js",
 "js/data/formulas-2.js",
 "js/data/high-1.js",
 "js/data/plans.js",
 "js/data/reviews.js",
 "js/data/taxonomy.js",
 "js/data/topics-biology.js",
 "js/data/topics-chemistry.js",
 "js/data/topics-computing.js",
 "js/data/topics-earth.js",
 "js/data/topics-math.js",
 "js/data/topics-physics-2.js",
 "js/data/topics-physics.js",
 "js/data/vocab-1.js",
 "js/data/vocab-2.js",
 "js/diagrams.js",
 "js/entitlements.js",
 "js/formulas.js",
 "js/graph.js",
 "js/idb.js",
 "js/install.js",
 "js/learn.js",
 "js/lesson.js",
 "js/logic.js",
 "js/math.js",
 "js/offline.js",
 "js/registry.js",
 "js/science.js",
 "js/solver.js",
 "js/study.js",
 "js/sync-glue.js",
 "js/sync.js",
 "js/tax.js",
 "js/tex.js",
 "js/vocab.js",
 "js/workspace.js",
 "legal/acceptable-use.html",
 "legal/app-terms.html",
 "legal/cookies.html",
 "legal/disclaimer.html",
 "legal/index.html",
 "legal/privacy.html",
 "legal/refunds.html",
 "legal/terms.html",
 "offline.html",
 "pricing.html",
 "site.webmanifest",
 "support.html"
];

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

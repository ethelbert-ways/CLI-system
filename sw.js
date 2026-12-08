/* CLI service worker: keeps the whole site available offline.
   GENERATED into /sw.js by tools/build-sw.js (version = hash of every file, so updates arrive automatically).
   Learning content lives in the site files, so nothing here talks to any other server. */
const VERSION = 'f66b6796a7';
const CACHE = 'cli-' + VERSION;
const FILES = [
 "./",
 "css/calculator.css",
 "css/content.css",
 "css/formulas.css",
 "css/graph.css",
 "css/learn.css",
 "css/science.css",
 "css/styles.css",
 "css/tokens.css",
 "css/vocab.css",
 "data/vocab-updates.json",
 "favicon.png",
 "index.html",
 "js/boot.js",
 "js/calculator.js",
 "js/core.js",
 "js/data/branches.js",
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
 "js/formulas.js",
 "js/graph.js",
 "js/learn.js",
 "js/lesson.js",
 "js/logic.js",
 "js/math.js",
 "js/offline.js",
 "js/registry.js",
 "js/science.js",
 "js/solver.js",
 "js/study.js",
 "js/tax.js",
 "js/tex.js",
 "js/vocab.js",
 "js/workspace.js",
 "site.webmanifest"
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});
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
  if (/\/data\/vocab-updates\.json$/.test(url.pathname)) {          /* live dictionary updates: network first */
    e.respondWith(fetch(req).then(function (r) { var copy = r.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); return r; })
      .catch(function () { return caches.match(req, { ignoreSearch: true }); }));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(function (hit) {
    if (hit) return hit;
    return fetch(req).catch(function () { return req.mode === 'navigate' ? caches.match('index.html') : Response.error(); });
  }));
});

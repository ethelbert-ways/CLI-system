/* CLI local device database (IndexedDB) with an in-memory fallback.
   Holds: the sync mirror (last server version of each learner item), the outbox (pending changes), open conflicts, and small metadata
   (sync cursor, signed-in marker, last confirmed plan "entitlement snapshot"). It never holds passwords, session tokens or payment data.
   If IndexedDB is unavailable (some private modes) the fallback keeps data for this page visit only and says so via db.persistent === false. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.CLI = root.CLI || {}; root.CLI.idb = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var STORES = { items: 'key', outbox: 'key', conflicts: 'id', meta: 'k' };

  function memory() {
    var d = {}; Object.keys(STORES).forEach(function (s) { d[s] = {}; });
    var clone = function (v) { return v === undefined ? v : JSON.parse(JSON.stringify(v)); };
    return {
      persistent: false, kind: 'memory',
      get: function (s, k) { return Promise.resolve(clone(d[s][k])); },
      put: function (s, o) { d[s][o[STORES[s]]] = clone(o); return Promise.resolve(); },
      del: function (s, k) { delete d[s][k]; return Promise.resolve(); },
      all: function (s) { return Promise.resolve(Object.keys(d[s]).map(function (k) { return clone(d[s][k]); })); },
      clear: function (s) { d[s] = {}; return Promise.resolve(); },
      close: function () {}
    };
  }
  function open(name, idbFactory) {
    name = name || 'cli-local'; idbFactory = idbFactory || (typeof indexedDB !== 'undefined' ? indexedDB : null);
    if (!idbFactory) return Promise.resolve(memory());
    return new Promise(function (resolve) {
      var req; try { req = idbFactory.open(name, 1); } catch (e) { return resolve(memory()); }
      req.onupgradeneeded = function () { var db = req.result; Object.keys(STORES).forEach(function (s) { if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: STORES[s] }); }); };
      req.onerror = function () { resolve(memory()); };
      req.onblocked = function () { resolve(memory()); };
      req.onsuccess = function () {
        var db = req.result;
        function tx(store, mode, fn) { return new Promise(function (res, rej) { var t = db.transaction(store, mode), st = t.objectStore(store), r = fn(st); t.oncomplete = function () { res(r && r.result); }; t.onerror = t.onabort = function () { rej(t.error || new Error('IndexedDB transaction failed')); }; }); }
        resolve({ persistent: true, kind: 'indexeddb',
          get: function (s, k) { return tx(s, 'readonly', function (st) { return st.get(k); }); },
          put: function (s, o) { return tx(s, 'readwrite', function (st) { return st.put(o); }); },
          del: function (s, k) { return tx(s, 'readwrite', function (st) { return st.delete(k); }); },
          all: function (s) { return tx(s, 'readonly', function (st) { return st.getAll(); }).then(function (v) { return v || []; }); },
          clear: function (s) { return tx(s, 'readwrite', function (st) { return st.clear(); }); },
          close: function () { db.close(); } });
      };
    });
  }
  return { open: open, memory: memory, STORES: STORES };
});

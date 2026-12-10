/* Connects the sync engine (js/sync.js) to the real app: reads/writes the learner's local data through CLI.store (localStorage, as before),
   keeps the queue in IndexedDB, and shows a visible sync status pill in the header. Nothing syncs until the learner signs in. */
(function () {
  'use strict';
  var CLI = window.CLI, S = CLI.store, TRACK = ['progress', 'bookmarks', 'notes', 'tasks'], suppress = false, engine = null, ready = null, timer = null, notifyT = null;
  var rand = function () { return 'k' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36); };
  function raw(k, v) { suppress = true; try { S.set(k, v); } finally { suppress = false; } }
  function notify() { clearTimeout(notifyT); notifyT = setTimeout(function () { document.dispatchEvent(new CustomEvent('cli:synced')); }, 150); }

  var local = {
    readAll: function () {
      var o = {}, p = S.get('progress', {}), b = S.get('bookmarks', {}), n = S.get('notes', {}), t = S.get('tasks', []), changed = false;
      Object.keys(p).forEach(function (id) { if (p[id] && p[id].s) o['progress|' + id] = { kind: 'progress', id: id, data: { s: p[id].s, at: p[id].at } }; });
      Object.keys(b).forEach(function (id) { o['bookmarks|' + id] = { kind: 'bookmarks', id: id, data: { at: b[id] } }; });
      Object.keys(n).forEach(function (id) { if (n[id] && typeof n[id].t === 'string') o['notes|' + id] = { kind: 'notes', id: id, data: { t: n[id].t, at: n[id].at } }; });
      t.forEach(function (x) { if (!x.id) { x.id = rand(); x.created = x.created || Date.now(); changed = true; } o['tasks|' + x.id] = { kind: 'tasks', id: x.id, data: { t: x.t, due: x.due || '', done: !!x.done, created: x.created || 0 } }; });
      if (changed) raw('tasks', t);
      return o;
    },
    apply: function (kind, id, data) {
      if (kind === 'progress') { var p = S.get('progress', {}); if (data) p[id] = { s: data.s, at: data.at }; else delete p[id]; raw('progress', p); }
      else if (kind === 'bookmarks') { var b = S.get('bookmarks', {}); if (data) b[id] = data.at; else delete b[id]; raw('bookmarks', b); }
      else if (kind === 'notes') { var n = S.get('notes', {}); if (data) n[id] = { t: data.t, at: data.at }; else delete n[id]; raw('notes', n); }
      else if (kind === 'tasks') {
        var t = S.get('tasks', []).filter(function (x) { return x.id !== id; });
        if (data) t.push({ id: id, t: data.t, due: data.due || '', done: !!data.done, created: data.created || 0 });
        t.sort(function (a, c) { return (a.created || 0) - (c.created || 0); }); raw('tasks', t);
      }
      notify();
    },
    clear: function () { raw('progress', {}); raw('bookmarks', {}); raw('notes', {}); raw('tasks', []); notify(); }
  };

  function pill(s) {
    document.dispatchEvent(new CustomEvent('cli:syncstate', { detail: s }));
    var el = document.getElementById('sync-pill'); if (!el) return;
    var map = { idle: ['Synced', 'ok'], syncing: ['Syncing…', ''], pending: [s.pending + ' to sync', 'warn'], offline: [s.pending ? s.pending + ' saved here' : 'Offline', 'warn'], error: ['Sync paused', 'warn'], conflicts: ['Review changes', 'warn'], session_expired: ['Sign in again', 'warn'] };
    var m = map[s.status]; if (!m || s.status === 'signed_out') { el.hidden = true; return; }
    el.hidden = false; el.textContent = m[0]; el.className = 'sync-pill ' + m[1]; el.setAttribute('aria-label', 'Sync status: ' + m[0] + '. Open sync details.');
  }
  function build() {
    return CLI.idb.open('cli-local').then(function (db) {
      engine = CLI.syncEngine.createEngine({ db: db, api: CLI.api, local: local, online: function () { return navigator.onLine !== false; }, onEvent: pill });
      CLI.sync = engine; CLI.syncDb = db; return engine;
    });
  }
  function kick(delay) { if (!engine) return; clearTimeout(timer); timer = setTimeout(function () { engine.sync(); }, delay == null ? 1200 : delay); }

  CLI.syncStart = function (userId) {
    ready = ready || build();
    return ready.then(function (e) { return e.setUser(userId).then(function (r) { if (r.ok) kick(50); return r; }); });
  };
  CLI.syncStop = function (removeLocal) { return (ready || Promise.resolve()).then(function () { return engine ? engine.signOut({ removeLocal: !!removeLocal }) : null; }); };
  CLI.syncAdopt = function (userId, adopt) { return ready.then(function (e) { return e.setUser(userId, { adoptExisting: adopt }).then(function (r) { if (r.ok) kick(50); return r; }); }); };

  /* any change to the learner's data schedules a sync */
  var origSet = S.set;
  S.set = function (k, v) { origSet.call(S, k, v); if (!suppress && TRACK.indexOf(k) >= 0 && engine) { engine.capture(); kick(); } };
  window.addEventListener('online', function () { kick(100); });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') kick(300); });
  setInterval(function () { if (document.visibilityState === 'visible' && engine && navigator.onLine !== false) engine.sync(); }, 60000);

  /* start automatically for a returning signed-in learner */
  CLI.syncInit = function () {
    return CLI.account.refresh().then(function (u) { if (u) return CLI.syncStart(u.id); return null; });
  };
})();

/* CLI sync engine (client). Keeps the learner's progress, bookmarks, notes and tasks the same on every device signed in to the account.
   OFFLINE-FIRST: the app always reads and writes the local copy (localStorage via CLI.store, as before). This engine watches that copy,
   queues changes in an outbox (IndexedDB), and when online sends them to the server and pulls other devices' changes.
   CONFLICTS: if the server has a newer version of an item than the one a change was based on, the change is NOT applied over it.
   The server copy is shown, the device's copy is kept in a conflict record, and the learner chooses. Retries are safe (operation ids).
   The engine talks to the server only through `api` and to the app only through `local`, so it is tested in Node against the real server code. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.CLI = root.CLI || {}; root.CLI.syncEngine = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var BATCH = 100, BACKOFF = [2000, 5000, 15000, 60000, 300000];
  var same = function (a, b) { return JSON.stringify(canon(a)) === JSON.stringify(canon(b)); };
  function canon(v) { if (Array.isArray(v)) return v.map(canon); if (v && typeof v === 'object') { var o = {}; Object.keys(v).sort().forEach(function (k) { o[k] = canon(v[k]); }); return o; } return v; }
  var rid = function () { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36); };
  var keyOf = function (kind, id) { return kind + '|' + id; };

  /* deps: { db, api: {get(path), post(path, body)} -> Promise<{status, body}>, local: {readAll(), apply(kind,id,data|null)}, online(), now(), timers:{set,clear}, onEvent() } */
  function createEngine(deps) {
    var db = deps.db, api = deps.api, local = deps.local, online = deps.online || function () { return true; };
    var now = deps.now || function () { return Date.now(); };
    var setT = (deps.timers && deps.timers.set) || setTimeout, clearT = (deps.timers && deps.timers.clear) || clearTimeout;
    var st = { user: null, status: 'signed_out', pending: 0, conflicts: 0, lastSyncAt: null, error: null, rejected: [], persistent: !!db.persistent, attempts: 0 };
    var running = null, again = false, retryTimer = null, paused = false;
    function emit() { if (deps.onEvent) try { deps.onEvent(snapshot()); } catch (e) {} }
    function snapshot() { return JSON.parse(JSON.stringify(st)); }
    function setStatus(s, err) { st.status = s; st.error = err || null; emit(); }
    async function counts() { st.pending = (await db.all('outbox')).length; st.conflicts = (await db.all('conflicts')).length; }
    async function meta(k, d) { var m = await db.get('meta', k); return m ? m.v : d; }
    function setMeta(k, v) { return db.put('meta', { k: k, v: v }); }
    function idle() {
      if (!st.user) return setStatus('signed_out');
      if (!online()) return setStatus('offline');
      setStatus(st.conflicts ? 'conflicts' : st.pending ? 'pending' : 'idle');
    }

    /* compare the app's current local data with the server mirror; queue what differs */
    async function capture() {
      if (!st.user) return;
      var cur = local.readAll(), items = {}; (await db.all('items')).forEach(function (i) { items[i.key] = i; });
      var out = {}; (await db.all('outbox')).forEach(function (o) { out[o.key] = o; });
      var rej = await meta('rejected', {});
      var keys = {}; Object.keys(cur).forEach(function (k) { keys[k] = 1; }); Object.keys(items).forEach(function (k) { keys[k] = 1; });
      for (var k in keys) {
        var c = cur[k], m = items[k], o = out[k], mirrorLive = m && !m.deleted;
        var wantDelete = !c && mirrorLive, wantWrite = c && (!mirrorLive || !same(m.data, c.data));
        if (wantWrite && rej[k] && rej[k] === JSON.stringify(canon(c.data))) continue;       /* the server refused exactly this data; do not retry until it changes */
        if (!wantDelete && !wantWrite) { if (o) await db.del('outbox', k); continue; }
        var kind = c ? c.kind : m.kind, id = c ? c.id : m.id, base = o ? o.baseVersion : (m ? m.version : 0);
        var entry = { key: k, kind: kind, id: id, baseVersion: base, deleted: !!wantDelete, data: wantDelete ? null : c.data, opId: (o && same(o.data, wantDelete ? null : c.data) && o.deleted === !!wantDelete) ? o.opId : 'op-' + rid(), queuedAt: o ? o.queuedAt : now() };
        await db.put('outbox', entry);
      }
      await counts();
    }

    async function pushAll() {
      for (;;) {
        var batch = (await db.all('outbox')).sort(function (a, b) { return a.queuedAt - b.queuedAt; }).slice(0, BATCH); if (!batch.length) return;
        var r = await api.post('/sync', { changes: batch.map(function (o) { var c = { kind: o.kind, id: o.id, baseVersion: o.baseVersion, opId: o.opId }; if (o.deleted) c.deleted = true; else c.data = o.data; return c; }) });
        if (r.status === 401) { var e = new Error('session_expired'); e.code = 401; throw e; }
        if (r.status !== 200) { var e2 = new Error('server_' + r.status); e2.code = r.status; throw e2; }
        var progressed = false;
        for (var i = 0; i < batch.length; i++) {
          var o = batch[i], res = r.body.results[i], k = o.key; if (!res) continue;
          if (res.status === 'applied' || res.status === 'noop') { if (res.item) await db.put('items', { key: k, kind: o.kind, id: o.id, version: res.item.version, data: res.item.data, deleted: !!res.item.deleted }); await db.del('outbox', k); progressed = true; }
          else if (res.status === 'conflict') {
            if (res.item) { await db.put('items', { key: k, kind: o.kind, id: o.id, version: res.item.version, data: res.item.data, deleted: !!res.item.deleted }); local.apply(o.kind, o.id, res.item.deleted ? null : res.item.data); }
            await db.del('outbox', k); progressed = true;
          } else { st.rejected.push({ kind: o.kind, id: o.id, reason: res.reason || 'rejected' }); var rj = await meta('rejected', {}); rj[k] = JSON.stringify(canon(o.data)); await setMeta('rejected', rj); await db.del('outbox', k); progressed = true; }
        }
        if (!progressed) return;
        if (batch.length < BATCH) return;
      }
    }
    async function pullAll() {
      var cursor = await meta('cursor', 0), pend = {}; (await db.all('outbox')).forEach(function (o) { pend[o.key] = 1; });
      for (;;) {
        var r = await api.get('/sync?since=' + cursor + '&limit=500');
        if (r.status === 401) { var e = new Error('session_expired'); e.code = 401; throw e; }
        if (r.status !== 200) { var e2 = new Error('server_' + r.status); e2.code = r.status; throw e2; }
        for (var i = 0; i < r.body.items.length; i++) {
          var it = r.body.items[i], k = keyOf(it.kind, it.id);
          await db.put('items', { key: k, kind: it.kind, id: it.id, version: it.version, data: it.data, deleted: !!it.deleted });
          if (!pend[k]) local.apply(it.kind, it.id, it.deleted ? null : it.data);        /* a pending local change is decided by the server at push time */
        }
        cursor = r.body.cursor; await setMeta('cursor', cursor);
        if (!r.body.more) return;
      }
    }
    async function refreshConflicts() {
      var r = await api.get('/sync/conflicts'); if (r.status !== 200) return;
      await db.clear('conflicts'); for (var i = 0; i < r.body.conflicts.length; i++) await db.put('conflicts', r.body.conflicts[i]);
    }

    function schedule() { if (retryTimer || paused) return; var d = BACKOFF[Math.min(st.attempts, BACKOFF.length) - 1] || BACKOFF[0]; retryTimer = setT(function () { retryTimer = null; api_sync(); }, d); }
    async function runOnce() {
      if (!st.user) { setStatus('signed_out'); return snapshot(); }
      if (!online()) { await capture(); await counts(); setStatus('offline'); return snapshot(); }      /* still queue changes so they survive a restart */
      setStatus('syncing');
      try {
        await capture(); await pushAll(); await pullAll(); await refreshConflicts(); await capture();       /* second capture: nothing local may be left unqueued */
        st.attempts = 0; st.lastSyncAt = now(); await setMeta('lastSyncAt', st.lastSyncAt); await counts(); idle();
      } catch (e) {
        await counts();
        if (e && e.code === 401) { setStatus('session_expired', 'Your session ended. Sign in again to keep syncing. Your changes are safe on this device.'); }
        else { st.attempts++; setStatus(online() ? 'error' : 'offline', online() ? 'Could not reach the server. Your changes are saved on this device and will be retried.' : null); schedule(); }
      }
      return snapshot();
    }
    function api_sync() {
      if (running) { again = true; return running; }
      running = runOnce().then(function (s) { running = null; if (again) { again = false; return api_sync(); } return s; }, function (e) { running = null; throw e; });
      return running;
    }

    var self = {
      state: snapshot,
      /* called after sign-in. marker = which account this device's data belongs to */
      async setUser(userId, opts) {
        opts = opts || {}; var marker = await meta('user', null);
        if (userId && marker && marker !== userId) {
          if (opts.adoptExisting === undefined) return { needsDecision: true, previousUser: marker };
          if (!opts.adoptExisting) { await self.wipeLocal(); }
          else { await db.clear('items'); await db.clear('outbox'); await db.clear('conflicts'); await setMeta('cursor', 0); }
        }
        st.user = userId || null; await setMeta('user', userId || null); paused = false; await counts(); if (!userId) setStatus('signed_out'); else idle();
        return { ok: true };
      },
      async signOut(o) { o = o || {}; if (o.removeLocal) await self.wipeLocal(); st.user = null; paused = true; if (retryTimer) { clearT(retryTimer); retryTimer = null; } setStatus('signed_out'); },
      async wipeLocal() { for (var s in { items: 1, outbox: 1, conflicts: 1 }) await db.clear(s); await db.del('meta', 'cursor'); await db.del('meta', 'user'); if (local.clear) local.clear(); await counts(); },
      sync: api_sync, capture: async function () { await capture(); await counts(); idle(); return snapshot(); },
      async conflicts() { return db.all('conflicts'); },
      async resolve(id, resolution) {
        var r = await api.post('/sync/conflicts/' + encodeURIComponent(id) + '/resolve', { resolution: resolution });
        if (r.status !== 200) return { ok: false, status: r.status, error: r.body && r.body.error };
        if (r.body.item) { var it = r.body.item; await db.put('items', { key: keyOf(it.kind, it.id), kind: it.kind, id: it.id, version: it.version, data: it.data, deleted: !!it.deleted }); local.apply(it.kind, it.id, it.deleted ? null : it.data); }
        await db.del('conflicts', id); await refreshConflicts(); await counts(); idle(); return { ok: true };
      },
      async saveEntitlementSnapshot(s) { await setMeta('entitlement', { planId: s.plan.id, planName: s.plan.name, status: s.status, enforced: s.enforced, confirmedAt: now() }); },
      async entitlementSnapshot() { return meta('entitlement', null); },
      pause: function () { paused = true; }, resume: function () { paused = false; },
      keyOf: keyOf
    };
    counts().then(idle);
    return self;
  }
  return { createEngine: createEngine, same: same };
});

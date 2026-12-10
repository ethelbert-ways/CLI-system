/* Tests the CLIENT sync engine (js/sync.js + js/idb.js) against the REAL server code, with a controllable network and two simulated devices. */
const { assert, test, run } = require('./helpers');
const { makeCtx, call, signup } = require('./ctx');
const { createEngine } = require('../js/sync.js');
const idb = require('../js/idb.js');

function device(ctx, cookie, label) {
  const d = { net: true, calls: [], failNext: 0, loseResponse: 0, store: {}, label };
  d.api = {
    async get(p) { return d.req('GET', p); }, async post(p, b) { return d.req('POST', p, b); }
  };
  d.req = async (m, p, b) => {
    d.calls.push(m + ' ' + p); if (!d.net) throw new Error('offline');
    if (d.failNext > 0) { d.failNext--; throw new Error('network down'); }
    const [path, qs] = p.split('?'); const res = await call(ctx, m, path, b, { cookie: d.cookie || cookie, query: undefined, ip: '10.1.1.1' }).then(async (r) => r);
    if (m === 'GET' && qs) { const r2 = await call(ctx, 'GET', p, undefined, { cookie: d.cookie || cookie }); if (d.loseResponse > 0 && m === 'POST') {} return { status: r2.status, body: r2.body }; }
    if (d.loseResponse > 0 && m === 'POST' && /\/sync$/.test(path)) { d.loseResponse--; throw new Error('response lost'); }
    return { status: res.status, body: res.body };
  };
  d.local = {
    readAll() { const o = {}; Object.keys(d.store).forEach((k) => { const [kind, id] = k.split('|'); o[k] = { kind, id, data: d.store[k] }; }); return o; },
    apply(kind, id, data) { if (data === null) delete d.store[kind + '|' + id]; else d.store[kind + '|' + id] = data; },
    clear() { d.store = {}; }
  };
  d.db = idb.memory();
  d.engine = createEngine({ db: d.db, api: d.api, local: d.local, online: () => d.net, now: () => ctx.clock.ms, timers: { set: () => 0, clear: () => {} } });
  return d;
}
async function setup(email) {
  const ctx = makeCtx(); const u = await signup(ctx, email || 'cs@example.test'); const web = device(ctx, u.cookie, 'web');
  const phoneCookie = (await call(ctx, 'POST', '/auth/login', { email: email || 'cs@example.test', password: 'correct horse battery', deviceLabel: 'Pixel', platform: 'android' })).cookie; const phone = device(ctx, phoneCookie, 'phone');
  await web.engine.setUser(u.userId); await phone.engine.setUser(u.userId); return { ctx, u, web, phone };
}
const note = (t, at = 1) => ({ t, at });

test('offline: local changes are queued on the device, no network call is made, status says offline', async () => {
  const { web } = await setup(); web.net = false; web.store['notes|t1'] = note('written offline'); web.store['progress|t1'] = { s: 'done', at: 1 };
  const s = await web.engine.sync(); assert.equal(s.status, 'offline'); assert.equal(s.pending, 2); assert.equal(web.calls.length, 0);
  assert.equal((await web.db.all('outbox')).length, 2); assert.equal(web.store['notes|t1'].t, 'written offline', 'local data untouched');
});
test('reconnect: queued changes are sent, the queue empties, status returns to idle', async () => {
  const { web, phone } = await setup(); web.net = false; web.store['notes|t1'] = note('hello'); await web.engine.sync(); web.net = true;
  const s = await web.engine.sync(); assert.equal(s.status, 'idle'); assert.equal(s.pending, 0); assert.ok(s.lastSyncAt);
  await phone.engine.sync(); assert.equal(phone.store['notes|t1'].t, 'hello', 'the Android device receives the web device\'s note (same account)');
});
test('edits flow both ways and keep versions in step', async () => {
  const { web, phone } = await setup(); web.store['notes|a'] = note('v1'); await web.engine.sync(); await phone.engine.sync();
  phone.store['notes|a'] = note('v2 from phone', 2); await phone.engine.sync(); await web.engine.sync(); assert.equal(web.store['notes|a'].t, 'v2 from phone');
  web.store['notes|a'] = note('v3 from web', 3); const s = await web.engine.sync(); assert.equal(s.status, 'idle'); assert.equal((await web.db.get('items', 'notes|a')).version, 3);
});
test('deleting syncs as a delete (tombstone) to the other device', async () => {
  const { web, phone } = await setup(); web.store['bookmarks|t1'] = { at: 1 }; await web.engine.sync(); await phone.engine.sync(); assert.ok(phone.store['bookmarks|t1']);
  delete web.store['bookmarks|t1']; await web.engine.sync(); await phone.engine.sync(); assert.equal(phone.store['bookmarks|t1'], undefined);
});
test('CONFLICT: both devices edit the same note offline; the second to sync never overwrites the first; its text is kept for the learner to choose', async () => {
  const { web, phone, ctx } = await setup(); web.store['notes|t1'] = note('original'); await web.engine.sync(); await phone.engine.sync();
  web.net = false; phone.net = false; web.store['notes|t1'] = note('laptop edit', 5); phone.store['notes|t1'] = note('phone edit', 6); await web.engine.sync(); await phone.engine.sync();
  web.net = true; await web.engine.sync();                                   // laptop reconnects first
  phone.net = true; const s = await phone.engine.sync();
  assert.equal(s.status, 'conflicts'); assert.equal(s.conflicts, 1); assert.equal(phone.store['notes|t1'].t, 'laptop edit', 'device shows the server copy, not the stale one');
  const c = (await phone.engine.conflicts())[0]; assert.equal(c.clientData.t, 'phone edit', 'the phone\'s text is preserved'); assert.equal(c.serverData.t, 'laptop edit');
  const ws = await web.engine.sync(); assert.equal(ws.status, 'conflicts', 'conflicts belong to the account, so every signed-in device can see and resolve them'); assert.equal(web.store['notes|t1'].t, 'laptop edit');
  const r = await phone.engine.resolve(c.id, 'use_local'); assert.equal(r.ok, true); assert.equal(phone.store['notes|t1'].t, 'phone edit'); assert.equal((await phone.engine.sync()).status, 'idle');
  assert.equal((await web.engine.sync()).status, 'idle'); assert.equal(web.store['notes|t1'].t, 'phone edit', 'chosen text reaches the other device');
});
test('CONFLICT: choosing "keep server" discards the local copy and clears the conflict', async () => {
  const { web, phone } = await setup(); web.store['notes|k'] = note('base'); await web.engine.sync(); await phone.engine.sync();
  web.store['notes|k'] = note('web', 3); await web.engine.sync(); phone.store['notes|k'] = note('phone', 4); await phone.engine.sync();
  const c = (await phone.engine.conflicts())[0]; await phone.engine.resolve(c.id, 'keep_server'); const s = await phone.engine.sync(); assert.equal(s.conflicts, 0); assert.equal(s.status, 'idle'); assert.equal(phone.store['notes|k'].t, 'web');
});
test('transient network failure: changes stay queued, status is error, the next attempt succeeds', async () => {
  const { web } = await setup(); web.store['notes|n'] = note('keep me'); web.failNext = 1; const s1 = await web.engine.sync();
  assert.equal(s1.status, 'error'); assert.equal(s1.pending, 1); assert.match(s1.error, /saved on this device/); const s2 = await web.engine.sync(); assert.equal(s2.status, 'idle'); assert.equal(s2.pending, 0);
});
test('lost response: the server applied the change but the device never heard; the retry is a harmless no-op (no false conflict)', async () => {
  const { web, ctx, u } = await setup(); web.store['notes|n'] = note('once'); web.loseResponse = 1; const s1 = await web.engine.sync(); assert.equal(s1.status, 'error'); assert.equal(s1.pending, 1);
  assert.equal((await ctx.store.pullSyncItems(u.userId, 0, 10)).length, 1, 'server did apply it'); const s2 = await web.engine.sync(); assert.equal(s2.status, 'idle'); assert.equal(s2.conflicts, 0);
  assert.equal((await ctx.store.getSyncItem(u.userId, 'notes', 'n')).version, 1, 'applied exactly once');
});
test('a change queued, edited again before syncing, sends only the latest text once', async () => {
  const { web, ctx, u } = await setup(); web.net = false; web.store['notes|n'] = note('draft 1'); await web.engine.sync(); web.store['notes|n'] = note('draft 2'); await web.engine.sync(); assert.equal((await web.db.all('outbox')).length, 1);
  web.net = true; await web.engine.sync(); const it = await ctx.store.getSyncItem(u.userId, 'notes', 'n'); assert.equal(it.data.t, 'draft 2'); assert.equal(it.version, 1);
});
test('a change reverted before syncing is dropped from the queue', async () => {
  const { web } = await setup(); web.store['notes|n'] = note('x'); await web.engine.sync(); web.net = false; web.store['notes|n'] = note('y'); await web.engine.sync(); assert.equal((await web.db.all('outbox')).length, 1);
  web.store['notes|n'] = note('x'); const s = await web.engine.sync(); assert.equal(s.pending, 0);
});
test('session expired: status says so, nothing is lost, queue kept', async () => {
  const { web } = await setup(); web.store['notes|n'] = note('x'); web.cookie = 'cli_session=garbage'; const s = await web.engine.sync(); assert.equal(s.status, 'session_expired'); assert.equal(s.pending, 1); assert.equal(web.store['notes|n'].t, 'x');
});
test('signed out: engine does nothing and makes no calls', async () => {
  const ctx = makeCtx(); const d = device(ctx, ''); d.store['notes|n'] = note('x'); const s = await d.engine.sync(); assert.equal(s.status, 'signed_out'); assert.equal(d.calls.length, 0);
});
test('first sign-in merges data that already existed on the device (anonymous local use) into the account', async () => {
  const ctx = makeCtx(); const u = await signup(ctx, 'first@example.test'); const d = device(ctx, u.cookie); d.store['progress|t9'] = { s: 'done', at: 3 }; d.store['notes|t9'] = note('studied offline before signing up');
  assert.deepEqual(await d.engine.setUser(u.userId), { ok: true }); const s = await d.engine.sync(); assert.equal(s.status, 'idle'); assert.equal((await ctx.store.pullSyncItems(u.userId, 0, 10)).length, 2);
});
test('first sync with differing data for the same item: neither side is silently overwritten (conflict recorded)', async () => {
  const { ctx, u, web } = await setup(); await ctx.store.putSyncItem({ userId: u.userId, kind: 'notes', itemId: 'dup', expectedVersion: 0, data: note('server text') });
  const d2cookie = (await call(ctx, 'POST', '/auth/login', { email: 'cs@example.test', password: 'correct horse battery', deviceLabel: 'New' })).cookie; const d2 = device(ctx, d2cookie); d2.store['notes|dup'] = note('local text from before sign-in');
  await d2.engine.setUser(u.userId); const s = await d2.engine.sync(); assert.equal(s.status, 'conflicts'); const c = (await d2.engine.conflicts())[0]; assert.equal(c.clientData.t, 'local text from before sign-in'); assert.equal(c.serverData.t, 'server text');
});
test('shared-device safety: signing in as a DIFFERENT account asks what to do with the previous learner\'s data; declining wipes it', async () => {
  const ctx = makeCtx(); const a = await signup(ctx, 'ua@example.test'), b = await signup(ctx, 'ub@example.test'); const d = device(ctx, a.cookie); d.store['notes|private'] = note('A\'s private note');
  await d.engine.setUser(a.userId); await d.engine.sync();
  d.cookie = b.cookie; const r = await d.engine.setUser(b.userId); assert.equal(r.needsDecision, true);
  await d.engine.setUser(b.userId, { adoptExisting: false }); assert.deepEqual(Object.keys(d.store), [], 'A\'s data removed from the device'); await d.engine.sync();
  assert.equal((await ctx.store.pullSyncItems(b.userId, 0, 10)).length, 0, 'A\'s note never reached B\'s account');
});
test('sign out can remove study data from the device; or keep it', async () => {
  const { web } = await setup(); web.store['notes|n'] = note('x'); await web.engine.sync(); await web.engine.signOut({ removeLocal: false }); assert.equal(web.engine.state().status, 'signed_out'); assert.ok(web.store['notes|n']);
  await web.engine.wipeLocal(); assert.deepEqual(web.store, {}); assert.equal((await web.db.all('outbox')).length, 0);
});
test('invalid items are rejected by the server, recorded, and do not block the rest of the queue', async () => {
  const { web, ctx, u } = await setup(); web.store['notes|' + 'x'.repeat(200)] = note('bad id'); web.store['notes|ok'] = note('good'); const s = await web.engine.sync();
  assert.equal(s.status, 'idle'); assert.equal(s.rejected.length, 1); assert.equal((await ctx.store.pullSyncItems(u.userId, 0, 10)).length, 1);
});
test('entitlement snapshot is kept on the device with the time it was last confirmed (used while offline)', async () => {
  const { web } = await setup(); await web.engine.saveEntitlementSnapshot({ plan: { id: 'pro', name: 'Pro' }, status: 'active', enforced: false }); const e = await web.engine.entitlementSnapshot(); assert.equal(e.planId, 'pro'); assert.ok(e.confirmedAt);
});
test('local database: memory fallback reports it is not persistent; real IndexedDB wrapper is used when available', async () => {
  assert.equal(idb.memory().persistent, false); assert.equal((await idb.open('x', null)).kind, 'memory');
});
run('client sync engine vs real server');

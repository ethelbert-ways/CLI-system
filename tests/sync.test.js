const { assert, test, run } = require('./helpers');
const { makeCtx, call, signup } = require('./ctx');
const sync = require('../lib/sync');

const push = (ctx, cookie, changes) => call(ctx, 'POST', '/sync', { changes }, { cookie });
const pull = (ctx, cookie, since = 0) => call(ctx, 'GET', '/sync?since=' + since, undefined, { cookie });
const login2 = async (ctx, email, label, platform) => (await call(ctx, 'POST', '/auth/login', { email, password: 'correct horse battery', deviceLabel: label, platform })).cookie;
const note = (id, text, base = 0, extra) => Object.assign({ kind: 'notes', id, baseVersion: base, data: { text } }, extra);

test('push creates items at version 1; a second device pulls them (same account on web and Android)', async () => {
  const ctx = makeCtx(); const web = await signup(ctx, 's@example.test', { label: 'Laptop' }); const phone = await login2(ctx, 's@example.test', 'Pixel', 'android');
  const r = await push(ctx, web.cookie, [note('t1', 'hello'), { kind: 'bookmarks', id: 'b1', baseVersion: 0, data: { topic: 't1' } }, { kind: 'progress', id: 'p1', baseVersion: 0, data: { status: 'done' } }]);
  assert.deepEqual(r.body.results.map((x) => x.status), ['applied', 'applied', 'applied']); assert.equal(r.body.results[0].item.version, 1);
  const p = await pull(ctx, phone); assert.equal(p.body.items.length, 3); assert.equal(p.body.items.find((i) => i.kind === 'notes').data.text, 'hello'); assert.equal(p.body.more, false);
  assert.equal((await pull(ctx, phone, p.body.cursor)).body.items.length, 0, 'cursor: nothing new');
});
test('updates against the current version are applied and bump the version; cursor returns only changes', async () => {
  const ctx = makeCtx(); const u = await signup(ctx, 'u@example.test'); const c0 = (await pull(ctx, u.cookie)).body.cursor;
  await push(ctx, u.cookie, [note('t1', 'v1')]); const p1 = await pull(ctx, u.cookie, c0); const r = await push(ctx, u.cookie, [note('t1', 'v2', 1)]);
  assert.equal(r.body.results[0].status, 'applied'); assert.equal(r.body.results[0].item.version, 2); const p2 = await pull(ctx, u.cookie, p1.body.cursor); assert.equal(p2.body.items.length, 1); assert.equal(p2.body.items[0].data.text, 'v2');
});
test('CONFLICT: a stale edit never overwrites newer server data; it is recorded with both copies', async () => {
  const ctx = makeCtx(); const web = await signup(ctx, 'c@example.test'); const phone = await login2(ctx, 'c@example.test', 'Pixel', 'android');
  await push(ctx, web.cookie, [note('t1', 'original')]); await pull(ctx, phone);                       // both devices at v1
  await push(ctx, web.cookie, [note('t1', 'edited on laptop', 1)]);                                    // server now v2
  const r = await push(ctx, phone, [note('t1', 'edited offline on phone', 1)]);                         // phone still thinks v1
  assert.equal(r.body.results[0].status, 'conflict'); assert.equal(r.body.results[0].item.data.text, 'edited on laptop', 'server copy returned'); assert.equal(r.body.results[0].item.version, 2);
  const stored = (await pull(ctx, web.cookie)).body.items.find((i) => i.id === 't1'); assert.equal(stored.data.text, 'edited on laptop'); assert.equal(stored.version, 2, 'server data untouched');
  const list = (await call(ctx, 'GET', '/sync/conflicts', undefined, { cookie: phone })).body.conflicts; assert.equal(list.length, 1); assert.equal(list[0].serverData.text, 'edited on laptop'); assert.equal(list[0].clientData.text, 'edited offline on phone');
  assert.equal((await pull(ctx, phone)).body.openConflicts, 1);
});
test('conflict resolution: keep_server discards the local copy; use_local applies it on top of the CURRENT version', async () => {
  const ctx = makeCtx(); const u = await signup(ctx, 'r@example.test'); await push(ctx, u.cookie, [note('a', 'A1'), note('b', 'B1')]); await push(ctx, u.cookie, [note('a', 'A2', 1), note('b', 'B2', 1)]);
  const r = await push(ctx, u.cookie, [note('a', 'A-stale', 1), note('b', 'B-stale', 1)]); const [ca, cb] = r.body.results.map((x) => x.conflictId);
  const k = await call(ctx, 'POST', `/sync/conflicts/${ca}/resolve`, { resolution: 'keep_server' }, { cookie: u.cookie }); assert.equal(k.body.item.data.text, 'A2');
  const l = await call(ctx, 'POST', `/sync/conflicts/${cb}/resolve`, { resolution: 'use_local' }, { cookie: u.cookie }); assert.equal(l.body.item.data.text, 'B-stale'); assert.equal(l.body.item.version, 3);
  assert.equal((await call(ctx, 'GET', '/sync/conflicts', undefined, { cookie: u.cookie })).body.conflicts.length, 0);
  assert.equal((await call(ctx, 'POST', `/sync/conflicts/${ca}/resolve`, { resolution: 'keep_server' }, { cookie: u.cookie })).status, 404, 'already resolved');
  assert.equal((await call(ctx, 'POST', `/sync/conflicts/${ca}/resolve`, { resolution: 'nonsense' }, { cookie: u.cookie })).status, 400);
});
test('conflict resolution cannot be used on another learner\'s conflict', async () => {
  const ctx = makeCtx(); const a = await signup(ctx, 'ca@example.test'), b = await signup(ctx, 'cb@example.test'); await push(ctx, a.cookie, [note('a', 'A1')]); await push(ctx, a.cookie, [note('a', 'A2', 1)]);
  const id = (await push(ctx, a.cookie, [note('a', 'stale', 1)])).body.results[0].conflictId; assert.equal((await call(ctx, 'POST', `/sync/conflicts/${id}/resolve`, { resolution: 'use_local' }, { cookie: b.cookie })).status, 404);
});
test('retry safety: re-sending the same push (lost response) is a no-op, not a conflict', async () => {
  const ctx = makeCtx(); const u = await signup(ctx, 'rt@example.test'); const ch = [note('t1', 'once', 0, { opId: 'op-1' })];
  const a = await push(ctx, u.cookie, ch), b = await push(ctx, u.cookie, ch); assert.equal(a.body.results[0].status, 'applied'); assert.equal(b.body.results[0].status, 'noop'); assert.equal(b.body.results[0].item.version, 1);
  const noOpId = [note('t2', 'same', 0)]; await push(ctx, u.cookie, noOpId); assert.equal((await push(ctx, u.cookie, noOpId)).body.results[0].status, 'noop', 'identical data, no opId');
  assert.equal((await ctx.store.listConflicts(u.userId)).length, 0);
});
test('two devices making the SAME change do not conflict', async () => {
  const ctx = makeCtx(); const web = await signup(ctx, 'same@example.test'); const phone = await login2(ctx, 'same@example.test', 'Pixel', 'android');
  await push(ctx, web.cookie, [{ kind: 'progress', id: 'p', baseVersion: 0, data: { status: 'done' } }]); const r = await push(ctx, phone, [{ kind: 'progress', id: 'p', baseVersion: 0, data: { status: 'done' } }]); assert.equal(r.body.results[0].status, 'noop');
});
test('deletes are tombstones that sync; a stale edit of a deleted item conflicts; a stale delete of an edited item conflicts', async () => {
  const ctx = makeCtx(); const u = await signup(ctx, 'dl@example.test'); await push(ctx, u.cookie, [note('x', 'keep me')]);
  const d = await push(ctx, u.cookie, [{ kind: 'notes', id: 'x', baseVersion: 1, deleted: true }]); assert.equal(d.body.results[0].item.deleted, true);
  const p = await pull(ctx, u.cookie); assert.equal(p.body.items[0].deleted, true); assert.equal(p.body.items[0].data, null);
  assert.equal((await push(ctx, u.cookie, [note('x', 'stale edit', 1)])).body.results[0].status, 'conflict');
  await push(ctx, u.cookie, [note('y', 'y1')]); await push(ctx, u.cookie, [note('y', 'y2', 1)]); assert.equal((await push(ctx, u.cookie, [{ kind: 'notes', id: 'y', baseVersion: 1, deleted: true }])).body.results[0].status, 'conflict');
  assert.equal((await pull(ctx, u.cookie)).body.items.find((i) => i.id === 'y').data.text, 'y2');
});
test('offline recovery: a device that queued many changes while offline syncs them in one push, in order, and then converges', async () => {
  const ctx = makeCtx(); const web = await signup(ctx, 'off@example.test'); const phone = await login2(ctx, 'off@example.test', 'Pixel', 'android'); const queue = [];
  for (let i = 0; i < 25; i++) queue.push(note('n' + i, 'offline note ' + i, 0, { opId: 'q' + i })); queue.push(note('n0', 'offline note 0 edited', 1, { opId: 'q-edit' }));
  const r = await push(ctx, phone, queue); assert.equal(r.status, 200);
  const st = r.body.results.map((x) => x.status); assert.equal(st.filter((s) => s === 'applied').length, 26, 'queued creates and the follow-up edit (based on the version the create produces) all apply in order');
  assert.equal(r.body.results[25].item.version, 2);
  const p = await pull(ctx, web.cookie); assert.equal(p.body.items.length, 26 - 1); assert.equal(p.body.items.find((i) => i.id === 'n0').data.text, 'offline note 0 edited');
  assert.equal((await push(ctx, phone, queue)).body.results.every((x) => x.status === 'noop'), true, 'replaying the whole queue (e.g. the response was lost) is harmless');
});
test('offline recovery: client re-bases an edit on the version it got back and then succeeds', async () => {
  const ctx = makeCtx(); const u = await signup(ctx, 'rb@example.test'); const r1 = await push(ctx, u.cookie, [note('n', 'v1')]); const v = r1.body.results[0].item.version;
  const r2 = await push(ctx, u.cookie, [note('n', 'v2', v)]); assert.equal(r2.body.results[0].status, 'applied'); assert.equal(r2.body.results[0].item.version, 2);
});
test('validation: unknown kind, bad id, bad base version, missing data, oversize, too many changes are rejected per item or per request', async () => {
  const ctx = makeCtx(); const u = await signup(ctx, 'v@example.test');
  const r = await push(ctx, u.cookie, [{ kind: 'weird', id: 'a', baseVersion: 0, data: {} }, { kind: 'notes', id: 'bad id!', baseVersion: 0, data: {} }, { kind: 'notes', id: 'ok', baseVersion: -1, data: {} }, { kind: 'notes', id: 'ok', baseVersion: 0 }, { kind: 'notes', id: 'ok', baseVersion: 0, data: 'string' }, { kind: 'notes', id: 'big', baseVersion: 0, data: { t: 'x'.repeat(70000) } }, null]);
  assert.ok(r.body.results.every((x) => x.status === 'rejected'), JSON.stringify(r.body.results.map((x) => x.status)));
  assert.equal((await call(ctx, 'POST', '/sync', { changes: 'nope' }, { cookie: u.cookie })).status, 400);
  assert.equal((await call(ctx, 'POST', '/sync', { changes: Array.from({ length: 201 }, (_, i) => note('i' + i, 'x')) }, { cookie: u.cookie })).status, 413);
  assert.equal((await pull(ctx, u.cookie)).body.items.length, 0, 'nothing from rejected changes was stored');
});
test('storage quota is enforced per learner', async () => {
  const ctx = makeCtx({ limits: { quotaBytes: 300 } }); const u = await signup(ctx, 'q@example.test');
  assert.equal((await push(ctx, u.cookie, [note('a', 'x'.repeat(100))])).body.results[0].status, 'applied'); const r = await push(ctx, u.cookie, [note('b', 'y'.repeat(300))]); assert.equal(r.body.results[0].reason, 'quota_exceeded');
});
test('isolation: learners never see each other\'s items, even with the same item ids', async () => {
  const ctx = makeCtx(); const a = await signup(ctx, 'ia@example.test'), b = await signup(ctx, 'ib@example.test');
  await push(ctx, a.cookie, [note('same', 'A private')]); await push(ctx, b.cookie, [note('same', 'B private')]);
  assert.equal((await pull(ctx, a.cookie)).body.items[0].data.text, 'A private'); assert.equal((await pull(ctx, b.cookie)).body.items[0].data.text, 'B private');
});
test('pagination: large pulls are paged by cursor with a "more" flag and lose nothing', async () => {
  const ctx = makeCtx(); const u = await signup(ctx, 'pg@example.test'); for (let i = 0; i < 5; i++) await push(ctx, u.cookie, Array.from({ length: 100 }, (_, j) => note(`n${i}-${j}`, 'x')));
  let cur = 0, got = 0, pages = 0; for (;;) { const r = (await call(ctx, 'GET', `/sync?since=${cur}&limit=200`, undefined, { cookie: u.cookie })).body; got += r.items.length; cur = r.cursor; pages++; if (!r.more) break; }
  assert.equal(got, 500); assert.equal(pages, 3);
});
test('revoked device can no longer sync', async () => {
  const ctx = makeCtx(); const web = await signup(ctx, 'rv@example.test'); const phone = await login2(ctx, 'rv@example.test', 'Pixel', 'android');
  const dev = (await call(ctx, 'GET', '/devices', undefined, { cookie: web.cookie })).body.devices.find((d) => d.platform === 'android'); await call(ctx, 'DELETE', '/devices/' + dev.id, undefined, { cookie: web.cookie });
  assert.equal((await pull(ctx, phone)).status, 401); assert.equal((await push(ctx, phone, [note('a', 'x')])).status, 401);
});
test('sync library exposes the documented limits and kinds', () => { assert.equal(sync.LIMITS.maxChanges, 200); assert.deepEqual(sync.KINDS, ['progress', 'bookmarks', 'notes', 'tasks', 'reminders', 'settings']); });
run('sync+conflicts');

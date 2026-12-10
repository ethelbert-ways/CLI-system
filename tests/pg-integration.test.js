/* End-to-end through the real API handler using the REAL PostgreSQL store on a disposable database. */
const { assert, test, skipTest, run } = require('./helpers');
const { startDisposablePg } = require('./pgtest');
const { createPostgresStore } = require('../lib/store/postgres');
const { makeCtx, call, signupVerified, subEvent, txnEvent, adjEvent, deliver, at, PRICE } = require('./ctx');
const biz = require('../js/data/business.js').business;
const ACCEPT = { terms: true, refund: true, termsVersion: biz.versions.terms, refundVersion: biz.versions.refund };

(async () => {
  const pg = await startDisposablePg();
  if (pg.skip) skipTest('API + billing + sync on real PostgreSQL', pg.skip);
  else {
    process.on('exit', () => pg.stop()); pg.migrate();
    const clock = { ms: Date.parse('2026-12-09T10:00:00.000Z') };
    const ctx = makeCtx({ clock, store: createPostgresStore(pg.executor(), { clock: () => new Date(clock.ms) }) });
    let A, B;
    test('postgres: signup, verify, login, devices, consents', async () => {
      A = await signupVerified(ctx, 'pgA@example.test'); B = await signupVerified(ctx, 'pgB@example.test');
      assert.equal((await call(ctx, 'GET', '/auth/me', undefined, { cookie: A.cookie })).body.user.emailVerified, true);
      const l = await call(ctx, 'POST', '/auth/login', { email: 'pgA@example.test', password: 'correct horse battery', deviceLabel: 'Pixel', platform: 'android' }); assert.equal(l.status, 200);
      assert.equal((await call(ctx, 'GET', '/devices', undefined, { cookie: A.cookie })).body.devices.length, 2);
      assert.equal((await call(ctx, 'GET', '/consents', undefined, { cookie: A.cookie })).body.consents.length, 2);
      assert.equal((await call(ctx, 'POST', '/auth/login', { email: 'pgA@example.test', password: 'bad password!!' })).status, 401);
    });
    test('postgres: sync create/update/conflict/resolve/tombstone across two devices of one account', async () => {
      const phone = (await call(ctx, 'POST', '/auth/login', { email: 'pgA@example.test', password: 'correct horse battery', deviceLabel: 'Phone2', platform: 'android' })).cookie;
      const n = (t, b, x) => Object.assign({ kind: 'notes', id: 'n1', baseVersion: b, data: { text: t } }, x);
      const push = (cookie, ch) => call(ctx, 'POST', '/sync', { changes: ch }, { cookie });
      assert.equal((await push(A.cookie, [n('v1', 0, { opId: 'o1' })])).body.results[0].status, 'applied'); assert.equal((await push(A.cookie, [n('v1', 0, { opId: 'o1' })])).body.results[0].status, 'noop');
      assert.equal((await push(A.cookie, [n('v2', 1)])).body.results[0].item.version, 2);
      const c = await push(phone, [n('stale', 1)]); assert.equal(c.body.results[0].status, 'conflict'); assert.equal((await call(ctx, 'GET', '/sync?since=0', undefined, { cookie: phone })).body.items[0].data.text, 'v2');
      const r = await call(ctx, 'POST', `/sync/conflicts/${c.body.results[0].conflictId}/resolve`, { resolution: 'use_local' }, { cookie: phone }); assert.equal(r.body.item.data.text, 'stale'); assert.equal(r.body.item.version, 3);
      assert.equal((await push(A.cookie, [{ kind: 'notes', id: 'n1', baseVersion: 3, deleted: true }])).body.results[0].item.deleted, true);
      assert.equal((await call(ctx, 'GET', '/sync?since=0', undefined, { cookie: B.cookie })).body.items.length, 0, 'other learner sees nothing');
    });
    test('postgres: checkout records consent; webhooks provision, upgrade, dedupe, out-of-order, refund revoke; portal link', async () => {
      const ck = await call(ctx, 'POST', '/billing/checkout', { planId: 'pro', interval: 'month', accept: ACCEPT }, { cookie: A.cookie }); assert.equal(ck.status, 200);
      assert.equal((await call(ctx, 'GET', '/billing/status', undefined, { cookie: A.cookie })).body.plan.id, 'free');
      const created = subEvent('subscription.created', { at: at(ctx, 0), userId: A.userId, eventId: 'pg_e1' }); assert.equal((await deliver(ctx, created)).body.outcome, 'processed'); assert.equal((await deliver(ctx, created)).body.duplicate, true);
      assert.equal((await call(ctx, 'GET', '/billing/status', undefined, { cookie: A.cookie })).body.plan.id, 'pro');
      await deliver(ctx, subEvent('subscription.updated', { at: at(ctx, 5), price: PRICE.premium.year, interval: 'year', eventId: 'pg_e3' }));
      assert.equal((await deliver(ctx, subEvent('subscription.updated', { at: at(ctx, 2), status: 'past_due', eventId: 'pg_e2' }))).body.outcome, 'stale');
      const s = (await call(ctx, 'GET', '/billing/status', undefined, { cookie: A.cookie })).body; assert.equal(s.plan.id, 'premium'); assert.equal(s.subscription.interval, 'year');
      await deliver(ctx, txnEvent('transaction.completed', { at: at(ctx, 6), txn: 'pg_t1', total: '9900' })); assert.equal((await ctx.store.getTransaction('paddle', 'pg_t1')).totalMinor, 9900);
      const portal = await call(ctx, 'POST', '/billing/portal', {}, { cookie: A.cookie }); assert.equal(portal.status, 200); assert.match(ctx.calls[ctx.calls.length - 1].url, /ctm_1\/portal-sessions/);
      assert.equal((await call(ctx, 'POST', '/billing/portal', {}, { cookie: B.cookie })).status, 404);
      await deliver(ctx, adjEvent('adjustment.created', { at: at(ctx, 8), adj: 'pg_a1', txn: 'pg_t1', type: 'full', status: 'approved' })); assert.equal((await call(ctx, 'GET', '/billing/status', undefined, { cookie: A.cookie })).body.plan.id, 'free');
      const ev = await ctx.store.getWebhookEvent('paddle', 'pg_e1'); assert.equal(ev.attempts, 2); assert.equal(ev.outcome, 'processed');
    });
    test('postgres: export, deletion keeps billing rows unlinked and removes learner data', async () => {
      const ex = await call(ctx, 'GET', '/account/export', undefined, { cookie: A.cookie }); assert.ok(ex.body.subscriptions.length >= 1); assert.ok(!JSON.stringify(ex.body).includes('scrypt$'));
      const d = await call(ctx, 'POST', '/account/delete', { password: 'correct horse battery', confirm: 'DELETE', acknowledgeActiveSubscription: true }, { cookie: A.cookie }); assert.equal(d.status, 200);
      assert.equal(await ctx.store.getUser(A.userId), null); assert.equal((await ctx.store.getSubscription('paddle', 'sub_1')).userId, null); assert.equal((await ctx.store.pullSyncItems(A.userId, 0, 10)).length, 0);
      assert.equal(pg.sql("select count(*) from sessions where user_id='" + A.userId + "'"), '0');
      assert.ok(Number(pg.sql("select count(*) from webhook_events")) >= 4); assert.ok(Number(pg.sql("select count(*) from consents where user_id is null")) >= 2);
    });
    test('postgres: no secrets, passwords or card data anywhere in the database', async () => {
      const dump = pg.sql("select string_agg(t::text, ' ') from (select * from users union all select null,null,null,null,null,null,null where false) t") + pg.sql("select coalesce(string_agg(detail,' '),'') from webhook_events") + pg.sql("select coalesce(string_agg(meta::text,' '),'') from audit_events");
      for (const bad of ['pdl_sdbx', 'pdl_ntfset', 'correct horse', 'TEMP', 'portal.paddle.com']) assert.ok(!dump.includes(bad), 'found ' + bad);
    });
  }
  const out = await run('postgres integration (API on real PostgreSQL)'); process.exit(out.fail ? 1 : 0);
})();

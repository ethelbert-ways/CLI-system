const { assert, test, skipTest, run } = require('./helpers');
const { createMemoryStore } = require('../lib/store/memory');
const { createPostgresStore } = require('../lib/store/postgres');
const { startDisposablePg } = require('./pgtest');
const fs = require('node:fs'), path = require('node:path');

let clockMs = Date.parse('2026-12-09T10:00:00.000Z');
const clock = () => new Date(clockMs);
const advance = (ms) => { clockMs += ms; };

function contract(label, mk) {
  const T = (n, fn) => test(label + ': ' + n, async () => { const s = await mk(); await fn(s); });
  const user = async (s, n = 'a') => s.createUser({ id: 'u_' + n, email: n + '@example.test', emailNorm: n + '@example.test', passwordHash: 'scrypt$x' });

  T('users: create, fetch, unique email, update', async (s) => {
    const u = await user(s); assert.equal(u.emailVerifiedAt, null);
    assert.equal((await s.getUserByEmail('a@example.test')).id, 'u_a');
    await assert.rejects(() => user(s), (e) => e.code === 'email_taken' && e.status === 409);
    const v = await s.updateUser('u_a', { emailVerifiedAt: new Date(clockMs).toISOString(), passwordHash: 'scrypt$y' });
    assert.ok(v.emailVerifiedAt); assert.equal(v.passwordHash, 'scrypt$y');
    assert.equal(await s.getUser('nope'), null);
  });
  T('devices and sessions: create, revoke device kills its sessions, revoke-all-except', async (s) => {
    await user(s); await s.createDevice({ id: 'd1', userId: 'u_a', label: 'Phone', platform: 'android' }); await s.createDevice({ id: 'd2', userId: 'u_a', label: 'Laptop' });
    const exp = new Date(clockMs + 86400000).toISOString();
    await s.createSession({ id: 's1', userId: 'u_a', deviceId: 'd1', expiresAt: exp }); await s.createSession({ id: 's2', userId: 'u_a', deviceId: 'd2', expiresAt: exp });
    assert.equal((await s.listDevices('u_a')).length, 2);
    assert.equal(await s.revokeDevice('u_other', 'd1'), false, 'cannot revoke another user\'s device');
    assert.equal(await s.revokeDevice('u_a', 'd1'), true);
    assert.ok((await s.getSession('s1')).revokedAt); assert.equal((await s.getSession('s2')).revokedAt, null);
    await s.createSession({ id: 's3', userId: 'u_a', deviceId: 'd2', expiresAt: exp });
    assert.equal(await s.revokeUserSessions('u_a', 's2'), 1); assert.equal((await s.getSession('s2')).revokedAt, null); assert.ok((await s.getSession('s3')).revokedAt);
  });
  T('tokens are one-time, kind-bound and expire', async (s) => {
    await user(s);
    await s.createToken({ hash: 'h1', userId: 'u_a', kind: 'reset_password', expiresAt: new Date(clockMs + 1000).toISOString() });
    assert.deepEqual(await s.peekToken('h1', 'reset_password'), { userId: 'u_a' }); assert.equal(await s.peekToken('h1', 'verify_email'), null);
    assert.equal(await s.consumeToken('h1', 'verify_email'), null, 'wrong kind');
    assert.deepEqual(await s.consumeToken('h1', 'reset_password'), { userId: 'u_a' });
    assert.equal(await s.consumeToken('h1', 'reset_password'), null, 'second use');
    await s.createToken({ hash: 'h2', userId: 'u_a', kind: 'verify_email', expiresAt: new Date(clockMs + 1000).toISOString() });
    advance(2000); assert.equal(await s.consumeToken('h2', 'verify_email'), null, 'expired');
    await s.createToken({ hash: 'h3', userId: 'u_a', kind: 'verify_email', expiresAt: new Date(clockMs + 100000).toISOString() });
    await s.invalidateTokens('u_a', 'verify_email'); assert.equal(await s.consumeToken('h3', 'verify_email'), null, 'invalidated');
  });
  T('rate limit counts within a window and resets after it', async (s) => {
    assert.equal(await s.hitRateLimit('k', 1000), 1); assert.equal(await s.hitRateLimit('k', 1000), 2); assert.equal(await s.hitRateLimit('other', 1000), 1);
    advance(1001); assert.equal(await s.hitRateLimit('k', 1000), 1);
  });
  T('consents: versioned, timestamped, latest wins; survive deletion unlinked', async (s) => {
    await user(s); await s.addConsent({ id: 'c1', userId: 'u_a', userRef: 'ref1', kind: 'terms', version: '1', context: 'checkout', at: new Date(clockMs) });
    advance(1000); await s.addConsent({ id: 'c2', userId: 'u_a', userRef: 'ref1', kind: 'terms', version: '2', context: 'checkout', at: new Date(clockMs) });
    const l = await s.latestConsent('u_a', 'terms'); assert.equal(l.version, '2'); assert.ok(l.at); assert.equal((await s.listConsents('u_a')).length, 2);
    assert.equal(await s.latestConsent('u_a', 'refund'), null);
    await s.deleteUser('u_a'); assert.equal(await s.countConsentsByRef('ref1'), 2, 'consent evidence kept without the user link');
  });
  const sub = (o) => Object.assign({ provider: 'paddle', providerSubscriptionId: 'sub_1', userId: null, providerCustomerId: 'ctm_1', environment: 'sandbox', planId: 'pro', interval: 'month', status: 'active',
    providerPriceId: 'pri_1', providerProductId: 'pro_1', currency: 'USD', currentPeriodStart: '2026-12-01T00:00:00Z', currentPeriodEnd: '2027-01-01T00:00:00Z', scheduledChange: null, canceledAt: null, lastEventId: 'evt_1', lastEventAt: '2026-12-01T00:00:00Z' }, o || {});
  T('subscriptions: newest occurred_at wins; stale event ignored; fields persisted', async (s) => {
    let r = await s.upsertSubscription(sub()); assert.equal(r.applied, true);
    r = await s.upsertSubscription(sub({ status: 'past_due', lastEventId: 'evt_3', lastEventAt: '2026-12-03T00:00:00Z' })); assert.equal(r.applied, true);
    r = await s.upsertSubscription(sub({ status: 'trialing', lastEventId: 'evt_2', lastEventAt: '2026-12-02T00:00:00Z' })); assert.equal(r.applied, false, 'older event');
    const got = await s.getSubscription('paddle', 'sub_1');
    assert.equal(got.status, 'past_due'); assert.equal(got.lastEventId, 'evt_3'); assert.equal(got.currency, 'USD'); assert.equal(got.providerPriceId, 'pri_1'); assert.equal(got.interval, 'month');
    assert.equal(got.currentPeriodEnd, '2027-01-01T00:00:00.000Z');
    await s.upsertSubscription(sub({ scheduledChange: { action: 'cancel', effectiveAt: '2027-01-01T00:00:00Z' }, lastEventId: 'evt_4', lastEventAt: '2026-12-04T00:00:00Z' }));
    assert.equal((await s.getSubscription('paddle', 'sub_1')).scheduledChange.action, 'cancel');
  });
  T('customer link back-fills unlinked subscriptions and transactions; does not steal an existing link', async (s) => {
    await user(s, 'a'); await user(s, 'b');
    await s.upsertSubscription(sub()); await s.upsertTransaction({ provider: 'paddle', providerTransactionId: 'txn_1', providerSubscriptionId: 'sub_1', providerCustomerId: 'ctm_1', environment: 'sandbox', status: 'completed', currency: 'USD', totalMinor: 500, providerPriceIds: ['pri_1'], lastEventId: 'e', lastEventAt: '2026-12-01T00:00:00Z' });
    assert.equal((await s.getSubscription('paddle', 'sub_1')).userId, null);
    await s.linkCustomer({ provider: 'paddle', customerId: 'ctm_1', userId: 'u_a', environment: 'sandbox' });
    assert.equal((await s.getSubscription('paddle', 'sub_1')).userId, 'u_a'); assert.equal((await s.getTransaction('paddle', 'txn_1')).userId, 'u_a');
    const again = await s.linkCustomer({ provider: 'paddle', customerId: 'ctm_1', userId: 'u_b', environment: 'sandbox' });
    assert.equal(again.userId, 'u_a', 'first link wins'); assert.equal(await s.getCustomerForUser('paddle', 'u_a', 'sandbox'), 'ctm_1'); assert.equal(await s.getCustomerForUser('paddle', 'u_a', 'live'), null);
  });
  T('transactions and adjustments: upsert guard, adjustments reachable through the transaction', async (s) => {
    const tx = (o) => Object.assign({ provider: 'paddle', providerTransactionId: 'txn_9', providerSubscriptionId: 'sub_1', providerCustomerId: 'ctm_1', environment: 'sandbox', status: 'completed', currency: 'USD', totalMinor: 1234, providerPriceIds: ['pri_1'], billedAt: '2026-12-01T00:00:00Z', lastEventId: 'e1', lastEventAt: '2026-12-01T00:00:00Z' }, o);
    assert.equal((await s.upsertTransaction(tx())).applied, true); assert.equal((await s.upsertTransaction(tx({ status: 'billed', lastEventAt: '2026-11-30T00:00:00Z' }))).applied, false);
    assert.equal((await s.getTransaction('paddle', 'txn_9')).totalMinor, 1234);
    await s.upsertAdjustment({ provider: 'paddle', providerAdjustmentId: 'adj_1', providerTransactionId: 'txn_9', environment: 'sandbox', action: 'refund', type: 'full', status: 'approved', currency: 'USD', lastEventId: 'e2', lastEventAt: '2026-12-02T00:00:00Z' });
    await s.upsertAdjustment({ provider: 'paddle', providerAdjustmentId: 'adj_2', providerTransactionId: 'txn_zzz', environment: 'sandbox', action: 'refund', type: 'full', status: 'approved', lastEventId: 'e3', lastEventAt: '2026-12-02T00:00:00Z' });
    const l = await s.listAdjustmentsForSubscription('paddle', 'sub_1'); assert.deepEqual(l.map(a => a.providerAdjustmentId), ['adj_1']);
    assert.equal((await s.upsertAdjustment({ provider: 'paddle', providerAdjustmentId: 'adj_1', providerTransactionId: 'txn_9', environment: 'sandbox', action: 'refund', type: 'full', status: 'pending_approval', lastEventId: 'e0', lastEventAt: '2026-12-01T00:00:00Z' })).applied, false);
  });
  T('webhook events: first delivery then duplicates, outcome recorded', async (s) => {
    const ev = { provider: 'paddle', eventId: 'evt_x', type: 'subscription.created', occurredAt: '2026-12-01T00:00:00Z', environment: 'sandbox' };
    assert.deepEqual(await s.beginWebhookEvent(ev), { first: true, outcome: 'received', attempts: 1 });
    await s.finishWebhookEvent('paddle', 'evt_x', 'processed', 'ok');
    const d = await s.beginWebhookEvent(ev); assert.equal(d.first, false); assert.equal(d.outcome, 'processed'); assert.equal(d.attempts, 2);
    const e = await s.getWebhookEvent('paddle', 'evt_x'); assert.equal(e.type, 'subscription.created'); assert.ok(e.processedAt);
    assert.equal((await s.listWebhookEvents('paddle', 10)).length, 1);
  });
  T('entitlement snapshot upsert', async (s) => {
    await user(s); await s.setEntitlement({ userId: 'u_a', planId: 'pro', status: 'active', sourceSubscriptionId: 'sub_1', reason: 'x' });
    await s.setEntitlement({ userId: 'u_a', planId: 'free', status: 'canceled' }); const e = await s.getEntitlement('u_a'); assert.equal(e.planId, 'free'); assert.equal(e.sourceSubscriptionId, null);
  });
  T('sync: optimistic versions, tombstones, cursor pull, usage', async (s) => {
    await user(s);
    let r = await s.putSyncItem({ userId: 'u_a', kind: 'notes', itemId: 'n1', expectedVersion: 0, data: { text: 'hi' }, deviceId: 'd1', opId: 'op1' }); assert.equal(r.ok, true); assert.equal(r.item.version, 1);
    r = await s.putSyncItem({ userId: 'u_a', kind: 'notes', itemId: 'n1', expectedVersion: 0, data: { text: 'again' } }); assert.equal(r.ok, false); assert.equal(r.current.version, 1);
    r = await s.putSyncItem({ userId: 'u_a', kind: 'notes', itemId: 'n1', expectedVersion: 5, data: { text: 'x' } }); assert.equal(r.ok, false);
    r = await s.putSyncItem({ userId: 'u_a', kind: 'notes', itemId: 'n1', expectedVersion: 1, data: { text: 'v2' } }); assert.equal(r.ok, true); assert.equal(r.item.version, 2);
    await s.putSyncItem({ userId: 'u_a', kind: 'bookmarks', itemId: 'b1', expectedVersion: 0, data: { topic: 't' } });
    assert.deepEqual((await s.getSyncItem('u_a', 'notes', 'n1')).recentOps, ['op1'], 'operation ids are remembered');
    const all = await s.pullSyncItems('u_a', 0, 100); assert.equal(all.length, 2); assert.ok(all[0].seq < all[1].seq);
    const cursor = all[0].seq; assert.deepEqual((await s.pullSyncItems('u_a', cursor, 100)).map(x => x.itemId), [all[1].itemId]);
    r = await s.putSyncItem({ userId: 'u_a', kind: 'notes', itemId: 'n1', expectedVersion: 2, deleted: true }); assert.equal(r.item.deleted, true); assert.equal(r.item.data, null);
    assert.equal((await s.pullSyncItems('u_a', all[1].seq, 100))[0].itemId, 'n1', 'edit moves item to the front of the cursor');
    assert.ok((await s.syncUsageBytes('u_a')) > 0);
    assert.equal((await s.pullSyncItems('u_other', 0, 100)).length, 0, 'user isolation');
  });
  T('sync conflicts: record, list open, resolve once', async (s) => {
    await user(s); await s.addConflict({ id: 'cf1', userId: 'u_a', kind: 'notes', itemId: 'n1', baseVersion: 1, serverVersion: 2, serverData: { text: 'S' }, clientData: { text: 'C' }, deviceId: 'd1' });
    assert.equal((await s.listConflicts('u_a', { open: true })).length, 1);
    assert.equal((await s.resolveConflict('u_a', 'cf1', 'keep_server')).resolution, 'keep_server'); assert.equal(await s.resolveConflict('u_a', 'cf1', 'use_local'), null);
    assert.equal((await s.listConflicts('u_a', { open: true })).length, 0); assert.equal((await s.listConflicts('u_a')).length, 1);
    assert.equal(await s.getConflict('u_other', 'cf1'), null);
  });
  T('export contains the learner\'s data but never the password hash; delete cascades', async (s) => {
    await user(s); await s.createDevice({ id: 'd1', userId: 'u_a' }); await s.addAudit({ userId: 'u_a', type: 'login', meta: { ok: true } });
    await s.putSyncItem({ userId: 'u_a', kind: 'progress', itemId: 'p1', expectedVersion: 0, data: { done: true } });
    await s.upsertSubscription(sub({ userId: 'u_a' }));
    const ex = await s.exportUser('u_a'); assert.equal(ex.account.email, 'a@example.test'); assert.ok(!JSON.stringify(ex).includes('scrypt$'), 'no hash in export');
    assert.equal(ex.syncItems.length, 1); assert.equal(ex.subscriptions.length, 1); assert.equal(ex.devices.length, 1); assert.equal(ex.audit.length, 1);
    assert.equal(await s.deleteUser('u_a'), true);
    assert.equal(await s.getUser('u_a'), null); assert.equal((await s.listDevices('u_a')).length, 0); assert.equal((await s.pullSyncItems('u_a', 0, 10)).length, 0);
    assert.equal((await s.getSubscription('paddle', 'sub_1')).userId, null, 'billing record kept, unlinked');
    assert.equal(await s.exportUser('u_a'), null); assert.equal(await s.deleteUser('u_a'), false);
  });
  T('audit list is newest first', async (s) => { await user(s); await s.addAudit({ userId: 'u_a', type: 'a' }); await s.addAudit({ userId: 'u_a', type: 'b' }); assert.deepEqual((await s.listAudit('u_a', 10)).map(x => x.type), ['b', 'a']); });
}

(async () => {
  contract('memory', async () => createMemoryStore({ clock }));
  const pg = await startDisposablePg();
  if (pg.skip) { skipTest('postgres store contract + migration tests', pg.skip); }
  else {
    try {
      let fresh = 0;
      pg.migrate();
      /* migration tests */
      test('postgres migrations: applied, recorded with checksum, idempotent re-run', async () => {
        assert.equal(pg.sql("select count(*) from schema_migrations"), '1'); assert.deepEqual(pg.migrate(), []);
      });
      test('postgres migrations: schema has the required tables, indexes and constraints', async () => {
        const tables = pg.sql("select string_agg(table_name, ',' order by table_name) from information_schema.tables where table_schema='public'").split(',');
        for (const t of ['users', 'devices', 'sessions', 'auth_tokens', 'consents', 'provider_customers', 'subscriptions', 'transactions', 'adjustments', 'webhook_events', 'entitlements', 'sync_items', 'sync_conflicts', 'audit_events', 'rate_limits']) assert.ok(tables.includes(t), 'missing table ' + t);
        const idx = pg.sql("select string_agg(indexname, ',') from pg_indexes where schemaname='public'");
        for (const i of ['sessions_user_idx', 'sync_items_cursor_idx', 'subscriptions_user_idx', 'sync_conflicts_open_idx', 'devices_user_idx']) assert.ok(idx.includes(i), 'missing index ' + i);
        assert.throws(() => pg.sql("insert into users(id,email,email_norm,password_hash) values('x','ab','ab','h')"), /users_email_len|violates check/);
        assert.throws(() => pg.sql("insert into subscriptions(provider,provider_subscription_id,provider_customer_id,environment,status,last_event_at) values('p','s','c','production','active',now())"), /violates check/);
        assert.throws(() => pg.sql("insert into sync_items(user_id,kind,item_id,version) values('nope','notes','a',1)"), /foreign key/);
        pg.sql("insert into users(id,email,email_norm,password_hash) values('uu','a@b.co','a@b.co','h')");
        assert.throws(() => pg.sql("insert into sync_items(user_id,kind,item_id,version) values('uu','weird','a',1)"), /violates check/);
        assert.throws(() => pg.sql("insert into auth_tokens(hash,user_id,kind,expires_at) values('h','uu','other',now())"), /violates check/);
        pg.sql("delete from users where id='uu'");
      });
      test('postgres migrations: editing an applied migration is detected', async () => {
        const f = path.join(__dirname, '..', 'migrations', '0001_init.sql'), orig = fs.readFileSync(f);
        try { fs.appendFileSync(f, '\n-- tampered\n'); assert.throws(() => pg.migrate(), /was modified/); } finally { fs.writeFileSync(f, orig); }
        assert.deepEqual(pg.migrate(), []);
      });
      test('postgres migrations: a fresh disposable database migrates from zero', async () => {
        pg.resetSchema(); assert.deepEqual(pg.migrate(), ['0001_init.sql']);
      });
      contract('postgres', async () => { pg.resetSchema(); pg.migrate(); return createPostgresStore(pg.executor(), { clock }); });
      process.on('exit', () => pg.stop());
    } catch (e) { pg.stop(); throw e; }
  }
  const out = await run('stores (memory + postgres via psql)');
  process.exit(out.fail ? 1 : 0);
})();

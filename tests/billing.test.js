const { assert, test, run } = require('./helpers');
const { makeCtx, call, signupVerified, signup, subEvent, txnEvent, adjEvent, deliver, signedRequest, at, PRICE, SECRET } = require('./ctx');
const { handlePaddleWebhook } = require('../lib/api/handler');
const { sign, parseSignatureHeader } = require('../lib/billing/paddle');
const cfg = require('../lib/config');
const { reconcile } = require('../lib/billing/reconcile');
const biz = require('../js/data/business.js').business;

const plan = async (ctx, cookie) => (await call(ctx, 'GET', '/billing/status', undefined, { cookie })).body;
const ACCEPT = { terms: true, refund: true, termsVersion: biz.versions.terms, refundVersion: biz.versions.refund };

/* ---------- webhook signature ---------- */
test('signature: a correctly signed event is accepted (HMAC-SHA256 over "ts:rawBody")', async () => {
  const ctx = makeCtx(); const r = await deliver(ctx, subEvent('subscription.created', { at: at(ctx, 0) })); assert.equal(r.status, 200); assert.equal(r.body.received, true);
});
test('signature: invalid signature is rejected and nothing is recorded', async () => {
  const ctx = makeCtx(); const p = subEvent('subscription.created', { at: at(ctx, 0), eventId: 'evt_bad' });
  const r = await deliver(ctx, p, { h1: 'deadbeef'.repeat(8) }); assert.equal(r.status, 400); assert.equal(r.body.reason, 'signature_mismatch');
  assert.equal(await ctx.store.getWebhookEvent('paddle', 'evt_bad'), null); assert.equal(await ctx.store.getSubscription('paddle', 'sub_1'), null);
});
test('signature: wrong secret, missing header, malformed header, empty h1 are all rejected', async () => {
  const ctx = makeCtx(); const p = subEvent('subscription.created', { at: at(ctx, 0) });
  assert.equal((await deliver(ctx, p, { secret: 'pdl_ntfset_other' })).status, 400);
  assert.equal((await deliver(ctx, p, { noHeader: true })).body.reason, 'malformed_signature_header');
  const raw = JSON.stringify(p); assert.equal((await handlePaddleWebhook(ctx, raw, { 'paddle-signature': 'garbage' })).status, 400);
  assert.equal((await handlePaddleWebhook(ctx, raw, { 'paddle-signature': 'ts=abc;h1=' + 'a'.repeat(64) })).status, 400);
  assert.equal((await handlePaddleWebhook(ctx, raw, { 'paddle-signature': `ts=${Math.floor(ctx.clock.ms / 1000)}` })).status, 400);
});
test('signature: the RAW body is what is verified (re-serialised JSON fails; tampering fails)', async () => {
  const ctx = makeCtx(); const p = subEvent('subscription.created', { at: at(ctx, 0) }); const pretty = JSON.stringify(p, null, 2);
  const ts = String(Math.floor(ctx.clock.ms / 1000)), h = { 'Paddle-Signature': `ts=${ts};h1=${sign(SECRET, ts, pretty)}` };
  assert.equal((await handlePaddleWebhook(ctx, pretty, h)).status, 200, 'exact bytes signed = accepted');
  const ctx2 = makeCtx(); const compact = JSON.stringify(p); assert.equal((await handlePaddleWebhook(ctx2, compact, h)).status, 400, 'same data, different bytes = rejected');
  const ctx3 = makeCtx(); const ts3 = String(Math.floor(ctx3.clock.ms / 1000)), good = sign(SECRET, ts3, compact); const tampered = compact.replace('"status":"active"', '"status":"paused"');
  assert.notEqual(tampered, compact); assert.equal((await handlePaddleWebhook(ctx3, tampered, { 'paddle-signature': `ts=${ts3};h1=${good}` })).status, 400);
});
test('signature: timestamp outside the tolerance window is rejected (replay protection); within it is accepted', async () => {
  const ctx = makeCtx(); const p = subEvent('subscription.created', { at: at(ctx, 0) }); const now = Math.floor(ctx.clock.ms / 1000);
  assert.equal((await deliver(ctx, p, { ts: now - 60 })).body.reason, 'timestamp_outside_tolerance'); assert.equal((await deliver(ctx, p, { ts: now + 60 })).body.reason, 'timestamp_outside_tolerance');
  assert.equal((await deliver(ctx, p, { ts: now - 3 })).status, 200);
});
test('signature: during secret rotation any one valid h1 is enough', async () => {
  const ctx = makeCtx(); const p = subEvent('subscription.created', { at: at(ctx, 0) }), raw = JSON.stringify(p), ts = String(Math.floor(ctx.clock.ms / 1000));
  const hdr = `ts=${ts};h1=${'0'.repeat(64)};h1=${sign(SECRET, ts, raw)}`; assert.equal((await handlePaddleWebhook(ctx, raw, { 'paddle-signature': hdr })).status, 200);
  assert.deepEqual(parseSignatureHeader(hdr).h1.length, 2);
});
test('signature: without a configured webhook secret nothing is accepted (503)', async () => {
  const ctx = makeCtx({ env: { PADDLE_WEBHOOK_SECRET: '' } }); const r = await deliver(ctx, subEvent('subscription.created', { at: at(ctx, 0) })); assert.equal(r.status, 503);
});
test('webhook: GET-style garbage and invalid JSON bodies are refused cleanly', async () => {
  const ctx = makeCtx(); const raw = 'not json', ts = String(Math.floor(ctx.clock.ms / 1000)); const r = await handlePaddleWebhook(ctx, raw, { 'paddle-signature': `ts=${ts};h1=${sign(SECRET, ts, raw)}` });
  assert.equal(r.status, 400); assert.equal(r.body.reason, 'invalid_json');
});

/* ---------- configuration safety ---------- */
test('config: live payments are OFF by default and every gate reason is reported', async () => {
  const c = cfg.load({}); assert.equal(c.paddle.environment, 'sandbox'); assert.equal(c.paddle.liveEnabled, false); assert.equal(cfg.billingMode(c).mode, 'disabled');
  const live = cfg.load({ PADDLE_ENV: 'live', PADDLE_API_KEY: 'pdl_live_x', PADDLE_WEBHOOK_SECRET: 's', PADDLE_CLIENT_TOKEN: 'live_x' }); const m = cfg.billingMode(live);
  assert.equal(m.mode, 'blocked'); const txt = m.reasons.join(' | '); assert.match(txt, /LIVE_PAYMENTS_ENABLED/); assert.match(txt, /legal pages not ready/); assert.match(txt, /live price record/);
});
test('config: live stays blocked even with the flag set while legal pages or prices are incomplete', async () => {
  const c = cfg.load({ PADDLE_ENV: 'live', LIVE_PAYMENTS_ENABLED: 'true', PADDLE_API_KEY: 'pdl_live_x', PADDLE_WEBHOOK_SECRET: 's', PADDLE_CLIENT_TOKEN: 'live_x' }); assert.equal(cfg.billingMode(c).mode, 'blocked');
});
test('config: sandbox and live credentials can never be mixed; live keys in tests are refused', async () => {
  assert.equal(cfg.billingMode(cfg.load({ PADDLE_ENV: 'sandbox', PADDLE_API_KEY: 'pdl_live_abc' })).mode, 'blocked');
  assert.equal(cfg.billingMode(cfg.load({ PADDLE_ENV: 'sandbox', PADDLE_CLIENT_TOKEN: 'live_abc', PADDLE_API_KEY: 'pdl_sdbx_x' })).mode, 'blocked');
  assert.equal(cfg.billingMode(cfg.load({ PADDLE_ENV: 'live', PADDLE_API_KEY: 'pdl_sdbx_abc' })).mode, 'blocked');
  assert.ok(cfg.paddleProblems(cfg.load({ CLI_ENV: 'test', PADDLE_API_KEY: 'pdl_live_abc', PADDLE_ENV: 'sandbox' })).some((x) => /never be used in tests/.test(x)));
  assert.equal(cfg.billingMode(cfg.load({ PADDLE_ENV: 'banana', PADDLE_API_KEY: 'x' })).mode, 'blocked');
});
test('config: a blocked/disabled billing mode refuses webhooks, checkout and portal', async () => {
  const ctx = makeCtx({ env: { PADDLE_API_KEY: 'pdl_live_oops' } }); assert.equal(ctx.billing.mode, 'blocked');
  assert.equal((await deliver(ctx, subEvent('subscription.created', { at: at(ctx, 0) }))).status, 503);
  const u = await signupVerified(ctx, 'b@example.test'); assert.equal((await call(ctx, 'POST', '/billing/checkout', { planId: 'pro', interval: 'month', accept: ACCEPT }, { cookie: u.cookie })).body.error.code, 'billing_unavailable');
  assert.equal((await call(ctx, 'POST', '/billing/portal', {}, { cookie: u.cookie })).status, 503);
  const off = makeCtx({ env: { PADDLE_API_KEY: '', PADDLE_CLIENT_TOKEN: '' } }); assert.equal(off.billing.mode, 'disabled');
});
test('environment separation: a LIVE-environment subscription never grants access to a sandbox deployment', async () => {
  const ctx = makeCtx(); const u = await signupVerified(ctx, 'sep@example.test');
  await ctx.store.upsertSubscription({ provider: 'paddle', providerSubscriptionId: 'sub_live', userId: u.userId, providerCustomerId: 'ctm_live', environment: 'live', planId: 'premium', interval: 'month', status: 'active', lastEventAt: at(ctx, 0) });
  const { recompute } = require('../lib/billing/lifecycle'); await recompute(ctx, u.userId); assert.equal((await plan(ctx, u.cookie)).plan.id, 'free');
});

/* ---------- checkout ---------- */
test('checkout: needs sign-in, verified email, valid plan/interval', async () => {
  const ctx = makeCtx(); assert.equal((await call(ctx, 'POST', '/billing/checkout', {})).status, 401);
  const un = await signup(ctx, 'un@example.test'); assert.equal((await call(ctx, 'POST', '/billing/checkout', { planId: 'pro', interval: 'month', accept: ACCEPT }, { cookie: un.cookie })).body.error.code, 'email_unverified');
  const u = await signupVerified(ctx, 'ok@example.test');
  for (const [b, code] of [[{ planId: 'free', interval: 'month' }, 'invalid_plan'], [{ planId: 'nonsense', interval: 'month' }, 'invalid_plan'], [{ planId: 'pro', interval: 'weekly' }, 'invalid_interval']])
    assert.equal((await call(ctx, 'POST', '/billing/checkout', Object.assign({ accept: ACCEPT }, b), { cookie: u.cookie })).body.error.code, code);
});
test('checkout: both acceptance boxes must be ticked (true) for the CURRENT versions; nothing is recorded otherwise', async () => {
  const ctx = makeCtx(); const u = await signupVerified(ctx, 'acc@example.test'); const go = (accept) => call(ctx, 'POST', '/billing/checkout', { planId: 'pro', interval: 'month', accept }, { cookie: u.cookie });
  for (const a of [undefined, {}, { terms: true }, { refund: true }, { terms: true, refund: 'yes', termsVersion: biz.versions.terms, refundVersion: biz.versions.refund }]) assert.equal((await go(a)).body.error.code, 'acceptance_required');
  assert.equal((await go(Object.assign({}, ACCEPT, { termsVersion: 'old-version' }))).body.error.code, 'policy_version_changed');
  assert.equal((await ctx.store.listConsents(u.userId)).filter((c) => c.context === 'checkout').length, 0);
});
test('checkout: success records terms+refund consent (version + timestamp) server-side and returns disclosure and client-side config only', async () => {
  const ctx = makeCtx(); const u = await signupVerified(ctx, 'go@example.test'); const r = await call(ctx, 'POST', '/billing/checkout', { planId: 'pro', interval: 'year', accept: ACCEPT }, { cookie: u.cookie });
  assert.equal(r.status, 200); const c = r.body.checkout; assert.equal(c.environment, 'sandbox'); assert.equal(c.clientToken, 'test_TESTONLYclienttoken'); assert.deepEqual(c.items, [{ priceId: PRICE.pro.year, quantity: 1 }]);
  assert.deepEqual(c.customData, { cli_user_id: u.userId }); const txt = JSON.stringify(r.body); assert.ok(!txt.includes('pdl_sdbx') && !txt.includes('pdl_ntfset'), 'no API/webhook secret reaches the browser');
  const d = r.body.disclosure; assert.equal(d.planName, 'Pro'); assert.equal(d.interval, 'year'); assert.equal(d.currency, 'USD'); assert.ok(d.price && d.price !== 'NOT CONFIGURED'); assert.match(d.renews, /every year until you cancel/); assert.match(d.cancel, /Manage billing/);
  const cons = (await ctx.store.listConsents(u.userId)).filter((x) => x.context === 'checkout'); assert.deepEqual(cons.map((x) => x.kind).sort(), ['refund', 'terms']); assert.ok(cons.every((x) => x.at && x.version === '0.1-draft'));
});
test('checkout: client-submitted price, priceId, status and success flags are ignored; access is NOT granted', async () => {
  const ctx = makeCtx(); const u = await signupVerified(ctx, 'cheat@example.test');
  const r = await call(ctx, 'POST', '/billing/checkout', { planId: 'casual', interval: 'month', accept: ACCEPT, price: 1, priceId: PRICE.premium.year, amount: 1, status: 'active', paid: true, plan: 'premium', success: true }, { cookie: u.cookie });
  assert.deepEqual(r.body.checkout.items, [{ priceId: PRICE.casual.month, quantity: 1 }]);
  const s = await plan(ctx, u.cookie); assert.equal(s.plan.id, 'free', 'a started checkout / success redirect grants nothing'); assert.equal(s.status, 'pending');
  assert.equal((await call(ctx, 'POST', '/billing/status', { status: 'active', plan: 'premium' }, { cookie: u.cookie })).status, 404);
});
test('checkout: unconfigured price (the real default) is reported as not available, never invented', async () => {
  const ctx = makeCtx({ catalogue: require('../js/data/plans.js').catalogue }); const u = await signupVerified(ctx, 'nc@example.test');
  const r = await call(ctx, 'POST', '/billing/checkout', { planId: 'pro', interval: 'month', accept: ACCEPT }, { cookie: u.cookie }); assert.equal(r.status, 503); assert.equal(r.body.error.code, 'price_not_configured');
});
test('checkout: an existing active subscription must be changed through Manage billing', async () => {
  const ctx = makeCtx(); const u = await signupVerified(ctx, 'dbl@example.test'); await deliver(ctx, subEvent('subscription.activated', { at: at(ctx, 0), userId: u.userId }));
  assert.equal((await call(ctx, 'POST', '/billing/checkout', { planId: 'premium', interval: 'month', accept: ACCEPT }, { cookie: u.cookie })).body.error.code, 'already_subscribed');
});

/* ---------- lifecycle ---------- */
test('lifecycle: verified subscription event provisions access; status endpoint shows plan, interval, price, period', async () => {
  const ctx = makeCtx(); const u = await signupVerified(ctx, 'life@example.test');
  let r = await deliver(ctx, subEvent('subscription.created', { at: at(ctx, 0), userId: u.userId })); assert.equal(r.body.outcome, 'processed');
  const s = await plan(ctx, u.cookie); assert.equal(s.plan.id, 'pro'); assert.equal(s.status, 'active'); assert.equal(s.subscription.interval, 'month'); assert.equal(s.subscription.currency, 'USD'); assert.match(s.subscription.priceText, /\d/); assert.equal(s.subscription.currentPeriodEnd, '2027-01-09T00:00:00.000Z');
  assert.equal(ctx.mailer.outbox.filter((m) => m.template === 'subscription_activated').length, 1);
  const sub = await ctx.store.getSubscription('paddle', 'sub_1'); assert.equal(sub.providerPriceId, PRICE.pro.month); assert.equal(sub.providerCustomerId, 'ctm_1'); assert.equal(sub.environment, 'sandbox'); assert.equal(sub.lastEventId.startsWith('evt_'), true);
});
test('lifecycle: transaction completed/paid is recorded with ids, price, currency and total', async () => {
  const ctx = makeCtx(); const u = await signupVerified(ctx, 'tx@example.test'); await deliver(ctx, subEvent('subscription.created', { at: at(ctx, 0), userId: u.userId }));
  const r = await deliver(ctx, txnEvent('transaction.completed', { at: at(ctx, 1), txn: 'txn_77', total: '1999' })); assert.equal(r.body.outcome, 'processed');
  const t = await ctx.store.getTransaction('paddle', 'txn_77'); assert.equal(t.status, 'completed'); assert.equal(t.totalMinor, 1999); assert.deepEqual(t.providerPriceIds, [PRICE.pro.month]); assert.equal(t.providerSubscriptionId, 'sub_1'); assert.equal(t.userId, u.userId);
  await deliver(ctx, txnEvent('transaction.paid', { at: at(ctx, 2), txn: 'txn_77', status: 'paid' })); assert.equal((await ctx.store.getTransaction('paddle', 'txn_77')).status, 'paid');
});
test('lifecycle: recurring renewal sends a payment-received email; first purchase does not double-notify', async () => {
  const ctx = makeCtx(); const u = await signupVerified(ctx, 'ren@example.test'); await deliver(ctx, subEvent('subscription.created', { at: at(ctx, 0), userId: u.userId }));
  await deliver(ctx, txnEvent('transaction.completed', { at: at(ctx, 1), txn: 't1', origin: 'web' })); assert.equal(ctx.mailer.outbox.filter((m) => m.template === 'renewal_status').length, 0);
  await deliver(ctx, txnEvent('transaction.completed', { at: at(ctx, 2), txn: 't2', origin: 'subscription_recurring' })); assert.equal(ctx.mailer.outbox.filter((m) => m.template === 'renewal_status').length, 1);
});
test('lifecycle: payment failure -> past_due revokes paid access, emails once; recovery restores it', async () => {
  const ctx = makeCtx(); const u = await signupVerified(ctx, 'pd@example.test'); await deliver(ctx, subEvent('subscription.created', { at: at(ctx, 0), userId: u.userId }));
  await deliver(ctx, txnEvent('transaction.payment_failed', { at: at(ctx, 1), txn: 'tf', status: 'past_due' })); assert.equal((await plan(ctx, u.cookie)).plan.id, 'pro', 'a failed transaction alone does not change the subscription state');
  await deliver(ctx, subEvent('subscription.past_due', { at: at(ctx, 2), status: 'past_due' })); let s = await plan(ctx, u.cookie); assert.equal(s.plan.id, 'free'); assert.equal(s.status, 'past_due');
  assert.equal(ctx.mailer.outbox.filter((m) => m.template === 'payment_failed').length, 1); assert.ok(ctx.mailer.outbox.some((m) => m.template === 'access_changed'));
  await deliver(ctx, subEvent('subscription.updated', { at: at(ctx, 3), status: 'active' })); s = await plan(ctx, u.cookie); assert.equal(s.plan.id, 'pro'); assert.equal(s.status, 'active');
});
test('lifecycle: scheduled cancellation keeps access until the period ends, then access ends (read-time expiry); canceled event ends it too', async () => {
  const ctx = makeCtx(); const u = await signupVerified(ctx, 'can@example.test'); await deliver(ctx, subEvent('subscription.created', { at: at(ctx, 0), userId: u.userId }));
  const eff = '2026-12-20T00:00:00Z'; await deliver(ctx, subEvent('subscription.updated', { at: at(ctx, 1), scheduled: { action: 'cancel', effective_at: eff } }));
  let s = await plan(ctx, u.cookie); assert.equal(s.plan.id, 'pro', 'still paid until the period ends'); assert.equal(s.subscription.cancelsAt, '2026-12-20T00:00:00Z'); assert.equal(ctx.mailer.outbox.filter((m) => m.template === 'subscription_canceled').length, 1);
  const { recompute } = require('../lib/billing/lifecycle'); ctx.advance(12 * 86400000); await recompute(ctx, u.userId); s = await plan(ctx, u.cookie); assert.equal(s.plan.id, 'free'); assert.equal(s.status, 'expired');
  const ctx2 = makeCtx(); const u2 = await signupVerified(ctx2, 'can2@example.test'); await deliver(ctx2, subEvent('subscription.created', { at: at(ctx2, 0), userId: u2.userId }));
  await deliver(ctx2, subEvent('subscription.canceled', { at: at(ctx2, 5), status: 'canceled', canceledAt: at(ctx2, 5) })); s = await plan(ctx2, u2.cookie); assert.equal(s.plan.id, 'free'); assert.equal(s.status, 'canceled');
});
test('lifecycle: trialing and paused states map correctly (paused/trial only when the provider sends them)', async () => {
  const ctx = makeCtx(); const u = await signupVerified(ctx, 'tp@example.test'); await deliver(ctx, subEvent('subscription.trialing', { at: at(ctx, 0), userId: u.userId, status: 'trialing' }));
  let s = await plan(ctx, u.cookie); assert.equal(s.plan.id, 'pro'); assert.equal(s.status, 'trialing');
  await deliver(ctx, subEvent('subscription.paused', { at: at(ctx, 1), status: 'paused' })); s = await plan(ctx, u.cookie); assert.equal(s.plan.id, 'free'); assert.equal(s.status, 'paused');
  await deliver(ctx, subEvent('subscription.resumed', { at: at(ctx, 2), status: 'active' })); assert.equal((await plan(ctx, u.cookie)).plan.id, 'pro');
});
test('lifecycle: plan changes (upgrade, downgrade, interval switch) follow the price id; email sent', async () => {
  const ctx = makeCtx(); const u = await signupVerified(ctx, 'chg@example.test'); await deliver(ctx, subEvent('subscription.created', { at: at(ctx, 0), userId: u.userId }));
  await deliver(ctx, subEvent('subscription.updated', { at: at(ctx, 1), price: PRICE.premium.year, interval: 'year' })); let s = await plan(ctx, u.cookie); assert.equal(s.plan.id, 'premium'); assert.equal(s.subscription.interval, 'year');
  assert.equal(ctx.mailer.outbox.filter((m) => m.template === 'plan_changed').length, 1);
  await deliver(ctx, subEvent('subscription.updated', { at: at(ctx, 2), price: PRICE.casual.month })); s = await plan(ctx, u.cookie); assert.equal(s.plan.id, 'casual'); assert.equal(s.subscription.interval, 'month');
});
test('lifecycle: an unknown price id is stored but grants NOTHING', async () => {
  const ctx = makeCtx(); const u = await signupVerified(ctx, 'unk@example.test'); const r = await deliver(ctx, subEvent('subscription.created', { at: at(ctx, 0), userId: u.userId, price: 'pri_not_ours' }));
  assert.equal(r.body.outcome, 'unmapped_price'); assert.equal((await plan(ctx, u.cookie)).plan.id, 'free');
});
test('lifecycle: with several subscriptions the highest plan wins', async () => {
  const ctx = makeCtx(); const u = await signupVerified(ctx, 'two@example.test'); await deliver(ctx, subEvent('subscription.created', { at: at(ctx, 0), userId: u.userId, sub: 'sub_a', price: PRICE.casual.month }));
  await deliver(ctx, subEvent('subscription.created', { at: at(ctx, 1), sub: 'sub_b', price: PRICE.premium.month })); assert.equal((await plan(ctx, u.cookie)).plan.id, 'premium');
  await deliver(ctx, subEvent('subscription.canceled', { at: at(ctx, 2), sub: 'sub_b', status: 'canceled', price: PRICE.premium.month })); assert.equal((await plan(ctx, u.cookie)).plan.id, 'casual');
});
test('refunds: a full approved refund of the latest payment revokes access; partial and pending refunds do not; old invoices do not', async () => {
  const ctx = makeCtx(); const u = await signupVerified(ctx, 'ref@example.test'); await deliver(ctx, subEvent('subscription.created', { at: at(ctx, 0), userId: u.userId }));
  await deliver(ctx, txnEvent('transaction.completed', { at: at(ctx, 1), txn: 'old', billedAt: at(ctx, 1) })); await deliver(ctx, txnEvent('transaction.completed', { at: at(ctx, 2), txn: 'cur', billedAt: at(ctx, 2) }));
  await deliver(ctx, adjEvent('adjustment.created', { at: at(ctx, 3), adj: 'a1', txn: 'cur', type: 'partial', status: 'approved' })); assert.equal((await plan(ctx, u.cookie)).plan.id, 'pro', 'partial refund');
  await deliver(ctx, adjEvent('adjustment.created', { at: at(ctx, 4), adj: 'a2', txn: 'cur', type: 'full', status: 'pending_approval' })); assert.equal((await plan(ctx, u.cookie)).plan.id, 'pro', 'pending');
  await deliver(ctx, adjEvent('adjustment.created', { at: at(ctx, 5), adj: 'a3', txn: 'old', type: 'full', status: 'approved' })); assert.equal((await plan(ctx, u.cookie)).plan.id, 'pro', 'refund of an old invoice');
  await deliver(ctx, adjEvent('adjustment.updated', { at: at(ctx, 6), adj: 'a2', txn: 'cur', type: 'full', status: 'approved' })); const s = await plan(ctx, u.cookie); assert.equal(s.plan.id, 'free'); assert.equal(s.accessReason, 'refunded');
  assert.ok(ctx.mailer.outbox.some((m) => m.template === 'access_changed'));
  await deliver(ctx, adjEvent('adjustment.updated', { at: at(ctx, 7), adj: 'a2', txn: 'cur', type: 'full', status: 'rejected' })); assert.equal((await plan(ctx, u.cookie)).plan.id, 'pro', 'a rejected refund restores access');
});
test('chargebacks: approved chargeback revokes; chargeback_reverse restores', async () => {
  const ctx = makeCtx(); const u = await signupVerified(ctx, 'cb@example.test'); await deliver(ctx, subEvent('subscription.created', { at: at(ctx, 0), userId: u.userId })); await deliver(ctx, txnEvent('transaction.completed', { at: at(ctx, 1), txn: 'tc' }));
  await deliver(ctx, adjEvent('adjustment.created', { at: at(ctx, 2), adj: 'cb1', action: 'chargeback', type: 'full', txn: 'tc', status: 'approved' })); let s = await plan(ctx, u.cookie); assert.equal(s.plan.id, 'free'); assert.equal(s.accessReason, 'chargeback');
  await deliver(ctx, adjEvent('adjustment.created', { at: at(ctx, 3), adj: 'cb2', action: 'chargeback_reverse', type: 'full', txn: 'tc', status: 'approved' })); assert.equal((await plan(ctx, u.cookie)).plan.id, 'pro');
  await deliver(ctx, adjEvent('adjustment.created', { at: at(ctx, 4), adj: 'w1', action: 'chargeback_warning', type: 'full', txn: 'tc', status: 'approved' })); assert.equal((await plan(ctx, u.cookie)).plan.id, 'pro', 'a warning alone does not revoke');
});

/* ---------- duplicates, delays, out-of-order ---------- */
test('duplicate delivery: the same event id is acknowledged but applied once (one email, one audit row)', async () => {
  const ctx = makeCtx(); const u = await signupVerified(ctx, 'dup@example.test'); const p = subEvent('subscription.created', { at: at(ctx, 0), userId: u.userId, eventId: 'evt_dup' });
  const a = await deliver(ctx, p), b = await deliver(ctx, p), c = await deliver(ctx, p); assert.equal(a.body.duplicate, false); assert.equal(b.body.duplicate, true); assert.equal(c.body.duplicate, true); assert.equal(b.status, 200);
  assert.equal(ctx.mailer.outbox.filter((m) => m.template === 'subscription_activated').length, 1); assert.equal((await ctx.store.listAudit(u.userId, 50)).filter((x) => x.type === 'subscription_created').length, 1);
  const ev = await ctx.store.getWebhookEvent('paddle', 'evt_dup'); assert.equal(ev.outcome, 'processed'); assert.equal(ev.attempts, 3); assert.equal(ev.type, 'subscription.created'); assert.equal(ev.environment, 'sandbox');
});
test('duplicate delivery after a state change does not roll the state back', async () => {
  const ctx = makeCtx(); const u = await signupVerified(ctx, 'dup2@example.test'); const created = subEvent('subscription.created', { at: at(ctx, 0), userId: u.userId });
  await deliver(ctx, created); await deliver(ctx, subEvent('subscription.past_due', { at: at(ctx, 1), status: 'past_due' })); await deliver(ctx, created); assert.equal((await plan(ctx, u.cookie)).status, 'past_due');
});
test('out-of-order delivery: an older event arriving late never overwrites newer state (outcome stale)', async () => {
  const ctx = makeCtx(); const u = await signupVerified(ctx, 'ooo@example.test');
  await deliver(ctx, subEvent('subscription.created', { at: at(ctx, 0), userId: u.userId })); await deliver(ctx, subEvent('subscription.canceled', { at: at(ctx, 10), status: 'canceled' }));
  const late = await deliver(ctx, subEvent('subscription.updated', { at: at(ctx, 5), status: 'active', price: PRICE.premium.month })); assert.equal(late.body.outcome, 'stale');
  const s = await plan(ctx, u.cookie); assert.equal(s.plan.id, 'free'); assert.equal(s.status, 'canceled'); assert.equal((await ctx.store.getSubscription('paddle', 'sub_1')).planId, 'pro', 'late event did not change the plan');
});
test('out-of-order delivery: every permutation of 4 events converges to the same final state', async () => {
  const mk = (ctx, uid) => [subEvent('subscription.created', { at: at(ctx, 0), userId: uid, eventId: 'e1' }), subEvent('subscription.updated', { at: at(ctx, 1), price: PRICE.premium.month, eventId: 'e2' }),
    subEvent('subscription.past_due', { at: at(ctx, 2), status: 'past_due', price: PRICE.premium.month, eventId: 'e3' }), subEvent('subscription.updated', { at: at(ctx, 3), status: 'active', price: PRICE.casual.year, interval: 'year', eventId: 'e4' })];
  const perms = (a) => a.length < 2 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p]));
  for (const order of perms([0, 1, 2, 3])) {
    const ctx = makeCtx(); const u = await signupVerified(ctx, 'perm@example.test'); const evs = mk(ctx, u.userId);
    for (const i of order) { const r = await deliver(ctx, evs[i]); assert.equal(r.status, 200); }
    const s = await plan(ctx, u.cookie); assert.equal(s.plan.id, 'casual', 'order ' + order); assert.equal(s.status, 'active'); assert.equal(s.subscription.interval, 'year');
  }
});
test('delayed events: a refund that arrives BEFORE the subscription still converges to "no access"', async () => {
  const ctx = makeCtx(); const u = await signupVerified(ctx, 'delay@example.test');
  const a = await deliver(ctx, adjEvent('adjustment.created', { at: at(ctx, 5), adj: 'ad1', txn: 'tx1', type: 'full', status: 'approved' })); assert.equal(a.body.outcome, 'unlinked');
  await deliver(ctx, subEvent('subscription.created', { at: at(ctx, 0), userId: u.userId })); assert.equal((await plan(ctx, u.cookie)).plan.id, 'free');
});
test('delayed events: an unlinked subscription becomes the learner\'s once the customer is linked, and access follows', async () => {
  const ctx = makeCtx(); const u = await signupVerified(ctx, 'link@example.test');
  const first = await deliver(ctx, subEvent('subscription.created', { at: at(ctx, 0) })); assert.equal(first.body.outcome, 'unlinked'); assert.equal((await plan(ctx, u.cookie)).plan.id, 'free');
  await deliver(ctx, txnEvent('transaction.completed', { at: at(ctx, 1), userId: u.userId, txn: 'tl' })); assert.equal((await ctx.store.getSubscription('paddle', 'sub_1')).userId, u.userId); assert.equal((await plan(ctx, u.cookie)).plan.id, 'pro');
});
test('security: a customer already linked to one learner cannot be re-pointed by custom_data', async () => {
  const ctx = makeCtx(); const a = await signupVerified(ctx, 'owner@example.test'), b = await signupVerified(ctx, 'thief@example.test');
  await deliver(ctx, subEvent('subscription.created', { at: at(ctx, 0), userId: a.userId })); await deliver(ctx, subEvent('subscription.updated', { at: at(ctx, 1), userId: b.userId }));
  assert.equal((await plan(ctx, a.cookie)).plan.id, 'pro'); assert.equal((await plan(ctx, b.cookie)).plan.id, 'free');
});
test('processing failure returns 500 (provider will retry); the retry then succeeds and is recorded', async () => {
  const ctx = makeCtx(); const u = await signupVerified(ctx, 'fail@example.test'); const p = subEvent('subscription.created', { at: at(ctx, 0), userId: u.userId, eventId: 'evt_retry' });
  const orig = ctx.store.upsertSubscription; ctx.store.upsertSubscription = async () => { throw new Error('db down'); }; const e = console.error; console.error = () => {};
  const r1 = await deliver(ctx, p); console.error = e; assert.equal(r1.status, 500); assert.equal((await ctx.store.getWebhookEvent('paddle', 'evt_retry')).outcome, 'failed');
  ctx.store.upsertSubscription = orig; const r2 = await deliver(ctx, p); assert.equal(r2.status, 200); assert.equal(r2.body.duplicate, false); assert.equal((await plan(ctx, u.cookie)).plan.id, 'pro');
  const ev = await ctx.store.getWebhookEvent('paddle', 'evt_retry'); assert.equal(ev.outcome, 'processed'); assert.equal(ev.attempts, 2);
});
test('unsupported event types and statuses are recorded as ignored, never guessed at', async () => {
  const ctx = makeCtx(); const r = await deliver(ctx, { event_id: 'evt_x', event_type: 'product.updated', occurred_at: at(ctx, 0), data: {} }); assert.equal(r.body.outcome, 'ignored');
  const s = subEvent('subscription.updated', { at: at(ctx, 1), status: 'mystery' }); assert.equal((await deliver(ctx, s)).body.outcome, 'ignored');
  assert.equal((await deliver(ctx, { event_id: 'evt_y', event_type: 'subscription.updated', data: { id: 's', customer_id: 'c', status: 'active' } })).body.outcome, 'ignored', 'no occurred_at');
});

/* ---------- customer portal ---------- */
test('portal: requires sign-in; a learner with no billing account gets 404; nothing is called on the provider', async () => {
  const ctx = makeCtx(); assert.equal((await call(ctx, 'POST', '/billing/portal', {})).status, 401);
  const u = await signupVerified(ctx, 'pn@example.test'); assert.equal((await call(ctx, 'POST', '/billing/portal', {}, { cookie: u.cookie })).status, 404); assert.equal(ctx.calls.length, 0);
});
test('portal: link is created for the learner\'s OWN customer only, via the sandbox host, with the secret key server-side; never stored', async () => {
  const ctx = makeCtx(); const a = await signupVerified(ctx, 'pa@example.test'), b = await signupVerified(ctx, 'pb@example.test');
  await deliver(ctx, subEvent('subscription.created', { at: at(ctx, 0), userId: a.userId, customer: 'ctm_A', sub: 'sub_A' })); await deliver(ctx, subEvent('subscription.created', { at: at(ctx, 1), userId: b.userId, customer: 'ctm_B', sub: 'sub_B' }));
  const r = await call(ctx, 'POST', '/billing/portal', {}, { cookie: a.cookie }); assert.equal(r.status, 200); assert.match(r.body.url, /^https:\/\/sandbox-customer-portal\.paddle\.com\//);
  assert.equal(ctx.calls.length, 1); assert.match(ctx.calls[0].url, /^https:\/\/sandbox-api\.paddle\.com\/customers\/ctm_A\/portal-sessions$/); assert.ok(!ctx.calls[0].url.includes('ctm_B'));
  assert.equal(ctx.calls[0].init.headers.Authorization, 'Bearer pdl_sdbx_apikey_TEST_ONLY'); assert.deepEqual(JSON.parse(ctx.calls[0].init.body), { subscription_ids: ['sub_A'] });
  assert.ok(!JSON.stringify(ctx.store._state.audit).includes('TEMP') && !JSON.stringify(ctx.store._state.audit).includes('portal.paddle.com'), 'temporary link is not stored');
  assert.ok(!JSON.stringify([...ctx.store._state.subs.values()]).includes('TEMP'));
  const rb = await call(ctx, 'POST', '/billing/portal', {}, { cookie: b.cookie, headers: {} }); assert.match(ctx.calls[1].url, /ctm_B/); const spoof = await call(ctx, 'POST', '/billing/portal', { customerId: 'ctm_A' }, { cookie: b.cookie }); assert.match(ctx.calls[2].url, /ctm_B/, 'client-supplied customer id ignored');
});
test('portal: provider failure gives a clean 502 without leaking the provider error', async () => {
  const ctx = makeCtx({ fetch: async () => ({ ok: false, status: 500, json: async () => ({ error: { detail: 'secret internals' } }) }) }); const u = await signupVerified(ctx, 'pf@example.test');
  await deliver(ctx, subEvent('subscription.created', { at: at(ctx, 0), userId: u.userId })); const r = await call(ctx, 'POST', '/billing/portal', {}, { cookie: u.cookie }); assert.equal(r.status, 502); assert.ok(!JSON.stringify(r.body).includes('secret internals'));
});

/* ---------- reconciliation ---------- */
test('reconciliation logs discrepancies for review and changes nothing', async () => {
  const ctx = makeCtx(); const u = await signupVerified(ctx, 'rc@example.test'); await deliver(ctx, subEvent('subscription.created', { at: at(ctx, 0), userId: u.userId }));
  ctx.provider.getSubscription = async () => ({ providerId: 'sub_1', customerId: 'ctm_1', status: 'canceled', priceIds: [PRICE.pro.month], periodEnd: '2027-01-09T00:00:00Z', scheduledChange: null });
  const r = await reconcile(ctx); assert.equal(r.checked, 1); assert.deepEqual(r.discrepancies.map((d) => d.field), ['status']); assert.equal(r.discrepancies[0].local, 'active'); assert.equal(r.discrepancies[0].remote, 'canceled');
  assert.equal((await ctx.store.getSubscription('paddle', 'sub_1')).status, 'active', 'local state untouched'); assert.ok(ctx.store._state.audit.some((a) => a.type === 'reconcile_discrepancy'));
  ctx.provider.getSubscription = async () => ({ providerId: 'sub_1', customerId: 'ctm_1', status: 'active', priceIds: [PRICE.pro.month], periodEnd: '2027-01-09T00:00:00Z', scheduledChange: null }); assert.deepEqual((await reconcile(ctx)).discrepancies, []);
});
test('adapter: getSubscription and portal use the sandbox API host; live host only when PADDLE_ENV=live', async () => {
  const { HOSTS } = require('../lib/billing/paddle'); assert.equal(HOSTS.sandbox, 'https://sandbox-api.paddle.com'); assert.equal(HOSTS.live, 'https://api.paddle.com'); assert.equal(makeCtx().provider.baseUrl, HOSTS.sandbox);
});
run('billing');

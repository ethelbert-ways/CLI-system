'use strict';
/* Shared test fixtures. Everything here is FAKE: sandbox-looking placeholder credentials, a fake clock, a fake fetch. No network, no real keys. */
const { createContext } = require('../lib/context');
const { createMemoryStore } = require('../lib/store/memory');
const { createMailer } = require('../lib/email');
const { handle, handlePaddleWebhook } = require('../lib/api/handler');
const { sign } = require('../lib/billing/paddle');
const plans = require('../js/data/plans.js');

const SECRET = 'pdl_ntfset_TEST_ONLY_not_a_real_secret';
const TEST_ENV = { CLI_ENV: 'test', PADDLE_ENV: 'sandbox', PADDLE_API_KEY: 'pdl_sdbx_apikey_TEST_ONLY', PADDLE_WEBHOOK_SECRET: SECRET, PADDLE_CLIENT_TOKEN: 'test_TESTONLYclienttoken', APP_URL: 'http://localhost:3000', SESSION_DAYS: '30' };
const PRICE = { casual: { month: 'pri_test_casual_m', year: 'pri_test_casual_y' }, pro: { month: 'pri_test_pro_m', year: 'pri_test_pro_y' }, premium: { month: 'pri_test_prem_m', year: 'pri_test_prem_y' } };

function configuredCatalogue() {
  const cat = JSON.parse(JSON.stringify(plans.catalogue)); let n = 100;
  cat.prices.forEach((p) => { if (p.environment === 'sandbox') { p.currency = 'USD'; p.amountMinor = n += 100; p.providerPriceId = PRICE[p.plan][p.interval]; p.status = 'CONFIGURED'; } });
  return cat;
}
function makeCtx(o) {
  o = o || {}; const clock = o.clock || { ms: Date.parse('2026-12-09T10:00:00.000Z') }; const now = () => new Date(clock.ms);
  const calls = [];
  const fetchFake = o.fetch || (async (url, init) => { calls.push({ url, init }); if (/portal-sessions/.test(url)) return { ok: true, status: 200, json: async () => ({ data: { urls: { general: { overview: 'https://sandbox-customer-portal.paddle.com/cpl_TEST?token=TEMP' }, subscriptions: [{ id: 'sub_1', cancel_subscription: 'https://x/cancel', update_subscription_payment_method: 'https://x/pay' }] } } }) }; return { ok: true, status: 200, json: async () => ({}) }; });
  const env = Object.assign({}, TEST_ENV, o.env || {});
  const store = o.store || createMemoryStore({ clock: now });
  const catalogue = o.catalogue || configuredCatalogue();
  const mailer = createMailer(require('../lib/config').load(env));
  const ctx = createContext({ env, store, now, catalogue, fetch: fetchFake, mailer, limits: o.limits });
  ctx.clock = clock; ctx.calls = calls; ctx.advance = (ms) => { clock.ms += ms; };
  return ctx;
}
function cookieFrom(res) { const c = res.headers && res.headers['set-cookie']; const m = c && /cli_session=([^;]*)/.exec(c); return m && m[1] ? 'cli_session=' + m[1] : null; }
async function call(ctx, method, path, body, o) {
  o = o || {}; const [pathname, qs] = path.split('?'); const query = Object.fromEntries(new URLSearchParams(qs || ''));
  const headers = Object.assign({ 'x-cli-request': '1' }, o.headers || {}); if (o.cookie) headers.cookie = o.cookie; if (o.bearer) headers.authorization = 'Bearer ' + o.bearer;
  const res = await handle(ctx, { method, path: pathname, query, headers, rawBody: body === undefined ? '' : (typeof body === 'string' ? body : JSON.stringify(body)), ip: o.ip || '10.0.0.1' });
  res.cookie = cookieFrom(res); return res;
}
async function signup(ctx, email, o) {
  o = o || {}; email = email || 'learner@example.test';
  const r = await call(ctx, 'POST', '/auth/signup', { email, password: o.password || 'correct horse battery', acceptTerms: true, deviceLabel: o.label || 'Test Laptop', platform: o.platform || 'web' }, { ip: o.ip });
  if (r.status !== 201) throw new Error('signup failed: ' + JSON.stringify(r.body));
  return { cookie: r.cookie, userId: r.body.user.id, email, res: r };
}
async function signupVerified(ctx, email, o) {
  const u = await signup(ctx, email, o); const mail = ctx.mailer.last(); const tok = /token=([A-Za-z0-9_\-%]+)/.exec(mail.text)[1];
  const v = await call(ctx, 'POST', '/auth/verify-email', { token: decodeURIComponent(tok) }); if (v.status !== 200) throw new Error('verify failed ' + JSON.stringify(v.body)); return u;
}
/* ---- Paddle fixtures built from the documented payload shapes ---- */
let seq = 0;
function subEvent(type, o) {
  o = o || {}; seq++;
  return { event_id: o.eventId || 'evt_' + String(seq).padStart(6, '0'), event_type: type, occurred_at: o.at || new Date(Date.now()).toISOString(), notification_id: 'ntf_' + seq,
    data: { id: o.sub || 'sub_1', status: o.status || 'active', customer_id: o.customer || 'ctm_1', currency_code: o.currency || 'USD', collection_mode: 'automatic', billing_cycle: { interval: o.interval || 'month', frequency: 1 },
      current_billing_period: { starts_at: o.start || '2026-12-09T00:00:00Z', ends_at: o.end || '2027-01-09T00:00:00Z' }, scheduled_change: o.scheduled === undefined ? null : o.scheduled, canceled_at: o.canceledAt || null,
      items: [{ status: 'active', quantity: 1, price: { id: o.price || PRICE.pro.month, product_id: 'pro_test' } }], custom_data: o.userId ? { cli_user_id: o.userId } : (o.customData === undefined ? null : o.customData) } };
}
function txnEvent(type, o) {
  o = o || {}; seq++;
  return { event_id: o.eventId || 'evt_' + String(seq).padStart(6, '0'), event_type: type, occurred_at: o.at, notification_id: 'ntf_' + seq,
    data: { id: o.txn || 'txn_1', status: o.status || 'completed', customer_id: o.customer || 'ctm_1', subscription_id: o.sub === undefined ? 'sub_1' : o.sub, origin: o.origin || 'web', currency_code: 'USD', billed_at: o.billedAt || o.at,
      items: [{ price: { id: o.price || PRICE.pro.month } }], details: { totals: { grand_total: o.total || '500' } }, custom_data: o.userId ? { cli_user_id: o.userId } : null } };
}
function adjEvent(type, o) {
  o = o || {}; seq++;
  return { event_id: o.eventId || 'evt_' + String(seq).padStart(6, '0'), event_type: type, occurred_at: o.at, notification_id: 'ntf_' + seq,
    data: { id: o.adj || 'adj_1', action: o.action || 'refund', type: o.type || 'full', status: o.status || 'approved', transaction_id: o.txn || 'txn_1', subscription_id: o.sub === undefined ? 'sub_1' : o.sub, customer_id: o.customer || 'ctm_1', currency_code: 'USD' } };
}
function signedRequest(ctx, payload, o) {
  o = o || {}; const raw = o.raw != null ? o.raw : JSON.stringify(payload); const ts = String(o.ts != null ? o.ts : Math.floor(ctx.clock.ms / 1000));
  const h1 = o.h1 != null ? o.h1 : sign(o.secret || SECRET, ts, raw);
  return { raw, headers: o.noHeader ? {} : { 'Paddle-Signature': `ts=${ts};h1=${h1}` } };
}
async function deliver(ctx, payload, o) { const r = signedRequest(ctx, payload, o); return handlePaddleWebhook(ctx, r.raw, r.headers); }
/* events are timestamped relative to the fake clock so ordering is deterministic */
const at = (ctx, minutes) => new Date(ctx.clock.ms + minutes * 60000).toISOString();
module.exports = { makeCtx, call, signup, signupVerified, subEvent, txnEvent, adjEvent, deliver, signedRequest, at, PRICE, SECRET, TEST_ENV, configuredCatalogue, cookieFrom };

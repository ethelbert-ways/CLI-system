'use strict';
/* Neutral HTTP handler: handle(ctx, req) -> {status, headers, body}. Used by Vercel functions, the local dev server and the tests, so all three behave identically.
   req: {method, path (without /api), query, headers (lower-case), rawBody (string), ip} */
const auth = require('../auth');
const sync = require('../sync');
const billing = require('../billing/service');
const lifecycle = require('../billing/lifecycle');
const biz = require('../../js/data/business.js');
const plans = require('../../js/data/plans.js');
const { HttpError, newId, sha256hex } = require('../util');

const COOKIE = 'cli_session';
function readCookie(h, name) { const m = String(h || '').split(/;\s*/).map((p) => p.split('=')).find((p) => p[0] === name); return m ? decodeURIComponent(m.slice(1).join('=')) : null; }
function sessionCookie(ctx, token, maxAgeSec) {
  const secure = /^https:/.test(ctx.config.appUrl) ? '; Secure' : '';
  return `${COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/api; Max-Age=${maxAgeSec}${secure}`;
}
const json = (status, body, headers) => ({ status, body, headers: Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }, headers || {}) });
function parseBody(req) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'DELETE') return {};
  if (!req.rawBody) return {};
  if (req.rawBody.length > 1_500_000) throw new HttpError(413, 'too_large', 'Request body too large.');
  try { const b = JSON.parse(req.rawBody); if (b === null || typeof b !== 'object' || Array.isArray(b)) throw 0; return b; } catch (e) { throw new HttpError(400, 'invalid_json', 'Request body must be a JSON object.'); }
}
function originOk(ctx, req) {
  const o = req.headers.origin; if (!o) return true;
  try { const u = new URL(ctx.config.appUrl); if (o === u.origin) return true; } catch (e) {}
  return ctx.config.env !== 'production' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);
}
const publicConfig = (ctx) => {
  const ready = biz.readiness(); const mode = ctx.billing.mode;
  return { app: 'CLI', environment: ctx.config.env, billing: { mode, checkoutAvailable: billing.canCheckout(ctx), paddleEnvironment: ctx.environment, liveEnabled: ctx.config.paddle.liveEnabled && mode === 'live' },
    legal: { ready: ready.ready, draft: !ready.ready, missing: ready.missing, notes: ready.notes, versions: biz.business.versions },
    plans: { order: ctx.catalogue.order, enforced: !!ctx.catalogue.enforced, notConfigured: plans.notConfigured({ prices: ctx.catalogue.prices }).length }, email: { provider: ctx.config.email.provider } };
};

async function route(ctx, req, b, a) {
  const m = req.method, p = req.path.replace(/\/+$/, '') || '/', ip = req.ip || 'unknown';
  const need = () => { if (!a) throw new HttpError(401, 'unauthenticated', 'Please sign in.'); return a; };
  if (m === 'GET' && p === '/health') return json(200, { ok: true, store: ctx.store.kind });
  if (m === 'GET' && p === '/config') return json(200, publicConfig(ctx));

  if (m === 'POST' && p === '/auth/signup') { const r = await auth.signup(ctx, b, ip); return json(201, { user: r.user, device: r.device }, { 'set-cookie': sessionCookie(ctx, r.token, ctx.config.sessionDays * 86400) }); }
  if (m === 'POST' && p === '/auth/login') { const r = await auth.login(ctx, b, ip); return json(200, { user: r.user, device: r.device }, { 'set-cookie': sessionCookie(ctx, r.token, ctx.config.sessionDays * 86400) }); }
  if (m === 'POST' && p === '/auth/logout') { if (a) await auth.logout(ctx, a); return json(200, { ok: true }, { 'set-cookie': sessionCookie(ctx, '', 0) }); }
  if (m === 'GET' && p === '/auth/me') { if (!a) return json(200, { user: null }); return json(200, { user: auth.publicUser(a.user), device: { id: a.device.id, label: a.device.label, platform: a.device.platform } }); }
  if (m === 'POST' && p === '/auth/request-verification') return json(200, await auth.requestVerification(ctx, need()));
  if (m === 'POST' && p === '/auth/verify-email') return json(200, await auth.verifyEmail(ctx, b.token));
  if (m === 'POST' && p === '/auth/recover') return json(202, await auth.requestRecovery(ctx, b, ip));
  if (m === 'POST' && p === '/auth/reset') return json(200, await auth.resetPassword(ctx, b, ip));
  if (m === 'POST' && p === '/auth/change-password') return json(200, await auth.changePassword(ctx, need(), b));

  if (m === 'GET' && p === '/devices') return json(200, { devices: await auth.listDevices(ctx, need()) });
  let mm = p.match(/^\/devices\/([^/]+)$/); if (m === 'DELETE' && mm) return json(200, await auth.revokeDevice(ctx, need(), decodeURIComponent(mm[1])));

  if (m === 'GET' && p === '/account/export') { const x = await ctx.store.exportUser(need().user.id); await ctx.store.addAudit({ userId: a.user.id, type: 'data_exported', meta: {} }); return json(200, x, { 'content-disposition': 'attachment; filename="cli-account-export.json"' }); }
  if (m === 'POST' && p === '/account/delete') { const r = await auth.deleteAccount(ctx, need(), b); return json(200, r, { 'set-cookie': sessionCookie(ctx, '', 0) }); }

  if (m === 'GET' && p === '/consents') return json(200, { consents: await ctx.store.listConsents(need().user.id), current: biz.business.versions });
  if (m === 'POST' && p === '/consents') {
    need(); const kind = b.kind;
    if (kind === 'marketing') { await ctx.store.addConsent({ id: newId('con'), userId: a.user.id, userRef: sha256hex(a.user.id), kind, version: 'marketing-1', granted: b.granted === true, context: 'settings', at: ctx.now() }); return json(200, { kind, granted: b.granted === true }); }
    if (['terms', 'privacy'].includes(kind)) { if (b.version !== biz.business.versions[kind]) throw new HttpError(409, 'policy_version_changed', 'Not the current version.'); await ctx.store.addConsent({ id: newId('con'), userId: a.user.id, userRef: sha256hex(a.user.id), kind, version: b.version, granted: true, context: 'settings', at: ctx.now() }); return json(200, { kind, version: b.version }); }
    throw new HttpError(400, 'invalid_request', 'Unknown consent kind.');
  }

  if (m === 'GET' && p === '/sync') { const r = await sync.pull(ctx, need().user, req.query.since, req.query.limit); return json(200, r); }
  if (m === 'POST' && p === '/sync') { need(); return json(200, await sync.push(ctx, a.user, a.device, b)); }
  if (m === 'GET' && p === '/sync/conflicts') return json(200, { conflicts: await sync.conflicts(ctx, need().user) });
  mm = p.match(/^\/sync\/conflicts\/([^/]+)\/resolve$/); if (m === 'POST' && mm) { need(); return json(200, await sync.resolve(ctx, a.user, a.device, decodeURIComponent(mm[1]), b.resolution)); }

  if (m === 'GET' && p === '/billing/status') return json(200, await billing.status(ctx, need().user));
  if (m === 'POST' && p === '/billing/checkout') return json(200, await billing.startCheckout(ctx, need().user, b));
  if (m === 'POST' && p === '/billing/portal') return json(200, await billing.portal(ctx, need().user));

  if (m === 'GET' && p === '/dev/outbox' && ['development', 'test'].includes(ctx.config.env) && ctx.config.email.provider === 'preview') return json(200, { messages: ctx.mailer.outbox.slice(-20) });
  throw new HttpError(404, 'not_found', 'No such API route.');
}

async function handle(ctx, req) {
  try {
    req.headers = req.headers || {}; req.query = req.query || {};
    if (!req.path.startsWith('/')) req.path = '/' + req.path;
    const b = parseBody(req);
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      if (!originOk(ctx, req)) throw new HttpError(403, 'bad_origin', 'Cross-site request refused.');
      if (req.headers['x-cli-request'] !== '1') throw new HttpError(403, 'missing_header', 'Missing X-CLI-Request header.');
    }
    const bearer = /^Bearer (.+)$/i.exec(req.headers.authorization || ''); const token = (bearer && bearer[1]) || readCookie(req.headers.cookie, COOKIE);
    const a = await auth.authenticate(ctx, token);
    return await route(ctx, req, b, a);
  } catch (e) {
    if (e instanceof HttpError) { const h = {}; if (e.status === 429 && e.extra) h['retry-after'] = String(e.extra.retryAfterSeconds); return json(e.status, { error: { code: e.code, message: e.message, details: e.extra || undefined } }, h); }
    console.error('[api] unexpected error:', e && e.message);      /* message only: never request bodies, tokens or secrets */
    return json(500, { error: { code: 'server_error', message: 'Something went wrong. Please try again.' } });
  }
}

/* Paddle webhook. Needs the UNMODIFIED raw body, so it is its own entry point (api/webhooks/paddle.mjs). */
async function handlePaddleWebhook(ctx, rawBody, headers) {
  const h = {}; for (const k of Object.keys(headers || {})) h[k.toLowerCase()] = headers[k];
  const hdr = { 'content-type': 'application/json', 'cache-control': 'no-store' };
  if (!['sandbox', 'live'].includes(ctx.billing.mode)) return { status: 503, headers: hdr, body: { error: 'billing_not_enabled' } };
  const v = ctx.provider.verifyWebhook(rawBody, h);
  if (!v.ok) { return { status: v.reason === 'webhook_secret_not_configured' ? 503 : 400, headers: hdr, body: { error: 'invalid_signature', reason: v.reason } }; }
  const ev = ctx.provider.normalizeEvent(v.payload); if (!ev) return { status: 400, headers: hdr, body: { error: 'invalid_event' } };
  try { const r = await lifecycle.processEvent(ctx, ev); return { status: 200, headers: hdr, body: { received: true, duplicate: r.duplicate, outcome: r.outcome } }; }
  catch (e) { console.error('[webhook] processing failed for', ev.type, ev.id, e && e.message); return { status: 500, headers: hdr, body: { error: 'processing_failed' } }; }
}
module.exports = { handle, handlePaddleWebhook, publicConfig, COOKIE };

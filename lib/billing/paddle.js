'use strict';
/* Paddle Billing adapter (the ONLY file that knows Paddle's wire formats). Everything else uses the neutral shapes below.
   Verified against Paddle's official developer docs on 2026-12-08: webhook signature scheme, event names, subscription statuses,
   scheduled_change, adjustment actions/statuses, portal sessions, sandbox vs live API hosts.
   NOT verified against a live sandbox delivery: field-level payloads here follow the documented shapes; fixtures in tests are hand-built from the docs.
   Item still to confirm against a real sandbox event before go-live: transaction totals field location, adjustment `type` field. */
const { crypto, safeEqual } = require('../util');

const HOSTS = { sandbox: 'https://sandbox-api.paddle.com', live: 'https://api.paddle.com' };
const SUB_STATUS = ['active', 'canceled', 'past_due', 'paused', 'trialing'];
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };

function parseSignatureHeader(h) {
  const out = { ts: null, h1: [] };
  String(h || '').split(';').forEach((part) => { const i = part.indexOf('='); if (i < 0) return; const k = part.slice(0, i).trim(), v = part.slice(i + 1).trim(); if (k === 'ts') out.ts = v; else if (k === 'h1') out.h1.push(v); });
  return out;
}
/* signed payload = `${ts}:${rawBody}` with HMAC-SHA256 keyed by the endpoint secret key (pdl_ntfset_...) */
function sign(secret, ts, rawBody) { return crypto.createHmac('sha256', secret).update(ts + ':' + rawBody).digest('hex'); }

function createPaddleProvider(config, deps) {
  deps = deps || {};
  const p = config.paddle, env = p.environment, base = HOSTS[env] || HOSTS.sandbox;
  const fetchImpl = deps.fetch || (typeof fetch === 'function' ? fetch : null);
  const nowMs = () => (deps.now ? deps.now() : new Date()).getTime();

  function verifyWebhook(rawBody, headers) {
    if (!p.webhookSecret) return { ok: false, reason: 'webhook_secret_not_configured' };
    if (typeof rawBody !== 'string') return { ok: false, reason: 'raw_body_required' };
    const sig = parseSignatureHeader(headers && (headers['paddle-signature'] || headers['Paddle-Signature']));
    if (!sig.ts || !sig.h1.length) return { ok: false, reason: 'malformed_signature_header' };
    const tsNum = Number(sig.ts); if (!Number.isFinite(tsNum)) return { ok: false, reason: 'malformed_signature_header' };
    if (p.toleranceSeconds > 0 && Math.abs(nowMs() - tsNum * 1000) > p.toleranceSeconds * 1000) return { ok: false, reason: 'timestamp_outside_tolerance' };
    const expected = sign(p.webhookSecret, sig.ts, rawBody);
    if (!sig.h1.some((h) => safeEqual(h, expected))) return { ok: false, reason: 'signature_mismatch' };
    let payload; try { payload = JSON.parse(rawBody); } catch (e) { return { ok: false, reason: 'invalid_json' }; }
    return { ok: true, payload };
  }

  function normalizeEvent(payload) {
    if (!payload || typeof payload.event_id !== 'string' || typeof payload.event_type !== 'string') return null;
    const ev = { provider: 'paddle', id: payload.event_id, type: payload.event_type, occurredAt: payload.occurred_at || null, kind: 'other', environment: env };
    const d = payload.data || {}, type = payload.event_type;
    if (/^subscription\./.test(type)) {
      const items = Array.isArray(d.items) ? d.items.filter((i) => !i.status || i.status !== 'inactive') : [];
      ev.kind = 'subscription';
      ev.subscription = { providerId: d.id, customerId: d.customer_id, status: SUB_STATUS.includes(d.status) ? d.status : 'unknown', rawStatus: d.status,
        priceIds: items.map((i) => i.price && i.price.id).filter(Boolean), productIds: items.map((i) => (i.price && i.price.product_id) || (i.product && i.product.id)).filter(Boolean),
        currency: d.currency_code || null, interval: (d.billing_cycle && d.billing_cycle.interval) || null,
        periodStart: (d.current_billing_period && d.current_billing_period.starts_at) || null, periodEnd: (d.current_billing_period && d.current_billing_period.ends_at) || null,
        scheduledChange: d.scheduled_change ? { action: d.scheduled_change.action, effectiveAt: d.scheduled_change.effective_at || null } : null,
        canceledAt: d.canceled_at || null, customData: d.custom_data || null };
    } else if (/^transaction\./.test(type)) {
      const items = Array.isArray(d.items) ? d.items : [];
      const totals = d.details && d.details.totals; const total = totals && totals.grand_total != null ? totals.grand_total : (totals && totals.total != null ? totals.total : null);
      ev.kind = 'transaction';
      ev.transaction = { providerId: d.id, subscriptionId: d.subscription_id || null, customerId: d.customer_id || null, status: d.status || 'unknown', origin: d.origin || null, currency: d.currency_code || null,
        totalMinor: total == null ? null : num(total), priceIds: items.map((i) => i.price && i.price.id).filter(Boolean), billedAt: d.billed_at || null, customData: d.custom_data || null };
    } else if (/^adjustment\./.test(type)) {
      ev.kind = 'adjustment';
      ev.adjustment = { providerId: d.id, transactionId: d.transaction_id || null, subscriptionId: d.subscription_id || null, customerId: d.customer_id || null, action: d.action || 'unknown', type: d.type || null, status: d.status || 'unknown', currency: d.currency_code || null };
    }
    return ev;
  }

  /* Parameters for Paddle.js in the browser. Only the public client-side token is included. Price comes from the SERVER catalogue. */
  function checkoutConfig({ priceId, customerEmail, customData }) {
    return { provider: 'paddle', environment: env, clientToken: p.clientToken, items: [{ priceId, quantity: 1 }], customer: customerEmail ? { email: customerEmail } : undefined, customData: customData || undefined };
  }

  async function api(method, path, body) {
    if (!p.apiKey) { const e = new Error('Paddle API key is not configured'); e.code = 'provider_not_configured'; throw e; }
    if (!fetchImpl) throw new Error('no fetch available');
    const res = await fetchImpl(base + path, { method, headers: { Authorization: 'Bearer ' + p.apiKey, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    let json = null; try { json = await res.json(); } catch (e) {}
    if (!res.ok) { const e = new Error('Paddle API ' + method + ' ' + path.replace(/\/[^/]*$/, '/…') + ' failed with status ' + res.status); e.code = 'provider_error'; e.status = res.status; throw e; }
    return json;
  }
  /* Customer portal: links are temporary and authenticated for that customer, so they are returned to the caller and never stored. */
  async function createPortalSession(customerId, subscriptionIds) {
    const r = await api('POST', '/customers/' + encodeURIComponent(customerId) + '/portal-sessions', subscriptionIds && subscriptionIds.length ? { subscription_ids: subscriptionIds } : {});
    const u = r && r.data && r.data.urls; const url = u && u.general && u.general.overview;
    if (!url) { const e = new Error('Paddle portal session response had no overview link'); e.code = 'provider_error'; throw e; }
    const subs = (u.subscriptions || []).map((s) => ({ id: s.id, cancelUrl: s.cancel_subscription || null, updatePaymentUrl: s.update_subscription_payment_method || null }));
    return { url, subscriptions: subs };
  }
  async function getSubscription(id) {
    const r = await api('GET', '/subscriptions/' + encodeURIComponent(id));
    return r && r.data ? normalizeEvent({ event_id: 'reconcile', event_type: 'subscription.updated', occurred_at: r.data.updated_at || null, data: r.data }).subscription : null;
  }
  return { name: 'paddle', environment: env, baseUrl: base, verifyWebhook, normalizeEvent, checkoutConfig, createPortalSession, getSubscription, _sign: sign };
}
module.exports = { createPaddleProvider, parseSignatureHeader, sign, HOSTS };

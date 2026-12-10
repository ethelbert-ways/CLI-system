'use strict';
/* Provider-independent subscription lifecycle. Consumes NEUTRAL events (see paddle.js normalizeEvent) and keeps local state:
   - idempotent: every event id is recorded; a repeated delivery is acknowledged without being applied twice;
   - order-safe: each stored row remembers the occurred_at of the newest event applied; an older event never overwrites newer state;
   - access is DERIVED from stored state (subscription status + adjustments), never from a single event or a browser redirect;
   - entitlements are recomputed after every change, so delayed or out-of-order events converge to the same result. */
const plans = require('../../js/data/plans.js');
const E = require('../../js/entitlements.js');
const { newId } = require('../util');

const DONE = ['processed', 'ignored', 'stale', 'unlinked', 'unmapped_price'];
const rank = (cat, id) => cat.order.indexOf(id);

function mapPrice(ctx, priceIds) {
  for (const id of priceIds || []) { const m = plans.findByProviderPrice(id, { provider: 'paddle', environment: ctx.environment, prices: ctx.catalogue.prices }); if (m) return Object.assign({ priceId: id }, m); }
  return null;
}
/* Why (if at all) a subscription's access is revoked by adjustments. Only the most recent transaction counts, so refunding an old invoice does not cut off a current period. */
function revocation(adjs, txns) {
  const live = (a) => a.status === 'approved';
  const reversed = new Set(adjs.filter((a) => a.action === 'chargeback_reverse' && live(a)).map((a) => a.providerTransactionId));
  const latest = txns.slice().sort((a, b) => Date.parse(b.billedAt || b.lastEventAt) - Date.parse(a.billedAt || a.lastEventAt))[0];
  const matters = (a) => !latest || !a.providerTransactionId || a.providerTransactionId === latest.providerTransactionId || !txns.some((t) => t.providerTransactionId === a.providerTransactionId);
  const cb = adjs.some((a) => a.action === 'chargeback' && live(a) && !reversed.has(a.providerTransactionId) && matters(a));
  if (cb) return 'chargeback';
  if (adjs.some((a) => a.action === 'refund' && a.type === 'full' && live(a) && matters(a))) return 'refunded';
  return null;
}
function grants(ctx, sub, adjs, txns, now) {
  const plan = sub.planId && ctx.catalogue.plans[sub.planId];
  if (!plan || !plan.paid) return { grant: false, reason: 'plan_not_recognised' };
  const rev = revocation(adjs, txns); if (rev) return { grant: false, reason: rev };
  if (sub.status === 'active' && sub.scheduledChange && sub.scheduledChange.action === 'cancel' && sub.scheduledChange.effectiveAt && Date.parse(sub.scheduledChange.effectiveAt) <= now) return { grant: false, reason: 'expired', status: 'expired' };
  if (!E.grantsPaid(sub.status, ctx.catalogue.policy)) return { grant: false, reason: sub.status };
  return { grant: true };
}
async function recompute(ctx, userId) {
  const now = ctx.now().getTime(), subs = (await ctx.store.listSubscriptionsForUser(userId)).filter((s) => s.environment === ctx.environment);
  let best = null, why = null, shownStatus = 'free';
  for (const s of subs) {
    const g = grants(ctx, s, await ctx.store.listAdjustmentsForSubscription('paddle', s.providerSubscriptionId), await ctx.store.listTransactionsForSubscription('paddle', s.providerSubscriptionId), now);
    if (g.grant) { if (!best || rank(ctx.catalogue, s.planId) > rank(ctx.catalogue, best.planId)) best = s; }
    else { why = why || g.reason; const st = g.status || s.status; if (['past_due', 'paused'].includes(st) || shownStatus === 'free') shownStatus = st; }
  }
  const prev = await ctx.store.getEntitlement(userId);
  const next = best ? { planId: best.planId, status: best.status, sourceSubscriptionId: best.providerSubscriptionId, reason: null } : { planId: 'free', status: shownStatus, sourceSubscriptionId: null, reason: why };
  await ctx.store.setEntitlement(Object.assign({ userId }, next));
  const from = prev ? prev.planId : 'free';
  return { from, to: next.planId, reason: next.reason, changed: from !== next.planId };
}

async function resolveUser(ctx, customerId, customData) {
  if (!customerId) return null;
  let link = await ctx.store.getCustomerLink('paddle', customerId), userId = link && link.userId;
  if (!userId && customData && typeof customData.cli_user_id === 'string') { const u = await ctx.store.getUser(customData.cli_user_id); if (u) userId = u.id; }
  if (!link || (!link.userId && userId)) { link = await ctx.store.linkCustomer({ provider: 'paddle', customerId, userId: userId || null, environment: ctx.environment }); userId = link.userId; }
  return userId || null;
}
async function mail(ctx, userId, template, data) { if (!userId) return; const u = await ctx.store.getUser(userId); if (u) { try { await ctx.mailer.send(template, u.email, data); } catch (e) {} } }
const planName = (ctx, id) => (ctx.catalogue.plans[id] ? ctx.catalogue.plans[id].name : 'your');

async function onSubscription(ctx, ev) {
  const s = ev.subscription;
  if (!s.providerId || !s.customerId) return { outcome: 'ignored', detail: 'subscription event without ids' };
  if (s.status === 'unknown') return { outcome: 'ignored', detail: 'unsupported subscription status ' + s.rawStatus };
  const m = mapPrice(ctx, s.priceIds), userId = await resolveUser(ctx, s.customerId, s.customData), old = await ctx.store.getSubscription('paddle', s.providerId);
  const r = await ctx.store.upsertSubscription({ provider: 'paddle', providerSubscriptionId: s.providerId, userId, providerCustomerId: s.customerId, environment: ctx.environment, planId: m ? m.plan : null,
    interval: m ? m.interval : (['month', 'year'].includes(s.interval) ? s.interval : null), status: s.status, providerPriceId: m ? m.priceId : (s.priceIds[0] || null), providerProductId: s.productIds[0] || null,
    currency: s.currency, currentPeriodStart: s.periodStart, currentPeriodEnd: s.periodEnd, scheduledChange: s.scheduledChange, canceledAt: s.canceledAt, lastEventId: ev.id, lastEventAt: ev.occurredAt });
  if (!r.applied) { const lu = userId || (r.row && r.row.userId); if (lu) await recompute(ctx, lu); return { outcome: 'stale', detail: 'older than stored state' }; }   // a late event may still have linked the customer: re-derive access
  const row = r.row, uid = row.userId;
  if (!uid) return { outcome: 'unlinked', detail: 'customer not linked to a CLI account yet; state stored' };
  const ent = await recompute(ctx, uid), pn = planName(ctx, row.planId);
  const wasPaid = old && ['active', 'trialing'].includes(old.status) && !(old.scheduledChange && old.scheduledChange.action === 'cancel' && Date.parse(old.scheduledChange.effectiveAt) <= ctx.now().getTime());
  if (row.planId && ['active', 'trialing'].includes(row.status) && !wasPaid && (!old || old.status !== row.status)) await mail(ctx, uid, 'subscription_activated', { planName: pn, interval: row.interval, amountText: ctx.priceText && ctx.priceText(row) });
  else if (old && old.planId && row.planId && old.planId !== row.planId) await mail(ctx, uid, 'plan_changed', { planName: pn, fromPlan: planName(ctx, old.planId) });
  if (row.status === 'past_due' && (!old || old.status !== 'past_due')) await mail(ctx, uid, 'payment_failed', { planName: pn });
  const cancelNow = row.status === 'canceled' && (!old || old.status !== 'canceled'), cancelSched = row.scheduledChange && row.scheduledChange.action === 'cancel' && !(old && old.scheduledChange && old.scheduledChange.action === 'cancel');
  if (cancelNow || cancelSched) await mail(ctx, uid, 'subscription_canceled', { planName: pn, endsAt: row.scheduledChange && row.scheduledChange.effectiveAt ? row.scheduledChange.effectiveAt.slice(0, 10) : (row.status === 'canceled' ? null : null) });
  if (ent.changed && ent.to === 'free' && ['past_due', 'paused', 'expired'].includes(ent.reason)) await mail(ctx, uid, 'access_changed', { planName: 'Free', reason: ent.reason.replace('_', ' ') });
  await ctx.store.addAudit({ userId: uid, type: 'subscription_' + ev.type.split('.')[1], meta: { plan: row.planId, status: row.status, interval: row.interval } });
  return { outcome: m ? 'processed' : 'unmapped_price', detail: m ? null : 'price id not in catalogue: no access granted' };
}
async function onTransaction(ctx, ev) {
  const t = ev.transaction; if (!t.providerId) return { outcome: 'ignored', detail: 'transaction event without id' };
  const userId = await resolveUser(ctx, t.customerId, t.customData);
  const r = await ctx.store.upsertTransaction({ provider: 'paddle', providerTransactionId: t.providerId, providerSubscriptionId: t.subscriptionId, providerCustomerId: t.customerId, userId, environment: ctx.environment,
    status: t.status, currency: t.currency, totalMinor: t.totalMinor, providerPriceIds: t.priceIds, billedAt: t.billedAt, lastEventId: ev.id, lastEventAt: ev.occurredAt });
  if (!r.applied) { const lu = userId || (r.row && r.row.userId); if (lu) await recompute(ctx, lu); return { outcome: 'stale', detail: 'older than stored state' }; }
  const uid = r.row.userId; if (!uid) return { outcome: 'unlinked', detail: 'transaction stored; customer not linked yet' };
  await recompute(ctx, uid);
  if (ev.type === 'transaction.completed' && t.origin === 'subscription_recurring') { const sub = t.subscriptionId && await ctx.store.getSubscription('paddle', t.subscriptionId); await mail(ctx, uid, 'renewal_status', { planName: planName(ctx, sub && sub.planId), nextDate: sub && sub.currentPeriodEnd ? sub.currentPeriodEnd.slice(0, 10) : null }); }
  if (ev.type === 'transaction.payment_failed') await ctx.store.addAudit({ userId: uid, type: 'payment_failed', meta: { transaction: t.providerId } });
  return { outcome: 'processed' };
}
async function onAdjustment(ctx, ev) {
  const a = ev.adjustment; if (!a.providerId) return { outcome: 'ignored', detail: 'adjustment event without id' };
  const r = await ctx.store.upsertAdjustment({ provider: 'paddle', providerAdjustmentId: a.providerId, providerTransactionId: a.transactionId, providerSubscriptionId: a.subscriptionId, providerCustomerId: a.customerId, environment: ctx.environment, action: a.action, type: a.type, status: a.status, currency: a.currency, lastEventId: ev.id, lastEventAt: ev.occurredAt });
  if (!r.applied) return { outcome: 'stale', detail: 'older than stored state' };
  let uid = null; const link = a.customerId && await ctx.store.getCustomerLink('paddle', a.customerId); uid = link && link.userId;
  if (!uid && a.subscriptionId) { const s = await ctx.store.getSubscription('paddle', a.subscriptionId); uid = s && s.userId; }
  if (!uid && a.transactionId) { const t = await ctx.store.getTransaction('paddle', a.transactionId); uid = t && t.userId; }
  if (!uid) return { outcome: 'unlinked', detail: 'adjustment stored; user not known yet (access is recomputed when the subscription arrives)' };
  const ent = await recompute(ctx, uid);
  await ctx.store.addAudit({ userId: uid, type: 'adjustment_' + a.action, meta: { status: a.status, adjustmentType: a.type } });
  if (ent.changed && ent.to === 'free' && ['refunded', 'chargeback'].includes(ent.reason)) await mail(ctx, uid, 'access_changed', { planName: 'Free', reason: ent.reason });
  return { outcome: 'processed' };
}

/* Entry point for a VERIFIED event. Returns {duplicate, outcome}. Throws on processing failure so the provider retries. */
async function processEvent(ctx, ev) {
  const begin = await ctx.store.beginWebhookEvent({ provider: 'paddle', eventId: ev.id, type: ev.type, occurredAt: ev.occurredAt, environment: ctx.environment });
  if (!begin.first && DONE.includes(begin.outcome)) return { duplicate: true, outcome: begin.outcome };
  try {
    let res = { outcome: 'ignored', detail: 'event type not used by CLI: ' + ev.type };
    if (!ev.occurredAt || Number.isNaN(Date.parse(ev.occurredAt))) res = { outcome: 'ignored', detail: 'missing occurred_at' };
    else if (ev.kind === 'subscription') res = await onSubscription(ctx, ev);
    else if (ev.kind === 'transaction') res = await onTransaction(ctx, ev);
    else if (ev.kind === 'adjustment') res = await onAdjustment(ctx, ev);
    await ctx.store.finishWebhookEvent('paddle', ev.id, res.outcome, res.detail);
    return { duplicate: false, outcome: res.outcome, detail: res.detail || null };
  } catch (e) { await ctx.store.finishWebhookEvent('paddle', ev.id, 'failed', String(e.message).slice(0, 200)); throw e; }
}
module.exports = { processEvent, recompute, revocation, mapPrice };

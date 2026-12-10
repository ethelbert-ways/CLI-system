'use strict';
/* Provider-independent billing service used by the API. Nothing here trusts the browser: the plan and price are chosen from the SERVER catalogue,
   acceptance of the current Terms and Refund Policy is recorded with version + timestamp, and paid access only ever comes from verified provider events. */
const plans = require('../../js/data/plans.js');
const E = require('../../js/entitlements.js');
const biz = require('../../js/data/business.js');
const { HttpError, newId, sha256hex } = require('../util');

const PENDING_MS = 30 * 60 * 1000;
function subView(ctx, s) {
  if (!s) return null;
  const rec = plans.pricesFor(s.planId, s.interval, { prices: ctx.catalogue.prices, provider: 'paddle', environment: ctx.environment }).filter((p) => p.providerPriceId === s.providerPriceId)[0];
  return { id: s.providerSubscriptionId, planId: s.planId, status: s.status, interval: s.interval, currency: s.currency, currentPeriodStart: s.currentPeriodStart, currentPeriodEnd: s.currentPeriodEnd,
    cancelsAt: s.scheduledChange && s.scheduledChange.action === 'cancel' ? s.scheduledChange.effectiveAt : null, scheduledChange: s.scheduledChange, canceledAt: s.canceledAt, priceText: rec ? plans.format(rec) : 'NOT CONFIGURED' };
}
function canCheckout(ctx) { return ctx.billing.mode === 'sandbox' || ctx.billing.mode === 'live'; }

async function status(ctx, user) {
  const ent = await ctx.store.getEntitlement(user.id), subs = (await ctx.store.listSubscriptionsForUser(user.id)).filter((s) => s.environment === ctx.environment);
  const src = (ent && ent.sourceSubscriptionId && subs.find((s) => s.providerSubscriptionId === ent.sourceSubscriptionId)) || subs.sort((a, b) => Date.parse(b.lastEventAt) - Date.parse(a.lastEventAt))[0] || null;
  let state = ent ? ent.status : 'free', planId = ent ? ent.planId : 'free';
  if (planId === 'free' && !subs.length) {
    const recent = (await ctx.store.listAudit(user.id, 20)).find((a) => a.type === 'checkout_started');
    if (recent && ctx.now().getTime() - Date.parse(recent.createdAt) < PENDING_MS) state = 'pending';
  }
  const sum = E.summary({ status: planId === 'free' ? 'free' : state, planId }, ctx.catalogue);
  return { plan: { id: planId, name: ctx.catalogue.plans[planId].name }, status: state, subscription: subView(ctx, src), enforced: !!ctx.catalogue.enforced, entitlements: sum.rows,
    billing: { mode: ctx.billing.mode, checkoutAvailable: canCheckout(ctx), reasons: canCheckout(ctx) ? [] : ctx.billing.reasons }, accessReason: ent ? ent.reason : null };
}

async function startCheckout(ctx, user, b) {
  b = b || {};
  if (!canCheckout(ctx)) throw new HttpError(503, 'billing_unavailable', 'Payments are not available yet.', { reasons: ctx.billing.reasons });
  if (!user.emailVerifiedAt) throw new HttpError(403, 'email_unverified', 'Confirm your email address before subscribing.');
  const plan = ctx.catalogue.plans[b.planId]; if (!plan || !plan.paid) throw new HttpError(400, 'invalid_plan', 'Choose Casual, Pro or Premium.');
  if (!ctx.catalogue.intervals.includes(b.interval)) throw new HttpError(400, 'invalid_interval', 'Choose monthly or annual billing.');
  const rec = plans.configuredPrice(b.planId, b.interval, { prices: ctx.catalogue.prices, provider: 'paddle', environment: ctx.environment, currency: b.currency || undefined });
  if (!rec) throw new HttpError(503, 'price_not_configured', 'This plan and billing period is not available for purchase yet.');
  const v = biz.business.versions, a = b.accept || {};
  if (a.terms !== true || a.refund !== true) throw new HttpError(400, 'acceptance_required', 'You must tick both boxes to accept the Terms and the Refund & Cancellation Policy.');
  if (a.termsVersion !== v.terms || a.refundVersion !== v.refund) throw new HttpError(409, 'policy_version_changed', 'The Terms or Refund Policy changed. Please review the current versions.', { terms: v.terms, refund: v.refund });
  const live = (await ctx.store.listSubscriptionsForUser(user.id)).filter((s) => s.environment === ctx.environment && ['active', 'trialing', 'past_due', 'paused'].includes(s.status));
  if (live.length) throw new HttpError(409, 'already_subscribed', 'You already have a subscription. Change or cancel it from Manage billing.');
  const at = ctx.now(), ref = sha256hex(user.id);
  for (const kind of ['terms', 'refund']) await ctx.store.addConsent({ id: newId('con'), userId: user.id, userRef: ref, kind, version: v[kind], granted: true, context: 'checkout', at });
  await ctx.store.addAudit({ userId: user.id, type: 'checkout_started', meta: { plan: b.planId, interval: b.interval, currency: rec.currency } });
  const cfg = ctx.provider.checkoutConfig({ priceId: rec.providerPriceId, customerEmail: user.email, customData: { cli_user_id: user.id } });
  return { checkout: cfg, disclosure: { planName: plan.name, interval: rec.interval, price: plans.format(rec), currency: rec.currency, renews: 'Renews automatically every ' + (rec.interval === 'year' ? 'year' : 'month') + ' until you cancel.',
    cancel: 'Cancel any time from Account > Manage billing. Access continues to the end of the period you have paid for.', termsVersion: v.terms, refundVersion: v.refund, acceptedAt: at.toISOString(), merchantOfRecord: biz.business.paymentProviderDisclosure } };
}
/* Authenticated learners only, and only for their OWN provider customer. The link is generated per request by the provider and never stored or logged. */
async function portal(ctx, user) {
  if (!canCheckout(ctx)) throw new HttpError(503, 'billing_unavailable', 'Billing management is not available yet.', { reasons: ctx.billing.reasons });
  const customerId = await ctx.store.getCustomerForUser('paddle', user.id, ctx.environment);
  if (!customerId) throw new HttpError(404, 'no_billing_account', 'You do not have a billing account yet.');
  const subs = (await ctx.store.listSubscriptionsForUser(user.id)).filter((s) => s.environment === ctx.environment && ['active', 'trialing', 'past_due', 'paused'].includes(s.status)).map((s) => s.providerSubscriptionId);
  let r; try { r = await ctx.provider.createPortalSession(customerId, subs); } catch (e) { throw new HttpError(502, 'provider_error', 'The billing portal could not be opened. Please try again shortly.'); }
  await ctx.store.addAudit({ userId: user.id, type: 'portal_link_created', meta: {} });
  return { url: r.url, subscriptions: r.subscriptions };
}
module.exports = { status, startCheckout, portal, canCheckout, subView };

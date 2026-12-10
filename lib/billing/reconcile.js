'use strict';
/* Compare local subscription state with the provider's. Logs discrepancies for owner review; it NEVER changes local state or access by itself.
   Run: node tools/reconcile.js  (needs Paddle credentials for the configured environment). */
async function reconcile(ctx) {
  const local = await ctx.store.listSubscriptions('paddle', ctx.environment), found = [];
  for (const l of local) {
    let r; try { r = await ctx.provider.getSubscription(l.providerSubscriptionId); } catch (e) { found.push({ subscriptionId: l.providerSubscriptionId, field: 'provider_fetch', local: null, remote: 'ERROR ' + e.message }); continue; }
    if (!r) { found.push({ subscriptionId: l.providerSubscriptionId, field: 'exists', local: 'yes', remote: 'no' }); continue; }
    const cmp = [['status', l.status, r.status], ['priceId', l.providerPriceId, r.priceIds[0] || null], ['periodEnd', l.currentPeriodEnd && new Date(l.currentPeriodEnd).toISOString(), r.periodEnd && new Date(r.periodEnd).toISOString()],
      ['scheduledChange', JSON.stringify(l.scheduledChange && { a: l.scheduledChange.action }), JSON.stringify(r.scheduledChange && { a: r.scheduledChange.action })]];
    for (const [field, a, b] of cmp) if (a !== b) found.push({ subscriptionId: l.providerSubscriptionId, field, local: a, remote: b });
  }
  for (const d of found) await ctx.store.addAudit({ userId: null, type: 'reconcile_discrepancy', meta: d });
  return { checked: local.length, discrepancies: found };
}
module.exports = { reconcile };

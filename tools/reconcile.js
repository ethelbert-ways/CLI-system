#!/usr/bin/env node
/* Compares CLI's stored subscription state with Paddle's for the configured environment and records every difference as an audit event
   (type "reconcile_discrepancy") for the owner to review. READ-ONLY: it never changes subscriptions or access.
   Usage: PADDLE_API_KEY=... DATABASE_URL=... node tools/reconcile.js     (sandbox by default; live only if the live gate is open) */
'use strict';
const { createContext } = require('../lib/context');
const { reconcile } = require('../lib/billing/reconcile');
(async () => {
  const ctx = createContext();
  if (ctx.billing.mode !== 'sandbox' && ctx.billing.mode !== 'live') { console.error('Billing is not active (' + ctx.billing.mode + '): ' + ctx.billing.reasons.join('; ')); process.exit(2); }
  const r = await reconcile(ctx);
  console.log('Checked ' + r.checked + ' subscription(s) in ' + ctx.environment + '. Discrepancies: ' + r.discrepancies.length);
  r.discrepancies.forEach((d) => console.log(' - ' + d.subscriptionId + ' ' + d.field + ': local=' + d.local + ' remote=' + d.remote));
  if (ctx.store.close) await ctx.store.close(); process.exit(r.discrepancies.length ? 1 : 0);
})().catch((e) => { console.error('Reconcile failed: ' + e.message); process.exit(2); });

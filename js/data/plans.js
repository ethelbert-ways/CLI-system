/* CLI subscription catalogue. Shared by the browser and the server (UMD). CONFIG ONLY: edit this file, not the learning engine.
   Rules: no invented prices, no invented provider ids. Every price record starts as NOT CONFIGURED and stays that way
   until the owner supplies approved prices and Paddle price ids. Nothing here claims NGN (or any currency) is available. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.CLI = root.CLI || {}; root.CLI.plans = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STATUSES = ['free', 'trialing', 'active', 'past_due', 'paused', 'canceled', 'expired', 'pending'];
  var IMPL = ['implemented', 'planned', 'not_available'];     /* status label of each entitlement dimension */

  /* ---- who gets what (positioning from the owner's brief; scopes are NOT decided yet) ----
     mode: all | broad | extensive | selected | limited | none.   scope: null = NOT CONFIGURED (owner must choose which sectors/courses). */
  function tiers(t1, t2, t3) { return { t1: { mode: t1, scope: null }, t2: { mode: t2, scope: null }, t3: { mode: t3, scope: null } }; }
  var DEPTH_NOTE = 'Low/Normal/High depth exists in the product (High is written for 3 lessons so far).';
  function ent(tierModes, o) {
    return {
      tiers: { value: tiers.apply(null, tierModes), status: 'implemented', note: 'Tier > sector > course > topic access rules exist in js/entitlements.js. Which sectors/courses count as limited/selected/broad/extensive is NOT CONFIGURED.' },
      depth: { value: o.depth, status: 'implemented', note: DEPTH_NOTE },
      worksheets: { value: o.worksheets, status: 'not_available', note: 'Worksheet titles are listed; no worksheet has been written yet, so there is nothing to unlock.' },
      tools: { value: { calculator: true, graphics: true, formulas: true, vocabulary: true }, status: 'implemented', note: 'All tools are available on every plan. No restriction has been approved.' },
      studyTools: { value: { progress: true, bookmarks: true, notes: true, tasks: true }, status: 'implemented', note: 'Stored on the device; synced when signed in.' },
      offlineDownloads: { value: null, status: 'planned', note: 'Whole-library offline copy exists. Per-pack limits are not implemented and not configured.' },
      devices: { value: null, status: 'planned', note: 'Active devices are listed and revocable; a per-plan device limit is not configured.' },
      analytics: { value: o.analytics, status: 'not_available', note: 'No advanced analytics exist yet.' },
      storage: { value: null, status: 'not_available', note: 'No storage limit is enforced.' }
    };
  }
  var ALL_DEPTH = { low: true, normal: true, high: true };

  var plans = {
    free:    { id: 'free', name: 'Free', paid: false, positioning: 'A useful entry-level experience with clearly defined access limits.',
               entitlements: ent(['limited', 'none', 'none'], { depth: { low: true, normal: true, high: false }, worksheets: false, analytics: false }) },
    casual:  { id: 'casual', name: 'Casual', paid: true, positioning: 'Affordable expansion beyond Free, with broader High School and selected College access.',
               entitlements: ent(['broad', 'selected', 'none'], { depth: ALL_DEPTH, worksheets: true, analytics: false }) },
    pro:     { id: 'pro', name: 'Pro', paid: true, positioning: 'The main plan for serious learners: broad High School, extensive College, selected Advanced access and a meaningful offline library.',
               entitlements: ent(['broad', 'extensive', 'selected'], { depth: ALL_DEPTH, worksheets: true, analytics: false }) },
    premium: { id: 'premium', name: 'Premium', paid: true, positioning: 'The broadest access across all tiers, the full offline library and advanced learning tools and analytics where they exist.',
               entitlements: ent(['all', 'all', 'all'], { depth: ALL_DEPTH, worksheets: true, analytics: true }) }
  };

  /* ---- price records: one per paid plan x interval x provider x environment. ALL NOT CONFIGURED. ----
     To configure: set currency, amountMinor (smallest currency unit, e.g. cents), providerPriceId (Paddle "pri_..."), then status 'CONFIGURED'.
     Add more records for more currencies. Do not add NGN until the Paddle account and checkout confirm it. */
  var prices = [];
  ['casual', 'pro', 'premium'].forEach(function (plan) {
    ['month', 'year'].forEach(function (interval) {
      ['sandbox', 'live'].forEach(function (env) {
        prices.push({ plan: plan, interval: interval, provider: 'paddle', environment: env, currency: null, amountMinor: null, providerPriceId: null, status: 'NOT CONFIGURED' });
      });
    });
  });

  var cat = {
    version: 1,
    enforced: false,          /* false = every learner gets everything (current behaviour). Turn on only after scopes + prices are configured. */
    statuses: STATUSES,
    implStatuses: IMPL,
    order: ['free', 'casual', 'pro', 'premium'],
    intervals: ['month', 'year'],
    plans: plans,
    prices: prices,
    currenciesConfirmed: [],  /* empty = no currency claim. NGN is NOT claimed. */
    policy: {
      graceDays: null,                 /* grace period for past_due: NOT approved, so paid access stops when status is not active/trialing */
      revokeOnFullRefund: true,        /* ASSUMPTION for owner review: a fully refunded purchase no longer grants access */
      revokeOnChargeback: true,
      offlineRetention: 'Downloaded lessons are never deleted automatically when access changes; they become locked and the learner is told why. Owner to confirm.'
    },
    note: 'Prices and limits are not final. Basic accessibility, account security, privacy controls and data export are never locked behind a plan.'
  };

  /* ---- helpers ---- */
  function isConfiguredPrice(p) { return !!(p && p.status === 'CONFIGURED' && p.currency && Number.isInteger(p.amountMinor) && p.amountMinor > 0 && p.providerPriceId); }
  function pricesFor(planId, interval, opt) {
    opt = opt || {};
    return (opt.prices || prices).filter(function (p) {
      return p.plan === planId && (!interval || p.interval === interval) && (!opt.provider || p.provider === opt.provider) && (!opt.environment || p.environment === opt.environment) && (!opt.currency || p.currency === opt.currency);
    });
  }
  function configuredPrice(planId, interval, opt) { return pricesFor(planId, interval, opt).filter(isConfiguredPrice)[0] || null; }
  function findByProviderPrice(providerPriceId, opt) {
    opt = opt || {};
    return (opt.prices || prices).filter(function (p) { return isConfiguredPrice(p) && p.providerPriceId === providerPriceId && (!opt.provider || p.provider === opt.provider) && (!opt.environment || p.environment === opt.environment); })[0] || null;
  }
  /* readiness: what the owner still has to configure */
  function notConfigured(opt) {
    var out = [];
    ((opt && opt.prices) || prices).forEach(function (p) { if (!isConfiguredPrice(p)) out.push(p.plan + ' / ' + p.interval + ' / ' + p.provider + ' ' + p.environment + ': price and provider price id'); });
    Object.keys(plans).forEach(function (id) { ['t1', 't2', 't3'].forEach(function (t) { var a = plans[id].entitlements.tiers.value[t]; if (a.mode !== 'all' && a.mode !== 'none' && !a.scope) out.push(id + ' / ' + t + ': scope for "' + a.mode + '" access'); }); });
    return out;
  }
  function validate(c) {
    var errs = []; c = c || cat;
    if (JSON.stringify(c.order) !== JSON.stringify(['free', 'casual', 'pro', 'premium'])) errs.push('plan order must be free, casual, pro, premium');
    c.order.forEach(function (id) {
      var p = c.plans[id]; if (!p) return errs.push('missing plan ' + id);
      if (!p.name || !p.positioning) errs.push(id + ': name/positioning');
      Object.keys(p.entitlements).forEach(function (k) { if (IMPL.indexOf(p.entitlements[k].status) < 0) errs.push(id + '.' + k + ': bad status'); });
      if (p.paid) c.intervals.forEach(function (iv) {
        ['sandbox', 'live'].forEach(function (env) { if (!pricesFor(id, iv, { environment: env, prices: c.prices, provider: 'paddle' }).length) errs.push(id + ' has no ' + iv + ' ' + env + ' price record'); });
      });
    });
    c.prices.forEach(function (p) { if (p.status === 'CONFIGURED' && !isConfiguredPrice(p)) errs.push('price record marked CONFIGURED but incomplete: ' + p.plan + '/' + p.interval); });
    return errs;
  }
  function format(p) {
    if (!isConfiguredPrice(p)) return 'NOT CONFIGURED';
    try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: p.currency }).format(p.amountMinor / 100); } catch (e) { return p.amountMinor / 100 + ' ' + p.currency; }
  }
  return { catalogue: cat, plans: plans, prices: prices, order: cat.order, enforced: cat.enforced, STATUSES: STATUSES, isConfiguredPrice: isConfiguredPrice, pricesFor: pricesFor, configuredPrice: configuredPrice, findByProviderPrice: findByProviderPrice, notConfigured: notConfigured, validate: validate, format: format, policy: cat.policy, note: cat.note };
});

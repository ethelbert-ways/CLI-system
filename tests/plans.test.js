const { assert, test, run } = require('./helpers');
const P = require('../js/data/plans.js');
const E = require('../js/entitlements.js');
const B = require('../js/data/business.js');
const clone = (o) => JSON.parse(JSON.stringify(o));

test('catalogue validates and has exactly four plans in order', () => {
  assert.deepEqual(P.validate(), []);
  assert.deepEqual(P.order, ['free', 'casual', 'pro', 'premium']);
});
test('every paid plan has monthly AND annual price records for sandbox and live', () => {
  for (const id of ['casual', 'pro', 'premium']) for (const iv of ['month', 'year']) for (const env of ['sandbox', 'live'])
    assert.equal(P.pricesFor(id, iv, { environment: env, provider: 'paddle' }).length, 1, id + ' ' + iv + ' ' + env);
  assert.equal(P.pricesFor('free').length, 0, 'free has no price');
});
test('no price is invented: all records are NOT CONFIGURED with null ids', () => {
  for (const p of P.prices) { assert.equal(p.status, 'NOT CONFIGURED'); assert.equal(p.providerPriceId, null); assert.equal(p.amountMinor, null); assert.equal(p.currency, null); assert.equal(P.format(p), 'NOT CONFIGURED'); }
  assert.deepEqual(P.catalogue.currenciesConfirmed, [], 'no currency is claimed');
  assert.ok(!JSON.stringify(P.catalogue).includes('NGN'), 'NGN is not claimed anywhere');
});
test('a CONFIGURED record must be complete', () => {
  const c = clone(P.catalogue); c.prices[0].status = 'CONFIGURED';
  assert.ok(P.validate(c).some(e => /incomplete/.test(e)));
  c.prices[0].currency = 'USD'; c.prices[0].amountMinor = 500; c.prices[0].providerPriceId = 'pri_test';
  assert.deepEqual(P.validate(c), []);
  assert.equal(P.configuredPrice('casual', 'month', { prices: c.prices, environment: 'sandbox' }).providerPriceId, 'pri_test');
  assert.equal(P.findByProviderPrice('pri_test', { prices: c.prices }).plan, 'casual');
  assert.equal(P.findByProviderPrice('pri_unknown', { prices: c.prices }), null);
});
test('notConfigured lists owner work (18 price records + scopes)', () => {
  const n = P.notConfigured(); assert.ok(n.filter(x => /price/.test(x)).length >= 12); assert.ok(n.some(x => /scope/.test(x)));
});
test('entitlement dimensions all carry an implemented/planned/not_available label', () => {
  for (const id of P.order) for (const [k, v] of Object.entries(P.plans[id].entitlements)) assert.ok(P.catalogue.implStatuses.includes(v.status), id + '.' + k);
});
test('plan positioning: Free < Casual < Pro < Premium on tier access', () => {
  const rank = { none: 0, limited: 1, selected: 2, broad: 3, extensive: 4, all: 5 };
  const r = (id, t) => rank[P.plans[id].entitlements.tiers.value[t].mode];
  assert.equal(r('free', 't2'), 0); assert.equal(r('free', 't3'), 0);
  assert.ok(r('casual', 't1') > r('free', 't1')); assert.equal(P.plans.casual.entitlements.tiers.value.t2.mode, 'selected');
  assert.equal(P.plans.pro.entitlements.tiers.value.t1.mode, 'broad'); assert.equal(P.plans.pro.entitlements.tiers.value.t2.mode, 'extensive'); assert.equal(P.plans.pro.entitlements.tiers.value.t3.mode, 'selected');
  for (const t of ['t1', 't2', 't3']) assert.equal(P.plans.premium.entitlements.tiers.value[t].mode, 'all');
});
test('free has no High depth; paid plans have all three depths', () => {
  assert.equal(P.plans.free.entitlements.depth.value.high, false);
  for (const id of ['casual', 'pro', 'premium']) assert.deepEqual(P.plans[id].entitlements.depth.value, { low: true, normal: true, high: true });
});
test('security, accessibility, privacy and export are never plan dimensions', () => {
  for (const id of P.order) { const keys = Object.keys(P.plans[id].entitlements).join(' '); assert.ok(!/security|accessib|privacy|export/i.test(keys)); }
  assert.match(P.note, /never locked/);
});
test('enforcement is off by default: everything allowed but wouldAllow is reported', () => {
  assert.equal(P.enforced, false);
  const free = E.entitlementsFor('free');
  const d = E.decide(free, { tier: 't3', sector: 's3.1' });
  assert.equal(d.allowed, true); assert.equal(d.wouldAllow, false); assert.equal(d.reason, 'tier-not-in-plan');
});
test('when enforced: free blocked from t2/t3, premium allowed everywhere, scope-not-configured fails closed', () => {
  const cat = clone(P.catalogue); cat.enforced = true;
  const ent = (id) => cat.plans[id].entitlements;
  assert.equal(E.decide(ent('free'), { tier: 't2' }, cat).allowed, false);
  assert.equal(E.decide(ent('premium'), { tier: 't3', sector: 'x' }, cat).allowed, true);
  const r = E.decide(ent('pro'), { tier: 't2', sector: 's2.1' }, cat); assert.equal(r.allowed, false); assert.equal(r.reason, 'scope-not-configured');
  cat.plans.pro.entitlements.tiers.value.t2.scope = { sectors: ['s2.1'] };
  assert.equal(E.decide(ent('pro'), { tier: 't2', sector: 's2.1' }, cat).allowed, true);
  assert.equal(E.decide(ent('pro'), { tier: 't2', sector: 's2.9' }, cat).reason, 'outside-plan-scope');
  assert.equal(E.decideDepth(ent('free'), 'high', cat).allowed, false);
  assert.equal(E.decideDepth(ent('pro'), 'high', cat).allowed, true);
});
test('scope matches by division, course and topic too', () => {
  const cat = clone(P.catalogue); cat.enforced = true;
  const e = cat.plans.casual.entitlements; e.tiers.value.t2.scope = { divisions: ['d1'], courses: ['c1'], topics: ['t1'] };
  for (const n of [{ division: 'd1' }, { course: 'c1' }, { topic: 't1' }]) assert.equal(E.decide(e, Object.assign({ tier: 't2' }, n), cat).allowed, true);
});
test('subscription status -> effective plan (all statuses)', () => {
  const eff = (status) => E.effective({ status, planId: 'pro' });
  assert.equal(eff('active').planId, 'pro'); assert.equal(eff('trialing').planId, 'pro');
  for (const s of ['past_due', 'paused', 'canceled', 'expired', 'pending']) { assert.equal(eff(s).planId, 'free', s); assert.equal(eff(s).paid, false, s); }
  assert.equal(E.effective(null).status, 'free');
  assert.equal(E.effective({ status: 'active', planId: 'nonsense' }).planId, 'free', 'unknown plan never grants access');
});
test('grace period only applies if explicitly approved', () => {
  assert.equal(E.grantsPaid('past_due', P.policy), false);
  assert.equal(E.grantsPaid('past_due', { graceDays: 3 }), true);
});
test('summary exposes honest implementation status', () => {
  const s = E.summary({ status: 'active', planId: 'premium' });
  assert.equal(s.planName, 'Premium'); assert.equal(s.enforced, false);
  assert.ok(s.rows.some(r => r.key === 'analytics' && r.status === 'not_available'));
  assert.ok(s.rows.some(r => r.key === 'offlineDownloads' && r.status === 'planned'));
});
test('business readiness gate stays closed until placeholders are filled and review is recorded', () => {
  const r = B.readiness(); assert.equal(r.ready, false); assert.ok(r.missing.includes('legalName')); assert.ok(r.notes.some(n => /review/.test(n)));
  const b = clone(B.business); for (const k of B.REQUIRED) b[k] = 'filled ' + k;
  assert.equal(B.readiness(b).ready, false, 'still blocked: no review, drafts');
  b.reviewedBy = 'Counsel'; b.reviewedOn = '2027-01-01'; for (const k of Object.keys(b.versions)) b.versions[k] = '1.0';
  assert.equal(B.readiness(b).ready, true);
});
run('plans+entitlements+business');

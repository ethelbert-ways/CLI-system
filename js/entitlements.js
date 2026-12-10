/* CLI entitlement engine (UMD: browser + server). Pure functions. It reads the plan catalogue; it never contains plan rules itself,
   so changing a plan means editing js/data/plans.js only.
   NOTE: a static site cannot hide files from someone determined to read them. Real enforcement of paid content needs the content
   to be served through the API with a server-side check. Until then `catalogue.enforced` stays false and every learner gets everything. */
(function (root, factory) {
  var P = (typeof module === 'object' && module.exports) ? require('./data/plans.js') : (root.CLI && root.CLI.plans);
  var api = factory(P);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.CLI = root.CLI || {}; root.CLI.entitle = api; }
})(typeof self !== 'undefined' ? self : this, function (P) {
  'use strict';
  var CAT = P.catalogue;

  /* Which subscription statuses give the plan's paid entitlements. past_due gets nothing unless a grace period is approved (policy.graceDays). */
  function grantsPaid(status, policy) {
    if (status === 'active' || status === 'trialing') return true;
    if (status === 'past_due' && policy && policy.graceDays > 0) return true;
    return false;
  }
  /* sub: {status, planId} or null  ->  {planId, status, paid}  */
  function effective(sub, opt) {
    var policy = (opt && opt.policy) || CAT.policy;
    if (!sub) return { planId: 'free', status: 'free', paid: false };
    var paid = grantsPaid(sub.status, policy) && CAT.plans[sub.planId] && CAT.plans[sub.planId].paid;
    return { planId: paid ? sub.planId : 'free', status: sub.status || 'free', paid: !!paid };
  }
  function entitlementsFor(planId, cat) { cat = cat || CAT; var p = cat.plans[planId] || cat.plans.free; return p.entitlements; }

  /* node: { tier:'t1', sector:'s1.1', division:'d1.1.1', course:'c1.1.1-…', topic:'…' } */
  function rule(ent, node, cat) {
    var a = ent.tiers.value[node.tier];
    if (!a) return { allowed: false, reason: 'unknown-tier' };
    if (a.mode === 'all') return { allowed: true };
    if (a.mode === 'none') return { allowed: false, reason: 'tier-not-in-plan' };
    if (!a.scope) return { allowed: false, reason: 'scope-not-configured' };            /* fail closed when enforcement is on */
    var s = a.scope, hit = (s.sectors && s.sectors.indexOf(node.sector) >= 0) || (s.divisions && s.divisions.indexOf(node.division) >= 0) || (s.courses && s.courses.indexOf(node.course) >= 0) || (s.topics && s.topics.indexOf(node.topic) >= 0);
    return hit ? { allowed: true } : { allowed: false, reason: 'outside-plan-scope' };
  }
  /* decide(): what the UI should do. When enforcement is off everything is allowed, but wouldAllow still reports the rule. */
  function decide(ent, node, cat) {
    cat = cat || CAT; var r = rule(ent, node, cat);
    return { allowed: cat.enforced ? r.allowed : true, wouldAllow: r.allowed, reason: r.reason || null, enforced: !!cat.enforced };
  }
  function decideDepth(ent, depth, cat) {
    cat = cat || CAT; var ok = !!(ent.depth.value && ent.depth.value[depth]);
    return { allowed: cat.enforced ? ok : true, wouldAllow: ok, reason: ok ? null : 'depth-not-in-plan', enforced: !!cat.enforced };
  }
  function decideTool(ent, tool, cat) {
    cat = cat || CAT; var ok = !!(ent.tools.value && ent.tools.value[tool]);
    return { allowed: cat.enforced ? ok : true, wouldAllow: ok, reason: ok ? null : 'tool-not-in-plan', enforced: !!cat.enforced };
  }
  /* What to show the learner: plan, status, what is implemented, what is planned. */
  function summary(sub, cat) {
    cat = cat || CAT; var e = effective(sub), ent = entitlementsFor(e.planId, cat);
    return { planId: e.planId, planName: cat.plans[e.planId].name, status: e.status, paid: e.paid, enforced: !!cat.enforced,
      rows: Object.keys(ent).map(function (k) { return { key: k, status: ent[k].status, value: ent[k].value, note: ent[k].note }; }) };
  }
  return { grantsPaid: grantsPaid, effective: effective, entitlementsFor: entitlementsFor, decide: decide, decideDepth: decideDepth, decideTool: decideTool, summary: summary };
});

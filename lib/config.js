'use strict';
/* Server configuration read from environment variables. Defaults are the SAFE ones:
   - billing is off unless credentials are supplied; sandbox is the default environment;
   - live payments need five separate conditions (see liveGate) and are never on by default;
   - email goes to a local preview outbox unless a provider is configured;
   Secrets are only ever read here, server-side. Nothing in this file is sent to the browser except via publicConfig(). */
const plans = require('../js/data/plans.js');
const biz = require('../js/data/business.js');

function load(env) {
  env = env || process.env;
  const c = {
    env: env.CLI_ENV || 'development',                       // development | test | production
    databaseUrl: env.DATABASE_URL || '',
    sessionDays: Number(env.SESSION_DAYS || 30),
    paddle: {
      environment: (env.PADDLE_ENV || 'sandbox').toLowerCase(),   // sandbox | live
      apiKey: env.PADDLE_API_KEY || '',                      // SECRET (server only)
      webhookSecret: env.PADDLE_WEBHOOK_SECRET || '',        // SECRET (server only), starts pdl_ntfset_
      clientToken: env.PADDLE_CLIENT_TOKEN || '',            // public by design: used by Paddle.js in the browser
      toleranceSeconds: Number(env.PADDLE_WEBHOOK_TOLERANCE_SECONDS || 5),
      liveEnabled: env.LIVE_PAYMENTS_ENABLED === 'true'      // must be explicitly "true"; default false
    },
    email: {
      provider: (env.EMAIL_PROVIDER || 'preview').toLowerCase(),   // preview | resend
      apiKey: env.RESEND_API_KEY || '',                      // SECRET (server only)
      from: env.EMAIL_FROM || '',                            // no default: must be a verified sender
      productionEnabled: env.EMAIL_PRODUCTION_ENABLED === 'true',
      previewDir: env.EMAIL_PREVIEW_DIR || ''
    },
    appUrl: env.APP_URL || 'http://localhost:3000',
    adminToken: env.ADMIN_TOKEN || ''
  };
  return c;
}

/* Strict sandbox/production separation. Returns reasons the configured Paddle credentials are unusable. */
function paddleProblems(c) {
  const p = c.paddle, out = [];
  if (!['sandbox', 'live'].includes(p.environment)) out.push('PADDLE_ENV must be "sandbox" or "live"');
  if (p.environment === 'sandbox') {
    if (/^pdl_live_/.test(p.apiKey)) out.push('a LIVE API key is configured while PADDLE_ENV=sandbox');
    if (/^live_/.test(p.clientToken)) out.push('a LIVE client token is configured while PADDLE_ENV=sandbox');
  } else {
    if (/^pdl_sdbx_/.test(p.apiKey)) out.push('a SANDBOX API key is configured while PADDLE_ENV=live');
    if (/^test_/.test(p.clientToken)) out.push('a SANDBOX client token is configured while PADDLE_ENV=live');
  }
  if (c.env === 'test' && /^pdl_live_/.test(p.apiKey)) out.push('live credentials must never be used in tests');
  return out;
}
/* Live payments need ALL of: PADDLE_ENV=live, LIVE_PAYMENTS_ENABLED=true, no credential problems, legal pages ready, every live price configured. */
function liveGate(c, opts) {
  opts = opts || {}; const reasons = [];
  if (c.paddle.environment !== 'live') reasons.push('PADDLE_ENV is not "live"');
  if (!c.paddle.liveEnabled) reasons.push('LIVE_PAYMENTS_ENABLED is not "true"');
  reasons.push.apply(reasons, paddleProblems(c));
  const legal = biz.readiness(opts.business); if (!legal.ready) reasons.push('legal pages not ready: ' + legal.notes.join('; '));
  const cat = opts.catalogue || plans.catalogue;
  const unpriced = plans.notConfigured({ prices: cat.prices }).filter(x => /paddle live/.test(x));
  if (unpriced.length) reasons.push(unpriced.length + ' live price record(s) not configured');
  if (!c.paddle.apiKey || !c.paddle.webhookSecret || !c.paddle.clientToken) reasons.push('live Paddle credentials missing');
  return { open: reasons.length === 0, reasons };
}
/* The mode the billing layer runs in: disabled | sandbox | live | blocked */
function billingMode(c, opts) {
  const p = c.paddle, problems = paddleProblems(c);
  if (problems.length) return { mode: 'blocked', reasons: problems };
  if (!p.apiKey && !p.clientToken) return { mode: 'disabled', reasons: ['no Paddle credentials configured'] };
  if (p.environment === 'sandbox') return { mode: 'sandbox', reasons: [] };
  const g = liveGate(c, opts);
  return g.open ? { mode: 'live', reasons: [] } : { mode: 'blocked', reasons: g.reasons };
}
module.exports = { load, paddleProblems, liveGate, billingMode };

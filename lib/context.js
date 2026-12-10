'use strict';
const plans = require('../js/data/plans.js');
const biz = require('../js/data/business.js');
const cfgLib = require('./config');
const { createStore } = require('./store');
const { createMailer } = require('./email');
const { createPaddleProvider } = require('./billing/paddle');

/* Builds everything the API needs. Tests pass overrides (store, provider, mailer, now, catalogue, env). */
function createContext(o) {
  o = o || {}; const config = cfgLib.load(o.env || process.env), now = o.now || (() => new Date());
  const catalogue = o.catalogue || plans.catalogue;
  const ctx = { config, now, catalogue, environment: config.paddle.environment, limits: o.limits || null,
    store: o.store || createStore(config), mailer: o.mailer || createMailer(config, { fetch: o.fetch }),
    provider: o.provider || createPaddleProvider(config, { fetch: o.fetch, now }) };
  ctx.billing = cfgLib.billingMode(config, { catalogue, business: o.business });
  ctx.priceText = (sub) => { const r = plans.pricesFor(sub.planId, sub.interval, { prices: catalogue.prices, provider: 'paddle', environment: ctx.environment }).filter((p) => p.providerPriceId === sub.providerPriceId)[0]; return r ? plans.format(r) : null; };
  return ctx;
}
module.exports = { createContext };

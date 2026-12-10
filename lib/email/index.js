'use strict';
/* Provider-independent mailer.
   preview (default): nothing leaves the machine. Messages go to an in-memory outbox (and optional files when EMAIL_PREVIEW_DIR is set).
   resend: sends via the Resend HTTPS API. It refuses to send unless the API key AND a sender address you control are configured,
           and, when CLI_ENV=production, EMAIL_PRODUCTION_ENABLED=true. The sender domain must be verified in the provider dashboard by the owner.
   The fetch implementation is injectable so tests never touch the network. */
const fs = require('node:fs');
const path = require('node:path');
const { render, names } = require('./templates');

function createMailer(config, deps) {
  deps = deps || {}; const e = config.email, outbox = [];
  const fetchImpl = deps.fetch || (typeof fetch === 'function' ? fetch : null);
  function problems() {
    if (e.provider === 'preview') return [];
    const p = [];
    if (e.provider !== 'resend') p.push('unknown EMAIL_PROVIDER "' + e.provider + '"');
    if (!e.apiKey) p.push('RESEND_API_KEY missing'); if (!e.from) p.push('EMAIL_FROM missing (a verified sender is required; none is assumed)');
    if (config.env === 'production' && !e.productionEnabled) p.push('EMAIL_PRODUCTION_ENABLED is not "true"');
    if (config.env === 'test') p.push('real email is disabled in tests');
    return p;
  }
  async function send(template, to, data, meta) {
    const msg = render(template, data, { appUrl: config.appUrl });
    const rec = { id: 'mail_' + (outbox.length + 1), template, to, subject: msg.subject, text: msg.text, html: msg.html, at: new Date().toISOString(), category: 'transactional', transport: e.provider };
    const pr = problems();
    if (e.provider === 'preview' || pr.length) {
      rec.transport = 'preview'; rec.sent = false; rec.blocked = pr.length ? pr : null; outbox.push(rec); if (outbox.length > 200) outbox.shift();
      if (e.previewDir) { try { fs.mkdirSync(e.previewDir, { recursive: true }); fs.writeFileSync(path.join(e.previewDir, rec.id + '-' + template + '.html'), msg.html); fs.writeFileSync(path.join(e.previewDir, rec.id + '-' + template + '.txt'), msg.text); } catch (x) {} }
      return { sent: false, preview: true, id: rec.id, blocked: rec.blocked };
    }
    if (!fetchImpl) return { sent: false, error: 'no fetch available' };
    try {
      const res = await fetchImpl('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + e.apiKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ from: e.from, to: [to], subject: msg.subject, text: msg.text, html: msg.html }) });
      rec.sent = !!res.ok; outbox.push(rec); return res.ok ? { sent: true, id: rec.id } : { sent: false, error: 'provider responded ' + res.status };
    } catch (x) { return { sent: false, error: 'provider request failed' }; }
  }
  /* Marketing is separate, consent-gated and OFF by default. No marketing templates exist yet; this only enforces the gate for the future. */
  async function canSendMarketing(store, userId) { const c = await store.latestConsent(userId, 'marketing'); return !!(c && c.granted); }
  return { send, outbox, problems, canSendMarketing, templates: names, last: () => outbox[outbox.length - 1] || null };
}
module.exports = { createMailer };

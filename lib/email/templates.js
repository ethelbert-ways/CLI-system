'use strict';
/* Transactional email templates. Plain text first, minimal HTML. No tracking pixels, no marketing content.
   Business identity comes from js/data/business.js placeholders until the owner fills them in. */
const biz = require('../../js/data/business.js').business;
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (d) => (d && d.amountText) || 'the price shown at checkout';

function wrap(ctx, title, paragraphs, action) {
  const footer = `You are receiving this because of activity on your CLI account. ${biz.legalName}, ${biz.address}. Support: ${biz.supportEmail}.`;
  const text = [title, '', ...paragraphs, ...(action ? ['', action.label + ': ' + action.url] : []), '', '--', footer].join('\n');
  const html = `<!doctype html><html><body style="font-family:system-ui,Arial,sans-serif;line-height:1.5;color:#1b1f24;max-width:36rem;margin:auto;padding:16px">` +
    `<h2 style="margin:0 0 12px">${esc(title)}</h2>` + paragraphs.map(p => `<p>${esc(p)}</p>`).join('') +
    (action ? `<p><a href="${esc(action.url)}" style="display:inline-block;background:#1f4fd8;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">${esc(action.label)}</a></p><p style="font-size:13px;color:#555">If the button does not work, copy this link into your browser:<br>${esc(action.url)}</p>` : '') +
    `<hr style="border:0;border-top:1px solid #ddd;margin:20px 0"><p style="font-size:12px;color:#666">${esc(footer)}</p></body></html>`;
  return { text, html };
}
const T = {
  verify_email: (d, c) => ['Confirm your email address for CLI', ['Please confirm this email address so you can manage billing and recover your account.', 'The link works once and expires in ' + (d.hours || 24) + ' hours. If you did not create a CLI account, ignore this message.'], { label: 'Confirm email', url: c.appUrl + '/#/verify?token=' + encodeURIComponent(d.token) }],
  password_reset: (d, c) => ['Reset your CLI password', ['We received a request to reset the password for your CLI account.', 'The link works once and expires in 1 hour. If you did not ask for this, you can ignore this message; your password has not changed.'], { label: 'Choose a new password', url: c.appUrl + '/#/reset?token=' + encodeURIComponent(d.token) }],
  subscription_activated: (d, c) => ['Your CLI ' + d.planName + ' plan is active', [`Your ${d.planName} plan (${d.interval === 'year' ? 'annual' : 'monthly'}) is now active.`, `It renews automatically each ${d.interval === 'year' ? 'year' : 'month'} at ${money(d)} until you cancel. You can cancel any time from Account > Manage billing; access continues until the end of the period you have paid for.`], { label: 'Open your account', url: c.appUrl + '/#/account' }],
  renewal_status: (d, c) => ['Your CLI payment was received', [`We received your payment for the ${d.planName} plan. Your next renewal date is ${d.nextDate || 'shown in your account'}.`, 'Your receipt and invoices are available in the billing portal.'], { label: 'Manage billing', url: c.appUrl + '/#/account' }],
  payment_failed: (d, c) => ['Action needed: your CLI payment did not go through', [`We could not collect the payment for your ${d.planName} plan.`, 'Please update your payment method in the billing portal. Until the payment succeeds your account may return to the Free plan.'], { label: 'Update payment method', url: c.appUrl + '/#/account' }],
  plan_changed: (d, c) => ['Your CLI plan changed', [`Your plan changed from ${d.fromPlan || 'your previous plan'} to ${d.planName}.`, 'Any price difference is handled by the payment provider and shown in your billing portal.'], { label: 'View your plan', url: c.appUrl + '/#/account' }],
  subscription_canceled: (d, c) => ['Your CLI cancellation is confirmed', [d.endsAt ? `Your ${d.planName} plan will end on ${d.endsAt}. You keep access until then and will not be charged again.` : `Your ${d.planName} plan has been canceled and will not renew.`, 'Your notes, bookmarks and progress stay in your account on the Free plan.'], { label: 'Open your account', url: c.appUrl + '/#/account' }],
  access_changed: (d, c) => ['Your CLI access has changed', [`Your account is now on the ${d.planName} plan${d.reason ? ' (' + d.reason + ')' : ''}.`, 'Lessons you already downloaded stay on your device but locked content will not open until access returns. Your notes and progress are safe.'], { label: 'View your plan', url: c.appUrl + '/#/account' }],
  security_notice: (d, c) => ['Security notice for your CLI account', [d.message || 'A security-related change was made to your account.', 'If this was not you, reset your password and sign out other devices from Account > Devices.'], { label: 'Review your devices', url: c.appUrl + '/#/account' }]
};
function render(name, data, ctx) {
  const t = T[name]; if (!t) throw new Error('unknown email template: ' + name);
  const [subject, paragraphs, action] = t(data || {}, ctx); const w = wrap(ctx, subject, paragraphs, action);
  return { subject, text: w.text, html: w.html };
}
module.exports = { render, names: Object.keys(T), esc };

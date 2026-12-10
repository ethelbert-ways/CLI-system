/* CLI Account: sign in / create account, plan and billing status, choose a plan (secure checkout), sync status and conflicts, devices, your data.
   Paid access is NEVER decided here: this screen only shows what the server reports after the payment provider has confirmed it. */
(function () {
  'use strict';
  var CLI = window.CLI, esc = CLI.esc, api = CLI.api, P = CLI.plans, B = CLI.business.business;
  var $ = function (s, r) { return (r || document).querySelector(s); }, $$ = function (s, r) { return [].slice.call((r || document).querySelectorAll(s)); };
  var STATUS_TEXT = {
    free: 'You are on the Free plan.', trialing: 'Your free trial is running.', active: 'Your subscription is active.', past_due: 'Your last payment did not go through, so paid access is paused. Update your payment method in Manage billing.',
    paused: 'Your subscription is paused, so paid access is paused.', canceled: 'Your subscription was canceled and has ended.', expired: 'Your subscription has ended.', pending: 'Payment submitted. Waiting for the payment provider to confirm it. This usually takes a minute or two.'
  };
  var IMPL = { implemented: 'Built', planned: 'Planned', not_available: 'Not available yet' };
  function fmtDate(s) { try { return new Date(s).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }); } catch (e) { return ''; } }
  function fmtTime(ms) { try { return new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }); } catch (e) { return ''; } }
  function msg(el, text, bad) { if (el) { el.textContent = text || ''; el.className = 'form-msg ' + (bad ? 'bad' : 'ok'); } }
  function errText(r) { return (r && r.body && r.body.error && r.body.error.message) || 'Something went wrong. Please try again.'; }
  function busy(btn, on) { if (btn) { btn.disabled = on; btn.setAttribute('aria-busy', on ? 'true' : 'false'); } }

  /* ---------- signed-out ---------- */
  function signedOutHTML(mode) {
    var dev = esc(CLI.account.defaultDeviceName());
    var tabs = '<div class="seg-tabs" role="tablist" aria-label="Account"><button type="button" role="tab" class="seg" data-mode="signin" aria-selected="' + (mode === 'signin') + '">Sign in</button><button type="button" role="tab" class="seg" data-mode="signup" aria-selected="' + (mode === 'signup') + '">Create account</button></div>';
    var signin = '<form id="f-signin" class="stack" novalidate><label>Email<input name="email" type="email" autocomplete="username" required></label><label>Password<input name="password" type="password" autocomplete="current-password" required></label><input type="hidden" name="device" value="' + dev + '"><button class="btn primary" type="submit">Sign in</button><p class="form-msg" role="alert"></p><button type="button" class="btn ghost sm" id="forgot">Forgot password?</button></form>';
    var signup = '<form id="f-signup" class="stack" novalidate><label>Email<input name="email" type="email" autocomplete="username" required></label><label>Password <span class="muted small">(at least 10 characters)</span><input name="password" type="password" autocomplete="new-password" minlength="10" required></label><label>Name this device <span class="muted small">(so you can recognise it later)</span><input name="device" type="text" maxlength="60" value="' + dev + '"></label>' +
      '<label class="check"><input type="checkbox" name="terms" required> <span>I have read and accept the <a href="legal/terms.html" target="_blank" rel="noopener">Terms</a> and the <a href="legal/privacy.html" target="_blank" rel="noopener">Privacy Policy</a>.</span></label><button class="btn primary" type="submit">Create account</button><p class="form-msg" role="alert"></p></form>';
    var forgot = '<form id="f-forgot" class="stack" hidden novalidate><h3>Reset your password</h3><label>Email<input name="email" type="email" autocomplete="username" required></label><button class="btn primary" type="submit">Email me a reset link</button><p class="form-msg" role="status"></p></form>';
    return '<section class="card flat narrow"><h2>Account</h2><p class="muted">An account is optional. Without one, CLI works fully on this device. With one, your progress, bookmarks, notes and tasks sync between your devices (web, installed app and Android), and you can subscribe to a paid plan.</p>' + tabs + (mode === 'signin' ? signin : signup) + forgot + '</section>';
  }
  function bindSignedOut(el, mode) {
    $$('[data-mode]', el).forEach(function (b) { b.addEventListener('click', function () { draw(el, { mode: b.dataset.mode }); }); });
    var fi = $('#f-signin', el), fu = $('#f-signup', el), ff = $('#f-forgot', el);
    function after(r, f) {
      if (r.status !== 200 && r.status !== 201) { msg($('.form-msg', f), errText(r), true); busy($('button[type=submit]', f), false); return; }
      CLI.account.refresh().then(function (u) { return startSync(el, u); });
    }
    if (fi) fi.addEventListener('submit', function (e) {
      e.preventDefault(); var d = new FormData(fi), b = $('button[type=submit]', fi); busy(b, true); msg($('.form-msg', fi), 'Signing in…');
      api.post('/auth/login', { email: d.get('email'), password: d.get('password'), deviceLabel: d.get('device'), platform: CLI.account.platform() }).then(function (r) { after(r, fi); }, function () { msg($('.form-msg', fi), 'No connection. Sign-in needs the internet. CLI still works offline without an account.', true); busy(b, false); });
    });
    if (fu) fu.addEventListener('submit', function (e) {
      e.preventDefault(); var d = new FormData(fu), b = $('button[type=submit]', fu);
      if (!d.get('terms')) { msg($('.form-msg', fu), 'Please tick the box to accept the Terms and Privacy Policy.', true); return; }
      busy(b, true); msg($('.form-msg', fu), 'Creating your account…');
      api.post('/auth/signup', { email: d.get('email'), password: d.get('password'), acceptTerms: true, deviceLabel: d.get('device'), platform: CLI.account.platform() }).then(function (r) { after(r, fu); }, function () { msg($('.form-msg', fu), 'No connection. Creating an account needs the internet.', true); busy(b, false); });
    });
    var fg = $('#forgot', el); if (fg) fg.addEventListener('click', function () { ff.hidden = false; $('input', ff).focus(); });
    if (ff) ff.addEventListener('submit', function (e) { e.preventDefault(); var em = new FormData(ff).get('email'); api.post('/auth/recover', { email: em }).then(function (r) { msg($('.form-msg', ff), r.status === 202 ? 'If that email has an account, a reset link is on its way.' : errText(r), r.status !== 202); }, function () { msg($('.form-msg', ff), 'No connection.', true); }); });
  }
  function startSync(el, user) {
    return CLI.syncStart(user.id).then(function (r) {
      if (r.needsDecision) { askAdopt(el, user); return; }
      draw(el, {});
    });
  }
  function askAdopt(el, user) {
    el.innerHTML = '<section class="card flat narrow" role="alertdialog" aria-labelledby="ad-t"><h2 id="ad-t">Study data from another account is on this device</h2><p>This device still holds progress and notes from a different CLI account. What should happen to them?</p><div class="chips"><button class="btn primary" id="ad-remove">Remove them from this device (safest on a shared device)</button><button class="btn" id="ad-add">Add them to this account</button></div></section>';
    $('#ad-remove', el).addEventListener('click', function () { CLI.syncAdopt(user.id, false).then(function () { draw(el, {}); }); });
    $('#ad-add', el).addEventListener('click', function () { CLI.syncAdopt(user.id, true).then(function () { draw(el, {}); }); });
  }

  /* ---------- signed-in ---------- */
  function planCard(st, snap) {
    var sub = st.subscription, s = st.status, extra = '';
    if (sub && sub.planId) {
      extra = '<dl class="facts"><dt>Billing</dt><dd>' + (sub.interval === 'year' ? 'Annual' : 'Monthly') + (sub.priceText && sub.priceText !== 'NOT CONFIGURED' ? ' · ' + esc(sub.priceText) : '') + '</dd>' +
        (sub.currentPeriodEnd ? '<dt>' + (sub.cancelsAt || s === 'canceled' ? 'Access until' : 'Next renewal') + '</dt><dd>' + esc(fmtDate(sub.cancelsAt || sub.currentPeriodEnd)) + '</dd>' : '') +
        (sub.cancelsAt ? '<dt>Cancellation</dt><dd>Scheduled. You will not be charged again.</dd>' : '') + '</dl>';
    }
    var reason = st.accessReason === 'refunded' ? '<p class="notice">Paid access ended because the payment was refunded.</p>' : st.accessReason === 'chargeback' ? '<p class="notice">Paid access ended because the payment was reversed by the bank. Contact support if this is a mistake.</p>' : '';
    return '<section class="card flat"><div class="ws-row"><h2>Your plan: ' + esc(st.plan.name) + '</h2><span class="st st-' + (s === 'active' || s === 'trialing' ? 'verified' : s === 'free' ? 'planned' : 'needs_review') + '">' + esc(s.replace('_', ' ')) + '</span></div><p>' + esc(STATUS_TEXT[s] || '') + '</p>' + reason + extra +
      (st.enforced ? '' : '<p class="muted small">Plan limits are not being applied yet: every learner can currently open everything while the plans are finalised.</p>') +
      '<div class="chips"><a class="btn primary" href="#/account/plans">' + (st.plan.id === 'free' ? 'Choose a plan' : 'See plans') + '</a>' + (st.billing.checkoutAvailable ? '<button class="btn" type="button" id="b-portal">Manage billing</button>' : '') + '</div><p class="form-msg" id="b-msg" role="status"></p>' +
      (!st.billing.checkoutAvailable ? '<p class="muted small">Payments are not open yet, so there is nothing to buy or manage. This will change when the owner finishes payment setup.</p>' : '') +
      (snap ? '<p class="muted small">Plan last confirmed with the server on ' + esc(fmtTime(snap.confirmedAt)) + (navigator.onLine === false ? '. You are offline, so this is the last known plan.' : '.') + '</p>' : '') +
      '<details><summary>What is included</summary><ul class="rows">' + st.entitlements.map(function (r) { return '<li class="row"><span class="row-main"><span class="row-t">' + esc(entName(r.key)) + '</span><span class="row-s muted">' + esc(r.note) + '</span></span><span class="row-b"><span class="impl impl-' + r.status + '">' + IMPL[r.status] + '</span></span></li>'; }).join('') + '</ul></details></section>';
  }
  function entName(k) { return { tiers: 'Learning tiers', depth: 'Explanation depth', worksheets: 'Worksheets & exercises', tools: 'Built-in tools', studyTools: 'Study tools', offlineDownloads: 'Offline library limits', devices: 'Active devices', analytics: 'Advanced analytics', storage: 'Storage limit' }[k] || k; }

  function syncCard() {
    var s = CLI.sync ? CLI.sync.state() : { status: 'signed_out', pending: 0, conflicts: 0 };
    var label = { idle: 'Everything is synced.', syncing: 'Syncing…', pending: s.pending + ' change(s) waiting to sync.', offline: 'You are offline. ' + s.pending + ' change(s) are saved on this device and will sync when you reconnect.', error: s.error || 'Sync could not complete. It will retry.', conflicts: 'Two devices changed the same item. Choose which version to keep below.', session_expired: s.error, signed_out: 'Not signed in.' }[s.status] || '';
    return '<section class="card flat" id="sync-card"><h2>Sync</h2><p id="sync-line" aria-live="polite"><strong>' + esc(label) + '</strong></p><p class="muted small">' + (s.lastSyncAt ? 'Last synced ' + esc(fmtTime(s.lastSyncAt)) + '. ' : '') + 'Progress, bookmarks, notes and tasks sync. Your own device keeps working offline and catches up when it can. A change made on an older version of an item never overwrites a newer one.</p>' +
      (CLI.syncDb && !CLI.syncDb.persistent ? '<p class="notice">This browser is not keeping the sync queue between visits (private mode?). Stay on this page until sync finishes.</p>' : '') +
      (s.rejected && s.rejected.length ? '<p class="notice">' + s.rejected.length + ' item(s) could not be synced (for example too large). They are still on this device.</p>' : '') +
      '<div class="chips"><button class="btn sm" id="sync-now" type="button">Sync now</button></div><div id="conflicts"></div></section>';
  }
  function drawConflicts(el) {
    var box = $('#conflicts', el); if (!box || !CLI.sync) return;
    CLI.sync.conflicts().then(function (cs) {
      if (!cs.length) { box.innerHTML = ''; return; }
      function txt(d) { return d == null ? '(deleted)' : (typeof d.t === 'string' ? d.t : JSON.stringify(d)); }
      box.innerHTML = '<h3>Needs your decision</h3>' + cs.map(function (c) {
        var name = CLI.tax && CLI.tax.node(c.itemId) ? CLI.tax.node(c.itemId).name : c.itemId;
        return '<div class="conflict"><p><strong>' + esc(c.kind) + ': ' + esc(name) + '</strong></p><div class="cols"><div><span class="badge plain">On the server (kept for now)</span><pre>' + esc(txt(c.serverData)) + '</pre></div><div><span class="badge plain">From this or another device</span><pre>' + esc(c.clientDeleted ? '(deleted)' : txt(c.clientData)) + '</pre></div></div><div class="chips"><button class="btn sm" data-res="keep_server" data-id="' + esc(c.id) + '">Keep the server version</button><button class="btn sm primary" data-res="use_local" data-id="' + esc(c.id) + '">Use the other version</button></div></div>';
      }).join('');
      $$('[data-res]', box).forEach(function (b) { b.addEventListener('click', function () { busy(b, true); CLI.sync.resolve(b.dataset.id, b.dataset.res).then(function () { refreshSyncLine(el); drawConflicts(el); }); }); });
    });
  }
  function refreshSyncLine(el) { var c = $('#sync-card', el); if (c) { var n = document.createElement('div'); n.innerHTML = syncCard(); c.replaceWith(n.firstChild); bindSync(el); drawConflicts(el); } }
  function bindSync(el) { var b = $('#sync-now', el); if (b) b.addEventListener('click', function () { if (!CLI.sync) return; busy(b, true); CLI.sync.sync().then(function () { busy(b, false); refreshSyncLine(el); }); }); }

  function devicesCard(list) {
    return '<section class="card flat"><h2>Your devices</h2><ul class="rows">' + list.map(function (d) {
      return '<li class="row"><span class="row-main"><span class="row-t">' + esc(d.label) + (d.current ? ' <span class="badge plain">this device</span>' : '') + (d.revoked ? ' <span class="badge plain">signed out</span>' : '') + '</span><span class="row-s muted">' + esc(d.platform) + ' · last seen ' + esc(fmtDate(d.lastSeenAt)) + '</span></span>' + (!d.current && !d.revoked ? '<span class="row-b"><button class="btn sm" data-revoke="' + esc(d.id) + '" type="button">Sign out this device</button></span>' : '') + '</li>';
    }).join('') + '</ul></section>';
  }
  function dataCard(consents, verified) {
    var mk = consents.filter(function (c) { return c.kind === 'marketing'; }).pop(), on = !!(mk && mk.granted);
    return '<section class="card flat"><h2>Your data and privacy</h2>' + (verified ? '' : '<div class="notice" id="verify-box">Your email address is not confirmed yet. Confirm it to subscribe and to recover your account. <button class="btn sm" type="button" id="resend">Send the email again</button> <span id="resend-msg" class="muted small" role="status"></span></div>') +
      '<label class="check"><input type="checkbox" id="mk"' + (on ? ' checked' : '') + '> <span>Send me occasional product news by email. <span class="muted small">Off unless you turn it on. Account and billing emails are always sent.</span></span></label>' +
      '<div class="chips"><button class="btn sm" id="export" type="button">Export all my data</button></div>' +
      '<details><summary>Change password</summary><form id="f-pw" class="stack narrow"><label>Current password<input name="cur" type="password" autocomplete="current-password" required></label><label>New password<input name="new" type="password" autocomplete="new-password" minlength="10" required></label><button class="btn sm primary" type="submit">Change password</button><p class="form-msg" role="status"></p></form></details>' +
      '<details><summary>Delete my account</summary><form id="f-del" class="stack narrow"><p>This permanently removes your account, devices and synced study data. Study data on this device is not removed. Billing records are kept as described in the <a href="legal/privacy.html">Privacy Policy</a>. <strong>Deleting your account does not cancel a subscription</strong>: cancel it in Manage billing first.</p><label>Password<input name="pw" type="password" autocomplete="current-password" required></label><label>Type DELETE to confirm<input name="confirm" type="text" autocomplete="off" required></label><label class="check"><input type="checkbox" name="ack"> <span>I understand deleting my account does not cancel an active subscription.</span></label><button class="btn sm danger" type="submit">Delete my account</button><p class="form-msg" role="alert"></p></form></details></section>';
  }

  function signedInHTML(user, st, devices, consents, snap) {
    return '<div class="page-head"><h1>Account</h1><p>' + esc(user.email) + (user.emailVerified ? '' : ' · <span class="muted">email not confirmed</span>') + '</p></div>' + planCard(st, snap) + syncCard() + devicesCard(devices) + dataCard(consents, user.emailVerified) +
      '<section class="card flat"><h2>Sign out</h2><div class="chips"><button class="btn" id="out-keep" type="button">Sign out, keep my study data on this device</button><button class="btn" id="out-wipe" type="button">Sign out and remove study data from this device</button></div><p class="muted small">Use the second option on a shared or public device. Your data stays safe in your account.</p></section>' +
      '<p class="muted small">Legal: <a href="legal/terms.html">Terms</a> · <a href="legal/privacy.html">Privacy</a> · <a href="legal/refunds.html">Refunds &amp; cancellation</a> · <a href="support.html">Support</a></p>';
  }
  function bindSignedIn(el, user) {
    var pm = $('#b-portal', el);
    if (pm) pm.addEventListener('click', function () { busy(pm, true); msg($('#b-msg', el), 'Opening the billing portal…'); api.post('/billing/portal').then(function (r) { busy(pm, false); if (r.status === 200 && r.body.url) { msg($('#b-msg', el), ''); window.location.href = r.body.url; } else msg($('#b-msg', el), errText(r), true); }, function () { busy(pm, false); msg($('#b-msg', el), 'No connection.', true); }); });
    bindSync(el); drawConflicts(el);
    $$('[data-revoke]', el).forEach(function (b) { b.addEventListener('click', function () { busy(b, true); api.del('/devices/' + encodeURIComponent(b.dataset.revoke)).then(function () { draw(el, {}); }); }); });
    var rs = $('#resend', el); if (rs) rs.addEventListener('click', function () { api.post('/auth/request-verification').then(function (r) { $('#resend-msg', el).textContent = r.status === 200 ? 'Sent. Check your inbox.' : errText(r); }); });
    var mk = $('#mk', el); if (mk) mk.addEventListener('change', function () { api.post('/consents', { kind: 'marketing', granted: mk.checked }).then(function (r) { if (r.status !== 200) { mk.checked = !mk.checked; CLI.toast(errText(r)); } else CLI.toast(mk.checked ? 'Product emails turned on' : 'Product emails turned off'); }); });
    var ex = $('#export', el); if (ex) ex.addEventListener('click', function () { api.get('/account/export').then(function (r) { if (r.status !== 200) return CLI.toast(errText(r)); var blob = new Blob([JSON.stringify(r.body, null, 1)], { type: 'application/json' }), a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'cli-account-export.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000); }); });
    var fp = $('#f-pw', el); if (fp) fp.addEventListener('submit', function (e) { e.preventDefault(); var d = new FormData(fp); api.post('/auth/change-password', { currentPassword: d.get('cur'), newPassword: d.get('new') }).then(function (r) { msg($('.form-msg', fp), r.status === 200 ? 'Password changed. Other devices were signed out.' : errText(r), r.status !== 200); if (r.status === 200) fp.reset(); }); });
    var fd = $('#f-del', el); if (fd) fd.addEventListener('submit', function (e) { e.preventDefault(); var d = new FormData(fd); api.post('/account/delete', { password: d.get('pw'), confirm: d.get('confirm'), acknowledgeActiveSubscription: !!d.get('ack') }).then(function (r) { if (r.status === 200) { CLI.syncStop(false).then(function () { return CLI.account.refresh(); }).then(function () { CLI.toast('Your account was deleted.'); draw(el, {}); }); } else msg($('.form-msg', fd), errText(r), true); }); });
    function out(wipe) { api.post('/auth/logout').then(function () { return CLI.syncStop(wipe); }).then(function () { return CLI.account.refresh(); }).then(function () { draw(el, {}); }); }
    $('#out-keep', el).addEventListener('click', function () { out(false); }); $('#out-wipe', el).addEventListener('click', function () { out(true); });
  }

  /* ---------- plan chooser + checkout ---------- */
  function plansHTML(st) {
    var cards = P.order.filter(function (id) { return P.plans[id].paid; }).map(function (id) {
      var pl = P.plans[id], opts = ['month', 'year'].map(function (iv) {
        var r = P.prices.filter(function (x) { return x.plan === id && x.interval === iv && x.environment === (st.billing.mode === 'live' ? 'live' : 'sandbox'); })[0], ok = P.isConfiguredPrice(r);
        return '<label class="opt' + (ok ? '' : ' off') + '"><input type="radio" name="iv-' + id + '" value="' + iv + '"' + (ok ? '' : ' disabled') + '> <span>' + (iv === 'month' ? 'Monthly' : 'Annual') + ' · <strong>' + (ok ? esc(P.format(r)) : 'NOT CONFIGURED') + '</strong>' + (ok ? '' : ' <span class="muted small">(not for sale yet)</span>') + '</span></label>';
      }).join('');
      return '<section class="card plan"><h2>' + esc(pl.name) + '</h2><p class="muted">' + esc(pl.positioning) + '</p><fieldset class="opts"><legend class="sr-only">Billing period for ' + esc(pl.name) + '</legend>' + opts + '</fieldset><button class="btn primary" data-pick="' + id + '" type="button">Review and pay</button></section>';
    }).join('');
    return '<div class="page-head"><h1>Choose a plan</h1><p>Prices include the currency and billing period shown. You see the full details and confirm before anything is charged.</p></div>' +
      (st.billing.checkoutAvailable ? '' : '<div class="notice"><strong>Payments are not open yet.</strong> You can read about the plans, but nothing can be bought until the owner has finished payment setup, legal review and approval.</div>') +
      '<div class="plan-grid">' + cards + '</div><div id="checkout"></div><p class="muted small"><a href="pricing.html">Full plan comparison</a> · <a href="#/account">Back to account</a></p>';
  }
  function checkoutPanel(el, planId, interval, st) {
    var pl = P.plans[planId], v = B.versions, box = $('#checkout', el);
    box.innerHTML = '<section class="card flat" id="co"><h2>Review your order: ' + esc(pl.name) + ' (' + (interval === 'year' ? 'annual' : 'monthly') + ')</h2><p class="muted">The exact price, currency and renewal terms are shown on the next step before you pay.</p>' +
      '<label class="check"><input type="checkbox" id="acc-terms"> <span>I have read and accept the <a href="legal/terms.html" target="_blank" rel="noopener">Terms and Conditions</a> (version ' + esc(v.terms) + ').</span></label>' +
      '<label class="check"><input type="checkbox" id="acc-refund"> <span>I have read and accept the <a href="legal/refunds.html" target="_blank" rel="noopener">Refund and Cancellation Policy</a> (version ' + esc(v.refund) + ').</span></label>' +
      '<p class="muted small">Both boxes must be ticked by you. They are never ticked for you.</p><button class="btn primary" id="co-go" type="button" disabled>Continue to order summary</button><p class="form-msg" id="co-msg" role="alert"></p></section>';
    var t = $('#acc-terms', el), r = $('#acc-refund', el), go = $('#co-go', el);
    function sync() { go.disabled = !(t.checked && r.checked); } t.addEventListener('change', sync); r.addEventListener('change', sync);
    go.addEventListener('click', function () {
      busy(go, true); msg($('#co-msg', el), 'Preparing checkout…');
      api.post('/billing/checkout', { planId: planId, interval: interval, accept: { terms: t.checked, refund: r.checked, termsVersion: v.terms, refundVersion: v.refund } }).then(function (res) {
        busy(go, false); if (res.status !== 200) { msg($('#co-msg', el), errText(res), true); return; }
        summary(el, res.body);
      }, function () { busy(go, false); msg($('#co-msg', el), 'No connection. Checkout needs the internet.', true); });
    });
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  function summary(el, d) {
    var s = d.disclosure, box = $('#checkout', el);
    box.innerHTML = '<section class="card flat" id="co"><h2>Order summary</h2><dl class="facts"><dt>Plan</dt><dd>' + esc(s.planName) + '</dd><dt>Price</dt><dd><strong>' + esc(s.price) + '</strong> (' + esc(s.currency) + ')</dd><dt>Billing period</dt><dd>' + (s.interval === 'year' ? 'Every year' : 'Every month') + '</dd><dt>Renewal</dt><dd>' + esc(s.renews) + '</dd><dt>Cancel</dt><dd>' + esc(s.cancel) + '</dd><dt>Accepted</dt><dd>Terms ' + esc(s.termsVersion) + ' and Refund Policy ' + esc(s.refundVersion) + ' at ' + esc(fmtTime(Date.parse(s.acceptedAt))) + '</dd></dl>' +
      '<p class="small">Taxes and the final amount are shown in the secure payment window, which is run by our payment provider. We never see your card details. ' + esc(s.merchantOfRecord) + '</p>' +
      (d.checkout.environment === 'sandbox' ? '<p class="notice"><strong>Test mode.</strong> This is the payment provider\'s sandbox: no real money is taken and cards are test cards only.</p>' : '') +
      '<button class="btn primary" id="co-open" type="button">Open secure checkout</button><p class="form-msg" id="co-msg2" role="status"></p></section>';
    $('#co-open', el).addEventListener('click', function () { openPaddle(el, d.checkout); });
  }
  function loadPaddle() {
    return new Promise(function (res, rej) {
      if (window.Paddle) return res(window.Paddle);
      var s = document.createElement('script'); s.src = 'https://cdn.paddle.com/paddle/v2/paddle.js'; s.async = true;
      s.onload = function () { res(window.Paddle); }; s.onerror = function () { rej(new Error('load')); }; document.head.appendChild(s);
    });
  }
  function openPaddle(el, c) {
    var m = $('#co-msg2', el); msg(m, 'Loading the secure payment window…');
    loadPaddle().then(function (Paddle) {
      if (c.environment === 'sandbox') Paddle.Environment.set('sandbox');
      Paddle.Initialize({ token: c.clientToken, eventCallback: function (ev) {
        if (ev && ev.name === 'checkout.completed') { msg(m, 'Payment submitted. Waiting for confirmation from the payment provider… Your plan changes only when they confirm it.'); poll(el, 0); }
        if (ev && ev.name === 'checkout.closed') msg(m, '');
      } });
      Paddle.Checkout.open({ items: c.items.map(function (i) { return { priceId: i.priceId, quantity: i.quantity }; }), customer: c.customer, customData: c.customData });
      msg(m, '');
    }, function () { msg(m, 'The secure payment window could not load. Check your connection and try again.', true); });
  }
  function poll(el, n) {
    if (n > 40) { msg($('#co-msg2', el), 'Still waiting. If your plan does not update in 15 minutes, contact support with your receipt.', true); return; }
    setTimeout(function () { api.get('/billing/status').then(function (r) { if (r.status === 200 && r.body.plan.id !== 'free') { CLI.toast('Your plan is now ' + r.body.plan.name); location.hash = '#/account'; } else poll(el, n + 1); }, function () { poll(el, n + 1); }); }, 3000);
  }

  /* ---------- render ---------- */
  function draw(el, o) {
    o = o || {};
    api.check().then(function (ok) {
      if (!ok) { el.innerHTML = '<div class="page-head"><h1>Account</h1></div><section class="card flat narrow"><h2>Accounts are not available here</h2><p>This copy of CLI is running without its server, or you are offline for the first time. Everything else works. Accounts, sync and subscriptions need the CLI website to be reachable.</p><a class="btn" href="#/study">Go to My study</a></section>'; return; }
      CLI.account.refresh().then(function (user) {
        if (!user) { el.innerHTML = '<div class="page-head"><h1>Account</h1></div>' + signedOutHTML(o.mode || 'signin'); bindSignedOut(el, o.mode || 'signin'); return; }
        Promise.all([api.get('/billing/status'), api.get('/devices'), api.get('/consents'), CLI.sync ? CLI.sync.entitlementSnapshot() : null]).then(function (rs) {
          var st = rs[0].body; if (rs[0].status !== 200) { el.innerHTML = '<div class="card empty"><h2>Could not load your account</h2><p>' + esc(errText(rs[0])) + '</p></div>'; return; }
          if (CLI.sync) CLI.sync.saveEntitlementSnapshot(st);
          if (o.plans) { el.innerHTML = plansHTML(st); $$('[data-pick]', el).forEach(function (b) { b.addEventListener('click', function () { var id = b.dataset.pick, iv = ($('input[name="iv-' + id + '"]:checked', el) || {}).value; if (!iv) { CLI.toast('Choose monthly or annual first'); return; } if (!st.billing.checkoutAvailable) { CLI.toast('Payments are not open yet'); return; } checkoutPanel(el, id, iv, st); }); }); return; }
          el.innerHTML = signedInHTML(user, st, rs[1].body.devices, rs[2].body.consents, rs[3]); bindSignedIn(el, user);
        });
      });
    });
  }
  var offSync = null;
  CLI.views.account = {
    mount: function (el, p) {
      document.title = 'Account — CLI'; var plans = p.rest[0] === 'plans';
      draw(el, { plans: plans });
      var refresh = function () { if (location.hash.indexOf('#/account') === 0 && !plans && CLI.sync && $('#sync-card', el)) refreshSyncLine(el); };
      offSync = function () { refresh(); }; document.addEventListener('cli:syncstate', offSync);
    },
    unmount: function () { if (offSync) document.removeEventListener('cli:syncstate', offSync); }
  };
  function tokenView(kind) {
    return { mount: function (el, p) {
      var tok = p.query.token || '';
      if (kind === 'verify') {
        el.innerHTML = '<div class="page-head"><h1>Confirm your email</h1></div><section class="card flat narrow"><p id="vmsg" role="status">Confirming…</p></section>';
        api.check().then(function () { return api.post('/auth/verify-email', { token: tok }); }).then(function (r) { $('#vmsg', el).innerHTML = r.status === 200 ? 'Your email is confirmed. <a href="#/account">Go to your account</a>.' : esc(errText(r)) + ' <a href="#/account">Back to account</a>'; }, function () { $('#vmsg', el).textContent = 'No connection. Try the link again when you are online.'; });
      } else {
        el.innerHTML = '<div class="page-head"><h1>Choose a new password</h1></div><section class="card flat narrow"><form id="f-reset" class="stack"><label>New password <span class="muted small">(at least 10 characters)</span><input name="pw" type="password" autocomplete="new-password" minlength="10" required></label><button class="btn primary" type="submit">Set new password</button><p class="form-msg" role="alert"></p></form></section>';
        $('#f-reset', el).addEventListener('submit', function (e) { e.preventDefault(); var f = e.target; api.post('/auth/reset', { token: tok, newPassword: new FormData(f).get('pw') }).then(function (r) { if (r.status === 200) { f.innerHTML = '<p>Your password was changed and you were signed out everywhere. <a href="#/account">Sign in</a>.</p>'; } else msg($('.form-msg', f), errText(r), true); }); });
      }
    } };
  }
  CLI.views.verify = tokenView('verify'); CLI.views.reset = tokenView('reset');
})();

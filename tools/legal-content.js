'use strict';
/* Draft legal page text. PLAIN-LANGUAGE DRAFTS written to match what CLI actually does today. NOT legal advice, NOT reviewed by a lawyer.
   {{token}} values come from js/data/business.js; any value still in [BRACKETS] is shown highlighted as a placeholder the owner must replace.
   Every statement that needs owner or lawyer confirmation is listed in LEGAL-OWNER-REVIEW.md. */
const T = (s) => s;
const pages = {};

pages.terms = {
  title: 'Terms and Conditions', slug: 'terms', versionKey: 'terms', summary: 'The rules for using CLI, including subscriptions and who runs the service.',
  body: T(`
<h2>1. Who we are</h2>
<p>CLI (Cognitive Learning Interface) is an educational website and app operated by <strong>{{legalName}}</strong> ({{entityType}}), trading as <strong>{{tradingName}}</strong>, of {{address}} ("we", "us"). You can contact us at {{supportEmail}} or through the <a href="{{root}}support.html">support page</a>.</p>
<h2>2. What CLI is</h2>
<p>CLI is a learning system with a knowledge map of lessons, a scientific calculator and logic unit, a graph plotter, a science dictionary and formula sheets. Lessons are written in three depths (Low, Normal, High). Many topics are still <em>planned</em> or in <em>draft</em>; each topic shows its status. See the <a href="{{root}}legal/disclaimer.html">Educational Disclaimer</a>.</p>
<h2>3. Accounts</h2>
<p>You can use much of CLI without an account. An account lets you sync your progress, bookmarks, notes and tasks between devices and buy a paid plan. You must be at least {{minimumAge}} to create an account. Keep your password private. You are responsible for activity on your account. You can see and sign out your devices, export your data, and delete your account from the Account page.</p>
<h2>4. Plans and prices</h2>
<p>CLI has four plans: Free, Casual, Pro and Premium. What each plan includes, and which parts are not built yet, is listed on the <a href="{{root}}pricing.html">Pricing and Plans</a> page. Paid plans (Casual, Pro, Premium) can be billed monthly or annually. The exact price, currency and billing period are shown to you before you pay. We do not charge anything until you confirm at checkout.</p>
<h2>5. Subscriptions, renewal and cancellation</h2>
<p>Paid plans renew automatically at the end of each billing period at the price shown at checkout, until you cancel. You can cancel at any time from <em>Account &gt; Manage billing</em>. After you cancel, you keep paid access until the end of the period you have already paid for, and you will not be charged again. The <a href="{{root}}legal/refunds.html">Refund and Cancellation Policy</a> explains refunds.</p>
<p>Paid access is switched on and off only after our payment provider confirms your payment or subscription status to our servers. Returning from the checkout page does not by itself grant access. If a payment fails, your account may return to the Free plan until the payment succeeds. If a payment is fully refunded or reversed by a chargeback, paid access linked to that payment ends.</p>
<h2>6. Payments</h2>
<p>Payments are handled by our payment provider, Paddle, through its hosted checkout. We never see or store your card number. {{paymentProviderDisclosure}}</p>
<h2>7. Taxes</h2>
<p>{{taxStatement}}</p>
<h2>8. Using CLI</h2>
<p>You agree to follow the <a href="{{root}}legal/acceptable-use.html">Acceptable Use Policy</a>. The CLI software, design and lesson text belong to us or our licensors. We give you a personal, non-exclusive, non-transferable licence to use CLI for your own learning. You may not copy, resell or republish the lessons at scale.</p>
<h2>9. Your data</h2>
<p>How we handle your data is described in the <a href="{{root}}legal/privacy.html">Privacy Policy</a> and the <a href="{{root}}legal/cookies.html">Cookie and Local Storage Notice</a>.</p>
<h2>10. Educational content only</h2>
<p>CLI is for education. It is not professional, medical, legal, engineering or financial advice, and it does not give any qualification or certification. See the <a href="{{root}}legal/disclaimer.html">Educational Disclaimer</a>.</p>
<h2>11. Availability and changes</h2>
<p>We work to keep CLI available, but we do not promise it will always be uninterrupted or error-free. We may change features, plans and these Terms. If a change to these Terms or the Refund Policy affects you, we will show you the new version and ask you to accept it again before your next purchase. Terms version: {{termsVersion}}. Effective: {{effectiveDate}}.</p>
<h2>12. Ending your use</h2>
<p>You can stop using CLI and delete your account at any time. We may suspend or close an account that breaks these Terms or the Acceptable Use Policy.</p>
<h2>13. Liability</h2>
<p>{{liabilityClause}}</p>
<h2>14. Governing law</h2>
<p>These Terms are governed by the laws of {{governingJurisdiction}}. {{disputeClause}}</p>
<h2>15. Contact</h2>
<p>{{legalName}}, {{address}}. Email: {{supportEmail}}.</p>`)
};

pages.privacy = {
  title: 'Privacy Policy', slug: 'privacy', versionKey: 'privacy', summary: 'What personal data CLI keeps, why, where, for how long, and your choices.',
  body: T(`
<p>This policy explains how <strong>{{legalName}}</strong> ("we") handles personal data for CLI. Version {{privacyVersion}}, effective {{effectiveDate}}.</p>
<h2>1. The short version</h2>
<ul><li>You can use CLI without an account. Then your progress, bookmarks, notes and tasks stay in your browser on your device.</li>
<li>If you create an account, we store the data below on our servers so it can sync between your devices.</li>
<li>We do not run advertising or analytics trackers, and we do not sell personal data.</li>
<li>We never receive your card number. Payments are handled by Paddle.</li></ul>
<h2>2. What we collect, and why</h2>
<table><thead><tr><th>Data</th><th>Why</th><th>Kept</th></tr></thead><tbody>
<tr><td>Email address and a one-way hash of your password (never the password itself)</td><td>To create and secure your account and send account emails</td><td>Until you delete your account</td></tr>
<tr><td>Device list (name you give it, type such as web or Android, last seen) and sign-in sessions</td><td>So you can see and sign out your devices</td><td>Until you remove the device or delete your account</td></tr>
<tr><td>Learning records: topic progress, bookmarks, notes, study tasks</td><td>To sync them between your devices</td><td>Until you delete them or your account</td></tr>
<tr><td>Subscription records: provider customer, subscription and transaction identifiers, plan, price identifiers, currency, billing period, status</td><td>To give you the plan you paid for, support you, and keep financial records</td><td>{{dataRetentionPeriod}} (financial records may need to be kept longer by law)</td></tr>
<tr><td>Records that you accepted the Terms, Privacy Policy and Refund Policy, with the version and time</td><td>To show what you agreed to</td><td>{{dataRetentionPeriod}}</td></tr>
<tr><td>Security events (for example sign-in, password change). They never contain passwords or note text.</td><td>Account security</td><td>{{dataRetentionPeriod}}</td></tr>
<tr><td>Email preferences (marketing is off unless you turn it on)</td><td>To respect your choice</td><td>Until you delete your account</td></tr></tbody></table>
<h2>3. What we do not collect</h2>
<p>We do not collect card numbers, advertising identifiers, location, contacts or analytics profiles. Your notes are stored as you write them; we do not read them for any purpose other than running the service and responding to a support request you make.</p>
<h2>4. Who handles data for us</h2>
<ul><li><strong>Payments:</strong> Paddle, which collects your payment details and acts as described in the Terms. When you open checkout, Paddle's script loads from Paddle's servers and Paddle's own privacy information applies.</li>
<li><strong>Email delivery:</strong> {{emailProvider}}</li>
<li><strong>Hosting and database:</strong> {{hostingProvider}}</li></ul>
<h2>5. Where data goes</h2>
<p>{{transferStatement}}</p>
<h2>6. Your choices and rights</h2>
<p>In the Account page you can: export your data as a file; sign out any device; change your password; turn marketing emails on or off; and delete your account. Deleting your account removes your learning records, devices and sessions. Billing and consent records are kept without a link to your account for the period above. You can also contact {{supportEmail}} to ask about your data. {{rightsStatement}}</p>
<h2>7. Security</h2>
<p>Passwords are stored as salted one-way hashes. Sign-in tokens are stored only as hashes. Connections use HTTPS. Access to data is checked on the server for every request. No system is perfectly secure.</p>
<h2>8. Children</h2>
<p>CLI accounts are for people aged {{minimumAge}} or over. {{childrenStatement}}</p>
<h2>9. Changes and contact</h2>
<p>If we change this policy in a way that matters, we will show the new version in the app. Contact: {{legalName}}, {{address}}, {{supportEmail}}.</p>`)
};

pages.refunds = {
  title: 'Refund and Cancellation Policy', slug: 'refunds', versionKey: 'refund', summary: 'How to cancel, what happens to your access, and when refunds apply.',
  body: T(`
<p>Version {{refundVersion}}, effective {{effectiveDate}}. This policy applies to paid CLI plans (Casual, Pro, Premium).</p>
<h2>1. Cancel any time</h2>
<p>Sign in, open <em>Account &gt; Manage billing</em>, and cancel in the billing portal. You do not need to contact us. You can also email {{supportEmail}} and we will help.</p>
<h2>2. What happens when you cancel</h2>
<ul><li>You keep your paid plan until the end of the period you already paid for.</li><li>You will not be charged again.</li><li>After that your account moves to the Free plan. Your notes, bookmarks, tasks and progress stay in your account. Lessons you downloaded for offline use stay on your device, but content outside the Free plan stays locked until you subscribe again.</li></ul>
<h2>3. Refunds</h2>
<p>{{refundWindow}}</p>
<p>How to ask: email {{supportEmail}} from the address on your account, with the plan and date of purchase. Where a refund is approved it is returned to the original payment method by our payment provider; timing depends on your bank.</p>
<h2>4. Effect of refunds and chargebacks on access</h2>
<p>If a payment is fully refunded, or the payment is reversed by your bank (a chargeback), the paid access linked to that payment ends. A partial refund does not by itself end access.</p>
<h2>5. Failed payments</h2>
<p>If a renewal payment fails, the payment provider may retry. While the payment is overdue your account may return to the Free plan. It returns to your paid plan when the payment succeeds.</p>
<h2>6. Price changes and renewals</h2>
<p>Plans renew at the price shown at checkout. If we change a price, we will tell you before it applies to your next renewal, and you can cancel before then. {{renewalNoticeStatement}}</p>
<h2>7. Your legal rights</h2>
<p>{{statutoryRightsStatement}}</p>
<h2>8. Contact</h2>
<p>{{legalName}}, {{address}}, {{supportEmail}}.</p>`)
};

pages['acceptable-use'] = {
  title: 'Acceptable Use Policy', slug: 'acceptable-use', versionKey: 'aup', summary: 'What you may and may not do on CLI.',
  body: T(`
<p>Version {{aupVersion}}. To keep CLI safe and fair for everyone, you agree not to:</p>
<ul><li>break the law, or help anyone else to;</li><li>try to get into accounts, servers or data that are not yours, or test our security without written permission;</li><li>overload, scrape or copy CLI at scale, or resell or republish the lessons, dictionary or formulas;</li><li>share your account, or get around plan limits, device limits or payment checks;</li><li>upload or write notes that are unlawful, abusive or infringe other people's rights (notes are private to your account, but we may act if we are told of misuse);</li><li>use CLI to harass others or to spread malware;</li><li>pretend to be someone else, or misuse the support or refund process.</li></ul>
<p>We may limit or close accounts that break these rules. To report misuse or a security problem, email {{supportEmail}}.</p>`)
};

pages.disclaimer = {
  title: 'Educational Disclaimer', slug: 'disclaimer', versionKey: 'disclaimer', summary: 'CLI is for learning. It is not professional advice or a qualification.',
  body: T(`
<p>Version {{disclaimerVersion}}.</p>
<ul><li><strong>Education only.</strong> CLI explains ideas in science, mathematics and computing. It is not professional advice of any kind: not medical, legal, engineering, safety, financial or other regulated advice, and not a diagnosis.</li>
<li><strong>No qualification.</strong> Using CLI does not give you a degree, certificate, licence or accreditation, and it does not prepare you for any specific exam unless a lesson says so.</li>
<li><strong>Accuracy.</strong> We work to be accurate, but mistakes happen. Each topic shows a status: <em>planned</em> (not written yet), <em>outline</em>, <em>draft</em>, <em>needs review</em>, <em>verified</em> or <em>published</em>. A topic is only <em>verified</em> after a named human reviewer signs it off. Until then, check important facts against a trusted textbook or teacher. As of this version no lesson has been marked verified.</li>
<li><strong>Calculators and tools.</strong> The calculator, solver and graph plotter are learning aids. Check results before relying on them for anything that matters.</li>
<li><strong>Experiments and safety.</strong> Do not attempt any experiment or activity described in a lesson without proper supervision and safety training.</li>
<li><strong>Not a substitute.</strong> For real-world decisions, speak to a qualified professional.</li></ul>`)
};

pages.cookies = {
  title: 'Cookie and Local Storage Notice', slug: 'cookies', versionKey: 'cookies', summary: 'What CLI stores in your browser, and why.',
  body: T(`
<p>Version {{cookiesVersion}}. CLI uses a small amount of storage in your browser. We do <strong>not</strong> use advertising or analytics cookies or trackers, so there is no cookie banner to accept.</p>
<table><thead><tr><th>Item</th><th>Where</th><th>Purpose</th><th>Needed?</th></tr></thead><tbody>
<tr><td><code>cli_session</code></td><td>Cookie (HttpOnly, SameSite=Lax, set only when you sign in)</td><td>Keeps you signed in on this device</td><td>Strictly necessary for signed-in features</td></tr>
<tr><td><code>cli.*</code> (theme, progress, bookmarks, notes, tasks, calculator and graph settings, recent topics)</td><td>Local Storage</td><td>Remembers your preferences and study data on this device</td><td>Needed for the features you use</td></tr>
<tr><td><code>cli-local</code></td><td>IndexedDB</td><td>Queue of changes waiting to sync, the last synced copy, open sync conflicts, and the last confirmed plan (so the app can show it offline)</td><td>Only when signed in</td></tr>
<tr><td><code>cli-*</code> caches</td><td>Cache Storage (service worker)</td><td>Stores the app so it opens and works offline</td><td>Optional; you can remove it on the My study page</td></tr></tbody></table>
<p>None of these store passwords or payment card details. When you open checkout, Paddle's script runs and may set its own cookies; those are described in Paddle's own notices. You can clear any of the items above in your browser settings; signing in again restores synced data from your account.</p>`)
};

pages['app-terms'] = {
  title: 'App Terms (End User Licence)', slug: 'app-terms', versionKey: 'app', summary: 'Extra terms for the installable CLI app (PWA) and the Android app.',
  body: T(`
<p>Version {{appVersion}}. These terms apply when you install CLI as an app on your device, in addition to the <a href="{{root}}legal/terms.html">Terms and Conditions</a>.</p>
<h2>1. What the app is</h2>
<p>The Android app is a wrapper that opens the same CLI website in full-screen. The installable web app (PWA) is the website saved to your home screen. Both use the same account, plans and data as the website. They show the same lessons and tools; any difference is listed in the Feature Parity Report.</p>
<h2>2. Licence</h2>
<p>{{legalName}} gives you a personal, non-exclusive, non-transferable, revocable licence to install and use the app on devices you own or control, for your own learning.</p>
<h2>3. Getting the app safely</h2>
<p>Only install CLI from <strong>{{productionDomain}}</strong>. The Android installer is distributed outside an app store, so Android may ask you to allow installs from your browser. Check the version, size and checksum on the <a href="{{root}}download.html">download page</a>. Updates must be signed with the same key as the version you installed; if the signature does not match, Android will refuse the update.</p>
<h2>4. Restrictions</h2>
<p>Do not copy, modify, decompile or redistribute the app, or remove notices, except where the law allows.</p>
<h2>5. Updates and ending</h2>
<p>The app shows the live website, so content and features may change without a new download. You can uninstall at any time. Your account and data are not removed by uninstalling; delete your account from the Account page if you want that.</p>
<h2>6. No warranty, liability and law</h2>
<p>{{appWarrantyClause}} Governing law: {{governingJurisdiction}}.</p>`)
};

const supportBody = T(`
<p>We are happy to help with accounts, payments, refunds, data requests and bugs.</p>
<div class="card flat"><h2>Email support</h2><p class="big">{{supportEmailLink}}</p><p class="muted small">Please write from the address on your account and tell us which device and plan you use. Do <strong>not</strong> send passwords or card numbers.</p><p>Response time: {{supportResponseTime}}</p></div>
<div class="card flat"><h2>Run by</h2><p>{{legalName}} ({{entityType}}), trading as {{tradingName}}<br>{{address}}</p></div>
<h2>Common questions</h2>
<dl class="faq">
<dt>How do I cancel?</dt><dd>Sign in, open Account &gt; Manage billing. See the <a href="{{root}}legal/refunds.html">Refund and Cancellation Policy</a>.</dd>
<dt>I paid but still see the Free plan.</dt><dd>Paid access starts after our payment provider confirms the payment to our servers, usually within a minute or two. Reload the Account page. If it still shows Free after 15 minutes, email us with your payment receipt.</dd>
<dt>I forgot my password.</dt><dd>Use "Forgot password" on the sign-in form. The link we email works once and expires in an hour.</dd>
<dt>How do I get or delete my data?</dt><dd>Account &gt; Your data: export everything as a file, or delete your account.</dd>
<dt>Two of my devices show different notes.</dt><dd>Open Account &gt; Sync. If two devices changed the same note, you will be asked which version to keep. Nothing is overwritten without your choice.</dd>
<dt>The app will not install on Android.</dt><dd>See the troubleshooting section of the <a href="{{root}}download.html">download page</a>.</dd>
</dl>`);
module.exports = { pages, supportBody };

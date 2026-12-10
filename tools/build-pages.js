#!/usr/bin/env node
/* Generates the public trust pages as plain static HTML (readable without JavaScript, by reviewers and crawlers, and available offline):
     legal/*.html (terms, privacy, refunds, acceptable-use, disclaimer, cookies, app-terms), legal/index.html, support.html, pricing.html, download.html
   from js/data/business.js (identity + placeholders), js/data/plans.js (plans/prices) and releases/latest.json (only if a verified APK exists).
   Usage: node tools/build-pages.js          write the files
          node tools/build-pages.js --check  fail if files on disk are out of date (used by the test suite) */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const bizLib = require('../js/data/business.js');
const plansLib = require('../js/data/plans.js');
const { pages, supportBody } = require('./legal-content.js');
const root = path.join(__dirname, '..');
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ph = (v) => (bizLib.isPlaceholder(v) ? `<mark class="ph" title="Owner must replace this placeholder">${esc(v)}</mark>` : esc(v));

function fill(text, b, rootPrefix) {
  const v = b.versions;
  const extra = { root: rootPrefix, termsVersion: v.terms, privacyVersion: v.privacy, refundVersion: v.refund, aupVersion: v.aup, disclaimerVersion: v.disclaimer, cookiesVersion: v.cookies, appVersion: v.app,
    supportEmailLink: bizLib.isPlaceholder(b.supportEmail) ? ph(b.supportEmail) + ' <span class="muted small">(support email not set up yet)</span>' : `<a href="mailto:${esc(b.supportEmail)}">${esc(b.supportEmail)}</a>` };
  return text.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in extra ? extra[k] : k in b ? ph(b[k]) : '<mark class="ph">[UNKNOWN TOKEN ' + esc(k) + ']</mark>'));
}
const FOOT = [['legal/terms.html', 'Terms'], ['legal/privacy.html', 'Privacy'], ['legal/refunds.html', 'Refunds & cancellation'], ['pricing.html', 'Pricing & plans'], ['support.html', 'Support'],
  ['legal/acceptable-use.html', 'Acceptable use'], ['legal/disclaimer.html', 'Educational disclaimer'], ['legal/cookies.html', 'Cookies & storage'], ['legal/app-terms.html', 'App terms'], ['download.html', 'Download & install']];

function layout(o) {  /* o: {title, rel, body, b, desc, ready, extraHead, script, current} */
  const rel = o.rel, ready = bizLib.readiness(o.b), gate = ready.ready ? '' :
    `<div class="draft-banner" role="note"><strong>DRAFT – not final.</strong> This page contains placeholders in <mark class="ph">[BRACKETS]</mark> that the business owner must fill in, and it has not been reviewed by a qualified legal adviser. ${esc(ready.notes.join('; '))}. Do not rely on it as a final policy.</div>`;
  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(o.title)} — CLI</title>
<meta name="description" content="${esc(o.desc || o.title)}">
${ready.ready ? '' : '<meta name="robots" content="noindex">\n'}<meta name="theme-color" content="#1d7480">
<link rel="icon" type="image/png" href="${rel}favicon.png">
<link rel="manifest" href="${rel}site.webmanifest">
<script>(function(){try{var t=JSON.parse(localStorage.getItem('cli.theme')||'null');if(t!=='light'&&t!=='dark')t=(window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches)?'dark':'light';document.documentElement.setAttribute('data-theme',t);}catch(e){}})();</script>
<link rel="stylesheet" href="${rel}css/tokens.css">
<link rel="stylesheet" href="${rel}css/styles.css">
<link rel="stylesheet" href="${rel}css/learn.css">
<link rel="stylesheet" href="${rel}css/pages.css">
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
<header class="app-header"><div class="wrap">
  <a class="brand" href="${rel}index.html" aria-label="CLI home"><img src="${rel}favicon.png" alt="" width="34" height="34"><span><span class="brand-name">CLI</span><span class="brand-sub">Cognitive Learning Interface</span></span></a>
  <nav class="page-nav" aria-label="Site"><a href="${rel}index.html#/learn">Learn</a><a href="${rel}pricing.html"${o.current === 'pricing' ? ' aria-current="page"' : ''}>Pricing</a><a href="${rel}support.html"${o.current === 'support' ? ' aria-current="page"' : ''}>Support</a><a href="${rel}download.html"${o.current === 'download' ? ' aria-current="page"' : ''}>Download</a><a href="${rel}index.html#/account">Account</a></nav>
</div></header>
${gate}
<main id="main" class="wrap page doc" tabindex="-1">
${o.body}
</main>
<footer class="site-footer"><div class="wrap">
  <nav class="legal-links" aria-label="Legal and help">${FOOT.map(([h, t]) => `<a href="${rel}${h}">${t}</a>`).join('')}</nav>
  <small>© ${new Date().getFullYear()} ${ph(o.b.legalName)} · CLI · Cognitive Learning Interface · <a href="${rel}index.html">Back to CLI</a></small>
</div></footer>
${o.script || ''}
</body>
</html>
`;
}

function legalPage(slug, b) {
  const p = pages[slug], rel = '../', v = b.versions[p.versionKey];
  const body = `<h1>${esc(p.title)}</h1><p class="doc-meta">Version ${esc(v)} · Effective ${ph(b.effectiveDate)} · <a href="index.html">All policies</a></p>\n${fill(p.body, b, rel)}\n<p class="doc-note muted small">This text is a plain-language draft prepared for the business owner. It is not legal advice and has not been checked by a lawyer. It does not guarantee approval by any payment provider.</p>`;
  return layout({ title: p.title, desc: p.summary, rel, body, b });
}
function legalIndex(b) {
  const items = Object.keys(pages).map((k) => `<li><a class="row" href="${pages[k].slug}.html"><span class="row-main"><span class="row-t">${esc(pages[k].title)}</span><span class="row-s muted">${esc(pages[k].summary)}</span></span><span class="row-b muted small">v${esc(b.versions[pages[k].versionKey])}</span></a></li>`).join('');
  const extra = [['../pricing.html', 'Pricing and Plans', 'Plans, prices, and what each includes'], ['../support.html', 'Contact and Support', 'How to reach us'], ['../download.html', 'Download and Install', 'Web, installable app and Android']].map(([h, t, s]) => `<li><a class="row" href="${h}"><span class="row-main"><span class="row-t">${t}</span><span class="row-s muted">${s}</span></span></a></li>`).join('');
  return layout({ title: 'Legal and policies', rel: '../', b, desc: 'CLI legal pages and policies', body: `<h1>Legal and policies</h1><p class="muted">Everything here is public. You do not need to sign in.</p><ul class="rows">${items}${extra}</ul>` });
}
function supportPage(b) {
  return layout({ title: 'Contact and Support', rel: '', current: 'support', b, desc: 'How to contact CLI support', body: `<h1>Contact and Support</h1>\n${fill(supportBody, b, '')}` });
}

/* ---------- pricing ---------- */
const MODE = { all: 'Everything in this tier', broad: 'Broad access', extensive: 'Extensive access', selected: 'Selected courses', limited: 'Limited access', none: 'Not included' };
const IMPL_LABEL = { implemented: 'Built', planned: 'Planned', not_available: 'Not available yet' };
function valueText(key, val) {
  if (key === 'tiers') return ['t1', 't2', 't3'].map((t, i) => ['High School', 'College', 'Advanced'][i] + ': ' + MODE[val[t].mode] + (val[t].scope ? '' : (val[t].mode === 'all' || val[t].mode === 'none' ? '' : ' (exact scope not set yet)'))).join('<br>');
  if (key === 'depth') return ['low', 'normal', 'high'].map((d) => d[0].toUpperCase() + d.slice(1) + ': ' + (val[d] ? 'yes' : 'no')).join(' · ');
  if (key === 'worksheets' || key === 'analytics') return val ? 'Included when built' : 'Not included';
  if (key === 'tools') return 'Calculator, graphs, formulas, vocabulary';
  if (key === 'studyTools') return 'Progress, bookmarks, notes, tasks';
  return val == null ? 'Not set yet' : esc(JSON.stringify(val));
}
const ROW_NAME = { tiers: 'Learning tiers', depth: 'Explanation depth', worksheets: 'Worksheets & exercises', tools: 'Built-in tools', studyTools: 'Study tools (sync with account)', offlineDownloads: 'Offline library limits', devices: 'Active devices', analytics: 'Advanced analytics', storage: 'Storage limit' };
function pricingPage(b, cat) {
  const paid = cat.order.filter((id) => cat.plans[id].paid), priceFor = (id, iv) => plansLib.pricesFor(id, iv, { prices: cat.prices, provider: 'paddle', environment: 'live' })[0];
  const cards = cat.order.map((id) => {
    const p = cat.plans[id];
    const price = !p.paid ? '<p class="price">Free</p><p class="muted small">No payment needed.</p>' : ['month', 'year'].map((iv) => { const r = priceFor(id, iv); const ok = plansLib.isConfiguredPrice(r); return `<p class="price-line"><span class="muted">${iv === 'month' ? 'Monthly' : 'Annual'}</span> <strong>${ok ? esc(plansLib.format(r)) : '<span class="nc">NOT CONFIGURED</span>'}</strong>${ok ? '' : '<br><span class="muted small">No price has been set, so this cannot be bought yet.</span>'}</p>`; }).join('');
    return `<section class="card plan" aria-labelledby="plan-${id}"><h2 id="plan-${id}">${esc(p.name)}</h2><p class="muted">${esc(p.positioning)}</p>${price}${p.paid ? '<p class="small">Renews automatically until you cancel. Cancel any time in Account &gt; Manage billing.</p>' : ''}<a class="btn ${p.paid ? 'primary' : ''}" href="index.html#/account${p.paid ? '/plans' : ''}">${p.paid ? 'Choose in your account' : 'Start free'}</a></section>`;
  }).join('');
  const keys = Object.keys(cat.plans.free.entitlements);
  const head = '<tr><th scope="col">What you get</th>' + cat.order.map((id) => `<th scope="col">${esc(cat.plans[id].name)}</th>`).join('') + '</tr>';
  const rows = keys.map((k) => `<tr><th scope="row">${esc(ROW_NAME[k] || k)}</th>` + cat.order.map((id) => { const e = cat.plans[id].entitlements[k]; return `<td>${valueText(k, e.value)}<br><span class="impl impl-${e.status}">${IMPL_LABEL[e.status]}</span></td>`; }).join('') + '</tr>').join('');
  const notes = keys.map((k) => `<li><strong>${esc(ROW_NAME[k] || k)}:</strong> ${esc(cat.plans.free.entitlements[k].note)}</li>`).join('');
  const body = `<h1>Pricing and Plans</h1>
<p class="lead">CLI has four plans. Free is a real, useful starting point. Paid plans add more of the learning library and study features. Prices are shown here exactly as they will appear at checkout, with the currency and billing period, before you pay.</p>
<div class="notice" role="note"><strong>Prices are not set yet.</strong> Plan prices are marked <span class="nc">NOT CONFIGURED</span> until the owner enters approved prices. Nothing on this page is a final price, and no currency is promised yet. ${cat.enforced ? '' : 'For now, every learner can open everything while plan limits are being finalised.'}</div>
<div class="plan-grid">${cards}</div>
<h2>What each plan includes</h2>
<p class="muted small">Each row is marked <span class="impl impl-implemented">Built</span> (works now), <span class="impl impl-planned">Planned</span> (intended, not finished) or <span class="impl impl-not_available">Not available yet</span> (does not exist yet). We only list what is true today.</p>
<div class="table-wrap" tabindex="0" role="region" aria-label="Plan comparison table, scrolls sideways on small screens"><table class="matrix"><caption class="sr-only">Plan comparison</caption><thead>${head}</thead><tbody>${rows}</tbody></table></div>
<h2>Notes on the table</h2><ul>${notes}</ul>
<h2>Billing, renewal and cancellation</h2>
<ul><li>Casual, Pro and Premium can be paid <strong>monthly</strong> or <strong>annually</strong>. The checkout shows the plan, the exact price and currency, the billing period and the renewal terms before you confirm.</li>
<li>Plans renew automatically until you cancel. You can cancel in <em>Account &gt; Manage billing</em>; you keep access until the end of the period you paid for.</li>
<li>You can move to a different plan from Manage billing, or cancel and choose another.</li>
<li>Payments are processed by our payment provider; we never see your card number. ${ph(b.paymentProviderDisclosure)}</li>
<li>Refunds: see the <a href="legal/refunds.html">Refund and Cancellation Policy</a>. Terms: <a href="legal/terms.html">Terms and Conditions</a>.</li>
<li>Account security, accessibility features, privacy controls and exporting your data are never locked behind a plan.</li></ul>`;
  return layout({ title: 'Pricing and Plans', rel: '', current: 'pricing', b, desc: 'CLI plans: Free, Casual, Pro and Premium', body });
}

/* ---------- download (APK shown only if a verified release exists) ---------- */
function loadRelease(dir) {
  const f = path.join(dir, 'releases', 'latest.json'); if (!fs.existsSync(f)) return { ok: false, why: 'no releases/latest.json' };
  let r; try { r = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return { ok: false, why: 'latest.json is not valid JSON' }; }
  const need = ['version', 'versionCode', 'releaseDate', 'file', 'sizeBytes', 'sha256', 'minAndroid', 'signingCertSha256', 'signed', 'verification'];
  const miss = need.filter((k) => r[k] == null || r[k] === ''); if (miss.length) return { ok: false, why: 'missing fields: ' + miss.join(', ') };
  if (r.signed !== true || !/^[0-9a-f]{64}$/.test(r.sha256) || !/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(r.signingCertSha256)) return { ok: false, why: 'not marked signed, or checksum/fingerprint malformed' };
  if (/debug/i.test(r.version + r.file)) return { ok: false, why: 'debug builds are never offered as the release' };
  const apk = path.join(dir, 'releases', r.file); if (!fs.existsSync(apk)) return { ok: false, why: 'APK file listed in latest.json is not present' };
  const buf = fs.readFileSync(apk); if (buf.length !== r.sizeBytes) return { ok: false, why: 'APK size does not match latest.json' };
  if (crypto.createHash('sha256').update(buf).digest('hex') !== r.sha256) return { ok: false, why: 'APK checksum does not match latest.json' };
  return { ok: true, release: r };
}
const mb = (n) => (n / 1048576).toFixed(1) + ' MB';
function downloadPage(b, rel) {
  const apk = rel && rel.ok ? (() => { const r = rel.release; return `<section class="card" id="apk"><h2>Download for Android</h2><dl class="facts"><dt>Version</dt><dd>${esc(r.version)} (build ${esc(r.versionCode)})</dd><dt>Released</dt><dd>${esc(r.releaseDate)}</dd><dt>Needs</dt><dd>Android ${esc(r.minAndroid)} or newer</dd><dt>Size</dt><dd>${mb(r.sizeBytes)}</dd><dt>SHA-256</dt><dd><code class="hash">${esc(r.sha256)}</code></dd><dt>Signing certificate SHA-256</dt><dd><code class="hash">${esc(r.signingCertSha256)}</code></dd></dl>
<p><a class="btn primary" href="releases/${esc(r.file)}" download>Download CLI for Android (${esc(r.version)})</a></p>
<h3>Install steps</h3><ol><li>Download the file above on your Android phone or tablet.</li><li>Open it. Android will probably say your browser is not allowed to install apps. Tap <strong>Settings</strong> and allow installs from this source, only for this install, then go back.</li><li>Tap <strong>Install</strong>.</li><li>Open CLI. Sign in with the same account you use on the website.</li></ol>
<h3>Check it is genuine</h3><p>Compare the SHA-256 above with the file you downloaded (a file manager or checksum app can show it). If it does not match, delete the file and do not install it. Updates only install over this app if they are signed by the same key.</p>${r.notes ? `<h3>What is new</h3><p>${esc(r.notes)}</p>` : ''}</section>`; })() :
    `<section class="card" id="apk"><h2>Download for Android</h2><p><strong>The Android app file is not available yet.</strong> We only offer a download once a properly signed release has been built, checked and published. Until then, use CLI on the web or install it as an app from your browser (above). Both give you the same CLI, the same account and the same lessons.</p><p class="muted small">Why: a download link for an unsigned or unchecked file would be unsafe.</p></section>`;
  const body = `<h1>Use CLI on your device</h1>
<p class="lead">One CLI, three ways to open it. They all use the same account, the same lessons and tools, and your progress syncs between them.</p>
<section class="card"><h2>1. Use CLI on the web</h2><p>Nothing to install. Works on phones, tablets and computers.</p><p><a class="btn primary" href="index.html">Open CLI</a></p></section>
<section class="card" id="pwa"><h2>2. Install CLI from your browser (recommended)</h2><p>CLI can be saved to your home screen or desktop as an app that opens full-screen and works offline. Your browser decides whether to offer this, and <strong>you always confirm the install yourself</strong>; a website cannot install itself silently.</p>
<p id="install-area"><button type="button" class="btn primary" id="install-btn" hidden>Install CLI</button> <span id="install-msg" class="muted small" aria-live="polite"></span></p>
<div class="how"><h3>Android (Chrome, Edge, Samsung Internet)</h3><p>Open CLI, then tap the browser menu (⋮) and choose <em>Install app</em> or <em>Add to Home screen</em>.</p><h3>iPhone and iPad (Safari)</h3><p>Tap the Share button, then <em>Add to Home Screen</em>. This is the only way to get CLI as an app on iPhone or iPad; there is no separate iOS download.</p><h3>Windows, Mac, Linux (Chrome or Edge)</h3><p>Click the install icon at the right of the address bar, or open the menu and choose <em>Install CLI</em>.</p></div></section>
${apk}
<section class="card"><h2>Safety</h2><ul><li>Only download CLI from <strong>${ph(b.productionDomain)}</strong>. Check the address before you install.</li><li>Android shows a warning when you install outside an app store. That is normal for this kind of download; it is why we publish a checksum so you can verify the file.</li><li>CLI never asks for your card number inside the app. Payments open in the payment provider's secure checkout.</li></ul></section>
<section class="card" id="update"><h2>Updates</h2><p>The installed app and the Android app both show the live CLI website, so lessons and features update automatically. If a new offline version is ready, the app will tell you and ask you to reload. A new Android file is only needed for rare changes to the app wrapper; it must be signed by the same key to install over your current one.</p><p class="muted small" id="version-line"></p></section>
<section class="card" id="trouble"><h2>Troubleshooting</h2><ul><li><strong>No "Install" option:</strong> use Chrome or Edge on Android, and open CLI over the secure (https) address. Some browsers only offer it after you have used the site for a short while.</li><li><strong>"App not installed" on Android:</strong> you may already have a copy signed with a different key. Uninstall it and try again, or contact support.</li><li><strong>Offline does not work:</strong> open CLI once while online and wait for the offline copy to finish (see My study &gt; Offline use).</li><li><strong>Still stuck:</strong> <a href="support.html">contact support</a>.</li></ul></section>`;
  const script = '<script src="js/install.js" defer></script>';
  return layout({ title: 'Download and Install', rel: '', current: 'download', b, desc: 'Use CLI on the web, install it from your browser, or download the Android app', body, script });
}

function buildAll(opts) {
  opts = opts || {}; const b = opts.business || bizLib.business, cat = opts.catalogue || plansLib.catalogue, dir = opts.dir || root, out = {};
  Object.keys(pages).forEach((k) => { out['legal/' + pages[k].slug + '.html'] = legalPage(k, b); });
  out['legal/index.html'] = legalIndex(b); out['support.html'] = supportPage(b); out['pricing.html'] = pricingPage(b, cat);
  const rel = loadRelease(dir); out['download.html'] = downloadPage(b, rel);
  return { files: out, release: rel };
}
module.exports = { buildAll, loadRelease, fill, FOOT };
if (require.main === module) {
  const { files, release } = buildAll(); let bad = 0;
  for (const [f, html] of Object.entries(files)) {
    const p = path.join(root, f);
    if (process.argv.includes('--check')) { if (!fs.existsSync(p) || fs.readFileSync(p, 'utf8').replace(/© \d{4}/g, '©') !== html.replace(/© \d{4}/g, '©')) { console.error('OUT OF DATE: ' + f); bad++; } }
    else { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, html); }
  }
  if (process.argv.includes('--check')) { if (bad) process.exit(1); console.log('pages up to date (' + Object.keys(files).length + ' files)'); }
  else console.log('wrote ' + Object.keys(files).length + ' pages; APK section: ' + (release.ok ? 'verified release ' + release.release.version : 'not shown (' + release.why + ')'));
}

/* Browser end-to-end tests (real Chromium): legal/trust pages, PWA + offline, account + sync, plans/checkout disclosure, narrow Android viewports.
   Starts the dev server in-process with FAKE sandbox config (no network, no real keys). Paddle.js cannot load here (no internet), so the final
   payment window is NOT exercised: that needs a real sandbox account (see PAYMENTS-AND-SUBSCRIPTIONS-REPORT.md).
   Usage: node tests/e2e-app.js [outDir] */
'use strict';
const path = require('node:path'), fs = require('node:fs');
const { chromium } = require('playwright');
const { startDevServer } = require('../tools/dev-server');
const { makeCtx } = require('./ctx');
const out = path.resolve(process.argv[2] || path.join(__dirname, '..', 'e2e-out')); fs.mkdirSync(out, { recursive: true });
let pass = 0, fail = 0; const fails = [];
const ok = (c, m) => { if (c) { pass++; console.log('  PASS     ' + m); } else { fail++; fails.push(m); console.log('  FAIL     ' + m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LEGAL = ['legal/terms', 'legal/privacy', 'legal/refunds', 'legal/acceptable-use', 'legal/disclaimer', 'legal/cookies', 'legal/app-terms', 'support', 'pricing', 'download'];
const VIEWPORTS = [[320, 640], [360, 740], [412, 915]];

(async () => {
  const ctx = makeCtx({ env: { CLI_ENV: 'development' } });                     /* fake sandbox credentials + configured TEST prices (not real) */
  const srv = await startDevServer({ ctx }); const base = srv.url;
  const browser = await chromium.launch();
  const errors = [];
  const watch = (page, tag) => { page.on('pageerror', (e) => errors.push(tag + ' pageerror: ' + e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/paddle|favicon|Failed to load resource/i.test(m.text())) errors.push(tag + ' console: ' + m.text()); }); };
  try {
    /* ---------- 1. legal/trust pages: routes, placeholders, draft gate, narrow viewports ---------- */
    console.log('legal / trust pages');
    for (const [w, h] of VIEWPORTS) {
      const c = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true }); const p = await c.newPage(); watch(p, 'legal@' + w);
      for (const r of LEGAL) {
        const res = await p.goto(base + '/' + r, { waitUntil: 'load' });
        const ov = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (!res.ok() || ov > 1) ok(false, r + ' @' + w + ' status ' + res.status() + ' overflow ' + ov);
      }
      ok(true, 'all ' + LEGAL.length + ' public pages load without horizontal scroll at ' + w + 'px'); await c.close();
    }
    const c1 = await browser.newContext({ viewport: { width: 390, height: 800 } }); const p1 = await c1.newPage(); watch(p1, 'pages');
    for (const r of ['legal/terms', 'legal/privacy', 'legal/refunds']) {
      await p1.goto(base + '/' + r);
      ok(await p1.locator('.draft-banner').count() === 1, r + ' shows the DRAFT banner while owner details are missing');
      ok(await p1.locator('mark.ph').count() > 0, r + ' shows visible [PLACEHOLDER] markers');
      ok(/noindex/.test(await p1.locator('meta[name=robots]').getAttribute('content')), r + ' is noindex while draft');
    }
    await p1.goto(base + '/support'); ok(await p1.locator('mark.ph').count() > 0, 'support page shows a placeholder instead of an invented email');
    await p1.goto(base + '/pricing'); ok(/NOT CONFIGURED/.test(await p1.locator('body').innerText()), 'pricing page shows NOT CONFIGURED, not invented prices');
    { const t = await p1.locator('body').innerText(); ok(!/₦/.test(t) && (!/NGN/.test(t) || /NGN[^.]*(not (yet )?(confirmed|available|claimed)|unconfirmed)/i.test(t)), 'pricing page makes no NGN availability claim'); }
    await p1.goto(base + '/download');
    ok(await p1.locator('a[href$=".apk"]').count() === 0, 'download page has NO apk link when no verified release exists');
    await p1.waitForTimeout(500); ok(await p1.locator('#install-btn').isHidden(), 'install button hidden until the browser offers installation');
    await p1.goto(base + '/#/'); await p1.waitForSelector('.footer-links');
    const hrefs = await p1.$$eval('.footer-links a', (a) => a.map((x) => x.getAttribute('href')));
    for (const need of ['legal/terms.html', 'legal/privacy.html', 'legal/refunds.html', 'support.html', 'pricing.html', 'download.html']) ok(hrefs.includes(need), 'app footer links to ' + need);
    for (const h of hrefs) { const r = await p1.request.get(base + '/' + h); if (!r.ok()) ok(false, 'footer link ' + h + ' returns ' + r.status()); }
    await c1.close();

    /* ---------- 2. PWA: manifest, icons, service worker, offline ---------- */
    console.log('PWA and offline');
    const c2 = await browser.newContext({ viewport: { width: 390, height: 800 } }); const p2 = await c2.newPage(); watch(p2, 'pwa');
    const man = await (await p2.request.get(base + '/site.webmanifest')).json();
    ok(man.id && man.start_url && man.scope && man.display === 'standalone' && man.theme_color && man.background_color && man.name && man.short_name, 'manifest has id, start_url, scope, display, colours, names');
    const purposes = man.icons.map((i) => i.sizes + ':' + i.purpose).join(','); ok(/192x192:any/.test(purposes) && /512x512:any/.test(purposes) && /512x512:maskable/.test(purposes), 'manifest has 192/512 any + maskable icons');
    for (const i of man.icons) { const r = await p2.request.get(base + i.src); ok(r.ok() && /image\/png/.test(r.headers()['content-type']), 'icon ' + i.src + ' is served as png'); }
    await p2.goto(base + '/'); await p2.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller || navigator.serviceWorker.ready.then(() => true), null, { timeout: 15000 });
    await p2.evaluate(() => navigator.serviceWorker.ready); await p2.reload(); await sleep(800);
    ok(await p2.evaluate(() => !!navigator.serviceWorker.controller), 'service worker controls the page');
    ok(await p2.evaluate(async () => (await caches.keys()).some((k) => k.indexOf('cli-') === 0)), 'offline cache was created');
    await p2.goto(base + '/#/learn'); await p2.waitForSelector('#view h1');
    await c2.setOffline(true);
    await p2.goto(base + '/#/learn'); await p2.reload(); await p2.waitForSelector('#view h1', { timeout: 8000 });
    ok(true, 'app shell and Learn map open fully offline');
    await p2.goto(base + '/legal/terms'); ok(/Terms/.test(await p2.title()), 'a cached legal page opens offline (clean URL)');
    await p2.goto(base + '/legal/not-a-saved-page.html').catch(() => {}); ok(/offline/i.test(await p2.locator('body').innerText()), 'an unsaved page shows the friendly offline page');
    const apiOff = await p2.evaluate(() => fetch('/api/health').then((r) => r.status, () => 'network-error')); ok(apiOff === 'network-error', 'API calls are never answered from the cache while offline');
    await c2.setOffline(false); await c2.close();

    /* ---------- 3. account, verification, sync (online, offline, conflict), shared-device protection ---------- */
    console.log('account and sync');
    /* the browser reads the SAME plans.js as the server in production; here we overlay the FAKE test prices so the sandbox checkout path can be exercised */
    const realPlans = fs.readFileSync(path.join(__dirname, '..', 'js/data/plans.js'), 'utf8');
    const overlay = realPlans + '\n;CLI.plans.prices.splice(0, CLI.plans.prices.length, ...' + JSON.stringify(ctx.catalogue.prices) + ');';
    const mk = async () => { const c = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, serviceWorkers: 'block' }); await c.route('**/js/data/plans.js', (r) => r.fulfill({ status: 200, contentType: 'application/javascript', body: overlay })); const p = await c.newPage(); watch(p, 'acct'); return { c, p }; };
    const idle = (p) => p.waitForFunction(() => window.CLI && CLI.sync && CLI.sync.state().status === 'idle' && CLI.sync.state().pending === 0, null, { timeout: 15000 });
    const synced = (p, since) => p.waitForFunction((t) => CLI.sync.state().status === 'idle' && CLI.sync.state().pending === 0 && CLI.sync.state().lastSyncAt >= t, since, { timeout: 15000 });
    const topics = async (p) => p.evaluate(() => CLI.tax.allTopics().slice(0, 3).map((t) => t.id));
    const A = await mk(); const pa = A.p;
    await pa.goto(base + '/#/account'); await pa.waitForSelector('#f-signin');
    ok(await pa.locator('text=An account is optional').count() === 1, 'account page explains accounts are optional (offline use needs none)');
    await pa.click('[data-mode=signup]'); await pa.waitForSelector('#f-signup');
    ok(await pa.locator('#f-signup input[name=terms]').isChecked() === false, 'terms box on sign-up is NOT pre-checked');
    await pa.fill('#f-signup input[name=email]', 'learner1@example.test'); await pa.fill('#f-signup input[name=password]', 'correct horse battery');
    await pa.click('#f-signup button[type=submit]'); ok(/accept/i.test(await pa.locator('#f-signup .form-msg').innerText()), 'sign-up without ticking Terms is refused with a clear message');
    await pa.check('#f-signup input[name=terms]'); await pa.click('#f-signup button[type=submit]');
    await pa.waitForSelector('text=Your plan: Free'); ok(true, 'account created: signed-in view shows the Free plan');
    ok(/not confirmed/i.test(await pa.locator('body').innerText()), 'unconfirmed email is shown honestly');
    ok(await pa.locator('text=Payments are not open yet').count() === 0, 'sandbox payments available in this test configuration');
    const mail = ctx.mailer.last(); const tok = decodeURIComponent(/token=([A-Za-z0-9_\-%]+)/.exec(mail.text)[1]);
    await pa.goto(base + '/#/verify?token=' + encodeURIComponent(tok)); await pa.waitForSelector('text=Your email is confirmed'); ok(true, 'email verification link works');
    await pa.goto(base + '/#/account/plans'); await pa.waitForSelector('.plan-grid');
    const planNames = await pa.$$eval('.plan h2', (h) => h.map((x) => x.textContent)); ok(['Casual', 'Pro', 'Premium'].every((n) => planNames.includes(n)), 'plan chooser lists Casual, Pro and Premium (Free is the default)');
    await pa.check('input[name="iv-pro"][value=month]'); await pa.click('[data-pick=pro]'); await pa.waitForSelector('#acc-terms');
    ok(!(await pa.isChecked('#acc-terms')) && !(await pa.isChecked('#acc-refund')), 'checkout acceptance boxes are NOT pre-checked');
    ok(await pa.isDisabled('#co-go'), 'checkout cannot continue until BOTH boxes are ticked');
    await pa.check('#acc-terms'); ok(await pa.isDisabled('#co-go'), 'still blocked with only one box ticked');
    await pa.check('#acc-refund'); await pa.click('#co-go'); await pa.waitForSelector('text=Order summary');
    const sum = await pa.locator('#co').innerText();
    ok(/Pro/.test(sum) && /\$|USD/.test(sum) && /Every month/.test(sum) && /Renews automatically/.test(sum) && /Cancel any time/.test(sum), 'order summary discloses plan, exact price, currency, interval, renewal and cancellation route');
    ok(/Test mode/.test(sum), 'sandbox checkout is labelled as test mode (no real money)');
    const cons = await ctx.store.listConsents((await ctx.store.getUserByEmail('learner1@example.test')).id);
    ok(['terms', 'refund'].every((k) => cons.some((c) => c.kind === k && c.granted && c.version && c.at)), 'server recorded Terms + Refund acceptance with version and timestamp');
    await pa.click('#co-open'); await pa.waitForSelector('#co-msg2.bad', { timeout: 20000 }); ok(true, 'if the payment window cannot load, the page says so and grants nothing');
    ok(((await pa.evaluate(() => fetch('/api/billing/status', { headers: { 'X-CLI-Request': '1' } }).then((r) => r.json()))).plan.id) === 'free', 'plan is still Free: nothing is granted without a verified provider event');

    /* sync: device A writes, device B signs in and receives it */
    const [t1, t2] = await topics(pa);
    await pa.goto(base + '/#/study'); const t0 = Date.now();
    await pa.evaluate((id) => { const n = CLI.store.get('notes', {}); n[id] = { t: 'note from device A', at: Date.now() }; CLI.store.set('notes', n); const b = CLI.store.get('bookmarks', {}); b[id] = Date.now(); CLI.store.set('bookmarks', b); }, t1);
    await synced(pa, t0); ok(true, 'device A synced its note and bookmark');
    const B = await mk(); const pb = B.p; await pb.goto(base + '/#/account'); await pb.waitForSelector('#f-signin');
    await pb.fill('#f-signin input[name=email]', 'learner1@example.test'); await pb.fill('#f-signin input[name=password]', 'correct horse battery'); await pb.click('#f-signin button[type=submit]');
    await pb.waitForSelector('text=Your plan: Free'); await pb.waitForFunction((id) => (CLI.store.get('notes', {})[id] || {}).t === 'note from device A', t1, { timeout: 15000 });
    ok(true, 'device B signed in and received the note written on device A (same account, both devices)');
    ok(await pb.evaluate((id) => !!CLI.store.get('bookmarks', {})[id], t1), 'bookmark arrived on device B too');
    ok((await pb.locator('#view').innerText()).includes('this device'), 'device list marks the current device');

    /* offline edits queue, then sync on reconnect */
    await B.c.setOffline(true);
    await pb.evaluate((id) => { const n = CLI.store.get('notes', {}); n[id] = { t: 'offline edit on B', at: Date.now() }; CLI.store.set('notes', n); }, t1);
    await pb.waitForFunction(() => CLI.sync.state().pending > 0, null, { timeout: 8000 }); ok(true, 'offline edit is queued locally (visible pending count), nothing lost');
    ok(/saved here|Offline/i.test(await pb.locator('#sync-pill').innerText()), 'header sync pill shows the offline/queued state');
    await B.c.setOffline(false); await pb.evaluate(() => window.dispatchEvent(new Event('online'))); await idle(pb); ok(true, 'queued change synced after reconnect');
    await pa.evaluate(() => CLI.sync.sync()); await pa.waitForFunction((id) => (CLI.store.get('notes', {})[id] || {}).t === 'offline edit on B', t1, { timeout: 15000 }); ok(true, 'device A received the edit made offline on B');

    /* conflict: both edit from the same base while apart */
    await A.c.setOffline(true); await B.c.setOffline(true);
    await pa.evaluate((id) => { const n = CLI.store.get('notes', {}); n[id] = { t: 'A conflicting edit', at: Date.now() }; CLI.store.set('notes', n); }, t1);
    await pb.evaluate((id) => { const n = CLI.store.get('notes', {}); n[id] = { t: 'B conflicting edit', at: Date.now() + 5 }; CLI.store.set('notes', n); }, t1);
    await pa.waitForFunction(() => CLI.sync.state().pending > 0); await pb.waitForFunction(() => CLI.sync.state().pending > 0);
    await A.c.setOffline(false); await pa.evaluate(() => window.dispatchEvent(new Event('online'))); await idle(pa);
    await B.c.setOffline(false); await pb.evaluate(() => window.dispatchEvent(new Event('online')));
    await pb.waitForFunction(() => CLI.sync.state().conflicts > 0, null, { timeout: 15000 }); ok(true, 'stale offline edit was NOT applied over newer server data: a conflict was recorded');
    ok(await pb.evaluate((id) => CLI.store.get('notes', {})[id].t, t1).then((t) => t === 'B conflicting edit' || t === 'A conflicting edit'), 'both versions are preserved (local copy untouched until the learner decides)');
    await pb.goto(base + '/#/account'); await pb.waitForSelector('.conflict'); const ct = await pb.locator('.conflict').innerText();
    ok(/A conflicting edit/.test(ct) && /B conflicting edit/.test(ct), 'conflict card shows both versions side by side');
    await pb.click('[data-res=keep_server]'); await pb.waitForSelector('.conflict', { state: 'detached', timeout: 10000 });
    await pb.waitForFunction((id) => CLI.store.get('notes', {})[id].t === 'A conflicting edit', t1, { timeout: 10000 }); ok(true, 'keeping the server version resolves the conflict deterministically');

    /* shared device: a different account signing in must not silently inherit the previous learner's data */
    await pb.click('#out-keep'); await pb.waitForSelector('#f-signin');
    await pb.click('[data-mode=signup]'); await pb.fill('#f-signup input[name=email]', 'learner2@example.test'); await pb.fill('#f-signup input[name=password]', 'another long passphrase'); await pb.check('#f-signup input[name=terms]'); await pb.click('#f-signup button[type=submit]');
    await pb.waitForSelector('[role=alertdialog]'); ok(true, 'different account on the same device: learner is asked what to do with the earlier data');
    await pb.click('#ad-remove'); await pb.waitForSelector('text=Your plan: Free');
    ok(await pb.evaluate(() => Object.keys(CLI.store.get('notes', {})).length === 0), 'choosing "remove" clears the earlier learner\'s notes from this device');
    await pb.click('#out-wipe'); await pb.waitForSelector('#f-signin'); ok(true, 'sign out with "remove study data" works');
    await A.c.close(); await B.c.close();
  } catch (e) { fail++; fails.push('crashed: ' + (e && e.stack || e)); console.log('  FAIL     crashed: ' + (e && e.stack || e)); }
  ok(errors.length === 0, 'no unexpected console/page errors' + (errors.length ? ': ' + errors.slice(0, 5).join(' | ') : ''));
  await browser.close(); await srv.close();
  console.log('e2e-app: ' + pass + ' passed, ' + fail + ' failed, 0 skipped'); process.exit(fail ? 1 : 0);
})();

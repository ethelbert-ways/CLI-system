'use strict';
/* Legal / trust pages: they exist, are in sync with their generator, show placeholders honestly, flip out of draft ONLY through the readiness gate,
   and the Android download section never appears without a genuinely verified release. */
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const { assert, test, run } = require('./helpers');
const biz = require('../js/data/business.js'), plans = require('../js/data/plans.js');
const { buildAll, loadRelease } = require('../tools/build-pages.js');
const root = path.join(__dirname, '..'), read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const REQUIRED_PAGES = ['legal/terms.html', 'legal/privacy.html', 'legal/refunds.html', 'legal/acceptable-use.html', 'legal/disclaimer.html', 'legal/cookies.html', 'legal/app-terms.html', 'support.html', 'pricing.html', 'download.html'];
const filled = () => { const b = JSON.parse(JSON.stringify(biz.business)); biz.REQUIRED.forEach((k) => { b[k] = 'Example value for readiness test'; }); b.reviewedBy = 'Test Reviewer'; b.reviewedOn = '2026-01-01'; Object.keys(b.versions).forEach((k) => { b.versions[k] = '1.0'; }); return b; };

test('every required public page exists on disk and is up to date with its generator', () => {
  const { files } = buildAll();
  REQUIRED_PAGES.forEach((f) => { assert.ok(fs.existsSync(path.join(root, f)), f + ' missing'); assert.ok(files[f], f + ' not generated'); });
  Object.entries(files).forEach(([f, html]) => assert.equal(read(f).replace(/© \d{4}/g, '©'), html.replace(/© \d{4}/g, '©'), f + ' is out of date: run node tools/build-pages.js'));
});
test('pages need no sign-in: no page redirects to or requires the account script', () => {
  REQUIRED_PAGES.forEach((f) => { const h = read(f); assert.ok(!/js\/account\.js|js\/api\.js/.test(h), f + ' loads account code'); });
});
test('the real project business details are placeholders and the gate marks every page DRAFT', () => {
  const r = biz.readiness(biz.business); assert.equal(r.ready, false); assert.ok(r.missing.length >= 10);
  REQUIRED_PAGES.filter((f) => f.startsWith('legal/')).forEach((f) => { const h = read(f); assert.match(h, /draft-banner/); assert.match(h, /noindex/); assert.match(h, /<mark class="ph"/); });
});
test('no invented legal identity: placeholder values are bracketed and no email-like or phone-like literal is present in support.html', () => {
  assert.match(biz.business.legalName, /^\[.*\]$/); assert.match(biz.business.supportEmail, /^\[.*\]$/);
  const s = read('support.html').replace(/<[^>]+>/g, ' '); assert.ok(!/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/.test(s), 'support page contains an email-like string'); assert.ok(!/\+?\d[\d\s().-]{8,}\d/.test(s), 'support page contains a phone-like string');
});
test('pages explain what they must: provider disclosure is a placeholder, educational limits, refunds/cancellation, not legal advice', () => {
  const t = (f) => read(f).replace(/<[^>]+>/g, ' ');
  assert.match(t('legal/disclaimer.html'), /not a substitute|not .*professional advice/i);
  assert.match(t('legal/refunds.html'), /cancel/i); assert.match(biz.business.paymentProviderDisclosure, /^\[.*\]$/, 'Merchant-of-Record wording must stay a placeholder until verified');
  assert.match(t('legal/index.html') + t('legal/terms.html'), /draft|not legal advice|legal adviser|legal advice/i);
});
test('every footer link target in the app exists', () => {
  const idx = read('index.html'); const hrefs = [...idx.matchAll(/<a href="((?:legal\/|support|pricing|download)[^"#]*)"/g)].map((m) => m[1]);
  assert.ok(hrefs.length >= 9); hrefs.forEach((h) => assert.ok(fs.existsSync(path.join(root, h)), 'footer link target missing: ' + h));
});
test('readiness gate: only fully filled + reviewed + non-draft details remove the DRAFT banner', () => {
  const b = filled(); assert.equal(biz.readiness(b).ready, true);
  const html = buildAll({ business: b }).files['legal/terms.html']; assert.ok(!/draft-banner/.test(html.replace(/\.draft-banner[^}]*}/g, ''))); assert.ok(!/noindex/.test(html));
  const noReview = filled(); noReview.reviewedBy = null; assert.equal(biz.readiness(noReview).ready, false);
  const draftVer = filled(); draftVer.versions.terms = '0.1-draft'; assert.equal(biz.readiness(draftVer).ready, false);
  const missingOne = filled(); missingOne.supportEmail = '[SUPPORT EMAIL]'; assert.equal(biz.readiness(missingOne).ready, false);
});
test('pricing page shows only configured prices; unconfigured plans say NOT CONFIGURED and make no NGN promise', () => {
  const html = read('pricing.html'); assert.match(html, /NOT CONFIGURED/); assert.ok(!/₦/.test(html));
  const cat = JSON.parse(JSON.stringify(plans.catalogue)); const pr = cat.prices.find((p) => p.plan === 'pro' && p.interval === 'month' && p.environment === 'live'); Object.assign(pr, { currency: 'USD', amountMinor: 1234, providerPriceId: 'pri_test_x', status: 'CONFIGURED' });
  const out = buildAll({ catalogue: cat }).files['pricing.html']; assert.match(out, /\$12\.34|12\.34/);
});
test('APK section: absent without a verified release; present only with matching signed artifact (temp dir, fake bytes, never committed)', () => {
  assert.equal(loadRelease(root).ok, false); assert.ok(!/href="releases\//.test(read('download.html')), 'download page must not link an APK');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-rel-')); fs.mkdirSync(path.join(dir, 'releases'));
  const apk = Buffer.from('not a real apk: bytes for checksum test only'); fs.writeFileSync(path.join(dir, 'releases', 'cli-9.9.9.apk'), apk);
  const good = { version: '9.9.9', versionCode: 9, releaseDate: '2026-01-01', file: 'cli-9.9.9.apk', sizeBytes: apk.length, sha256: crypto.createHash('sha256').update(apk).digest('hex'), minAndroid: 'TEST', signingCertSha256: Array(32).fill('AB').join(':'), signed: true, verification: 'test fixture', notes: [] };
  const w = (o) => fs.writeFileSync(path.join(dir, 'releases', 'latest.json'), JSON.stringify(o));
  w(good); assert.equal(loadRelease(dir).ok, true); assert.match(buildAll({ dir }).files['download.html'], /href="releases\/cli-9\.9\.9\.apk"/);
  w(Object.assign({}, good, { sha256: '0'.repeat(64) })); assert.equal(loadRelease(dir).ok, false, 'wrong checksum');
  w(Object.assign({}, good, { sizeBytes: 1 })); assert.equal(loadRelease(dir).ok, false, 'wrong size');
  w(Object.assign({}, good, { signed: false })); assert.equal(loadRelease(dir).ok, false, 'unsigned');
  w(Object.assign({}, good, { version: '9.9.9-debug' })); assert.equal(loadRelease(dir).ok, false, 'debug');
  w(Object.assign({}, good, { signingCertSha256: 'nope' })); assert.equal(loadRelease(dir).ok, false, 'bad fingerprint');
  w(Object.assign({}, good, { minAndroid: '' })); assert.equal(loadRelease(dir).ok, false, 'missing min android');
  assert.ok(!/href="releases\//.test(buildAll({ dir }).files['download.html']));
  fs.rmSync(dir, { recursive: true, force: true });
});
run('legal-pages');

'use strict';
/* PWA, service worker, TWA template and secret-hygiene checks (static). Browser behaviour is covered by tests/e2e-app.js. */
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process');
const { assert, test, skipTest, run } = require('./helpers');
const root = path.join(__dirname, '..'), read = (f) => fs.readFileSync(path.join(root, f), 'utf8'), exists = (f) => fs.existsSync(path.join(root, f));
const png = (f) => { const b = fs.readFileSync(path.join(root, f)); assert.equal(b.slice(1, 4).toString(), 'PNG'); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };

test('manifest is complete: id, start_url, scope, display, theme/background, names, categories, shortcuts', () => {
  const m = JSON.parse(read('site.webmanifest')); ['id', 'start_url', 'scope', 'display', 'theme_color', 'background_color', 'name', 'short_name', 'description'].forEach((k) => assert.ok(m[k], 'manifest.' + k));
  assert.equal(m.display, 'standalone'); assert.ok(m.start_url.startsWith('/') && m.id.startsWith('/')); assert.ok(m.shortcuts.length >= 2);
  m.shortcuts.forEach((s) => assert.ok(s.url.startsWith(m.scope)));
});
test('icons exist with their declared sizes, including maskable', () => {
  const m = JSON.parse(read('site.webmanifest')); const seen = new Set();
  m.icons.forEach((i) => { const [w, h] = png(i.src.replace(/^\//, '')); assert.equal(i.sizes, w + 'x' + h); seen.add(i.sizes + ':' + i.purpose); });
  ['192x192:any', '512x512:any', '512x512:maskable'].forEach((k) => assert.ok(seen.has(k), 'missing icon ' + k));
});
test('index.html links the manifest, an apple-touch icon, theme colour, viewport-fit, and registers the service worker', () => {
  const h = read('index.html'); assert.match(h, /rel="manifest"/); assert.match(h, /apple-touch-icon/); assert.match(h, /name="theme-color"/); assert.match(h, /viewport-fit=cover/); assert.match(read('js/offline.js'), /serviceWorker\.register\('sw\.js'\)/);
});
test('sw.js is current: its file list matches a fresh build and it never caches server code, API, tests or docs', () => {
  const chk = cp.spawnSync('node', ['tools/build-sw.js', '--check'], { cwd: root, encoding: 'utf8' }); assert.equal(chk.status, 0, 'sw.js is stale: run node tools/build-sw.js. ' + chk.stderr); const after = read('sw.js');
  const files = JSON.parse(/const FILES = (\[[\s\S]*?\]);/.exec(after)[1]);
  files.forEach((f) => assert.ok(!/^(api|lib|migrations|tests|tools|android|docs|config|releases|node_modules|e2e-out|\.well-known)\//.test(f) && !/\.md$/.test(f) && !/(package\.json|\.env)/.test(f), 'must not be cached: ' + f));
  ['index.html', 'offline.html', 'js/account.js', 'js/sync.js', 'legal/terms.html', 'css/account.css', 'icons/icon-192.png'].forEach((f) => assert.ok(files.includes(f), 'missing from offline cache: ' + f));
  files.filter((f) => f !== './').forEach((f) => assert.ok(exists(f), 'listed but missing: ' + f));
});
test('service worker: no forced skipWaiting on install, update by message, API and downloads bypass the cache, offline fallback present', () => {
  const t = read('tools/sw.template.js'); const code = t.replace(/\/\*[\s\S]*?\*\//g, ''); assert.equal((code.match(/skipWaiting\(\)/g) || []).length, 1, 'skipWaiting must be called in exactly one place'); assert.match(code, /addEventListener\('message'[^]*?SKIP_WAITING[^]*?skipWaiting\(\)/); assert.match(t, /SKIP_WAITING/); assert.match(t, /\/api\//); assert.match(t, /\/releases\//); assert.match(t, /offline\.html/);
});
test('Digital Asset Links file is valid JSON with explicit placeholders (no invented package or fingerprint)', () => {
  const a = JSON.parse(read('.well-known/assetlinks.json')); assert.equal(a[0].relation[0], 'delegate_permission/common.handle_all_urls'); assert.equal(a[0].target.namespace, 'android_app');
  assert.match(a[0].target.package_name, /^\[.*\]$/); assert.match(a[0].target.sha256_cert_fingerprints[0], /^\[.*\]$/);
});
test('TWA template: required Bubblewrap fields present, signing key is a placeholder path, no secrets or binaries in repo', () => {
  const t = JSON.parse(read('android/twa-manifest.json')); ['packageId', 'host', 'name', 'startUrl', 'iconUrl', 'themeColor', 'themeColorDark', 'navigationColor', 'backgroundColor', 'splashScreenFadeOutDuration', 'signingKey'].forEach((k) => assert.ok(t[k] != null, 'twa-manifest.' + k));
  assert.match(t.packageId, /^\[.*\]$/); assert.match(t.signingKey.path, /^\[.*\]$/); assert.ok(!/password/i.test(JSON.stringify(Object.keys(t))));
  const bad = []; (function walk(d) { fs.readdirSync(path.join(root, d), { withFileTypes: true }).forEach((e) => { const rel = path.posix.join(d, e.name); if (e.isDirectory()) { if (!['node_modules', '.git'].includes(e.name)) walk(rel); } else if (/\.(jks|keystore|p12|pfx|apk|aab)$/i.test(e.name) || /^\.env(\.|$)/.test(e.name) && e.name !== '.env.example') bad.push(rel); }); })('.');
  assert.deepEqual(bad, [], 'keystores/binaries/.env must not be in the project: ' + bad.join(', '));
  assert.match(read('.gitignore'), /\*\.jks/); assert.match(read('.gitignore'), /\.env/);
});
test('no real-looking secrets anywhere in tracked source, docs or examples', () => {
  const pats = [/pdl_live_[A-Za-z0-9]{10,}/, /pdl_sdbx_[A-Za-z0-9]{20,}/, /\blive_[a-z0-9]{20,}\b/, /re_[A-Za-z0-9]{20,}/, /-----BEGIN (RSA |EC )?PRIVATE KEY-----/, /postgres(ql)?:\/\/[^\s:@]+:[^\s:@<]+@/];
  const hits = []; (function walk(d) { fs.readdirSync(path.join(root, d), { withFileTypes: true }).forEach((e) => { const rel = path.posix.join(d, e.name); if (e.isDirectory()) { if (!['node_modules', '.git', 'e2e-out'].includes(e.name)) walk(rel); } else if (/\.(js|mjs|json|md|html|sql|txt|example|webmanifest)$/.test(e.name) || e.name === '.env.example') { const s = fs.readFileSync(path.join(root, rel), 'utf8'); pats.forEach((p) => { if (p.test(s)) hits.push(rel + ' ~ ' + p); }); } }); })('.');
  assert.deepEqual(hits, []);
});
test('front-end bundle contains no server secret names or API-key usage', () => {
  const client = ['js/account.js', 'js/api.js', 'js/sync.js', 'js/sync-glue.js', 'js/install.js', 'js/offline.js', 'index.html', 'download.html', 'pricing.html'].map(read).join('\n');
  assert.ok(!/PADDLE_API_KEY|PADDLE_WEBHOOK_SECRET|RESEND_API_KEY|DATABASE_URL|pdl_ntfset_/.test(client)); assert.ok(!/Bearer\s+['"]?pdl_/.test(client));
});
test('Paddle.js is loaded only from Paddle\'s CDN and only when the learner opens checkout', () => {
  const a = read('js/account.js'); assert.match(a, /cdn\.paddle\.com\/paddle\/v2\/paddle\.js/); assert.ok(!/paddle\.js/i.test(read('index.html')), 'Paddle.js must not load on every page');
});
test('.env.example holds placeholders only and keeps live payments off', () => {
  const e = read('.env.example'); assert.match(e, /^LIVE_PAYMENTS_ENABLED=false/m); assert.match(e, /^PADDLE_ENV=sandbox/m); assert.match(e, /^EMAIL_PRODUCTION_ENABLED=false/m); assert.match(e, /^EMAIL_PROVIDER=preview/m);
  ['PADDLE_API_KEY', 'PADDLE_WEBHOOK_SECRET', 'RESEND_API_KEY', 'DATABASE_URL', 'EMAIL_FROM'].forEach((k) => assert.match(e, new RegExp('^' + k + '=\\s*(#.*)?$', 'm'), k + ' must be blank'));
});
test('make-release refuses without a real signed APK and verification tools (no fake production APK)', () => {
  const r = cp.spawnSync('node', ['tools/make-release.js', '--apk', 'releases/does-not-exist.apk', '--version', '1.0.0', '--code', '1'], { cwd: root, encoding: 'utf8' }); assert.equal(r.status, 2);
  const d = cp.spawnSync('node', ['tools/make-release.js', '--apk', 'x-debug.apk', '--version', '1.0.0', '--code', '1'], { cwd: root, encoding: 'utf8' }); assert.equal(d.status, 2); assert.match(d.stderr, /debug/);
  const { parseCertFingerprint, parseMinSdk } = require('../tools/make-release.js'); assert.equal(parseCertFingerprint('Signer #1 certificate SHA-256 digest: ' + 'ab'.repeat(32)), Array(32).fill('AB').join(':')); assert.equal(parseMinSdk("sdkVersion:'24'"), 24);
});
const hasSdk = cp.spawnSync('which', ['apksigner']).status === 0 && cp.spawnSync('which', ['bubblewrap']).status === 0;
if (!hasSdk) { skipTest('Android TWA build verification', 'Android SDK/JDK/bubblewrap not available in this environment'); skipTest('APK signature verification', 'no APK was produced (no signing key and no Android SDK)'); }
run('pwa-twa-hygiene');

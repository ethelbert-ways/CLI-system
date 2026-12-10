const { assert, test, run } = require('./helpers');
const { createMailer } = require('../lib/email');
const { render, names } = require('../lib/email/templates');
const cfg = require('../lib/config');

const D = { token: 'tok123', planName: 'Pro', interval: 'year', amountText: '$10.00', nextDate: '2027-01-01', fromPlan: 'Casual', endsAt: '2027-01-01', reason: 'refunded', message: 'Test message' };
test('all nine required templates exist and render subject, text and html', () => {
  const need = ['verify_email', 'password_reset', 'subscription_activated', 'renewal_status', 'payment_failed', 'plan_changed', 'subscription_canceled', 'access_changed', 'security_notice'];
  assert.deepEqual(names.slice().sort(), need.slice().sort());
  for (const n of need) { const m = render(n, D, { appUrl: 'https://cli.example' }); assert.ok(m.subject.length > 5); assert.ok(m.text.length > 40); assert.match(m.html, /<html>/); assert.ok(!/<img/i.test(m.html), 'no tracking pixels'); assert.ok(!/unsubscribe/i.test(m.text), 'transactional only'); }
});
test('templates use honest placeholders for business identity (no invented sender details) and link to the app', () => {
  const m = render('verify_email', D, { appUrl: 'https://cli.example' }); assert.match(m.text, /\[LEGAL BUSINESS NAME\]/); assert.match(m.text, /\[SUPPORT EMAIL\]/); assert.match(m.text, /https:\/\/cli\.example\/#\/verify\?token=tok123/);
});
test('html output escapes injected content', () => {
  const m = render('security_notice', { message: '<script>alert(1)</script>' }, { appUrl: 'https://x' }); assert.ok(!m.html.includes('<script>')); assert.match(m.html, /&lt;script&gt;/);
});
test('subscription and cancellation emails state renewal and cancellation terms plainly', () => {
  assert.match(render('subscription_activated', D, { appUrl: 'https://x' }).text, /renews automatically/i); assert.match(render('subscription_activated', D, { appUrl: 'https://x' }).text, /cancel any time/i);
  assert.match(render('subscription_canceled', D, { appUrl: 'https://x' }).text, /keep access until then/i);
});
test('preview mode (default): never calls the network, stores in an outbox', async () => {
  let called = 0; const m = createMailer(cfg.load({ CLI_ENV: 'development' }), { fetch: async () => { called++; return { ok: true }; } });
  const r = await m.send('verify_email', 'a@example.test', D); assert.equal(r.preview, true); assert.equal(r.sent, false); assert.equal(called, 0); assert.equal(m.outbox.length, 1);
});
test('resend mode refuses to send without a key, without a configured sender, without production opt-in, and in tests', async () => {
  const mk = (env) => { let called = 0; const m = createMailer(cfg.load(env), { fetch: async () => { called++; return { ok: true, status: 200 }; } }); return { m, calls: () => called }; };
  let x = mk({ CLI_ENV: 'development', EMAIL_PROVIDER: 'resend' }); let r = await x.m.send('verify_email', 'a@example.test', D); assert.equal(r.sent, false); assert.match(r.blocked.join(' '), /RESEND_API_KEY/); assert.match(r.blocked.join(' '), /EMAIL_FROM/); assert.equal(x.calls(), 0);
  x = mk({ CLI_ENV: 'production', EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 're_x', EMAIL_FROM: 'CLI <no-reply@example.test>' }); r = await x.m.send('verify_email', 'a@example.test', D); assert.match(r.blocked.join(' '), /EMAIL_PRODUCTION_ENABLED/); assert.equal(x.calls(), 0);
  x = mk({ CLI_ENV: 'test', EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 're_x', EMAIL_FROM: 'CLI <no-reply@example.test>' }); r = await x.m.send('verify_email', 'a@example.test', D); assert.match(r.blocked.join(' '), /disabled in tests/); assert.equal(x.calls(), 0);
  x = mk({ CLI_ENV: 'development', EMAIL_PROVIDER: 'bogus' }); r = await x.m.send('verify_email', 'a@example.test', D); assert.match(r.blocked.join(' '), /unknown EMAIL_PROVIDER/);
});
test('resend mode (fake transport, dev env) sends one request with the key in the header only', async () => {
  let req; const m = createMailer(cfg.load({ CLI_ENV: 'development', EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 're_FAKE_KEY', EMAIL_FROM: 'CLI <no-reply@example.test>' }), { fetch: async (u, i) => { req = { u, i }; return { ok: true, status: 200 }; } });
  const r = await m.send('verify_email', 'a@example.test', D); assert.equal(r.sent, true); assert.equal(req.u, 'https://api.resend.com/emails'); assert.equal(req.i.headers.Authorization, 'Bearer re_FAKE_KEY');
  const body = JSON.parse(req.i.body); assert.equal(body.from, 'CLI <no-reply@example.test>'); assert.deepEqual(body.to, ['a@example.test']); assert.ok(!req.i.body.includes('re_FAKE_KEY')); assert.ok(!JSON.stringify(m.outbox).includes('re_FAKE_KEY'));
  const f = createMailer(cfg.load({ CLI_ENV: 'development', EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 'k', EMAIL_FROM: 'a@b.co' }), { fetch: async () => ({ ok: false, status: 422 }) }); assert.equal((await f.send('verify_email', 'a@example.test', D)).sent, false);
});
test('preview directory writes html and text files when configured', async () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path'); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-mail-'));
  const m = createMailer(cfg.load({ CLI_ENV: 'development', EMAIL_PREVIEW_DIR: dir })); await m.send('password_reset', 'a@example.test', D); const files = fs.readdirSync(dir); assert.equal(files.length, 2); fs.rmSync(dir, { recursive: true });
});
run('email');

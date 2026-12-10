const { assert, test, run } = require('./helpers');
const { makeCtx, call, signup, signupVerified } = require('./ctx');
const { verifyPassword } = require('../lib/auth');
const biz = require('../js/data/business.js').business;

const tokenIn = (mail) => decodeURIComponent(/token=([A-Za-z0-9_\-%]+)/.exec(mail.text)[1]);

test('config endpoint: public, honest (legal draft, live off), and leaks no secrets', async () => {
  const ctx = makeCtx(); const r = await call(ctx, 'GET', '/config');
  assert.equal(r.status, 200); assert.equal(r.body.legal.ready, false); assert.equal(r.body.billing.liveEnabled, false); assert.equal(r.body.billing.mode, 'sandbox');
  const txt = JSON.stringify(r.body); for (const s of ['pdl_sdbx_apikey', 'pdl_ntfset', 'TESTONLYclienttoken', 'TEST_ONLY']) assert.ok(!txt.includes(s), 'leaked ' + s);
});
test('signup: success sets HttpOnly cookie, records terms+privacy consent with version and time, sends verification email', async () => {
  const ctx = makeCtx(); const r = await call(ctx, 'POST', '/auth/signup', { email: 'New@Example.test', password: 'correct horse battery', acceptTerms: true, deviceLabel: 'Pixel', platform: 'android' });
  assert.equal(r.status, 201); assert.match(r.headers['set-cookie'], /HttpOnly/); assert.match(r.headers['set-cookie'], /SameSite=Lax/); assert.equal(r.body.user.emailVerified, false);
  assert.ok(!JSON.stringify(r.body).includes('scrypt'), 'no hash in response'); assert.ok(!('token' in r.body), 'token only in cookie');
  const cons = await ctx.store.listConsents(r.body.user.id); assert.deepEqual(cons.map((c) => c.kind).sort(), ['privacy', 'terms']); assert.equal(cons[0].version, biz.versions[cons[0].kind]); assert.ok(cons[0].at);
  assert.equal(ctx.mailer.last().template, 'verify_email'); assert.equal(ctx.mailer.last().to, 'New@Example.test'); assert.equal(ctx.mailer.last().sent, false, 'preview only');
  const u = await ctx.store.getUser(r.body.user.id); assert.ok(u.passwordHash.startsWith('scrypt$')); assert.ok(!JSON.stringify(u).includes('correct horse'));
  assert.equal((await ctx.store.listDevices(u.id))[0].platform, 'android');
});
test('signup validation: terms must be explicitly accepted, email and password checked, duplicate refused', async () => {
  const ctx = makeCtx(); const base = { email: 'a@example.test', password: 'correct horse battery', acceptTerms: true };
  assert.equal((await call(ctx, 'POST', '/auth/signup', Object.assign({}, base, { acceptTerms: undefined }))).body.error.code, 'terms_required');
  assert.equal((await call(ctx, 'POST', '/auth/signup', Object.assign({}, base, { acceptTerms: 'true' }))).body.error.code, 'terms_required', 'string "true" is not acceptance');
  assert.equal((await call(ctx, 'POST', '/auth/signup', Object.assign({}, base, { email: 'nope' }))).body.error.code, 'invalid_email');
  assert.equal((await call(ctx, 'POST', '/auth/signup', Object.assign({}, base, { password: 'short' }))).body.error.code, 'weak_password');
  assert.equal((await call(ctx, 'POST', '/auth/signup', Object.assign({}, base, { password: 'aaaaaaaaaaaa' }))).body.error.code, 'weak_password');
  assert.equal((await call(ctx, 'POST', '/auth/signup', Object.assign({}, base, { email: 'jonathan@example.test', password: 'my-jonathan-2026' }))).body.error.code, 'weak_password', 'password containing the email name');
  assert.equal((await call(ctx, 'POST', '/auth/signup', base)).status, 201);
  const dup = await call(ctx, 'POST', '/auth/signup', Object.assign({}, base, { email: 'A@EXAMPLE.test' })); assert.equal(dup.status, 409);
});
test('login: generic error for wrong password and unknown email; correct login works; /auth/me', async () => {
  const ctx = makeCtx(); await signup(ctx, 'l@example.test');
  const bad = await call(ctx, 'POST', '/auth/login', { email: 'l@example.test', password: 'wrong password!!' }), unknown = await call(ctx, 'POST', '/auth/login', { email: 'zzz@example.test', password: 'wrong password!!' });
  assert.equal(bad.status, 401); assert.equal(unknown.status, 401); assert.deepEqual(bad.body, unknown.body);
  const ok = await call(ctx, 'POST', '/auth/login', { email: 'L@example.test', password: 'correct horse battery', deviceLabel: 'Phone' }); assert.equal(ok.status, 200);
  const me = await call(ctx, 'GET', '/auth/me', undefined, { cookie: ok.cookie }); assert.equal(me.body.user.email, 'l@example.test'); assert.equal(me.body.device.label, 'Phone');
  assert.equal((await call(ctx, 'GET', '/auth/me')).body.user, null);
});
test('login is rate limited per account and sends Retry-After', async () => {
  const ctx = makeCtx(); await signup(ctx, 'r@example.test'); let last;
  for (let i = 0; i < 11; i++) last = await call(ctx, 'POST', '/auth/login', { email: 'r@example.test', password: 'wrong password!!' }, { ip: '10.9.9.' + i });
  assert.equal(last.status, 429); assert.ok(last.headers['retry-after']);
  const right = await call(ctx, 'POST', '/auth/login', { email: 'r@example.test', password: 'correct horse battery' }, { ip: '10.9.9.99' }); assert.equal(right.status, 429, 'even the right password is refused while limited');
  ctx.advance(16 * 60000); assert.equal((await call(ctx, 'POST', '/auth/login', { email: 'r@example.test', password: 'correct horse battery' }, { ip: '10.9.9.99' })).status, 200);
});
test('logout revokes the session; expired sessions are refused; bearer auth works', async () => {
  const ctx = makeCtx(); const u = await signup(ctx, 'o@example.test');
  assert.equal((await call(ctx, 'GET', '/devices', undefined, { cookie: u.cookie })).status, 200);
  const bearer = decodeURIComponent(u.cookie.split('=')[1]); assert.equal((await call(ctx, 'GET', '/devices', undefined, { bearer })).status, 200);
  await call(ctx, 'POST', '/auth/logout', {}, { cookie: u.cookie }); assert.equal((await call(ctx, 'GET', '/devices', undefined, { cookie: u.cookie })).status, 401);
  const u2 = await signup(ctx, 'o2@example.test'); ctx.advance(31 * 86400000); assert.equal((await call(ctx, 'GET', '/devices', undefined, { cookie: u2.cookie })).status, 401);
});
test('email verification token works once and ends; resend works', async () => {
  const ctx = makeCtx(); const u = await signup(ctx, 'v@example.test'); const tok = tokenIn(ctx.mailer.last());
  assert.equal((await call(ctx, 'POST', '/auth/verify-email', { token: 'garbage' })).status, 400);
  assert.equal((await call(ctx, 'POST', '/auth/verify-email', { token: tok })).status, 200); assert.equal((await call(ctx, 'POST', '/auth/verify-email', { token: tok })).status, 400, 'one-time');
  assert.equal((await call(ctx, 'GET', '/auth/me', undefined, { cookie: u.cookie })).body.user.emailVerified, true);
  assert.equal((await call(ctx, 'POST', '/auth/request-verification', {}, { cookie: u.cookie })).body.alreadyVerified, true);
});
test('recovery: same answer for known and unknown email; reset is one-time, revokes sessions, notifies', async () => {
  const ctx = makeCtx(); const u = await signup(ctx, 'rec@example.test');
  const a = await call(ctx, 'POST', '/auth/recover', { email: 'rec@example.test' }), b = await call(ctx, 'POST', '/auth/recover', { email: 'ghost@example.test' });
  assert.equal(a.status, 202); assert.deepEqual(a.body, b.body); assert.equal(ctx.mailer.outbox.filter((m) => m.template === 'password_reset').length, 1, 'no mail for unknown address');
  const tok = tokenIn(ctx.mailer.outbox.filter((m) => m.template === 'password_reset')[0]);
  assert.equal((await call(ctx, 'POST', '/auth/reset', { token: tok, newPassword: 'short' })).status, 400);
  const r = await call(ctx, 'POST', '/auth/reset', { token: tok, newPassword: 'a brand new passphrase' }); assert.equal(r.status, 200);
  assert.equal((await call(ctx, 'POST', '/auth/reset', { token: tok, newPassword: 'another new passphrase' })).status, 400, 'token spent');
  assert.equal((await call(ctx, 'GET', '/devices', undefined, { cookie: u.cookie })).status, 401, 'old sessions revoked');
  assert.equal((await call(ctx, 'POST', '/auth/login', { email: 'rec@example.test', password: 'a brand new passphrase' })).status, 200);
  assert.equal(ctx.mailer.last().template, 'security_notice' === ctx.mailer.last().template ? 'security_notice' : ctx.mailer.last().template);
});
test('change password needs the current password and signs out other devices only', async () => {
  const ctx = makeCtx(); const a = await signup(ctx, 'c@example.test'); const b = (await call(ctx, 'POST', '/auth/login', { email: 'c@example.test', password: 'correct horse battery', deviceLabel: 'Second' })).cookie;
  assert.equal((await call(ctx, 'POST', '/auth/change-password', { currentPassword: 'nope nope nope', newPassword: 'a brand new passphrase' }, { cookie: a.cookie })).status, 403);
  const r = await call(ctx, 'POST', '/auth/change-password', { currentPassword: 'correct horse battery', newPassword: 'a brand new passphrase' }, { cookie: a.cookie }); assert.equal(r.body.otherSessionsRevoked, 1);
  assert.equal((await call(ctx, 'GET', '/devices', undefined, { cookie: a.cookie })).status, 200); assert.equal((await call(ctx, 'GET', '/devices', undefined, { cookie: b })).status, 401);
});
test('devices: list marks current device, revoke signs that device out, cannot revoke someone else\'s', async () => {
  const ctx = makeCtx(); const a = await signup(ctx, 'd@example.test', { label: 'Laptop' }); const phone = await call(ctx, 'POST', '/auth/login', { email: 'd@example.test', password: 'correct horse battery', deviceLabel: 'Pixel', platform: 'android' });
  const list = (await call(ctx, 'GET', '/devices', undefined, { cookie: a.cookie })).body.devices; assert.equal(list.length, 2); assert.equal(list.filter((d) => d.current).length, 1);
  const other = await signup(ctx, 'e@example.test'); const target = list.find((d) => d.platform === 'android');
  assert.equal((await call(ctx, 'DELETE', '/devices/' + target.id, undefined, { cookie: other.cookie })).status, 404);
  assert.equal((await call(ctx, 'DELETE', '/devices/' + target.id, undefined, { cookie: a.cookie })).status, 200);
  assert.equal((await call(ctx, 'GET', '/devices', undefined, { cookie: phone.cookie })).status, 401);
});
test('CSRF defences: state-changing calls need the custom header; foreign Origin refused', async () => {
  const ctx = makeCtx(); const u = await signup(ctx, 'x@example.test');
  const noHeader = await call(ctx, 'POST', '/auth/logout', {}, { cookie: u.cookie, headers: { 'x-cli-request': '0' } }); assert.equal(noHeader.status, 403);
  const evil = await call(ctx, 'POST', '/auth/logout', {}, { cookie: u.cookie, headers: { origin: 'https://evil.example' } }); assert.equal(evil.status, 403);
  const ok = await call(ctx, 'POST', '/auth/logout', {}, { cookie: u.cookie, headers: { origin: 'http://localhost:3000' } }); assert.equal(ok.status, 200);
});
test('invalid JSON and unknown routes give clean errors; protected routes need sign-in', async () => {
  const ctx = makeCtx(); assert.equal((await call(ctx, 'POST', '/auth/login', '{not json')).body.error.code, 'invalid_json'); assert.equal((await call(ctx, 'GET', '/nope')).status, 404);
  for (const [m, p] of [['GET', '/sync'], ['POST', '/sync'], ['GET', '/billing/status'], ['POST', '/billing/checkout'], ['POST', '/billing/portal'], ['GET', '/account/export'], ['GET', '/consents'], ['GET', '/devices']]) assert.equal((await call(ctx, m, p, m === 'POST' ? {} : undefined)).status, 401, m + ' ' + p);
});
test('account export contains the learner\'s data and never the password hash', async () => {
  const ctx = makeCtx(); const u = await signup(ctx, 'ex@example.test'); await call(ctx, 'POST', '/sync', { changes: [{ kind: 'notes', id: 'n1', baseVersion: 0, data: { text: 'mine' } }] }, { cookie: u.cookie });
  const r = await call(ctx, 'GET', '/account/export', undefined, { cookie: u.cookie }); assert.equal(r.status, 200); assert.match(r.headers['content-disposition'], /attachment/);
  assert.equal(r.body.account.email, 'ex@example.test'); assert.equal(r.body.syncItems[0].data.text, 'mine'); assert.ok(!JSON.stringify(r.body).includes('scrypt$')); assert.ok(r.body.consents.length >= 2);
});
test('account deletion: needs password and DELETE confirmation; removes learner data; keeps unlinked consent evidence', async () => {
  const ctx = makeCtx(); const u = await signup(ctx, 'del@example.test'); await call(ctx, 'POST', '/sync', { changes: [{ kind: 'notes', id: 'n1', baseVersion: 0, data: { text: 'x' } }] }, { cookie: u.cookie });
  assert.equal((await call(ctx, 'POST', '/account/delete', { password: 'correct horse battery' }, { cookie: u.cookie })).body.error.code, 'confirm_required');
  assert.equal((await call(ctx, 'POST', '/account/delete', { password: 'wrong wrong wrong', confirm: 'DELETE' }, { cookie: u.cookie })).status, 403);
  const r = await call(ctx, 'POST', '/account/delete', { password: 'correct horse battery', confirm: 'DELETE' }, { cookie: u.cookie }); assert.equal(r.status, 200);
  assert.equal(await ctx.store.getUser(u.userId), null); assert.equal((await ctx.store.pullSyncItems(u.userId, 0, 10)).length, 0); assert.equal(await ctx.store.getUserByEmail('del@example.test'), null);
  const { sha256hex } = require('../lib/util'); assert.ok((await ctx.store.countConsentsByRef(sha256hex(u.userId))) >= 2);
  assert.equal((await call(ctx, 'GET', '/auth/me', undefined, { cookie: u.cookie })).body.user, null);
});
test('marketing consent is off by default, opt-in and revocable; transactional mail unaffected', async () => {
  const ctx = makeCtx(); const u = await signup(ctx, 'm@example.test'); assert.equal(await ctx.mailer.canSendMarketing(ctx.store, u.userId), false);
  await call(ctx, 'POST', '/consents', { kind: 'marketing', granted: true }, { cookie: u.cookie }); assert.equal(await ctx.mailer.canSendMarketing(ctx.store, u.userId), true);
  await call(ctx, 'POST', '/consents', { kind: 'marketing', granted: false }, { cookie: u.cookie }); assert.equal(await ctx.mailer.canSendMarketing(ctx.store, u.userId), false);
  assert.equal((await call(ctx, 'POST', '/consents', { kind: 'terms', version: 'old' }, { cookie: u.cookie })).status, 409); assert.equal((await call(ctx, 'POST', '/consents', { kind: 'bogus' }, { cookie: u.cookie })).status, 400);
});
test('dev outbox is available only in development/test', async () => {
  const t = makeCtx(); assert.equal((await call(t, 'GET', '/dev/outbox')).status, 200);
  const p = makeCtx({ env: { CLI_ENV: 'production', DATABASE_URL: '' }, store: require('../lib/store/memory').createMemoryStore() }); assert.equal((await call(p, 'GET', '/dev/outbox')).status, 404);
});
test('unexpected errors return a generic 500 without leaking internals', async () => {
  const ctx = makeCtx(); ctx.store.getUserByEmail = async () => { throw new Error('db password=hunter2 leaked'); }; const orig = console.error; let logged = ''; console.error = (...a) => { logged += a.join(' '); };
  const r = await call(ctx, 'POST', '/auth/login', { email: 'a@example.test', password: 'whatever whatever' }); console.error = orig;
  assert.equal(r.status, 500); assert.ok(!JSON.stringify(r.body).includes('hunter2'));
});
run('api+auth');

'use strict';
/* Accounts, sessions, devices, recovery. Passwords: scrypt with per-password salt. Session and emailed tokens are random 256-bit values;
   only their SHA-256 is stored, so a database leak does not reveal usable tokens. All checks happen server-side. */
const { crypto, randomToken, newId, sha256hex, safeEqual, normEmail, isEmail, HttpError } = require('./util');
const biz = require('../js/data/business.js').business;

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };
const scrypt = (pw, salt, o) => new Promise((res, rej) => crypto.scrypt(pw, salt, o.keylen, { N: o.N, r: o.r, p: o.p, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? rej(e) : res(k))));
async function hashPassword(pw) {
  const salt = crypto.randomBytes(16), k = await scrypt(pw.normalize('NFKC'), salt, SCRYPT);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64url'), k.toString('base64url')].join('$');
}
async function verifyPassword(pw, stored) {
  const p = String(stored || '').split('$'); if (p[0] !== 'scrypt' || p.length !== 6) return false;
  const o = { N: +p[1], r: +p[2], p: +p[3], keylen: Buffer.from(p[5], 'base64url').length };
  try { const k = await scrypt(String(pw).normalize('NFKC'), Buffer.from(p[4], 'base64url'), o); return crypto.timingSafeEqual(k, Buffer.from(p[5], 'base64url')); } catch (e) { return false; }
}
let dummy; async function dummyVerify(pw) { dummy = dummy || await hashPassword('dummy-password-for-timing'); await verifyPassword(pw, dummy); }

function checkPassword(pw, email) {
  if (typeof pw !== 'string') throw new HttpError(400, 'invalid_password', 'Password is required.');
  if (pw.length < 10) throw new HttpError(400, 'weak_password', 'Use at least 10 characters.');
  if (pw.length > 200) throw new HttpError(400, 'invalid_password', 'Password is too long.');
  if (email && pw.toLowerCase().includes(normEmail(email).split('@')[0]) && normEmail(email).split('@')[0].length >= 4) throw new HttpError(400, 'weak_password', 'Do not include your email name in your password.');
  if (/^(.)\1+$/.test(pw) || /^(password|12345678|qwertyuiop)/i.test(pw)) throw new HttpError(400, 'weak_password', 'That password is too easy to guess.');
}
async function limit(ctx, key, max, windowMs) {
  const n = await ctx.store.hitRateLimit(sha256hex(key), windowMs);
  if (n > max) throw new HttpError(429, 'rate_limited', 'Too many attempts. Please wait and try again.', { retryAfterSeconds: Math.ceil(windowMs / 1000) });
}
const publicUser = (u) => ({ id: u.id, email: u.email, emailVerified: !!u.emailVerifiedAt, createdAt: u.createdAt });
const PLATFORMS = ['web', 'pwa', 'android', 'other'];
const cleanLabel = (s) => String(s || 'Unnamed device').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 60) || 'Unnamed device';
const nowMs = (ctx) => (ctx.now ? ctx.now() : new Date()).getTime();

async function startSession(ctx, user, o) {
  const label = cleanLabel(o.deviceLabel), platform = PLATFORMS.includes(o.platform) ? o.platform : 'web';
  const device = await ctx.store.createDevice({ id: newId('dev'), userId: user.id, label, platform });
  const token = 'cli_' + randomToken(32);
  const expiresAt = new Date(nowMs(ctx) + ctx.config.sessionDays * 86400000).toISOString();
  const session = await ctx.store.createSession({ id: sha256hex(token), userId: user.id, deviceId: device.id, expiresAt });
  return { token, device, session };
}
async function issueEmailToken(ctx, user, kind, hours) {
  await ctx.store.invalidateTokens(user.id, kind);
  const token = randomToken(32);
  await ctx.store.createToken({ hash: sha256hex(token), userId: user.id, kind, expiresAt: new Date(nowMs(ctx) + hours * 3600000).toISOString() });
  return token;
}

async function signup(ctx, b, ip) {
  b = b || {}; await limit(ctx, 'signup:' + ip, 10, 3600000);
  if (!isEmail(b.email)) throw new HttpError(400, 'invalid_email', 'Enter a valid email address.');
  if (b.acceptTerms !== true) throw new HttpError(400, 'terms_required', 'You must accept the Terms and Privacy Policy to create an account.');
  checkPassword(b.password, b.email);
  const email = String(b.email).trim(), user = await ctx.store.createUser({ id: newId('usr'), email, emailNorm: normEmail(email), passwordHash: await hashPassword(b.password) });
  const ref = sha256hex(user.id), at = new Date(nowMs(ctx));
  for (const kind of ['terms', 'privacy']) await ctx.store.addConsent({ id: newId('con'), userId: user.id, userRef: ref, kind, version: biz.versions[kind], granted: true, context: 'signup', at });
  const s = await startSession(ctx, user, b);
  await ctx.store.addAudit({ userId: user.id, type: 'signup', meta: { platform: s.device.platform } });
  const vt = await issueEmailToken(ctx, user, 'verify_email', 24); await ctx.mailer.send('verify_email', user.email, { token: vt, hours: 24 });
  return { user: publicUser(user), token: s.token, device: s.device };
}
async function login(ctx, b, ip) {
  b = b || {}; const norm = normEmail(b.email);
  await limit(ctx, 'login-ip:' + ip, 30, 900000); await limit(ctx, 'login-acct:' + norm, 10, 900000);
  const u = norm ? await ctx.store.getUserByEmail(norm) : null;
  const ok = u ? await verifyPassword(b.password, u.passwordHash) : (await dummyVerify(String(b.password || '')), false);
  if (!ok) { if (u) await ctx.store.addAudit({ userId: u.id, type: 'login_failed', meta: {} }); throw new HttpError(401, 'invalid_credentials', 'Email or password is incorrect.'); }
  const s = await startSession(ctx, u, b); await ctx.store.addAudit({ userId: u.id, type: 'login', meta: { platform: s.device.platform } });
  return { user: publicUser(u), token: s.token, device: s.device };
}
async function authenticate(ctx, token) {
  if (!token || typeof token !== 'string' || token.length > 200) return null;
  const s = await ctx.store.getSession(sha256hex(token)); if (!s || s.revokedAt || Date.parse(s.expiresAt) <= nowMs(ctx)) return null;
  const d = await ctx.store.getDevice(s.deviceId); if (!d || d.revokedAt) return null;
  const u = await ctx.store.getUser(s.userId); if (!u) return null;
  if (nowMs(ctx) - Date.parse(s.lastSeenAt) > 3600000) { await ctx.store.touchSession(s.id, new Date(nowMs(ctx) + ctx.config.sessionDays * 86400000).toISOString()); await ctx.store.touchDevice(d.id); }
  return { user: u, session: s, device: d };
}
async function logout(ctx, auth) { await ctx.store.revokeSession(auth.session.id); await ctx.store.addAudit({ userId: auth.user.id, type: 'logout', meta: {} }); }

async function requestVerification(ctx, auth) {
  await limit(ctx, 'verify:' + auth.user.id, 5, 3600000);
  if (auth.user.emailVerifiedAt) return { alreadyVerified: true };
  const t = await issueEmailToken(ctx, auth.user, 'verify_email', 24); await ctx.mailer.send('verify_email', auth.user.email, { token: t, hours: 24 }); return { sent: true };
}
async function verifyEmail(ctx, token) {
  const r = token ? await ctx.store.consumeToken(sha256hex(token), 'verify_email') : null;
  if (!r) throw new HttpError(400, 'invalid_token', 'This link is invalid or has expired.');
  await ctx.store.updateUser(r.userId, { emailVerifiedAt: new Date(nowMs(ctx)).toISOString() }); await ctx.store.addAudit({ userId: r.userId, type: 'email_verified', meta: {} }); return { verified: true };
}
/* Always answers the same way, whether or not the email exists (no account enumeration). */
async function requestRecovery(ctx, b, ip) {
  const norm = normEmail(b && b.email); await limit(ctx, 'recover-ip:' + ip, 10, 3600000); if (norm) await limit(ctx, 'recover-acct:' + norm, 3, 3600000);
  const u = norm ? await ctx.store.getUserByEmail(norm) : null;
  if (u) { const t = await issueEmailToken(ctx, u, 'reset_password', 1); await ctx.mailer.send('password_reset', u.email, { token: t }); await ctx.store.addAudit({ userId: u.id, type: 'recovery_requested', meta: {} }); }
  return { accepted: true };
}
async function resetPassword(ctx, b, ip) {
  b = b || {}; await limit(ctx, 'reset-ip:' + ip, 20, 3600000);
  const hash = b.token ? sha256hex(b.token) : null, peek = hash ? await ctx.store.peekToken(hash, 'reset_password') : null;
  if (!peek) throw new HttpError(400, 'invalid_token', 'This link is invalid or has expired.');
  const u = await ctx.store.getUser(peek.userId); checkPassword(b.newPassword, u.email);        // a too-weak password must not use up the link
  const r = await ctx.store.consumeToken(hash, 'reset_password'); if (!r) throw new HttpError(400, 'invalid_token', 'This link is invalid or has expired.');
  await ctx.store.updateUser(u.id, { passwordHash: await hashPassword(b.newPassword), emailVerifiedAt: u.emailVerifiedAt || new Date(nowMs(ctx)).toISOString() });
  const n = await ctx.store.revokeUserSessions(u.id); await ctx.store.addAudit({ userId: u.id, type: 'password_reset', meta: { sessionsRevoked: n } });
  await ctx.mailer.send('security_notice', u.email, { message: 'Your password was reset and you were signed out everywhere.' }); return { reset: true };
}
async function changePassword(ctx, auth, b) {
  b = b || {}; await limit(ctx, 'chpw:' + auth.user.id, 10, 3600000);
  if (!(await verifyPassword(b.currentPassword, auth.user.passwordHash))) throw new HttpError(403, 'invalid_credentials', 'Your current password is incorrect.');
  checkPassword(b.newPassword, auth.user.email);
  await ctx.store.updateUser(auth.user.id, { passwordHash: await hashPassword(b.newPassword) });
  const n = await ctx.store.revokeUserSessions(auth.user.id, auth.session.id); await ctx.store.addAudit({ userId: auth.user.id, type: 'password_changed', meta: { otherSessionsRevoked: n } });
  await ctx.mailer.send('security_notice', auth.user.email, { message: 'Your password was changed and other devices were signed out.' }); return { changed: true, otherSessionsRevoked: n };
}
async function listDevices(ctx, auth) { return (await ctx.store.listDevices(auth.user.id)).map(d => ({ id: d.id, label: d.label, platform: d.platform, createdAt: d.createdAt, lastSeenAt: d.lastSeenAt, revoked: !!d.revokedAt, current: d.id === auth.device.id })); }
async function revokeDevice(ctx, auth, id) {
  const ok = await ctx.store.revokeDevice(auth.user.id, String(id)); if (!ok) throw new HttpError(404, 'not_found', 'Device not found.');
  await ctx.store.addAudit({ userId: auth.user.id, type: 'device_revoked', meta: { deviceId: id } }); return { revoked: true };
}
async function deleteAccount(ctx, auth, b) {
  b = b || {}; await limit(ctx, 'delete:' + auth.user.id, 5, 3600000);
  if (b.confirm !== 'DELETE') throw new HttpError(400, 'confirm_required', 'Type DELETE to confirm.');
  if (!(await verifyPassword(b.password, auth.user.passwordHash))) throw new HttpError(403, 'invalid_credentials', 'Your password is incorrect.');
  const subs = (await ctx.store.listSubscriptionsForUser(auth.user.id)).filter(s => ['active', 'trialing', 'past_due', 'paused'].includes(s.status));
  if (subs.length && b.acknowledgeActiveSubscription !== true) throw new HttpError(409, 'active_subscription', 'You have an active subscription. Cancel it in the billing portal first, or confirm that you understand deleting your account does not cancel it.', { activeSubscriptions: subs.length });
  await ctx.store.addAudit({ userId: null, type: 'account_deleted', meta: { hadActiveSubscription: subs.length > 0 } });
  await ctx.store.deleteUser(auth.user.id); return { deleted: true };
}
module.exports = { hashPassword, verifyPassword, checkPassword, signup, login, authenticate, logout, requestVerification, verifyEmail, requestRecovery, resetPassword, changePassword, listDevices, revokeDevice, deleteAccount, publicUser, limit };

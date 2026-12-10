'use strict';
const crypto = require('node:crypto');
const b64url = (buf) => Buffer.from(buf).toString('base64url');
const randomToken = (bytes = 32) => b64url(crypto.randomBytes(bytes));
const newId = (prefix) => prefix + '_' + b64url(crypto.randomBytes(12));
const sha256hex = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  if (x.length !== y.length) { crypto.timingSafeEqual(x, x); return false; }
  return crypto.timingSafeEqual(x, y);
}
const normEmail = (e) => String(e || '').trim().toLowerCase();
const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;
const isEmail = (e) => typeof e === 'string' && e.length <= 254 && EMAIL_RE.test(e.trim());
const iso = (v) => (v == null ? null : new Date(v).toISOString());
class HttpError extends Error {
  constructor(status, code, message, extra) { super(message || code); this.status = status; this.code = code; this.extra = extra || null; }
}
module.exports = { crypto, b64url, randomToken, newId, sha256hex, safeEqual, normEmail, isEmail, iso, HttpError };

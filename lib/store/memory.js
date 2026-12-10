'use strict';
/* In-memory store: local development and unit tests. Same interface as lib/store/postgres.js (the contract tests run against both).
   Data is lost on restart. NEVER use for production. */
const { HttpError, iso } = require('../util');
const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
const t = (v) => (v == null ? 0 : Date.parse(v));

function createMemoryStore(opts) {
  opts = opts || {};
  const clock = opts.clock || (() => new Date());
  const S = { users: new Map(), emails: new Map(), devices: new Map(), sessions: new Map(), tokens: new Map(), rate: new Map(), consents: [], customers: new Map(),
    subs: new Map(), txns: new Map(), adjs: new Map(), events: new Map(), ents: new Map(), sync: new Map(), conflicts: new Map(), audit: [] };
  let seq = 0, auditId = 0;
  const k = (...a) => a.join('\u0001');
  const now = () => iso(clock());

  const api = {
    kind: 'memory',
    async close() {},
    /* users */
    async createUser(u) {
      if (S.emails.has(u.emailNorm)) throw new HttpError(409, 'email_taken', 'That email is already registered.');
      const row = { id: u.id, email: u.email, emailNorm: u.emailNorm, passwordHash: u.passwordHash, emailVerifiedAt: null, createdAt: now(), updatedAt: now() };
      S.users.set(u.id, row); S.emails.set(u.emailNorm, u.id); return clone(row);
    },
    async getUser(id) { return clone(S.users.get(id) || null); },
    async getUserByEmail(norm) { const id = S.emails.get(norm); return id ? clone(S.users.get(id)) : null; },
    async updateUser(id, p) { const r = S.users.get(id); if (!r) return null; for (const f of ['passwordHash', 'emailVerifiedAt']) if (p[f] !== undefined) r[f] = p[f]; r.updatedAt = now(); return clone(r); },
    async deleteUser(id) {
      const u = S.users.get(id); if (!u) return false;
      S.users.delete(id); S.emails.delete(u.emailNorm);
      for (const [x, d] of S.devices) if (d.userId === id) S.devices.delete(x);
      for (const [x, s] of S.sessions) if (s.userId === id) S.sessions.delete(x);
      for (const [x, s] of S.tokens) if (s.userId === id) S.tokens.delete(x);
      S.ents.delete(id);
      for (const [x, s] of S.sync) if (s.userId === id) S.sync.delete(x);
      for (const [x, s] of S.conflicts) if (s.userId === id) S.conflicts.delete(x);
      for (const list of [S.consents, S.audit]) list.forEach(r => { if (r.userId === id) r.userId = null; });
      for (const m of [S.customers, S.subs, S.txns]) for (const r of m.values()) if (r.userId === id) r.userId = null;
      return true;
    },
    /* devices & sessions */
    async createDevice(d) { const r = { id: d.id, userId: d.userId, label: d.label || 'Unnamed device', platform: d.platform || 'web', createdAt: now(), lastSeenAt: now(), revokedAt: null }; S.devices.set(r.id, r); return clone(r); },
    async getDevice(id) { return clone(S.devices.get(id) || null); },
    async listDevices(userId) { return [...S.devices.values()].filter(d => d.userId === userId).sort((a, b) => t(a.createdAt) - t(b.createdAt)).map(clone); },
    async touchDevice(id) { const d = S.devices.get(id); if (d) d.lastSeenAt = now(); },
    async revokeDevice(userId, id) {
      const d = S.devices.get(id); if (!d || d.userId !== userId || d.revokedAt) return false;
      d.revokedAt = now(); for (const s of S.sessions.values()) if (s.deviceId === id && !s.revokedAt) s.revokedAt = now(); return true;
    },
    async createSession(s) { const r = { id: s.id, userId: s.userId, deviceId: s.deviceId, createdAt: now(), expiresAt: iso(s.expiresAt), lastSeenAt: now(), revokedAt: null }; S.sessions.set(r.id, r); return clone(r); },
    async getSession(id) { return clone(S.sessions.get(id) || null); },
    async touchSession(id, expiresAt) { const s = S.sessions.get(id); if (s) { s.lastSeenAt = now(); if (expiresAt) s.expiresAt = iso(expiresAt); } },
    async revokeSession(id) { const s = S.sessions.get(id); if (!s || s.revokedAt) return false; s.revokedAt = now(); return true; },
    async revokeUserSessions(userId, exceptId) { let n = 0; for (const s of S.sessions.values()) if (s.userId === userId && s.id !== exceptId && !s.revokedAt) { s.revokedAt = now(); n++; } return n; },
    /* one-time tokens */
    async createToken(tk) { S.tokens.set(tk.hash, { hash: tk.hash, userId: tk.userId, kind: tk.kind, expiresAt: iso(tk.expiresAt), usedAt: null, createdAt: now() }); },
    async invalidateTokens(userId, kind) { for (const x of S.tokens.values()) if (x.userId === userId && x.kind === kind && !x.usedAt) x.usedAt = now(); },
    async peekToken(hash, kind) { const x = S.tokens.get(hash); return x && x.kind === kind && !x.usedAt && t(x.expiresAt) > t(now()) ? { userId: x.userId } : null; },
    async consumeToken(hash, kind) {
      const x = S.tokens.get(hash); if (!x || x.kind !== kind || x.usedAt || t(x.expiresAt) <= t(now())) return null;
      x.usedAt = now(); return { userId: x.userId };
    },
    /* rate limits */
    async hitRateLimit(key, windowMs) {
      const n = t(now()), r = S.rate.get(key);
      if (!r || r.start + windowMs <= n) { S.rate.set(key, { count: 1, start: n }); return 1; }
      r.count++; return r.count;
    },
    /* consents */
    async addConsent(c) { S.consents.push({ id: c.id, userId: c.userId, userRef: c.userRef, kind: c.kind, version: c.version, granted: c.granted !== false, context: c.context || 'signup', at: iso(c.at || clock()) }); },
    async listConsents(userId) { return S.consents.filter(c => c.userId === userId).sort((a, b) => t(a.at) - t(b.at)).map(clone); },
    async latestConsent(userId, kind) { const l = S.consents.filter(c => c.userId === userId && c.kind === kind).sort((a, b) => t(a.at) - t(b.at)); return clone(l[l.length - 1] || null); },
    async countConsentsByRef(userRef) { return S.consents.filter(c => c.userRef === userRef).length; },
    /* billing */
    async linkCustomer({ provider, customerId, userId, environment }) {
      const key = k(provider, customerId); let r = S.customers.get(key);
      if (!r) { r = { provider, customerId, userId: userId || null, environment, createdAt: now() }; S.customers.set(key, r); }
      else if (!r.userId && userId) r.userId = userId;
      if (r.userId) { for (const m of [S.subs, S.txns]) for (const x of m.values()) if (x.provider === provider && x.providerCustomerId === customerId && !x.userId) x.userId = r.userId; }
      return clone(r);
    },
    async getCustomerLink(provider, customerId) { return clone(S.customers.get(k(provider, customerId)) || null); },
    async getCustomerForUser(provider, userId, environment) { for (const r of S.customers.values()) if (r.provider === provider && r.userId === userId && r.environment === environment) return r.customerId; return null; },
    async upsertSubscription(s) {
      const key = k(s.provider, s.providerSubscriptionId), old = S.subs.get(key);
      if (old && t(old.lastEventAt) > t(s.lastEventAt)) return { applied: false, row: clone(old) };
      const row = Object.assign({ planId: null, interval: null, providerPriceId: null, providerProductId: null, currency: null, scheduledChange: null, lastEventId: null }, s, { userId: s.userId || (old && old.userId) || null,
        currentPeriodStart: iso(s.currentPeriodStart), currentPeriodEnd: iso(s.currentPeriodEnd), canceledAt: iso(s.canceledAt), lastEventAt: iso(s.lastEventAt), createdAt: old ? old.createdAt : now(), updatedAt: now() });
      S.subs.set(key, row); return { applied: true, row: clone(row) };
    },
    async getSubscription(provider, id) { return clone(S.subs.get(k(provider, id)) || null); },
    async listSubscriptionsForUser(userId) { return [...S.subs.values()].filter(s => s.userId === userId).map(clone); },
    async listSubscriptions(provider, environment) { return [...S.subs.values()].filter(s => s.provider === provider && s.environment === environment).map(clone); },
    async upsertTransaction(x) {
      const key = k(x.provider, x.providerTransactionId), old = S.txns.get(key);
      if (old && t(old.lastEventAt) > t(x.lastEventAt)) return { applied: false, row: clone(old) };
      const row = Object.assign({ providerSubscriptionId: null, providerCustomerId: null, currency: null, totalMinor: null, providerPriceIds: [], lastEventId: null }, x, { userId: x.userId || (old && old.userId) || null,
        providerSubscriptionId: x.providerSubscriptionId || (old && old.providerSubscriptionId) || null, providerCustomerId: x.providerCustomerId || (old && old.providerCustomerId) || null,
        totalMinor: x.totalMinor == null ? (old ? old.totalMinor : null) : x.totalMinor, billedAt: iso(x.billedAt || (old && old.billedAt)), lastEventAt: iso(x.lastEventAt) }); S.txns.set(key, row); return { applied: true, row: clone(row) };
    },
    async getTransaction(provider, id) { return clone(S.txns.get(k(provider, id)) || null); },
    async listTransactionsForSubscription(provider, subId) { return [...S.txns.values()].filter(x => x.provider === provider && x.providerSubscriptionId === subId).map(clone); },
    async listTransactionsForUser(userId) { return [...S.txns.values()].filter(x => x.userId === userId).map(clone); },
    async upsertAdjustment(a) {
      const key = k(a.provider, a.providerAdjustmentId), old = S.adjs.get(key);
      if (old && t(old.lastEventAt) > t(a.lastEventAt)) return { applied: false, row: clone(old) };
      const row = Object.assign({ providerTransactionId: null, providerSubscriptionId: null, providerCustomerId: null, type: null, currency: null, lastEventId: null }, a, { lastEventAt: iso(a.lastEventAt) }); S.adjs.set(key, row); return { applied: true, row: clone(row) };
    },
    async listAdjustmentsForSubscription(provider, subId) {
      const txIds = new Set([...S.txns.values()].filter(x => x.provider === provider && x.providerSubscriptionId === subId).map(x => x.providerTransactionId));
      return [...S.adjs.values()].filter(a => a.provider === provider && (a.providerSubscriptionId === subId || (a.providerTransactionId && txIds.has(a.providerTransactionId)))).map(clone);
    },
    async beginWebhookEvent({ provider, eventId, type, occurredAt, environment }) {
      const key = k(provider, eventId), old = S.events.get(key);
      if (old) { old.attempts++; return { first: false, outcome: old.outcome, attempts: old.attempts }; }
      S.events.set(key, { provider, eventId, type, occurredAt: iso(occurredAt), environment, receivedAt: now(), processedAt: null, outcome: 'received', detail: null, attempts: 1 });
      return { first: true, outcome: 'received', attempts: 1 };
    },
    async finishWebhookEvent(provider, eventId, outcome, detail) { const e = S.events.get(k(provider, eventId)); if (e) { e.outcome = outcome; e.detail = detail || null; e.processedAt = now(); } },
    async getWebhookEvent(provider, eventId) { return clone(S.events.get(k(provider, eventId)) || null); },
    async listWebhookEvents(provider, limit) { return [...S.events.values()].filter(e => e.provider === provider).sort((a, b) => t(b.receivedAt) - t(a.receivedAt)).slice(0, limit || 50).map(clone); },
    async setEntitlement(e) { const r = { userId: e.userId, planId: e.planId, status: e.status, sourceSubscriptionId: e.sourceSubscriptionId || null, reason: e.reason || null, updatedAt: now() }; S.ents.set(e.userId, r); return clone(r); },
    async getEntitlement(userId) { return clone(S.ents.get(userId) || null); },
    /* sync */
    async getSyncItem(userId, kind, itemId) { return clone(S.sync.get(k(userId, kind, itemId)) || null); },
    async putSyncItem({ userId, kind, itemId, expectedVersion, data, deleted, deviceId, opId }) {
      const key = k(userId, kind, itemId), cur = S.sync.get(key);
      if (expectedVersion === 0 ? !!cur : (!cur || cur.version !== expectedVersion)) return { ok: false, current: clone(cur || null) };
      const row = { userId, kind, itemId, version: cur ? cur.version + 1 : 1, data: deleted ? null : clone(data), deleted: !!deleted, updatedAt: now(), updatedByDevice: deviceId || null, lastOpId: opId || null, recentOps: (opId ? (cur && cur.recentOps ? cur.recentOps : []).concat([opId]) : (cur && cur.recentOps) || []).slice(-20), seq: ++seq };
      S.sync.set(key, row); return { ok: true, item: clone(row) };
    },
    async pullSyncItems(userId, since, limit) { return [...S.sync.values()].filter(x => x.userId === userId && x.seq > since).sort((a, b) => a.seq - b.seq).slice(0, limit).map(clone); },
    async syncUsageBytes(userId) { let n = 0; for (const x of S.sync.values()) if (x.userId === userId && x.data != null) n += Buffer.byteLength(JSON.stringify(x.data)); return n; },
    async addConflict(c) { const r = Object.assign({ createdAt: now(), resolvedAt: null, resolution: null, clientDeleted: false }, c); S.conflicts.set(`${c.userId}\u0001${c.id}`, r); return clone(r); },
    async listConflicts(userId, o) { return [...S.conflicts.values()].filter(c => c.userId === userId && (!(o && o.open) || !c.resolvedAt)).sort((a, b) => t(a.createdAt) - t(b.createdAt)).map(clone); },
    async getConflict(userId, id) { return clone(S.conflicts.get(`${userId}\u0001${id}`) || null); },
    async resolveConflict(userId, id, resolution) { const c = S.conflicts.get(`${userId}\u0001${id}`); if (!c || c.resolvedAt) return null; c.resolvedAt = now(); c.resolution = resolution; return clone(c); },
    /* audit & export */
    async addAudit({ userId, type, meta }) { S.audit.push({ id: ++auditId, userId: userId || null, type, meta: clone(meta || {}), createdAt: now() }); },
    async listAudit(userId, limit) { return S.audit.filter(a => a.userId === userId).sort((a, b) => b.id - a.id).slice(0, limit || 50).map(clone); },
    async exportUser(userId) {
      const u = S.users.get(userId); if (!u) return null;
      return clone({ account: { id: u.id, email: u.email, emailVerifiedAt: u.emailVerifiedAt, createdAt: u.createdAt },
        devices: [...S.devices.values()].filter(d => d.userId === userId), consents: S.consents.filter(c => c.userId === userId),
        entitlement: S.ents.get(userId) || null, subscriptions: [...S.subs.values()].filter(s => s.userId === userId),
        transactions: [...S.txns.values()].filter(x => x.userId === userId),
        syncItems: [...S.sync.values()].filter(x => x.userId === userId), syncConflicts: [...S.conflicts.values()].filter(c => c.userId === userId),
        audit: S.audit.filter(a => a.userId === userId) });
    },
    async purgeExpired(olderThanMs) { const cut = t(now()) - olderThanMs; let n = 0; for (const [x, r] of S.rate) if (r.start < cut) { S.rate.delete(x); n++; } return n; },
    _state: S
  };
  return api;
}
module.exports = { createMemoryStore };

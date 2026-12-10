'use strict';
/* PostgreSQL store. Every method is ONE SQL statement, so each is atomic without needing a transaction object.
   Statements are parameterised ($1..$n); the schema is migrations/0001_init.sql. Timestamps in/out are ISO strings. */
const { HttpError, iso } = require('../util');
const T = (v) => (v == null ? null : new Date(v).toISOString());
const J = (v) => (v === undefined || v === null ? null : JSON.stringify(v));
const isUnique = (e) => e && (e.code === '23505' || /duplicate key value/.test(String(e.message)));

const mUser = (r) => r && ({ id: r.id, email: r.email, emailNorm: r.email_norm, passwordHash: r.password_hash, emailVerifiedAt: T(r.email_verified_at), createdAt: T(r.created_at), updatedAt: T(r.updated_at) });
const mDevice = (r) => r && ({ id: r.id, userId: r.user_id, label: r.label, platform: r.platform, createdAt: T(r.created_at), lastSeenAt: T(r.last_seen_at), revokedAt: T(r.revoked_at) });
const mSession = (r) => r && ({ id: r.id, userId: r.user_id, deviceId: r.device_id, createdAt: T(r.created_at), expiresAt: T(r.expires_at), lastSeenAt: T(r.last_seen_at), revokedAt: T(r.revoked_at) });
const mConsent = (r) => r && ({ id: r.id, userId: r.user_id, userRef: r.user_ref, kind: r.kind, version: r.version, granted: r.granted, context: r.context, at: T(r.at) });
const mSub = (r) => r && ({ provider: r.provider, providerSubscriptionId: r.provider_subscription_id, userId: r.user_id, providerCustomerId: r.provider_customer_id, environment: r.environment,
  planId: r.plan_id, interval: r.interval, status: r.status, providerPriceId: r.provider_price_id, providerProductId: r.provider_product_id, currency: r.currency,
  currentPeriodStart: T(r.current_period_start), currentPeriodEnd: T(r.current_period_end), scheduledChange: r.scheduled_change || null, canceledAt: T(r.canceled_at),
  lastEventId: r.last_event_id, lastEventAt: T(r.last_event_at), createdAt: T(r.created_at), updatedAt: T(r.updated_at) });
const mTxn = (r) => r && ({ provider: r.provider, providerTransactionId: r.provider_transaction_id, providerSubscriptionId: r.provider_subscription_id, providerCustomerId: r.provider_customer_id,
  userId: r.user_id, environment: r.environment, status: r.status, currency: r.currency, totalMinor: r.total_minor == null ? null : Number(r.total_minor), providerPriceIds: r.provider_price_ids || [],
  billedAt: T(r.billed_at), lastEventId: r.last_event_id, lastEventAt: T(r.last_event_at) });
const mAdj = (r) => r && ({ provider: r.provider, providerAdjustmentId: r.provider_adjustment_id, providerTransactionId: r.provider_transaction_id, providerSubscriptionId: r.provider_subscription_id,
  providerCustomerId: r.provider_customer_id, environment: r.environment, action: r.action, type: r.type, status: r.status, currency: r.currency, lastEventId: r.last_event_id, lastEventAt: T(r.last_event_at) });
const mEvent = (r) => r && ({ provider: r.provider, eventId: r.event_id, type: r.event_type, occurredAt: T(r.occurred_at), environment: r.environment, receivedAt: T(r.received_at), processedAt: T(r.processed_at), outcome: r.outcome, detail: r.detail, attempts: r.attempts });
const mEnt = (r) => r && ({ userId: r.user_id, planId: r.plan_id, status: r.status, sourceSubscriptionId: r.source_subscription_id, reason: r.reason, updatedAt: T(r.updated_at) });
const mSync = (r) => r && ({ userId: r.user_id, kind: r.kind, itemId: r.item_id, version: r.version, data: r.data, deleted: r.deleted, updatedAt: T(r.updated_at), updatedByDevice: r.updated_by_device, lastOpId: r.last_op_id, recentOps: r.recent_ops || [], seq: Number(r.seq) });
const mConf = (r) => r && ({ id: r.id, userId: r.user_id, kind: r.kind, itemId: r.item_id, baseVersion: r.base_version, serverVersion: r.server_version, serverData: r.server_data, clientData: r.client_data,
  clientDeleted: r.client_deleted, deviceId: r.device_id, createdAt: T(r.created_at), resolvedAt: T(r.resolved_at), resolution: r.resolution });
const mAudit = (r) => r && ({ id: Number(r.id), userId: r.user_id, type: r.type, meta: r.meta, createdAt: T(r.created_at) });

function createPostgresStore(exec, opts) {
  opts = opts || {};
  const clock = opts.clock || (() => new Date());
  const q = (sql, p) => exec.query(sql, p || []);
  const one = async (sql, p) => (await q(sql, p))[0] || null;
  const nowIso = () => iso(clock());

  return {
    kind: 'postgres',
    async close() { if (exec.close) await exec.close(); },
    async createUser(u) {
      try { return mUser(await one('INSERT INTO users(id,email,email_norm,password_hash,created_at,updated_at) VALUES($1,$2,$3,$4,$5::timestamptz,$5::timestamptz) RETURNING *', [u.id, u.email, u.emailNorm, u.passwordHash, nowIso()])); }
      catch (e) { if (isUnique(e)) throw new HttpError(409, 'email_taken', 'That email is already registered.'); throw e; }
    },
    async getUser(id) { return mUser(await one('SELECT * FROM users WHERE id=$1', [id])); },
    async getUserByEmail(n) { return mUser(await one('SELECT * FROM users WHERE email_norm=$1', [n])); },
    async updateUser(id, p) {
      return mUser(await one('UPDATE users SET password_hash=COALESCE($2,password_hash), email_verified_at=COALESCE($3::timestamptz,email_verified_at), updated_at=$4::timestamptz WHERE id=$1 RETURNING *',
        [id, p.passwordHash === undefined ? null : p.passwordHash, p.emailVerifiedAt === undefined ? null : T(p.emailVerifiedAt), nowIso()]));
    },
    async deleteUser(id) { return !!(await one('DELETE FROM users WHERE id=$1 RETURNING id', [id])); },

    async createDevice(d) { return mDevice(await one('INSERT INTO devices(id,user_id,label,platform,created_at,last_seen_at) VALUES($1,$2,$3,$4,$5::timestamptz,$5::timestamptz) RETURNING *', [d.id, d.userId, d.label || 'Unnamed device', d.platform || 'web', nowIso()])); },
    async getDevice(id) { return mDevice(await one('SELECT * FROM devices WHERE id=$1', [id])); },
    async listDevices(userId) { return (await q('SELECT * FROM devices WHERE user_id=$1 ORDER BY created_at, id', [userId])).map(mDevice); },
    async touchDevice(id) { await q('UPDATE devices SET last_seen_at=$2::timestamptz WHERE id=$1 RETURNING 1 AS ok', [id, nowIso()]); },
    async revokeDevice(userId, id) {
      const r = await one('UPDATE devices SET revoked_at=$3::timestamptz WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL RETURNING id', [id, userId, nowIso()]);
      if (!r) return false;
      await q('UPDATE sessions SET revoked_at=$2::timestamptz WHERE device_id=$1 AND revoked_at IS NULL RETURNING 1 AS ok', [id, nowIso()]); return true;
    },
    async createSession(s) { return mSession(await one('INSERT INTO sessions(id,user_id,device_id,created_at,expires_at,last_seen_at) VALUES($1,$2,$3,$4::timestamptz,$5::timestamptz,$4::timestamptz) RETURNING *', [s.id, s.userId, s.deviceId, nowIso(), T(s.expiresAt)])); },
    async getSession(id) { return mSession(await one('SELECT * FROM sessions WHERE id=$1', [id])); },
    async touchSession(id, expiresAt) { await q('UPDATE sessions SET last_seen_at=$2::timestamptz, expires_at=COALESCE($3::timestamptz,expires_at) WHERE id=$1 RETURNING 1 AS ok', [id, nowIso(), T(expiresAt)]); },
    async revokeSession(id) { return !!(await one('UPDATE sessions SET revoked_at=$2::timestamptz WHERE id=$1 AND revoked_at IS NULL RETURNING id', [id, nowIso()])); },
    async revokeUserSessions(userId, exceptId) {
      return (await q('UPDATE sessions SET revoked_at=$3::timestamptz WHERE user_id=$1 AND revoked_at IS NULL AND ($2::text IS NULL OR id<>$2) RETURNING id', [userId, exceptId || null, nowIso()])).length;
    },

    async createToken(tk) { await q('INSERT INTO auth_tokens(hash,user_id,kind,expires_at,created_at) VALUES($1,$2,$3,$4::timestamptz,$5::timestamptz) RETURNING 1 AS ok', [tk.hash, tk.userId, tk.kind, T(tk.expiresAt), nowIso()]); },
    async invalidateTokens(userId, kind) { await q('UPDATE auth_tokens SET used_at=$3::timestamptz WHERE user_id=$1 AND kind=$2 AND used_at IS NULL RETURNING 1 AS ok', [userId, kind, nowIso()]); },
    async peekToken(hash, kind) { const r = await one('SELECT user_id FROM auth_tokens WHERE hash=$1 AND kind=$2 AND used_at IS NULL AND expires_at>$3::timestamptz', [hash, kind, nowIso()]); return r ? { userId: r.user_id } : null; },
    async consumeToken(hash, kind) {
      const r = await one('UPDATE auth_tokens SET used_at=$3::timestamptz WHERE hash=$1 AND kind=$2 AND used_at IS NULL AND expires_at>$3::timestamptz RETURNING user_id', [hash, kind, nowIso()]);
      return r ? { userId: r.user_id } : null;
    },
    async hitRateLimit(key, windowMs) {
      const r = await one(`INSERT INTO rate_limits(key,count,window_start) VALUES($1,1,$2::timestamptz)
        ON CONFLICT (key) DO UPDATE SET
          count = CASE WHEN rate_limits.window_start + make_interval(secs => $3::double precision / 1000) <= $2::timestamptz THEN 1 ELSE rate_limits.count + 1 END,
          window_start = CASE WHEN rate_limits.window_start + make_interval(secs => $3::double precision / 1000) <= $2::timestamptz THEN $2::timestamptz ELSE rate_limits.window_start END
        RETURNING count`, [key, nowIso(), windowMs]);
      return Number(r.count);
    },

    async addConsent(c) { await q('INSERT INTO consents(id,user_id,user_ref,kind,version,granted,context,at) VALUES($1,$2,$3,$4,$5,$6,$7,$8::timestamptz) RETURNING 1 AS ok', [c.id, c.userId, c.userRef, c.kind, c.version, c.granted !== false, c.context || 'signup', T(c.at || clock())]); },
    async listConsents(userId) { return (await q('SELECT * FROM consents WHERE user_id=$1 ORDER BY at, id', [userId])).map(mConsent); },
    async latestConsent(userId, kind) { return mConsent(await one('SELECT * FROM consents WHERE user_id=$1 AND kind=$2 ORDER BY at DESC, id DESC LIMIT 1', [userId, kind])); },
    async countConsentsByRef(ref) { return Number((await one('SELECT count(*)::int AS n FROM consents WHERE user_ref=$1', [ref])).n); },

    async linkCustomer({ provider, customerId, userId, environment }) {
      await q(`INSERT INTO provider_customers(provider,provider_customer_id,user_id,environment,created_at) VALUES($1,$2,$3,$4,$5::timestamptz)
               ON CONFLICT (provider,provider_customer_id) DO UPDATE SET user_id=COALESCE(provider_customers.user_id, EXCLUDED.user_id) RETURNING 1 AS ok`, [provider, customerId, userId || null, environment, nowIso()]);
      const r = await one('SELECT * FROM provider_customers WHERE provider=$1 AND provider_customer_id=$2', [provider, customerId]);
      if (r.user_id) {
        await q('UPDATE subscriptions SET user_id=$3 WHERE provider=$1 AND provider_customer_id=$2 AND user_id IS NULL RETURNING 1 AS ok', [provider, customerId, r.user_id]);
        await q('UPDATE transactions SET user_id=$3 WHERE provider=$1 AND provider_customer_id=$2 AND user_id IS NULL RETURNING 1 AS ok', [provider, customerId, r.user_id]);
      }
      return { provider: r.provider, customerId: r.provider_customer_id, userId: r.user_id, environment: r.environment, createdAt: T(r.created_at) };
    },
    async getCustomerLink(provider, customerId) {
      const r = await one('SELECT * FROM provider_customers WHERE provider=$1 AND provider_customer_id=$2', [provider, customerId]);
      return r && { provider: r.provider, customerId: r.provider_customer_id, userId: r.user_id, environment: r.environment, createdAt: T(r.created_at) };
    },
    async getCustomerForUser(provider, userId, environment) {
      const r = await one('SELECT provider_customer_id FROM provider_customers WHERE provider=$1 AND user_id=$2 AND environment=$3 ORDER BY created_at LIMIT 1', [provider, userId, environment]);
      return r ? r.provider_customer_id : null;
    },
    async upsertSubscription(s) {
      const r = await one(`INSERT INTO subscriptions(provider,provider_subscription_id,user_id,provider_customer_id,environment,plan_id,interval,status,provider_price_id,provider_product_id,currency,
          current_period_start,current_period_end,scheduled_change,canceled_at,last_event_id,last_event_at,created_at,updated_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::timestamptz,$13::timestamptz,$14::jsonb,$15::timestamptz,$16,$17::timestamptz,$18::timestamptz,$18::timestamptz)
        ON CONFLICT (provider,provider_subscription_id) DO UPDATE SET
          user_id=COALESCE(EXCLUDED.user_id, subscriptions.user_id), provider_customer_id=EXCLUDED.provider_customer_id, environment=EXCLUDED.environment, plan_id=EXCLUDED.plan_id,
          interval=EXCLUDED.interval, status=EXCLUDED.status, provider_price_id=EXCLUDED.provider_price_id, provider_product_id=EXCLUDED.provider_product_id, currency=EXCLUDED.currency,
          current_period_start=EXCLUDED.current_period_start, current_period_end=EXCLUDED.current_period_end, scheduled_change=EXCLUDED.scheduled_change, canceled_at=EXCLUDED.canceled_at,
          last_event_id=EXCLUDED.last_event_id, last_event_at=EXCLUDED.last_event_at, updated_at=EXCLUDED.updated_at
        WHERE subscriptions.last_event_at <= EXCLUDED.last_event_at
        RETURNING *`, [s.provider, s.providerSubscriptionId, s.userId || null, s.providerCustomerId, s.environment, s.planId || null, s.interval || null, s.status, s.providerPriceId || null,
          s.providerProductId || null, s.currency || null, T(s.currentPeriodStart), T(s.currentPeriodEnd), J(s.scheduledChange), T(s.canceledAt), s.lastEventId || null, T(s.lastEventAt), nowIso()]);
      if (r) return { applied: true, row: mSub(r) };
      return { applied: false, row: await this.getSubscription(s.provider, s.providerSubscriptionId) };
    },
    async getSubscription(provider, id) { return mSub(await one('SELECT * FROM subscriptions WHERE provider=$1 AND provider_subscription_id=$2', [provider, id])); },
    async listSubscriptionsForUser(userId) { return (await q('SELECT * FROM subscriptions WHERE user_id=$1 ORDER BY created_at, provider_subscription_id', [userId])).map(mSub); },
    async listSubscriptions(provider, environment) { return (await q('SELECT * FROM subscriptions WHERE provider=$1 AND environment=$2 ORDER BY provider_subscription_id', [provider, environment])).map(mSub); },
    async upsertTransaction(x) {
      const r = await one(`INSERT INTO transactions(provider,provider_transaction_id,provider_subscription_id,provider_customer_id,user_id,environment,status,currency,total_minor,provider_price_ids,billed_at,last_event_id,last_event_at,created_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::timestamptz,$12,$13::timestamptz,$14::timestamptz)
        ON CONFLICT (provider,provider_transaction_id) DO UPDATE SET
          provider_subscription_id=COALESCE(EXCLUDED.provider_subscription_id, transactions.provider_subscription_id), provider_customer_id=COALESCE(EXCLUDED.provider_customer_id, transactions.provider_customer_id),
          user_id=COALESCE(EXCLUDED.user_id, transactions.user_id), status=EXCLUDED.status, currency=EXCLUDED.currency, total_minor=COALESCE(EXCLUDED.total_minor, transactions.total_minor),
          provider_price_ids=EXCLUDED.provider_price_ids, billed_at=COALESCE(EXCLUDED.billed_at, transactions.billed_at), last_event_id=EXCLUDED.last_event_id, last_event_at=EXCLUDED.last_event_at
        WHERE transactions.last_event_at <= EXCLUDED.last_event_at RETURNING *`,
        [x.provider, x.providerTransactionId, x.providerSubscriptionId || null, x.providerCustomerId || null, x.userId || null, x.environment, x.status, x.currency || null,
          x.totalMinor == null ? null : x.totalMinor, JSON.stringify(x.providerPriceIds || []), T(x.billedAt), x.lastEventId || null, T(x.lastEventAt), nowIso()]);
      if (r) return { applied: true, row: mTxn(r) };
      return { applied: false, row: await this.getTransaction(x.provider, x.providerTransactionId) };
    },
    async getTransaction(provider, id) { return mTxn(await one('SELECT * FROM transactions WHERE provider=$1 AND provider_transaction_id=$2', [provider, id])); },
    async listTransactionsForSubscription(provider, subId) { return (await q('SELECT * FROM transactions WHERE provider=$1 AND provider_subscription_id=$2 ORDER BY provider_transaction_id', [provider, subId])).map(mTxn); },
    async listTransactionsForUser(userId) { return (await q('SELECT * FROM transactions WHERE user_id=$1 ORDER BY created_at, provider_transaction_id', [userId])).map(mTxn); },
    async upsertAdjustment(a) {
      const r = await one(`INSERT INTO adjustments(provider,provider_adjustment_id,provider_transaction_id,provider_subscription_id,provider_customer_id,environment,action,type,status,currency,last_event_id,last_event_at,created_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::timestamptz,$13::timestamptz)
        ON CONFLICT (provider,provider_adjustment_id) DO UPDATE SET
          provider_transaction_id=COALESCE(EXCLUDED.provider_transaction_id, adjustments.provider_transaction_id), provider_subscription_id=COALESCE(EXCLUDED.provider_subscription_id, adjustments.provider_subscription_id),
          action=EXCLUDED.action, type=EXCLUDED.type, status=EXCLUDED.status, currency=EXCLUDED.currency, last_event_id=EXCLUDED.last_event_id, last_event_at=EXCLUDED.last_event_at
        WHERE adjustments.last_event_at <= EXCLUDED.last_event_at RETURNING *`,
        [a.provider, a.providerAdjustmentId, a.providerTransactionId || null, a.providerSubscriptionId || null, a.providerCustomerId || null, a.environment, a.action, a.type || null, a.status, a.currency || null, a.lastEventId || null, T(a.lastEventAt), nowIso()]);
      if (r) return { applied: true, row: mAdj(r) };
      return { applied: false, row: mAdj(await one('SELECT * FROM adjustments WHERE provider=$1 AND provider_adjustment_id=$2', [a.provider, a.providerAdjustmentId])) };
    },
    async listAdjustmentsForSubscription(provider, subId) {
      return (await q(`SELECT * FROM adjustments a WHERE a.provider=$1 AND (a.provider_subscription_id=$2 OR a.provider_transaction_id IN
        (SELECT t.provider_transaction_id FROM transactions t WHERE t.provider=$1 AND t.provider_subscription_id=$2))`, [provider, subId])).map(mAdj);
    },
    async beginWebhookEvent({ provider, eventId, type, occurredAt, environment }) {
      const r = await one(`INSERT INTO webhook_events(provider,event_id,event_type,occurred_at,environment,received_at) VALUES($1,$2,$3,$4::timestamptz,$5,$6::timestamptz)
        ON CONFLICT (provider,event_id) DO UPDATE SET attempts=webhook_events.attempts+1 RETURNING outcome, attempts, (xmax = 0) AS first`, [provider, eventId, type, T(occurredAt), environment, nowIso()]);
      return { first: r.first === true || r.first === 't', outcome: r.outcome, attempts: Number(r.attempts) };
    },
    async finishWebhookEvent(provider, eventId, outcome, detail) { await q('UPDATE webhook_events SET outcome=$3, detail=$4, processed_at=$5::timestamptz WHERE provider=$1 AND event_id=$2 RETURNING 1 AS ok', [provider, eventId, outcome, detail || null, nowIso()]); },
    async getWebhookEvent(provider, eventId) { return mEvent(await one('SELECT * FROM webhook_events WHERE provider=$1 AND event_id=$2', [provider, eventId])); },
    async listWebhookEvents(provider, limit) { return (await q('SELECT * FROM webhook_events WHERE provider=$1 ORDER BY received_at DESC, event_id LIMIT $2', [provider, limit || 50])).map(mEvent); },
    async setEntitlement(e) {
      return mEnt(await one(`INSERT INTO entitlements(user_id,plan_id,status,source_subscription_id,reason,updated_at) VALUES($1,$2,$3,$4,$5,$6::timestamptz)
        ON CONFLICT (user_id) DO UPDATE SET plan_id=EXCLUDED.plan_id, status=EXCLUDED.status, source_subscription_id=EXCLUDED.source_subscription_id, reason=EXCLUDED.reason, updated_at=EXCLUDED.updated_at RETURNING *`,
        [e.userId, e.planId, e.status, e.sourceSubscriptionId || null, e.reason || null, nowIso()]));
    },
    async getEntitlement(userId) { return mEnt(await one('SELECT * FROM entitlements WHERE user_id=$1', [userId])); },

    async getSyncItem(userId, kind, itemId) { return mSync(await one('SELECT * FROM sync_items WHERE user_id=$1 AND kind=$2 AND item_id=$3', [userId, kind, itemId])); },
    async putSyncItem({ userId, kind, itemId, expectedVersion, data, deleted, deviceId, opId }) {
      const dj = deleted ? null : JSON.stringify(data === undefined ? null : data);
      let r;
      if (expectedVersion === 0) {
        r = await one(`INSERT INTO sync_items(user_id,kind,item_id,version,data,deleted,updated_at,updated_by_device,last_op_id,recent_ops) VALUES($1,$2,$3,1,$4::jsonb,$5,$6::timestamptz,$7,$8,CASE WHEN $8::text IS NULL THEN '[]'::jsonb ELSE jsonb_build_array($8::text) END)
          ON CONFLICT (user_id,kind,item_id) DO NOTHING RETURNING *`, [userId, kind, itemId, dj, !!deleted, nowIso(), deviceId || null, opId || null]);
      } else {
        r = await one(`UPDATE sync_items SET version=version+1, data=$5::jsonb, deleted=$6, updated_at=$7::timestamptz, updated_by_device=$8, last_op_id=$9, seq=nextval('sync_seq'),
            recent_ops = CASE WHEN $9::text IS NULL THEN recent_ops ELSE (SELECT coalesce(jsonb_agg(x), '[]'::jsonb) FROM (SELECT x FROM jsonb_array_elements(recent_ops || jsonb_build_array($9::text)) WITH ORDINALITY t(x, n) ORDER BY n DESC LIMIT 20) q) END
          WHERE user_id=$1 AND kind=$2 AND item_id=$3 AND version=$4 RETURNING *`, [userId, kind, itemId, expectedVersion, dj, !!deleted, nowIso(), deviceId || null, opId || null]);
      }
      if (r) return { ok: true, item: mSync(r) };
      return { ok: false, current: await this.getSyncItem(userId, kind, itemId) };
    },
    async pullSyncItems(userId, since, limit) { return (await q('SELECT * FROM sync_items WHERE user_id=$1 AND seq>$2 ORDER BY seq LIMIT $3', [userId, since, limit])).map(mSync); },
    async syncUsageBytes(userId) { return Number((await one("SELECT coalesce(sum(octet_length(data::text)),0)::bigint AS n FROM sync_items WHERE user_id=$1", [userId])).n); },
    async addConflict(c) {
      return mConf(await one(`INSERT INTO sync_conflicts(id,user_id,kind,item_id,base_version,server_version,server_data,client_data,client_deleted,device_id,created_at)
        VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10,$11::timestamptz) RETURNING *`,
        [c.id, c.userId, c.kind, c.itemId, c.baseVersion, c.serverVersion, J(c.serverData), J(c.clientData), !!c.clientDeleted, c.deviceId || null, nowIso()]));
    },
    async listConflicts(userId, o) { return (await q('SELECT * FROM sync_conflicts WHERE user_id=$1 AND ($2::boolean IS NOT TRUE OR resolved_at IS NULL) ORDER BY created_at, id', [userId, !!(o && o.open)])).map(mConf); },
    async getConflict(userId, id) { return mConf(await one('SELECT * FROM sync_conflicts WHERE user_id=$1 AND id=$2', [userId, id])); },
    async resolveConflict(userId, id, resolution) { return mConf(await one('UPDATE sync_conflicts SET resolved_at=$3::timestamptz, resolution=$4 WHERE user_id=$1 AND id=$2 AND resolved_at IS NULL RETURNING *', [userId, id, nowIso(), resolution])); },

    async addAudit({ userId, type, meta }) { await q('INSERT INTO audit_events(user_id,type,meta,created_at) VALUES($1,$2,$3::jsonb,$4::timestamptz) RETURNING 1 AS ok', [userId || null, type, JSON.stringify(meta || {}), nowIso()]); },
    async listAudit(userId, limit) { return (await q('SELECT * FROM audit_events WHERE user_id=$1 ORDER BY id DESC LIMIT $2', [userId, limit || 50])).map(mAudit); },
    async exportUser(userId) {
      const u = mUser(await one('SELECT * FROM users WHERE id=$1', [userId])); if (!u) return null;
      return {
        account: { id: u.id, email: u.email, emailVerifiedAt: u.emailVerifiedAt, createdAt: u.createdAt },
        devices: await this.listDevices(userId), consents: await this.listConsents(userId), entitlement: await this.getEntitlement(userId),
        subscriptions: await this.listSubscriptionsForUser(userId), transactions: await this.listTransactionsForUser(userId),
        syncItems: (await q('SELECT * FROM sync_items WHERE user_id=$1 ORDER BY seq', [userId])).map(mSync),
        syncConflicts: await this.listConflicts(userId), audit: (await q('SELECT * FROM audit_events WHERE user_id=$1 ORDER BY id', [userId])).map(mAudit)
      };
    },
    async purgeExpired(olderThanMs) {
      return (await q("DELETE FROM rate_limits WHERE window_start < $1::timestamptz - make_interval(secs => $2::double precision / 1000) RETURNING key", [nowIso(), olderThanMs])).length;
    }
  };
}
module.exports = { createPostgresStore };

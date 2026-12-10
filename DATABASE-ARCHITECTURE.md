# DATABASE-ARCHITECTURE

Plain-language summary: **content lives in the repository; learners' own records live in one central PostgreSQL database; each device keeps a local offline copy.** The three never compete.

## 1. The three kinds of data

| | A. Learning content | B. Central learner database | C. Local device storage |
|---|---|---|---|
| What | Knowledge graph, topics, lesson text, formulas, diagrams, worksheets, review states | Accounts, sessions/devices, plans, billing records, consents, progress, notes, bookmarks, tasks, sync state, audit events | Offline app shell and lessons, a working copy of the learner's records, the pending-change queue, open conflicts, last confirmed plan |
| Where | Files in this Git repository (`js/data/*.js`, `data/`) | PostgreSQL (`migrations/0001_init.sql`) | Cache Storage (service worker), `localStorage` (what the UI reads), IndexedDB `cli-local` (sync mirror, outbox, conflicts, meta) |
| Source of truth for | Everything a learner reads | Everything about a learner | Nothing permanently; it is a cache plus an outbox |
| Changed by | Code review and `tools/validate.js` | The API only | The app, offline |
| Never contains | Personal data | Content, card data, plaintext passwords, raw tokens, API keys | Passwords, session tokens (HttpOnly cookie), Paddle secrets, card data |

The database never becomes a second content source. Learner records refer to content by **stable IDs** (locked in `tools/taxonomy-ids.lock.json`), so notes, bookmarks and progress survive content updates. A record that points at an ID later removed stays in the database and is simply not shown.

## 2. Diagram

```mermaid
flowchart LR
  subgraph REPO[Git repository: source of truth for content]
    C[Knowledge graph + lessons + formulas + worksheets]
    S[Server code + migrations]
  end
  REPO -->|build + deploy| SITE[Static site on Vercel]
  REPO -->|deploy| API[API functions /api/*]
  SITE --> W[Desktop / mobile web]
  SITE --> P[Installed PWA]
  SITE --> T[Android TWA shows the same site]
  subgraph DEV[On every device]
    CS[(Cache Storage: app shell + lessons)]
    IDB[(IndexedDB cli-local: mirror, outbox, conflicts, plan snapshot)]
    LS[(localStorage: progress, notes, bookmarks, tasks)]
  end
  W --- DEV
  P --- DEV
  T --- DEV
  DEV <-->|"/api/sync (HTTPS, cookie session)"| API
  API <--> DB[(PostgreSQL)]
  PAD[Paddle] -->|signed webhooks| API
  API -->|"checkout config + portal link (server-side keys)"| PAD
  API -.->|transactional email| EM[Email provider: optional]
```

## 3. Tables (`migrations/0001_init.sql`)

| Table | Purpose | Notable constraints |
|---|---|---|
| `users` | account, email (normalised unique), scrypt password hash, verified time | unique email_norm |
| `devices`, `sessions` | named devices; sessions store only the **SHA-256 of** the random token | cascade on user delete |
| `auth_tokens` | single-use email-verification / password-reset tokens (hash only) | expiry, used_at |
| `rate_limits` | DB-backed counters for sign-in, recovery, etc. | window keys |
| `consents` | terms/privacy/refund/marketing acceptance with policy version and time | keeps a **hashed user reference** after account deletion as proof of acceptance |
| `provider_customers`, `subscriptions`, `transactions`, `adjustments` | Paddle customer/subscription/transaction/refund-chargeback records, environment-tagged (sandbox/live), price/product ids, currency, interval, status, periods, scheduled cancellation, last event refs | provider ids unique per environment; user link nulled on account deletion |
| `webhook_events` | every provider event id with outcome (`received, processed, ignored, stale, unlinked, unmapped_price, failed`) | unique (provider, event id) = idempotency |
| `entitlements` | the derived current plan/status per learner and why | derived, recomputed from billing state |
| `sync_seq`, `sync_items` | per-learner change counter, one row per synced item with version, tombstone, recent op ids | unique (user, kind, item id) |
| `sync_conflicts` | both copies kept when a stale change meets newer server data | |
| `audit_events` | security and billing events with **no secrets** | user link nulled on deletion |

Indexes exist on every foreign key and lookup path (email, session id, provider ids, user + sync seq, event ids). Checks restrict status/interval/environment values.

## 4. Sync and conflict rules (deterministic)

* The app always reads and writes the local copy. The engine (`js/sync.js`) captures changes into an IndexedDB **outbox** and sends them when online (`POST /api/sync`), then pulls other devices' changes using a global sequence **cursor**.
* Every item has a server **version**. A change carries the version it was based on. If the server has moved on, the change is **not applied**: both copies are stored as a conflict and shown side by side (**Keep the server version** or **Use the other version**). Newer server data is never silently overwritten by stale local data.
* Retries are safe: each change has an operation id; replays and lost responses are recognised. Identical content is a no-op.
* Limits: 5 MB per learner, 64 KB per item, 200 changes per request.
* Visible status: header pill (Synced / Syncing / N saved here / Review changes / Sign in again) and the Account page.
* Shared device: signing in as a different learner asks whether to remove or adopt the earlier data.
* Offline policy: the last confirmed plan (`entitlement snapshot`, with its confirmation time) is kept locally. Downloaded content is **never deleted automatically** when access changes; it becomes locked with a notice (`policy.offlineRetention`, owner to confirm).

Tests: `tests/sync.test.js` (server), `tests/client-sync.test.js` (client engine incl. offline recovery), `tests/e2e-app.js` (two real browsers: offline edit, conflict, resolution).

## 5. Security model
Passwords: scrypt (N=16384, r=8, p=1), per-password salt. Sessions: 256-bit random token, only its hash stored; HttpOnly SameSite=Lax cookie (Secure on https). CSRF defence: required `X-CLI-Request` header plus Origin check. Rate limits on sign-in/recovery/verification/deletion. No account enumeration on login/recovery. Passwords never appear in logs or audit events. Card data never touches CLI (Paddle-hosted checkout).

## 6. Production setup (PostgreSQL)
1. Create a database and **two roles**: `cli_migrator` (owns the schema; used only to run migrations) and `cli_app` (used by the API).
2. Run migrations as the migrator from a machine with the `psql` client installed: `DATABASE_URL=<migrator url> node tools/migrate.js` (`node tools/migrate.js status` shows pending/modified; applies `migrations/*.sql` in order, records checksums, refuses edited history).
3. Grant `cli_app` only `SELECT, INSERT, UPDATE, DELETE` on the tables and `USAGE` on sequences. No `CREATE`, no superuser, no access to other databases. Example:
   ```sql
   GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO cli_app;
   GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO cli_app;
   ALTER DEFAULT PRIVILEGES FOR ROLE cli_migrator IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO cli_app;
   ```
4. Use TLS to the database (`DATABASE_SSL=true`); keep `DATABASE_URL` only in the host's secret manager.
5. **Backups:** enable automated daily backups plus point-in-time recovery at the provider; keep at least one copy in a different account/region; encrypt; **restore-test at least quarterly** into a scratch database and run `node tools/migrate.js` + `node tests/pg-integration.test.js` against it. Backups contain personal data: apply the retention in `DATA-RETENTION-AND-DELETION.md`.
6. Serverless note: functions open short-lived connections; use the provider's pooled connection string.
7. No Redis or queue was added: rate limits and idempotency use PostgreSQL, and no background job needs more than a scheduled call (`tools/reconcile.js`).

## 7. What was and was not tested
* Migrations, constraints, every store method and the sync/billing flows run against a **real disposable PostgreSQL 16** (`tests/store.test.js`, `tests/pg-integration.test.js`). The disposable runner uses the `psql` command line; the **`pg` driver used in production could not be installed here** (no package network), so that one adapter file (`lib/store/executors.js`, `pgDriverExecutor`) is untested until `npm install` runs on a machine with network access.
* Skipped, not passed, when PostgreSQL binaries are missing.

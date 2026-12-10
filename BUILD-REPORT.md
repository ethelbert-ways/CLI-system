# BUILD-REPORT: Payments, Legal and Mobile add-on

Date of build: 2026-12-10. Branch: `learn-tiers-taxonomy` (on top of `653dbe4`). Nothing was deployed, no live payment was enabled, no provider form was submitted.

## 1. What was already there (audit before the add-on)
* Static, dependency-free site: hash router, calculator/logic/solver/graph/dictionary/formulas, science library, **Learn section** with the master knowledge graph (tiers > sectors > divisions > courses > topics, locked stable IDs), Low/Normal/High lessons (High written for 3 lessons), My study (progress, bookmarks, notes, tasks on the device), service worker offline copy, Vercel hosting.
* A plan catalogue stub with `CLI.entitled = () => true`; no accounts, no backend, no database, no payments, no legal pages, a partial manifest (one icon).
* Contradiction found and resolved: the earlier answer "No backend, just payment connectives" conflicts with the add-on's central PostgreSQL requirement. The add-on wins: a small API + database was added; **the site still works without them** (local-only mode).
* Baseline suites **before** the add-on (run on commit `653dbe4` in a clean worktree): `validate`, `test-math`, `content-report`, `smoke`, `e2e` all exited 0.

## 2. What was implemented
| Area | Files | State |
|---|---|---|
| Plans + entitlements | `js/data/plans.js`, `js/entitlements.js` | built, tested; enforcement OFF; all prices NOT CONFIGURED |
| Central DB + migrations | `migrations/0001_init.sql`, `lib/store/*`, `lib/migrate.js`, `tools/migrate.js` | built; tested on real PostgreSQL 16 via psql executor |
| Accounts/auth/devices/export/delete | `lib/auth.js`, `lib/api/handler.js`, `api/*` | built, tested |
| Billing (Paddle sandbox adapter, checkout, webhook, lifecycle, portal, reconcile) | `lib/billing/*`, `tools/reconcile.js` | built, **mock-tested only** |
| Email (preview default; Resend adapter; 9 templates) | `lib/email/*` | built; nothing sent in tests |
| Sync (server + client engine + UI) | `lib/sync.js`, `js/sync.js`, `js/idb.js`, `js/sync-glue.js`, `js/account.js` | built, tested incl. two real browsers |
| Account/plans/checkout UI | `js/account.js`, `css/account.css`, `index.html` | built |
| Legal/trust pages + readiness gate | `tools/legal-content.js`, `tools/build-pages.js`, `legal/*`, `support.html`, `pricing.html`, `js/data/business.js` | built; **all DRAFT with placeholders** |
| PWA | `site.webmanifest`, `icons/*`, `sw.js` (+template/builder), `offline.html`, `js/offline.js` (update bar), `js/install.js` | built; browser-tested offline in Chromium |
| Android TWA | `android/twa-manifest.json` (template), `.well-known/assetlinks.json` (placeholders), `releases/*`, `tools/make-release.js` | **template only; no build** |
| Download page | `download.html` (generated) | APK section hidden unless a verified release exists |
| Ops | `tools/dev-server.js`, `tools/test-all.js`, `package.json`, `.env.example`, `.gitignore`, `.vercelignore`, `vercel.json` | built |
| Docs/reports | the 8 root `*.md` reports + README section | written |

Existing learning engine, knowledge graph and design system were not replaced. Edits to existing files: `index.html` (scripts, header account + sync pill, footer links), `js/boot.js` (start sync for signed-in learners), `js/study.js` (refresh after sync), `js/offline.js` (update handling), `tools/sw.template.js` + `tools/build-sw.js`, `site.webmanifest`, `vercel.json`, `README.md`.

## 3. Tests: exact commands and results (final run)
Command: `node tools/test-all.js` (runs everything below in order; exit code 1 on any failure).

| Suite | Command | Result |
|---|---|---|
| Content validation (existing) | `node tools/validate.js js/data/*.js` | pass (0 errors, 6 pre-existing warnings) |
| Maths (existing) | `node tools/test-math.js` | pass |
| Content report (existing) | `node tools/content-report.js` | pass |
| Pages in sync | `node tools/build-pages.js --check` | pass |
| Service worker current | `node tools/build-sw.js --check` | pass |
| Syntax, 99 files | `node --check` on every .js/.mjs | 99 pass |
| Plans/entitlements (4 plans, monthly+annual price config) | `node tests/plans.test.js` | 16 pass |
| Stores + **migrations on disposable PostgreSQL** | `node tests/store.test.js` | 32 pass |
| PostgreSQL integration | `node tests/pg-integration.test.js` | 5 pass |
| API/auth/security | `node tests/api.test.js` | 17 pass |
| Billing: signatures, idempotency, lifecycle, cancellation, refunds, portal authorization | `node tests/billing.test.js` | 44 pass |
| Sync server | `node tests/sync.test.js` | 16 pass |
| Sync client (offline queue, recovery) | `node tests/client-sync.test.js` | 19 pass |
| Email | `node tests/email.test.js` | 8 pass |
| Legal routes/footer/placeholders/readiness/APK gate | `node tests/pages.test.js` | 9 pass |
| PWA manifest, SW, TWA template, secret hygiene | `node tests/pwa.test.js` | 12 pass, **2 skipped** |
| Existing smoke (routes × phone/desktop/dark) | `node tools/smoke.js e2e-out/smoke` | pass |
| Existing e2e (Learn, study, offline, 320-1920 px) | `node tools/e2e.js e2e-out/e2e` | pass |
| Browser e2e (narrow Android viewports 320/360/412, legal pages, PWA offline, account, sync, conflict, checkout disclosure) | `node tests/e2e-app.js e2e-out/app` | 67 pass |

**Totals from suites that count tests: 344 passed, 0 failed, 2 skipped.**
**Skipped (not passed):** *Android TWA build verification* and *APK signature verification* (no Android SDK, JDK or signing key here; no APK was produced).
**Not run at all:** a real Paddle sandbox checkout/webhook/portal (no credentials; Paddle.js cannot load in this sandbox); tests on real Android/iOS devices; the production `pg` driver adapter (package could not be installed here); the Vercel `.mjs` function wrappers (untestable until deployed; they are thin and share the tested handler); screen-reader/axe accessibility audit.
No existing test was weakened or deleted.

## 4. Sandbox/demo only
Paddle integration (mock-tested), all prices (`NOT CONFIGURED`; the browser tests use **fake** prices injected in the test only), email (preview outbox), in-memory store in development.

## 5. Bugs found and fixed during testing (for transparency)
Password-reset token consumed before the new password was validated; older provider event not recomputing access; replayed sync batch conflicting with itself; offline changes not queued; `hidden` buttons still visible because `.btn` overrode `[hidden]` (install button); service-worker cache accidentally including test output (fixed and guarded by a test).

## 6. Setup, local run, testing
See README "Local development". Requirements: Node 20+, `npm install` (needs network), Playwright Chromium for browser suites, PostgreSQL server binaries for the DB suites (otherwise reported SKIPPED).

## 7. Deployment and rollback (do not do until approved)
1. Create production PostgreSQL, roles and backups per `DATABASE-ARCHITECTURE.md`; run `node tools/migrate.js` with the migrator URL.
2. In Vercel project settings set env vars from `.env.example` (`CLI_ENV=production`, `APP_URL=https://<domain>`, `DATABASE_URL`, `DATABASE_SSL=true`). **Leave `LIVE_PAYMENTS_ENABLED=false`.** Without `DATABASE_URL` the API refuses to start in production.
3. For sandbox testing on a preview/staging deployment add the Paddle sandbox variables.
4. Deploy; check `/api/health` returns `{"ok":true,"store":"postgres"}`, `/api/config` shows live OFF, legal pages show DRAFT.
5. **Rollback:** redeploy the previous Vercel deployment (Instant Rollback). The service worker version changes with each build, so devices fall back after reload. Database: migrations are forward-only and additive; to undo a bad migration restore from the pre-migration backup (take one first). Switching payments off needs only `LIVE_PAYMENTS_ENABLED=false` (or removing the live keys); stored subscriptions remain.
6. Known deployment note: on Vercel the whole repository root is served statically, so server source in `lib/` and `api/` is fetchable as plain files. It contains no secrets (all secrets are environment variables), but if you prefer it hidden, move the static site into a `public/` folder in a later change.

## 8. Production blockers and owner actions
1. Eligible Paddle seller account and approval (identity, country, business, tax, payout rail). **Grey payout is unresolved.** (Owner)
2. Production domain + HTTPS, and a decision to deploy. (Owner)
3. Approved prices, currencies and Paddle price ids in `js/data/plans.js`; Paddle products created. (Owner)
4. Fill and legally review every placeholder (`LEGAL-OWNER-REVIEW.md`); record `reviewedBy/On`; set policy versions; add real support email. (Owner/legal adviser)
5. Exact Merchant-of-Record wording from Paddle. (Owner)
6. Run the sandbox script in `PAYMENTS-AND-SUBSCRIPTIONS-REPORT.md` and reconcile payload field names. (Owner + developer)
7. Production PostgreSQL, backups, `npm install`, test the `pg` adapter. (Developer)
8. Verified email sender domain; set `EMAIL_PROVIDER=resend`, `EMAIL_FROM`, `EMAIL_PRODUCTION_ENABLED=true` only then. (Owner)
9. Android package name, signing key (backed up), JDK 17 + Android SDK, Bubblewrap build, `make-release.js`, assetlinks. (Owner)
10. Decide retention periods and refund/grace policies (`DATA-RETENTION-AND-DELETION.md`). (Owner)
11. Build plan enforcement (serve paid content through the API) before charging for paid-only access; until then the product must not promise gated content. (Developer)
12. Real-device PWA/TWA test and an accessibility audit. (Developer/owner)

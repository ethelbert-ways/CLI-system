# PAYMENTS-AND-SUBSCRIPTIONS-REPORT

**Live payments are OFF and cannot turn on by accident.** Nothing was submitted to Paddle, no account was created, and no real credential was used. Everything below was exercised with fake keys and a mocked provider.

## 1. Product model
* Plans: **Free, Casual, Pro, Premium.** Paid plans have monthly and annual intervals. Data lives in `js/data/plans.js` (the only file to edit to change a plan). 18 price records (3 plans × 2 intervals × sandbox/live) are all **`NOT CONFIGURED`**: no price, currency or Paddle price id was invented. No currency (including NGN) is claimed.
* Statuses shown to the learner: `free`, `trialing` (only if Paddle reports it, none is configured), `active`, `past_due`, `paused` (only if Paddle reports it), `canceled`, `expired`, `pending`.
* Entitlement matrix (data-driven, labelled implemented / planned / not available): see the pricing page and `js/data/plans.js`. **Enforcement is OFF** (`catalogue.enforced=false`): every learner currently gets everything, and the pages say so. Account security, accessibility, privacy controls and data export are never plan-gated. No countdowns, fake scarcity, preselected upgrades or hidden renewal; cancellation is in Account > Manage billing.

| Dimension | Free | Casual | Pro | Premium | Status |
|---|---|---|---|---|---|
| Tiers | Tier 1 limited | T1 broad, T2 selected | T1 broad, T2 extensive, T3 selected | all | rules implemented, scopes unconfigured |
| Depth Low/Normal/High | Low, Normal | all | all | all | implemented |
| Worksheets | no | yes | yes | yes | **not available** (none written) |
| Tools (calculator, graphs, formulas, dictionary) | all | all | all | all | implemented |
| Study tools (progress, notes, bookmarks, tasks) | yes | yes | yes | yes | implemented |
| Offline library limits | – | – | – | – | **planned** (whole library cached today) |
| Active-device limit | – | – | – | – | **planned** (devices listed/revocable) |
| Analytics | no | no | no | yes | **not available** |
| Storage limit | – | – | – | – | **not available** |

## 2. Architecture
`lib/billing/service.js` is the only thing the API calls (`status`, `startCheckout`, `portal`). `lib/billing/paddle.js` is the Paddle adapter behind a provider interface (`verifyWebhook`, `normalizeEvent`, `checkoutConfig`, `createPortalSession`, `getSubscription`). `lib/billing/lifecycle.js` works on provider-neutral events. Replacing Paddle means writing another adapter.

* **Secrets:** API key and webhook secret exist only in server env (`lib/config.js`). The browser receives only the public client token. A test scans the front-end files for secret names.
* **Checkout:** server validates plan/interval, takes the **price from the server catalogue** (never the client), requires verified email, requires both acceptances (Terms + Refund, current versions) and records them with timestamp, blocks a second live subscription, then returns Paddle.js settings. The browser shows the disclosure (plan, exact price, currency, interval, renewal, cancellation route, accepted versions, Merchant-of-Record placeholder) and opens Paddle's hosted checkout. **CLI never sees card data.**
* **Success redirect grants nothing.** After checkout the page only polls `/api/billing/status`; the plan changes only after a verified webhook.
* **Webhook** `POST /api/webhooks/paddle`: raw body bytes; `Paddle-Signature: ts=…;h1=…`; HMAC-SHA256 of `ts:body`; timing-safe compare; multiple `h1` accepted; 5-second default tolerance (`PADDLE_WEBHOOK_TOLERANCE_SECONDS`); invalid → 400 and nothing stored. Idempotent by event id; duplicate, delayed and out-of-order delivery handled (newest `occurred_at` wins per record, access is **recomputed from stored facts**, not applied as deltas). Outcomes recorded: `processed, ignored, stale, unlinked, unmapped_price, failed`. Unknown price ids grant nothing.
* **Lifecycle** (subscription.*, transaction.completed/paid/payment_failed/past_due, adjustment.*): activation, renewal, `past_due` (access paused, no grace), scheduled and immediate cancellation (access to period end, then `expired`), plan change by price, approved full refund of the latest transaction and approved chargeback revoke access; partial refunds and unrelated old invoices do not.
* **Portal:** `POST /api/billing/portal` for the signed-in learner's own Paddle customer only; link requested per call and never stored.
* **Reconciliation:** `node tools/reconcile.js` compares stored vs Paddle state, writes `reconcile_discrepancy` audit events, never changes access.
* **Separation:** `PADDLE_ENV` sandbox/live; key-prefix guards refuse sandbox keys in live and live keys in sandbox; tests use fake keys only and never reach live.
* **Live gate** (all required): `PADDLE_ENV=live`, `LIVE_PAYMENTS_ENABLED=true`, matching credentials, all live prices configured, legal readiness (details complete + review recorded). Default is off.

## 3. Verified against official documentation (read during this build)
Signature header format, HMAC over `ts:rawBody`, tolerance, at-least-once/unordered delivery, sandbox vs live API hosts, and `POST /customers/{id}/portal-sessions` behaviour were checked on Paddle's developer pages. **Event payload field names used in test fixtures were built from those docs and have not been compared with a real sandbox delivery.** Particular items to confirm on first sandbox run: location of transaction totals, adjustment `type`/`action` values, scheduled-change fields.
Deliberately **not** implemented: in-app plan change through the Paddle API (`PATCH` subscription). Plan changes happen in the Paddle portal or by cancelling and re-subscribing; marked `planned`.

## 4. Tests (all mocked; exact commands in `BUILD-REPORT.md`)
`tests/billing.test.js` (44), `tests/api.test.js` (17), `tests/plans.test.js` (16), `tests/e2e-app.js` checkout part: signature valid/invalid/missing/stale/tampered, duplicate delivery, permuted event order, delayed events, activation, renewal, past_due, cancel, expire, refund, chargeback, plan change, unmapped price, unlinked customer, live-key-in-sandbox refusal, portal authorization (other users' customers refused), acceptance recording, checkout disclosure, unticked boxes, nothing granted without a webhook.
**NOT run:** a real sandbox checkout, a real webhook from Paddle, the real portal.

## 5. Manual sandbox script (for the owner, once a sandbox account exists)
1. Create a Paddle **sandbox** account; add products and monthly/annual prices; copy the price ids into the `sandbox` records in `js/data/plans.js` with real amounts/currency.
2. Create an API key, a client-side token and a notification destination `https://<your-test-domain>/api/webhooks/paddle` (events: subscription.*, transaction.*, adjustment.*). Put them in server env (see `.env.example`): `PADDLE_ENV=sandbox PADDLE_API_KEY PADDLE_WEBHOOK_SECRET PADDLE_CLIENT_TOKEN`.
3. Sign up in CLI, confirm email, choose a plan, tick both boxes, pay with a Paddle **test card**; watch the plan switch to active only after the webhook.
4. Open Manage billing, cancel; confirm "access until" date; run `node tools/reconcile.js`.
5. Send a refund/adjustment from the sandbox dashboard; confirm access change.
6. Compare real payloads with the fixtures in `tests/ctx.js`; fix any field mismatches before going further.

## 6. Production blockers (owner only)
Eligible Paddle seller account (identity, country, business, tax, payout rail: **Grey is unresolved and not assumed**), domain approval, approved prices and ids, legal pages reviewed (`LEGAL-OWNER-REVIEW.md`), production PostgreSQL, verified email sender domain, explicit approval to deploy and to switch to live. See `PADDLE_DOMAIN_READINESS.md`.

# PADDLE_DOMAIN_READINESS

Statuses: `NOT STARTED`, `IN PROGRESS`, `BLOCKED`, `READY FOR OWNER REVIEW`, `VERIFIED`.
**Nothing is `VERIFIED`.** Verification needs evidence (a Paddle dashboard screen, a live URL, a test log) that only the owner can produce. "Evidence" below names what would count.

Sources checked (official Paddle pages, read during this build): website/domain verification help article, the developer go-live checklist, webhooks/signature documentation, customer-portal and sandbox documentation. Requirements can change: **re-read them on the day you apply.** Where the wording could not be confirmed it is marked "to confirm".

| # | Requirement | Status | What exists in the project | Blocker / owner action | Evidence needed for VERIFIED |
|---|---|---|---|---|---|
| 1 | Live HTTPS domain with valid SSL | BLOCKED | Nothing is deployed. `vercel.json` is ready; Vercel provides TLS on a connected domain. | Choose and connect the production domain; deploy with explicit approval. | Browser screenshot of the live URL with a valid certificate. |
| 2 | Clear CLI product description | READY FOR OWNER REVIEW | Home page, `pricing.html`, `download.html` describe the product. | Owner to approve wording. | Live pages. |
| 3 | Pricing page matching the Paddle catalogue | BLOCKED | `pricing.html` shows `NOT CONFIGURED`; no prices exist. | Owner sets approved prices in `js/data/plans.js`, creates matching Paddle prices, pastes real price IDs. | Pricing page vs Paddle dashboard side by side. |
| 4 | Included features and limitations per plan | READY FOR OWNER REVIEW | Matrix with `implemented / planned / not available` labels on the pricing page. | Owner to confirm plan positioning; enforcement is off. | Live page. |
| 5 | Terms and Conditions | IN PROGRESS | Draft with placeholders (`legal/terms.html`). | Complete and review (`LEGAL-OWNER-REVIEW.md`). | Reviewed final page. |
| 6 | Privacy Policy | IN PROGRESS | Draft. | Same. | Reviewed final page. |
| 7 | Refund / Cancellation Policy | IN PROGRESS | Draft; refund window is a placeholder. | Owner decides refund terms. | Reviewed final page. |
| 8 | Company or sole-proprietor identity in the Terms | BLOCKED | `[LEGAL BUSINESS NAME]` placeholder. | Owner supplies real details. | Terms page showing them. |
| 9 | Reachable support email or contact form | BLOCKED | Support page with `[SUPPORT EMAIL]` placeholder. | Owner supplies a monitored address. | Test message answered. |
| 10 | Checkout disclosures and acceptance | READY FOR OWNER REVIEW | Plan, exact price, currency, interval, renewal, cancel route, versions shown before payment; two unticked boxes; acceptance stored server-side with version + time (tested). Merchant-of-Record wording is a placeholder. | Owner supplies the exact Paddle wording. | Screenshot of the live checkout step. |
| 11 | Accurate product information in the Paddle dashboard | NOT STARTED | Nothing created in Paddle. | Owner creates products/prices **in the sandbox first**. | Dashboard screenshot. |
| 12 | Domain approval | NOT STARTED | Not requested. | Owner submits the domain in Paddle (Paddle's reviewers decide). This project does not submit forms. | Paddle approval notice. |
| 13 | Eligible seller account and payout setup | BLOCKED | Not touched. The earlier "Grey payout destination" idea is **unresolved**: nothing assumes it works and nothing is hard-coded. | The legally eligible account holder verifies identity, country, business acceptance, tax and payout rail directly with Paddle and the payout provider. Nobody may work around age, identity, country or business rules. | Paddle account status screen. |
| 14 | Sandbox tests | IN PROGRESS | Automated tests with a **mocked** provider and fake keys pass. A real Paddle sandbox checkout was **not run** (no credentials). | Create a sandbox account, set sandbox env vars, run the manual sandbox script in `PAYMENTS-AND-SUBSCRIPTIONS-REPORT.md`. | Sandbox transaction + webhook delivery log. |
| 15 | Webhook endpoint and signature verification | READY FOR OWNER REVIEW | `POST /api/webhooks/paddle`, raw-body HMAC verification, timestamp tolerance, idempotency, out-of-order safety, tested with fixtures built from documentation. Field names not yet confirmed against a real sandbox payload. | Register the endpoint in the sandbox, send test events, confirm outcomes in `webhook_events`. | Paddle "successful delivery" log + matching rows. |
| 16 | Customer portal and cancellation workflow | READY FOR OWNER REVIEW | `POST /api/billing/portal` generates a link server-side per request (authorization tested, never stored). Real portal not exercised. | Test in sandbox. | Screenshots of the portal and a cancel. |
| 17 | Tax, refund, chargeback and support responsibilities | NOT STARTED | Software handles refund/chargeback events; the policy on who does what is a placeholder. | Owner confirms against the current Paddle contract; fills `taxStatement`. | Reviewed pages. |

## Go-live gate in code
Live payments need **all** of: `PADDLE_ENV=live`, `LIVE_PAYMENTS_ENABLED=true`, matching live credentials (sandbox keys are refused in live and vice-versa), every live price configured, **and** `business.readiness().ready` (legal details complete and reviewed). Otherwise the API reports billing `blocked` and checkout is refused. This is covered by `tests/api.test.js` and `tests/billing.test.js`.

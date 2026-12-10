# LEGAL-OWNER-REVIEW

**Status of every public policy page: DRAFT.** The pages were drafted in plain language from what CLI actually does. They are **not legal advice** and nothing here guarantees approval by Paddle or any other provider. A legally responsible adult (the business owner) or a qualified legal adviser must review and complete them before they are treated as final.

How the draft gate works: `js/data/business.js` holds every owner-supplied fact. While any required field still holds a `[PLACEHOLDER]`, or `reviewedBy`/`reviewedOn` is empty, or a policy version still says `0.1-draft`, every legal page shows a DRAFT banner, is `noindex`, and `node tools/build-pages.js` keeps the placeholders visible. Fill the fields, record the review, set versions (for example `1.0`), then run `node tools/build-pages.js && node tools/build-sw.js`. Tests: `node tests/pages.test.js`.

## 1. Placeholders the owner must supply (in `js/data/business.js`)

| Field | Placeholder now | Used on | Notes for the owner |
|---|---|---|---|
| `legalName` | `[LEGAL BUSINESS NAME]` | Terms, Privacy, Refunds, Support, App terms | Real legal name of the person or company that sells CLI. Paddle expects the company or sole-proprietor brand identity in the Terms. |
| `tradingName` | `[TRADING NAME OR SOLE PROPRIETOR BRAND]` | Terms | Only if different from the legal name. |
| `entityType` | `[BUSINESS TYPE: sole proprietor or company]` | Terms | Must match what is registered with Paddle. |
| `address` | `[BUSINESS ADDRESS]` | Terms, Privacy, Support | Do not publish a home address unless intended. Confirm what Paddle requires. |
| `supportEmail` | `[SUPPORT EMAIL]` | Support, Terms, Privacy, Refunds | Must be a mailbox that is actually monitored (Paddle go-live checklist asks for a public contact method). |
| `supportResponseTime` | `[SUPPORT RESPONSE TIME]` | Support | Only promise a time you can keep. |
| `governingJurisdiction` | `[GOVERNING JURISDICTION]` | Terms | Legal choice. |
| `disputeClause` | `[DISPUTE RESOLUTION CLAUSE]` | Terms | Legal choice. |
| `liabilityClause` | `[LIABILITY LIMITATION CLAUSE: ...]` | Terms | Needs a qualified adviser. |
| `appWarrantyClause` | `[APP WARRANTY AND LIABILITY CLAUSE]` | App terms | Needs a qualified adviser. |
| `statutoryRightsStatement` | `[STATUTORY CONSUMER RIGHTS STATEMENT]` | Terms, Refunds | Depends on the countries you sell to. |
| `effectiveDate` | `[EFFECTIVE DATE]` | all | Date the reviewed version takes effect. |
| `minimumAge` | `[MINIMUM AGE FOR ACCOUNTS]` | Terms, Privacy | Legal and policy choice. CLI never asks for a date of birth today. Do not set an age that bypasses the rules of any provider or country. |
| `childrenStatement` | `[CHILDREN'S DATA STATEMENT]` | Privacy | Learners may be school-age. Needs a legal view for each target country. |
| `refundWindow` | `[REFUND WINDOW AND CONDITIONS]` | Refunds, Terms, checkout | The server **records acceptance** of the refund policy version but does not invent a window. |
| `renewalNoticeStatement` | `[PRICE CHANGE NOTICE PERIOD]` | Terms, Refunds | |
| `taxStatement` | `[TAX TREATMENT STATEMENT: confirm against current Paddle seller terms]` | Terms, Pricing | Do not state who handles tax until the current Paddle contract confirms it. |
| `paymentProviderDisclosure` | `[PADDLE MERCHANT OF RECORD DISCLOSURE: ...]` | Terms, checkout summary, Pricing | **Use the exact wording from Paddle's current seller guidance.** It was not improvised. It is shown at checkout; until filled it shows the placeholder. |
| `dataRetentionPeriod` | `[DATA RETENTION PERIOD]` | Privacy | See `DATA-RETENTION-AND-DELETION.md` for what the software actually does. Owner decides periods (especially billing records). |
| `rightsStatement` | `[STATEMENT OF RIGHTS UNDER THE APPLICABLE DATA PROTECTION LAW]` | Privacy | Depends on where learners live. |
| `transferStatement` | `[INTERNATIONAL DATA TRANSFER STATEMENT]` | Privacy | Depends on where hosting/database/email providers run. |
| `hostingProvider` | `[HOSTING AND DATABASE PROVIDERS AND REGIONS]` | Privacy | Fill in after choosing the production host and PostgreSQL provider. |
| `emailProvider` | `[TRANSACTIONAL EMAIL PROVIDER, or "none"]` | Privacy | |
| `productionDomain` | `[PRODUCTION DOMAIN]` | Download page, Terms | The domain Paddle will review. |
| `androidPackageName` | `[ANDROID PACKAGE NAME]` | App terms, assetlinks | Reverse-domain id the owner controls. |
| `reviewedBy`, `reviewedOn` | `null` | gate | Record who reviewed and when. Never fill without a real review. |
| `versions.*` | `0.1-draft` | acceptance records | Each accepted version is stored with a timestamp. Changing a version asks learners to re-accept at checkout. |

## 2. Statements that describe real software behaviour and need the owner's confirmation

These are true of the current code; the owner must confirm they are also the policy they want.

1. **Refund on full refund:** access ends when Paddle reports an approved full refund of the latest transaction, or an approved chargeback (`catalogue.policy.revokeOnFullRefund/revokeOnChargeback = true`). Partial refunds do not end access. This is an assumption; change it in `js/data/plans.js` if the policy differs.
2. **No grace period:** `graceDays` is `null`. A `past_due` subscription does not keep paid access. The owner has not approved a grace period.
3. **Cancellation:** the learner cancels in Paddle's hosted portal (Account > Manage billing). Access continues to the end of the paid period (the page says so).
4. **Deleting an account does not cancel a subscription.** The deletion form says this and requires the learner to acknowledge it. Decide whether the owner will cancel on request.
5. **Downloaded lessons are never auto-deleted when access changes;** they become locked and the learner is told (`policy.offlineRetention`). Owner to confirm.
6. **Plan limits are not enforced yet** (`catalogue.enforced = false`): every learner currently reaches all content while limits are finalised. Pricing/Terms pages say so. Do not describe paid-only access as active until enforcement is built and approved. Static lesson files can be fetched by anyone who knows the file names; real enforcement needs content served through the API.
7. **Local storage and cookies:** one HttpOnly session cookie (only when signed in) plus local storage for progress and settings. No advertising or analytics trackers exist in the code. The Cookies page lists exactly this.
8. **Email:** account and billing messages are transactional. Marketing email is off by default and needs an explicit tick in Account settings.
9. **Plans listed as `planned` or `not_available`** (worksheets, offline pack limits, device limits, analytics, storage limits) must not be advertised as included until they are built. The pricing table labels each one.
10. **Prices and currencies:** none are set. No currency (including NGN) is promised. Pages show `NOT CONFIGURED`.

## 3. Items only a qualified adviser can settle

Liability limits, dispute resolution, governing law, consumer-rights wording per country, data-protection roles and legal bases, children's data rules, international transfers, tax statements, and the exact Merchant of Record wording. The drafts deliberately leave these as placeholders.

## 4. Review sign-off record (fill in; do not pre-fill)

| Page | Reviewer | Date | Version approved | Notes |
|---|---|---|---|---|
| Terms | | | | |
| Privacy | | | | |
| Refund and Cancellation | | | | |
| Acceptable Use | | | | |
| Educational Disclaimer | | | | |
| Cookie / Local Storage Notice | | | | |
| App Terms | | | | |
| Support / Contact | | | | |
| Pricing and Plans | | | | |

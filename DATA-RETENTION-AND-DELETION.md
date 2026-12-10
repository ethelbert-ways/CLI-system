# DATA-RETENTION-AND-DELETION

**The retention periods below are NOT decided.** The software does what is described; the owner must choose the numbers and put them in the Privacy Policy (`dataRetentionPeriod`). Nothing here is a legal promise.

## What is kept, and what the software does today

| Data | Where | While account exists | When the learner deletes the account | Automatic expiry in code |
|---|---|---|---|---|
| Email, password hash | `users` | kept | **deleted** | none |
| Devices, sessions | `devices`, `sessions` | kept; learner can sign a device out | **deleted** | sessions expire after `SESSION_DAYS` (default 30) |
| Verification / reset tokens | `auth_tokens` | single-use, expire (24 h / 1 h) | **deleted** | yes, per token |
| Progress, notes, bookmarks, tasks | `sync_items`, `sync_conflicts` | kept | **deleted** | none |
| Current plan | `entitlements` | kept | **deleted** | n/a |
| Consent records | `consents` | kept | **kept without the account link**, only a hashed reference remains, as proof of what was accepted | owner to decide |
| Billing: customers, subscriptions, transactions, refunds | provider tables | kept | **kept with the account link removed** (financial/tax record rules may require keeping them) | owner to decide |
| Webhook event log | `webhook_events` | kept | kept (contains provider ids, no card data) | owner to decide |
| Audit events | `audit_events` | kept | account link removed | owner to decide |
| Rate-limit counters | `rate_limits` | short-lived | n/a | windows expire |
| Local device data | localStorage / IndexedDB / cache | on the device | **not removed by deleting the account**; the learner removes it with "Sign out and remove study data" or Clear in My study | n/a |

**Not stored anywhere:** card numbers or CVCs, plaintext passwords, raw session tokens, Paddle or email API keys.

## Learner rights implemented
* **Export:** Account > "Export all my data" (`GET /api/account/export`): account, devices, consents, subscription records, synced items. Never includes the password hash. Never paywalled.
* **Deletion:** Account > "Delete my account" (`POST /api/account/delete`): needs password, typing `DELETE`, and an acknowledgement that **deleting the account does not cancel a subscription**. Cancel in Manage billing first. Rate limited.
* **Correction:** change password and email-confirmation from Account; notes etc. are editable by the learner.
* **Consent withdrawal:** marketing email checkbox (off by default).
* Each of these also works offline-first data on the device (My study > Your data).

## Owner decisions needed
1. How long to keep billing/financial records after deletion (often set by tax/accounting law in the seller's country).
2. How long to keep audit and webhook logs.
3. How long to keep database backups (they will still contain deleted accounts until they age out).
4. Inactive-account policy (none exists in code; do not claim one).
5. Whether to cancel a subscription on the learner's behalf when an account is deleted (today the learner must).
6. A process and time limit for handling deletion/export requests that come by email.

## Backups and deletion
Deleted data remains in backups until they expire. State the backup retention in the Privacy Policy. If a backup is restored, re-apply deletions made since (keep a log of deleted user ids, not their data).

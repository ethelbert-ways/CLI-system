# CLI: Cognitive Learning Interface

A fully offline, dependency-free science learning site. Plain HTML, CSS and JavaScript. No build step, no AI service, no external requests.

## Deploy on Vercel
1. Put this folder in a Git repository (or drag it into the Vercel dashboard).
2. Framework preset: **Other**. Build command: none. Output directory: the folder root.
3. Deploy. `vercel.json` and `.vercelignore` are already set up.

You can also open `index.html` directly from disk and everything works.

## Replace the logo and favicon
Replace `favicon.png` (a square PNG, 512 x 512 is ideal) with your own image, keeping the same file name. The header logo and the browser tab icon both use it.

## Update the dictionary after deployment
Edit `data/vocab-updates.json` and redeploy (or push to Git). Add entries to the `words` list:
```json
{ "version": 2, "words": [
  { "w": "Term", "pron": "TUR-m", "pos": "noun", "subj": "physics",
    "def": "Precise definition.", "simple": "Plain-words version.", "ex": "Example sentence." }
] }
```
`subj` is one of: physics, chemistry, biology, math, earth, computing. Visitors get new words the next time they open the site. Visitors can also add personal words that stay in their own browser.

## Adding lessons, formulas and constants
Content lives in `js/data/`. The author guide is in `tools/CONTENT_SPEC.md`. Run `node tools/validate.js js/data/*.js` to check any changes.

## Learn section and knowledge map

The site now opens on **Learn**: Tier 1 (High School), Tier 2 (College), Tier 3 (Advanced) with sectors, divisions, courses, topics and worksheets taken from the owner's master map. Topics without a written lesson are clearly marked *Planned*. See `tools/docs/LEARN-ARCHITECTURE.md`.

After changing any site file run `node tools/build-sw.js` so the offline cache updates, and `node tools/content-report.js` to check the knowledge graph.

## Accounts, sync, subscriptions, legal pages and the mobile app (add-on)

Everything above still works **without an account or a server**: the learning site is static and offline-first. The add-on adds an optional account (sync between devices), subscription plans (Paddle, **sandbox only, live payments OFF**), public legal/trust pages (**DRAFT with placeholders**) and a PWA/Android route. Read first: `BUILD-REPORT.md` (what exists, what was tested, what is blocked).

| Document | What it covers |
|---|---|
| `BUILD-REPORT.md` | audit, what was built, tests with exact commands, setup/run/deploy/rollback |
| `PAYMENTS-AND-SUBSCRIPTIONS-REPORT.md` | plans, entitlement matrix, Paddle sandbox design, webhook/lifecycle, owner steps |
| `PADDLE_DOMAIN_READINESS.md` | go-live checklist with honest statuses |
| `LEGAL-OWNER-REVIEW.md` | every placeholder and statement the owner must confirm |
| `DATABASE-ARCHITECTURE.md`, `DATA-RETENTION-AND-DELETION.md` | PostgreSQL, sync, backups, retention, deletion |
| `MOBILE-RELEASE-GUIDE.md`, `FEATURE-PARITY-REPORT.md` | PWA, signed Android APK steps, parity matrix |

### Local development
```bash
npm install                 # installs `pg` (production DB driver) and Playwright (browser tests)
cp .env.example .env        # optional: everything defaults to safe values (in-memory store, payments off, email preview)
node tools/dev-server.js    # http://localhost:3000  static site + the same API code that runs on Vercel
```
With no `DATABASE_URL` the server uses an in-memory store (data vanishes on restart). Verification and reset emails are written to an in-memory preview outbox (`GET /api/dev/outbox`, development only). With a local PostgreSQL: `DATABASE_URL=postgres://... node tools/migrate.js && DATABASE_URL=... node tools/dev-server.js`.

### Tests
```bash
node tools/test-all.js          # everything, honest table (needs Playwright + Chromium; PostgreSQL binaries for the DB suites)
node tools/test-all.js --quick  # everything except the browser suites
```
Single suites: `node tests/<name>.test.js`, `node tests/e2e-app.js`, `node tools/smoke.js out`, `node tools/e2e.js out`.

### After changing site files
`node tools/build-pages.js && node tools/build-sw.js` (regenerates the legal/pricing/download pages and the service worker's file list and version).

### Deploying and rolling back
See `BUILD-REPORT.md` section "Deployment and rollback". Do **not** deploy or enable live payments before the blockers in `PADDLE_DOMAIN_READINESS.md` are cleared.

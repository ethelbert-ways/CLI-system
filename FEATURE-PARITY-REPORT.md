# FEATURE-PARITY-REPORT

One product, one codebase: the desktop site, the mobile site, the installed PWA and the Android TWA all load the **same** `index.html`, router, learning engine, entitlement service, API and database. Parity is therefore true **by construction** for anything that is plain web code. This report says what was actually **tested**, what holds **by design only**, and what was **not tested**.

Legend: **T** = automated test in this repo passed · **D** = same code by design, not separately tested on that target · **N** = not tested (cannot be, in this environment) · **—** = not available on any target, with reason.

Targets: **Desktop web** (Chromium, 1280+ px) · **Mobile browser** (Chromium with touch + 320/360/390/412 px viewports; real phones not available) · **Installed PWA** (manifest + service worker + offline tested; the install prompt itself needs a real browser UI) · **Android TWA** (**not built**, so nothing is tested).

| Feature | Desktop web | Mobile browser | Installed PWA | Android TWA | Notes / fallback |
|---|---|---|---|---|---|
| Sign-in / account access | T | T (360 px) | D | N | `tests/e2e-app.js` signs up, verifies email, signs in on a second browser. |
| Tier/sector/course/topic browsing | T | T | T (offline) | N | `tools/e2e.js`, `tools/smoke.js`. |
| Search | T | T | D | N | Local index; works offline. |
| All existing tools (calculator, logic, solver, graph, dictionary, formulas) | T | T | D | N | Smoke test loads every tool route at phone/desktop/dark. |
| Low/Normal/High explanation levels | T | T | D | N | `tools/e2e.js`. |
| Diagrams and formulas | T | T | D | N | Rendered client-side. |
| Worksheets / exercises and marking | — | — | — | — | **No worksheet has been written yet**, so there is nothing to mark. Titles only. |
| Notes / bookmarks / progress | T | T | D | N | Local first; sync tested between two browsers. |
| Revision list / tasks | T | T | D | N | Tasks have due dates and appear when due. |
| Reminders / notifications | — | — | — | — | **Not built.** CLI sends no push notifications. Tasks show when due inside the app only. |
| Offline downloaded lessons | T | D | T (offline reload of app + Learn map) | N | Whole library is cached; per-pack limits are planned, not built. |
| Local exercise marking | — | — | — | — | Depends on worksheets (none yet). |
| Sync when online (incl. offline queue, conflict choice) | T | T (360 px) | D | N | Two real browsers, offline edit, conflict resolution. |
| Subscription and entitlement display | T | T | D | N | Plan card, status text, built/planned labels. Limits not enforced yet. |
| Paddle checkout / customer portal | **sandbox UI only (mock)** | same | D | N | Disclosure, acceptance and server-side consent tested. **Paddle's payment window and portal were not opened** (no sandbox credentials; Paddle.js blocked here). Hosted by Paddle, so the same on every target. TWA caveat: payment pages must be allowed to open in the app/Custom Tab; test on a device. |
| Policy / legal pages | T | T (320/360/412 px, no horizontal scroll) | T (cached offline) | N | Public, no sign-in. Still DRAFT with placeholders. |
| Accessibility basics | partial | partial | D | N | Skip link, labels, focus outlines, 44 px touch targets, `aria-live` sync/status text, reduced-motion respected by existing CSS. **No audit with a screen reader or axe was run**; do not claim WCAG conformance. |
| Responsive navigation | T | T | D | N | Bottom tab bar on phones, top nav on desktop. |
| Install button / instructions | T (hidden unless the browser offers install) | T | n/a | n/a | `/download`. |
| Update handling | D | D | T (static check; update bar code present) | D | Real update flow needs two deployed versions. |

## Known differences and fallbacks
* **iOS:** PWA only (Add to Home Screen). Safari may evict offline storage for rarely used sites; the learner's data is safe in the account once synced.
* **TWA:** if Digital Asset Links are not valid, the app shows a browser bar (Custom Tab). Fallback is the PWA/website. Some Android WebView/browser combinations differ; do not assume identical behaviour until tested on devices (checklist in `MOBILE-RELEASE-GUIDE.md`).
* **Offline sign-in** is not possible (needs the server); already signed-in devices keep working and sync later.
* **Full parity is not claimed.** What is proven is the shared code on desktop and mobile-viewport Chromium. Real-phone, installed-PWA and TWA behaviour remain to be verified by the owner.

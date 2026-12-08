# CLI — Phase 0 Audit (repository + knowledge graph)

Date: 2026-12-08. Nothing in the site's learning code was changed for this audit. The only addition is `tools/taxonomy-audit.js` (a read-only parser) and this report.

## 1. Repository audit

**Stack.** Plain HTML/CSS/JS, classic `<script>` tags, no build step, no dependencies, no backend. About 580 KB, roughly 50 files. Deploys to Vercel as static files (`vercel.json`: clean URLs, no-sniff and referrer headers, revalidate `/data/*`).

**Architecture.** Global `CLI` namespace and hash router. Views are `CLI.views.<name> = {mount, unmount}`. Content is plain data files in `js/data/` registered via `CLI.addTopics / addVocab / addFormulas / addConstants / addElements / addBranches`. Own math engine, own LaTeX-subset renderer, own SVG diagram generator.

**Existing and working (tested at 320–1920 px, light/dark, no console errors):**

| Feature | State |
|---|---|
| Science library | 26 lessons across 6 subjects, 4 levels (hs/college/advanced/phd), one explanation per lesson |
| Arithmetic & Logic Unit | scientific calculator, truth tables, K-maps, base/bitwise tools, equation solver |
| Graphics System | plotting, pan/zoom/trace, calculator handoff |
| Vocabulary | 134 terms, optional `data/vocab-updates.json` |
| Equations & Formulas | 158 formulas, 39 constants, 118 elements, 6 subject maps |

**Not present** (searched the code; localStorage is the only persistence, via `CLI.store`):
- No service worker, no IndexedDB, no installable offline package system (a `site.webmanifest` exists, nothing more).
- No accounts, sessions, plans/entitlements, payments, email or sync.
- No Low/Normal/High explanation levels. Lessons have one explanation each.
- No worksheets or exercise engine, no answer keys. Lessons have a short self-check only.
- No notes, bookmarks, revision lists, reminders or task manager; only a per-lesson "learned" flag and calculator history.
- No tier → sector → division → course → topic navigation. Navigation is by subject.
- No content status model (planned / draft / verified...), no review metadata.
- No library-wide search (vocabulary has its own search).
- Tests are scripts, not a test suite: `validate.js` (content), `test-math.js`, `smoke.js` (layout/console). No unit/integration/e2e/accessibility/offline suites.

**Deployment.** I could not open `cliedu.vercel.app` from here (not reachable in this session), so I have not confirmed that it is the same build as this folder.

## 2. Knowledge-graph audit

Parsed by keyword (not indentation) with `node tools/taxonomy-audit.js <outline.txt>`. Counts were re-checked independently with grep and match.

| | Tier 1 | Tier 2 | Tier 3 | **Total** | Stated in file |
|---|---|---|---|---|---|
| Sectors | 7 | 10 | 8 | **25** | 25 ✔ |
| Divisions | 17 | 35 | 15 | **67** | "90+" ✘ |
| Courses | 26 | 42 | 15 | **83** | "180+" ✘ |
| Topics | 108 | 168 | 60 | **336** | not stated |
| Worksheets | 52 | 84 | 30 | **166** | not stated |

**Discrepancies (not fixed, awaiting your decision):**
1. Divisions are 67, not 90+. Courses are 83, not 180+. Either the claim is wrong or branches are missing. I will not invent any.
2. Every course has exactly 2 worksheets (83 × 2 = 166). Most courses have exactly 4 topics. Sectors 3.5, 3.6 and 3.8 have one division and one course each.

**Formatting problems in the source file (the hierarchy itself parsed cleanly: no duplicate codes, no gaps in sector numbering, no orphan nodes):**
- Line 3 `text` and line 128 `Use code with caution.` are copy-paste debris from a chat. Line 128 sits in the middle of course 2.1.1.
- Lines 1–2 and the closing "How Cross-Disciplinary Overlaps Work" section are commentary, not taxonomy.
- Division 2.5.3 (line 227) and Sector 3.8 (lines 381–385) are mis-indented. The parser is unaffected.
- Topic "Bioethics & Business Ethics [Cross-Links]" (2.8.1) has a bracket tag attached to a single topic, unlike all other tags, which are on courses.
- 12 bracket tags (e.g. `[Cross-Link: Accounting]`, `[Physics: Applied Track]`) are kept verbatim as cross-link metadata, not as part of the name.
- Several topic entries are compound (e.g. "Penetration Testing & Vulnerability Assessment", "Rankine, Brayton & Otto Power Cycles"). I would keep each entry as one topic exactly as written.

**Existing 26 lessons against the map (my proposed matching, for your confirmation):**

| Matches a listed topic (19) | Partial (1) | No home in the map (6) |
|---|---|---|
| newtons-laws → 1.2.3; electric-circuits → 1.2.3 (Ohm's Law); special-relativity → 2.1.2; quantum-mechanics-basics → 2.1.2 (Schrödinger / wave-particle); dark-matter-dark-energy → 3.4.2; atoms-periodic-table → 1.2.2; acids-bases-ph → 1.2.2; organic-reaction-mechanisms → 2.1.3; cells-and-organelles → 1.2.1; dna-protein-synthesis → 1.2.1; crispr-gene-editing → 3.2.1; quadratics-parabolas → 1.1.1; plate-tectonics → 1.2.4; earths-interior-seismology → 2.1.4; climate-tipping-points → 3.3.1; greenhouse-effect-climate → 3.3.1 (nearest); binary-logic-gates → 1.5.1; algorithms-big-o → 2.3.1; neural-networks-basics → 2.3.2 | derivatives-calculus (nearest: 1.1.3 Limits, 2.1.1 Partial Derivatives) | chemical-equilibrium, battery-materials-frontier, origin-of-life, eigenvalues-eigenvectors, primes-riemann-hypothesis, p-vs-np |

So about 20 of 336 topics (≈6%) have a lesson today, none of the 166 worksheets are authored, and none of the lessons has been through human review. The six unmatched lessons are not in your map, so I would keep them as clearly marked "unlisted extras" rather than silently adding branches.

## 3. Recommended architecture

Keep the existing static front end as the learning engine, because it already works offline and has no runtime AI. Grow it in this order:

1. **Taxonomy as data.** One `taxonomy.json` generated from your file, with a stable ID for every node (proposal: code + name slug, e.g. `1.1.1/linear-algebra-foundations/real-number-systems`) and `status: planned` everywhere until content exists. Your original wording stays untouched.
2. **UI by tier → sector → division → course → topic**, defaulting to Tier 1, with a visible badge that separates "listed" from "has a finished lesson".
3. **Content files per topic** (Git-managed), with the three explanation levels, status and review metadata, and a validator extended for the checks in section 4 of your prompt.
4. **Local-first learner data**: IndexedDB for progress, notes, bookmarks, revision and reminders; service worker and downloadable course packages for offline use.
5. **Backend only for what truly needs one** (accounts, entitlements, sync, Paddle webhooks, email): a small modular monolith on Vercel serverless functions with a hosted Postgres database. The learning content never depends on it.

Cross-links: reference a topic once and add contextual links, so progress is stored per topic ID and is never duplicated.

## 4. Implementation plan (your phases, with what is new)

| Phase | Work | Risk |
|---|---|---|
| 1 | Taxonomy JSON, IDs, schemas, entitlement config (no prices), offline/sync design doc | Low |
| 2 | Tier navigation, topic template with Low/Normal/High, search, map the existing 20 lessons | Medium: existing lessons need to be split into levels honestly |
| 3 | Exercise engine, 166 worksheet entries as `planned`, notes/bookmarks/progress/reminders | Medium |
| 4 | PWA, packages, sync queue | High: conflict handling |
| 5–6 | Identity, entitlements, Paddle sandbox, email | High: security, and provider eligibility outside our control |
| 7–8 | Content population and review, release checks | Largest effort: about 316 topics have no lesson and need real authoring and human review |

**Content reality check.** Writing 336 topics × 3 levels plus 166 worksheets with answer keys, accurately and at medical/legal/engineering depth, is a long authoring and review programme, not a build step. The platform can be built first; the library will be honestly shown as mostly "planned" until it is written and reviewed.

## 5. Blocking questions

1. **Divisions and courses.** The file says "90+ divisions, 180+ courses" but contains 67 and 83. Keep exactly what is in the file, or will you supply the missing branches?
2. **Source-file clean-up.** May I strip the chat debris (lines 3 and 128, the commentary) when importing, keeping every taxonomy name exactly as written?
3. **Existing site.** Is `cliedu.vercel.app` this build, and is there a Git repository, or should I keep working in this folder?
4. **Scope change.** Your first brief was a no-backend, offline-only site. This prompt adds accounts, plans and payments. Should Phases 1–4 (no backend) go first and accounts/payments wait until the content system is solid?
5. **Six unmatched lessons.** Keep them as marked "unlisted extras", or hide them until you place them in the map?

**Not blocking now, but flagged:** whether Paddle can pay out to a Grey personal account must be confirmed in writing by Paddle and Grey. Everything will be built in sandbox mode only, and I have not checked either provider's current terms yet.

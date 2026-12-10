#!/usr/bin/env node
/* Runs EVERY check in one go and prints an honest table. Exit code 1 if anything failed. SKIPPED is reported as skipped, never as passed.
   Usage: node tools/test-all.js [--quick]     (--quick leaves out the browser suites)
   Browser suites need Playwright + Chromium. The PostgreSQL integration suite needs local PostgreSQL server binaries (else it reports SKIPPED). */
'use strict';
const cp = require('node:child_process'), path = require('node:path'), fs = require('node:fs');
const root = path.join(__dirname, '..'), quick = process.argv.includes('--quick'), out = path.join(root, 'e2e-out'); fs.mkdirSync(out, { recursive: true });
const dataFiles = fs.readdirSync(path.join(root, 'js/data')).filter((f) => f.endsWith('.js')).sort().map((f) => 'js/data/' + f);
const suites = [
  ['Existing: content validation', ['node', 'tools/validate.js', ...dataFiles], 'exit'],
  ['Existing: maths engine', ['node', 'tools/test-math.js'], 'exit'],
  ['Existing: content report', ['node', 'tools/content-report.js'], 'exit'],
  ['Build: legal/trust pages up to date', ['node', 'tools/build-pages.js', '--check'], 'exit'],
  ['Build: service worker up to date', ['node', 'tools/build-sw.js', '--check'], 'exit'],
  ['Syntax: server + client scripts', null, 'syntax'],
  ['Plans and entitlement matrix', ['node', 'tests/plans.test.js'], 'count'],
  ['Stores + migrations (memory + disposable PostgreSQL)', ['node', 'tests/store.test.js'], 'count'],
  ['PostgreSQL integration (real server)', ['node', 'tests/pg-integration.test.js'], 'count'],
  ['API + auth + security', ['node', 'tests/api.test.js'], 'count'],
  ['Billing: Paddle adapter, webhooks, lifecycle, portal', ['node', 'tests/billing.test.js'], 'count'],
  ['Sync + conflicts (server)', ['node', 'tests/sync.test.js'], 'count'],
  ['Sync engine (client, offline recovery)', ['node', 'tests/client-sync.test.js'], 'count'],
  ['Email templates + preview mode', ['node', 'tests/email.test.js'], 'count'],
  ['Legal pages + readiness gate + APK gate', ['node', 'tests/pages.test.js'], 'count'],
  ['PWA, service worker, TWA template, secret hygiene', ['node', 'tests/pwa.test.js'], 'count']
];
if (!quick) suites.push(
  ['Existing: smoke (all routes, phone/desktop/dark)', ['node', 'tools/smoke.js', path.join(out, 'smoke')], 'exit'],
  ['Existing: e2e (Learn, study, offline)', ['node', 'tools/e2e.js', path.join(out, 'e2e')], 'exit'],
  ['Browser e2e: pages, PWA offline, account, sync, checkout disclosure', ['node', 'tests/e2e-app.js', path.join(out, 'app')], 'count']);

function syntax() {
  const files = []; (function walk(d) { fs.readdirSync(path.join(root, d), { withFileTypes: true }).forEach((e) => { const r = path.posix.join(d, e.name); if (e.isDirectory()) { if (!['node_modules', '.git', 'e2e-out', 'docs'].includes(e.name)) walk(r); } else if (/\.(js|mjs)$/.test(e.name) && r !== 'sw.js') files.push(r); }); })('.');
  const bad = files.filter((f) => cp.spawnSync('node', ['--check', f], { cwd: root }).status !== 0); return { status: bad.length ? 1 : 0, text: files.length + ' files checked' + (bad.length ? '; FAILED: ' + bad.join(', ') : ''), counts: { pass: files.length - bad.length, fail: bad.length, skip: 0 } };
}
const rows = []; let anyFail = false;
for (const [name, cmd, mode] of suites) {
  const t0 = Date.now(); let r, counts = null, text = '';
  if (mode === 'syntax') { r = syntax(); counts = r.counts; text = r.text; }
  else { const p = cp.spawnSync(cmd[0], cmd.slice(1), { cwd: root, encoding: 'utf8', timeout: 900000, maxBuffer: 64 * 1024 * 1024 }); r = { status: p.status }; text = (p.stdout || '') + (p.stderr || '');
    const m = [...text.matchAll(/(\d+) passed, (\d+) failed, (\d+) skipped/g)]; if (m.length) { const l = m[m.length - 1]; counts = { pass: +l[1], fail: +l[2], skip: +l[3] }; }
    if (p.status !== 0) { console.log('\n===== OUTPUT: ' + name + ' =====\n' + text.split('\n').filter((l) => /FAIL|Error|error|✗|OUT OF DATE/.test(l)).slice(0, 25).join('\n')); } }
  const failed = r.status !== 0 || (counts && counts.fail > 0); if (failed) anyFail = true;
  rows.push({ name, ok: !failed, counts, secs: ((Date.now() - t0) / 1000).toFixed(1), cmd: cmd ? cmd.join(' ').replace(dataFiles.join(' '), 'js/data/*.js').replace(out, 'e2e-out') : 'node --check on every .js/.mjs file' });
}
console.log('\n' + 'RESULT'.padEnd(8) + 'SUITE'.padEnd(66) + 'PASSED FAILED SKIPPED  TIME');
for (const r of rows) console.log((r.ok ? 'PASS' : 'FAIL').padEnd(8) + r.name.padEnd(66) + (r.counts ? String(r.counts.pass).padStart(6) + String(r.counts.fail).padStart(7) + String(r.counts.skip).padStart(8) : '  (exit code only)').padEnd(21) + r.secs + 's');
const tot = rows.reduce((a, r) => { if (r.counts) { a.p += r.counts.pass; a.f += r.counts.fail; a.s += r.counts.skip; } return a; }, { p: 0, f: 0, s: 0 });
console.log('\nTotals from suites that count tests: ' + tot.p + ' passed, ' + tot.f + ' failed, ' + tot.s + ' skipped. ' + (anyFail ? 'SOME CHECKS FAILED.' : 'All checks passed.') + (quick ? ' (--quick: browser suites NOT run)' : ''));
fs.writeFileSync(path.join(out, 'test-report.json'), JSON.stringify({ at: new Date().toISOString(), quick, rows, totals: tot }, null, 1));
process.exit(anyFail ? 1 : 0);

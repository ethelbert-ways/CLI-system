#!/usr/bin/env node
/*
 * Taxonomy audit for the CLI master knowledge graph.
 * Usage: node tools/taxonomy-audit.js <outline.txt> [--json out.json]
 *
 * Parses by KEYWORD (TIER / SECTOR / DIVISION / COURSE / TOPICS / WORKSHEETS), not by
 * indentation, so mis-indented lines in the source do not change the counts.
 * It never rewrites the source. It only reports what it finds.
 */
const fs = require('fs');
const file = process.argv[2];
if (!file) { console.error('usage: node tools/taxonomy-audit.js <outline.txt> [--json out.json]'); process.exit(1); }
const jsonOut = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : null;

const raw = fs.readFileSync(file, 'utf8').split(/\r?\n/);
const strip = s => s.replace(/^[\s│├└─]+/, '').trim();

const tiers = [], issues = [];
let tier = null, sector = null, division = null, course = null;
const stray = [];

raw.forEach((line, i) => {
  const n = i + 1, t = strip(line);
  if (!t) return;
  let m;
  if ((m = t.match(/^TIER (\d):\s*(.+)$/))) {
    tier = { code: m[1], name: m[2], sectors: [], line: n }; tiers.push(tier); sector = division = course = null; return;
  }
  if ((m = t.match(/^SECTOR (\d+\.\d+):\s*(.+)$/))) {
    sector = { code: m[1], name: m[2], divisions: [], line: n }; tier.sectors.push(sector); division = course = null; return;
  }
  if ((m = t.match(/^DIVISION (\d+\.\d+\.\d+):\s*(.+)$/))) {
    division = { code: m[1], name: m[2], courses: [], line: n }; sector.divisions.push(division); course = null; return;
  }
  if ((m = t.match(/^COURSE:\s*(.+)$/))) {
    course = { name: m[1], topics: [], worksheets: [], line: n }; division.courses.push(course); return;
  }
  if ((m = t.match(/^TOPICS:\s*(.+)$/))) {
    if (!course) { issues.push(`line ${n}: TOPICS with no parent course`); return; }
    course.topics.push(...m[1].split(/\s\|\s/).map(x => x.trim()).filter(Boolean)); return;
  }
  if ((m = t.match(/^WORKSHEETS:\s*(.+)$/))) {
    if (!course) { issues.push(`line ${n}: WORKSHEETS with no parent course`); return; }
    course.worksheets.push(...m[1].split(/\s\|\s/).map(x => x.trim()).filter(Boolean)); return;
  }
  // anything not matched and before the "How Cross-Disciplinary" footer
  if (/^(---|### How Cross)/.test(t)) { tier = tier; }
  stray.push([n, t]);
});

// ---- counts
const all = { tiers: tiers.length, sectors: 0, divisions: 0, courses: 0, topics: 0, worksheets: 0 };
const perTier = {};
for (const T of tiers) {
  const c = { sectors: T.sectors.length, divisions: 0, courses: 0, topics: 0, worksheets: 0 };
  for (const S of T.sectors) for (const D of S.divisions) {
    c.divisions++;
    for (const C of D.courses) { c.courses++; c.topics += C.topics.length; c.worksheets += C.worksheets.length; }
  }
  perTier['Tier ' + T.code] = c;
  all.sectors += c.sectors; all.divisions += c.divisions; all.courses += c.courses; all.topics += c.topics; all.worksheets += c.worksheets;
}

// ---- integrity checks
const seen = {};
function dupe(kind, key, where) { (seen[kind + ':' + key] = seen[kind + ':' + key] || []).push(where); }
for (const T of tiers) for (const S of T.sectors) {
  dupe('sector', S.code, `line ${S.line}`);
  if (!S.code.startsWith(T.code + '.')) issues.push(`line ${S.line}: sector ${S.code} sits under Tier ${T.code}`);
  if (!S.divisions.length) issues.push(`line ${S.line}: sector ${S.code} has no divisions`);
  for (const D of S.divisions) {
    dupe('division', D.code, `line ${D.line}`);
    if (!D.code.startsWith(S.code + '.')) issues.push(`line ${D.line}: division ${D.code} sits under sector ${S.code}`);
    if (!D.courses.length) issues.push(`line ${D.line}: division ${D.code} has no courses`);
    for (const C of D.courses) {
      if (!C.topics.length) issues.push(`line ${C.line}: course "${C.name}" has no TOPICS line`);
      if (!C.worksheets.length) issues.push(`line ${C.line}: course "${C.name}" has no WORKSHEETS line`);
    }
  }
}
for (const [k, v] of Object.entries(seen)) if (v.length > 1) issues.push(`duplicate ${k} at ${v.join(', ')}`);

// sector numbering gaps per tier
for (const T of tiers) {
  const nums = T.sectors.map(s => +s.code.split('.')[1]);
  for (let i = 1; i <= Math.max(...nums); i++) if (!nums.includes(i)) issues.push(`Tier ${T.code}: sector number ${T.code}.${i} missing`);
}

// duplicate course / topic / worksheet names (informational: some repeat on purpose via cross-links)
const names = { course: {}, topic: {}, worksheet: {} };
for (const T of tiers) for (const S of T.sectors) for (const D of S.divisions) for (const C of D.courses) {
  (names.course[C.name] = names.course[C.name] || []).push(D.code);
  C.topics.forEach(x => (names.topic[x] = names.topic[x] || []).push(D.code));
  C.worksheets.forEach(x => (names.worksheet[x] = names.worksheet[x] || []).push(D.code));
}
const repeats = [];
for (const [kind, map] of Object.entries(names)) for (const [nm, where] of Object.entries(map)) if (where.length > 1) repeats.push(`${kind} "${nm}" appears in ${where.join(', ')}`);

// cross-link tags and bracket notes
const tags = [];
for (const T of tiers) for (const S of T.sectors) for (const D of S.divisions) for (const C of D.courses) {
  const m = C.name.match(/\[[^\]]+\]/g); if (m) tags.push(`${D.code} ${C.name}`);
  C.topics.forEach(x => { if (/\[[^\]]+\]/.test(x)) tags.push(`${D.code} topic: ${x}`); });
}

// topic entries that contain "&"/"and" are single entries; list items with "/" for info only
const longest = [];

// ---- report
console.log('=== COUNTS (what the file actually contains) ===');
console.log(all);
console.log('\n=== PER TIER ===');
console.table(perTier);
console.log('\n=== STATED CLAIMS vs ACTUAL ===');
console.log(`Sectors   : stated 25     | actual ${all.sectors}`);
console.log(`Divisions : stated "90+"  | actual ${all.divisions}`);
console.log(`Courses   : stated "180+" | actual ${all.courses}`);
console.log('\n=== STRUCTURE / INTEGRITY ISSUES ===');
console.log(issues.length ? issues.map(x => ' - ' + x).join('\n') : ' none');
console.log('\n=== NON-TAXONOMY / STRAY LINES (not parsed as nodes) ===');
console.log(stray.map(([n, t]) => ` - line ${n}: ${t.slice(0, 110)}`).join('\n'));
console.log('\n=== REPEATED NAMES ===');
console.log(repeats.length ? repeats.map(x => ' - ' + x).join('\n') : ' none');
console.log('\n=== BRACKET TAGS (cross-link / track notes kept verbatim) ===');
console.log(tags.map(x => ' - ' + x).join('\n'));

console.log('\n=== LISTING (code  name  [courses/topics/worksheets]) ===');
for (const T of tiers) {
  console.log(`TIER ${T.code} ${T.name}`);
  for (const S of T.sectors) {
    let dc = 0, tc = 0, wc = 0, cc = 0;
    S.divisions.forEach(D => { dc++; D.courses.forEach(C => { cc++; tc += C.topics.length; wc += C.worksheets.length; }); });
    console.log(`  ${S.code}  ${S.name}  [${dc} div / ${cc} courses / ${tc} topics / ${wc} worksheets]`);
  }
}

if (jsonOut) { fs.writeFileSync(jsonOut, JSON.stringify({ counts: all, perTier, issues, tiers }, null, 1)); console.log('\nwrote', jsonOut); }

#!/usr/bin/env node
/* Knowledge-graph integrity checks + content status report.
   Usage: node tools/content-report.js        (exit code 1 if any integrity error)
   Checks: taxonomy matches master-map.txt, unique ids, valid parents, id lock, lesson placement (each lesson exactly once),
   cross-link codes, High material points at real lessons and has valid TeX, review records point at real lessons.
   Reports: counts, topics with/without lessons, lessons missing High depth, worksheets (all planned), review status. */
const fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..');
global.window = global;
require(path.join(root, 'js/registry.js')); require(path.join(root, 'js/tex.js'));
fs.readdirSync(path.join(root, 'js/data')).filter(f => /^(topics-|high-)/.test(f)).forEach(f => require(path.join(root, 'js/data', f)));
require(path.join(root, 'js/data/reviews.js')); require(path.join(root, 'js/data/taxonomy.js')); require(path.join(root, 'js/tax.js'));
const X = CLI.tax, errs = [], warns = [];
const E = m => errs.push(m);

/* 1. taxonomy vs source file */
const src = fs.readFileSync(path.join(__dirname, 'master-map.txt'), 'utf8').split(/\n/).map(l => l.trim()).filter(Boolean);
const want = { sectors: 0, divisions: 0, courses: 0, topics: 0, worksheets: 0 };
src.forEach(l => { if (/^SECTOR/.test(l)) want.sectors++; else if (/^DIVISION/.test(l)) want.divisions++; else if (/^COURSE:/.test(l)) want.courses++; else if (/^TOPICS:/.test(l)) want.topics += l.slice(7).split(' | ').length; else if (/^WORKSHEETS:/.test(l)) want.worksheets += l.slice(11).split(' | ').length; });
const place = JSON.parse(fs.readFileSync(path.join(__dirname, 'placements.json'), 'utf8'));
const extras = Object.keys(place.extras).length;
const got = { sectors: 0, divisions: 0, courses: 0, topics: 0, worksheets: 0 };
Object.values(X.byId).forEach(n => { if (n.type === 'sector') got.sectors++; if (n.type === 'division') got.divisions++; if (n.type === 'course') got.courses++; if (n.type === 'topic') got.topics++; if (n.type === 'worksheet') got.worksheets++; });
Object.keys(want).forEach(k => { const w = k === 'topics' ? want[k] + extras : want[k]; if (got[k] !== w) E(`count mismatch for ${k}: map says ${w}, data has ${got[k]}`); });
if (X.tiers.length !== 3) E('expected 3 tiers, found ' + X.tiers.length);
/* names verbatim */
const srcNames = new Set(); src.forEach(l => { if (/^TOPICS:/.test(l)) l.slice(7).split(' | ').forEach(x => srcNames.add(x.replace(/\s*\[[^\]]+\]/g, '').trim())); });
Object.values(X.byId).forEach(n => { if (n.type === 'topic' && !n.extra && !srcNames.has(n.name)) E('topic name differs from source: ' + n.name); });

/* 2. ids + parents + lock */
const seen = new Set();
Object.values(X.byId).forEach(n => { if (seen.has(n.id)) E('duplicate id ' + n.id); seen.add(n.id); if (n.type !== 'tier' && !X.parent(n.id)) E('no parent for ' + n.id); });
const lock = JSON.parse(fs.readFileSync(path.join(__dirname, 'taxonomy-ids.lock.json'), 'utf8')).ids;
lock.forEach(i => { if (!X.byId[i]) E('locked id missing from data (renamed?): ' + i); });
Object.keys(X.byId).forEach(i => { if (!lock.includes(i)) E('id not in lock file (run build-taxonomy): ' + i); });
Object.values(X.byId).forEach(n => { if (n.type === 'worksheet' && (!n.name || !n.name.trim())) E('worksheet without a title: ' + n.id); });

/* 3. lessons */
const lessonIds = new Set(CLI.topics.map(t => t.id)), placed = {};
Object.values(X.byId).forEach(n => { if (n.lesson) { placed[n.lesson] = (placed[n.lesson] || 0) + 1; if (!lessonIds.has(n.lesson)) E(`topic ${n.id} points at missing lesson ${n.lesson}`); } });
lessonIds.forEach(id => { if (placed[id] !== 1) E(`lesson ${id} is placed ${placed[id] || 0} times (must be exactly once)`); });

/* 4. cross-links, high, reviews */
X.groups.forEach(g => g.divisions.forEach(d => { if (!X.division(d.code)) E(`cross-link group ${g.id}: unknown division ${d.code}`); }));
Object.keys(CLI.high).forEach(id => {
  const h = CLI.high[id]; if (!lessonIds.has(id)) return E('High material for unknown lesson ' + id);
  if (!h.sections || !h.sections.length) E('High material for ' + id + ' has no sections');
  const chk = (w, s) => { (String(s).match(/\$[^$]+\$/g) || []).forEach(m => { try { CLI.texCheck(m.slice(1, -1)); } catch (e) { E(`high ${id} ${w}: ${e.message}`); } }); if ((String(s).match(/\$/g) || []).length % 2) E(`high ${id} ${w}: unbalanced $`); if (/[\f\b\v\r\t]/.test(s)) E(`high ${id} ${w}: control character (use double backslashes)`); };
  h.sections.forEach((s, i) => { if (!s.h || !(s.p || s.list || s.steps)) E(`high ${id} section ${i}: needs h and content`); [].concat(s.p || [], s.list || [], s.steps || []).forEach(t => chk('sec' + i, t)); });
  (h.formulas || []).forEach((f, i) => { try { CLI.texCheck(f.tex); } catch (e) { E(`high ${id} formula ${i}: ${e.message}`); } chk('formula' + i + '.note', f.note || ''); });
});
Object.keys(CLI.reviews).forEach(id => { if (!lessonIds.has(id)) E('review record for unknown lesson ' + id); });

/* report */
const topics = X.allTopics(), withL = topics.filter(t => t.lesson), noL = topics.filter(t => !t.lesson);
console.log('=== KNOWLEDGE GRAPH ===');
console.log(`tiers ${X.tiers.length} | sectors ${got.sectors} | divisions ${got.divisions} | courses ${got.courses} | topics ${got.topics} (${extras} added extras) | worksheets ${got.worksheets}`);
console.log('\n=== LESSONS ===');
console.log(`topics with a written lesson: ${withL.length}   topics still planned: ${noL.length}   (${(withL.length / topics.length * 100).toFixed(1)}% written)`);
const byStatus = {}; withL.forEach(t => { const s = X.status(t); byStatus[s] = (byStatus[s] || 0) + 1; }); console.log('lesson review status:', JSON.stringify(byStatus));
console.log('lessons with High-depth material:', Object.keys(CLI.high).length, '/', withL.length);
console.log('lessons still missing High-depth material:', withL.filter(t => !CLI.high[t.lesson]).map(t => t.lesson).join(', '));
console.log('\n=== WORKSHEETS ===');
console.log(`${got.worksheets} listed, 0 authored (all planned). Worksheets without questions or answer keys: ${got.worksheets}`);
console.log('\n=== PLANNED TOPICS BY TIER ===');
X.tiers.forEach(t => { const s = X.stats(t.id); console.log(`Tier ${t.code}: ${s.topics - s.lessons} planned / ${s.topics} topics`); });
console.log('\n' + (errs.length ? 'ERRORS (' + errs.length + '):\n - ' + errs.join('\n - ') : 'INTEGRITY: all checks passed'));
process.exit(errs.length ? 1 : 0);

#!/usr/bin/env node
/* Builds js/data/taxonomy.js from tools/master-map.txt + placements.json + crosslinks.json.
   Usage: node tools/build-taxonomy.js [--allow-removals]
   - Source names are copied verbatim (bracket tags like [Cross-Link: Accounting] become `tags`, the raw text is kept in `raw`).
   - Every node gets a stable id. ids are LOCKED in tools/taxonomy-ids.lock.json: if a previously published id would
     disappear (e.g. because someone renamed an entry in master-map.txt) the build fails, so saved progress,
     bookmarks and notes can never be orphaned by accident. Use --allow-removals only for a deliberate migration. */
const fs = require('fs'), path = require('path');
const here = __dirname, root = path.join(here, '..');
const slug = s => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[’'`]/g, '').replace(/&/g, ' and ')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');
const lines = fs.readFileSync(path.join(here, 'master-map.txt'), 'utf8').split(/\r?\n/).filter(Boolean).map(l => l.trim());
const place = JSON.parse(fs.readFileSync(path.join(here, 'placements.json'), 'utf8'));
const cross = JSON.parse(fs.readFileSync(path.join(here, 'crosslinks.json'), 'utf8'));
const lockFile = path.join(here, 'taxonomy-ids.lock.json');
const locked = fs.existsSync(lockFile) ? JSON.parse(fs.readFileSync(lockFile, 'utf8')).ids : [];

const splitTag = s => { const tags = []; const name = s.replace(/\s*\[([^\]]+)\]/g, (_, t) => { tags.push(t); return ''; }).trim(); return { name, tags, raw: s }; };
const tiers = []; let T, S, D, C; const ids = new Set(); const errors = [];
const uid = id => { if (ids.has(id)) errors.push('duplicate id ' + id); ids.add(id); return id; };
for (const l of lines) {
  let m;
  if ((m = l.match(/^TIER (\d): (.+)$/))) { const mm = m[2].match(/^(.*?)\s*\((.*)\)$/); T = { id: uid('t' + m[1]), code: m[1], name: mm ? mm[1] : m[2], sub: mm ? mm[2] : '', sectors: [] }; tiers.push(T); }
  else if ((m = l.match(/^SECTOR (\d+\.\d+): (.+)$/))) { S = { id: uid('s' + m[1]), code: m[1], name: m[2], divisions: [] }; T.sectors.push(S); }
  else if ((m = l.match(/^DIVISION (\d+\.\d+\.\d+): (.+)$/))) { D = { id: uid('d' + m[1]), code: m[1], name: m[2], courses: [] }; S.divisions.push(D); }
  else if ((m = l.match(/^COURSE: (.+)$/))) { const c = splitTag(m[1]); C = { id: uid('c' + D.code + '-' + slug(c.name)), name: c.name, topics: [], worksheets: [] }; if (c.tags.length) { C.tags = c.tags; C.raw = c.raw; } D.courses.push(C); }
  else if ((m = l.match(/^TOPICS: (.+)$/))) m[1].split(' | ').forEach(x => { const t = splitTag(x.trim()); const o = { id: uid(C.id + '--' + slug(t.name)), name: t.name }; if (t.tags.length) { o.tags = t.tags; o.raw = t.raw; } C.topics.push(o); });
  else if ((m = l.match(/^WORKSHEETS: (.+)$/))) m[1].split(' | ').forEach(x => { const w = x.trim(); const nm = w.replace(/^\[WS\]\s*/, ''); C.worksheets.push({ id: uid(C.id + '--ws-' + slug(nm)), name: nm }); });
}

/* index for placement */
const divs = {}; tiers.forEach(t => t.sectors.forEach(s => s.divisions.forEach(d => { divs[d.code] = d; })));
const lessonIds = new Set();
for (const [lesson, p] of Object.entries(place.match)) {
  const d = divs[p.division]; if (!d) { errors.push('placement: no division ' + p.division); continue; }
  let hit = null; d.courses.forEach(c => c.topics.forEach(t => { if (t.name === p.topic) hit = t; }));
  if (!hit) { errors.push('placement: topic not found "' + p.topic + '" in ' + p.division); continue; }
  if (hit.lesson) errors.push('two lessons placed on one topic: ' + p.topic);
  hit.lesson = lesson; lessonIds.add(lesson);
}
const titles = {};
try { global.window = global; require(path.join(root, 'js/registry.js'));
  fs.readdirSync(path.join(root, 'js/data')).filter(f => f.startsWith('topics-')).forEach(f => require(path.join(root, 'js/data', f)));
  global.CLI.topics.forEach(t => { titles[t.id] = t.title; }); } catch (e) { errors.push('could not read lessons: ' + e.message); }
for (const [lesson, p] of Object.entries(place.extras)) {
  const d = divs[p.division]; const c = d && d.courses.filter(x => x.name === p.course)[0];
  if (!c) { errors.push('extra placement: course not found "' + p.course + '" in ' + p.division); continue; }
  if (!titles[lesson]) { errors.push('extra placement: unknown lesson ' + lesson); continue; }
  c.topics.push({ id: uid(c.id + '--' + slug(titles[lesson])), name: titles[lesson], extra: true, lesson }); lessonIds.add(lesson);
}
Object.keys(titles).forEach(id => { if (!lessonIds.has(id)) errors.push('lesson has no place in the map: ' + id); });

/* id lock */
const missing = locked.filter(i => !ids.has(i));
if (missing.length && !process.argv.includes('--allow-removals')) errors.push('previously published ids would disappear (renamed entries?): ' + missing.slice(0, 6).join(', ') + (missing.length > 6 ? ' …' : ''));
if (errors.length) { console.error('BUILD FAILED\n - ' + errors.join('\n - ')); process.exit(1); }
fs.writeFileSync(lockFile, JSON.stringify({ note: 'Published stable ids. Do not edit by hand.', ids: [...new Set([...locked, ...ids])].sort() }, null, 0).replace(/","/g, '",\n"') + '\n');

const out = { tiers, groups: cross.groups };
fs.writeFileSync(path.join(root, 'js/data/taxonomy.js'),
  '/* GENERATED by tools/build-taxonomy.js from tools/master-map.txt. Do not edit by hand. */\nCLI.setTaxonomy(' + JSON.stringify(out) + ');\n');
let n = { s: 0, d: 0, c: 0, t: 0, x: 0, w: 0 };
tiers.forEach(t => t.sectors.forEach(s => { n.s++; s.divisions.forEach(d => { n.d++; d.courses.forEach(c => { n.c++; n.t += c.topics.length; n.x += c.topics.filter(t => t.extra).length; n.w += c.worksheets.length; }); }); }));
console.log('taxonomy.js written:', tiers.length, 'tiers,', n.s, 'sectors,', n.d, 'divisions,', n.c, 'courses,', n.t, 'topics (' + n.x + ' added extras),', n.w, 'worksheets;', lessonIds.size, 'lessons placed');

#!/usr/bin/env node
/* One-off helper: turns the raw master-map text (as pasted from a chat) into tools/master-map.txt,
   keeping ONLY taxonomy lines (TIER / SECTOR / DIVISION / COURSE / TOPICS / WORKSHEETS) with tree glyphs removed.
   Names are copied verbatim. Usage: node tools/clean-map.js <raw.txt> */
const fs = require('fs'), path = require('path');
const raw = fs.readFileSync(process.argv[2], 'utf8').split(/\r?\n/);
const out = [];
for (const line of raw) {
  const t = line.replace(/^[\s│├└─]+/, '').trim();
  if (/^(TIER \d:|SECTOR \d+\.\d+:|DIVISION \d+\.\d+\.\d+:|COURSE:|TOPICS:|WORKSHEETS:)/.test(t)) {
    const ind = t.startsWith('TIER') ? '' : t.startsWith('SECTOR') ? '  ' : t.startsWith('DIVISION') ? '    ' : t.startsWith('COURSE') ? '      ' : '        ';
    out.push(ind + t);
  }
}
fs.writeFileSync(path.join(__dirname, 'master-map.txt'), out.join('\n') + '\n');
console.log('wrote tools/master-map.txt with', out.length, 'taxonomy lines');

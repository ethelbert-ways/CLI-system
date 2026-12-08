#!/usr/bin/env node
/* Generates /sw.js from tools/sw.template.js: lists every deployable file and stamps a content hash as the cache version.
   Run it after ANY change to the site files:  node tools/build-sw.js */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const root = path.join(__dirname, '..');
const skipDir = new Set(['.git', 'tools', 'node_modules', '.vercel']);
const skipFile = new Set(['sw.js', 'README.md', 'LICENSE', 'vercel.json', '.vercelignore', '.gitignore']);
const files = [];
(function walk(dir) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name), rel = path.relative(root, p).split(path.sep).join('/');
    if (f.isDirectory()) { if (!skipDir.has(f.name)) walk(p); } else if (!skipFile.has(f.name)) files.push(rel);
  }
})(root);
files.sort();
const h = crypto.createHash('sha1'); files.forEach(f => { h.update(f); h.update(fs.readFileSync(path.join(root, f))); });
const version = h.digest('hex').slice(0, 10);
const list = ['./'].concat(files);
const tpl = fs.readFileSync(path.join(__dirname, 'sw.template.js'), 'utf8').replace('__VERSION__', version).replace('__FILES__', JSON.stringify(list, null, 1));
fs.writeFileSync(path.join(root, 'sw.js'), tpl);
const size = files.reduce((n, f) => n + fs.statSync(path.join(root, f)).size, 0);
console.log('sw.js written: version', version + ',', files.length, 'files,', Math.round(size / 1024), 'KB cached');

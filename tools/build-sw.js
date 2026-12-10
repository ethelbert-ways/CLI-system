#!/usr/bin/env node
/* Generates /sw.js from tools/sw.template.js: lists every deployable file and stamps a content hash as the cache version.
   Run it after ANY change to the site files:  node tools/build-sw.js */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const root = path.join(__dirname, '..');
const skipDir = new Set(['.git', 'tools', 'node_modules', '.vercel', 'api', 'lib', 'migrations', 'android', 'releases', 'config', 'docs', 'tests', '.well-known', 'e2e-out', 'out', 'icons-src']);
const skipFile = new Set(['sw.js', 'README.md', 'LICENSE', 'vercel.json', '.vercelignore', '.gitignore', 'package.json', 'package-lock.json', '.env.example', 'LEGAL-OWNER-REVIEW.md', 'PADDLE_DOMAIN_READINESS.md', 'DATABASE-ARCHITECTURE.md', 'DATA-RETENTION-AND-DELETION.md', 'MOBILE-RELEASE-GUIDE.md', 'FEATURE-PARITY-REPORT.md', 'PAYMENTS-AND-SUBSCRIPTIONS-REPORT.md', 'BUILD-REPORT.md']);
const files = [];
(function walk(dir) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name), rel = path.relative(root, p).split(path.sep).join('/');
    if (f.isDirectory()) { if (!skipDir.has(f.name)) walk(p); } else if (!skipFile.has(f.name) && !/\.md$/i.test(f.name)) files.push(rel);
  }
})(root);
files.sort();
const h = crypto.createHash('sha1'); files.forEach(f => { h.update(f); h.update(fs.readFileSync(path.join(root, f))); });
const version = h.digest('hex').slice(0, 10);
const list = ['./'].concat(files);
const tpl = fs.readFileSync(path.join(__dirname, 'sw.template.js'), 'utf8').replace('__VERSION__', version).replace('__FILES__', JSON.stringify(list, null, 1));
if (process.argv.includes('--check')) {            /* does not write: used by tests */
  const cur = fs.existsSync(path.join(root, 'sw.js')) ? fs.readFileSync(path.join(root, 'sw.js'), 'utf8') : '';
  if (cur !== tpl) { console.error('sw.js is out of date: run node tools/build-sw.js'); process.exit(1); }
  console.log('sw.js is up to date (version ' + version + ')'); process.exit(0);
}
fs.writeFileSync(path.join(root, 'sw.js'), tpl);
const size = files.reduce((n, f) => n + fs.statSync(path.join(root, f)).size, 0);
console.log('sw.js written: version', version + ',', files.length, 'files,', Math.round(size / 1024), 'KB cached');

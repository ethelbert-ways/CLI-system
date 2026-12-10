#!/usr/bin/env node
/* Usage: DATABASE_URL=postgres://... node tools/migrate.js [status]
   Needs the psql client on PATH. Applies migrations/*.sql in order. Never run against production without a backup (DATABASE-ARCHITECTURE.md). */
const path = require('node:path');
const { migrate, status } = require('../lib/migrate');
const url = process.env.DATABASE_URL;
if (!url) { console.error('DATABASE_URL is not set.'); process.exit(2); }
const dir = path.join(__dirname, '..', 'migrations'), args = ['-d', url];
try {
  if (process.argv[2] === 'status') { status(args, dir).forEach(s => console.log((s.applied ? (s.checksumOk ? 'applied   ' : 'MODIFIED  ') : 'pending   ') + s.name)); }
  else { const d = migrate(args, dir, console.log); console.log(d.length ? d.length + ' migration(s) applied.' : 'Database is up to date.'); }
} catch (e) { console.error('Migration failed:', e.message); process.exit(1); }

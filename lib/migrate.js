'use strict';
/* Minimal forward-only SQL migration runner using the psql CLI (no npm dependency).
   Each migrations/NNNN_name.sql runs in ONE transaction and is recorded with a checksum. Editing an applied migration is an error: add a new file instead. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

function psql(args, sql, file) {
  const a = ['-X', '-q', '-v', 'ON_ERROR_STOP=1'].concat(args);
  if (file) a.push('--single-transaction', '-f', file); else a.push('-A', '-t', '-c', sql);
  const r = spawnSync('psql', a, { encoding: 'utf8' });
  if (r.error) throw new Error('psql CLI not found: install the PostgreSQL client tools to run migrations (' + r.error.message + ')');
  if (r.status !== 0) throw new Error((r.stderr || 'psql failed').trim());
  return r.stdout.trim();
}
function list(dir) { return fs.readdirSync(dir).filter(f => /^\d{4}_.+\.sql$/.test(f)).sort(); }
function sum(file) { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }

function status(psqlArgs, dir) {
  psql(psqlArgs, 'CREATE TABLE IF NOT EXISTS schema_migrations(name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
  const applied = {}; psql(psqlArgs, "SELECT name||'|'||checksum FROM schema_migrations ORDER BY name").split('\n').filter(Boolean).forEach(l => { const [n, c] = l.split('|'); applied[n] = c; });
  return list(dir).map(f => ({ name: f, applied: !!applied[f], checksumOk: applied[f] ? applied[f] === sum(path.join(dir, f)) : null }));
}
function migrate(psqlArgs, dir, log) {
  log = log || (() => {});
  const st = status(psqlArgs, dir);
  const bad = st.filter(s => s.applied && !s.checksumOk); if (bad.length) throw new Error('Applied migration was modified: ' + bad.map(b => b.name).join(', ') + '. Add a new migration instead.');
  const done = [];
  for (const s of st.filter(x => !x.applied)) {
    const file = path.join(dir, s.name);
    psql(psqlArgs, null, file);
    psql(psqlArgs, "INSERT INTO schema_migrations(name,checksum) VALUES('" + s.name.replace(/'/g, "''") + "','" + sum(file) + "')");
    log('applied ' + s.name); done.push(s.name);
  }
  return done;
}
module.exports = { migrate, status, list };

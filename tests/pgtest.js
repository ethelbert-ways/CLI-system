'use strict';
/* Starts a DISPOSABLE PostgreSQL server for tests (random temp dir, unix socket only, no network, destroyed afterwards).
   Needs PostgreSQL server binaries and root or a normal user (as root it runs the server as the "postgres" OS user).
   Returns null when that is not possible, so callers can report tests as SKIPPED instead of passed. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { migrate } = require('../lib/migrate');
const { psqlExecutor } = require('../lib/store/executors');

function findBin() {
  for (const base of ['/usr/lib/postgresql', '/usr/pgsql', '/opt/homebrew/opt']) {
    try { const v = fs.readdirSync(base).sort().reverse(); for (const x of v) for (const sub of ['bin', 'bin/']) { const p = path.join(base, x, sub); if (fs.existsSync(path.join(p, 'pg_ctl'))) return p; } } catch (e) {}
  }
  const w = spawnSync('which', ['pg_ctl'], { encoding: 'utf8' }); return w.status === 0 ? path.dirname(w.stdout.trim()) : null;
}
async function startDisposablePg() {
  const bin = findBin(); if (!bin) return { skip: 'PostgreSQL server binaries not found' };
  const root = process.getuid && process.getuid() === 0;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-pgtest-')); fs.chmodSync(dir, 0o755);
  const sock = path.join(dir, 'sock'); fs.mkdirSync(sock);
  if (root) { const c = spawnSync('chown', ['-R', 'postgres:postgres', dir]); if (c.status !== 0) return { skip: 'cannot chown temp dir for the postgres user' }; }
  const run = (cmd, args, opt) => root ? spawnSync('runuser', ['-u', 'postgres', '--', path.join(bin, cmd)].concat(args), Object.assign({ encoding: 'utf8' }, opt)) : spawnSync(path.join(bin, cmd), args, Object.assign({ encoding: 'utf8' }, opt));
  const data = path.join(dir, 'data');
  let r = run('initdb', ['-D', data, '--auth=trust', '-U', 'postgres', '-E', 'UTF8', '--no-sync']); if (r.status !== 0) return { skip: 'initdb failed: ' + (r.stderr || '').slice(0, 200) };
  r = run('pg_ctl', ['-D', data, '-l', path.join(dir, 'log'), '-w', '-t', '30', '-o', `-k ${sock} -c listen_addresses= -c fsync=off -c synchronous_commit=off`, 'start']);
  if (r.status !== 0) return { skip: 'pg_ctl start failed: ' + (r.stderr || r.stdout || '').slice(0, 300) };
  const conn = { host: sock, user: 'postgres', database: 'postgres', bin: path.join(bin, 'psql') };
  const mk = spawnSync(path.join(bin, 'createdb'), ['-h', sock, '-U', 'postgres', 'cli_test'], { encoding: 'utf8' }); if (mk.status !== 0) return { skip: 'createdb failed' };
  conn.database = 'cli_test';
  const psqlArgs = ['-h', sock, '-U', 'postgres', '-d', 'cli_test'];
  const env = process.env; const oldPath = env.PATH; env.PATH = bin + path.delimiter + oldPath;   /* migrate.js calls plain "psql" */
  return {
    conn, psqlArgs, dir, bin,
    executor() { return psqlExecutor(conn); },
    migrate(log) { return migrate(psqlArgs, path.join(__dirname, '..', 'migrations'), log); },
    sql(q) { const x = spawnSync(path.join(bin, 'psql'), ['-X', '-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1'].concat(psqlArgs, ['-c', q]), { encoding: 'utf8' }); if (x.status !== 0) throw new Error(x.stderr); return x.stdout.trim(); },
    resetSchema() { this.sql('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); },
    stop() { run('pg_ctl', ['-D', data, '-m', 'immediate', 'stop']); try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {} env.PATH = oldPath; }
  };
}
module.exports = { startDisposablePg };

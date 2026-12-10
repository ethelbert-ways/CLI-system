'use strict';
/* Query executors for the Postgres store: exec(sql, params) -> rows (array of plain objects).
   - pgDriverExecutor: production. Uses the "pg" package (dependency in package.json).
   - psqlExecutor: TEST/DEV ONLY. Shells out to the psql CLI so the real Postgres store can be tested where npm packages cannot be installed.
     It inlines parameters as escaped literals, so it is not used in production. Every statement must be a SELECT or end in RETURNING. */
const { spawnSync } = require('node:child_process');

function pgDriverExecutor(connectionString, opts) {
  let pg; try { pg = require('pg'); } catch (e) { throw new Error('The "pg" package is not installed. Run "npm install" (see README.md > Local development).'); }
  const pool = new pg.Pool({ connectionString, max: (opts && opts.max) || 5, ssl: opts && opts.ssl });
  return { kind: 'pg', async query(sql, params) { const r = await pool.query(sql, params || []); return r.rows; }, async close() { await pool.end(); } };
}

function literal(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') { if (!Number.isFinite(v)) throw new Error('non-finite number parameter'); return String(v); }
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (v instanceof Date) return "'" + v.toISOString() + "'";
  const s = String(v); if (s.indexOf('\0') >= 0) throw new Error('NUL byte in parameter');
  return "'" + s.replace(/'/g, "''") + "'";
}
function psqlExecutor(conn) {   /* conn: {host, port, user, database, bin} */
  const bin = conn.bin || 'psql';
  const env = Object.assign({}, process.env, { PGOPTIONS: '-c standard_conforming_strings=on' });
  return {
    kind: 'psql',
    async query(sql, params) {
      params = params || [];
      const inlined = sql.replace(/\$(\d+)/g, (m, n) => { const i = Number(n) - 1; if (i >= params.length) throw new Error('missing parameter $' + n); return literal(params[i]); });
      const wrapped = 'WITH t AS (' + inlined + ") SELECT coalesce(json_agg(t), '[]'::json) FROM t";
      const args = ['-X', '-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1', '-h', conn.host, '-U', conn.user, '-d', conn.database];
      if (conn.port) args.push('-p', String(conn.port));
      args.push('-c', wrapped);
      const r = spawnSync(bin, args, { encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 });
      if (r.status !== 0) { const e = new Error((r.stderr || 'psql failed').trim()); e.code = /duplicate key value/.test(r.stderr || '') ? '23505' : undefined; throw e; }
      return JSON.parse(r.stdout.trim() || '[]');
    },
    async close() {}
  };
}
module.exports = { pgDriverExecutor, psqlExecutor, literal };

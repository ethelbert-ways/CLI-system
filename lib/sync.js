'use strict';
/* Server side of learner-data sync. Per-item optimistic versions + a global change cursor (seq).
   Deterministic conflict rule: a change made against an OUT-OF-DATE version is never applied over newer server data.
   The server copy stays; the device's copy is saved as a conflict record and the learner chooses (keep server / use mine).
   Identical data or an already-applied operation id is accepted as a no-op, so retries after a lost response are safe. */
const { newId, HttpError } = require('./util');
const KINDS = ['progress', 'bookmarks', 'notes', 'tasks', 'reminders', 'settings'];
const ID_RE = /^[A-Za-z0-9._:\-\/]{1,160}$/;
const LIMITS = { maxChanges: 200, maxItemBytes: 64 * 1024, quotaBytes: 5 * 1024 * 1024, pageSize: 500 };

const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
function canon(v) { if (Array.isArray(v)) return v.map(canon); if (v && typeof v === 'object') { const o = {}; Object.keys(v).sort().forEach((k) => { o[k] = canon(v[k]); }); return o; } return v; }
const view = (x) => ({ kind: x.kind, id: x.itemId, version: x.version, data: x.data, deleted: x.deleted, updatedAt: x.updatedAt, seq: x.seq });

async function pull(ctx, user, since, limit) {
  since = Number.isInteger(+since) && +since >= 0 ? +since : 0; limit = Math.min(Math.max(parseInt(limit, 10) || LIMITS.pageSize, 1), LIMITS.pageSize);
  const rows = await ctx.store.pullSyncItems(user.id, since, limit + 1), page = rows.slice(0, limit);
  const conflicts = await ctx.store.listConflicts(user.id, { open: true });
  return { items: page.map(view), cursor: page.length ? page[page.length - 1].seq : since, more: rows.length > limit, openConflicts: conflicts.length };
}
function validate(c) {
  if (!c || typeof c !== 'object') return 'change must be an object';
  if (!KINDS.includes(c.kind)) return 'unknown kind';
  if (typeof c.id !== 'string' || !ID_RE.test(c.id)) return 'invalid id';
  if (!Number.isInteger(c.baseVersion) || c.baseVersion < 0) return 'baseVersion must be an integer >= 0';
  if (c.opId != null && (typeof c.opId !== 'string' || c.opId.length > 64)) return 'invalid opId';
  if (!c.deleted) { if (c.data === undefined || c.data === null || typeof c.data !== 'object') return 'data must be an object (or set deleted)'; if (Buffer.byteLength(JSON.stringify(c.data)) > LIMITS.maxItemBytes) return 'item too large'; }
  return null;
}
async function push(ctx, user, device, body) {
  const changes = body && body.changes; if (!Array.isArray(changes)) throw new HttpError(400, 'invalid_request', 'changes must be an array.');
  if (changes.length > LIMITS.maxChanges) throw new HttpError(413, 'too_many_changes', 'At most ' + LIMITS.maxChanges + ' changes per request.');
  const quota = (ctx.limits && ctx.limits.quotaBytes) || LIMITS.quotaBytes; let usage = await ctx.store.syncUsageBytes(user.id);
  const results = [];
  for (const c of changes) {
    const bad = validate(c); if (bad) { results.push({ kind: c && c.kind, id: c && c.id, status: 'rejected', reason: bad }); continue; }
    const want = { deleted: !!c.deleted, data: c.deleted ? null : c.data };
    let cur = await ctx.store.getSyncItem(user.id, c.kind, c.id);
    if (cur && c.opId && (cur.lastOpId === c.opId || (cur.recentOps || []).includes(c.opId))) { results.push({ kind: c.kind, id: c.id, status: 'noop', item: view(cur) }); continue; }
    if (cur && cur.version !== c.baseVersion && cur.deleted === want.deleted && same(cur.data, want.data)) { results.push({ kind: c.kind, id: c.id, status: 'noop', item: view(cur) }); continue; }
    const size = want.deleted ? 0 : Buffer.byteLength(JSON.stringify(want.data));
    if (usage + size > quota && size > 0) { results.push({ kind: c.kind, id: c.id, status: 'rejected', reason: 'quota_exceeded' }); continue; }
    const expected = !cur ? 0 : (cur.version === c.baseVersion ? c.baseVersion : null);
    let r = expected === null ? { ok: false, current: cur } : await ctx.store.putSyncItem({ userId: user.id, kind: c.kind, itemId: c.id, expectedVersion: expected, data: want.data, deleted: want.deleted, deviceId: device.id, opId: c.opId || null });
    if (r.ok) { usage += size; results.push({ kind: c.kind, id: c.id, status: 'applied', item: view(r.item) }); continue; }
    cur = r.current;
    if (cur && cur.deleted === want.deleted && same(cur.data, want.data)) { results.push({ kind: c.kind, id: c.id, status: 'noop', item: view(cur) }); continue; }
    const conflict = await ctx.store.addConflict({ id: newId('cfl'), userId: user.id, kind: c.kind, itemId: c.id, baseVersion: c.baseVersion, serverVersion: cur ? cur.version : 0, serverData: cur ? cur.data : null, clientData: want.data, clientDeleted: want.deleted, deviceId: device.id });
    results.push({ kind: c.kind, id: c.id, status: 'conflict', conflictId: conflict.id, item: cur ? view(cur) : null });
  }
  const applied = results.filter((r) => r.status === 'applied').length; if (applied) await ctx.store.addAudit({ userId: user.id, type: 'sync_push', meta: { applied, conflicts: results.filter((r) => r.status === 'conflict').length } });
  return { results };
}
const cview = (c) => ({ id: c.id, kind: c.kind, itemId: c.itemId, baseVersion: c.baseVersion, serverVersion: c.serverVersion, serverData: c.serverData, clientData: c.clientData, clientDeleted: c.clientDeleted, createdAt: c.createdAt, resolvedAt: c.resolvedAt, resolution: c.resolution });
async function conflicts(ctx, user) { return (await ctx.store.listConflicts(user.id, { open: true })).map(cview); }
async function resolve(ctx, user, device, id, resolution) {
  if (!['keep_server', 'use_local'].includes(resolution)) throw new HttpError(400, 'invalid_request', 'resolution must be keep_server or use_local.');
  const c = await ctx.store.getConflict(user.id, String(id)); if (!c || c.resolvedAt) throw new HttpError(404, 'not_found', 'Conflict not found or already resolved.');
  let item = null;
  if (resolution === 'use_local') {
    const cur = await ctx.store.getSyncItem(user.id, c.kind, c.itemId);
    const r = await ctx.store.putSyncItem({ userId: user.id, kind: c.kind, itemId: c.itemId, expectedVersion: cur ? cur.version : 0, data: c.clientData, deleted: c.clientDeleted, deviceId: device.id, opId: 'resolve:' + c.id });
    if (!r.ok) throw new HttpError(409, 'changed_again', 'This item changed again. Reload and choose again.');
    item = view(r.item);
  } else { const cur = await ctx.store.getSyncItem(user.id, c.kind, c.itemId); item = cur ? view(cur) : null; }
  await ctx.store.resolveConflict(user.id, c.id, resolution); await ctx.store.addAudit({ userId: user.id, type: 'sync_conflict_resolved', meta: { resolution } });
  return { resolved: true, item };
}
module.exports = { pull, push, conflicts, resolve, LIMITS, KINDS };

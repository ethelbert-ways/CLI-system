/* CLI learner workspace: progress, bookmarks, notes, recent topics. Everything is stored on this device only
   (localStorage via CLI.store). Nothing is sent anywhere. Export/import lets a learner move data between devices. */
(function () {
  'use strict';
  var CLI = window.CLI, S = CLI.store, esc = CLI.esc;
  var now = function () { return Date.now(); };
  var OK_STATE = { doing: 1, done: 1 };

  function validId(id) { return typeof id === 'string' && !!(CLI.tax && CLI.tax.node(id)); }

  var prog = {
    get: function (id) { var p = S.get('progress', {})[id]; return p && OK_STATE[p.s] ? p.s : 'todo'; },
    set: function (id, st) { var p = S.get('progress', {}); if (st === 'todo') delete p[id]; else p[id] = { s: st, at: now() }; S.set('progress', p); },
    all: function () { return S.get('progress', {}); }
  };
  var bm = {
    has: function (id) { return !!S.get('bookmarks', {})[id]; },
    toggle: function (id) { var b = S.get('bookmarks', {}); if (b[id]) delete b[id]; else b[id] = now(); S.set('bookmarks', b); return !!b[id]; },
    all: function () { var b = S.get('bookmarks', {}); return Object.keys(b).sort(function (x, y) { return b[y] - b[x]; }); }
  };
  var notes = {
    get: function (id) { var n = S.get('notes', {})[id]; return n ? n.t : ''; },
    set: function (id, text) { var n = S.get('notes', {}); text = String(text).slice(0, 8000); if (!text.trim()) delete n[id]; else n[id] = { t: text, at: now() }; S.set('notes', n); },
    all: function () { var n = S.get('notes', {}); return Object.keys(n).sort(function (a, b) { return n[b].at - n[a].at; }).map(function (k) { return { id: k, t: n[k].t, at: n[k].at }; }); }
  };
  function visit(id) {
    var r = S.get('recent', []).filter(function (x) { return x.id !== id; }); r.unshift({ id: id, at: now() });
    S.set('recent', r.slice(0, 12));
  }
  function recent() { return S.get('recent', []).filter(function (x) { return validId(x.id); }); }

  /* one-time carry-over of the old per-lesson "learned" ticks into topic progress */
  (function migrate() {
    if (S.get('migratedLearned', false)) return;
    var L = S.get('learned', {}), p = S.get('progress', {}), changed = false;
    Object.keys(L).forEach(function (lid) { var tid = CLI.tax.topicOf(lid); if (tid && !p[tid]) { p[tid] = { s: 'done', at: now() }; changed = true; } });
    if (changed) S.set('progress', p);
    S.set('migratedLearned', true);
  })();

  /* ---------- reusable UI pieces ---------- */
  var PS = [['todo', 'Not started'], ['doing', 'In progress'], ['done', 'Completed']];
  function progressHTML(id) {
    var cur = prog.get(id);
    return '<div class="prog-ctl" role="group" aria-label="My progress on this topic">' + PS.map(function (p) {
      return '<button type="button" class="seg" data-ps="' + p[0] + '" aria-pressed="' + (cur === p[0]) + '">' + p[1] + '</button>';
    }).join('') + '</div>';
  }
  function panelHTML(id) {
    return '<section class="card flat ws-panel" aria-label="My notes and bookmark">' +
      '<div class="ws-row"><h2>My notes</h2><button type="button" class="btn sm" id="ws-bm" aria-pressed="false"></button></div>' +
      '<label class="sr-only" for="ws-note">Notes for this topic</label>' +
      '<textarea id="ws-note" rows="4" maxlength="8000" placeholder="Write anything you want to remember. Notes stay on this device."></textarea>' +
      '<p class="muted small" id="ws-saved" aria-live="polite"></p></section>';
  }
  function bind(root, id, onChange) {
    root.querySelectorAll('.prog-ctl .seg').forEach(function (b) {
      b.addEventListener('click', function () {
        prog.set(id, b.dataset.ps);
        root.querySelectorAll('.prog-ctl .seg').forEach(function (x) { x.setAttribute('aria-pressed', x === b); });
        if (onChange) onChange();
      });
    });
    var bb = root.querySelector('#ws-bm'), ta = root.querySelector('#ws-note'), sv = root.querySelector('#ws-saved');
    if (bb) {
      var paint = function () { var on = bm.has(id); bb.setAttribute('aria-pressed', on); bb.textContent = on ? '★ Bookmarked' : '☆ Bookmark'; bb.classList.toggle('primary', on); };
      bb.addEventListener('click', function () { var on = bm.toggle(id); paint(); CLI.toast(on ? 'Added to your revision list' : 'Removed from your revision list'); });
      paint();
    }
    if (ta) {
      ta.value = notes.get(id); var t;
      ta.addEventListener('input', function () { clearTimeout(t); sv.textContent = 'Saving…'; t = setTimeout(function () { notes.set(id, ta.value); sv.textContent = 'Saved on this device'; }, 450); });
      ta.addEventListener('blur', function () { clearTimeout(t); notes.set(id, ta.value); if (ta.value.trim()) sv.textContent = 'Saved on this device'; });
    }
  }

  /* ---------- export / import (no silent overwrite: newer item wins per item, bookmarks are merged) ---------- */
  function exportAll() {
    return { app: 'CLI', kind: 'learner-data', version: 1, exportedAt: new Date().toISOString(),
      progress: S.get('progress', {}), bookmarks: S.get('bookmarks', {}), notes: S.get('notes', {}), recent: S.get('recent', []) };
  }
  function importAll(o) {
    if (!o || o.app !== 'CLI' || o.kind !== 'learner-data') throw new Error('This is not a CLI data file.');
    var r = { progress: 0, notes: 0, bookmarks: 0, kept: 0 };
    var p = S.get('progress', {}); Object.keys(o.progress || {}).forEach(function (id) {
      var x = o.progress[id]; if (!validId(id) || !x || !OK_STATE[x.s] || typeof x.at !== 'number') return;
      if (!p[id] || p[id].at < x.at) { p[id] = { s: x.s, at: x.at }; r.progress++; } else r.kept++;
    }); S.set('progress', p);
    var n = S.get('notes', {}); Object.keys(o.notes || {}).forEach(function (id) {
      var x = o.notes[id]; if (!validId(id) || !x || typeof x.t !== 'string' || typeof x.at !== 'number') return;
      if (!n[id] || n[id].at < x.at) { n[id] = { t: x.t.slice(0, 8000), at: x.at }; r.notes++; } else r.kept++;
    }); S.set('notes', n);
    var b = S.get('bookmarks', {}); Object.keys(o.bookmarks || {}).forEach(function (id) {
      if (validId(id) && typeof o.bookmarks[id] === 'number' && !b[id]) { b[id] = o.bookmarks[id]; r.bookmarks++; }
    }); S.set('bookmarks', b);
    return r;
  }

  CLI.ws = { prog: prog, bookmarks: bm, notes: notes, visit: visit, recent: recent, progressHTML: progressHTML, panelHTML: panelHTML, bind: bind, exportAll: exportAll, importAll: importAll };
})();

/* CLI My study: continue learning, progress, revision list (bookmarks), notes, study tasks, your data, offline status.
   Everything is stored on this device. No account, no tracking, no notifications. */
(function () {
  'use strict';
  var CLI = window.CLI, esc = CLI.esc, X = CLI.tax, WS = CLI.ws, S = CLI.store;
  function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }
  function when(ts) { try { return new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); } catch (e) { return ''; } }
  function where(id) { var p = X.path(id); return p.slice(1, -1).map(function (n) { return n.type === 'sector' || n.type === 'division' ? X.nice(n.name) : n.name; }).join(' › '); }
  function row(id, extra) {
    var n = X.node(id); if (!n) return '';
    return '<li><a class="row" href="' + X.href(id) + '"><span class="row-main"><span class="row-t">' + esc(n.name) + '</span><span class="row-s muted">' + esc(where(id)) + '</span></span><span class="row-b">' + (extra || '') + X.badge(X.status(n)) + '</span></a></li>';
  }
  function today() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }

  function mount(el) {
    var tasks = S.get('tasks', []);
    function saveTasks() { S.set('tasks', tasks); }
    function draw() {
      var rec = WS.recent(), P = WS.prog.all(), bms = WS.bookmarks.all().filter(function (id) { return X.node(id); }), nts = WS.notes.all().filter(function (n) { return X.node(n.id); });
      var last = rec[0];
      var tiers = X.tiers.map(function (t) {
        var st = X.stats(t.id), done = 0, doing = 0;
        X.allTopics().forEach(function (tp) { if (tp.lesson && X.tierOf(tp.id).id === t.id) { var s = WS.prog.get(tp.id); if (s === 'done') done++; else if (s === 'doing') doing++; } });
        var pct = st.lessons ? Math.round(done / st.lessons * 100) : 0;
        return '<a class="sector-card" href="' + X.href(t.id) + '"><h3>Tier ' + t.code + ' · ' + esc(X.nice(t.name).replace(/ Level$/, '')) + '</h3><p class="muted small">' + done + ' completed · ' + doing + ' in progress · ' + st.lessons + ' lessons available</p>' +
          '<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '" aria-label="Tier ' + t.code + ' progress"><i style="width:' + pct + '%"></i></div></a>';
      }).join('');
      var due = tasks.filter(function (t) { return !t.done && t.due && t.due <= today(); });
      el.innerHTML = '<div class="page-head"><h1>My study</h1><p>Your progress, revision list, notes and tasks. All of it stays on this device. No account is needed.</p></div>' +
        '<section class="card flat"><h2>Continue learning</h2>' + (last && X.node(last.id) ? '<ul class="rows">' + row(last.id, '') + '</ul>' : '<p class="muted">Nothing yet. Open any topic and it will appear here.</p><a class="btn primary sm" href="#/learn">Start at Tier 1</a>') +
        (rec.length > 1 ? '<h3 class="mini">Recently viewed</h3><ul class="rows">' + rec.slice(1, 6).map(function (r) { return row(r.id, '<span class="muted small">' + when(r.at) + '</span>'); }).join('') + '</ul>' : '') + '</section>' +
        '<section><h2>Progress by tier</h2><div class="grid-auto">' + tiers + '</div><p class="muted small">Progress counts lessons you have marked, out of the lessons that exist. Planned topics are not counted.</p></section>' +
        '<section class="card flat"><h2>Revision list</h2>' + (bms.length ? '<ul class="rows">' + bms.map(function (id) { return row(id, ''); }).join('') + '</ul>' : '<p class="muted">Bookmark a topic with the ☆ button and it will be listed here for revision.</p>') + '</section>' +
        '<section class="card flat"><h2>Study tasks</h2><p class="muted small">A simple to-do list. Tasks with a due date appear here when they are due. CLI does not send notifications.</p>' +
        (due.length ? '<p class="due-note"><strong>' + plural(due.length, 'task') + ' due or overdue</strong></p>' : '') +
        '<form id="task-form" class="task-form"><label class="sr-only" for="task-t">New task</label><input id="task-t" type="text" maxlength="140" placeholder="e.g. Revise acids and bases" required><label class="sr-only" for="task-d">Due date (optional)</label><input id="task-d" type="date"><button class="btn primary sm" type="submit">Add task</button></form>' +
        '<ul class="tasks">' + (tasks.length ? tasks.map(function (t, i) {
          var late = !t.done && t.due && t.due < today();
          return '<li class="' + (t.done ? 'done' : '') + '"><label><input type="checkbox" data-i="' + i + '"' + (t.done ? ' checked' : '') + '> <span>' + esc(t.t) + '</span></label>' + (t.due ? '<span class="muted small' + (late ? ' late' : '') + '">' + (late ? 'Overdue · ' : 'Due ') + esc(t.due) + '</span>' : '') + '<button type="button" class="btn ghost sm" data-del="' + i + '" aria-label="Delete task ' + esc(t.t) + '">Delete</button></li>';
        }).join('') : '<li class="muted">No tasks yet.</li>') + '</ul></section>' +
        '<section class="card flat"><h2>My notes</h2>' + (nts.length ? '<ul class="rows">' + nts.map(function (n) { return '<li><a class="row" href="' + X.href(n.id) + '"><span class="row-main"><span class="row-t">' + esc(X.node(n.id).name) + '</span><span class="row-s muted">' + esc(n.t.length > 110 ? n.t.slice(0, 108) + '…' : n.t) + '</span></span><span class="row-b muted small">' + when(n.at) + '</span></a></li>'; }).join('') + '</ul>' : '<p class="muted">Notes you write on a topic page are collected here.</p>') + '</section>' +
        '<section class="card flat" id="offline-box"></section>' +
        '<section class="card flat"><h2>My data</h2><p class="muted small">Your progress, bookmarks and notes live only in this browser. To move them to another device, export a file here and import it there. Newer items win; nothing newer on this device is overwritten.</p>' +
        '<div class="chips"><button class="btn sm" type="button" id="d-export">Export my data</button><label class="btn sm" for="d-import">Import data</label><input id="d-import" type="file" accept="application/json,.json" class="sr-only"><button class="btn sm" type="button" id="d-clear">Clear my study data</button></div><p class="muted small" id="d-msg" aria-live="polite"></p></section>';
      bind();
      if (CLI.offline) CLI.offline.panel(el.querySelector('#offline-box'));
    }
    function bind() {
      el.querySelector('#task-form').addEventListener('submit', function (e) {
        e.preventDefault(); var t = el.querySelector('#task-t').value.trim(); if (!t) return;
        tasks.push({ t: t.slice(0, 140), due: el.querySelector('#task-d').value || '', done: false }); saveTasks(); draw();
      });
      el.querySelectorAll('.tasks input[type=checkbox]').forEach(function (c) { c.addEventListener('change', function () { tasks[+c.dataset.i].done = c.checked; saveTasks(); draw(); }); });
      el.querySelectorAll('[data-del]').forEach(function (b) { b.addEventListener('click', function () { tasks.splice(+b.dataset.del, 1); saveTasks(); draw(); }); });
      var msg = el.querySelector('#d-msg');
      el.querySelector('#d-export').addEventListener('click', function () {
        var blob = new Blob([JSON.stringify(Object.assign(WS.exportAll(), { tasks: tasks }), null, 1)], { type: 'application/json' }), a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = 'cli-study-data.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
        msg.textContent = 'Exported.';
      });
      el.querySelector('#d-import').addEventListener('change', function (e) {
        var f = e.target.files[0]; if (!f) return;
        if (f.size > 2e6) { msg.textContent = 'That file is too large to be a CLI data file.'; return; }
        var r = new FileReader();
        r.onload = function () {
          try {
            var o = JSON.parse(r.result), res = WS.importAll(o);
            if (Array.isArray(o.tasks)) { o.tasks.slice(0, 200).forEach(function (t) { if (t && typeof t.t === 'string' && !tasks.some(function (x) { return x.t === t.t && x.due === (t.due || ''); })) tasks.push({ t: t.t.slice(0, 140), due: typeof t.due === 'string' ? t.due.slice(0, 10) : '', done: !!t.done }); }); saveTasks(); }
            draw(); el.querySelector('#d-msg').textContent = 'Imported: ' + res.progress + ' progress, ' + res.notes + ' notes, ' + res.bookmarks + ' bookmarks. ' + res.kept + ' newer items on this device were kept.';
          } catch (err) { msg.textContent = 'Could not import: ' + err.message; }
        };
        r.readAsText(f);
      });
      el.querySelector('#d-clear').addEventListener('click', function () {
        if (!window.confirm('Clear your progress, bookmarks, notes and tasks from this device? This cannot be undone. Export first if you want a copy.')) return;
        ['progress', 'bookmarks', 'notes', 'recent', 'tasks', 'learned', 'last'].forEach(function (k) { S.set(k, k === 'bookmarks' || k === 'notes' || k === 'progress' || k === 'learned' ? {} : k === 'last' ? null : []); });
        tasks = []; draw(); el.querySelector('#d-msg').textContent = 'Cleared.';
      });
    }
    draw();
    /* a sync from another device changed local data: refresh, unless the learner is typing */
    off = function () {
      var a = document.activeElement; if (a && el.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
      tasks = S.get('tasks', []); draw();
    };
    document.addEventListener('cli:synced', off);
  }
  var off = null;
  CLI.views.study = { mount: mount, unmount: function () { if (off) { document.removeEventListener('cli:synced', off); off = null; } } };
})();

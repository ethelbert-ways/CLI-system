/* CLI Science Library: subjects -> topics -> lesson pages. */
(function () {
  'use strict';
  var CLI = window.CLI, esc = CLI.esc, rich = CLI.rich;
  var LV = { hs: 0, college: 1, advanced: 2, phd: 3 };

  function arr(x) { return x == null ? [] : Array.isArray(x) ? x : [x]; }
  function learned() {
    var m = {};
    CLI.topics.forEach(function (t) { var tid = CLI.tax.topicOf(t.id); if (tid && CLI.ws.prog.get(tid) === 'done') m[t.id] = 1; });
    return m;
  }
  function topicsOf(sid) {
    return CLI.topics.map(function (t, i) { return { t: t, i: i }; })
      .filter(function (o) { return o.t.subject === sid; })
      .sort(function (a, b) { return (LV[a.t.level] - LV[b.t.level]) || (a.i - b.i); })
      .map(function (o) { return o.t; });
  }
  function words(t) {
    if (t._w) return t._w;
    var s = [t.simple || '', t.analogy || ''];
    arr(t.sections).forEach(function (x) { s.push(x.h || ''); arr(x.p).forEach(function (p) { s.push(p); }); arr(x.list).forEach(function (p) { s.push(p); }); arr(x.steps).forEach(function (p) { s.push(p); }); });
    return (t._w = s.join(' ').split(/\s+/).length);
  }
  function mins(t) { return Math.max(3, Math.round(words(t) / 190)); }
  function heroOf(t) { return t.diagram || arr(t.diagrams)[0] || null; }
  function diagramHTML(d) { try { return CLI.diagram(d); } catch (e) { console.error(e); return ''; } }
  function lvName(id) { var l = CLI.level(id); return l ? l.short : id; }
  function crumbs(parts) {
    return '<nav class="crumbs" aria-label="Breadcrumb">' + parts.map(function (p, i) {
      return (i ? '<span class="sep">/</span>' : '') + (p.h ? '<a href="' + p.h + '">' + esc(p.t) + '</a>' : '<span aria-current="page">' + esc(p.t) + '</span>');
    }).join('') + '</nav>';
  }
  function card(t) {
    var s = CLI.subject(t.subject), done = learned()[t.id];
    return '<a class="topic-card sc' + s.c + '" href="#/science/' + t.subject + '/' + t.id + '">' +
      '<div class="tc-top"><span class="badge">' + esc(lvName(t.level)) + '</span>' + (done ? '<span class="tick" title="Marked as learned">✓ Learned</span>' : '') + '</div>' +
      '<h3>' + esc(t.title) + '</h3><p>' + esc(t.tagline || '') + '</p><span class="muted tc-min">' + mins(t) + ' min read</span></a>';
  }
  function match(t, q) {
    var x = (t.title + ' ' + (t.tagline || '') + ' ' + arr(t.keywords).map(function (k) { return k.w; }).join(' ')).toLowerCase();
    return q.toLowerCase().split(/\s+/).every(function (w) { return x.indexOf(w) >= 0; });
  }

  /* ---------- overview ---------- */
  function overview(el) {
    var L = learned();
    el.innerHTML = '<div class="page-head"><h1>Science Library</h1><p>Pick a subject, then a lesson. Every lesson starts with the big idea in plain words, then builds up the full picture with diagrams, key words, formulas and a quick self-check.</p></div>' +
      '<div class="sci-bar"><label class="sr-only" for="sci-q">Search lessons</label><input id="sci-q" type="search" placeholder="Search lessons, e.g. gravity, DNA, derivative…" autocomplete="off"></div>' +
      '<div id="sci-out"></div>';
    var out = el.querySelector('#sci-out'), inp = el.querySelector('#sci-q');
    function draw() {
      var q = inp.value.trim();
      if (q) {
        var m = CLI.topics.filter(function (t) { return match(t, q); });
        out.innerHTML = m.length ? '<p class="muted">' + m.length + ' lesson' + (m.length > 1 ? 's' : '') + ' found</p><div class="grid-auto">' + m.map(card).join('') + '</div>' : '<div class="empty card">No lessons match “' + esc(q) + '”. Try the search in the top bar to look through words and formulas too.</div>';
        return;
      }
      out.innerHTML = '<div class="subj-grid">' + CLI.SUBJECTS.map(function (s) {
        var ts = topicsOf(s.id), done = ts.filter(function (t) { return L[t.id]; }).length, pct = ts.length ? Math.round(done / ts.length * 100) : 0;
        var byLv = CLI.LEVELS.map(function (l) { var n = ts.filter(function (t) { return t.level === l.id; }).length; return n ? '<span class="badge plain">' + l.short + ' · ' + n + '</span>' : ''; }).join('');
        return '<a class="subj-card sc' + s.c + '" href="#/science/' + s.id + '"><span class="subj-mark">' + esc(s.name.charAt(0)) + '</span><h2>' + esc(s.name) + '</h2><p>' + esc(s.blurb) + '</p>' +
          '<div class="chips">' + (byLv || '<span class="muted">Lessons coming soon</span>') + '</div>' +
          '<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '" aria-label="' + esc(s.name) + ' progress"><i style="width:' + pct + '%"></i></div>' +
          '<span class="muted small">' + done + ' of ' + ts.length + ' lessons learned</span></a>';
      }).join('') + '</div>';
    }
    inp.addEventListener('input', draw); draw();
  }

  /* ---------- subject ---------- */
  function subjectPage(el, sid) {
    var s = CLI.subject(sid);
    if (!s) { el.innerHTML = '<div class="card empty"><h2>Subject not found</h2><a class="btn primary" href="#/science">Back to the library</a></div>'; return; }
    var ts = topicsOf(sid), filter = CLI.store.get('sciLevel', 'all');
    el.innerHTML = crumbs([{ t: 'Science', h: '#/science' }, { t: s.name }]) +
      '<div class="page-head sc' + s.c + '"><h1><span class="subj-dot"></span>' + esc(s.name) + '</h1><p>' + esc(s.blurb) + '</p></div>' +
      '<div class="chips lv-chips" role="group" aria-label="Filter by level"></div><div id="sub-out"></div>';
    var chips = el.querySelector('.lv-chips'), out = el.querySelector('#sub-out');
    function draw() {
      chips.innerHTML = [{ id: 'all', short: 'All levels' }].concat(CLI.LEVELS).map(function (l) {
        var n = l.id === 'all' ? ts.length : ts.filter(function (t) { return t.level === l.id; }).length;
        return '<button type="button" class="chip" data-lv="' + l.id + '" aria-pressed="' + (filter === l.id) + '"' + (n ? '' : ' disabled') + '>' + l.short + ' <span class="muted">' + n + '</span></button>';
      }).join('');
      if (!ts.length) { out.innerHTML = '<div class="card empty">Lessons for this subject are on their way.</div>'; return; }
      out.innerHTML = CLI.LEVELS.map(function (l) {
        if (filter !== 'all' && filter !== l.id) return '';
        var list = ts.filter(function (t) { return t.level === l.id; });
        return list.length ? '<section class="lv-group"><h2>' + esc(l.name) + '</h2><div class="grid-auto sc' + s.c + '">' + list.map(card).join('') + '</div></section>' : '';
      }).join('');
    }
    chips.addEventListener('click', function (e) { var b = e.target.closest('button[data-lv]'); if (!b || b.disabled) return; filter = b.dataset.lv; CLI.store.set('sciLevel', filter); draw(); });
    draw();
  }

  /* ---------- lesson (rendered by lesson.js; progress is shared with the Learn view) ---------- */
  function lesson(el, sid, id) {
    var t = CLI.topics.filter(function (x) { return x.id === id && x.subject === sid; })[0], s = CLI.subject(sid);
    if (!t || !s) { el.innerHTML = '<div class="card empty"><h2>Lesson not found</h2><a class="btn primary" href="#/science">Back to the library</a></div>'; return; }
    var list = topicsOf(sid), ix = list.indexOf(t), prev = list[ix - 1], next = list[ix + 1];
    var link = function (x) { return { t: x.title, h: '#/science/' + sid + '/' + x.id }; };
    CLI.renderLesson(el, t, {
      crumbs: [{ t: 'Science', h: '#/science' }, { t: s.name, h: '#/science/' + sid }, { t: t.title }],
      prev: prev ? link(prev) : null, next: next ? link(next) : null, up: { t: 'All ' + s.name + ' lessons', h: '#/science/' + sid }
    });
  }

  CLI.views.science = {
    mount: function (el, p) {
      var sid = p.rest[0], id = p.rest[1];
      if (!sid) overview(el); else if (!id) subjectPage(el, sid); else lesson(el, sid, id);
    },
    unmount: function () { }
  };
})();

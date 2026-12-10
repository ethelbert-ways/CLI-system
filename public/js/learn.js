/* CLI Learn: Tier > Sector > Division > Course > Topic / Worksheet, straight from the master knowledge graph.
   Opens at Tier 1 (High School). Topics without a written lesson are shown honestly as "Planned". */
(function () {
  'use strict';
  var CLI = window.CLI, esc = CLI.esc, X = CLI.tax, WS = CLI.ws;
  var TIER_CLS = { t1: 'sc2', t2: 'sc1', t3: 'sc5' };
  var TOOLS = [['calculator', 'Calculator & logic'], ['graphics', 'Graph plotter'], ['vocabulary', 'Dictionary'], ['formulas', 'Formulas']];

  function tierShort(t) { return 'Tier ' + t.code + ' · ' + X.nice(t.name).replace(/ Level$/, ''); }
  function label(n) { return n.type === 'tier' ? tierShort(n) : n.type === 'sector' ? n.code + ' ' + X.nice(n.name) : n.type === 'division' ? n.code + ' ' + X.nice(n.name) : n.name; }
  function crumbsFor(id, last) {
    var path = X.path(id), parts = [{ t: 'Learn', h: '#/learn' }];
    path.forEach(function (n, i) { var isLast = i === path.length - 1; parts.push(isLast && !last ? { t: label(n) } : { t: label(n), h: X.href(n.id) }); });
    return CLI.lessonCrumbs(parts);
  }
  function cls(id) { var t = X.tierOf(id); return TIER_CLS[t.id] || 'sc1'; }
  function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }
  function countsLine(s, skip) {
    var p = [];
    if (s.divisions && skip !== 'divisions') p.push(plural(s.divisions, 'division'));
    p.push(plural(s.courses, 'course'), plural(s.topics, 'topic'), plural(s.worksheets, 'worksheet'));
    return p.join(' · ');
  }
  function lessonsLine(s) { return s.lessons ? '<span class="st st-needs_review">' + plural(s.lessons, 'lesson') + ' ready</span>' : '<span class="st st-planned">No lessons yet</span>'; }
  function doneIn(id) {
    var n = 0; (function walk(x) { if (x.type === 'topic') { if (x.lesson && WS.prog.get(x.id) === 'done') n++; return; } X.kids(x.id).forEach(walk); })(X.node(id)); return n;
  }
  function bar(done, total, name) {
    var pct = total ? Math.round(done / total * 100) : 0;
    return '<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '" aria-label="' + esc(name) + ' progress"><i style="width:' + pct + '%"></i></div>';
  }
  function dot(id, hasLesson) {
    if (!hasLesson) return '<span class="pdot pdot-none" title="No lesson yet" aria-hidden="true"></span>';
    var s = WS.prog.get(id);
    return '<span class="pdot pdot-' + s + '" title="' + (s === 'done' ? 'Completed' : s === 'doing' ? 'In progress' : 'Not started') + '" aria-hidden="true"></span>';
  }
  function tools() {
    return '<div class="chips tool-chips">' + TOOLS.map(function (t) { return '<a class="chip" href="#/' + t[0] + '">' + t[1] + '</a>'; }).join('') + '</div>';
  }
  function head(title, sub, c) { return '<div class="page-head ' + c + '"><h1>' + title + '</h1>' + (sub ? '<p>' + sub + '</p>' : '') + '</div>'; }

  /* ---------- search inside the knowledge graph ---------- */
  var sidx = null;
  function buildSearch() {
    sidx = [];
    Object.keys(X.byId).forEach(function (k) {
      var n = X.byId[k]; if (n.type === 'tier' || n.type === 'sector' || n.type === 'division') return;
      var path = X.path(k), where = path.slice(0, -1).map(function (p) { return p.type === 'tier' ? 'tier ' + p.code : X.nice(p.name); }).join(' › ');
      sidx.push({ n: n, where: where, x: (n.name + ' ' + where).toLowerCase() });
    });
  }
  function searchBox(el, mode) {
    var out = el.querySelector('#learn-out'), inp = el.querySelector('#learn-q');
    inp.addEventListener('input', function () {
      var q = inp.value.trim().toLowerCase();
      if (!q) { out.hidden = true; out.innerHTML = ''; el.querySelector('#learn-main').hidden = false; return; }
      if (!sidx) buildSearch();
      var toks = q.split(/\s+/), hits = sidx.filter(function (e) { return toks.every(function (t) { return e.x.indexOf(t) >= 0; }); });
      hits.sort(function (a, b) { var an = a.n.name.toLowerCase().indexOf(q) >= 0 ? 0 : 1, bn = b.n.name.toLowerCase().indexOf(q) >= 0 ? 0 : 1; return an - bn || (b.n.lesson ? 1 : 0) - (a.n.lesson ? 1 : 0); });
      el.querySelector('#learn-main').hidden = true; out.hidden = false;
      out.innerHTML = hits.length ? '<p class="muted">' + plural(hits.length, 'match') + (hits.length > 60 ? ' (showing 60)' : '') + ' across all three tiers</p><ul class="rows">' + hits.slice(0, 60).map(function (e) {
        var kind = e.n.type === 'course' ? 'Course' : e.n.type === 'worksheet' ? 'Worksheet' : 'Topic';
        return '<li><a class="row" href="' + X.href(e.n.id) + '"><span class="row-main"><span class="row-t">' + esc(e.n.name) + '</span><span class="row-s muted">' + esc(e.where) + '</span></span><span class="row-b"><span class="badge plain">' + kind + '</span>' + (e.n.type === 'course' ? '' : X.badge(X.status(e.n))) + '</span></a></li>';
      }).join('') + '</ul>' : '<div class="card empty">Nothing in the knowledge graph matches “' + esc(inp.value) + '”.</div>';
    });
  }
  var SEARCH = '<div class="sci-bar"><label class="sr-only" for="learn-q">Search the knowledge graph</label><input id="learn-q" type="search" placeholder="Search every topic, course and worksheet…" autocomplete="off"></div><div id="learn-out" hidden></div>';

  /* ---------- tier ---------- */
  function tierPage(el, id) {
    var t = X.node(id), s = X.stats(id), c = TIER_CLS[id];
    el.innerHTML = head('Learn', 'Choose a level, then a sector, division and course. Every topic in the map is listed. Topics with a written lesson are marked, and the rest are honestly marked as planned.', c) +
      '<nav class="tier-tabs" aria-label="Tier">' + X.tiers.map(function (x) {
        return '<a class="tier-tab ' + TIER_CLS[x.id] + '" href="' + X.href(x.id) + '"' + (x.id === id ? ' aria-current="page"' : '') + '><b>Tier ' + x.code + '</b><span>' + esc(X.nice(x.name).replace(/ Level$/, '')) + '</span></a>'; }).join('') + '</nav>' +
      SEARCH + '<div id="learn-main">' +
      '<section class="card flat tier-sum ' + c + '"><h2>' + esc(X.nice(t.name)) + '</h2><p class="muted">' + esc(t.sub) + '</p>' +
      '<p class="small">' + countsLine(s) + '</p>' +
      '<p class="small"><strong>' + s.lessons + ' of ' + s.topics + '</strong> topics in this tier have a written lesson. The others are planned. ' + lessonsLine(s) + '</p></section>' +
      '<div class="grid-auto sectors ' + c + '">' + X.kids(id).map(function (sec) {
        var st = X.stats(sec.id), d = doneIn(sec.id);
        return '<a class="sector-card" href="' + X.href(sec.id) + '"><span class="badge">' + esc(sec.code) + '</span><h3>' + esc(X.nice(sec.name)) + '</h3><p class="muted small">' + countsLine(st) + '</p>' +
          '<div>' + lessonsLine(st) + '</div>' + (st.lessons ? bar(d, st.lessons, X.nice(sec.name)) + '<span class="muted small">' + d + ' of ' + st.lessons + ' lessons completed</span>' : '') + '</a>';
      }).join('') + '</div>' +
      '<section class="aside-block"><h2>Tools for any topic</h2>' + tools() + '</section></div>';
    searchBox(el);
  }

  /* ---------- sector ---------- */
  function sectorPage(el, id) {
    var n = X.node(id), c = cls(id), s = X.stats(id);
    el.innerHTML = crumbsFor(id) + head('<span class="badge">' + esc(n.code) + '</span> ' + esc(X.nice(n.name)), countsLine(s) + '. ', c) +
      '<div class="div-list ' + c + '">' + X.kids(id).map(function (d) {
        return '<section class="card flat div-block"><h2><a href="' + X.href(d.id) + '"><span class="badge plain">' + esc(d.code) + '</span> ' + esc(X.nice(d.name)) + '</a></h2>' +
          '<ul class="rows">' + X.kids(d.id).map(function (cr) { var st = X.stats(cr.id);
            return '<li><a class="row" href="' + X.href(cr.id) + '"><span class="row-main"><span class="row-t">' + esc(cr.name) + '</span><span class="row-s muted">' + plural(st.topics, 'topic') + ' · ' + plural(st.worksheets, 'worksheet') + '</span></span><span class="row-b">' + lessonsLine(st) + '</span></a></li>'; }).join('') + '</ul></section>';
      }).join('') + '</div>';
    document.title = X.nice(n.name) + ' — CLI';
  }

  /* ---------- cross-links ---------- */
  function crossPanel(divCode) {
    var gs = X.groupsOfDivision(divCode); if (!gs.length) return '';
    return gs.map(function (g) {
      return '<section class="card flat cross"><h2>' + esc(g.name) + ' appears in more than one place</h2><p class="muted small">The map teaches the same subject differently depending on where it sits. Each place keeps its own goals and its own progress.</p><ul class="rows">' +
        g.divisions.map(function (d) {
          var dv = X.division(d.code); if (!dv) return '';
          var here = d.code === divCode;
          return '<li>' + (here ? '<span class="row here">' : '<a class="row" href="' + X.href(dv.id) + '">') + '<span class="row-main"><span class="row-t">' + esc(d.as) + '</span><span class="row-s muted">' + esc(d.code + ' · ' + X.nice(dv.name) + ' · ' + d.role) + '</span></span>' + (here ? '<span class="badge plain">You are here</span></span>' : '<span class="row-b">→</span></a>') + '</li>';
        }).join('') + '</ul></section>';
    }).join('');
  }

  /* ---------- division ---------- */
  function divisionPage(el, id) {
    var n = X.node(id), c = cls(id), s = X.stats(id);
    el.innerHTML = crumbsFor(id) + head('<span class="badge plain">' + esc(n.code) + '</span> ' + esc(X.nice(n.name)), countsLine(s, 'divisions') + '.', c) +
      '<div class="grid-auto ' + c + '">' + X.kids(id).map(function (cr) { var st = X.stats(cr.id), d = doneIn(cr.id);
        return '<a class="sector-card" href="' + X.href(cr.id) + '"><h3>' + esc(cr.name) + '</h3>' + (cr.tags ? '<div class="chips">' + cr.tags.map(function (t) { return '<span class="badge plain">' + esc(t) + '</span>'; }).join('') + '</div>' : '') +
          '<p class="muted small">' + plural(st.topics, 'topic') + ' · ' + plural(st.worksheets, 'worksheet') + '</p><div>' + lessonsLine(st) + '</div>' + (st.lessons ? bar(d, st.lessons, cr.name) : '') + '</a>'; }).join('') + '</div>' +
      crossPanel(n.code);
    document.title = X.nice(n.name) + ' — CLI';
  }

  /* ---------- course ---------- */
  function coursePage(el, id) {
    var n = X.node(id), c = cls(id), st = X.stats(id), div = X.parent(id);
    el.innerHTML = crumbsFor(id) + head(esc(n.name), esc(X.nice(div.name)) + ' · ' + plural(st.topics, 'topic') + ' · ' + plural(st.worksheets, 'worksheet'), c) +
      (n.tags ? '<div class="chips tags">' + n.tags.map(function (t) { return '<span class="badge plain">' + esc(t) + '</span>'; }).join('') + '</div>' : '') +
      '<div class="course-grid ' + c + '"><section class="card flat"><h2>Topics</h2><p class="muted small">' + st.lessons + ' of ' + st.topics + ' topics have a written lesson. “Planned” means the topic is in the map and the lesson is not written yet.</p>' +
      '<ol class="rows topic-rows">' + n.topics.map(function (t) {
        return '<li><a class="row" href="' + X.href(t.id) + '">' + dot(t.id, !!t.lesson) + '<span class="row-main"><span class="row-t">' + esc(t.name) + '</span>' + (t.extra ? '<span class="row-s muted">Added topic</span>' : t.tags ? '<span class="row-s muted">' + esc(t.tags.join(', ')) + '</span>' : '') + '</span><span class="row-b">' + (WS.bookmarks.has(t.id) ? '<span class="bm" title="Bookmarked">★</span>' : '') + X.badge(X.status(t)) + '</span></a></li>'; }).join('') + '</ol></section>' +
      '<section class="card flat"><h2>Worksheets</h2><p class="muted small">Planned: titles are from the map; questions and answer keys have not been written yet.</p><ul class="rows">' +
      n.worksheets.map(function (w) { return '<li><a class="row" href="' + X.href(w.id) + '"><span class="row-main"><span class="row-t">' + esc(w.name) + '</span></span><span class="row-b">' + X.badge('planned') + '</span></a></li>'; }).join('') + '</ul></section></div>' +
      crossPanel(div.code);
    document.title = n.name + ' — CLI';
  }

  /* ---------- topic ---------- */
  function topicPage(el, id) {
    var n = X.node(id), course = X.parent(id), lesson = X.lessonOf(id);
    var sib = course.topics, ix = sib.indexOf(n), link = function (x) { return { t: x.name, h: X.href(x.id) }; };
    var path = X.path(id);
    var crumbs = [{ t: 'Learn', h: '#/learn' }].concat(path.map(function (p, i) { return i === path.length - 1 ? { t: label(p) } : { t: label(p), h: X.href(p.id) }; }));
    if (lesson) {
      CLI.renderLesson(el, lesson, { crumbs: crumbs, prev: ix > 0 ? link(sib[ix - 1]) : null, next: ix < sib.length - 1 ? link(sib[ix + 1]) : null, up: { t: 'All topics in this course', h: X.href(course.id) } });
      return;
    }
    WS.visit(id); document.title = n.name + ' — CLI';
    el.innerHTML = CLI.lessonCrumbs(crumbs) + '<article class="lesson ' + cls(id) + '"><header class="les-head"><div class="chips"><span class="badge">' + esc(tierShort(X.tierOf(id))) + '</span>' + X.badge('planned') + (n.extra ? '<span class="badge plain">Added topic</span>' : '') + (n.tags || []).map(function (t) { return '<span class="badge plain">' + esc(t) + '</span>'; }).join('') + '</div>' +
      '<h1>' + esc(n.name) + '</h1><p class="lead">Part of <a href="' + X.href(course.id) + '">' + esc(course.name) + '</a> in ' + esc(X.nice(X.parent(course.id).name)) + '.</p></header>' +
      '<div class="les-grid"><div class="les-main"><div class="card planned-box"><h2>This lesson has not been written yet</h2>' +
      '<p>This topic is part of the CLI knowledge map, but no lesson exists for it yet. CLI does not fill topics with placeholder text, so there is nothing to read here until a real lesson is written and checked.</p>' +
      '<p class="muted">Meanwhile you can bookmark it, keep notes, and use the tools below.</p>' + tools() + '</div>' +
      CLI.ws.panelHTML(id) +
      '<section class="les-sec"><h2>Other topics in this course</h2><ul class="rows">' + sib.filter(function (x) { return x !== n; }).map(function (x) { return '<li><a class="row" href="' + X.href(x.id) + '"><span class="row-main"><span class="row-t">' + esc(x.name) + '</span></span><span class="row-b">' + X.badge(X.status(x)) + '</span></a></li>'; }).join('') + '</ul></section>' +
      '<nav class="les-nav" aria-label="Topics">' + (ix > 0 ? '<a class="btn" href="' + X.href(sib[ix - 1].id) + '">← ' + esc(sib[ix - 1].name) + '</a>' : '<span></span>') + (ix < sib.length - 1 ? '<a class="btn primary" href="' + X.href(sib[ix + 1].id) + '">' + esc(sib[ix + 1].name) + ' →</a>' : '<a class="btn" href="' + X.href(course.id) + '">All topics in this course</a>') + '</nav>' +
      '</div></div></article>';
    WS.bind(el, id);
  }

  /* ---------- worksheet ---------- */
  function worksheetPage(el, id) {
    var n = X.node(id), course = X.parent(id), path = X.path(id);
    var crumbs = [{ t: 'Learn', h: '#/learn' }].concat(path.map(function (p, i) { return i === path.length - 1 ? { t: label(p) } : { t: label(p), h: X.href(p.id) }; }));
    document.title = n.name + ' — CLI';
    el.innerHTML = CLI.lessonCrumbs(crumbs) + '<article class="lesson ' + cls(id) + '"><header class="les-head"><div class="chips"><span class="badge">Worksheet</span>' + X.badge('planned') + '</div><h1>' + esc(n.name) + '</h1>' +
      '<p class="lead">Part of <a href="' + X.href(course.id) + '">' + esc(course.name) + '</a>.</p></header>' +
      '<div class="les-main"><div class="card planned-box"><h2>This worksheet has not been written yet</h2><p>Its title comes from the knowledge map. The questions, worked solutions and answer key have not been authored, and CLI will not show generic filler in their place.</p>' + tools() + '</div>' +
      '<section class="les-sec"><h2>Topics in this course</h2><ul class="rows">' + course.topics.map(function (x) { return '<li><a class="row" href="' + X.href(x.id) + '"><span class="row-main"><span class="row-t">' + esc(x.name) + '</span></span><span class="row-b">' + X.badge(X.status(x)) + '</span></a></li>'; }).join('') + '</ul></section></div></article>';
  }

  CLI.views.learn = {
    mount: function (el, p) {
      var id = p.rest[0];
      if (!id) { tierPage(el, 't1'); document.title = 'Learn — CLI'; return; }
      var n = X.node(id);
      if (!n) { el.innerHTML = '<div class="card empty"><h2>Not found</h2><p>That place is not in the knowledge map.</p><a class="btn primary" href="#/learn">Back to Learn</a></div>'; return; }
      ({ tier: tierPage, sector: sectorPage, division: divisionPage, course: coursePage, topic: topicPage, worksheet: worksheetPage })[n.type](el, id);
      if (n.type === 'tier') document.title = tierShort(n) + ' — CLI';
    },
    unmount: function () { }
  };
  CLI.topicHref = function (lessonId) { var t = X.topicOf(lessonId); return t ? X.href(t) : '#/science'; };
})();

/* CLI knowledge graph index: Tier > Sector > Division > Course > Topic / Worksheet.
   Built from js/data/taxonomy.js. Read-only helpers used by the Learn, Study and search views. */
(function () {
  'use strict';
  var CLI = window.CLI, esc = CLI.esc;
  var T = CLI.taxonomy || { tiers: [], groups: [] };
  var byId = {}, parent = {}, kids = {}, lessonToTopic = {}, divByCode = {};

  function reg(node, type, par) { node.type = type; byId[node.id] = node; parent[node.id] = par ? par.id : null; (kids[par ? par.id : 'root'] = kids[par ? par.id : 'root'] || []).push(node); }
  T.tiers.forEach(function (t) {
    reg(t, 'tier', null);
    t.sectors.forEach(function (s) {
      reg(s, 'sector', t);
      s.divisions.forEach(function (d) {
        reg(d, 'division', s); divByCode[d.code] = d;
        d.courses.forEach(function (c) {
          reg(c, 'course', d);
          c.topics.forEach(function (x) { reg(x, 'topic', c); if (x.lesson) lessonToTopic[x.lesson] = x.id; });
          c.worksheets.forEach(function (w) { reg(w, 'worksheet', c); });
        });
      });
    });
  });

  var STATUS = {
    planned:      { label: 'Planned',                 tip: 'Listed in the knowledge graph. No lesson has been written yet.' },
    outline:      { label: 'Outline',                 tip: 'An outline exists; the lesson is not written yet.' },
    draft:        { label: 'Draft',                   tip: 'A draft lesson exists and is still being written.' },
    needs_review: { label: 'Awaiting review',         tip: 'A complete lesson exists. It has not yet been checked by a subject expert.' },
    verified:     { label: 'Verified',                tip: 'Checked by a qualified reviewer.' },
    published:    { label: 'Published',               tip: 'Reviewed and released.' },
    archived:     { label: 'Archived',                tip: 'No longer maintained.' }
  };

  /* title-case the ALL-CAPS names used in the source map (display only; stored names are untouched) */
  var SMALL = { and: 1, of: 1, the: 1, for: 1, to: 1, in: 1, on: 1, a: 1 };
  function nice(s) {
    return String(s).replace(/[A-Za-z][A-Za-z']*/g, function (w) {
      if (w !== w.toUpperCase() || w.length < 2 && w !== 'A') return w;       /* keep mixed case (ICTs, Shor's) */
      var l = w.toLowerCase();
      if (SMALL[l]) return l;
      return l.charAt(0).toUpperCase() + l.slice(1);
    }).replace(/^[a-z]/, function (c) { return c.toUpperCase(); });
  }

  var cache = {};
  function stats(id) {
    if (cache[id]) return cache[id];
    var n = byId[id], r = { sectors: 0, divisions: 0, courses: 0, topics: 0, lessons: 0, worksheets: 0 };
    if (!n) return r;
    if (n.type === 'topic') { r.topics = 1; r.lessons = n.lesson ? 1 : 0; return (cache[id] = r); }
    if (n.type === 'worksheet') { r.worksheets = 1; return (cache[id] = r); }
    (kids[id] || []).forEach(function (k) {
      var s = stats(k.id);
      Object.keys(r).forEach(function (key) { r[key] += s[key]; });
      if (k.type === 'sector') r.sectors += 0;
    });
    if (n.type === 'tier') r.sectors = (kids[id] || []).length;
    if (n.type === 'sector') r.divisions = (kids[id] || []).length;
    if (n.type === 'division') r.courses = (kids[id] || []).length;
    if (n.type === 'tier') { var d = 0, c = 0; (kids[id] || []).forEach(function (s) { d += (kids[s.id] || []).length; (kids[s.id] || []).forEach(function (dv) { c += (kids[dv.id] || []).length; }); }); r.divisions = d; r.courses = c; }
    if (n.type === 'sector') { var cc = 0; (kids[id] || []).forEach(function (dv) { cc += (kids[dv.id] || []).length; }); r.courses = cc; }
    return (cache[id] = r);
  }

  function lessonStatus(lessonId) { var r = CLI.reviews[lessonId]; return (r && r.status) || 'needs_review'; }

  CLI.tax = {
    tiers: T.tiers, groups: T.groups || [], byId: byId, STATUS: STATUS, nice: nice,
    node: function (id) { return byId[id] || null; },
    parent: function (id) { return parent[id] ? byId[parent[id]] : null; },
    kids: function (id) { return kids[id] || []; },
    path: function (id) { var p = [], n = byId[id]; while (n) { p.unshift(n); n = parent[n.id] ? byId[parent[n.id]] : null; } return p; },
    href: function (id) { return '#/learn/' + id; },
    stats: stats,
    division: function (code) { return divByCode[code] || null; },
    topicOf: function (lessonId) { return lessonToTopic[lessonId] || null; },
    lessonOf: function (topicId) { var n = byId[topicId]; return n && n.lesson ? CLI.topics.filter(function (t) { return t.id === n.lesson; })[0] || null : null; },
    status: function (node) { if (node.type === 'worksheet') return 'planned'; return node.lesson ? lessonStatus(node.lesson) : 'planned'; },
    badge: function (st) { var s = STATUS[st] || STATUS.planned; return '<span class="st st-' + st + '" title="' + esc(s.tip) + '">' + esc(s.label) + '</span>'; },
    tierOf: function (id) { var p = CLI.tax.path(id); return p[0] || null; },
    groupsOfDivision: function (code) { return T.groups.filter(function (g) { return g.divisions.some(function (d) { return d.code === code; }); }); },
    allTopics: function () { return Object.keys(byId).filter(function (k) { return byId[k].type === 'topic'; }).map(function (k) { return byId[k]; }); }
  };
})();

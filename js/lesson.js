/* CLI lesson renderer: one lesson page with Low / Normal / High explanation depth.
   Used by the Learn view (knowledge-graph route) and by the Science subject view.
   Honesty rules: Low is the plain-words summary of the lesson; Normal is the full lesson;
   High adds deeper material only where it has been written (js/data/high-*.js). Otherwise the page says so. */
(function () {
  'use strict';
  var CLI = window.CLI, esc = CLI.esc, rich = CLI.rich;
  function arr(x) { return x == null ? [] : Array.isArray(x) ? x : [x]; }
  function diagramHTML(d) { try { return CLI.diagram(d); } catch (e) { console.error(e); return ''; } }
  function words(t) {
    var s = [t.simple || '', t.analogy || ''];
    arr(t.sections).forEach(function (x) { s.push(x.h || ''); arr(x.p).forEach(function (p) { s.push(p); }); arr(x.list).forEach(function (p) { s.push(p); }); arr(x.steps).forEach(function (p) { s.push(p); }); });
    return s.join(' ').split(/\s+/).length;
  }
  function mins(t) { return Math.max(3, Math.round(words(t) / 190)); }
  function crumbs(parts) {
    return '<nav class="crumbs" aria-label="Breadcrumb">' + parts.map(function (p, i) {
      return (i ? '<span class="sep">/</span>' : '') + (p.h ? '<a href="' + p.h + '">' + esc(p.t) + '</a>' : '<span aria-current="page">' + esc(p.t) + '</span>');
    }).join('') + '</nav>';
  }
  var DEPTH = [['low', 'Low'], ['normal', 'Normal'], ['high', 'High']];
  function sectionHTML(sec, id, withDiagram) {
    var h = '<section class="les-sec" id="' + id + '"><h2>' + esc(sec.h) + '</h2>';
    arr(sec.p).forEach(function (p) { h += '<p>' + rich(p) + '</p>'; });
    if (sec.list) h += '<ul>' + arr(sec.list).map(function (x) { return '<li>' + rich(x) + '</li>'; }).join('') + '</ul>';
    if (sec.steps) h += '<ol>' + arr(sec.steps).map(function (x) { return '<li>' + rich(x) + '</li>'; }).join('') + '</ol>';
    if (withDiagram && sec.diagram) h += '<div class="card flat diagram-card">' + diagramHTML(sec.diagram) + '</div>';
    return h + '</section>';
  }

  /* ctx: { crumbs:[{t,h}], prev:{t,h}|null, next:{t,h}|null, up:{t,h} } */
  CLI.renderLesson = function (el, t, ctx) {
    var s = CLI.subject(t.subject), tid = CLI.tax.topicOf(t.id);
    var depth = CLI.store.get('depth', 'normal'); if (depth !== 'low' && depth !== 'high') depth = 'normal';
    var high = CLI.high[t.id] || null;
    var status = CLI.tax.status({ type: 'topic', lesson: t.id });
    document.title = t.title + ' — CLI';
    if (tid) { CLI.ws.visit(tid); if (CLI.ws.prog.get(tid) === 'todo') CLI.ws.prog.set(tid, 'doing'); }
    CLI.store.set('last', { subject: t.subject, id: t.id, title: t.title, topic: tid });

    var hero = t.diagram || arr(t.diagrams)[0] || null;
    var extra = !t.diagram && arr(t.diagrams).length > 1 ? arr(t.diagrams).slice(1) : [], used = 0;
    var kws = arr(t.keywords), fs = arr(t.formulas), secs = arr(t.sections);
    var showFull = depth !== 'low';

    var body = '';
    if (showFull) {
      secs.forEach(function (sec, i) {
        var h = sectionHTML(sec, 'sec-' + i, false).replace(/<\/section>$/, '');
        if (sec.diagram) h += '<div class="card flat diagram-card">' + diagramHTML(sec.diagram) + '</div>';
        else if (extra[used] && i > 0) { h += '<div class="card flat diagram-card">' + diagramHTML(extra[used]) + '</div>'; used++; }
        body += h + '</section>';
      });
      while (extra[used]) { body += '<div class="card flat diagram-card">' + diagramHTML(extra[used]) + '</div>'; used++; }
    }
    var deeper = '';
    if (depth === 'high' && high) {
      deeper = '<div class="deeper"><div class="deeper-head"><span class="badge">Going deeper</span><p class="muted">Extra depth for the High level: derivations, assumptions and links to advanced ideas.</p></div>' +
        arr(high.sections).map(function (sec, i) { var h = sectionHTML(sec, 'hs-' + i, false).replace(/<\/section>$/, ''); if (sec.diagram) h += '<div class="card flat diagram-card">' + diagramHTML(sec.diagram) + '</div>'; return h + '</section>'; }).join('') +
        (arr(high.formulas).length ? '<section class="les-sec" id="hs-f"><h2>Deeper formulas</h2><div class="f-list">' + arr(high.formulas).map(function (f) { return '<div class="f-item"><div class="f-name">' + esc(f.name) + '</div><div class="f-tex">' + CLI.tex(f.tex) + '</div>' + (f.note ? '<div class="muted">' + rich(f.note) + '</div>' : '') + '</div>'; }).join('') + '</div></section>' : '') +
        '</div>';
    }
    var notes = {
      low: 'Short version: the big idea in plain words, with the key words. Switch to Normal for the full lesson.',
      normal: 'The full lesson: explanation, diagrams, key words, formulas and a self-check.',
      high: high ? 'The full lesson, plus a “Going deeper” section at the end.'
                 : 'The deeper High-level material for this topic has not been written yet (status: planned). This page shows the Normal lesson.'
    };
    var fshow = showFull ? fs : [];

    el.innerHTML = crumbs(ctx.crumbs) +
      '<article class="lesson sc' + s.c + '">' +
      '<header class="les-head"><div class="chips"><span class="badge">' + esc(s.name) + '</span><span class="badge plain">' + esc((CLI.level(t.level) || {}).name || t.level) + '</span><span class="badge plain">' + mins(t) + ' min read</span>' + CLI.tax.badge(status) + '</div>' +
      '<h1>' + esc(t.title) + '</h1><p class="lead">' + esc(t.tagline || '') + '</p>' +
      (tid ? '<div class="les-tools">' + CLI.ws.progressHTML(tid) + '</div>' : '') +
      '<div class="depth" role="group" aria-label="Explanation depth"><span class="depth-label">Explanation</span><span class="seg-group">' + DEPTH.map(function (d) {
        return '<button type="button" class="seg" data-d="' + d[0] + '" aria-pressed="' + (depth === d[0]) + '">' + d[1] + '</button>'; }).join('') +
      '</span></div><p class="muted small depth-note" aria-live="polite">' + esc(notes[depth]) + '</p></header>' +
      '<div class="les-grid"><div class="les-main">' +
      '<div class="simple-box"><span class="badge">In simple words</span><p>' + rich(t.simple) + '</p>' + (t.analogy ? '<p class="analogy"><strong>Think of it like this:</strong> ' + rich(t.analogy) + '</p>' : '') + '</div>' +
      (hero ? '<div class="card flat diagram-card hero-diagram">' + diagramHTML(hero) + '</div>' : '') +
      body + deeper +
      (kws.length ? '<section class="les-sec" id="sec-kw"><h2>Key words</h2><div class="chips" id="kw-chips">' + kws.map(function (k, i) { return '<button type="button" class="chip" data-k="' + i + '" aria-expanded="false">' + esc(k.w) + '</button>'; }).join('') + '</div><div class="kw-panel" id="kw-panel" aria-live="polite">Tap a word to see what it means.</div></section>' : '') +
      (fshow.length ? '<section class="les-sec" id="sec-f"><h2>Formulas</h2><div class="f-list">' + fshow.map(function (f) { return '<div class="f-item"><div class="f-name">' + esc(f.name) + '</div><div class="f-tex">' + CLI.tex(f.tex) + '</div>' + (f.note ? '<div class="muted">' + rich(f.note) + '</div>' : '') + '</div>'; }).join('') + '</div></section>' : '') +
      (arr(t.key).length ? '<section class="les-sec callout" id="sec-key"><h2>Remember</h2><ul>' + arr(t.key).map(function (k) { return '<li>' + rich(k) + '</li>'; }).join('') + '</ul></section>' : '') +
      (arr(t.check).length ? '<section class="les-sec" id="sec-check"><h2>Check yourself</h2>' + arr(t.check).map(function (c) { return '<details class="qa"><summary>' + rich(c.q) + '</summary><p>' + rich(c.a) + '</p></details>'; }).join('') + '</section>' : '') +
      (t.fun ? '<section class="les-sec fun"><span class="badge">Did you know?</span><p>' + rich(t.fun) + '</p></section>' : '') +
      (tid ? CLI.ws.panelHTML(tid) : '') +
      '<nav class="les-nav" aria-label="Lessons">' + (ctx.prev ? '<a class="btn" href="' + ctx.prev.h + '">← ' + esc(ctx.prev.t) + '</a>' : '<span></span>') + (ctx.next ? '<a class="btn primary" href="' + ctx.next.h + '">' + esc(ctx.next.t) + ' →</a>' : (ctx.up ? '<a class="btn" href="' + ctx.up.h + '">' + esc(ctx.up.t) + '</a>' : '')) + '</nav>' +
      '</div>' +
      '<aside class="les-toc" aria-label="On this page"><div class="card flat"><h3>On this page</h3><ul>' +
      (showFull ? secs.map(function (sec, i) { return '<li><button type="button" class="toc-link" data-t="sec-' + i + '">' + esc(sec.h) + '</button></li>'; }).join('') : '') +
      (deeper ? arr(high.sections).map(function (sec, i) { return '<li><button type="button" class="toc-link" data-t="hs-' + i + '">' + esc(sec.h) + '</button></li>'; }).join('') : '') +
      (kws.length ? '<li><button type="button" class="toc-link" data-t="sec-kw">Key words</button></li>' : '') + (fshow.length ? '<li><button type="button" class="toc-link" data-t="sec-f">Formulas</button></li>' : '') + (arr(t.check).length ? '<li><button type="button" class="toc-link" data-t="sec-check">Check yourself</button></li>' : '') +
      '</ul></div></aside></div></article>';

    if (tid) CLI.ws.bind(el, tid);
    el.querySelectorAll('.depth .seg').forEach(function (b) {
      b.addEventListener('click', function () { CLI.store.set('depth', b.dataset.d); var y = window.scrollY; CLI.renderLesson(el, t, ctx); window.scrollTo(0, y); var nb = el.querySelector('.depth .seg[data-d="' + b.dataset.d + '"]'); if (nb) nb.focus({ preventScroll: true }); });
    });
    el.querySelectorAll('.toc-link').forEach(function (b) { b.addEventListener('click', function () { var x = el.querySelector('#' + b.dataset.t); if (x) x.scrollIntoView({ behavior: 'smooth', block: 'start' }); }); });
    var panel = el.querySelector('#kw-panel'), vmap = {};
    CLI.allVocab().forEach(function (v) { vmap[v.w.toLowerCase()] = v; });
    if (panel) el.querySelector('#kw-chips').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-k]'); if (!b) return;
      el.querySelectorAll('#kw-chips .chip').forEach(function (c) { c.setAttribute('aria-pressed', c === b); c.setAttribute('aria-expanded', c === b); });
      var k = kws[+b.dataset.k], v = vmap[k.w.toLowerCase()];
      panel.innerHTML = '<strong>' + esc(k.w) + '</strong> — ' + rich(k.d) + (v ? ' <a href="#/vocabulary/' + encodeURIComponent(v.w) + '">Open in the dictionary →</a>' : '');
    });
  };
  CLI.lessonCrumbs = crumbs;
})();

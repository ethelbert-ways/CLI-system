/* End-to-end check of the Learn / My study / offline features in real Chromium.
   Usage: node tools/e2e.js <outDir>      (starts its own tiny static server for the offline test) */
const { chromium } = require('playwright'); const path = require('path'), fs = require('fs'), http = require('http');
const out = process.argv[2] || 'e2e-out'; fs.mkdirSync(out, { recursive: true });
const root = path.resolve(__dirname, '..');
const errs = [], notes = [];
const ok = (c, m) => { if (!c) errs.push('FAIL: ' + m); else notes.push('ok: ' + m); };

function serve() {
  const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
  return new Promise(res => { const s = http.createServer((req, rsp) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
    const f = path.join(root, p); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { rsp.writeHead(404); return rsp.end('nf'); }
    rsp.writeHead(200, { 'Content-Type': mime[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }); fs.createReadStream(f).pipe(rsp);
  }).listen(0, () => res(s)); });
}

(async () => {
  global.window = global; require(path.join(root, 'js/registry.js')); require(path.join(root, 'js/data/taxonomy.js'));
  const tx = CLI.taxonomy, find = n => { let r; (function w(x) { if (x.id === n) r = x; Object.values(x).forEach(v => Array.isArray(v) && v.forEach(c => c && c.id && w(c))); })({ tiers: [], sectors: [], id: 'root', t: tx.tiers }); return r; };
  const flat = []; tx.tiers.forEach(t => t.sectors.forEach(s => s.divisions.forEach(d => d.courses.forEach(c => { flat.push({ c, d }); }))));
  const course = flat.filter(x => x.c.id === 'c1.2.3-classical-mechanics-and-waves')[0].c;
  const lessonTopic = course.topics[1].id;                 /* Newton's Three Laws */
  const planned = flat[0].c.topics[0].id, ws = flat[0].c.worksheets[0].id;
  const extra = flat.map(x => x.c.topics).flat().filter(t => t.extra)[0].id;
  const routes = ['', 'learn', 'learn/t2', 'learn/t3', 'learn/s1.2', 'learn/d1.2.3', 'learn/' + course.id, 'learn/' + lessonTopic, 'learn/' + planned, 'learn/' + ws, 'learn/' + extra, 'learn/d2.5.1', 'learn/nope', 'study', 'science', 'science/physics', 'science/physics/newtons-laws', 'calculator', 'graphics', 'vocabulary', 'formulas/equations'];
  const b = await chromium.launch();

  /* 1. layout + console errors across sizes (file://) */
  for (const [name, vp, theme] of [['p320', { width: 320, height: 640 }, 'light'], ['p390d', { width: 390, height: 800 }, 'dark'], ['t820', { width: 820, height: 1100 }, 'light'], ['l1024', { width: 1024, height: 768 }, 'light'], ['d1280', { width: 1280, height: 800 }, 'dark'], ['w1920', { width: 1920, height: 1000 }, 'light']]) {
    const ctx = await b.newContext({ viewport: vp, hasTouch: vp.width < 900 }); const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(name + ' pageerror: ' + e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(name + ' console: ' + m.text()); });
    await p.addInitScript(t => { try { localStorage.setItem('cli.theme', JSON.stringify(t)); } catch (e) {} }, theme);
    for (const r of routes) {
      await p.goto('file://' + root + '/index.html#/' + r); await p.waitForTimeout(160);
      const ov = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (ov > 0) errs.push(`${name} /${r}: horizontal overflow ${ov}px`);
      const bad = await p.evaluate(() => /undefined|NaN|\[object/.test(document.getElementById('view').innerText) ? document.getElementById('view').innerText.match(/.{0,30}(undefined|NaN|\[object).{0,30}/)[0] : '');
      if (bad) errs.push(`${name} /${r}: suspicious text "${bad}"`);
      if (['p320', 'd1280', 't820'].includes(name) && ['', 'learn', 'learn/s1.2', 'learn/' + course.id, 'learn/' + lessonTopic, 'learn/' + planned, 'study'].includes(r)) await p.screenshot({ path: `${out}/${name}-${(r || 'home').replace(/[\/.]/g, '_').slice(-36)}.png` });
    }
    await ctx.close();
  }

  /* 2. behaviour */
  {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage();
    p.on('pageerror', e => errs.push('behaviour pageerror: ' + e.message));
    const go = async r => { await p.goto('file://' + root + '/index.html#/' + r); await p.waitForTimeout(150); };
    await go('learn');
    ok(await p.locator('.tier-tab[aria-current="page"]').innerText().then(t => /tier 1/i.test(t)), 'Learn opens on Tier 1');
    ok(await p.locator('.sector-card').count() === 7, 'Tier 1 shows 7 sectors');
    await p.fill('#learn-q', 'quadratic'); await p.waitForTimeout(100);
    ok(await p.locator('#learn-out .row').count() >= 1, 'search finds quadratic topics');
    await p.fill('#learn-q', 'zzzzqq'); await p.waitForTimeout(100);
    ok(/Nothing in the knowledge graph/.test(await p.locator('#learn-out').innerText()), 'empty search message');
    await go('learn/' + lessonTopic);
    ok(await p.locator('h1').first().innerText().then(t => /Newton/.test(t)), 'lesson page renders for a mapped topic');
    ok(await p.locator('.st-needs_review').count() >= 1, 'lesson shows Awaiting review');
    ok(await p.locator('.prog-ctl .seg[aria-pressed="true"]').innerText().then(t => /In progress/.test(t)), 'opening a lesson marks it In progress');
    await p.click('.depth .seg[data-d="low"]'); await p.waitForTimeout(100);
    ok(await p.locator('.les-sec[id^="sec-"]').count() <= 4 && await p.locator('#sec-0').count() === 0, 'Low hides the long sections');
    await p.click('.depth .seg[data-d="high"]'); await p.waitForTimeout(100);
    ok(/not been written yet|Going deeper/.test(await p.locator('.depth-note').innerText()), 'High is honest about its status');
    await go('learn/' + course.topics.filter(t => t.lesson === 'newtons-laws')[0].id); await p.click('.depth .seg[data-d="high"]'); await p.waitForTimeout(100);
    ok(await p.locator('.deeper .les-sec').count() === 5 && /Going deeper/.test(await p.locator('.deeper-head').innerText()), 'High shows authored Going deeper sections');
    ok(await p.locator('.deeper .tex-err, .deeper .katex-error').count() === 0, 'High formulas render without errors');
    await p.click('.depth .seg[data-d="normal"]'); await p.waitForTimeout(100);
    ok(await p.locator('#sec-0').count() === 1, 'Normal shows full sections');
    await p.click('.prog-ctl .seg[data-ps="done"]');
    await p.click('#ws-bm'); await p.fill('#ws-note', 'F = ma is the one to remember'); await p.waitForTimeout(700);
    await go('study');
    ok(/Newton/.test(await p.locator('#view').innerText()), 'My study lists the visited topic');
    ok(await p.locator('text=F = ma is the one to remember').count() >= 1, 'My study lists the note');
    ok(/1 completed/.test(await p.locator('#view').innerText()), 'My study counts the completed lesson');
    await p.fill('#task-t', 'Revise Ohm'); await p.fill('#task-d', '2020-01-01'); await p.click('#task-form button'); await p.waitForTimeout(100);
    ok(/Overdue/.test(await p.locator('.tasks').innerText()), 'overdue task flagged');
    /* export / import round trip */
    const data = await p.evaluate(() => JSON.stringify(Object.assign(CLI.ws.exportAll(), {})));
    await p.evaluate(() => { ['progress', 'bookmarks', 'notes'].forEach(k => CLI.store.set(k, {})); });
    const res = await p.evaluate(d => CLI.ws.importAll(JSON.parse(d)), data);
    ok(res.progress >= 1 && res.notes === 1 && res.bookmarks === 1, 'export/import round trip restores data');
    const kept = await p.evaluate(d => { const o = JSON.parse(d); const id = Object.keys(o.notes)[0]; CLI.ws.notes.set(id, 'newer local note'); const r = CLI.ws.importAll(o); return [r.kept, CLI.ws.notes.get(id)]; }, data);
    ok(kept[1] === 'newer local note', 'import never overwrites a newer local note');
    ok(await p.evaluate(() => { try { CLI.ws.importAll({ app: 'x' }); return false; } catch (e) { return true; } }), 'import rejects foreign files');
    await go('learn/' + planned);
    ok(/has not been written yet/.test(await p.locator('#view').innerText()), 'planned topic page is honest');
    await go('learn/' + ws);
    ok(/has not been written yet/.test(await p.locator('#view').innerText()), 'worksheet page is honest');
    await go('learn/d2.5.1');
    ok(/appears in more than one place/.test(await p.locator('#view').innerText()), 'division shows cross-link panel');
    /* global search finds planned topic and lesson */
    await go(''); await p.keyboard.press('Control+k'); await p.keyboard.type('Real Number Systems'); await p.waitForTimeout(120);
    ok(await p.locator('#search-results a').count() >= 1, 'global search finds a planned topic');
    await p.keyboard.press('Escape');
    await go('science/physics/newtons-laws');
    ok(/Newton/.test(await p.locator('h1').first().innerText()) && await p.locator('.prog-ctl').count() === 1, 'old science route still works and shares progress');
    ok(await p.locator('.prog-ctl .seg[aria-pressed="true"]').innerText().then(t => /Completed/.test(t)), 'science route shows the same Completed state');
    await ctx.close();
  }

  /* 3. offline (needs http for service workers) */
  {
    const srv = await serve(), port = srv.address().port, ctx = await b.newContext(); const p = await ctx.newPage();
    p.on('pageerror', e => errs.push('offline pageerror: ' + e.message));
    await p.goto(`http://localhost:${port}/index.html#/learn`); await p.waitForTimeout(400);
    await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(1500);
    const cached = await p.evaluate(async () => (await caches.keys()).filter(k => k.startsWith('cli-')).length);
    ok(cached === 1, 'service worker cached the site (' + cached + ' cache)');
    await p.reload(); await p.waitForTimeout(500);
    ok(await p.evaluate(() => !!navigator.serviceWorker.controller), 'page is controlled by the service worker');
    await ctx.setOffline(true);
    await p.reload(); await p.waitForTimeout(600);
    ok(await p.locator('.tier-tab').count() === 3, 'Learn works offline after reload');
    ok(await p.locator('#net-pill').isVisible(), 'offline pill shows');
    await p.goto(`http://localhost:${port}/index.html#/learn/${lessonTopic}`); await p.waitForTimeout(400);
    ok(await p.locator('.simple-box').count() === 1, 'a lesson opens offline');
    await p.goto(`http://localhost:${port}/index.html#/calculator`); await p.waitForTimeout(400);
    ok(await p.locator('.v-calc').count() >= 1, 'calculator opens offline');
    await p.screenshot({ path: out + '/offline.png' });
    await ctx.setOffline(false); srv.close(); await ctx.close();
  }
  await b.close();
  console.log(notes.join('\n')); console.log('\n' + (errs.length ? errs.join('\n') : 'NO FAILURES'));
  process.exit(errs.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });

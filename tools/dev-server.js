#!/usr/bin/env node
/* Local development / test server: serves the static site (with Vercel-style clean URLs) and the same API code that runs on Vercel.
   Usage: node tools/dev-server.js [port]       (default 3000; uses the in-memory store unless DATABASE_URL is set)
   Never used in production. Server-only folders (lib, api, migrations, tests, tools, .env*) are never served. */
'use strict';
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.apk': 'application/vnd.android.package-archive', '.txt': 'text/plain; charset=utf-8' };
const BLOCKED = /^\/(lib|api|migrations|tests|tools|node_modules|android|config|docs|\.git|\.env)(\/|$)|^\/\.env|\.md$/i;

function startDevServer(opts) {
  opts = opts || {};
  const { createContext } = require('../lib/context.js');
  const { handle, handlePaddleWebhook } = require('../lib/api/handler.js');
  const ctx = opts.ctx || createContext(opts.env ? { env: Object.assign({}, process.env, opts.env) } : undefined);
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost'); let p = decodeURIComponent(url.pathname);
      if (p === '/api' || p.startsWith('/api/')) {
        const chunks = []; for await (const c of req) chunks.push(c); const raw = Buffer.concat(chunks).toString('utf8');
        const headers = {}; for (const k of Object.keys(req.headers)) headers[k.toLowerCase()] = String(req.headers[k]);
        const r = p === '/api/webhooks/paddle' ? (req.method === 'POST' ? await handlePaddleWebhook(ctx, raw, headers) : { status: 405, headers: { 'content-type': 'application/json' }, body: { error: 'method_not_allowed' } })
          : await handle(ctx, { method: req.method, path: p.replace(/^\/api/, '') || '/', query: Object.fromEntries(url.searchParams), headers, rawBody: ['GET', 'HEAD', 'DELETE'].includes(req.method) ? '' : raw, ip: req.socket.remoteAddress || 'unknown' });
        res.writeHead(r.status, r.headers || { 'content-type': 'application/json' }); return res.end(r.body === undefined ? '' : JSON.stringify(r.body));
      }
      if (BLOCKED.test(p) && !/^\/\.well-known\//.test(p)) { res.writeHead(404); return res.end('Not found'); }
      let f = path.join(root, p);
      if (!f.startsWith(root)) { res.writeHead(403); return res.end('Forbidden'); }
      if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
      if (!fs.existsSync(f) && fs.existsSync(f + '.html')) f += '.html';              /* clean URLs */
      if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Not found'); }
      const h = { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' };
      res.writeHead(200, h); fs.createReadStream(f).pipe(res);
    } catch (e) { res.writeHead(500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: 'server_error' })); console.error(e); }
  });
  return new Promise((resolve) => server.listen(opts.port || 0, '127.0.0.1', () => resolve({ server, ctx, port: server.address().port, url: 'http://127.0.0.1:' + server.address().port, close: () => new Promise((r) => server.close(r)) })));
}
module.exports = { startDevServer };
if (require.main === module) {
  startDevServer({ port: Number(process.argv[2] || process.env.PORT || 3000) }).then((s) => {
    console.log('CLI dev server: ' + s.url + '   (store: ' + s.ctx.store.kind + ', billing: ' + s.ctx.billing.mode + ', email: ' + s.ctx.config.email.provider + ')');
    if (s.ctx.billing.mode !== 'sandbox' && s.ctx.billing.mode !== 'live') console.log('Payments are OFF (no sandbox credentials). Email goes to the local preview outbox.');
  });
}

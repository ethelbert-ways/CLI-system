// Catch-all JSON API: /api/<anything> except /api/webhooks/paddle (its own function so it receives the raw body).
import { createRequire } from 'node:module';
import { getContext, toResponse, clientIp } from './_shared.mjs';
const require = createRequire(import.meta.url);
const { handle } = require('../lib/api/handler.js');
async function run(request) {
  const url = new URL(request.url); const headers = {}; request.headers.forEach((v, k) => { headers[k.toLowerCase()] = v; });
  const rawBody = ['GET', 'HEAD', 'DELETE'].includes(request.method) ? '' : await request.text();
  const query = Object.fromEntries(url.searchParams.entries());
  return toResponse(await handle(getContext(), { method: request.method, path: url.pathname.replace(/^\/api/, '') || '/', query, headers, rawBody, ip: clientIp(request) }));
}
export const GET = run, POST = run, PUT = run, PATCH = run, DELETE = run;

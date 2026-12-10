// Paddle webhook receiver. request.text() gives the exact bytes Paddle signed; the body is never parsed or re-serialised before the signature is verified.
import { createRequire } from 'node:module';
import { getContext, clientIp } from '../_shared.mjs';
const require = createRequire(import.meta.url);
const { handlePaddleWebhook } = require('../../lib/api/handler.js');
export async function POST(request) {
  const raw = await request.text(); const headers = {}; request.headers.forEach((v, k) => { headers[k.toLowerCase()] = v; });
  const r = await handlePaddleWebhook(getContext(), raw, headers);
  return new Response(JSON.stringify(r.body), { status: r.status, headers: r.headers });
}
export function GET() { return new Response(JSON.stringify({ error: 'method_not_allowed' }), { status: 405, headers: { 'content-type': 'application/json', allow: 'POST' } }); }

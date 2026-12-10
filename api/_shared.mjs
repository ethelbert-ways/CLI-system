// Shared context for the Vercel functions. One context per warm instance. Uses web-standard Request/Response.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let ctx;
export function getContext() { if (!ctx) { const { createContext } = require('../lib/context.js'); ctx = createContext(); } return ctx; }
export function toResponse(r) { return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status, headers: r.headers }); }
export function clientIp(request) { const x = request.headers.get('x-forwarded-for'); return (x ? x.split(',')[0].trim() : request.headers.get('x-real-ip')) || 'unknown'; }

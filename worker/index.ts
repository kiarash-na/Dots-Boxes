// ─── Worker entry: health check, limits and the online lobby ───────────────
//
// The page itself is served as static assets. Only `/parties/*`, `/health` and
// addresses of files run this code (see `runWorkerFirst` in cloudflare.config.ts).

import { isRoom } from '../src/shared/protocol';
import { VISITOR_HEADER, visitorKey } from './visitor';

export { Lobby } from './lobby';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);
const LOBBY_PATH = /^\/parties\/lobby\/([^/]+)$/;

/** Browsers always send Origin on WebSocket handshakes: only our own page may connect. */
function isAllowedOrigin(origin: string, host: string): boolean {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  return url.host === host || LOCAL_HOSTS.has(url.hostname);
}

/**
 * A file, or a real 404 if there is none. Unknown addresses are answered with
 * index.html, and everything under /assets/ may be cached for a year: without
 * this check, asking for a file of another version (while a deploy spreads)
 * would leave a browser with a web page stored as its script. The same goes for
 * files that browsers and bots ask for unprompted, such as /favicon.ico.
 */
async function serveFile(request: Request, env: Env): Promise<Response> {
  const response = await env.ASSETS.fetch(request);
  if (!response.headers.get('Content-Type')?.startsWith('text/html')) return response;
  await response.body?.cancel();
  return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/health') return new Response('ok');
    if (!url.pathname.startsWith('/parties/')) return serveFile(request, env);

    // One lobby per game. Any other room name would spin up a stray Durable
    // Object, so only the known ones are routed. They are plain words, so the
    // path is compared as it is, without decoding.
    const room = url.pathname.match(LOBBY_PATH)?.[1];
    if (room === undefined || !isRoom(room)) return new Response('Not found', { status: 404 });

    const origin = request.headers.get('Origin');
    if (origin !== null && !isAllowedOrigin(origin, url.host)) {
      return new Response('Forbidden origin', { status: 403 });
    }

    // A page stuck in a reconnect loop must not keep the lobby busy.
    const visitor = visitorKey(request.headers.get('CF-Connecting-IP'));
    const { success } = await env.CONNECT_LIMIT.limit({ key: visitor });
    if (!success) {
      return new Response('Too many connections', { status: 429, headers: { 'Retry-After': '60' } });
    }
    request = new Request(request);
    request.headers.set(VISITOR_HEADER, visitor);

    return ctx.exports.Lobby.getByName(room, { locationHint: 'weur' }).fetch(request);
  },
} satisfies ExportedHandler<Env>;

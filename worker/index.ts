// ─── Worker entry: health check and the online lobby ───────────────────────
//
// The page itself is served as static assets. Only `/parties/*`, `/health` and
// `/assets/*` run this code (see `runWorkerFirst` in cloudflare.config.ts).

import { isRoom } from '../src/shared/protocol';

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
 * A build file by its hashed name. Unknown addresses are answered with
 * index.html, and everything under /assets/ may be cached for a year: without
 * this check, asking for a file of another version (while a deploy spreads)
 * would leave a browser with a web page stored as its script.
 */
async function serveBuildFile(request: Request, env: Env): Promise<Response> {
  const response = await env.ASSETS.fetch(request);
  if (!response.headers.get('Content-Type')?.startsWith('text/html')) return response;
  await response.body?.cancel();
  return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/health') return new Response('ok');
    if (url.pathname.startsWith('/assets/')) return serveBuildFile(request, env);

    // One lobby per game. Any other room name would spin up a stray Durable
    // Object, so only the known ones are routed. They are plain words, so the
    // path is compared as it is, without decoding.
    const room = url.pathname.match(LOBBY_PATH)?.[1];
    if (room === undefined || !isRoom(room)) return new Response('Not found', { status: 404 });

    const origin = request.headers.get('Origin');
    if (origin !== null && !isAllowedOrigin(origin, url.host)) {
      return new Response('Forbidden origin', { status: 403 });
    }

    // Every socket must get its own connection id, so the server picks it.
    // partysocket sends a `_pk` id and reuses it on every reconnect: a retry
    // that arrives before the server has noticed the old socket died would
    // share that socket's id, and the lobby would close the new connection
    // as the "stale" one — the player could never get back into their game.
    if (url.searchParams.has('_pk')) {
      url.searchParams.delete('_pk');
      request = new Request(url, request);
    }

    return ctx.exports.Lobby.getByName(room, { locationHint: 'weur' }).fetch(request);
  },
} satisfies ExportedHandler<Env>;

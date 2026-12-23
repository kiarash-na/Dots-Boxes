import { bindings, defineConfig, exports } from 'cf/config';
import * as entrypoint from './worker/index.ts' with { type: 'cf-worker' };

/** Files that browsers and bots ask for unprompted: a 404 unless they exist, not the page. */
const ASKED_BY_BROWSERS = [
  '/favicon.ico',
  '/apple-touch-icon*',
  '/manifest.json',
  '/site.webmanifest',
  '/sitemap.xml',
  '/.well-known/*',
];

export default defineConfig({
  accountId: '5b65685dcd28ce5fb3c29c6993a69cdf',
  worker: {
    name: 'dots-boxes-app',
    entrypoint,
    compatibilityDate: '2026-12-15',
    workersDev: true,
    previewUrls: false,
    assets: {
      notFoundHandling: 'single-page-application',
      runWorkerFirst: ['/parties/*', '/health', '/assets/*', ...ASKED_BY_BROWSERS],
    },
    env: {
      ASSETS: bindings.assets(),
      // New lobby connections per visitor. A reconnecting tab needs a handful a
      // minute; the room is for schools and offices that share one address.
      CONNECT_LIMIT: bindings.rateLimit({
        namespace: '7301',
        simple: { limit: 60, period: 60 },
      }),
    },
    exports: {
      Lobby: exports.durableObject({ storage: 'sqlite' }),
    },
    // The reconnect token is part of the WebSocket address, so query strings
    // must never reach the logs.
    observability: { enabled: true, redactQueryString: true },
  },
});

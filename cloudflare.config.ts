import { bindings, defineConfig, exports } from 'cf/config';
import * as entrypoint from './worker/index.ts' with { type: 'cf-worker' };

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
      runWorkerFirst: ['/parties/*', '/health', '/assets/*'],
    },
    env: {
      ASSETS: bindings.assets(),
    },
    exports: {
      Lobby: exports.durableObject({ storage: 'sqlite' }),
    },
    // The reconnect token is part of the WebSocket address, so query strings
    // must never reach the logs.
    observability: { enabled: true, redactQueryString: true },
  },
});

import path from 'node:path';
import { cloudflare } from '@cloudflare/vite-plugin';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    cloudflare({
      // test/restart.mjs runs its own server on throwaway storage.
      persistState: process.env.LOBBY_STATE_DIR ? { path: process.env.LOBBY_STATE_DIR } : true,
    }),
  ],
  server: {
    port: 3000,
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
});

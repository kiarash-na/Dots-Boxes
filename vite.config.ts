import path from 'node:path';
import { cloudflare } from '@cloudflare/vite-plugin';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const testState = process.env.LOBBY_STATE_DIR;

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    cloudflare({
      // The scripts in test/ run their own servers, each on throwaway storage.
      ...(testState && { persistState: { path: testState }, inspectorPort: false }),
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

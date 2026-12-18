import { defineConfig } from 'vite';

// `npm run dev:online` starts the game server too and sets SOLSTICE_API, so accounts,
// saves and the shared world work in development. Plain `npm run dev` plays solo.
const api = process.env.SOLSTICE_API;
export default defineConfig({
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    // The admin pages (/admin/login, /admin) are the game server's too.
    proxy: api
      ? {
          '/api': { target: api },
          '/admin': { target: api },
          '/ws': { target: api.replace(/^http/, 'ws'), ws: true },
        }
      : undefined,
  },
  build: {
    // The renderer is required as a unit. Cache it independently of game changes.
    chunkSizeWarningLimit: 650,
    rolldownOptions: {
      output: {
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [
            {
              name: 'model-loaders',
              test: /node_modules\/three\/examples\/jsm\/loaders/,
              priority: 10,
            },
            { name: 'three-addons', test: /node_modules\/three\/examples/, priority: 5 },
            { name: 'three', test: /node_modules\/three/, priority: 1 },
          ],
        },
      },
    },
  },
});

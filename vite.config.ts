import { defineConfig } from 'vite';

export default defineConfig({
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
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

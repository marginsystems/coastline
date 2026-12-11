import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    port: 5190,
    strictPort: true,
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'rapier', test: /node_modules\/@dimforge\/rapier3d/ },
            { name: 'three', test: /node_modules\/three/ },
          ],
        },
      },
    },
  },
});

import { defineConfig } from 'vite';
import { packBuiltPanorama } from './tools/pack-panorama.ts';

export default defineConfig({
  base: './',
  plugins: [{
    name: 'pack-panorama',
    apply: 'build',
    config: () => ({ define: { 'import.meta.env.PACKED_PANORAMA': 'true' } }),
    async writeBundle({ dir }) {
      if (!dir) throw new Error('Missing sky build directory');
      await packBuiltPanorama(dir);
    },
  }],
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

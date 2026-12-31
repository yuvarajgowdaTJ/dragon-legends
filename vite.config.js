import { defineConfig } from 'vite';

// V11.0: split the stable Three.js vendor code into its own chunk so
// returning players reuse the cached vendor file across game updates,
// and the game chunk stays small enough to parse quickly.
export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'three';
          return undefined;
        },
      },
    },
  },
});

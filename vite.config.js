/**
 * @fileoverview Vite build configuration for VENUIX stadium platform.
 * @see https://vitejs.dev/config/
 */
import { defineConfig } from 'vite';

export default defineConfig({
  root: '.',
  server: {
    port: 3000,
    open: true,
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
  test: {
    globals: true,
    environment: 'node',
  },
});

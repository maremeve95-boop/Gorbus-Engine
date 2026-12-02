import { defineConfig } from 'vite';
// Builds the standalone Gorbus Player (no editor UI) into dist-player/ with relative paths, then scripts/build-player.mjs
// writes manifest.json and copies it to dist/gorbus-player/ so the editor can package it into every export.
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist-player', emptyOutDir: true, target: 'es2022', sourcemap: false, chunkSizeWarningLimit: 4000, assetsInlineLimit: 0,
    rollupOptions: { input: 'src/player/player.js', output: { entryFileNames: 'player.js', chunkFileNames: 'chunks/[name]-[hash].js', assetFileNames: 'assets/[name]-[hash][extname]' } },
  },
});

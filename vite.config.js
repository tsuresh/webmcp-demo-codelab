import { defineConfig } from 'vite';

export default defineConfig({
  root: 'web',
  publicDir: false,
  // cssMinify off: the minifier does not know WebMCP's :tool-form-active pseudo-class yet.
  build: { outDir: '../dist', emptyOutDir: true, cssMinify: false },
});

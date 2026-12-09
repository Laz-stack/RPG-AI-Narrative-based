import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const shim = (name: string) => fileURLToPath(new URL(`./src/shims/${name}.ts`, import.meta.url));

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  // GitHub Pages serves the site under /<repo>/; relative paths work anywhere.
  base: './',
  resolve: {
    alias: {
      'node:fs': shim('fs'),
      'node:path': shim('path'),
      'node:url': shim('url'),
    },
  },
  build: { outDir: '../dist-web', emptyOutDir: true, target: 'es2022' },
  server: { host: true },
});

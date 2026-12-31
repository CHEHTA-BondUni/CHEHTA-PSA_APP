import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

/** Custom functions run in a non-module JS runtime: emit a single classic IIFE script plus metadata. */
export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    lib: { entry: resolve(__dirname, 'src/functions/functions.ts'), name: 'ChehtaPsaFunctions', formats: ['iife'], fileName: () => 'functions.js' },
  },
  plugins: [{
    name: 'emit-functions-assets',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'functions.json', source: readFileSync(resolve(__dirname, 'src/functions/functions.json'), 'utf8') });
      this.emitFile({
        type: 'asset', fileName: 'functions.html',
        source: '<!doctype html><html><head><meta charset="UTF-8" />' +
          '<script src="https://appsforoffice.microsoft.com/lib/1/hosted/custom-functions-runtime.js"></script>' +
          '<script src="functions.js"></script></head><body></body></html>\n',
      });
    },
  }],
});

/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Multi-page static build: deployable to GitHub Pages / Cloudflare Pages (no backend).
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    outDir: 'dist',
    rollupOptions: {
      input: {
        taskpane: resolve(__dirname, 'taskpane.html'),
        commands: resolve(__dirname, 'commands.html'),
        results: resolve(__dirname, 'results.html'),
        correlation: resolve(__dirname, 'correlation.html'),
      },
    },
  },
  server: { port: 3000 },
  test: { environment: 'jsdom', globals: true, include: ['tests/**/*.test.ts'] },
});

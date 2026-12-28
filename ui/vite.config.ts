import { readFileSync } from 'node:fs';
import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';

const version = readFileSync(new URL('../VERSION', import.meta.url), 'utf8').trim();
export default defineConfig({
  base: './',
  plugins: [preact()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  build: { target: 'es2021', assetsInlineLimit: 0, cssTarget: 'chrome87', modulePreload: { polyfill: false } },
});

import { defineConfig, normalizePath } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const backendSrc = path.resolve(here, '../backend/src');
const demoDir = path.resolve(here, 'src/demo');

// In "demo" mode (npm run build:demo) the backend routes are bundled into the page and run
// in the browser. These swaps replace the Node-only pieces with browser versions.
// Paths are normalised so each module is bundled exactly once (Windows uses backslashes).
function browserBackend() {
  return {
    name: 'foodbridge-browser-backend',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source === 'node:crypto') return normalizePath(path.join(demoDir, 'crypto.browser.js'));
      if (source === 'node:url') return normalizePath(path.join(demoDir, 'url.browser.js'));
      if (source === './db.js' && importer && path.resolve(path.dirname(importer)) === backendSrc) {
        return normalizePath(path.join(demoDir, 'db.browser.js'));
      }
      return null;
    },
  };
}

export default defineConfig(({ mode }) => {
  const demo = mode === 'demo';
  return {
    plugins: [react(), ...(demo ? [browserBackend()] : [])],
    // Read by the app as import.meta.env.VITE_DEMO to switch on the in-browser backend.
    define: { 'import.meta.env.VITE_DEMO': JSON.stringify(demo ? 'true' : 'false') },
    // The demo is served from a GitHub Pages sub-path, so asset URLs must be relative.
    base: demo ? './' : '/',
    build: {
      target: 'es2022', // the demo's database loads with top-level await
      outDir: demo ? '../docs' : 'dist',
      emptyOutDir: true,
    },
    server: {
      port: 5173,
      proxy: { '/api': 'http://localhost:4000' },
      fs: { allow: ['..'] },
    },
  };
});

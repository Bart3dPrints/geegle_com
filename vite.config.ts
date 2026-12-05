import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The deployed build is served from a web origin. `GEEGLE_LOCAL_BUILD=1`
// (`npm run build:local`) and `--mode offline` (`npm run build:offline`) both
// produce a copy that also runs when index.html is opened directly from disk
// (file://): relative asset URLs, one classic (non-module) script, and no
// code-splitting, because a file:// page cannot load ES modules or
// root-absolute paths. The offline build inlines its assets into one document,
// so it skips copying the large asset tree.
/**
 * Cross-origin isolation for the whole document.
 *
 * The bundled GUST applications (public/apps/gust/*.html) initialise
 * libcurl (curl.wasm), which needs SharedArrayBuffer. SharedArrayBuffer is
 * only exposed to a cross-origin isolated document, and a document is isolated
 * only when it sends `Cross-Origin-Embedder-Policy` and its parent is isolated
 * too — so the top-level shell must send both headers. Without them the GUST
 * player stopped at "Initializing…" and never reached its destination.
 *
 * `credentialless` is deliberate: public cross-origin subresources (the web
 * fonts) keep loading without credentials, while every credentialed call
 * (accounts, cloud saves) still uses ordinary CORS and keeps its cookies.
 */
export const CROSS_ORIGIN_ISOLATION = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'credentialless',
  // A cross-origin frame is a subresource like any other: once the shell is
  // isolated with COEP, the browser refuses to render a cross-origin document
  // that does not offer CORP (`ERR_BLOCKED_BY_RESPONSE`). This only says
  // other origins may embed these files; it grants nothing else.
  'Cross-Origin-Resource-Policy': 'cross-origin',
};

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const offline = mode === 'offline';
  const localBuild = process.env.GEEGLE_LOCAL_BUILD === '1' || offline;
  return {
    plugins: [react()],
    base: localBuild ? './' : '/',
    optimizeDeps: {
      exclude: ['lucide-react'],
      // Vite's default dependency scan globs every HTML file under the project
      // root, including the several thousand standalone game documents in
      // `public/games/`. Their relative script imports resolve against the
      // game's own folder, not the app, so the optimizer reported hundreds of
      // missing dependencies and then stopped answering pre-transform
      // requests: `npm run dev` served a blank page. The app has exactly one
      // entry document, so name it instead of globbing.
      entries: ['index.html'],
    },
    ...(offline ? { publicDir: false } : {}),
    build: offline
      ? {
          outDir: '.offline-build',
          emptyOutDir: true,
          modulePreload: false,
          cssCodeSplit: false,
          assetsInlineLimit: 0,
          rollupOptions: {
            output: {
              inlineDynamicImports: true,
              entryFileNames: 'assets/app.js',
              assetFileNames: 'assets/[name][extname]',
            },
          },
        }
      : localBuild
        ? {
            modulePreload: false,
            cssCodeSplit: false,
            rollupOptions: {
              output: {
                format: 'iife',
                inlineDynamicImports: true,
                entryFileNames: 'assets/[name].js',
                assetFileNames: 'assets/[name].[ext]',
              },
            },
          }
        : undefined,
    preview: { headers: CROSS_ORIGIN_ISOLATION },
    server: {
      // The bundled GUST applications initialise libcurl (curl.wasm), which
      // needs SharedArrayBuffer, and SharedArrayBuffer only exists in a
      // cross-origin isolated document. Isolation is inherited from the
      // top-level document, so the shell has to send these headers; without
      // them GUST stayed at "Initializing…" forever. `credentialless` keeps
      // public cross-origin subresources (fonts) loading without credentials
      // instead of failing the whole interface under `require-corp`.
      headers: CROSS_ORIGIN_ISOLATION,
      proxy: {
        '/api': {
          target: 'http://localhost:3000',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api/, ''),
        },
      },
    },
  };
});

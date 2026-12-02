import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // `file://` cannot fetch ES-module chunks or run a service worker. The
  // offline build therefore collapses every lazy import into one chunk, keeps
  // public assets out of the build (they are used in place under ./public) and
  // writes the script/CSS into one HTML file in scripts/build-offline.mjs.
  const offline = mode === 'offline';
  return {
    base: offline ? './' : '/',
    plugins: [react()],
    optimizeDeps: {
      exclude: ['lucide-react'],
    },
    ...(offline ? { publicDir: false } : {}),
    server: {
      proxy: {
        '/api': {
          target: 'http://localhost:3000',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api/, ''),
        },
      },
    },
    build: offline
      ? {
          outDir: '.offline-build',
          emptyOutDir: true,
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
      : undefined,
  };
});

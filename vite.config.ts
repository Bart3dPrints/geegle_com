import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The deployed build is served from a web origin. `GEEGLE_LOCAL_BUILD=1`
// (`npm run build:local`) and `--mode offline` (`npm run build:offline`) both
// produce a copy that also runs when index.html is opened directly from disk
// (file://): relative asset URLs, one classic (non-module) script, and no
// code-splitting, because a file:// page cannot load ES modules or
// root-absolute paths. The offline build inlines its assets into one document,
// so it skips copying the large asset tree.
// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const offline = mode === 'offline';
  const localBuild = process.env.GEEGLE_LOCAL_BUILD === '1' || offline;
  return {
    plugins: [react()],
    base: localBuild ? './' : '/',
    optimizeDeps: {
      exclude: ['lucide-react'],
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
    server: {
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

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The deployed build is served from a web origin. `GEEGLE_LOCAL_BUILD=1`
// produces a copy that also runs when index.html is opened directly from disk
// (file://): relative asset URLs, one classic (non-module) script, and no
// code-splitting, because a file:// page cannot load ES modules or
// root-absolute paths.
const localBuild = process.env.GEEGLE_LOCAL_BUILD === '1';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  base: localBuild ? './' : '/',
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
  build: localBuild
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
});

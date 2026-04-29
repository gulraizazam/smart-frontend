import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const apiTarget = env.VITE_API_PROXY_TARGET ?? 'http://localhost:8000';

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    server: {
      port: 5173,
      strictPort: true,
      // Proxy /api → Laravel during dev so the browser sees a single origin
      // (no CORS preflight overhead for the local dev loop). Override via
      // VITE_API_PROXY_TARGET in .env.local.
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: true,
          secure: false,
        },
      },
    },
    build: {
      // Build into the project's own dist/. `npm run deploy:laravel` copies
      // dist/* into the Laravel repo's public/admin-v2/ so the SPA stays
      // mounted at that path without the two repos sharing a working tree.
      outDir: 'dist',
      emptyOutDir: true,
      assetsDir: 'assets',
      rollupOptions: {
        output: {
          // Split heavy single-feature libs into their own chunks so the
          // shared vendor bundle stays slim. Routes that don't touch these
          // libs never download them.
          manualChunks: {
            recharts: ['recharts'],
            tiptap: [
              '@tiptap/react',
              '@tiptap/starter-kit',
              '@tiptap/extension-placeholder',
            ],
            dnd: ['@dnd-kit/core', '@dnd-kit/sortable', '@dnd-kit/utilities'],
          },
        },
      },
    },
    base: mode === 'production' ? '/admin-v2/' : '/',
  };
});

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
      // Proxy /api and /sanctum → Laravel during dev so the browser
      // sees a single origin (no CORS preflight overhead for the local
      // dev loop). Override via VITE_API_PROXY_TARGET in .env.local. In
      // prod the SPA (crm3.cutera.pk) calls the API cross-origin via
      // VITE_API_BASE_URL (api.cutera.pk).
      //
      // `/sanctum` is required in cookie-mode: api.ts calls
      // `/sanctum/csrf-cookie` to seed the XSRF-TOKEN cookie before
      // every mutating write. Without this proxy entry the request hits
      // Vite's static handler in dev, returns HTML, no cookie is set,
      // and Laravel rejects the next POST/PATCH/DELETE with HTTP 419.
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: true,
          secure: false,
        },
        '/sanctum': {
          target: apiTarget,
          changeOrigin: true,
          secure: false,
        },
      },
    },
    build: {
      // Build into the project's own dist/. The standalone host
      // (crm3.cutera.pk) is served from this dist/ via the Bitbucket
      // pipeline's FTP deploy.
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
    // Build-time provenance stamp. scripts/deploy-crm3.sh sets VITE_COMMIT to
    // the git short SHA before `npm run build`, so the live SPA can answer
    // "what commit is this?" in one glance (sidebar footer) and the deploy
    // script can verify the upload via dist/version.json. A plain local build
    // (not through the gated deploy script) stamps 'dev' — itself a useful
    // "this wasn't deployed through the sanctioned path" signal.
    define: {
      __APP_COMMIT__: JSON.stringify(process.env.VITE_COMMIT ?? 'dev'),
    },
    // Served at the domain root on the standalone host (crm3.cutera.pk).
    // Override via VITE_BASE_PATH at build time only if ever mounted under
    // a sub-path again.
    base: env.VITE_BASE_PATH ?? '/',
  };
});

import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';
import { sentryVitePlugin } from '@sentry/vite-plugin';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const apiTarget = env.VITE_API_PROXY_TARGET ?? 'http://localhost:8000';

  // Source-map upload to Sentry is a BUILD-TIME step gated on these secrets
  // (set in the deploy/CI env, never committed). Without them the build is
  // unchanged: minified, no maps emitted, nothing uploaded.
  const sentryAuthToken = process.env.SENTRY_AUTH_TOKEN;
  const uploadSourceMaps = Boolean(
    sentryAuthToken && process.env.SENTRY_ORG && process.env.SENTRY_PROJECT,
  );

  return {
    plugins: [
      react(),
      tailwindcss(),
      // Emits + uploads source maps, then deletes them so dist/ never ships a
      // .map (no source/IP leak). Active only when the build secrets are present.
      ...(uploadSourceMaps
        ? sentryVitePlugin({
            org: process.env.SENTRY_ORG,
            project: process.env.SENTRY_PROJECT,
            authToken: sentryAuthToken,
            release: { name: process.env.VITE_COMMIT },
            sourcemaps: { filesToDeleteAfterUpload: ['./dist/**/*.map'] },
            telemetry: false,
          })
        : []),
    ],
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
      // prod the SPA (portal.smartaesthetics.pk) calls the API cross-origin via
      // VITE_API_BASE_URL (portal.alluraesthetics.pk).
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
      // (portal.smartaesthetics.pk) is served from this dist/ via the Bitbucket
      // pipeline's FTP deploy.
      outDir: 'dist',
      emptyOutDir: true,
      assetsDir: 'assets',
      // 'hidden' = emit maps but no `//# sourceMappingURL` in the bundles; the
      // Sentry plugin uploads then deletes them, so prod serves no source maps.
      sourcemap: uploadSourceMaps ? 'hidden' : false,
      // No manualChunks: hand-pinning libs into named chunks wires them into
      // the entry's modulepreload graph even when only lazy routes import
      // them (recharts + tiptap were preloaded on /login because of this).
      // Rollup's automatic chunking already gives each heavy lib a shared
      // chunk that loads with the first route that needs it — and only then.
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
    // Served at the domain root on the standalone host (portal.smartaesthetics.pk).
    // Override via VITE_BASE_PATH at build time only if ever mounted under
    // a sub-path again.
    base: env.VITE_BASE_PATH ?? '/',
  };
});

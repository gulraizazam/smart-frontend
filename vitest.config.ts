import { defineConfig, configDefaults } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  // Mirror vite.config.ts's build-provenance define. Vitest uses THIS config,
  // not vite.config.ts, so without this the `__APP_COMMIT__` referenced in the
  // shell (sidebar footer) is undefined at render and component tests throw.
  define: {
    __APP_COMMIT__: JSON.stringify(process.env.VITE_COMMIT ?? 'dev'),
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    // Playwright e2e specs live in tests/ and import @playwright/test — they
    // must run via `npx playwright test`, not Vitest. Without this exclude,
    // Vitest's default *.spec.ts glob picks them up and explodes on the
    // mismatched test runner.
    exclude: [...configDefaults.exclude, 'tests/**'],
    // The api client supports cookie / bearer / passport auth modes; these
    // unit tests assert bearer-mode behaviour (Authorization header, no
    // CSRF preflight on writes), so pin the mode here. Production code
    // still defaults to cookie via the same import.meta.env.VITE_AUTH_MODE.
    env: {
      VITE_AUTH_MODE: 'bearer',
    },
    coverage: {
      provider: 'v8',
      // lcov feeds scripts/diff-cover.sh (changed-line gate); json/html for humans.
      // No global threshold on purpose: diff-coverage is the forward ratchet, and
      // mutation testing (stryker.config.json) is the teeth on critical modules --
      // a retroactive global % would only punish pre-existing untested code.
      reporter: ['text', 'html', 'lcov', 'json'],
      include: ['src/lib/**', 'src/components/**', 'src/routes/**'],
      exclude: ['**/*.d.ts', 'src/test/**', 'src/main.tsx'],
    },
  },
});

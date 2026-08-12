import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright config for the Smart Aesthetics SPA QA suite.
 *
 * Tests hit the SPA at its domain root — default the Vite dev server
 * (`http://localhost:5173`), which proxies `/api` to the backend; override
 * with `SMART_QA_BASEURL` (or the legacy `CUTERA_QA_BASEURL`, kept as a
 * fallback so existing dev exports keep working). Bearer-mode projects
 * inject a Sanctum PAT into `sessionStorage` before navigation (so the SPA
 * under test must be built with `VITE_AUTH_MODE=bearer`). Mint a token
 * ahead of each run via `php artisan tinker --execute "echo
 * App\\Models\\User::find(X)->createToken('qa',['*'],now()->addMinutes(30))->plainTextToken;"`
 * and export it as `SMART_QA_TOKEN=…` (legacy `CUTERA_QA_TOKEN` also works)
 * before `npx playwright test`.
 */
export default defineConfig({
  testDir: './tests/qa',
  timeout: 30_000,
  expect: { timeout: 8_000 },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: process.env.SMART_QA_BASEURL ?? process.env.CUTERA_QA_BASEURL ?? 'http://localhost:5173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    actionTimeout: 8_000,
    navigationTimeout: 15_000,
    ignoreHTTPSErrors: true,
  },
  projects: [
    {
      name: 'desktop',
      testIgnore: /services-cookie\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'mobile',
      testIgnore: /services-cookie\.spec\.ts/,
      use: { ...devices['Pixel 7'] },
    },

    /* Cookie-mode project — runs `tests/qa/services-cookie.spec.ts`
       only, against a SPA built with `VITE_AUTH_MODE=cookie`. Each
       test does its own UI login; the suite is structured as two
       tests (foundation + long-form) so we stay well under the
       `/api/login` throttle:5,1 budget. */
    {
      name: 'cookie',
      testMatch: /services-cookie\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
      },
    },
  ],
});

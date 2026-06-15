// test-sync: no-subject — behaviour-scoped test (covers a feature flow, not one source file)
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Route components must be code-split: every page in src/routes/ is loaded
 * via lazy(() => import(...)), so the entry bundle (what /login downloads
 * over slow clinic connections) carries no page code beyond the login form.
 *
 * Login is the one deliberate exception — it IS the entry experience and
 * eager-loading it avoids a spinner before the form paints.
 *
 * Regression history: eleven routes were imported statically (2026-06-10),
 * dragging ~950KB extra into the entry payload and pushing /login to 7-8s
 * on production's degraded network path. The byte-size side of this is
 * gated at build time by scripts/check-entry-budget.mjs; this test pins the
 * source convention so the regression is caught at `npm test`, before a build.
 */
describe('route code-splitting', () => {
  const source = readFileSync(resolve(__dirname, 'main.tsx'), 'utf8');

  it('imports no route statically except login', () => {
    const staticRouteImports = [...source.matchAll(/^import\s+\w+\s+from\s+'@\/routes\/([^']+)';?$/gm)]
      .map((m) => m[1])
      .filter((route) => route !== 'login');

    expect(
      staticRouteImports,
      `These routes are eagerly imported in main.tsx and will bloat the /login payload — use the lazy(() => import(...)) pattern instead: ${staticRouteImports.join(', ')}`,
    ).toEqual([]);
  });

  it('keeps login eager so the entry point paints without a loading flash', () => {
    expect(source).toMatch(/^import\s+LoginPage\s+from\s+'@\/routes\/login';$/m);
  });
});

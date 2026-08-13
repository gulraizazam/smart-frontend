import { describe, expect, it } from 'vitest';
import { DASHBOARD_PERMS, DASHBOARD_TAB_GATES, tabHasAccess } from './permissions';

/**
 * FDM dashboard tab was retired 2026-08-10 (product ask). The whole set
 * of FDM-side dashboard permission mappings came out of `DASHBOARD_PERMS`
 * and `DASHBOARD_TAB_GATES` since nothing on the SPA consumes them any
 * more. Backend permission rows stay live (additive vs crm2 and still
 * used by the FDM cash page + future tools). These tests pin the
 * SPA-side removal — the `fdm` key must NOT come back to DASHBOARD_PERMS
 * without an explicit product decision.
 */
describe('dashboard permission tabs (post-FDM removal)', () => {
  it('exposes exactly the three active tabs (overview / practitioners / marketing)', () => {
    expect(Object.keys(DASHBOARD_TAB_GATES).sort()).toEqual(
      ['marketing', 'overview', 'practitioners'],
    );
    expect(Object.keys(DASHBOARD_PERMS).sort()).toEqual(
      ['marketing', 'overview', 'practitioners'],
    );
  });

  it('does not carry an fdm key on DASHBOARD_PERMS (retired 2026-08-10)', () => {
    expect((DASHBOARD_PERMS as Record<string, unknown>).fdm).toBeUndefined();
    expect((DASHBOARD_TAB_GATES as Record<string, unknown>).fdm).toBeUndefined();
  });

  it('tabHasAccess returns true when the user holds any single panel gate in the tab', () => {
    expect(tabHasAccess(['dashboard.overview.stats.view'], 'overview')).toBe(true);
    expect(tabHasAccess(['dashboard.marketing.leads_overview.view'], 'marketing')).toBe(true);
    expect(tabHasAccess(['dashboard.practitioners.list.view'], 'practitioners')).toBe(true);
  });

  it('tabHasAccess returns false when the user holds only unrelated gates', () => {
    expect(tabHasAccess(['some.unrelated.perm'], 'overview')).toBe(false);
    expect(tabHasAccess(['dashboard.overview.stats.view'], 'marketing')).toBe(false);
  });

  it('tabHasAccess fails open when permissions is undefined (legacy install)', () => {
    expect(tabHasAccess(undefined, 'overview')).toBe(true);
    expect(tabHasAccess(undefined, 'marketing')).toBe(true);
    expect(tabHasAccess(undefined, 'practitioners')).toBe(true);
  });
});

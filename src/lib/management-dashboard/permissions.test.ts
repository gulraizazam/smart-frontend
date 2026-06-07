import { describe, expect, it } from 'vitest';
import { DASHBOARD_PERMS, DASHBOARD_TAB_GATES, tabHasAccess } from './permissions';

/**
 * The FDM "Today's Activities" panel gate must match the backend permission
 * name exactly — a drift here silently hides the panel (fail-closed). Pins
 * the contract on the SPA side; the backend seeder test pins it server-side.
 */
describe('dashboard FDM permissions', () => {
  it("exposes the Today's Activities gate matching the backend permission", () => {
    expect(DASHBOARD_PERMS.fdm.todayActivities).toBe('dashboard.fdm.today_activities.view');
    expect(DASHBOARD_TAB_GATES.fdm).toContain('dashboard.fdm.today_activities.view');
  });

  it('grants FDM tab access to a user holding only the gate', () => {
    expect(tabHasAccess(['dashboard.fdm.today_activities.view'], 'fdm')).toBe(true);
    expect(tabHasAccess(['dashboard.overview.stats.view'], 'fdm')).toBe(false);
  });
});

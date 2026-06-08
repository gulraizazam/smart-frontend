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

  it('drops the removed panels (Utilization, New-vs-Returning, Retention Cohorts, Capacity Heatmap, Today Status Board, No-Show Trend, Target Pacing) from the FDM gate', () => {
    // Those panels were removed from the FDM tab, so their fdm permission keys
    // came out of DASHBOARD_PERMS.fdm and no longer gate the tab. (The backend
    // permission rows stay — additive vs crm2.) Re-adding any key fails this.
    for (const removed of [
      'dashboard.fdm.utilization.view',
      'dashboard.fdm.new_returning.view',
      'dashboard.fdm.retention_cohorts.view',
      'dashboard.fdm.utilization_heatmap.view',
      'dashboard.fdm.today_status_board.view',
      'dashboard.fdm.no_show_trend.view',
      'dashboard.fdm.target_pacing.view',
    ]) {
      expect(DASHBOARD_TAB_GATES.fdm).not.toContain(removed);
    }
    // A user holding ONLY a removed gate no longer gets FDM-tab access.
    expect(tabHasAccess(['dashboard.fdm.utilization.view'], 'fdm')).toBe(false);
  });
});

/**
 * Per-panel permission gates for the Management Dashboard. Mirrors the
 * `dashboard.<tab>.<panel>.view` rows seeded by
 * `2026_04_28_080000_add_management_dashboard_tab_permissions.php`.
 *
 * Tabs are visible only when the user has at least one panel
 * permission inside that tab — see `tabHasAccess` below. Panels render
 * via `<Gated gate={...}>` (see `permission-gated.tsx`).
 *
 * Single source of truth on the SPA — keep names in sync with the
 * migration. If a name drifts, the gate silently denies (UI hides),
 * which is the correct fail-closed direction.
 */

export const DASHBOARD_PERMS = {
  overview: {
    stats: 'dashboard.overview.stats.view',
    todayActivities: 'dashboard.overview.today_activities.view',
    cashFlow: 'dashboard.overview.cash_flow.view',
    genderRevenue: 'dashboard.overview.gender_revenue.view',
    salesMomentum: 'dashboard.overview.sales_momentum.view',
    avgValues: 'dashboard.overview.avg_values.view',
    newReturning: 'dashboard.overview.new_returning.view',
    clientRetention: 'dashboard.overview.client_retention.view',
    atRisk: 'dashboard.overview.at_risk.view',
    retentionCohorts: 'dashboard.overview.retention_cohorts.view',
    branchFeedback: 'dashboard.overview.branch_feedback.view',
    utilization: 'dashboard.overview.utilization.view',
    utilizationHeatmap: 'dashboard.overview.utilization_heatmap.view',
    arrivalRate: 'dashboard.overview.arrival_rate.view',
  },
  practitioners: {
    list: 'dashboard.practitioners.list.view',
  },
  marketing: {
    // Legacy panels (kept alongside the new leads dashboard until the
    // retired-panel cleanup pass — see the plan file's "open items").
    serviceInterest: 'dashboard.marketing.service_interest.view',
    leadConversion: 'dashboard.marketing.lead_conversion.view',
    serviceCategoryTrend: 'dashboard.marketing.service_category_trend.view',
    salesConcentration: 'dashboard.marketing.sales_concentration.view',
    // Leads reporting dashboard (new panels — seeded by
    // 2026_08_04_140200_add_leads_dashboard_permissions).
    leadsOverview: 'dashboard.marketing.leads_overview.view',
    leadsLeaderboard: 'dashboard.marketing.leads_leaderboard.view',
    leadsRevenue: 'dashboard.marketing.leads_revenue.view',
    leadsFunnel: 'dashboard.marketing.leads_funnel.view',
  },
  fdm: {
    cash: 'dashboard.fdm.cash.view',
    todayActivities: 'dashboard.fdm.today_activities.view',
    stats: 'dashboard.fdm.stats.view',
    genderRevenue: 'dashboard.fdm.gender_revenue.view',
    salesMomentum: 'dashboard.fdm.sales_momentum.view',
    avgValues: 'dashboard.fdm.avg_values.view',
    arrivalRate: 'dashboard.fdm.arrival_rate.view',
    atRisk: 'dashboard.fdm.at_risk.view',
    clientRetention: 'dashboard.fdm.client_retention.view',
    branchFeedback: 'dashboard.fdm.branch_feedback.view',
  },
} as const;

/** Flat list of all panel gates per tab — used for "any permission in this tab" checks. */
export const DASHBOARD_TAB_GATES: Record<'overview' | 'practitioners' | 'marketing' | 'fdm', readonly string[]> = {
  overview: Object.values(DASHBOARD_PERMS.overview),
  practitioners: Object.values(DASHBOARD_PERMS.practitioners),
  marketing: Object.values(DASHBOARD_PERMS.marketing),
  fdm: Object.values(DASHBOARD_PERMS.fdm),
};

/**
 * True iff the user has at least one panel permission in the tab.
 * Used to auto-hide tab triggers when nothing inside is visible.
 */
export function tabHasAccess(
  permissions: readonly string[] | undefined,
  tab: keyof typeof DASHBOARD_TAB_GATES,
): boolean {
  // Same fail-open rule as `hasPermission` (legacy installs that don't
  // serialize permissions yet should default to "see everything").
  if (!permissions) return true;
  const gates = DASHBOARD_TAB_GATES[tab];
  return gates.some((g) => permissions.includes(g));
}

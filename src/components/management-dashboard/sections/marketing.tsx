import { LeadsOverviewKpiRow } from '../panels/leads-overview-kpi-row';
import { LeadsOverTimePanel } from '../panels/leads-over-time-panel';
import { LeadsSplitByPanel } from '../panels/leads-split-by-panel';
import { LeadsFunnelPanel } from '../panels/leads-funnel-panel';
import { LeadsTimeMetricsPanel } from '../panels/leads-time-metrics-panel';
import { LeadsRevenuePanel } from '../panels/leads-revenue-panel';
import { LeadsAgentLeaderboardPanel } from '../panels/leads-agent-leaderboard-panel';

/**
 * Marketing tab — Leads reporting dashboard (phase 1).
 *
 * Replaces the previous specialty panels (service-interest, lead-deepdive,
 * service-category-trend, revenue-concentration) with a leads-first view a
 * marketing manager can open every morning:
 *
 *   1. KPI row              — total / converted / conversion% / junk / revenue
 *   2. Leads over time      — 5-series line chart (bucket auto-scales)
 *   3. Split-by             — ViewToggle: status / source / service / department
 *   4. Conversion funnel    — Generated → Booked → Arrived → Converted
 *   5. Sales cycle          — median TTC + median response + awaiting-first-touch
 *   6. Revenue attributed   — headline + monthly bars + top-10 leads
 *   7. Agent leaderboard    — per-agent generated / converted / revenue (sortable)
 *
 * All panels read from ManagementFiltersProvider (top-bar date range +
 * branches) via useManagementFilters(). Each panel gates itself on the
 * user's dashboard.marketing.leads_* permissions.
 *
 * The retired panel component files still exist (unused) for easy
 * revert — cleanup pass tracked in the plan file's open items.
 */
export function MarketingSection() {
  return (
    <div className="space-y-4">
      <LeadsOverviewKpiRow />
      <LeadsOverTimePanel />
      <LeadsSplitByPanel />
      <LeadsFunnelPanel />
      <LeadsTimeMetricsPanel />
      <LeadsRevenuePanel />
      <LeadsAgentLeaderboardPanel />
    </div>
  );
}

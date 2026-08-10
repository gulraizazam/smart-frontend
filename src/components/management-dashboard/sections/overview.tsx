import { DASHBOARD_PERMS } from '@/lib/management-dashboard/permissions';
import { KpiCardsRowPanel } from '../panels/kpi-cards-row-panel';
import { CentreWiseSalesPanel, CentreWiseConversionPanel } from '../panels/centre-wise-panels';
import { CashFlowSnapshotPanel } from '../panels/cash-flow-snapshot-panel';
import { GenderRevenuePanel } from '../panels/gender-revenue-panel';
import { NewReturningPanel } from '../panels/new-returning-panel';
import { ClientRetentionRatePanel } from '../panels/client-retention-rate-panel';
import { AtRiskOverviewPanel } from '../panels/at-risk-overview-panel';
import { RetentionCohortsPanel } from '../panels/retention-cohorts-panel';
import { BranchFeedbackPanel } from '../panels/branch-feedback-panel';
import { UtilizationPanel } from '../panels/utilization-panel';
import { UtilizationHeatmapPanel } from '../panels/utilization-heatmap-panel';
import { ArrivalRatePanel } from '../panels/arrival-rate-panel';
import { Gated } from '../shared/gated';
import { LazyMount } from '@/components/ui/lazy-mount';

// HIDDEN/REMOVED 2026-08-10 (dashboard rework, user directive):
//   - StatsPanel — its 4 tiles moved into KpiCardsRowPanel (Row 1) and its
//     nested Sales-by-Centre list moved into CentreWiseSalesPanel (Row 2).
//     The component itself is still exported for the FDM tab.
//   - TodayActivitiesPanel — hidden per product ask.
//   - RevenueHeroPanel — obsolete now that Revenue is one of the 4 big KPI
//     cards. File deleted; import removed.
//   - SalesMomentumPanel — removed per product ask.
//   - AvgValuesPanel — removed per product ask.
// Un-hide any of the above by re-importing and re-inserting in a grid slot.

const P = DASHBOARD_PERMS.overview;

/**
 * Overview section. Each panel is wrapped in a `<Gated>` permission
 * check so the user only sees panels they're explicitly granted access
 * to. The grid layout fills gaps naturally when a slot is hidden.
 *
 * Row 1 (KPI cards) mounts eagerly — above the fold.
 * Rows 2+ wrap in `<LazyMount>` inside `<Gated>` so the API calls only
 * fire once the user scrolls the panel into view. `LazyMount` inside
 * `Gated` (rather than outside) means a permission-hidden panel reserves
 * no placeholder space.
 */
export function OverviewSection() {
  return (
    <div className="space-y-4">
      {/* Row 1 — 4 big KPI cards (Sales · Revenue · Consultations · Treatments).
          Shares the salesMomentum gate since the numbers come from the
          same md/overview endpoint that Sales Momentum used to gate on. */}
      <Gated gate={P.salesMomentum}>
        <KpiCardsRowPanel />
      </Gated>

      {/* Row 2 — Centre-wise breakdowns.
          Sales and Conversion are two independent slots so the user can
          scan them side by side; GenderRevenue rides along as the third
          column (compact composition chart). All three feed off the same
          md/branches or md/overview queries React Query dedupes. */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Gated gate={P.salesMomentum}>
          <LazyMount className="min-h-[320px]"><CentreWiseSalesPanel /></LazyMount>
        </Gated>
        <Gated gate={P.salesMomentum}>
          <LazyMount className="min-h-[320px]"><CentreWiseConversionPanel /></LazyMount>
        </Gated>
        <Gated gate={P.genderRevenue}>
          <LazyMount className="min-h-[320px]"><GenderRevenuePanel /></LazyMount>
        </Gated>
      </div>

      {/* Retention surface paired with the at-risk drill. */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Gated gate={P.clientRetention}><LazyMount className="min-h-[360px]"><ClientRetentionRatePanel /></LazyMount></Gated>
        <Gated gate={P.atRisk}><LazyMount className="min-h-[420px]"><AtRiskOverviewPanel /></LazyMount></Gated>
      </div>

      {/* People-quality signals: branch feedback alongside practitioner utilization. */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Gated gate={P.branchFeedback}><LazyMount className="min-h-[360px]"><BranchFeedbackPanel /></LazyMount></Gated>
        <Gated gate={P.utilization}><LazyMount className="min-h-[360px]"><UtilizationPanel /></LazyMount></Gated>
      </div>

      {/* Acquisition-vs-repeat paired with cash flow snapshot. */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Gated gate={P.newReturning}><LazyMount className="min-h-[360px]"><NewReturningPanel /></LazyMount></Gated>
        <Gated gate={P.cashFlow}><LazyMount className="min-h-[360px]"><CashFlowSnapshotPanel /></LazyMount></Gated>
      </div>

      {/* Long-horizon retention paired with arrival rates. */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Gated gate={P.retentionCohorts}><LazyMount className="min-h-[360px]"><RetentionCohortsPanel /></LazyMount></Gated>
        <Gated gate={P.arrivalRate}><LazyMount className="min-h-[360px]"><ArrivalRatePanel /></LazyMount></Gated>
      </div>

      {/* Capacity heatmap, full width. */}
      <div className="grid grid-cols-1 gap-4">
        <Gated gate={P.utilizationHeatmap}><LazyMount className="min-h-[420px]"><UtilizationHeatmapPanel /></LazyMount></Gated>
      </div>
    </div>
  );
}

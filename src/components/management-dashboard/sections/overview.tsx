import { DASHBOARD_PERMS } from '@/lib/management-dashboard/permissions';
import { ReservedSlot } from '../shared/reserved-slot';
import { StatsPanel } from '../panels/stats-panel';
import { RevenueHeroPanel } from '../panels/revenue-hero-panel';
import { TodayActivitiesPanel } from '../panels/today-activities-panel';
import { CashFlowSnapshotPanel } from '../panels/cash-flow-snapshot-panel';
import { GenderRevenuePanel } from '../panels/gender-revenue-panel';
import { SalesMomentumPanel } from '../panels/sales-momentum-panel';
import { AvgValuesPanel } from '../panels/avg-values-panel';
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

const P = DASHBOARD_PERMS.overview;

/**
 * Overview section. Each panel is wrapped in a `<Gated>` permission
 * check so the user only sees panels they're explicitly granted access
 * to. The grid layout fills any gaps — a paired row with one hidden
 * side renders as a single-column row naturally.
 *
 * Rows 1–2 (Stats + KPI strip) mount eagerly — they're above the fold.
 * Rows 3–7 are wrapped in `<LazyMount>` *inside* `<Gated>` so they (and the
 * API calls inside them) only fetch once the user scrolls them near the
 * viewport. Row 3 (Retention + At-Risk) is deferred too: At-Risk is the
 * dashboard's heaviest endpoint (~46 queries), so it must not block the
 * initial paint. Keeping LazyMount inside Gated means a permission-hidden
 * panel reserves no placeholder space.
 */
export function OverviewSection() {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Gated gate={P.stats}><StatsPanel /></Gated>
        <Gated gate={P.todayActivities}><TodayActivitiesPanel /></Gated>
      </div>

      {/* Row 2 — compact KPI strip. First slot is the indigo Revenue hero
          (shares the salesMomentum gate + data query, so no extra request).
          Falls back to the dashed placeholder for users without the gate so
          the 4-column rhythm holds. */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Gated gate={P.salesMomentum} fallback={<ReservedSlot />}><RevenueHeroPanel /></Gated>
        <Gated gate={P.genderRevenue}><GenderRevenuePanel /></Gated>
        <Gated gate={P.salesMomentum}><SalesMomentumPanel /></Gated>
        <Gated gate={P.avgValues}><AvgValuesPanel /></Gated>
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


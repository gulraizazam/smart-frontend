import { DASHBOARD_PERMS } from '@/lib/management-dashboard/permissions';
import { ReservedSlot } from '../shared/reserved-slot';
import { StatsPanel } from '../panels/stats-panel';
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

const P = DASHBOARD_PERMS.overview;

/**
 * Overview section. Each panel is wrapped in a `<Gated>` permission
 * check so the user only sees panels they're explicitly granted access
 * to. The grid layout fills any gaps — a paired row with one hidden
 * side renders as a single-column row naturally.
 */
export function OverviewSection() {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Gated gate={P.stats}><StatsPanel /></Gated>
        <Gated gate={P.todayActivities}><TodayActivitiesPanel /></Gated>
      </div>

      {/* Row 2 — compact KPI strip. First slot reserved for a future widget;
          shown as a dashed-ghost frame so the grid doesn't look lopsided. */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <ReservedSlot />
        <Gated gate={P.genderRevenue}><GenderRevenuePanel /></Gated>
        <Gated gate={P.salesMomentum}><SalesMomentumPanel /></Gated>
        <Gated gate={P.avgValues}><AvgValuesPanel /></Gated>
      </div>

      {/* Retention surface paired with the at-risk drill. */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Gated gate={P.clientRetention}><ClientRetentionRatePanel /></Gated>
        <Gated gate={P.atRisk}><AtRiskOverviewPanel /></Gated>
      </div>

      {/* People-quality signals: branch feedback alongside practitioner utilization. */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Gated gate={P.branchFeedback}><BranchFeedbackPanel /></Gated>
        <Gated gate={P.utilization}><UtilizationPanel /></Gated>
      </div>

      {/* Acquisition-vs-repeat paired with cash flow snapshot. */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Gated gate={P.newReturning}><NewReturningPanel /></Gated>
        <Gated gate={P.cashFlow}><CashFlowSnapshotPanel /></Gated>
      </div>

      {/* Long-horizon retention paired with arrival rates. */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Gated gate={P.retentionCohorts}><RetentionCohortsPanel /></Gated>
        <Gated gate={P.arrivalRate}><ArrivalRatePanel /></Gated>
      </div>

      {/* Capacity heatmap, full width. */}
      <div className="grid grid-cols-1 gap-4">
        <Gated gate={P.utilizationHeatmap}><UtilizationHeatmapPanel /></Gated>
      </div>
    </div>
  );
}


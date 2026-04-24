import { Plus } from 'lucide-react';
import { StatsPanel } from '../panels/stats-panel';
import { TodayActivitiesPanel } from '../panels/today-activities-panel';
import { GenderRevenuePanel } from '../panels/gender-revenue-panel';
import { SalesMomentumPanel } from '../panels/sales-momentum-panel';
import { AvgValuesPanel } from '../panels/avg-values-panel';
import { BranchLeaderboardPanel } from '../panels/branch-leaderboard-panel';
import { NewReturningPanel } from '../panels/new-returning-panel';
import { ClientRetentionRatePanel } from '../panels/client-retention-rate-panel';
import { ServiceCategoryTrendPanel } from '../panels/service-category-trend-panel';
import { RetentionCohortsPanel } from '../panels/retention-cohorts-panel';
import { RevenueConcentrationPanel } from '../panels/revenue-concentration-panel';
import { BranchFeedbackPanel } from '../panels/branch-feedback-panel';
import { UtilizationPanel } from '../panels/utilization-panel';
import { UtilizationHeatmapPanel } from '../panels/utilization-heatmap-panel';
import { ArrivalRatePanel } from '../panels/arrival-rate-panel';

/**
 * Overview section layout — mirrors
 * resources/views/admin/management_dashboard/sections/overview.blade.php.
 * Six rows: stats + activities, 4-KPI strip, leaderboard + N/R, category
 * trend + lead deep-dive, retention cohorts (full width), top performers +
 * revenue concentration.
 */
export function OverviewSection() {
  return (
    <div className="space-y-4">
      {/* Row 1 */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <StatsPanel />
        <TodayActivitiesPanel />
      </div>

      {/* Row 2 — compact KPI strip. First slot reserved for a future widget;
          shown as a dashed-ghost frame so the grid doesn't look lopsided. */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <ReservedSlot />
        <GenderRevenuePanel />
        <SalesMomentumPanel />
        <AvgValuesPanel />
      </div>

      {/* Row 3 */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <BranchLeaderboardPanel />
        <ClientRetentionRatePanel />
      </div>

      {/* Row 4 — acquisition-vs-repeat mix + service category trend */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <NewReturningPanel />
        <ServiceCategoryTrendPanel />
      </div>

      {/* Row 5 — long-horizon retention signals paired side-by-side */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <RetentionCohortsPanel />
        <RevenueConcentrationPanel />
      </div>

      {/* Row 6 — people-quality signals paired: branch feedback (what
          patients said) alongside practitioner utilization (how booked
          the doctor pool actually was). */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <BranchFeedbackPanel />
        <UtilizationPanel />
      </div>

      {/* Row 7 — capacity heatmap, full width. Complements the half-
          width utilization list by showing *when* the pool is hot vs
          dead (hour × day-of-week). */}
      <div className="grid grid-cols-1 gap-4">
        <UtilizationHeatmapPanel />
      </div>

      {/* Row 8 — arrival rates (consultations/treatments × branch/category).
          Half-width; the right slot is reserved for a sibling panel the
          product wants to introduce alongside it. Until that arrives the
          placeholder keeps the row balanced rather than leaving the
          arrival list stranded across a blank half. */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <ArrivalRatePanel />
        <ReservedSlot />
      </div>
    </div>
  );
}

function ReservedSlot() {
  return (
    <div className="flex min-h-[140px] flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-hairline/80 bg-surface/40 p-5 text-center">
      <span className="flex size-7 items-center justify-center rounded-full bg-slate-100 text-slate-400">
        <Plus className="size-4" strokeWidth={2} />
      </span>
      <div className="text-[11.5px] font-medium text-slate-400">Future section to come</div>
    </div>
  );
}

import { Plus } from 'lucide-react';
import { StatsPanel } from '../panels/stats-panel';
import { TodayActivitiesPanel } from '../panels/today-activities-panel';
import { GenderRevenuePanel } from '../panels/gender-revenue-panel';
import { SalesMomentumPanel } from '../panels/sales-momentum-panel';
import { AvgValuesPanel } from '../panels/avg-values-panel';
import { NewReturningPanel } from '../panels/new-returning-panel';
import { ClientRetentionRatePanel } from '../panels/client-retention-rate-panel';
import { AtRiskOverviewPanel } from '../panels/at-risk-overview-panel';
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

      {/* Row 3 — retention surface paired with the at-risk drill. The
          left panel answers "where are my retention problems?" and the
          right panel answers "who specifically should I save first?".
          Both cards stretch to the row's tallest naturally; the at-risk
          body scrolls internally when its content exceeds that height. */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <ClientRetentionRatePanel />
        <AtRiskOverviewPanel />
      </div>

      {/* Row 4 — people-quality signals paired: branch feedback (what
          patients said) alongside practitioner utilization (how booked
          the doctor pool actually was). Sits right under retention so
          managers can connect "are patients coming back?" with "are
          they happy + are doctors loaded?" without scrolling. */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <BranchFeedbackPanel />
        <UtilizationPanel />
      </div>

      {/* Row 5 — acquisition-vs-repeat mix paired with a reserved slot.
          Service Category Trend moved to the Marketing tab to keep this
          page focused and reduce its initial load cost. */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <NewReturningPanel />
        <ReservedSlot />
      </div>

      {/* Row 6 — long-horizon retention signals paired side-by-side */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <RetentionCohortsPanel />
        <RevenueConcentrationPanel />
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

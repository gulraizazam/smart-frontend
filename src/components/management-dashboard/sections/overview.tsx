import { DASHBOARD_PERMS } from '@/lib/management-dashboard/permissions';
import { KpiCardsRowPanel } from '../panels/kpi-cards-row-panel';
import { CentreWiseSalesPanel } from '../panels/centre-wise-sales-panel';
import { DoctorConversionByCentrePanel } from '../panels/doctor-conversion-by-centre-panel';
import { CashFlowSnapshotPanel } from '../panels/cash-flow-snapshot-panel';
import { GenderRevenuePanel } from '../panels/gender-revenue-panel';
import { UnattendedPaymentsPanel, OverdueTreatmentsPanel } from '../panels/patient-attention-panels';
import { BranchFeedbackPanel } from '../panels/branch-feedback-panel';
import { SalesByCategoryPanel } from '../panels/sales-by-category-panel';
import { ArrivalRatePanel } from '../panels/arrival-rate-panel';
import { Gated } from '../shared/gated';
import { LazyMount } from '@/components/ui/lazy-mount';

// HIDDEN/REMOVED from Overview per product ask (component files kept
// intact — re-import from `../panels/<file>` to re-add):
//   - StatsPanel       — tiles absorbed into KpiCardsRowPanel; centre list
//                        into CentreWiseSalesPanel.
//   - TodayActivitiesPanel   — 2026-08-10
//   - SalesMomentumPanel     — 2026-08-10
//   - AvgValuesPanel         — 2026-08-10
//   - RevenueHeroPanel       — file DELETED (obsolete after Row 1 rework).
//   - NewReturningPanel      — 2026-08-10
//   - RetentionCohortsPanel  — 2026-08-10
//   - UtilizationHeatmapPanel — 2026-08-10
//   - ClientRetentionRatePanel — 2026-08-10 (Row 3, replaced by
//                                UnattendedPaymentsPanel)
//   - AtRiskOverviewPanel      — 2026-08-10 (Row 3, replaced by
//                                OverdueTreatmentsPanel)
//   - UtilizationPanel         — 2026-08-10 (Row 4, replaced by
//                                SalesByCategoryPanel)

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

      {/* Row 2 — Centre-wise Sales alongside Gender Revenue composition.
          Centre-wise Conversion moved to the bottom of the tab (with its
          own centre picker + doctor bar chart — see the last row below). */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Gated gate={P.salesMomentum}>
          <LazyMount className="min-h-[320px]"><CentreWiseSalesPanel /></LazyMount>
        </Gated>
        <Gated gate={P.genderRevenue}>
          <LazyMount className="min-h-[320px]"><GenderRevenuePanel /></LazyMount>
        </Gated>
      </div>

      {/* Attention lists — replaces Client Retention + At-Risk (2026-08-10).
          Both panels are patient-lists the manager should action today:
          unattended payments (paid but not started) and overdue treatments
          (long-gap follow-ups). Gates reuse the retired panels' slugs so
          users who had access to those cards keep access to these. */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Gated gate={P.clientRetention}><LazyMount className="min-h-[360px]"><UnattendedPaymentsPanel /></LazyMount></Gated>
        <Gated gate={P.atRisk}><LazyMount className="min-h-[360px]"><OverdueTreatmentsPanel /></LazyMount></Gated>
      </div>

      {/* Branch feedback paired with sales composition by service category.
          Utilization panel retired 2026-08-10 — SalesByCategoryPanel keeps
          the same P.utilization gate as a semantic drop-in so users who
          could see the old card keep access to the new one. */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Gated gate={P.branchFeedback}><LazyMount className="min-h-[360px]"><BranchFeedbackPanel /></LazyMount></Gated>
        <Gated gate={P.utilization}><LazyMount className="min-h-[360px]"><SalesByCategoryPanel /></LazyMount></Gated>
      </div>

      {/* Financial rhythm paired with arrival rates.
          Was two rows: [NewReturning | CashFlow] then [RetentionCohorts |
          ArrivalRate]. Those two rows had NewReturning and RetentionCohorts
          removed 2026-08-10, so the surviving CashFlow + ArrivalRate are
          now paired here as one flow-and-rate row. */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Gated gate={P.cashFlow}><LazyMount className="min-h-[360px]"><CashFlowSnapshotPanel /></LazyMount></Gated>
        <Gated gate={P.arrivalRate}><LazyMount className="min-h-[360px]"><ArrivalRatePanel /></LazyMount></Gated>
      </div>

      {/* Bottom row (full-width): Centre-wise Conversion with its own
          centre picker + per-doctor bar chart. Bars need horizontal room
          so this sits alone. Same gate as the other centre-wise panels. */}
      <Gated gate={P.salesMomentum}>
        <LazyMount className="min-h-[320px]"><DoctorConversionByCentrePanel /></LazyMount>
      </Gated>
    </div>
  );
}

import { useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { useIsFetching } from '@tanstack/react-query';
import { Building2, Loader2 } from 'lucide-react';
import type { FilterContextValue } from '@/lib/management-dashboard/filter-context';
import { FilterContext, useManagementFilters } from '@/lib/management-dashboard/filter-context';
import type { FilterParams } from '@/lib/management-dashboard/api';
import { DASHBOARD_PERMS } from '@/lib/management-dashboard/permissions';
import type { FdmBranch } from '@/lib/cashflow-api';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';
import { Gated } from '../shared/gated';
import { ReservedSlot } from '../shared/reserved-slot';
import { FdmCashPanel } from '../panels/fdm-cash-panel';
import { TodayActivitiesPanel } from '../panels/today-activities-panel';
import { FdmTodayStatusBoardPanel } from '../panels/fdm-today-status-board-panel';
import { FdmNoShowTrendPanel } from '../panels/fdm-no-show-trend-panel';
import { FdmTargetPacingPanel } from '../panels/fdm-target-pacing-panel';
import { StatsPanel } from '../panels/stats-panel';
import { ArrivalRatePanel } from '../panels/arrival-rate-panel';
import { GenderRevenuePanel } from '../panels/gender-revenue-panel';
import { SalesMomentumPanel } from '../panels/sales-momentum-panel';
import { AvgValuesPanel } from '../panels/avg-values-panel';
import { NewReturningPanel } from '../panels/new-returning-panel';
import { AtRiskOverviewPanel } from '../panels/at-risk-overview-panel';
import { ClientRetentionRatePanel } from '../panels/client-retention-rate-panel';
import { BranchFeedbackPanel } from '../panels/branch-feedback-panel';
import { UtilizationPanel } from '../panels/utilization-panel';
import { UtilizationHeatmapPanel } from '../panels/utilization-heatmap-panel';
import { RetentionCohortsPanel } from '../panels/retention-cohorts-panel';

const P = DASHBOARD_PERMS.fdm;

/**
 * Seed the shared dashboard date filter to today the first time the FDM
 * section mounts. The account-wide default is "this month"; a front
 * desk's first read should be the current day. Only fires when the URL
 * carries no explicit `?from`/`?to`, and only once per mount — so a
 * deep-linked range or a manual top-bar pick is left untouched.
 */
export function useDefaultFdmDateToToday(): void {
  const [searchParams] = useSearchParams();
  const { setDateRange } = useManagementFilters();
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current) return;
    if (searchParams.get('from') || searchParams.get('to')) return;
    seeded.current = true;
    const t = new Date();
    t.setHours(0, 0, 0, 0);
    const today = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(
      t.getDate(),
    ).padStart(2, '0')}`;
    setDateRange(today, today);
  }, [searchParams, setDateRange]);
}

/**
 * FDM (Front Desk / Branch Manager) dashboard.
 *
 * Branch state is owned by the parent page (`dashboard.tsx`) so the
 * branch picker can render in the page top-bar alongside the date
 * filter. This section receives the selection + the FDM's branch list
 * via props and threads them into the inner `FilterContext.Provider`.
 *
 * Date scope: defaults to **today** on landing, then follows the
 * page-level top-bar filter. The inner FilterContext only overrides
 * the `branches` field (locked to the FDM's assignment); date
 * `from`/`to` are read from the outer `ManagementFiltersProvider` and
 * updates flow back to it, so the single date picker in the top header
 * drives every FDM panel. The "default to today" seed only fires when
 * the operator arrives without an explicit `?from`/`?to` in the URL —
 * a deep-linked or manually-picked range is always respected.
 *
 * Each panel wrapped in `<Gated>` so per-panel `dashboard.fdm.*`
 * permissions decide visibility.
 */
export function FdmSection({
  branches,
  selectedBranchId,
}: {
  branches: FdmBranch[];
  selectedBranchId: number | null;
}) {
  const fdmBranchIds = useMemo(() => branches.map((b) => b.id), [branches]);
  const fdmFilters = useFdmFilters({ selectedBranchId, fdmBranchIds });

  // Default the whole FDM section to today on first mount (see hook).
  useDefaultFdmDateToToday();

  // Cash panel takes a single optional branch_id (legacy endpoint
  // semantics — null = "All Centres", scoped server-side via
  // `getUserBranches()`). Mirrors what state.branches encodes for the
  // reused Overview panels.
  const cashBranchId = selectedBranchId;

  return (
    <FilterContext.Provider value={fdmFilters}>
      <div className="space-y-4">
        {/* Row 1 — Stats + Today's Activities. Mirrors the Overview tab's
            top block, scoped to the FDM's single branch. The Stats panel's
            breakdown auto-swaps from "Sales by Centre" to "Sales by
            Practitioner" because the FDM scope is a single branch. */}
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Gated gate={P.stats}>
            <StatsPanel />
          </Gated>
          <Gated gate={P.todayActivities}>
            <TodayActivitiesPanel />
          </Gated>
        </div>

        {/* Row 2 — KPI strip: ReservedSlot + Gender Revenue + Sales
            Momentum + Avg Values. Identical 4-col composition to
            Overview Row 2 so the panels render at the same width and
            visual rhythm; the only difference is the data is FDM-
            branch-scoped via the inner FilterContext. */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <ReservedSlot />
          <Gated gate={P.genderRevenue}>
            <GenderRevenuePanel />
          </Gated>
          <Gated gate={P.salesMomentum}>
            <SalesMomentumPanel />
          </Gated>
          <Gated gate={P.avgValues}>
            <AvgValuesPanel />
          </Gated>
        </div>

        {/* ----------------------------------------------------------------
            Existing FDM panels below — kept intact and pushed down. Their
            placement/curation is being decided incrementally.
            ---------------------------------------------------------------- */}

        {/* client retention rate + branch feedback score, side by side.
            items-start so each panel hugs its own content instead of the
            shorter one stretching to match the taller (no vacant gap). */}
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:items-start">
          <Gated gate={P.clientRetention}>
            <ClientRetentionRatePanel />
          </Gated>
          <Gated gate={P.branchFeedback}>
            <BranchFeedbackPanel />
          </Gated>
        </div>

        {/* at-risk drill + practitioner utilization */}
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Gated gate={P.atRisk}>
            <AtRiskOverviewPanel />
          </Gated>
          <Gated gate={P.utilization}>
            <UtilizationPanel />
          </Gated>
        </div>

        {/* acquisition-vs-repeat + today's status board */}
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Gated gate={P.newReturning}>
            <NewReturningPanel />
          </Gated>
          <Gated gate={P.todayStatusBoard}>
            <FdmTodayStatusBoardPanel />
          </Gated>
        </div>

        {/* long-horizon retention + arrival rates */}
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Gated gate={P.retentionCohorts}>
            <RetentionCohortsPanel />
          </Gated>
          <Gated gate={P.arrivalRate}>
            <ArrivalRatePanel />
          </Gated>
        </div>

        {/* capacity heatmap, full width */}
        <div className="grid grid-cols-1 gap-4">
          <Gated gate={P.utilizationHeatmap}>
            <UtilizationHeatmapPanel />
          </Gated>
        </div>

        {/* FDM-only signals: no-show trend + target pacing */}
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Gated gate={P.noShowTrend}>
            <FdmNoShowTrendPanel />
          </Gated>
          <Gated gate={P.targetPacing}>
            <FdmTargetPacingPanel />
          </Gated>
        </div>

        {/* Branch cash (compact) — brought to the bottom. Full activity
            tables live on the legacy /admin/cashflow/fdm page. */}
        <div className="grid grid-cols-1 gap-4">
          <Gated gate={P.cash}>
            <FdmCashPanel branchId={cashBranchId} compact />
          </Gated>
        </div>
      </div>
    </FilterContext.Provider>
  );
}

// =============================================================================
// Branch picker — rendered by the parent page in the top header
// =============================================================================

/**
 * FDM branch picker — owned by `dashboard.tsx` so it can render
 * alongside the date filter in the page top-bar instead of taking up
 * its own row inside the section.
 *
 * The FDM dashboard is intentionally single-branch only. There is no
 * "All Centres" option — the dropdown enforces one branch at a time
 * because the panels (cash, target pacing, no-show trend, etc.) are
 * meaningful only when scoped to a specific front-desk's data. The
 * parent auto-selects the first branch on load.
 *
 * (This picker is a temporary surface for testing across branches.
 * Production FDM dashboards will derive the branch from the user's
 * own centre assignment and won't render a picker at all.)
 */
export function FdmBranchPicker({
  branches,
  selectedBranchId,
  onChange,
  loading,
}: {
  branches: FdmBranch[];
  selectedBranchId: number | null;
  onChange: (id: number) => void;
  loading: boolean;
}) {
  // `useIsFetching()` is a global count of in-flight React Query fetches.
  // While the FDM picker is mounted, the dominant fetchers are the panels
  // on this tab — so a non-zero count reliably means "panels are still
  // loading after the user changed branch / date". The badge sits inline
  // next to the picker so the feedback lands exactly where the user just
  // interacted, removing the "did anything happen?" ambiguity.
  const fetchingCount = useIsFetching();
  const dataLoading = fetchingCount > 0;

  if (loading) {
    return (
      <div className="flex items-center gap-2">
        <Building2 aria-hidden className="size-3.5 text-slate-400" strokeWidth={2} />
        <Skeleton className="h-6 w-40" />
      </div>
    );
  }

  if (branches.length === 0) {
    return (
      <div className="flex items-center gap-1.5 text-[11.5px] text-slate-500">
        <Building2 aria-hidden className="size-3.5 text-slate-400" strokeWidth={2} />
        <span>No branches assigned</span>
      </div>
    );
  }

  if (branches.length === 1) {
    return (
      <div className="flex items-center gap-1.5 text-[12px]">
        <Building2 aria-hidden className="size-3.5 text-slate-400" strokeWidth={2} />
        <span className="font-medium text-slate-900">{branches[0].name}</span>
        <FdmDataLoadingBadge visible={dataLoading} />
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1.5">
      <Building2 aria-hidden className="size-3.5 text-slate-400" strokeWidth={2} />
      <label htmlFor="fdm-branch-picker" className="sr-only">
        Branch
      </label>
      <select
        id="fdm-branch-picker"
        value={selectedBranchId ?? branches[0]?.id ?? ''}
        onChange={(e) => onChange(Number(e.target.value))}
        className={cn(
          'rounded-md border border-hairline bg-elevated px-2 py-1 text-[12px] font-medium text-slate-900',
          'focus:outline-none focus:ring-2 focus:ring-emerald-500/40',
        )}
      >
        {branches.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </select>
      <FdmDataLoadingBadge visible={dataLoading} />
    </div>
  );
}

/**
 * Inline "Loading…" hint shown next to the FDM branch picker while any
 * panel query is fetching. Reserves space whether visible or not so the
 * picker's right edge doesn't shift on every fetch boundary — opacity
 * carries the state instead.
 */
function FdmDataLoadingBadge({ visible }: { visible: boolean }) {
  return (
    <span
      aria-live="polite"
      aria-busy={visible}
      className={cn(
        'inline-flex items-center gap-1 text-[11px] text-slate-500 transition-opacity',
        visible ? 'opacity-100' : 'opacity-0',
      )}
    >
      <Loader2 aria-hidden className="size-3 animate-spin" />
      Loading…
    </span>
  );
}

// =============================================================================
// Filter context for FDM scope
// =============================================================================

/**
 * Build the FDM-scoped filter context value. Date is pass-through
 * from the page-level provider (so the top-bar date picker drives
 * everything); branches are locked to the FDM's assignment:
 *   - specific branch selected → `[branchId]`
 *   - "All Centres"            → all of the FDM's assigned branch ids
 *
 * The reused Overview panels read `branches` from this context and
 * forward it to the management-dashboard endpoints, so they're
 * scoped to the FDM's assignments rather than account-wide. Branch
 * setter is a no-op (FDM has no authority to broaden scope); date
 * setter delegates to the outer provider so URL `?from=&to=` stays
 * the single source of truth and changes survive a tab switch.
 */
function useFdmFilters({
  selectedBranchId,
  fdmBranchIds,
}: {
  selectedBranchId: number | null;
  fdmBranchIds: number[];
}): FilterContextValue {
  const outer = useManagementFilters();

  const lockedBranches = useMemo<number[]>(() => {
    if (selectedBranchId != null) return [selectedBranchId];
    return fdmBranchIds;
  }, [selectedBranchId, fdmBranchIds]);

  return useMemo<FilterContextValue>(() => {
    const state = {
      from: outer.state.from,
      to: outer.state.to,
      branches: lockedBranches,
    };
    const committed: FilterParams = { from: outer.state.from, to: outer.state.to };
    if (lockedBranches.length) committed.branches = lockedBranches;
    return {
      state,
      committed,
      setDateRange: outer.setDateRange,
      setBranches: () => {
        /* locked — FDM scope is fixed by the picker */
      },
    };
  }, [outer.state.from, outer.state.to, outer.setDateRange, lockedBranches]);
}

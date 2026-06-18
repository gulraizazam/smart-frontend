import { useIsFetching } from '@tanstack/react-query';
import { Building2, Loader2 } from 'lucide-react';
import type { FdmBranch } from '@/lib/cashflow-api';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';

// =============================================================================
// FDM branch picker — shared between the FDM dashboard tab and the standalone
// "Front Desk Cash" page, so it lives in its own module (importing it from the
// heavy dashboard section would pull every chart panel into a page that only
// renders a cash table).
// =============================================================================

/**
 * FDM branch picker — rendered by the parent page (the dashboard top-bar or
 * the Front Desk Cash header) so it sits alongside the page's own controls.
 *
 * Single-branch by design: there is NO "All Centres" option — front-desk views
 * (cash, target pacing, no-show trend, …) are meaningful only when scoped to
 * one centre, and the unscoped fallback would lump every branch together. The
 * parent auto-selects the first branch on load:
 *   - one assigned branch  → shows the name, no dropdown (locked to it)
 *   - many                 → a dropdown that switches one branch at a time
 *   - none                 → "No branches assigned"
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
      <div className="flex items-center gap-1.5 text-12 text-slate-500">
        <Building2 aria-hidden className="size-3.5 text-slate-400" strokeWidth={2} />
        <span>No branches assigned</span>
      </div>
    );
  }

  if (branches.length === 1) {
    return (
      <div className="flex items-center gap-1.5 text-12">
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
          'rounded-md border border-hairline bg-elevated px-2 py-1 text-12 font-medium text-slate-900',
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
        'inline-flex items-center gap-1 text-12 text-slate-500 transition-opacity',
        visible ? 'opacity-100' : 'opacity-0',
      )}
    >
      <Loader2 aria-hidden className="size-3 animate-spin" />
      Loading…
    </span>
  );
}

import { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Calendar } from 'lucide-react';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { mdApi } from '@/lib/management-dashboard/api';
import { FilterPill } from '@/components/filters/filter-pill';
import { CentresPill, type CentreOption } from '@/components/filters/centres-pill';
import {
  DateRangePicker,
  formatDateRangeLabel,
} from '@/components/filters/date-range-picker';

/**
 * Top bar — date-range pill + multi-branch (centres) pill.
 *
 * The centres pill was reintroduced 2026-08-10 (product ask) after the
 * FDM tab was retired: Overview needed the same "scope to one or more
 * centres" control the FDM tab previously provided, without the tab or
 * its single-branch UX. Empty selection = All centres (matches the
 * downstream filter-context contract: `state.branches = []` → no
 * `branches=` param sent, backend applies no filter).
 *
 * Every panel already reads `useManagementFilters().committed.branches`
 * for its API calls, so this control drives Overview / Practitioners /
 * Marketing simultaneously — no per-panel wiring changes.
 */
export function ManagementTopBar() {
  const { state, committed, setDateRange, setBranches } = useManagementFilters();

  const dateLabel = formatDateRangeLabel(state.from, state.to);

  const branchesQ = useQuery({
    // Options don't vary meaningfully with date — the endpoint returns
    // every branch the caller can see. Keying on `from/to` alone keeps
    // the query stable when the user narrows down branches (since the
    // committed filter would otherwise change on every setBranches call).
    queryKey: ['md', 'branches-list', committed.from, committed.to],
    queryFn: () => mdApi.branches({ from: committed.from, to: committed.to }),
    staleTime: 10 * 60_000,
    placeholderData: keepPreviousData,
  });

  const centreOptions: CentreOption[] = useMemo(
    () =>
      (branchesQ.data?.rows ?? []).map((r) => ({
        id: r.branch_id,
        name: r.branch_name,
      })),
    [branchesQ.data],
  );

  return (
    <div className="flex flex-wrap items-center gap-2">
      <CentresPill
        options={centreOptions}
        value={state.branches}
        onChange={setBranches}
        loading={branchesQ.isLoading}
      />
      <FilterPill
        icon={Calendar}
        label="Date"
        value={dateLabel}
        onClear={() => {
          const t = new Date();
          t.setHours(0, 0, 0, 0);
          const iso = (d: Date) => {
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, '0');
            const day = String(d.getDate()).padStart(2, '0');
            return `${y}-${m}-${day}`;
          };
          const start = new Date(t.getFullYear(), t.getMonth(), 1);
          setDateRange(iso(start), iso(t));
        }}
        popoverWidth="w-[300px]"
        popover={
          <DateRangePicker
            from={state.from}
            to={state.to}
            onChange={(from, to) => {
              if (from && to) setDateRange(from, to);
            }}
          />
        }
      />
    </div>
  );
}

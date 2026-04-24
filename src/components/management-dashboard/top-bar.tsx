import { Calendar } from 'lucide-react';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { FilterPill } from '@/components/filters/filter-pill';
import {
  DateRangePicker,
  formatDateRangeLabel,
} from '@/components/filters/date-range-picker';

/**
 * Top bar — just the date-range pill. Branch filter was removed from the
 * dashboard because nearly every panel already shows its own per-branch
 * breakdown (Branch Leaderboard, New vs Returning, Sales by centre,
 * Service Category Trend, etc.) so a global branch scope was redundant
 * and inconsistent. If per-tab branch scoping becomes necessary later,
 * re-introduce the pill conditionally instead of making it universal.
 */
export function ManagementTopBar() {
  const { state, setDateRange } = useManagementFilters();

  const dateLabel = formatDateRangeLabel(state.from, state.to);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <FilterPill
        icon={Calendar}
        label="Date"
        value={dateLabel}
        onClear={() => {
          // "Clear" on a dashboard filter should fall back to this-month
          // (the implicit default), not to empty — an empty range would
          // leave every panel in its loading state forever.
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

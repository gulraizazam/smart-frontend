import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { mdApi } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { periodLabel } from '@/lib/management-dashboard/format';
import { MdEmpty, MdPanel } from '../shared/panel';
import { ViewToggle } from '../shared/view-toggle';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';

type ApptType = 'consultation' | 'treatment';
type GroupBy = 'branch' | 'category';

/**
 * Arrival Rate — per-branch or per-service-category arrival rates for a
 * chosen appointment type (consultation vs treatment). Denominator is
 * every scheduled appointment in the window (incl. pending, no-show,
 * cancelled). Today is excluded. Walk-ins shown for consultations only.
 */
export function ArrivalRatePanel() {
  const { committed, state } = useManagementFilters();
  const [type, setType] = useState<ApptType>('consultation');
  const [groupBy, setGroupBy] = useState<GroupBy>('branch');

  const q = useQuery({
    queryKey: ['md', 'arrival-rate', type, groupBy, committed],
    queryFn: () => mdApi.arrivalRate(committed, type, groupBy),
    placeholderData: keepPreviousData,
  });

  const rows = q.data?.rows ?? [];
  const totals = q.data?.totals;

  const rendered = useMemo(
    () =>
      rows.map((r) => ({
        ...r,
        short_name: stripPrefix(r.name, 20),
      })),
    [rows],
  );

  const showWalkin = type === 'consultation';

  return (
    <MdPanel
      title="Arrival Rate"
      actions={
        <span className="text-[12px] font-medium text-fg-subtle">
          {periodLabel(state.from, state.to)}
        </span>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-hairline/60 pb-2.5">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-subtle">
            Type
          </span>
          <ViewToggle
            value={type}
            onChange={setType}
            options={[
              { value: 'consultation', label: 'Consultations' },
              { value: 'treatment', label: 'Treatments' },
            ]}
            ariaLabel="Appointment type"
          />
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-subtle">
            Group by
          </span>
          <ViewToggle
            value={groupBy}
            onChange={setGroupBy}
            options={[
              { value: 'branch', label: 'Branch' },
              { value: 'category', label: 'Category' },
            ]}
            ariaLabel="Grouping"
          />
        </div>
      </div>
      {q.isLoading ? (
        <div className="space-y-1.5">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-7 w-full" />
          ))}
        </div>
      ) : rendered.length === 0 ? (
        <MdEmpty>No appointments in range</MdEmpty>
      ) : (
        <>
          <div className="max-h-[520px] overflow-y-auto rounded-md ring-1 ring-inset ring-hairline/40">
            <div
              className={cn(
                'sticky top-0 z-10 grid gap-2 border-b border-hairline/60 bg-elevated px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-subtle',
                showWalkin
                  ? 'grid-cols-[1.5rem_minmax(0,1fr)_3.5rem_3.5rem_3.5rem_3.5rem]'
                  : 'grid-cols-[1.5rem_minmax(0,1fr)_3.5rem_4rem_4rem]',
              )}
            >
              <span>#</span>
              <span>{groupBy === 'branch' ? 'Branch' : 'Category'}</span>
              <span className="text-right">Rate</span>
              <span className="text-right">Arrived</span>
              <span className="text-right">Total</span>
              {showWalkin && <span className="text-right">Walk-in</span>}
            </div>
            <ul className="divide-y divide-hairline/25">
              {rendered.map((r, i) => (
                <li
                  key={`${r.id}-${i}`}
                  className={cn(
                    'grid gap-2 px-3 py-1.5 text-[12px] transition-colors hover:bg-slate-50/70',
                    showWalkin
                      ? 'grid-cols-[1.5rem_minmax(0,1fr)_3.5rem_3.5rem_3.5rem_3.5rem]'
                      : 'grid-cols-[1.5rem_minmax(0,1fr)_3.5rem_4rem_4rem]',
                  )}
                >
                  <span className="text-fg-subtle tabular-nums">{i + 1}</span>
                  <span
                    className="flex min-w-0 items-center gap-2"
                    title={r.name}
                  >
                    <span
                      className="size-1.5 shrink-0 rounded-full"
                      style={{ background: tierHex(r.arrival_rate) }}
                    />
                    <span className="truncate font-medium text-fg">
                      {r.short_name}
                    </span>
                  </span>
                  <span
                    className={cn(
                      'text-right font-semibold tabular-nums',
                      tierClass(r.arrival_rate),
                    )}
                  >
                    {r.arrival_rate !== null ? `${r.arrival_rate.toFixed(1)}%` : '—'}
                  </span>
                  <span className="text-right tabular-nums text-fg">{r.arrived.toLocaleString()}</span>
                  <span className="text-right tabular-nums text-fg-subtle">
                    {r.total.toLocaleString()}
                  </span>
                  {showWalkin && (
                    <span className="text-right tabular-nums text-fg-subtle">
                      {r.walkin.toLocaleString()}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
          {totals && (
            <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-hairline/60 pt-2 text-[11.5px] text-fg-subtle">
              <span>
                Overall{' '}
                <span className={cn('font-semibold', tierClass(totals.arrival_rate))}>
                  {totals.arrival_rate !== null ? `${totals.arrival_rate.toFixed(1)}%` : '—'}
                </span>
                <span>
                  {' '}
                  · {totals.arrived.toLocaleString()}/{totals.total.toLocaleString()}{' '}
                  {type === 'consultation' ? 'consultations' : 'treatments'}
                </span>
              </span>
              {showWalkin && totals.walkin > 0 && (
                <span>
                  Walk-ins{' '}
                  <span className="font-semibold text-fg">
                    {totals.walkin.toLocaleString()}
                  </span>
                  {' '}
                  (
                  {totals.arrived > 0
                    ? `${((totals.walkin / totals.arrived) * 100).toFixed(1)}%`
                    : '—'}{' '}
                  of arrivals)
                </span>
              )}
            </div>
          )}
        </>
      )}
    </MdPanel>
  );
}

function stripPrefix(name: string, max: number): string {
  const stripped = name.replace(/^\s*cutera\s+/i, '').trim() || name;
  return stripped.length > max ? `${stripped.slice(0, max - 1)}…` : stripped;
}

function tierHex(rate: number | null): string {
  if (rate === null) return '#e2e8f0';
  if (rate >= 50) return '#10b981';
  if (rate >= 45) return '#f59e0b';
  return '#ef4444';
}

function tierClass(rate: number | null): string {
  if (rate === null) return 'text-slate-400';
  if (rate >= 50) return 'text-emerald-600';
  if (rate >= 45) return 'text-amber-600';
  return 'text-red-600';
}

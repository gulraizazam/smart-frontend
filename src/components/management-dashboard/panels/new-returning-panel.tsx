import { useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { mdApi } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { mdCurrencyCompact } from '@/lib/management-dashboard/format';
import type { NewReturningRow } from '@/lib/management-dashboard/types';
import { MdEmpty, MdPanel } from '../shared/panel';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';

/**
 * New vs Returning — acquisition-vs-repeat patient mix per branch, with a
 * company-wide summary at the top and outlier flags on rows that deviate
 * from the account average. Focuses strictly on "who's coming in (new vs
 * repeat)?"; the sibling ClientRetentionRatePanel owns the follow-up
 * retention rate signal.
 */
export function NewReturningPanel() {
  const { committed } = useManagementFilters();
  const q = useQuery({
    queryKey: ['md', 'new-returning', committed],
    queryFn: () => mdApi.newReturning(committed),
    placeholderData: keepPreviousData,
  });

  const rows = q.data?.rows ?? [];

  return (
    <MdPanel
      title="New vs Returning"
      subtitle="Per-branch mix of first-time vs repeat patients"
    >
      {q.isLoading ? (
        <div className="space-y-1.5">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-6 w-full" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <MdEmpty>No patient activity in range</MdEmpty>
      ) : (
        <SplitList rows={rows} />
      )}
    </MdPanel>
  );
}

function SplitList({ rows }: { rows: NewReturningRow[] }) {
  const sorted = useMemo(
    () => rows.slice().sort((a, b) => (b.new_patients + b.returning_patients) - (a.new_patients + a.returning_patients)),
    [rows],
  );

  // Account-wide aggregate + per-branch stddev. Individual branch mix
  // bars only become actionable when one visibly deviates from the
  // account average, so we pre-compute the baseline here and use it to
  // flag outliers in the list.
  const summary = useMemo(() => {
    if (rows.length === 0) return null;
    const totals = rows.reduce(
      (acc, r) => ({
        new: acc.new + r.new_patients,
        returning: acc.returning + r.returning_patients,
      }),
      { new: 0, returning: 0 },
    );
    const total = totals.new + totals.returning;
    if (total === 0) return null;
    const companyNewPct = (totals.new / total) * 100;
    const companyReturningPct = 100 - companyNewPct;
    // Single baseline: the volume-weighted pooled average shown in the
    // header. Stddev measures dispersion of branch new% AROUND that
    // baseline so the displayed average and the "vs avg" column agree
    // on the same anchor — no inconsistency between what the user sees
    // and what the outlier detector compares against.
    const variance =
      rows.reduce((s, r) => s + (r.new_pct - companyNewPct) ** 2, 0) / rows.length;
    const stddev = Math.sqrt(variance);
    const healthy = rows.filter((r) => r.health === 'green').length;
    return {
      companyNewPct,
      companyReturningPct,
      total,
      newCount: totals.new,
      returningCount: totals.returning,
      stddev,
      healthy,
      branches: rows.length,
    };
  }, [rows]);

  // Outlier = > 1σ from the per-branch mean on new_pct. Clamp stddev
  // floor to 3 pts so tightly-clustered accounts don't fire spurious
  // flags ("everyone's within a point of each other but someone's 1.5σ
  // off — big deal!").
  const outlierThreshold = summary ? Math.max(summary.stddev, 3) : 3;

  return (
    <div className="overflow-x-auto">
      {summary && <CompanySummary summary={summary} />}
      <div className="grid min-w-full grid-cols-[1.5rem_minmax(0,2fr)_3.5rem_minmax(100px,1fr)_3.25rem_2.75rem_0.75rem] gap-2 border-b border-hairline/60 pb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">
        <span>#</span>
        <span>Branch</span>
        <span className="text-right">New / Ret</span>
        <span>Mix</span>
        <span className="text-right">Total</span>
        <span className="text-right">vs avg</span>
        <span className="sr-only">Health</span>
      </div>
      <ul className="divide-y divide-hairline/25">
        {sorted.map((r, i) => {
          const delta = summary ? r.new_pct - summary.companyNewPct : 0;
          const isOutlier = summary ? Math.abs(delta) > outlierThreshold : false;
          return (
            <li
              key={r.branch_id}
              className="grid grid-cols-[1.5rem_minmax(0,2fr)_3.5rem_minmax(100px,1fr)_3.25rem_2.75rem_0.75rem] items-center gap-2 py-1.5 text-[12px] leading-[1.4] transition-colors hover:bg-slate-50/70"
              title={splitTooltip(r, summary?.companyNewPct)}
            >
              <span className="tabular-nums text-slate-400">{i + 1}</span>
              <span className={cn('truncate font-medium', isOutlier ? 'text-slate-900' : 'text-slate-700')}>
                {r.branch_name}
              </span>
              <span className="text-right tabular-nums text-slate-700">
                <span className="text-sky-600">{r.new_patients}</span>
                <span className="mx-0.5 text-slate-300">/</span>
                <span className="text-indigo-700">{r.returning_patients}</span>
              </span>
              <MixBar newPct={r.new_pct} returningPct={r.returning_pct} />
              <span className="text-right tabular-nums font-semibold text-slate-900">
                {(r.new_patients + r.returning_patients).toLocaleString()}
              </span>
              <DeltaChip delta={delta} highlight={isOutlier} />
              <HealthDot health={r.health} />
            </li>
          );
        })}
      </ul>

      <div className="mt-2 flex items-center gap-3 text-[10.5px] text-slate-400">
        <span className="flex items-center gap-1">
          <span className="inline-block size-2 rounded-sm bg-sky-400" /> New
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block size-2 rounded-sm bg-indigo-700" /> Returning
        </span>
        <span className="ml-auto flex items-center gap-1">
          Outliers highlighted are &gt; {outlierThreshold.toFixed(1)} pts from company average
        </span>
      </div>
    </div>
  );
}

function CompanySummary({
  summary,
}: {
  summary: {
    companyNewPct: number;
    companyReturningPct: number;
    total: number;
    newCount: number;
    returningCount: number;
    healthy: number;
    branches: number;
  };
}) {
  return (
    <div className="mb-3 rounded-md border-l-2 border-indigo-500 bg-slate-50/80 px-3 py-2">
      <div className="flex items-baseline justify-between gap-3">
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">
            Company average
          </div>
          <div className="mt-0.5 flex items-baseline gap-2 text-[14px] font-semibold text-slate-900">
            <span className="text-sky-600 tabular-nums">{summary.companyNewPct.toFixed(1)}%</span>
            <span className="text-[11px] font-medium text-slate-400">new</span>
            <span className="text-slate-300">·</span>
            <span className="text-indigo-700 tabular-nums">{summary.companyReturningPct.toFixed(1)}%</span>
            <span className="text-[11px] font-medium text-slate-400">returning</span>
          </div>
        </div>
        <div className="text-right text-[11px] text-slate-500">
          <div className="tabular-nums">
            <span className="font-semibold text-slate-900">{summary.total.toLocaleString()}</span>{' '}
            patients
          </div>
          <div>
            <span className={cn('tabular-nums font-medium', summary.healthy === summary.branches ? 'text-emerald-600' : 'text-slate-600')}>
              {summary.healthy}/{summary.branches}
            </span>{' '}
            healthy
          </div>
        </div>
      </div>
      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-hairline/40">
        <div className="flex h-full">
          <div className="h-full bg-sky-400" style={{ width: `${summary.companyNewPct.toFixed(2)}%` }} />
          <div className="h-full bg-indigo-700" style={{ width: `${summary.companyReturningPct.toFixed(2)}%` }} />
        </div>
      </div>
    </div>
  );
}

function MixBar({ newPct, returningPct }: { newPct: number; returningPct: number }) {
  return (
    <div className="h-2.5 w-full overflow-hidden rounded-full bg-hairline/40">
      <div className="flex h-full">
        <div className="h-full bg-sky-400" style={{ width: `${newPct.toFixed(2)}%` }} />
        <div className="h-full bg-indigo-700" style={{ width: `${returningPct.toFixed(2)}%` }} />
      </div>
    </div>
  );
}

function DeltaChip({ delta, highlight }: { delta: number; highlight: boolean }) {
  if (!Number.isFinite(delta)) {
    return <span className="text-right text-slate-300">—</span>;
  }
  const rounded = delta.toFixed(1);
  const sign = delta > 0 ? '+' : '';
  const tone = !highlight
    ? 'text-slate-400'
    : delta > 0
    ? 'bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-100'
    : 'bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-100';
  return (
    <span
      className={cn(
        'inline-block rounded px-1 text-right text-[11px] tabular-nums',
        highlight && 'font-semibold',
        tone,
      )}
    >
      {sign}
      {rounded}
    </span>
  );
}

function splitTooltip(r: NewReturningRow, companyNewPct?: number): string {
  const total = r.new_patients + r.returning_patients;
  const parts = [
    `${r.branch_name}`,
    `${total} patients · ${r.new_pct.toFixed(1)}% new / ${r.returning_pct.toFixed(1)}% returning`,
    `Revenue from new: ${mdCurrencyCompact(r.new_revenue)} (${r.new_revenue_pct.toFixed(1)}%)`,
  ];
  if (companyNewPct !== undefined) {
    const diff = r.new_pct - companyNewPct;
    parts.push(`vs company avg (${companyNewPct.toFixed(1)}%): ${diff > 0 ? '+' : ''}${diff.toFixed(1)} pts`);
  }
  if (r.retention_rate !== null) {
    parts.push(`Retention (prior → now): ${r.retention_rate.toFixed(1)}% (${r.retained_from_prior}/${r.prior_active})`);
  }
  parts.push(`Health: ${healthLabel(r.health)}`);
  return parts.join('\n');
}

function HealthDot({ health }: { health: NewReturningRow['health'] }) {
  const color = healthColor(health);
  return (
    <span
      aria-label={healthLabel(health)}
      title={healthLabel(health)}
      className="inline-block size-2 shrink-0 rounded-full ring-1 ring-white"
      style={{ background: color }}
    />
  );
}

function healthColor(h: NewReturningRow['health']): string {
  return h === 'green'
    ? '#10b981'
    : h === 'amber'
    ? '#f59e0b'
    : h === 'red'
    ? '#f43f5e'
    : '#cbd5e1';
}

function healthLabel(h: NewReturningRow['health']): string {
  return h === 'green'
    ? 'Healthy mix'
    : h === 'amber'
    ? 'Check balance'
    : h === 'red'
    ? 'Acquisition-dependent'
    : 'No data';
}

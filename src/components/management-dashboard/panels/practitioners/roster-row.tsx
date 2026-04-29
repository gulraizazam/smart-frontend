import { useState } from 'react';
import { ChevronRight, MoreHorizontal, TrendingDown, TrendingUp } from 'lucide-react';
import { cn } from '@/lib/cn';
import {
  compositeZ,
  zBand,
  zScore,
  type AggregatedUtilization,
  type PeopleRowStats,
} from '@/lib/management-dashboard/practitioners/derive';
import { mdCurrencyCompact, mdPercent } from '@/lib/management-dashboard/format';
import type { AtRiskByDoctorRow, PeopleRow } from '@/lib/management-dashboard/types';

/** The 8 z-dot metrics shown on every roster row. */
export type DotMetric =
  | 'revenue'
  | 'conversion_rate'
  | 'avg_client_value'
  | 'upsell_revenue'
  | 'feedback_score'
  | 'return_rate'
  | 'return_rate_any_doctor'
  | 'utilization_pct';

export const DOT_METRICS: ReadonlyArray<{
  key: DotMetric;
  label: string;
  shortLabel: string;
  format: (v: number | null | undefined) => string;
}> = [
  { key: 'revenue', label: 'Revenue', shortLabel: 'Rev', format: (v) => mdCurrencyCompact(typeof v === 'number' ? v : null) },
  { key: 'conversion_rate', label: 'Conversion', shortLabel: 'Conv', format: (v) => mdPercent(typeof v === 'number' ? v : null) },
  { key: 'avg_client_value', label: 'Avg client value', shortLabel: 'ACV', format: (v) => mdCurrencyCompact(typeof v === 'number' ? v : null) },
  { key: 'upsell_revenue', label: 'Upsell revenue', shortLabel: 'Upsell', format: (v) => mdCurrencyCompact(typeof v === 'number' ? v : null) },
  { key: 'feedback_score', label: 'Feedback', shortLabel: 'Fbk', format: (v) => (typeof v === 'number' ? v.toFixed(1) : '—') },
  { key: 'return_rate', label: 'Loyalty (same-doctor return)', shortLabel: 'Loyal', format: (v) => mdPercent(typeof v === 'number' ? v : null) },
  { key: 'return_rate_any_doctor', label: 'Institutional retention (any-doctor)', shortLabel: 'Inst', format: (v) => mdPercent(typeof v === 'number' ? v : null) },
  { key: 'utilization_pct', label: 'Utilisation', shortLabel: 'Util', format: (v) => mdPercent(typeof v === 'number' ? v : null) },
];

/** Resolve the row's value for a given dot metric — pulling from PeopleRow
 *  or from the aggregated utilization map for util %. */
export function resolveMetric(
  row: PeopleRow,
  metric: DotMetric,
  utilByResource: ReadonlyMap<number, AggregatedUtilization>,
): number | null {
  switch (metric) {
    case 'revenue':
      return row.revenue;
    case 'conversion_rate':
      return row.conversion_rate;
    case 'avg_client_value':
      return row.avg_client_value;
    case 'upsell_revenue':
      return row.upsell_revenue;
    case 'feedback_score':
      return row.feedback_score;
    case 'return_rate':
      return row.return_rate;
    case 'return_rate_any_doctor':
      return row.return_rate_any_doctor ?? null;
    case 'utilization_pct':
      return utilByResource.get(row.resource_id)?.util_pct ?? null;
  }
}

/** Mean+stddev lookup keyed by the same metric IDs. */
export function statsFor(stats: PeopleRowStats, metric: DotMetric) {
  switch (metric) {
    case 'revenue': return stats.revenue;
    case 'conversion_rate': return stats.conversion_rate;
    case 'avg_client_value': return stats.avg_client_value;
    case 'upsell_revenue': return stats.upsell_revenue;
    case 'feedback_score': return stats.feedback_score;
    case 'return_rate': return stats.return_rate;
    case 'return_rate_any_doctor': return stats.return_rate_any_doctor;
    case 'utilization_pct': return stats.utilization_pct;
  }
}

export function RosterRow({
  row,
  stats,
  utilByResource,
  atRisk,
  selected,
  onSelect,
  onAction,
}: {
  row: PeopleRow;
  stats: PeopleRowStats;
  utilByResource: ReadonlyMap<number, AggregatedUtilization>;
  atRisk: AtRiskByDoctorRow | null;
  selected: boolean;
  onSelect: () => void;
  onAction: (kind: 'view' | 'schedule' | 'open_at_risk') => void;
}) {
  const [open, setOpen] = useState(false);
  const composite = compositeZ(row, stats);
  const compositeBand = zBand(composite);

  return (
    <div
      className={cn(
        'group relative grid grid-cols-[minmax(0,1.6fr)_auto_minmax(0,1.2fr)_auto_auto] items-center gap-3 px-3 py-2 transition-colors',
        'border-b border-hairline/40 last:border-b-0',
        'cursor-pointer hover:bg-surface/70',
        selected && 'bg-surface ring-1 ring-inset ring-hairline',
      )}
      onClick={onSelect}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      {/* Composite-band stripe at left */}
      <span
        className={cn(
          'pointer-events-none absolute left-0 top-1 bottom-1 w-0.5 rounded-full',
          compositeBand === 'good' && 'bg-emerald-400',
          compositeBand === 'bad' && 'bg-rose-400',
          compositeBand === 'muted' && 'bg-transparent',
        )}
        aria-hidden
      />

      {/* Name + role */}
      <div className="min-w-0">
        <div className="truncate text-[13px] font-medium text-fg">{row.resource_name}</div>
        <div className="text-[10.5px] uppercase tracking-wide text-fg-subtle/80">
          {row.resource_type}
          {atRisk && atRisk.at_risk_count > 0 ? (
            <span className="ml-2 rounded-full bg-rose-50 px-1.5 py-px text-[10px] font-medium text-rose-700">
              {atRisk.at_risk_count} at-risk · {mdCurrencyCompact(atRisk.recoverable_value)}
            </span>
          ) : null}
        </div>
      </div>

      {/* 8 z-dots */}
      <div className="flex items-center gap-1">
        {DOT_METRICS.map((m) => {
          const value = resolveMetric(row, m.key, utilByResource);
          const s = statsFor(stats, m.key);
          if (value === null || value === undefined || s.n < 2) {
            return <DotEmpty key={m.key} label={m.label} />;
          }
          const z = zScore(value, s.mean, s.stddev);
          return (
            <Dot
              key={m.key}
              band={zBand(z)}
              title={`${m.label}: ${m.format(value)} (z=${z.toFixed(2)})`}
            />
          );
        })}
      </div>

      {/* Sparkline */}
      <div className="flex items-center justify-end">
        <Sparkline series={row.trend_series ?? []} />
      </div>

      {/* Trend arrow */}
      <div className="flex w-5 justify-center">
        {row.trend_slope_pct === undefined || row.trend_slope_pct === null ? (
          <span className="text-fg-subtle/40">—</span>
        ) : row.trend_slope_pct > 1 ? (
          <TrendingUp className="size-3.5 text-emerald-600" />
        ) : row.trend_slope_pct < -1 ? (
          <TrendingDown className="size-3.5 text-rose-600" />
        ) : (
          <span className="text-fg-subtle/60">→</span>
        )}
      </div>

      {/* Revenue + chevron */}
      <div className="flex items-center gap-2">
        <span className="text-right text-[13.5px] font-semibold tabular-nums text-fg">
          {mdCurrencyCompact(row.revenue)}
        </span>
        <ChevronRight className="size-3.5 text-fg-subtle/60 transition-transform group-hover:translate-x-0.5" />
      </div>

      {/* Bloom — full numbers + actions. Renders below the main row when hovered. */}
      {open ? (
        <div className="col-span-full mt-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-md bg-elevated px-2 py-1.5 ring-1 ring-inset ring-hairline">
          <dl className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-[11.5px]">
            {DOT_METRICS.map((m) => {
              const value = resolveMetric(row, m.key, utilByResource);
              return (
                <div key={m.key} className="flex items-baseline gap-1">
                  <dt className="text-fg-subtle">{m.shortLabel}</dt>
                  <dd className="font-semibold tabular-nums text-fg">{m.format(value)}</dd>
                </div>
              );
            })}
          </dl>
          <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
            <ActionButton onClick={() => onAction('view')} label="View profile" />
            <ActionButton onClick={() => onAction('schedule')} label="Schedule 1:1" />
            {atRisk && atRisk.at_risk_count > 0 ? (
              <ActionButton onClick={() => onAction('open_at_risk')} label="Open at-risk list" />
            ) : null}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelect();
              }}
              className="rounded-md p-0.5 text-fg-subtle hover:bg-surface hover:text-fg"
              aria-label="More"
            >
              <MoreHorizontal className="size-3.5" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Dot({ band, title }: { band: 'good' | 'bad' | 'muted'; title: string }) {
  return (
    <span
      title={title}
      className={cn(
        'inline-block size-2 rounded-full',
        band === 'good' && 'bg-emerald-500',
        band === 'bad' && 'bg-rose-500',
        band === 'muted' && 'bg-slate-300',
      )}
      aria-label={title}
    />
  );
}

function DotEmpty({ label }: { label: string }) {
  return (
    <span
      title={`${label}: —`}
      className="inline-block size-2 rounded-full ring-1 ring-inset ring-slate-200"
      aria-label={`${label}: not available`}
    />
  );
}

function Sparkline({ series }: { series: number[] }) {
  if (!series || series.length < 2) {
    return <span className="text-[11px] text-fg-subtle/40">no trend</span>;
  }
  const max = Math.max(...series);
  const min = Math.min(...series);
  const range = max - min || 1;
  const w = 70;
  const h = 14;
  const dx = w / (series.length - 1);
  const points = series
    .map((v, i) => {
      const x = i * dx;
      const y = h - ((v - min) / range) * h;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg width={w} height={h} className="text-fg-subtle">
      <polyline
        points={points}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

function ActionButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-full bg-surface px-2 py-0.5 text-[10.5px] font-medium text-fg ring-1 ring-inset ring-hairline transition-colors hover:bg-fg hover:text-elevated"
    >
      {label}
    </button>
  );
}

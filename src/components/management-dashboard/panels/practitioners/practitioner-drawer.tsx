import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { mdCurrencyCompact, mdCurrencyFull } from '@/lib/management-dashboard/format';
import {
  zBand,
  zScore,
  type AggregatedUtilization,
  type PeopleRowStats,
} from '@/lib/management-dashboard/practitioners/derive';
import type {
  AtRiskByDoctorRow,
  PeopleRow,
} from '@/lib/management-dashboard/types';
import { DOT_METRICS, resolveMetric, statsFor } from './roster-row';

/**
 * Practitioner drawer — side-anchored full-height pane shown when a row /
 * heat-strip bar / scatter point is clicked. Built on Radix Dialog with
 * custom positioning (the shared `DialogContent` is centred; we need a
 * side variant). Composition mirrors the leaderboard's z-coloured cells
 * but with full numbers and a trend chart.
 */
export function PractitionerDrawer({
  open,
  onOpenChange,
  row,
  stats,
  utilByResource,
  atRisk,
  onAction,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  row: PeopleRow | null;
  stats: PeopleRowStats;
  utilByResource: ReadonlyMap<number, AggregatedUtilization>;
  atRisk: AtRiskByDoctorRow | null;
  onAction: (kind: 'schedule' | 'open_at_risk') => void;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className={cn(
            'fixed inset-0 z-50 bg-fg/30',
            'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
          )}
        />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          // Project-wide modal rule — outside-click does not close. Only
          // the X / ESC / explicit Cancel paths dismiss. Matches the
          // shared DialogContent / DialogSheet defaults in ui/dialog.tsx.
          onPointerDownOutside={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
          className={cn(
            'fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col bg-elevated shadow-xl ring-1 ring-inset ring-hairline',
            'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:slide-in-from-right data-[state=closed]:slide-out-to-right',
          )}
        >
          <DialogPrimitive.Title className="sr-only">
            Practitioner profile
          </DialogPrimitive.Title>
          {row ? (
            <Body
              row={row}
              stats={stats}
              utilByResource={utilByResource}
              atRisk={atRisk}
              onAction={onAction}
            />
          ) : (
            <div className="p-8 text-fg-subtle">Loading…</div>
          )}
          <DialogPrimitive.Close
            className="absolute right-3 top-3 rounded-md p-1 text-fg-subtle hover:bg-surface hover:text-fg"
            aria-label="Close"
          >
            <X className="size-4" />
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function Body({
  row,
  stats,
  utilByResource,
  atRisk,
  onAction,
}: {
  row: PeopleRow;
  stats: PeopleRowStats;
  utilByResource: ReadonlyMap<number, AggregatedUtilization>;
  atRisk: AtRiskByDoctorRow | null;
  onAction: (kind: 'schedule' | 'open_at_risk') => void;
}) {
  const series = row.trend_series ?? [];
  return (
    <>
      <header className="border-b border-hairline/60 px-5 pb-3 pt-4">
        <p className="text-[10.5px] uppercase tracking-wide text-fg-subtle">
          {row.resource_type}
        </p>
        <h2 className="mt-0.5 text-[18px] font-semibold tracking-tight text-fg">
          {row.resource_name}
        </h2>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-4">
        {/* KPI tiles */}
        <div className="grid grid-cols-2 gap-2">
          {DOT_METRICS.map((m) => {
            const v = resolveMetric(row, m.key, utilByResource);
            const s = statsFor(stats, m.key);
            const z =
              typeof v === 'number' && s.n >= 2 ? zScore(v, s.mean, s.stddev) : 0;
            const band = zBand(z);
            return (
              <div
                key={m.key}
                className={cn(
                  'rounded-md px-2.5 py-2 ring-1 ring-inset',
                  band === 'good' && 'bg-emerald-50/60 ring-emerald-100',
                  band === 'bad' && 'bg-rose-50/60 ring-rose-100',
                  band === 'muted' && 'bg-surface ring-hairline',
                )}
              >
                <div className="text-[10.5px] uppercase tracking-wide text-fg-subtle">
                  {m.label}
                </div>
                <div className="mt-0.5 text-[14.5px] font-semibold tabular-nums text-fg">
                  {m.format(v)}
                </div>
              </div>
            );
          })}
        </div>

        {/* Revenue trend */}
        <div>
          <div className="mb-1.5 flex items-baseline justify-between">
            <h3 className="text-[12px] font-semibold uppercase tracking-wide text-fg-subtle">
              Revenue trend (6 months)
            </h3>
            {row.trend_slope_pct !== undefined && row.trend_slope_pct !== null ? (
              <span
                className={cn(
                  'text-[11px] font-semibold tabular-nums',
                  row.trend_slope_pct > 1
                    ? 'text-emerald-700'
                    : row.trend_slope_pct < -1
                      ? 'text-rose-700'
                      : 'text-fg-subtle',
                )}
              >
                {row.trend_slope_pct > 0 ? '+' : ''}
                {row.trend_slope_pct.toFixed(1)}%/mo
              </span>
            ) : null}
          </div>
          {series.length >= 2 ? (
            <BigSparkline series={series} />
          ) : (
            <div className="flex h-[80px] items-center justify-center rounded-md bg-surface text-[11.5px] text-fg-subtle">
              Trend not available yet.
            </div>
          )}
        </div>

        {/* At-risk summary */}
        <div className="rounded-md bg-surface p-3">
          <div className="flex items-baseline justify-between">
            <h3 className="text-[12px] font-semibold uppercase tracking-wide text-fg-subtle">
              At-risk patients
            </h3>
            {atRisk ? (
              <span className="text-[12px] tabular-nums text-fg">
                {atRisk.at_risk_count} ·{' '}
                {mdCurrencyCompact(atRisk.recoverable_value)} recoverable
              </span>
            ) : null}
          </div>
          {atRisk ? (
            <>
              <div className="mt-1.5 flex items-center gap-2 text-[11px] text-fg-subtle">
                <Pill label={`Cadence ${atRisk.signal_breakdown.cadence_break}`} />
                <Pill label={`Abandoned ${atRisk.signal_breakdown.abandoned_package}`} />
                <Pill label={`Broken ${atRisk.signal_breakdown.broken_commitment}`} />
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] text-fg-subtle">
                <div>
                  Prepaid unused:{' '}
                  <span className="font-medium tabular-nums text-fg">
                    {mdCurrencyFull(atRisk.prepaid_unused)}
                  </span>
                </div>
                <div>
                  Recoverable:{' '}
                  <span className="font-medium tabular-nums text-fg">
                    {mdCurrencyFull(atRisk.recoverable_value)}
                  </span>
                </div>
              </div>
            </>
          ) : (
            <p className="mt-1.5 text-[11.5px] text-fg-subtle">
              No at-risk patients tracked under this practitioner — or the
              <code className="mx-1 rounded bg-elevated px-1 text-[11px]">at-risk-by-doctor</code>
              endpoint hasn't shipped yet.
            </p>
          )}
        </div>
      </div>

      <footer className="flex items-center justify-end gap-2 border-t border-hairline/60 px-5 py-3">
        {atRisk && atRisk.at_risk_count > 0 ? (
          <button
            type="button"
            onClick={() => onAction('open_at_risk')}
            className="rounded-md bg-surface px-3 py-1.5 text-[12px] font-medium text-fg ring-1 ring-inset ring-hairline hover:bg-fg hover:text-elevated"
          >
            Open at-risk list
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => onAction('schedule')}
          className="rounded-md bg-fg px-3 py-1.5 text-[12px] font-medium text-elevated hover:bg-fg/90"
        >
          Schedule 1:1
        </button>
      </footer>
    </>
  );
}

function Pill({ label }: { label: string }) {
  return (
    <span className="rounded-full bg-elevated px-2 py-0.5 text-[10.5px] text-fg ring-1 ring-inset ring-hairline">
      {label}
    </span>
  );
}

function BigSparkline({ series }: { series: number[] }) {
  const max = Math.max(...series);
  const min = Math.min(...series);
  const range = max - min || 1;
  const w = 320;
  const h = 80;
  const dx = w / (series.length - 1);
  const points = series
    .map((v, i) => {
      const x = i * dx;
      const y = h - ((v - min) / range) * h;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-20 w-full text-emerald-600">
      <polyline
        points={points}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

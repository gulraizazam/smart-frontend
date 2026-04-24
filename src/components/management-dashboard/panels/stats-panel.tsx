import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Activity, ArrowDownRight, ArrowUpRight, Minus, Stethoscope, TrendingUp, Wallet } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { mdApi } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import { periodLabel } from '@/lib/management-dashboard/format';
import { MdEmpty, MdPanel } from '../shared/panel';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';

/**
 * Row-1 left: Stats (4 neutral tiles with accent icons) + Sales-by-centre
 * bars. Palette follows Linear/Vercel conventions — monochrome base,
 * accent reserved for emphasis, not decoration.
 */
export function StatsPanel() {
  const { committed, state } = useManagementFilters();
  const q = useQuery({
    queryKey: ['md', 'overview', committed],
    queryFn: () => mdApi.overview(committed),
    placeholderData: keepPreviousData,
  });

  const stats = q.data?.stats;
  const centre = q.data?.centre_sales;

  return (
    <MdPanel
      title="Stats"
      subtitle={<span className="font-medium">{periodLabel(state.from, state.to)}</span>}
      inlineSubtitle
    >
      <div className="grid grid-cols-2 gap-2">
        <Tile
          label="Sales"
          prefix="PKR"
          value={stats ? formatNumber(Math.round(stats.sales ?? 0)) : '—'}
          delta={stats?.deltas?.sales_pct ?? null}
          loading={q.isLoading}
          tone="emerald"
          icon={Wallet}
        />
        <Tile
          label="Revenue"
          prefix="PKR"
          value={stats ? formatNumber(Math.round(stats.revenue ?? 0)) : '—'}
          delta={stats?.deltas?.revenue_pct ?? null}
          loading={q.isLoading}
          tone="indigo"
          icon={TrendingUp}
        />
        <Tile
          label="Consultations"
          value={stats ? formatNumber(stats.consultations_arrived ?? 0) : '0'}
          secondary={stats ? arrivalSecondary(stats.consultations_arrived, stats.consultations_total) : null}
          delta={stats?.deltas?.consultations_arrived_pct ?? null}
          loading={q.isLoading}
          tone="sky"
          icon={Stethoscope}
        />
        <Tile
          label="Treatments"
          value={stats ? formatNumber(stats.treatments_arrived ?? 0) : '0'}
          secondary={stats ? arrivalSecondary(stats.treatments_arrived, stats.treatments_total) : null}
          delta={stats?.deltas?.treatments_arrived_pct ?? null}
          loading={q.isLoading}
          tone="violet"
          icon={Activity}
        />
      </div>

      <div className="mt-3">
        <div className="mb-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-fg-subtle">
          Sales by centre
        </div>
        {q.isLoading ? (
          <div className="space-y-1">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-6 w-full" />
            ))}
          </div>
        ) : (
          <CentreSalesList rows={centre?.rows ?? []} total={centre?.total ?? 0} />
        )}
      </div>
    </MdPanel>
  );
}

type Tone = 'emerald' | 'indigo' | 'sky' | 'violet';

// Tiles share a neutral slate surface; only the 2px left accent and a
// small inline icon in the label row carry color. Icon stays at label
// size so it never competes with the headline number.
const TONES: Record<Tone, { accent: string; icon: string }> = {
  emerald: { accent: 'border-l-emerald-500', icon: 'text-emerald-600' },
  indigo: { accent: 'border-l-indigo-500', icon: 'text-indigo-600' },
  sky: { accent: 'border-l-sky-500', icon: 'text-sky-600' },
  violet: { accent: 'border-l-violet-500', icon: 'text-violet-600' },
};

function Tile({
  label,
  value,
  prefix,
  secondary,
  delta,
  loading,
  tone,
  icon: Icon,
}: {
  label: string;
  value: string;
  prefix?: string;
  secondary?: React.ReactNode;
  delta?: number | null;
  loading: boolean;
  tone: Tone;
  icon: LucideIcon;
}) {
  const t = TONES[tone];
  return (
    <div
      className={cn(
        'rounded-md border-l-2 bg-slate-50/80 px-3 py-2.5 transition-colors hover:bg-slate-50',
        t.accent,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
            <Icon aria-hidden className={cn('size-3.5', t.icon)} strokeWidth={2} />
            <span>{label}</span>
          </div>
          {loading ? (
            <Skeleton className="mt-1 h-5 w-28" />
          ) : (
            <div className="mt-0.5 flex items-baseline gap-1 leading-tight text-slate-900">
              {prefix && (
                <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">
                  {prefix}
                </span>
              )}
              <span className="text-[17px] font-semibold tracking-tight tabular-nums">{value}</span>
              {secondary}
            </div>
          )}
        </div>
        {!loading && delta !== undefined && <DeltaChip pct={delta} />}
      </div>
    </div>
  );
}

/**
 * Prior-period delta chip. Up = emerald, down = rose, flat / no baseline
 * = slate. Placed in the tile's top-right, never clipping behind the
 * watermark icon because it sits above it in the same flex row.
 */
function DeltaChip({ pct }: { pct: number | null }) {
  if (pct === null || pct === undefined) {
    return (
      <span
        title="No prior-period baseline"
        className="inline-flex items-center gap-0.5 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-400"
      >
        <Minus className="size-2.5" />
        n/a
      </span>
    );
  }
  const up = pct > 0;
  const flat = Math.abs(pct) < 0.1;
  const tone = flat
    ? 'bg-slate-100 text-slate-500'
    : up
    ? 'bg-emerald-50 text-emerald-700'
    : 'bg-rose-50 text-rose-700';
  const Glyph = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      title="vs same window, 1 month earlier"
      className={cn(
        'inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums',
        tone,
      )}
    >
      <Glyph className="size-2.5" />
      {up && !flat ? '+' : ''}
      {pct.toFixed(1)}%
    </span>
  );
}

function formatNumber(n: number): string {
  return n.toLocaleString();
}

/**
 * For the consultation / treatment tiles: the primary number is the
 * arrived count (what actually happened); the quieter secondary is
 * "/ booked · arrival%" so the ratio stays one glance away without
 * dominating the tile.
 */
function arrivalSecondary(arrived: number | null | undefined, total: number | null | undefined): React.ReactNode {
  const t = total ?? 0;
  const a = arrived ?? 0;
  if (t === 0) return null;
  const pct = (a / t) * 100;
  return (
    <span className="text-[11px] font-normal text-slate-400">
      / {t.toLocaleString()} · {pct.toFixed(0)}%
    </span>
  );
}

function CentreSalesList({
  rows,
  total,
}: {
  rows: { branch_id: number; branch_name: string; sales: number }[];
  total: number;
}) {
  if (rows.length === 0) return <MdEmpty>No centre sales in range</MdEmpty>;
  // Bars normalised to the leader so a small-share centre still shows a
  // visible bar; the numeric share-of-total sits in the text. Single
  // accent indigo — length alone encodes the signal.
  const max = rows.reduce((m, r) => Math.max(m, r.sales), 0) || 1;
  return (
    <ol className="space-y-1">
      {rows.map((r, i) => {
        const share = total > 0 ? (r.sales / total) * 100 : 0;
        const barPct = Math.max(3, (r.sales / max) * 100);
        return (
          <li key={r.branch_id}>
            <div className="flex items-baseline gap-2 text-[11.5px] leading-tight">
              <span className="w-3.5 shrink-0 text-slate-400">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate font-medium text-slate-700" title={r.branch_name}>
                {r.branch_name}
              </span>
              <span className="tabular-nums font-semibold text-slate-900">
                PKR {Math.round(r.sales).toLocaleString()}
              </span>
              <span className="w-10 shrink-0 text-right tabular-nums text-slate-400">
                {share.toFixed(1)}%
              </span>
            </div>
            <div className="mt-0.5 h-[3px] w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-sky-400"
                style={{ width: `${barPct.toFixed(2)}%` }}
              />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

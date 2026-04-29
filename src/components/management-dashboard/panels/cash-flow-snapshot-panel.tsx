import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Minus } from 'lucide-react';
import {
  fetchCashFlowSnapshot,
  type CashFlowDailyPoint,
  type CashFlowPool,
  type VendorBalance,
} from '@/lib/cashflow-api';
import { ApiError } from '@/lib/api';
import { formatCompact } from '@/lib/format';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';
import { MdPanel } from '../shared/panel';

/**
 * Cash position snapshot — half-width dashboard panel.
 *
 * Sections, top to bottom:
 *   1. Hero — Closing Balance with Net delta + opening starting line and
 *      a daily-net sparkline carrying the actual flow story.
 *   2. Pools — Cash and Bank as ranked lists with row-tinted heatmap
 *      backgrounds; section totals match the row hue (emerald / violet).
 *   3. Vendors — outstanding ledger balances, amber-tinted to signal
 *      liabilities to settle (distinct from the asset hues above).
 *
 * Container queries (`@container` + `@sm:`/`@md:`) make the internals
 * respond to the panel's actual width, so this works in either a
 * half-width slot or a future full-width /cashflow page without
 * duplicate layouts.
 *
 * Permissions are server-enforced; we don't gate client-side. On 401/403
 * we surface the status inline rather than silent-hiding.
 */
export function CashFlowSnapshotPanel() {
  // The dashboard endpoint is expensive (we collapsed it to a slim
  // route, but the per-section aggregations still walk the ledger
  // tables) so we cache aggressively. Cash flow numbers don't change
  // minute-to-minute on a management dashboard; 5-minute freshness
  // is plenty. `keepPreviousData` plus a 30-min `gcTime` mean the
  // second visit is instant and the data sticks around after navigation.
  const snapshot = useQuery({
    queryKey: ['cashflow', 'dashboard-snapshot'],
    queryFn: ({ signal }) => fetchCashFlowSnapshot(signal),
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
    retry: false,
  });

  const monthLabel = new Date().toLocaleString('en-US', { month: 'long', year: 'numeric' });

  if (snapshot.isError) {
    const err = snapshot.error;
    const status = err instanceof ApiError ? err.status : null;
    const msg =
      status === 401
        ? 'Sign in to view cash flow.'
        : status === 403
          ? "You don't have access to the cash flow dashboard."
          : err instanceof Error
            ? err.message
            : 'Failed to load cash flow.';
    return (
      <MdPanel title="Cash Flow Statement" className="@container">
        <div className="rounded-md border border-rose-200 bg-rose-50/60 px-3 py-3 text-[12.5px] text-rose-700">
          {msg}
          {status != null && <span className="ml-1 text-rose-500/80">({status})</span>}
        </div>
      </MdPanel>
    );
  }

  const summary = snapshot.data?.summary;
  const pools = snapshot.data?.pools ?? [];

  const cashPools = pools
    .filter((p) => p.type !== 'bank_account')
    .slice()
    .sort((a, b) => Number(b.cached_balance) - Number(a.cached_balance));
  const bankPools = pools
    .filter((p) => p.type === 'bank_account')
    .slice()
    .sort((a, b) => Number(b.cached_balance) - Number(a.cached_balance));
  const cashTotal = cashPools.reduce((a, p) => a + Number(p.cached_balance ?? 0), 0);
  const bankTotal = bankPools.reduce((a, p) => a + Number(p.cached_balance ?? 0), 0);

  return (
    <MdPanel title="Cash Flow Statement" className="@container">
      <Hero
        // Net pill = pool-state delta, NOT ledger-derived flow.
        // Uses summary.opening_balance (last day of previous month,
        // formula-projected) as the baseline so Net + Opening reconcile
        // back to Total Cash. The legacy `summary.net` (inflows minus
        // outflows from transaction tables) drifts from pool state when
        // bookkeeping isn't fully reconciled — see the parent panel
        // doc for context.
        net={
          summary?.opening_balance != null
            ? cashTotal + bankTotal - Number(summary.opening_balance)
            : null
        }
        cashTotal={cashTotal}
        bankTotal={bankTotal}
        dailyTrend={snapshot.data?.daily_trend ?? []}
        monthLabel={monthLabel}
        loading={snapshot.isLoading}
      />

      <div className="mt-2.5 border-t border-hairline/60 pt-2">
        <PoolList
          title="Cash"
          pools={cashPools}
          total={cashTotal}
          variant="cash"
          loading={snapshot.isLoading}
        />
      </div>

      {(snapshot.isLoading || bankPools.length > 0) && (
        <div className="mt-2">
          <PoolList
            title="Bank Accounts"
            pools={bankPools}
            total={bankTotal}
            variant="bank"
            loading={snapshot.isLoading}
          />
        </div>
      )}

      <div className="mt-2.5 border-t border-hairline/60 pt-2">
        <VendorList
          vendors={snapshot.data?.vendors.top ?? []}
          totalOutstanding={snapshot.data?.vendors.total_outstanding ?? 0}
          countOutstanding={snapshot.data?.vendors.count_outstanding ?? 0}
          loading={snapshot.isLoading}
        />
      </div>
    </MdPanel>
  );
}

// =============================================================================
// Hero
// =============================================================================

/**
 * Headline shows the LIVE total cash position — sum of cash + bank
 * pool `cached_balance` (with the read-time inventory adjustment
 * already baked in by `getPoolBalances`). This is the actual money
 * the company has, not the legacy formula-based "Closing Balance"
 * which was `opening + month flows` — those drift from reality
 * whenever the books haven't been perfectly reconciled.
 *
 * Net pill is computed by the parent as `totalCash - opening_balance`
 * so the hero stays internally consistent: Total = Opening + Net is
 * always true, even when bookkeeping has drifted. The opening
 * baseline comes from the legacy formula (`getSummaryCards`), which
 * is itself an approximation, but it's the only "where cash was at
 * month start" anchor available without a snapshot table.
 */
function Hero({
  net,
  cashTotal,
  bankTotal,
  dailyTrend,
  monthLabel,
  loading,
}: {
  net: number | null;
  cashTotal: number;
  bankTotal: number;
  dailyTrend: CashFlowDailyPoint[];
  monthLabel: string;
  loading: boolean;
}) {
  const totalCash = cashTotal + bankTotal;
  const positive = net !== null && net > 0;
  const negative = net !== null && net < 0;
  const flat = net !== null && net === 0;
  const NetGlyph = positive ? ArrowUp : negative ? ArrowDown : Minus;
  const netColor = negative
    ? 'text-rose-700'
    : positive
      ? 'text-emerald-700'
      : 'text-slate-600';
  const accent = negative
    ? 'border-l-rose-500'
    : positive
      ? 'border-l-emerald-500'
      : 'border-l-slate-500';
  const totalNegative = totalCash < 0;

  return (
    <div
      className={cn(
        // Soft gradient + thicker accent bar + subtle shadow to give
        // the headline card real presence vs. the flat slate-50 fields
        // beneath. The accent thickens on the left edge to read as a
        // status stripe rather than a hairline.
        'relative overflow-hidden rounded-lg border-l-4 bg-gradient-to-br from-white to-slate-100/80 px-4 pt-3 pb-2 shadow-sm ring-1 ring-inset ring-slate-200/80',
        accent,
      )}
    >
      <div className="grid grid-cols-1 gap-3 @sm:grid-cols-[1fr_auto] @sm:items-center @sm:gap-x-6">
        {/* Total cash + net delta */}
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-slate-500">
            <span>Total Cash</span>
            <span className="rounded-sm bg-white/80 px-1.5 py-0.5 text-[9.5px] font-medium tracking-[0.06em] text-slate-500 ring-1 ring-inset ring-slate-200">
              {monthLabel}
            </span>
          </div>
          {loading ? (
            <Skeleton className="mt-1 h-7 w-40" />
          ) : (
            <div
              className={cn(
                'mt-0.5 text-[22px] font-semibold leading-tight tracking-tight tabular-nums',
                totalNegative ? 'text-rose-700' : 'text-slate-900',
              )}
            >
              {pkr(totalCash)}
            </div>
          )}
          {loading ? (
            <Skeleton className="mt-2 h-4 w-32" />
          ) : (
            <div className="mt-1 flex items-center text-[11.5px]">
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded-full bg-white/90 px-1.5 py-0.5 font-semibold tabular-nums shadow-xs ring-1 ring-inset ring-slate-200',
                  netColor,
                )}
                title="Net cash flow this month"
              >
                <NetGlyph aria-hidden className="size-3" strokeWidth={2.5} />
                {net === null
                  ? '—'
                  : flat
                    ? pkr(0)
                    : `${positive ? '+' : ''}${pkr(net)}`}
              </span>
            </div>
          )}
          {!loading && (
            <div className="mt-1 text-[10.5px] text-slate-400 tabular-nums">
              <span className="text-emerald-700">Cash {formatCompactPkr(cashTotal)}</span>
              <span className="mx-1.5 text-slate-300">·</span>
              <span className="text-violet-700">Bank {formatCompactPkr(bankTotal)}</span>
            </div>
          )}
        </div>

        {/* Daily-flow sparkline — replaces the dead right-side space
            with the actual story this panel exists to tell. */}
        <div className="@sm:w-[180px] @lg:w-[220px]">
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-500">
            Daily Net
          </div>
          <DailyNetSparkline days={dailyTrend} loading={loading} />
        </div>
      </div>
    </div>
  );
}

/**
 * Cumulative-net area chart for the month-to-date window. Each
 * point on the line is the running sum of `inflows − outflows` from
 * day 1 to that day, so a quiet stretch (no transactions) keeps the
 * line at the previous day's level instead of dropping to invisible
 * — far more legible than per-day bars when activity is bursty.
 *
 * Final value of the line equals the ledger-derived month net (same
 * number that the legacy summary computed). Anchors at 0 on the
 * baseline so the eye reads "where MTD net is now relative to month
 * start", not absolute cash.
 */
function DailyNetSparkline({
  days,
  loading,
  height = 36,
}: {
  days: CashFlowDailyPoint[];
  loading: boolean;
  height?: number;
}) {
  if (loading) return <Skeleton className="h-9 w-full rounded" />;
  if (!days.length) {
    return (
      <div className="flex h-9 items-center justify-center rounded bg-white/60 text-[10.5px] text-slate-400 ring-1 ring-inset ring-slate-200/80">
        No activity yet
      </div>
    );
  }
  // Build cumulative net trajectory. Index i = running net through day i.
  let running = 0;
  const cumulative = days.map((d) => {
    running += d.inflows - d.outflows;
    return running;
  });
  // Symmetric scale around zero so positive/negative read with equal
  // weight, and so a totally-positive month doesn't squish the
  // baseline against the bottom.
  const max = Math.max(1, ...cumulative.map((v) => Math.abs(v)));
  const finalNet = cumulative[cumulative.length - 1] ?? 0;
  const trendPositive = finalNet >= 0;
  const accentClass = trendPositive ? 'text-emerald-500' : 'text-rose-500';
  // Render the path in user space scaled to the SVG viewBox: x runs
  // 0..n−1 across days, y centred on height/2 with positive going up.
  const xAt = (i: number): number => i;
  const yAt = (v: number): number => height / 2 - (v / max) * (height / 2 - 1);
  const linePath = cumulative
    .map((v, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i)} ${yAt(v)}`)
    .join(' ');
  // Closed area: line + drop down to zero baseline + back to start.
  const lastX = xAt(cumulative.length - 1);
  const areaPath = `M 0 ${height / 2} L 0 ${yAt(cumulative[0])} ${cumulative
    .slice(1)
    .map((v, i) => `L ${xAt(i + 1)} ${yAt(v)}`)
    .join(' ')} L ${lastX} ${height / 2} Z`;

  return (
    <svg
      role="img"
      aria-label="Cumulative net cash flow this month"
      viewBox={`0 0 ${Math.max(cumulative.length - 1, 1)} ${height}`}
      preserveAspectRatio="none"
      className="block h-9 w-full"
    >
      {/* Zero baseline */}
      <line
        x1={0}
        y1={height / 2}
        x2={Math.max(cumulative.length - 1, 1)}
        y2={height / 2}
        stroke="rgb(148 163 184 / 0.45)"
        strokeWidth={0.4}
        strokeDasharray="0.8 0.8"
        vectorEffect="non-scaling-stroke"
      />
      {/* Filled area */}
      <path
        d={areaPath}
        className={cn('fill-current opacity-15', accentClass)}
      />
      {/* Line on top */}
      <path
        d={linePath}
        fill="none"
        className={cn('stroke-current', accentClass)}
        strokeWidth={1.4}
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
      {/* End marker */}
      <circle
        cx={lastX}
        cy={yAt(finalNet)}
        r={0.6}
        className={cn('fill-current', accentClass)}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

// =============================================================================
// Pool list
// =============================================================================

function PoolList({
  title,
  pools,
  total,
  variant,
  loading,
}: {
  title: string;
  pools: CashFlowPool[];
  total: number;
  variant: 'cash' | 'bank';
  loading: boolean;
}) {
  // Header total color matches the row heatmap hue so the section
  // reads as one visual unit (cash = emerald, bank = violet).
  const headerAmountColor = variant === 'bank' ? 'text-violet-700' : 'text-emerald-700';
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <h4 className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-fg-subtle">
          {title}
          {!loading && (
            <span className="ml-1.5 font-normal text-slate-400">· {pools.length}</span>
          )}
        </h4>
        {!loading && (
          <span className={cn('text-[12px] font-semibold tabular-nums', headerAmountColor)}>
            {pkr(total)}
          </span>
        )}
      </div>
      {loading ? (
        <div className="space-y-1">
          {Array.from({ length: variant === 'bank' ? 1 : 6 }).map((_, i) => (
            <Skeleton key={i} className="h-5 rounded-sm" />
          ))}
        </div>
      ) : pools.length === 0 ? (
        <div className="rounded-md bg-surface px-3 py-3 text-[12px] text-fg-subtle">
          No active {variant === 'bank' ? 'bank accounts' : 'cash pools'}.
        </div>
      ) : (
        // Two-column layout (CSS columns) at @md+ to halve vertical
        // space on wider slots. divide-y can't span columns, so each
        // row carries its own bottom border. break-inside-avoid keeps
        // a row from splitting across the column gap.
        // Bars are rescaled to the section's max balance (not total),
        // so the top pool fills its bar and ranking is more legible
        // — at half-width, share-of-total bars are mostly stunted.
        <ul
          className={cn(
            'gap-x-5',
            variant === 'cash' ? 'columns-1 @md:columns-2' : 'columns-1',
          )}
        >
          {pools.map((pool) => (
            <PoolRow
              key={pool.id}
              pool={pool}
              total={total}
              max={pools[0] ? Number(pools[0].cached_balance ?? 0) : 0}
              variant={variant}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * One pool — name on the left, amount right-aligned, with a tinted
 * row background keyed to the pool's share of section max. Reads as
 * a heatmap so distribution is glanceable without an explicit bar.
 */
function PoolRow({
  pool,
  total,
  max,
  variant,
}: {
  pool: CashFlowPool;
  total: number;
  /** Largest balance in this section, used to scale the heatmap tint. */
  max: number;
  variant: 'cash' | 'bank';
}) {
  const balance = Number(pool.cached_balance ?? 0);
  // Strip "CUTERA " from cash names so the distinguishing branch leads.
  // Bank pool names keep "Cutera" — matches legacy.
  const label = variant === 'cash' ? pool.name.replace(/^CUTERA\s+/i, '') : pool.name;
  const negative = balance < 0;
  const zero = balance === 0;
  const pctOfTotal = total > 0 ? Math.max(0, Math.min(100, (balance / total) * 100)) : 0;
  const pctOfMax = max > 0 ? Math.max(0, Math.min(100, (Math.abs(balance) / max) * 100)) : 0;
  const amountColor = negative
    ? 'text-rose-600'
    : variant === 'bank'
      ? 'text-violet-700'
      : 'text-slate-900';

  // Heatmap-style row tint: top pool gets a visible emerald wash,
  // smaller pools fade toward neutral. Lets the list read as a
  // distribution at a glance, not a uniform table.
  const heatOpacity = !zero && max > 0 ? Math.max(0.06, pctOfMax / 100) * 0.55 : 0;
  const heatColor = negative
    ? `rgba(244, 63, 94, ${heatOpacity})`
    : variant === 'bank'
      ? `rgba(139, 92, 246, ${heatOpacity})`
      : `rgba(16, 185, 129, ${heatOpacity})`;

  return (
    <li
      className={cn(
        'group relative grid break-inside-avoid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 rounded-sm py-1 pl-1.5 pr-1 text-[11px]',
        zero && 'opacity-60',
      )}
      title={`${label} — ${pkr(balance)}${total > 0 ? ` (${pctOfTotal.toFixed(1)}% of section)` : ''}`}
      style={{ backgroundColor: heatColor }}
    >
      <span className="truncate text-slate-700">{label}</span>
      <span className={cn('shrink-0 font-semibold tabular-nums', amountColor)}>
        {formatCompactPkr(balance)}
      </span>
    </li>
  );
}

// =============================================================================
// Vendors — outstanding ledger balance per vendor
// =============================================================================

/**
 * Top-10 vendors with positive outstanding balance (i.e. money the
 * company still owes). Amber accent throughout signals "liabilities
 * to settle" — distinct from assets (cash/bank in emerald/violet).
 *
 * Each row carries a heatmap tint scaled to the section's max
 * balance, mirroring the Cash list's pattern. A small payment-terms
 * badge surfaces "Net 30" / "Net 15" inline so the eye can
 * prioritise time-sensitive balances without clicking through.
 */
function VendorList({
  vendors,
  totalOutstanding,
  countOutstanding,
  loading,
}: {
  vendors: VendorBalance[];
  totalOutstanding: number;
  countOutstanding: number;
  loading: boolean;
}) {
  const sectionMax = vendors.reduce((m, v) => Math.max(m, Number(v.balance ?? 0)), 0);
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <h4 className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-fg-subtle">
          Vendors
          {!loading && (
            <span className="ml-1.5 font-normal text-slate-400">
              · {countOutstanding} outstanding
            </span>
          )}
        </h4>
        {!loading && countOutstanding > 0 && (
          <span className="text-[12px] font-semibold tabular-nums text-amber-700">
            {pkr(totalOutstanding)}
          </span>
        )}
      </div>

      {loading ? (
        <div className="space-y-1">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-5 rounded-sm" />
          ))}
        </div>
      ) : vendors.length === 0 ? (
        <div className="rounded-md bg-surface px-3 py-2.5 text-[12px] text-fg-subtle">
          All vendor accounts settled.
        </div>
      ) : (
        <>
          <ul className="columns-1 gap-x-5 @md:columns-2">
            {vendors.map((v) => (
              <VendorRow key={v.id} vendor={v} sectionMax={sectionMax} />
            ))}
          </ul>
          {(() => {
            // Backend caps the visible list at 10. When the org has more
            // outstanding vendors than that, surface the difference so
            // the header total ("PKR 9.4M") doesn't read as "sum of what
            // you see" — it's the full liability across all 23.
            const hidden = countOutstanding - vendors.length;
            if (hidden <= 0) return null;
            const visibleSum = vendors.reduce((acc, v) => acc + Number(v.balance ?? 0), 0);
            const hiddenSum = Math.max(0, totalOutstanding - visibleSum);
            return (
              <div className="mt-1 text-[10.5px] text-slate-400">
                + {hidden} more not shown
                {hiddenSum > 0 ? ` · ${formatCompactPkr(hiddenSum)}` : ''}
                <span className="ml-1 text-slate-300">(total above includes these)</span>
              </div>
            );
          })()}
        </>
      )}
    </div>
  );
}

function VendorRow({
  vendor,
  sectionMax,
}: {
  vendor: VendorBalance;
  sectionMax: number;
}) {
  const balance = Number(vendor.balance ?? 0);
  const pctOfMax = sectionMax > 0 ? Math.max(0, Math.min(100, (balance / sectionMax) * 100)) : 0;
  // Heatmap tint scaled to section max so the top vendor reads as
  // visually heaviest. Same pattern as cash pools, just amber.
  const tintOpacity = sectionMax > 0 ? Math.max(0.06, pctOfMax / 100) * 0.55 : 0;
  const tint = `rgba(245, 158, 11, ${tintOpacity})`;
  const termsLabel = formatPaymentTerms(vendor.payment_terms);

  return (
    <li
      className="relative grid break-inside-avoid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 rounded-sm py-1 pl-1.5 pr-1 text-[11px]"
      title={`${vendor.name} — ${pkr(balance)} outstanding${vendor.payment_terms ? ` · ${vendor.payment_terms}` : ''}`}
      style={{ backgroundColor: tint }}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="truncate text-slate-700">{vendor.name}</span>
        {termsLabel && (
          <span
            className="hidden shrink-0 rounded-sm bg-white/70 px-1 py-px text-[9.5px] font-medium uppercase tracking-[0.04em] text-slate-500 ring-1 ring-inset ring-amber-200/70 @sm:inline-block"
            aria-label={`Payment terms: ${termsLabel}`}
          >
            {termsLabel}
          </span>
        )}
      </div>
      <span className="shrink-0 font-semibold tabular-nums text-amber-800">
        {formatCompactPkr(balance)}
      </span>
    </li>
  );
}

/**
 * Compact payment-terms label. Returns null for null / "custom" /
 * unknown values so the row stays clean when the term isn't a
 * recognised time-bound bucket.
 */
function formatPaymentTerms(raw: string | null | undefined): string | null {
  if (!raw) return null;
  switch (raw.toLowerCase()) {
    case 'upfront':
      return 'Upfront';
    case 'net_7':
      return 'Net 7';
    case 'net_15':
      return 'Net 15';
    case 'net_30':
      return 'Net 30';
    default:
      return null;
  }
}

// =============================================================================
// Helpers
// =============================================================================

/**
 * Full-precision "PKR 12,945,329". The shared `formatCurrency` helper
 * resolves PKR's symbol to "Rs" via `Intl.NumberFormat('en-PK')`, so
 * we format manually here to keep the panel on a uniform "PKR" prefix
 * that matches the legacy site and the compact row format.
 */
function pkr(n: number): string {
  if (Number.isNaN(n)) return '—';
  const sign = n < 0 ? '-' : '';
  return `${sign}PKR ${Math.abs(n).toLocaleString('en-PK', { maximumFractionDigits: 0 })}`;
}

/**
 * "PKR 301k" / "PKR 1.4M" — compact form for list rows so the right
 * column stays uniform width regardless of value.
 */
function formatCompactPkr(n: number): string {
  if (Number.isNaN(n)) return '—';
  const sign = n < 0 ? '-' : '';
  return `${sign}PKR ${formatCompact(Math.abs(n))}`;
}


import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { mdApi } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import {
  formatRangeLabel,
  mdCurrencyFull,
  periodLabel,
} from '@/lib/management-dashboard/format';
import { MdPanel } from '../shared/panel';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';

/**
 * Sales Momentum — big current-period headline + 3 stacked bars
 * (Now · MoM · YoY) normalised to the tallest value. Delta rows below
 * show prev-period and YoY percentage change with coloured direction chips.
 */
export function SalesMomentumPanel() {
  const { committed, state } = useManagementFilters();
  const q = useQuery({
    queryKey: ['md', 'overview', committed],
    queryFn: () => mdApi.overview(committed),
    placeholderData: keepPreviousData,
  });

  const d = q.data?.sales_deltas;

  return (
    <MdPanel
      title="Sales Momentum"
      subtitle={
        <span className="whitespace-nowrap text-[10.5px]">
          {periodLabel(state.from, state.to)}
        </span>
      }
      inlineSubtitle
    >
      {q.isLoading ? (
        <Skeleton className="h-[130px] w-full" />
      ) : !d ? (
        <div className="text-[12.5px] text-fg-subtle">No momentum data</div>
      ) : (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-baseline gap-1 leading-tight text-fg">
              <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-fg-subtle">
                PKR
              </span>
              <span className="text-[17px] font-semibold tracking-tight tabular-nums">
                {Math.round(d.current).toLocaleString()}
              </span>
            </div>
            <DeltaBars current={d.current} mom={d.mom?.previous ?? 0} yoy={d.yoy?.previous ?? 0} />
          </div>
          <ul className="flex flex-col gap-1 text-[11.5px]">
            <li className="flex items-baseline gap-2 text-fg-subtle">
              <Tag>MoM</Tag>
              <span>{d.mom ? formatRangeLabel(d.mom.from, d.mom.to) : 'prev period'}</span>
              <DeltaValue delta={d.mom} />
            </li>
            <li className="flex items-baseline gap-2 text-fg-subtle">
              <Tag>YoY</Tag>
              <span>{d.yoy ? formatRangeLabel(d.yoy.from, d.yoy.to) : 'last year'}</span>
              <DeltaValue delta={d.yoy} />
            </li>
          </ul>
        </div>
      )}
    </MdPanel>
  );
}

function Tag({ children }: { children: React.ReactNode }) {
  return (
    <span className="mr-1 inline-block rounded bg-surface px-1 py-0.5 text-[10px] font-semibold tracking-wide text-fg-muted ring-1 ring-inset ring-hairline">
      {children}
    </span>
  );
}

function DeltaValue({ delta }: { delta: { delta_pct: number | null; previous: number } | null }) {
  if (!delta || delta.delta_pct === null || delta.delta_pct === undefined) {
    return (
      <span className="text-fg-subtle" title="No baseline sales to compare against">
        n/a
      </span>
    );
  }
  const pct = delta.delta_pct;
  const tone =
    pct > 0 ? 'text-success' : pct < 0 ? 'text-danger' : 'text-fg-subtle';
  const sign = pct > 0 ? '+' : '';
  return (
    <span
      className={cn('font-semibold tabular-nums', tone)}
      title={`Previous: ${mdCurrencyFull(delta.previous)}`}
    >
      {sign}
      {pct.toFixed(1)}%
    </span>
  );
}

function DeltaBars({ current, mom, yoy }: { current: number; mom: number; yoy: number }) {
  const max = Math.max(current, mom, yoy, 1);
  const pct = (v: number) => Math.max(6, (v / max) * 100);
  return (
    <div className="flex items-end gap-1.5">
      <Bar label="NOW" height={pct(current)} tone="bg-brand-blue" tip={`Now: ${mdCurrencyFull(current)}`} />
      <Bar label="MoM" height={pct(mom)} tone="bg-hairline" tip={`MoM baseline: ${mdCurrencyFull(mom)}`} />
      <Bar label="YoY" height={pct(yoy)} tone="bg-hairline" tip={`YoY baseline: ${mdCurrencyFull(yoy)}`} />
    </div>
  );
}

function Bar({ label, height, tone, tip }: { label: string; height: number; tone: string; tip: string }) {
  // Letter-per-line caption stacked below the bar (N / O / W form). Keeps
  // each group narrow while showing full labels — matches legacy
  // renderDeltaBars' stackLetters behaviour. `title` stays as an a11y
  // fallback; the styled hover card is the primary surface.
  return (
    <div className="group relative flex flex-col items-center" title={tip}>
      <div className="flex h-7 items-end">
        <div className={cn('w-3 rounded-sm', tone)} style={{ height: `${height.toFixed(1)}%` }} />
      </div>
      <span className="mt-0.5 flex flex-col items-center text-[7.5px] font-semibold uppercase leading-[9px] text-fg-subtle">
        {label.split('').map((c, i) => <span key={i}>{c}</span>)}
      </span>
      <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 -translate-x-1/2 whitespace-nowrap rounded-md bg-fg px-2 py-1 text-[10.5px] font-medium text-elevated opacity-0 shadow-md transition-opacity duration-100 group-hover:opacity-100">
        {tip}
      </div>
    </div>
  );
}

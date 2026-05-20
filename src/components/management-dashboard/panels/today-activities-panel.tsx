import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  CalendarX,
  CircleDot,
  FileX,
  MessageSquare,
  PackagePlus,
  Receipt,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  UserMinus,
  Wallet,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { mdApi } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import type {
  ActivitySeverity,
  ActivityType,
  TodayActivityRow,
} from '@/lib/management-dashboard/types';
import { MdPanel } from '../shared/panel';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';

/**
 * Row-1 right: Today's activity feed. Follows the real contract from
 * ActivityPulseMetric — 10 curated activity_types, 5 severity values,
 * pre-extracted `amount`, and description pre-rendered as HTML via
 * ActivityLogRenderer::renderCompact. Each row layout:
 *
 *   [type icon] · [description / or structured title + subtitle]
 *              · [amount pill if present] · [time chip]
 *
 * Warning / negative severities get a 2px left ribbon so management
 * alerts (cancellations, refunds) stick out without coloring the row.
 */
export function TodayActivitiesPanel() {
  const { state } = useManagementFilters();
  const [extra, setExtra] = useState<TodayActivityRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const q = useQuery({
    queryKey: ['md', 'today-activities', state.branches],
    queryFn: () => mdApi.todayActivities(state.branches, 50),
    placeholderData: keepPreviousData,
  });

  // Sync paginator state with each fresh first page. setState during render
  // (i.e. inside queryFn) tripped React's "setState while rendering" guard
  // when a cached payload re-resolved on mount.
  useEffect(() => {
    if (!q.data) return;
    setExtra([]);
    setCursor(q.data.next_cursor ?? null);
    setHasMore(!!q.data.has_more);
  }, [q.data]);

  const rows = [...(q.data?.rows ?? []), ...extra];

  const count = q.data
    ? rows.length === 0
      ? '0 activities'
      : `${rows.length}${hasMore ? '+' : ''} activities`
    : '—';

  async function loadMore() {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const resp = await mdApi.todayActivities(state.branches, 50, cursor);
      setExtra((prev) => [...prev, ...(resp.rows ?? [])]);
      setCursor(resp.next_cursor ?? null);
      setHasMore(!!resp.has_more);
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <MdPanel title="Today's Activities" subtitle={count} inlineSubtitle>
      {/* The list caps itself with a max-h that roughly matches the
          Stats panel's content height (KPI tiles + 12-row Sales by
          Centre). Grid cells still stretch to align, but neither panel
          drags the row height past this cap — so activities doesn't
          balloon past Stats, and the scroll keeps extra rows reachable. */}
      {q.isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="flex items-center justify-center gap-2 py-8 text-[12.5px] text-slate-400">
          <CircleDot className="size-4" />
          <span>No activity yet today</span>
        </div>
      ) : (
        <>
          <ul
            role="list"
            className="max-h-[460px] divide-y divide-slate-100/80 overflow-y-auto pr-1"
          >
            {rows.map((r) => <ActivityItem key={r.id} r={r} />)}
          </ul>
          {hasMore && (
            <button
              type="button"
              onClick={loadMore}
              disabled={loadingMore}
              className="mt-2 w-full rounded-md bg-slate-50 px-3 py-1.5 text-[12px] font-medium text-indigo-600 transition-colors hover:bg-slate-100 disabled:opacity-50"
            >
              {loadingMore ? 'Loading…' : 'Load more'}
            </button>
          )}
        </>
      )}
    </MdPanel>
  );
}

function ActivityItem({ r }: { r: TodayActivityRow }) {
  const type = r.activity_type as ActivityType | undefined;
  const style = (type && TYPE_STYLE[type]) || FALLBACK_STYLE;
  const severity = (r.severity as ActivitySeverity | undefined) ?? 'neutral';

  const ribbon =
    severity === 'negative'
      ? 'before:absolute before:inset-y-1 before:left-0 before:w-[2px] before:rounded-full before:bg-rose-500'
      : severity === 'warning'
      ? 'before:absolute before:inset-y-1 before:left-0 before:w-[2px] before:rounded-full before:bg-amber-500'
      : '';

  const amountTone = (type && AMOUNT_TONE[type]) || 'neutral';

  return (
    <li
      data-amount-tone={amountTone}
      className={cn(
        'md-activity-row relative flex items-start gap-2 rounded-md px-1.5 py-1 transition-colors hover:bg-slate-50',
        ribbon,
      )}
    >
      <span
        aria-hidden
        className={cn(
          'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded ring-1 ring-inset',
          style.tone,
        )}
      >
        <style.Icon className="size-3" strokeWidth={2} />
      </span>
      <div className="min-w-0 flex-1 text-[12px] leading-[1.4] text-slate-700">
        {r.title || r.subtitle ? (
          <>
            <div className="font-medium text-slate-800">{r.title}</div>
            {r.subtitle && <div className="text-[11.5px] text-slate-500">{r.subtitle}</div>}
          </>
        ) : r.description_html ? (
          // Real rows from ActivityPulseMetric — description is pre-rendered
          // HTML with act-tag / highlight spans via ActivityLogRenderer.
          // The inline highlight-green amount takes the row's tone via CSS,
          // so there's no duplicate amount chip here.
          <span dangerouslySetInnerHTML={{ __html: r.description_html }} />
        ) : (
          r.description ?? r.activity_type ?? ''
        )}
      </div>
      <span
        className="shrink-0 self-start whitespace-nowrap rounded bg-slate-100 px-1.5 py-0.5 text-[10.5px] font-medium tabular-nums text-slate-500"
        title={r.time}
      >
        {r.time_for_humans}
      </span>
    </li>
  );
}

/* ------------------- Type → icon/tone map ------------------- */

// Keys mirror ActivityPulseMetric::NOTABLE_TYPES (backend contract).
// Icon + tinted chip give a glanceable category read before the eye
// parses the sentence.
const TYPE_STYLE: Record<ActivityType, { Icon: LucideIcon; tone: string }> = {
  payment_received: { Icon: Wallet, tone: 'bg-emerald-50 text-emerald-600 ring-emerald-100' },
  refund_made: { Icon: RotateCcw, tone: 'bg-rose-50 text-rose-600 ring-rose-100' },
  feedback_added: { Icon: MessageSquare, tone: 'bg-indigo-50 text-indigo-600 ring-indigo-100' },
  membership_assigned: { Icon: ShieldCheck, tone: 'bg-emerald-50 text-emerald-600 ring-emerald-100' },
  membership_renewed: { Icon: RefreshCw, tone: 'bg-emerald-50 text-emerald-600 ring-emerald-100' },
  membership_cancelled: { Icon: UserMinus, tone: 'bg-amber-50 text-amber-600 ring-amber-100' },
  appointment_cancelled: { Icon: CalendarX, tone: 'bg-amber-50 text-amber-600 ring-amber-100' },
  package_created: { Icon: PackagePlus, tone: 'bg-violet-50 text-violet-600 ring-violet-100' },
  voucher_refunded: { Icon: Receipt, tone: 'bg-rose-50 text-rose-600 ring-rose-100' },
  invoice_cancelled: { Icon: FileX, tone: 'bg-amber-50 text-amber-600 ring-amber-100' },
};

const FALLBACK_STYLE = { Icon: CircleDot, tone: 'bg-slate-100 text-slate-500 ring-slate-200' };

const AMOUNT_TONE = {
  payment_received: 'in',
  membership_assigned: 'in',
  membership_renewed: 'in',
  package_created: 'in',
  refund_made: 'out',
  voucher_refunded: 'out',
  invoice_cancelled: 'out',
  membership_cancelled: 'neutral',
  appointment_cancelled: 'neutral',
  feedback_added: 'neutral',
} satisfies Record<ActivityType, 'in' | 'out' | 'neutral'>;

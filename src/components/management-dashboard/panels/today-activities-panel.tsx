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

  const initial = q.data?.rows ?? [];
  const liveRows = [...initial, ...extra];
  const rows =
    import.meta.env.DEV && !q.isLoading && liveRows.length === 0 ? DEV_STUBS : liveRows;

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

/* ------------------- Dev stubs ------------------- */

// Dev-only stubs that mirror the real ActivityPulseMetric contract —
// same types, same severity values, same shape of compact HTML that
// ActivityLogRenderer::renderCompact would emit. Production API rows
// override these; see the `import.meta.env.DEV` guard above. Copy is
// styled after the legacy renderer's actor-primary-subject-context-time
// template so the dashboard looks realistic before a real feed is wired.
const DEV_STUBS: TodayActivityRow[] = [
  {
    id: -1,
    activity_type: 'payment_received',
    severity: 'positive',
    description_html:
      '<span class="highlight">Aamir K.</span> received payment <span class="highlight-green">Rs. 48,500</span> from <span class="highlight-orange">Ali Raza</span> for <span class="highlight-purple">Plan Id: 5001</span> in <span class="highlight">CUTERA F-7 Islamabad</span>',
    amount: 48500,
    patient: 'Ali Raza',
    time_for_humans: '2m ago',
    time: 'Today 4:58 PM',
  },
  {
    id: -2,
    activity_type: 'package_created',
    severity: 'positive',
    description_html:
      '<span class="highlight">Nida M.</span> created Package <span class="highlight-purple">Plan Id: 5014</span> for Rs. 145,000 for <span class="highlight-orange">Noor Fatima</span> in <span class="highlight">CUTERA Gulberg Lahore</span>',
    amount: 145000,
    patient: 'Noor Fatima',
    time_for_humans: '9m ago',
    time: 'Today 4:51 PM',
  },
  {
    id: -3,
    activity_type: 'feedback_added',
    severity: 'info',
    description_html:
      '<span class="highlight">Saad K.</span> added feedback for <span class="highlight-orange">Laser Hair Removal</span> against <span class="highlight-orange">Areeba S.</span> scheduled on <span class="highlight-purple">Apr 18, 2026</span>',
    patient: 'Areeba S.',
    service: 'Laser Hair Removal',
    time_for_humans: '21m ago',
    time: 'Today 4:39 PM',
  },
  {
    id: -4,
    activity_type: 'membership_assigned',
    severity: 'positive',
    description_html:
      '<span class="highlight">Fatima J.</span> assigned membership to <span class="highlight-orange">Kiran Malik</span> on Apr 22, 2026',
    patient: 'Kiran Malik',
    time_for_humans: '34m ago',
    time: 'Today 4:26 PM',
  },
  {
    id: -5,
    activity_type: 'appointment_cancelled',
    severity: 'warning',
    description_html:
      '<span class="highlight">Usman H.</span> cancelled <span class="highlight-orange">Chemical Peel</span> appointment for <span class="highlight-orange">Zoya Ahmed</span> in <span class="highlight">CUTERA Bahadurabad Karachi</span> on Apr 22, 2026',
    patient: 'Zoya Ahmed',
    service: 'Chemical Peel',
    time_for_humans: '42m ago',
    time: 'Today 4:18 PM',
  },
  {
    id: -6,
    activity_type: 'membership_renewed',
    severity: 'positive',
    description_html:
      '<span class="highlight">Hira M.</span> renewed membership for <span class="highlight-orange">Sadia Khan</span>',
    patient: 'Sadia Khan',
    time_for_humans: '1h ago',
    time: 'Today 3:52 PM',
  },
  {
    id: -7,
    activity_type: 'payment_received',
    severity: 'positive',
    description_html:
      '<span class="highlight">Bilal T.</span> received payment <span class="highlight-green">Rs. 15,000</span> from <span class="highlight-orange">Bushra I.</span> for <span class="highlight-purple">Plan Id: 4992</span> in <span class="highlight">CUTERA Faisalabad</span>',
    amount: 15000,
    patient: 'Bushra I.',
    time_for_humans: '1h ago',
    time: 'Today 3:44 PM',
  },
  {
    id: -8,
    activity_type: 'refund_made',
    severity: 'negative',
    description_html:
      '<span class="highlight">Sara W.</span> made refund <span class="highlight-green">Rs. 12,000</span> to <span class="highlight-orange">Usman Tariq</span> for <span class="highlight-purple">Plan Id: 4976</span> in <span class="highlight">CUTERA DHA Lahore</span>',
    amount: 12000,
    patient: 'Usman Tariq',
    time_for_humans: '2h ago',
    time: 'Today 2:51 PM',
  },
  {
    id: -9,
    activity_type: 'invoice_cancelled',
    severity: 'warning',
    description_html:
      '<span class="highlight">Saad K.</span> cancelled invoice <span class="highlight-green">Rs. 28,500</span> for <span class="highlight-orange">Hira Siddiqui</span>\'s <span class="highlight-orange">Botox</span> in <span class="highlight">CUTERA Johar Karachi</span>',
    amount: 28500,
    patient: 'Hira Siddiqui',
    service: 'Botox',
    time_for_humans: '2h ago',
    time: 'Today 2:41 PM',
  },
  {
    id: -10,
    activity_type: 'voucher_refunded',
    severity: 'negative',
    description_html:
      '<span class="highlight">Nida M.</span> refunded voucher of <span class="highlight-green">Rs. 5,000</span> from <span class="highlight-orange">Rabia T.</span>',
    amount: 5000,
    patient: 'Rabia T.',
    time_for_humans: '3h ago',
    time: 'Today 2:04 PM',
  },
  {
    id: -11,
    activity_type: 'membership_cancelled',
    severity: 'warning',
    description_html:
      '<span class="highlight">Fatima J.</span> cancelled membership for <span class="highlight-orange">Ayesha Noor</span> on Apr 22, 2026',
    patient: 'Ayesha Noor',
    time_for_humans: '3h ago',
    time: 'Today 1:57 PM',
  },
  {
    id: -12,
    activity_type: 'payment_received',
    severity: 'positive',
    description_html:
      '<span class="highlight">Aamir K.</span> received payment <span class="highlight-green">Rs. 72,300</span> from <span class="highlight-orange">Maira Khan</span> for <span class="highlight-purple">Plan Id: 5007</span> in <span class="highlight">CUTERA Saddar Rawalpindi</span>',
    amount: 72300,
    patient: 'Maira Khan',
    time_for_humans: '4h ago',
    time: 'Today 12:44 PM',
  },
  {
    id: -13,
    activity_type: 'package_created',
    severity: 'positive',
    description_html:
      '<span class="highlight">Saad K.</span> created Package <span class="highlight-purple">Plan Id: 5013</span> for Rs. 88,000 for <span class="highlight-orange">Faiza R.</span> in <span class="highlight">CUTERA Sialkot</span>',
    amount: 88000,
    patient: 'Faiza R.',
    time_for_humans: '5h ago',
    time: 'Today 11:40 AM',
  },
  {
    id: -14,
    activity_type: 'feedback_added',
    severity: 'info',
    description_html:
      '<span class="highlight">Hira M.</span> added feedback for <span class="highlight-orange">HydraFacial</span> against <span class="highlight-orange">Mehwish A.</span> scheduled on <span class="highlight-purple">Apr 15, 2026</span>',
    patient: 'Mehwish A.',
    service: 'HydraFacial',
    time_for_humans: '5h ago',
    time: 'Today 11:18 AM',
  },
  {
    id: -15,
    activity_type: 'payment_received',
    severity: 'positive',
    description_html:
      '<span class="highlight">Nida M.</span> received payment <span class="highlight-green">Rs. 23,500</span> from <span class="highlight-orange">Sana Malik</span> for <span class="highlight-purple">Plan Id: 4998</span> in <span class="highlight">CUTERA Johar Town Lahore</span>',
    amount: 23500,
    patient: 'Sana Malik',
    time_for_humans: '6h ago',
    time: 'Today 10:34 AM',
  },
];

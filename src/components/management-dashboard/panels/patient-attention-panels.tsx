import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { AlertCircle, Clock3, Wallet, ChevronRight } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { api } from '@/lib/api';
import { mdCurrencyFull } from '@/lib/management-dashboard/format';
import { MdEmpty, MdPanel } from '../shared/panel';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';

/**
 * Two attention-list panels on the Overview dashboard, both driven by
 * legacy widget endpoints under `/api/dashboard/*` (NOT the newer
 * management-dashboard `/api/v1/management-dashboard/*` prefix — these
 * predate the mdApi client):
 *
 *   UnattendedPaymentsPanel  → /api/dashboard/unattended-payments
 *     Patients who paid an advance but have no treatment scheduled yet.
 *     Sorted newest-conversion first. Backend auto-scopes to the caller's
 *     assigned centres via DashboardHelper::getUserCentres().
 *
 *   OverdueTreatmentsPanel   → /api/dashboard/overdue-treatments
 *     Patients whose last treatment was ≥ 31 days ago and who still hold
 *     a balance > 100. Sorted last-visit desc.
 *
 * Both replace the ClientRetentionRate + AtRisk pair on Row 3 (2026-08-10)
 * so managers see the "who needs a phone call today" list first, not the
 * long-horizon retention chart.
 */

interface PatientRow {
  patient_id: number;
  name: string;
  balance: number;
  /** For unattended-payments: `created_at` (first-payment date). For
   *  overdue-treatments: `scheduled_date` (last visit date). Both come
   *  as ISO `YYYY-MM-DD` strings or null. */
  date: string | null;
}

interface RawUnattendedResponse {
  patient_data: Array<{
    patient_id: number;
    name: string;
    balance: number;
    created_at: string | null;
  }>;
  current_page: number;
  has_more: boolean;
}

interface RawOverdueResponse {
  patient_data: Array<{
    patient_id: number;
    name: string;
    balance: number;
    scheduled_date: string | null;
  }>;
  current_page: number;
  has_more: boolean;
}

// =============================================================================
// Panel 1: Unattended Payments
// =============================================================================

export function UnattendedPaymentsPanel() {
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: ['md', 'unattended-payments', page],
    queryFn: () =>
      api.get<RawUnattendedResponse>(
        `/api/dashboard/unattended-payments?page=${page}&per_page=10`,
      ),
    placeholderData: keepPreviousData,
  });

  const rows: PatientRow[] = (q.data?.patient_data ?? []).map((r) => ({
    patient_id: r.patient_id,
    name: r.name,
    balance: r.balance,
    date: r.created_at,
  }));

  return (
    <AttentionPanel
      title="Unattended Payments"
      subtitle="Paid but no treatment scheduled"
      icon={Wallet}
      dateHeader="Paid on"
      loading={q.isLoading}
      rows={rows}
      hasMore={q.data?.has_more ?? false}
      page={page}
      onPage={setPage}
      emptyMsg="No unattended payments."
      errorMsg={q.isError ? 'Unable to load unattended payments' : null}
    />
  );
}

// =============================================================================
// Panel 2: Overdue Treatments
// =============================================================================

export function OverdueTreatmentsPanel() {
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: ['md', 'overdue-treatments', page],
    queryFn: () =>
      api.get<RawOverdueResponse>(
        `/api/dashboard/overdue-treatments?page=${page}&per_page=10`,
      ),
    placeholderData: keepPreviousData,
  });

  const rows: PatientRow[] = (q.data?.patient_data ?? []).map((r) => ({
    patient_id: r.patient_id,
    name: r.name,
    balance: r.balance,
    date: r.scheduled_date,
  }));

  return (
    <AttentionPanel
      title="Overdue Treatments"
      subtitle="Due for their next visit (31+ days)"
      icon={Clock3}
      dateHeader="Last visit"
      loading={q.isLoading}
      rows={rows}
      hasMore={q.data?.has_more ?? false}
      page={page}
      onPage={setPage}
      emptyMsg="No overdue treatments."
      errorMsg={q.isError ? 'Unable to load overdue treatments' : null}
    />
  );
}

// =============================================================================
// Shared panel shell + row
// =============================================================================

interface AttentionPanelProps {
  title: string;
  subtitle: string;
  icon: LucideIcon;
  dateHeader: string;
  loading: boolean;
  rows: PatientRow[];
  hasMore: boolean;
  page: number;
  onPage: (next: number) => void;
  emptyMsg: string;
  errorMsg: string | null;
}

function AttentionPanel({
  title,
  subtitle,
  icon: Icon,
  dateHeader,
  loading,
  rows,
  hasMore,
  page,
  onPage,
  emptyMsg,
  errorMsg,
}: AttentionPanelProps) {
  return (
    <MdPanel
      title={
        <span className="flex items-center gap-2">
          <span className="grid size-6 place-items-center rounded-md bg-accent-cyan-soft text-accent-cyan">
            <Icon className="size-3.5" strokeWidth={2} aria-hidden />
          </span>
          <span>{title}</span>
        </span>
      }
      subtitle={<span className="whitespace-nowrap text-11">{subtitle}</span>}
      inlineSubtitle
    >
      {errorMsg ? (
        <MdEmpty>
          <div className="flex items-center justify-center gap-1.5 text-fg-muted">
            <AlertCircle className="size-3.5" strokeWidth={2} />
            {errorMsg}
          </div>
        </MdEmpty>
      ) : loading && rows.length === 0 ? (
        <div className="space-y-1.5">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-8 w-full" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <MdEmpty>{emptyMsg}</MdEmpty>
      ) : (
        <div>
          {/* Column header — tabular alignment guide. */}
          <div className="grid grid-cols-[minmax(0,1fr)_6rem_6.5rem_1rem] items-center gap-2 border-b border-hairline px-2 pb-1 text-11 font-semibold uppercase tracking-[0.06em] text-fg-subtle">
            <span>Patient</span>
            <span className="text-right">Balance</span>
            <span className="text-right">{dateHeader}</span>
            <span />
          </div>
          <ul>
            {rows.map((r) => (
              <li key={r.patient_id}>
                <Link
                  to={`/patients/${r.patient_id}`}
                  className={cn(
                    'group grid grid-cols-[minmax(0,1fr)_6rem_6.5rem_1rem] items-center gap-2 rounded-md px-2 py-1.5 text-12 leading-tight',
                    'transition-colors hover:bg-elevated-2',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan',
                  )}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="grid size-7 shrink-0 place-items-center rounded-full bg-accent-cyan-soft text-11 font-semibold text-accent-cyan"
                      aria-hidden
                    >
                      {initials(r.name)}
                    </span>
                    <span className="truncate font-medium text-fg" title={r.name}>
                      {r.name}
                    </span>
                  </div>
                  <span className="text-right tabular-nums font-semibold text-fg">
                    {mdCurrencyFull(r.balance)}
                  </span>
                  <span className="text-right tabular-nums text-fg-muted">
                    {r.date ?? '—'}
                  </span>
                  <ChevronRight
                    className="size-3.5 text-fg-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-accent-cyan"
                    aria-hidden
                  />
                </Link>
              </li>
            ))}
          </ul>

          {/* Paging strip — small footprint; only shown once there's more
              than one page's worth of data. */}
          {(page > 1 || hasMore) && (
            <div className="mt-2 flex items-center justify-between border-t border-hairline pt-2 text-11">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => onPage(Math.max(1, page - 1))}
                className={cn(
                  'rounded-md px-2 py-1 text-fg-muted transition-colors',
                  'disabled:cursor-not-allowed disabled:opacity-40',
                  'enabled:hover:bg-elevated-2 enabled:hover:text-fg',
                )}
              >
                ← Prev
              </button>
              <span className="tabular-nums text-fg-subtle">Page {page}</span>
              <button
                type="button"
                disabled={!hasMore || loading}
                onClick={() => onPage(page + 1)}
                className={cn(
                  'rounded-md px-2 py-1 text-fg-muted transition-colors',
                  'disabled:cursor-not-allowed disabled:opacity-40',
                  'enabled:hover:bg-elevated-2 enabled:hover:text-fg',
                )}
              >
                Next →
              </button>
            </div>
          )}
        </div>
      )}
    </MdPanel>
  );
}

/** First-name + last-name initials, uppercased. Falls back to first char. */
function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

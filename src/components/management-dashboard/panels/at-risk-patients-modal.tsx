import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Phone, Stethoscope, Calendar } from 'lucide-react';
import { mdApi } from '@/lib/management-dashboard/api';
import {
  mdCurrencyCompact,
  mdCurrencyFull,
} from '@/lib/management-dashboard/format';
import type {
  AtRiskRow,
  RiskType,
  ValueTier,
} from '@/lib/management-dashboard/types';
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';

/**
 * At-Risk Patients drill-in modal — opens from clicking a branch row in
 * the Client Retention Rate panel. Shows the named patients behind that
 * branch's retention rate and gives ops a filterable, ranked callback
 * queue.
 *
 * Default view (the "money on the table today" filter): VIP + High value
 * tiers × Abandoned + Lapsed risk types. The user can broaden filters
 * to drop into long-tail saves.
 *
 * Rows render with phone number + last doctor + last visit so a CSR can
 * pick up the queue cold and start dialling without leaving the dashboard.
 */
export function AtRiskPatientsModal({
  open,
  onOpenChange,
  branchId,
  branchName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  branchId: number | null;
  branchName: string | null;
}) {
  // Default filter: high-value × actionable buckets. Ops can clear them
  // to see the full at-risk pool.
  const [riskFilter, setRiskFilter] = useState<RiskType[]>([
    'abandoned_package',
    'lapsed_regular',
  ]);
  const [tierFilter, setTierFilter] = useState<ValueTier[]>(['vip', 'high']);

  const enabled = open && branchId !== null && branchId > 0;

  const q = useQuery({
    enabled,
    queryKey: ['md', 'at-risk-list', branchId, riskFilter, tierFilter],
    queryFn: () =>
      mdApi.atRiskList(branchId as number, {
        riskTypes: riskFilter,
        valueTiers: tierFilter,
        limit: 100,
      }),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });

  const data = q.data;
  const rows = data?.rows ?? [];
  const buckets = data?.bucket_counts ?? {};
  const totalAtRisk = useMemo(
    () =>
      (buckets.abandoned_package ?? 0) +
      (buckets.lapsed_regular ?? 0) +
      (buckets.maintenance_overdue ?? 0) +
      (buckets.tried_once_dropout ?? 0),
    [buckets],
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden p-0">
        <div className="border-b border-hairline bg-slate-50/60 px-6 pb-4 pt-5">
          <div className="flex items-baseline justify-between gap-4">
            <div>
              <DialogTitle className="text-[15px] font-semibold tracking-tight text-fg">
                At-Risk Patients
              </DialogTitle>
              <div className="mt-0.5 text-[12px] text-fg-subtle">
                {branchName ?? '—'} · matured 30–60 day cohort
              </div>
            </div>
            <div className="text-right text-[11px] text-fg-subtle">
              <div>
                Pool:{' '}
                <span className="font-semibold text-fg tabular-nums">{totalAtRisk}</span>{' '}
                at-risk
              </div>
              <div className="mt-0.5">
                Showing <span className="font-semibold text-fg tabular-nums">{data?.total_count ?? 0}</span> after filters
              </div>
            </div>
          </div>

          {/* Bucket overview chips — give the operator a sense of where
              their attention should land before applying filters. */}
          <div className="mt-3 flex flex-wrap gap-1.5">
            <BucketChip
              label="Abandoned"
              count={buckets.abandoned_package ?? 0}
              tone="rose"
              active={riskFilter.includes('abandoned_package')}
              onToggle={() => toggleRisk(setRiskFilter, riskFilter, 'abandoned_package')}
            />
            <BucketChip
              label="Lapsed"
              count={buckets.lapsed_regular ?? 0}
              tone="rose"
              active={riskFilter.includes('lapsed_regular')}
              onToggle={() => toggleRisk(setRiskFilter, riskFilter, 'lapsed_regular')}
            />
            <BucketChip
              label="Maintenance"
              count={buckets.maintenance_overdue ?? 0}
              tone="amber"
              active={riskFilter.includes('maintenance_overdue')}
              onToggle={() => toggleRisk(setRiskFilter, riskFilter, 'maintenance_overdue')}
            />
            <BucketChip
              label="Tried-once"
              count={buckets.tried_once_dropout ?? 0}
              tone="slate"
              active={riskFilter.includes('tried_once_dropout')}
              onToggle={() => toggleRisk(setRiskFilter, riskFilter, 'tried_once_dropout')}
            />
            <span className="mx-1 self-center text-fg-subtle/50">·</span>
            <TierChip
              tier="vip"
              active={tierFilter.includes('vip')}
              onToggle={() => toggleTier(setTierFilter, tierFilter, 'vip')}
            />
            <TierChip
              tier="high"
              active={tierFilter.includes('high')}
              onToggle={() => toggleTier(setTierFilter, tierFilter, 'high')}
            />
            <TierChip
              tier="mid"
              active={tierFilter.includes('mid')}
              onToggle={() => toggleTier(setTierFilter, tierFilter, 'mid')}
            />
            <TierChip
              tier="low"
              active={tierFilter.includes('low')}
              onToggle={() => toggleTier(setTierFilter, tierFilter, 'low')}
            />
          </div>
        </div>

        {/* Body — scrollable list */}
        <div className="flex-1 overflow-y-auto px-2 pb-4 pt-1">
          {q.isLoading ? (
            <div className="space-y-1 p-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : q.isError ? (
            <div className="py-12 text-center text-[13px] text-fg-subtle">
              Unable to load patient list
            </div>
          ) : rows.length === 0 ? (
            <div className="py-12 text-center text-[13px] text-fg-subtle">
              No patients match the current filters
            </div>
          ) : (
            <table className="w-full text-[12px]">
              <thead>
                <tr className="border-b border-hairline/70 text-[10px] font-semibold uppercase tracking-[0.06em] text-fg-subtle">
                  <th className="w-8 px-2 py-2 text-left">#</th>
                  <th className="px-2 py-2 text-left">Patient</th>
                  <th className="hidden px-2 py-2 text-left sm:table-cell">Last visit</th>
                  <th className="hidden px-2 py-2 text-left md:table-cell">Last doctor</th>
                  <th className="px-2 py-2 text-left">Risk</th>
                  <th className="px-2 py-2 text-left">Tier</th>
                  <th
                    className="px-2 py-2 text-right"
                    title="Total recoverable inventory — abandoned packages only; falls back to 12mo spend for other risk types"
                  >
                    Recoverable
                  </th>
                  <th
                    className="px-2 py-2 text-right"
                    title="Already paid for these unused sessions — easiest to convert (just needs a booking call)"
                  >
                    Prepaid
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline/30">
                {rows.map((row, i) => (
                  <PatientRow key={row.patient_id} row={row} rank={i + 1} />
                ))}
              </tbody>
            </table>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function PatientRow({ row, rank }: { row: AtRiskRow; rank: number }) {
  return (
    <tr className="text-[12px] transition-colors hover:bg-slate-50/60">
      <td className="px-2 py-2 align-top tabular-nums text-fg-subtle">{rank}</td>
      <td className="px-2 py-2 align-top">
        <div className="font-medium text-fg" title={row.patient_name}>
          {row.patient_name}
        </div>
        {row.phone && (
          <div className="mt-0.5 flex items-center gap-1 text-[10.5px] text-fg-subtle">
            <Phone className="size-2.5" />
            <a
              href={`tel:${row.phone}`}
              className="tabular-nums hover:text-fg"
            >
              {row.phone}
            </a>
          </div>
        )}
      </td>
      <td className="hidden px-2 py-2 align-top text-[11px] text-fg-subtle sm:table-cell">
        <div className="flex items-center gap-1 tabular-nums">
          <Calendar className="size-2.5" />
          {formatVisitDate(row.last_visit_date)}
        </div>
        <div className="mt-0.5 text-[10px] text-fg-subtle/80">
          {row.lifetime_visits} visit{row.lifetime_visits === 1 ? '' : 's'} lifetime
        </div>
      </td>
      <td className="hidden px-2 py-2 align-top text-[11px] text-fg-subtle md:table-cell">
        {row.last_doctor_name ? (
          <div className="flex items-center gap-1">
            <Stethoscope className="size-2.5" />
            <span className="truncate" title={row.last_doctor_name}>
              {row.last_doctor_name}
            </span>
          </div>
        ) : (
          <span className="text-fg-subtle/60">—</span>
        )}
      </td>
      <td className="px-2 py-2 align-top">
        <div className="flex flex-wrap items-center gap-1">
          <RiskBadge type={row.risk_type} />
          {(row.no_show_since > 0 || row.cancelled_since > 0) && (
            <BrokenCommitmentBadge
              noShow={row.no_show_since}
              cancelled={row.cancelled_since}
              lastDate={row.last_broken_date}
            />
          )}
        </div>
      </td>
      <td className="px-2 py-2 align-top">
        <TierBadge tier={row.value_tier} />
      </td>
      <td className="px-2 py-2 align-top text-right">
        {row.risk_type === 'abandoned_package' && row.recoverable_value > 0 ? (
          <RecoverableCell row={row} />
        ) : (
          <div className="tabular-nums">
            <div className="text-[11px] text-fg-subtle">12mo spend</div>
            <div className="font-semibold text-fg">
              {mdCurrencyCompact(row.trailing_12mo_spend)}
            </div>
          </div>
        )}
      </td>
      <td className="px-2 py-2 align-top text-right tabular-nums">
        {row.risk_type === 'abandoned_package' && row.prepaid_unused > 0 ? (
          <PrepaidCell row={row} />
        ) : (
          <span className="text-[11px] text-fg-subtle/60">—</span>
        )}
      </td>
    </tr>
  );
}

function RecoverableCell({ row }: { row: AtRiskRow }) {
  const tooltip = `Total recoverable: ${mdCurrencyFull(row.recoverable_value)}\n· Prepaid (already paid): ${mdCurrencyFull(row.prepaid_unused)}\n· Unbilled (still owed): ${mdCurrencyFull(row.unbilled_commitment)}\n${row.abandoned_package_count} package${row.abandoned_package_count === 1 ? '' : 's'}`;
  return (
    <div className="tabular-nums" title={tooltip}>
      <div className="font-semibold text-emerald-700">
        {mdCurrencyCompact(row.recoverable_value)}
      </div>
      <div className="mt-0.5 text-[10px] text-fg-subtle">
        {mdCurrencyCompact(row.unbilled_commitment)} unbilled
      </div>
    </div>
  );
}

/**
 * Prepaid column — money already received from the patient that we still
 * owe service against. The higher this number, the easier the recovery
 * (no collections conversation, just a booking call). Coloured like the
 * recoverable cell to read as a "good news" signal at a glance.
 */
function PrepaidCell({ row }: { row: AtRiskRow }) {
  const sharePct = row.recoverable_value > 0
    ? Math.round((row.prepaid_unused / row.recoverable_value) * 100)
    : 0;
  return (
    <div
      title={`Patient already paid for ${mdCurrencyFull(row.prepaid_unused)} of unused sessions (${sharePct}% of recoverable). The rest (${mdCurrencyFull(row.unbilled_commitment)}) is still owed.`}
    >
      <div className="font-semibold text-emerald-700">
        {mdCurrencyCompact(row.prepaid_unused)}
      </div>
      <div className="mt-0.5 text-[10px] text-fg-subtle">{sharePct}% of recover.</div>
    </div>
  );
}

/**
 * "Broken commitment" tag — surfaces patients who had a booking after
 * their cohort visit but cancelled or no-showed. They're more at-risk
 * than a quiet drop-off because they already broke a commitment once;
 * the chip flags it without changing their primary risk_type bucket.
 *
 * Label is the dominant signal — "No-show" beats "Cancelled" because
 * a no-show is the harder behavior to recover. Counts and last date
 * land in the tooltip so the row stays visually quiet.
 */
function BrokenCommitmentBadge({
  noShow,
  cancelled,
  lastDate,
}: {
  noShow: number;
  cancelled: number;
  lastDate: string | null;
}) {
  const isNoShow = noShow > 0;
  const label = isNoShow ? `No-show${noShow > 1 ? ` ×${noShow}` : ''}` : `Cancelled${cancelled > 1 ? ` ×${cancelled}` : ''}`;
  const tooltipParts = [
    noShow > 0 ? `${noShow} no-show${noShow === 1 ? '' : 's'}` : null,
    cancelled > 0 ? `${cancelled} cancelled` : null,
    lastDate ? `last ${formatVisitDate(lastDate)}` : null,
  ].filter(Boolean);
  return (
    <span
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-medium ring-1',
        isNoShow
          ? 'bg-rose-100 text-rose-800 ring-rose-300'
          : 'bg-orange-50 text-orange-700 ring-orange-200',
      )}
      title={`Broke commitment since cohort visit: ${tooltipParts.join(' · ')}`}
    >
      {label}
    </span>
  );
}

function RiskBadge({ type }: { type: RiskType }) {
  const config = RISK_CONFIG[type];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-medium',
        config.className,
      )}
      title={config.tooltip}
    >
      {config.label}
    </span>
  );
}

function TierBadge({ tier }: { tier: ValueTier }) {
  const config = TIER_CONFIG[tier];
  return (
    <span
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
        config.className,
      )}
      title={config.tooltip}
    >
      {config.label}
    </span>
  );
}

function BucketChip({
  label,
  count,
  tone,
  active,
  onToggle,
}: {
  label: string;
  count: number;
  tone: 'rose' | 'amber' | 'slate';
  active: boolean;
  onToggle: () => void;
}) {
  const toneClass =
    tone === 'rose'
      ? 'border-rose-200 text-rose-700 hover:bg-rose-50'
      : tone === 'amber'
        ? 'border-amber-200 text-amber-700 hover:bg-amber-50'
        : 'border-slate-200 text-slate-600 hover:bg-slate-50';
  const activeClass =
    tone === 'rose'
      ? 'bg-rose-100 ring-1 ring-rose-300'
      : tone === 'amber'
        ? 'bg-amber-100 ring-1 ring-amber-300'
        : 'bg-slate-200/70 ring-1 ring-slate-300';
  return (
    <button
      type="button"
      onClick={onToggle}
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium tabular-nums transition',
        toneClass,
        active && activeClass,
        !active && 'opacity-60',
      )}
    >
      <span>{label}</span>
      <span className="text-[9px] opacity-80">{count}</span>
    </button>
  );
}

function TierChip({
  tier,
  active,
  onToggle,
}: {
  tier: ValueTier;
  active: boolean;
  onToggle: () => void;
}) {
  const config = TIER_CONFIG[tier];
  return (
    <button
      type="button"
      onClick={onToggle}
      className={cn(
        'inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide transition',
        config.chipClassName,
        active ? 'ring-1' : 'opacity-50',
      )}
      title={config.tooltip}
    >
      {config.label}
    </button>
  );
}

const RISK_CONFIG: Record<RiskType, { label: string; className: string; tooltip: string }> = {
  abandoned_package: {
    label: 'Abandoned',
    className: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200',
    tooltip: 'Has ≥1 active package with unused sessions — money already paid for sessions not yet delivered',
  },
  lapsed_regular: {
    label: 'Lapsed',
    className: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200',
    tooltip: '≥3 prior visits and broke their normal cadence — was a regular, now silent',
  },
  maintenance_overdue: {
    label: 'Maintenance',
    className: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200',
    tooltip: 'Completed plan and past their typical re-treatment interval — ready for an upsell',
  },
  tried_once_dropout: {
    label: 'Tried-once',
    className: 'bg-slate-100 text-slate-600 ring-1 ring-slate-200',
    tooltip: 'Single lifetime visit, never returned — conversion problem',
  },
};

const TIER_CONFIG: Record<ValueTier, {
  label: string;
  className: string;
  chipClassName: string;
  tooltip: string;
}> = {
  vip: {
    label: 'VIP',
    className: 'bg-violet-100 text-violet-700 ring-violet-200',
    chipClassName: 'border-violet-200 text-violet-700 hover:bg-violet-50 ring-violet-300',
    tooltip: 'Top 10% by trailing-12mo spend',
  },
  high: {
    label: 'High',
    className: 'bg-indigo-100 text-indigo-700 ring-indigo-200',
    chipClassName: 'border-indigo-200 text-indigo-700 hover:bg-indigo-50 ring-indigo-300',
    tooltip: '10–30% by trailing-12mo spend',
  },
  mid: {
    label: 'Mid',
    className: 'bg-sky-50 text-sky-700 ring-sky-200',
    chipClassName: 'border-sky-200 text-sky-700 hover:bg-sky-50 ring-sky-300',
    tooltip: '30–70% by trailing-12mo spend',
  },
  low: {
    label: 'Low',
    className: 'bg-slate-100 text-slate-600 ring-slate-200',
    chipClassName: 'border-slate-200 text-slate-600 hover:bg-slate-50 ring-slate-300',
    tooltip: 'Bottom 30% by trailing-12mo spend',
  },
};

function toggleRisk(
  setter: (next: RiskType[]) => void,
  current: RiskType[],
  v: RiskType,
) {
  setter(current.includes(v) ? current.filter((x) => x !== v) : [...current, v]);
}

function toggleTier(
  setter: (next: ValueTier[]) => void,
  current: ValueTier[],
  v: ValueTier,
) {
  setter(current.includes(v) ? current.filter((x) => x !== v) : [...current, v]);
}

function formatVisitDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: '2-digit' });
}

import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { mdApi } from '@/lib/management-dashboard/api';
import { mdCurrencyCompact, mdCurrencyFull, stripBranchPrefix } from '@/lib/management-dashboard/format';
import { useSingleBranchScope } from '@/lib/management-dashboard/use-single-branch-scope';
import type {
  AtRiskBranchRow,
  AtRiskByDoctorRow,
  AtRiskPatientWithBranch,
  AtRiskSignal,
  ValueTier,
} from '@/lib/management-dashboard/types';
import { MdEmpty, MdPanel } from '../shared/panel';
import { ViewToggle } from '../shared/view-toggle';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';
import { AtRiskPatientsModal } from './at-risk-patients-modal';

type Lens = 'branches' | 'patients';
type PatientSort = 'recoverable' | 'spend';

/**
 * At-Risk Patients overview — the inline companion to the Client Retention
 * Rate panel. Two lenses on the same data:
 *
 *   By Branch    — branches sorted by recoverable revenue desc, click any
 *                  row to drill into the named patients (modal).
 *   By Patient   — top patients across all branches, with two sub-views:
 *                  Top Recoverable (biggest dollar to recover) and
 *                  Top Spend (highest 12mo spend slipping away — the
 *                  "VIPs going dormant" lens).
 *
 * Modal stays as the deep-drill surface; clicking a branch anywhere opens
 * it scoped to that branch.
 */
export function AtRiskOverviewPanel() {
  const { committed, singleBranchId } = useSingleBranchScope();
  const [lens, setLens] = useState<Lens>('branches');
  const [patientSort, setPatientSort] = useState<PatientSort>('recoverable');
  const [modalBranch, setModalBranch] = useState<{ id: number; name: string } | null>(null);

  const q = useQuery({
    queryKey: ['md', 'at-risk-overview', committed.branches],
    queryFn: () => mdApi.atRiskOverview(committed.branches ?? [], 25),
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
  });

  // Doctor pool — only fetched when scope is single-branch and the user
  // is on the "by branch/doctor" lens. Backend reuses the per-branch
  // at-risk cache, so warm-path is cheap.
  const doctorQ = useQuery({
    enabled: singleBranchId !== null && lens === 'branches',
    queryKey: ['md', 'at-risk-by-doctor', committed.branches],
    queryFn: () => mdApi.atRiskByDoctor(committed.branches ?? []),
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
  });

  const data = q.data;
  const branches = data?.branches ?? [];
  const patients =
    patientSort === 'recoverable'
      ? data?.top_patients_by_recoverable ?? []
      : data?.top_patients_by_spend ?? [];

  // `recoverable_value` is the COLLECTABLE balance (money owed on undelivered
  // sessions, net of refunds); `prepaid_unused` is cash already paid for
  // undelivered sessions (refund exposure). They mean different things and
  // are shown as two separate figures, never summed.
  const totals = branches.reduce(
    (acc, b) => {
      acc.collectable += b.recoverable_value;
      acc.prepaid += b.prepaid_unused;
      acc.abandoned_patients += b.abandoned_package_count;
      return acc;
    },
    { collectable: 0, prepaid: 0, abandoned_patients: 0 },
  );

  const openBranch = (b: { branch_id: number; branch_name: string | null }) => {
    setModalBranch({ id: b.branch_id, name: b.branch_name ?? `Branch #${b.branch_id}` });
  };

  return (
    <>
      <MdPanel
        title="At-Risk Patients"
        subtitle={
          data ? (
            <span title="At-risk = patients overdue vs their usual visit gap (last seen within 90 days), plus patients with abandoned packages active in the last 6 months.">

              {data.pool_total.toLocaleString()}{' '}
              {singleBranchId !== null
                ? 'at-risk patients · last 6mo'
                : 'patients across all branches · last 6mo'}
            </span>
          ) : undefined
        }
        actions={
          <ViewToggle<Lens>
            value={lens}
            onChange={setLens}
            options={[
              { value: 'branches', label: singleBranchId !== null ? 'By Doctor' : 'By Branch' },
              { value: 'patients', label: 'By Patient' },
            ]}
            ariaLabel="At-risk lens"
          />
        }
      >
        <div className="-mt-3 max-h-[480px] min-h-[480px] overflow-y-auto pr-1">
          <div className="sticky top-0 z-10 bg-elevated pt-1 pb-1">
            <RecoverableStrip
              collectable={totals.collectable}
              prepaid={totals.prepaid}
              abandonedPatients={totals.abandoned_patients}
              isLoading={q.isLoading && !data}
              rightExtra={
                lens === 'patients' ? (
                  <MiniToggle<PatientSort>
                    value={patientSort}
                    onChange={setPatientSort}
                    options={[
                      { value: 'recoverable', label: 'Recoverable' },
                      { value: 'spend', label: 'Spend' },
                    ]}
                    ariaLabel="Patient ranking"
                  />
                ) : null
              }
            />
          </div>

          {q.isLoading ? (
            <div className="space-y-2 pt-1">
              <div className="flex items-center gap-2 px-1 py-1 text-[11px] text-fg-subtle">
                <span className="size-1.5 animate-pulse rounded-full bg-teal-400/70" />
                Computing at-risk patients… cached for 5 min.
              </div>
              {Array.from({ length: 10 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : lens === 'branches' && singleBranchId !== null ? (
            <DoctorView
              rows={doctorQ.data?.rows ?? []}
              loading={doctorQ.isLoading}
              onOpen={() =>
                openBranch({
                  branch_id: singleBranchId,
                  branch_name: branches[0]?.branch_name ?? null,
                })
              }
            />
          ) : lens === 'branches' ? (
            <BranchView rows={branches} onOpen={openBranch} />
          ) : (
            <PatientView
              rows={patients}
              sort={patientSort}
              onOpenBranch={openBranch}
            />
          )}
        </div>
      </MdPanel>

      <AtRiskPatientsModal
        open={modalBranch !== null}
        onOpenChange={(open) => {
          if (!open) setModalBranch(null);
        }}
        branchId={modalBranch?.id ?? null}
        branchName={modalBranch?.name ?? null}
      />
    </>
  );
}

/**
 * Recoverable Revenue strip — pool-level tile that translates the
 * at-risk count into a PKR liability. Splits into prepaid (easy save)
 * vs unbilled (collections-tinged) so leadership sees what kind of
 * recovery work is on the table. Sits above the lens toggle so the
 * headline is always above the fold.
 */
function RecoverableStrip({
  collectable,
  prepaid,
  abandonedPatients,
  isLoading,
  rightExtra,
}: {
  /** Balance owed on undelivered sessions (net of refunds) — money to bring in. */
  collectable: number;
  /** Cash already paid for undelivered sessions — refund exposure, not income. */
  prepaid: number;
  abandonedPatients: number;
  isLoading: boolean;
  rightExtra?: React.ReactNode;
}) {
  if (isLoading) {
    return (
      <div className="mb-2 rounded-md border border-hairline/40 bg-slate-50/40 px-3 py-1.5">
        <Skeleton className="h-3 w-2/3" />
      </div>
    );
  }
  if (collectable <= 0 && prepaid <= 0) return null;

  return (
    <div
      className={cn(
        'relative mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 rounded-md border border-hairline/50 bg-slate-50/60 px-3 py-1.5',
        rightExtra ? 'pr-[10.5rem]' : '',
      )}
      title={`Collectable (owed to us, net of refunds): ${mdCurrencyFull(collectable)}\nPrepaid at risk (cash already paid for unused sessions): ${mdCurrencyFull(prepaid)}\n${abandonedPatients} patients with abandoned packages`}
    >
      <div className="flex items-baseline gap-2">
        <span className="size-1.5 translate-y-[-2px] rounded-full bg-teal-500/70" aria-hidden />
        <span className="text-[9.5px] font-medium uppercase tracking-[0.1em] text-fg-subtle">
          Collectable
        </span>
        <span className="text-[13.5px] font-semibold tabular-nums text-fg">
          {mdCurrencyCompact(collectable)}
        </span>
      </div>
      <div className="flex flex-wrap items-baseline gap-x-2.5 text-[10.5px] text-fg-subtle tabular-nums">
        <span><span className="font-medium text-fg/85">{mdCurrencyCompact(prepaid)}</span> prepaid at risk</span>
        <span><span className="font-medium text-fg/85">{abandonedPatients.toLocaleString()}</span> patients</span>
      </div>
      {rightExtra && (
        <div className="absolute right-2.5 top-1/2 -translate-y-1/2">
          {rightExtra}
        </div>
      )}
    </div>
  );
}

/**
 * Single-branch variant of `BranchView` — same visual rhythm but rows
 * are doctors of the selected branch. Click opens the same branch
 * modal (no doctor-scoped patient list yet, so we surface the full
 * branch's at-risk patients and let the operator filter from there).
 */
function DoctorView({
  rows,
  loading,
  onOpen,
}: {
  rows: AtRiskByDoctorRow[];
  loading: boolean;
  onOpen: () => void;
}) {
  if (loading) {
    return (
      <div className="space-y-2 pt-1">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </div>
    );
  }
  if (rows.length === 0) {
    return <MdEmpty>No at-risk patients in scope</MdEmpty>;
  }

  const max = rows.reduce((m, r) => Math.max(m, r.recoverable_value), 0);

  return (
    <ul className="divide-y divide-hairline/25">
      {rows.map((r, i) => (
        <DoctorRow
          key={r.doctor_id}
          row={r}
          rank={i + 1}
          maxRecoverable={max}
          onOpen={onOpen}
        />
      ))}
    </ul>
  );
}

function DoctorRow({
  row: r,
  rank,
  maxRecoverable,
  onOpen,
}: {
  row: AtRiskByDoctorRow;
  rank: number;
  maxRecoverable: number;
  onOpen: () => void;
}) {
  const dominant = dominantDoctorBucket(r);
  const dotCls = SEVERITY_DOT[dominant];
  const sharePct = maxRecoverable > 0 ? (r.recoverable_value / maxRecoverable) * 100 : 0;
  const breakdown = r.signal_breakdown;

  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="group relative grid h-10 w-full cursor-pointer grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-x-3 rounded-md px-1 text-left transition-colors hover:bg-slate-50/70"
      >
        <span className="text-[10.5px] font-medium leading-none tabular-nums text-fg-subtle">
          {rank.toString().padStart(2, '0')}
        </span>

        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className={cn('size-1.5 shrink-0 rounded-full', dotCls)} aria-hidden />
            <span className="truncate text-[12px] font-medium leading-tight text-fg group-hover:underline">
              {r.doctor_name}
            </span>
          </div>
          <div
            className="mt-0.5 flex items-center gap-x-2 overflow-hidden whitespace-nowrap text-[10px] leading-tight text-fg-subtle"
            title={`${r.at_risk_count} at-risk · ${breakdown.cadence_break} cadence · ${breakdown.abandoned_package} abandoned · ${breakdown.broken_commitment} broken`}
          >
            <span className="tabular-nums">{r.at_risk_count} patients</span>
            <CountFragment n={breakdown.cadence_break} label="cadence" />
            <CountFragment n={breakdown.abandoned_package} label="abnd" />
            <CountFragment n={breakdown.broken_commitment} label="broken" />
          </div>
        </div>

        <span className="shrink-0 text-[12.5px] font-medium tabular-nums text-fg/90">
          {mdCurrencyCompact(r.recoverable_value)}
        </span>

        <span
          className="pointer-events-none absolute bottom-0 left-1 h-[2px] rounded-full bg-teal-400/40"
          style={{ width: `calc(${sharePct.toFixed(1)}% - 0.5rem)` }}
          aria-hidden
        />
      </button>
    </li>
  );
}

function dominantDoctorBucket(r: AtRiskByDoctorRow): 'high' | 'abandoned' | 'cadence' | 'broken' | 'none' {
  // Doctor rows don't carry priority_high_count today — pick the
  // largest signal pool instead. Same fallback colour scale as branches.
  const items = [
    ['abandoned', r.signal_breakdown.abandoned_package],
    ['cadence', r.signal_breakdown.cadence_break],
    ['broken', r.signal_breakdown.broken_commitment],
  ] as const;
  let best: (typeof items)[number] | null = null;
  for (const it of items) {
    if (it[1] > 0 && (!best || it[1] > best[1])) best = it;
  }
  return best?.[0] ?? 'none';
}

function BranchView({
  rows,
  onOpen,
}: {
  rows: AtRiskBranchRow[];
  onOpen: (b: { branch_id: number; branch_name: string | null }) => void;
}) {
  if (rows.length === 0) {
    return <MdEmpty>No at-risk patients in scope</MdEmpty>;
  }

  const max = rows.reduce((m, r) => Math.max(m, r.recoverable_value), 0);

  return (
    <ul className="divide-y divide-hairline/25">
      {rows.map((r, i) => (
        <BranchRow
          key={r.branch_id}
          row={r}
          rank={i + 1}
          maxRecoverable={max}
          onOpen={() => onOpen(r)}
        />
      ))}
    </ul>
  );
}

/**
 * Quieter two-line branch row. Severity is conveyed by a single small dot
 * matching the dominant bucket, instead of a full bar + four colored chips.
 * Top-3 keep a slightly heavier rank weight; no row-tint. Amount sits in
 * neutral foreground — the count of segments is the alarm, not the colour.
 */
function BranchRow({
  row: r,
  rank,
  maxRecoverable,
  onOpen,
}: {
  row: AtRiskBranchRow;
  rank: number;
  maxRecoverable: number;
  onOpen: () => void;
}) {
  const dominant = dominantBucket(r);
  const dotCls = SEVERITY_DOT[dominant];
  const sharePct = maxRecoverable > 0 ? (r.recoverable_value / maxRecoverable) * 100 : 0;

  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="group relative grid h-10 w-full cursor-pointer grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-x-3 rounded-md px-1 text-left transition-colors hover:bg-slate-50/70"
      >
        <span className="text-[10.5px] font-medium leading-none tabular-nums text-fg-subtle">
          {rank.toString().padStart(2, '0')}
        </span>

        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className={cn('size-1.5 shrink-0 rounded-full', dotCls)} aria-hidden />
            <span className="truncate text-[12px] font-medium leading-tight text-fg group-hover:underline">
              {stripBranchPrefix(r.branch_name) || '—'}
            </span>
          </div>
          <div
            className="mt-0.5 flex items-center gap-x-2 overflow-hidden whitespace-nowrap text-[10px] leading-tight text-fg-subtle"
            title={`${r.at_risk_count} at-risk · ${r.cadence_break_count} cadence · ${r.abandoned_package_count} abandoned · ${r.broken_commitment_count} broken · ${r.priority_high_count} high-priority`}
          >
            <span className="tabular-nums">{r.at_risk_count} patients</span>
            <CountFragment n={r.priority_high_count} label="high" />
            <CountFragment n={r.cadence_break_count} label="cadence" />
            <CountFragment n={r.abandoned_package_count} label="abnd" />
            <CountFragment n={r.broken_commitment_count} label="broken" />
          </div>
        </div>

        <span className="shrink-0 text-[12.5px] font-medium tabular-nums text-fg/90">
          {mdCurrencyCompact(r.recoverable_value)}
        </span>

        {/* Proportional bar — share of leader. Sits at the bottom edge so
            the divider doubles as the bar's track; gives the eye a
            length-comparison cue without taking vertical space. */}
        <span
          className="pointer-events-none absolute bottom-0 left-1 h-[2px] rounded-full bg-teal-400/40"
          style={{ width: `calc(${sharePct.toFixed(1)}% - 0.5rem)` }}
          aria-hidden
        />
      </button>
    </li>
  );
}

function CountFragment({ n, label }: { n: number; label: string }) {
  if (n === 0) return null;
  return (
    <span className="inline-flex items-baseline gap-1 tabular-nums">
      <span className="font-medium text-fg/80">{n}</span>
      <span>{label}</span>
    </span>
  );
}

function dominantBucket(r: AtRiskBranchRow): 'high' | 'abandoned' | 'cadence' | 'broken' | 'none' {
  // High-priority abandoned dominates regardless of count — it's the
  // "act now" signal. Otherwise pick the largest signal pool.
  if (r.priority_high_count > 0) return 'high';
  const items = [
    ['abandoned', r.abandoned_package_count],
    ['cadence', r.cadence_break_count],
    ['broken', r.broken_commitment_count],
  ] as const;
  let best: (typeof items)[number] | null = null;
  for (const it of items) {
    if (it[1] > 0 && (!best || it[1] > best[1])) best = it;
  }
  return best?.[0] ?? 'none';
}

// Single quiet dot per row — desaturated, low-contrast. The count of
// affected segments tells the story; colour is just a category cue.
const SEVERITY_DOT: Record<'high' | 'abandoned' | 'cadence' | 'broken' | 'none', string> = {
  high: 'bg-rose-500/80',     // call-now priority
  abandoned: 'bg-rose-400/70',
  cadence: 'bg-amber-400/80',
  broken: 'bg-orange-400/70',
  none: 'bg-slate-300',
};

function PatientView({
  rows,
  sort,
  onOpenBranch,
}: {
  rows: AtRiskPatientWithBranch[];
  sort: PatientSort;
  onOpenBranch: (b: { branch_id: number; branch_name: string | null }) => void;
}) {
  if (rows.length === 0) {
    return <MdEmpty>No at-risk patients</MdEmpty>;
  }
  return <PatientList rows={rows} sort={sort} onOpenBranch={onOpenBranch} />;
}

function PatientList({
  rows,
  sort,
  onOpenBranch,
}: {
  rows: AtRiskPatientWithBranch[];
  sort: PatientSort;
  onOpenBranch: (b: { branch_id: number; branch_name: string | null }) => void;
}) {
  return (
    <ul className="divide-y divide-hairline/25">
      {rows.map((r, i) => {
        const amount = sort === 'recoverable'
          ? r.recoverable_value || r.trailing_12mo_spend
          : r.trailing_12mo_spend;
        const signal = SIGNAL_LABEL[r.primary_signal];
        const tier = TIER_LABEL[r.value_tier];
        // Severity dot: high-priority abandoned reads as the most urgent;
        // otherwise dot color reflects the primary signal class.
        const dotKey: keyof typeof SEVERITY_DOT =
          r.primary_signal === 'abandoned_package' && r.priority === 'high' ? 'high'
          : r.primary_signal === 'abandoned_package' ? 'abandoned'
          : r.primary_signal === 'cadence_break' ? 'cadence'
          : 'broken';
        const otherSignals = r.signals.filter((s) => s !== r.primary_signal).length;
        return (
          <li
            key={r.patient_id}
            className="group grid h-10 grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-x-3 rounded-md px-1 transition-colors hover:bg-slate-50/70"
          >
            <span className="text-[10.5px] font-medium leading-none tabular-nums text-fg-subtle">
              {(i + 1).toString().padStart(2, '0')}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className={cn('size-1.5 shrink-0 rounded-full', SEVERITY_DOT[dotKey])} aria-hidden />
                <span className="truncate text-[12px] font-medium leading-tight text-fg" title={r.phone ?? r.patient_name}>
                  {r.patient_name}
                </span>
                <span className={cn('shrink-0 rounded px-1 py-px text-[9px] font-medium tracking-wide', tier.cls)} title={tier.tooltip}>
                  {tier.label}
                </span>
              </div>
              <div className="mt-0.5 flex items-center gap-x-1.5 overflow-hidden whitespace-nowrap text-[10px] leading-tight text-fg-subtle">
                <button
                  type="button"
                  onClick={() => onOpenBranch(r)}
                  className="truncate hover:text-fg hover:underline"
                  title={`Open ${r.branch_name ?? 'branch'} list`}
                >
                  {stripBranchPrefix(r.branch_name) || '—'}
                </button>
                <span className="text-fg-subtle/30">·</span>
                <span className="shrink-0" title={signal.tooltip}>
                  {signal.label}
                  {r.primary_signal === 'abandoned_package' && r.priority
                    ? ` · ${r.priority}`
                    : ''}
                  {r.primary_signal === 'cadence_break' && r.days_overdue !== null
                    ? ` · ${r.days_overdue}d over`
                    : ''}
                  {otherSignals > 0 ? ` +${otherSignals}` : ''}
                </span>
                {r.last_visit_date && (
                  <>
                    <span className="text-fg-subtle/30">·</span>
                    <span className="shrink-0 tabular-nums" title="Last treatment date">
                      {formatVisitDate(r.last_visit_date)}
                    </span>
                  </>
                )}
              </div>
            </div>
            <span className="shrink-0 text-[12.5px] font-medium tabular-nums text-fg/90">
              {mdCurrencyCompact(amount)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

const SIGNAL_LABEL = {
  cadence_break: {
    label: 'Cadence break',
    tooltip: 'Past their personal visit cadence — overdue vs. own pattern.',
  },
  abandoned_package: {
    label: 'Abandoned',
    tooltip: 'Active package with unused sessions and no upcoming booking.',
  },
  broken_commitment: {
    label: 'Broken commit',
    tooltip: 'No-showed or cancelled after their last visit, no rebooking.',
  },
} satisfies Record<AtRiskSignal, { label: string; tooltip: string }>;

// Tier badges — desaturated, single neutral with one subtle accent for VIP.
const TIER_LABEL = {
  vip: {
    label: 'VIP',
    cls: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
    tooltip: 'Top 10% by 12-month spend.',
  },
  high: {
    label: 'High',
    cls: 'bg-slate-50 text-slate-700 ring-1 ring-slate-200/70',
    tooltip: '10–30% by 12-month spend.',
  },
  mid: {
    label: 'Mid',
    cls: 'bg-slate-50 text-slate-600 ring-1 ring-slate-200/60',
    tooltip: '30–70% by 12-month spend.',
  },
  low: {
    label: 'Low',
    cls: 'bg-slate-50 text-slate-500 ring-1 ring-slate-200/60',
    tooltip: 'Bottom 30% by 12-month spend.',
  },
} satisfies Record<ValueTier, { label: string; cls: string; tooltip: string }>;

/**
 * Inline pill group — two standalone rounded pills (no shared track).
 * Active pill gets a filled background; inactive pills sit on the strip
 * surface with a hairline ring. Reads as a softer, peaceful filter chip
 * row rather than a hard segmented control.
 */
function MiniToggle<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
}: {
  value: T;
  onChange: (next: T) => void;
  options: { value: T; label: string }[];
  ariaLabel?: string;
}) {
  return (
    <div role="tablist" aria-label={ariaLabel} className="inline-flex items-center gap-1">
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={cn(
              'whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-medium leading-tight transition-colors',
              active
                ? 'bg-fg text-elevated'
                : 'bg-elevated text-fg-muted ring-1 ring-inset ring-hairline hover:text-fg',
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

function formatVisitDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: '2-digit' });
}


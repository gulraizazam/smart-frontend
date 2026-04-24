import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { mdApi } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import {
  mdCurrencyFull,
  periodLabel,
} from '@/lib/management-dashboard/format';
import type {
  LeadDeepDiveCategory,
  LeadDeepDiveCategorySide,
  LeadDeepDiveEconomicsSide,
  LeadDeepDiveResponse,
  LeadGenderFunnelStage,
} from '@/lib/management-dashboard/types';
import { MdEmpty, MdPanel } from '../shared/panel';
import { ViewToggle } from '../shared/view-toggle';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';

type DeepView = 'funnel' | 'rescue' | 'economics';

const TITLE: Record<DeepView, string> = {
  funnel: 'Lead Conversion · Gender',
  rescue: 'Lead Rescue Potential',
  economics: 'Lead Economics · Gender',
};

export function LeadDeepDivePanel() {
  const { committed, state } = useManagementFilters();
  const [view, setView] = useState<DeepView>('funnel');
  const q = useQuery({
    queryKey: ['md', 'lead-gender-funnel', committed],
    queryFn: () => mdApi.leadGenderFunnel(committed),
    placeholderData: keepPreviousData,
  });

  return (
    <MdPanel
      title={TITLE[view]}
      subtitle={periodLabel(state.from, state.to)}
      actions={
        <ViewToggle
          value={view}
          onChange={setView}
          options={[
            { value: 'funnel', label: 'Funnel' },
            { value: 'rescue', label: 'Rescue $' },
            { value: 'economics', label: 'Economics' },
          ]}
          ariaLabel="Lead conversion view"
        />
      }
    >
      {q.isLoading ? (
        <Skeleton className="h-[360px] w-full" />
      ) : !q.data ? (
        <MdEmpty>No lead data</MdEmpty>
      ) : view === 'funnel' ? (
        <FunnelView data={q.data} />
      ) : view === 'rescue' ? (
        <RescueView data={q.data} />
      ) : (
        <EconomicsView data={q.data} />
      )}
    </MdPanel>
  );
}

/* -------- FUNNEL -------- */

function FunnelView({ data }: { data: LeadDeepDiveResponse }) {
  const fGen = data.generated?.female ?? 0;
  const mGen = data.generated?.male ?? 0;
  const fConv = data.converted?.female ?? 0;
  const mConv = data.converted?.male ?? 0;
  const fRate = fGen > 0 ? (fConv / fGen) * 100 : 0;
  const mRate = mGen > 0 ? (mConv / mGen) * 100 : 0;

  if (fRate === 0 && mRate === 0) {
    return <MdEmpty>No lead conversions in range</MdEmpty>;
  }

  const [winner, loser, ratio] =
    fRate >= mRate
      ? [{ label: 'Female', rate: fRate, ink: 'text-pink-500' }, { label: 'Male', rate: mRate, ink: 'text-blue-500' }, mRate > 0 ? fRate / mRate : null]
      : [{ label: 'Male', rate: mRate, ink: 'text-blue-500' }, { label: 'Female', rate: fRate, ink: 'text-pink-500' }, fRate > 0 ? mRate / fRate : null];

  const verdict =
    ratio && ratio >= 1.1
      ? <>
          <strong className={winner.ink}>{winner.label}</strong> leads convert <strong>{ratio.toFixed(1)}×</strong> better
        </>
      : 'Conversion roughly on par across genders';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-center gap-2 rounded-md bg-surface px-4 py-3 text-center">
        <div className="text-[13px] text-fg">{verdict}</div>
        <div className="flex items-center gap-4">
          <div className={cn('flex flex-col items-center', winner.ink)}>
            <span className="text-2xl font-semibold tabular-nums">{winner.rate.toFixed(1)}%</span>
            <span className="text-[11px] uppercase tracking-wide">{winner.label.charAt(0)} conversion</span>
          </div>
          <span className="text-fg-subtle">vs</span>
          <div className={cn('flex flex-col items-center', loser.ink)}>
            <span className="text-2xl font-semibold tabular-nums">{loser.rate.toFixed(1)}%</span>
            <span className="text-[11px] uppercase tracking-wide">{loser.label.charAt(0)} conversion</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <FunnelColumn label="Female" gender="female" color="bg-pink-400" data={data} />
        <FunnelColumn label="Male" gender="male" color="bg-blue-400" data={data} />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <LeakCard gender="female" label="Female" data={data} color="text-pink-500" />
        <LeakCard gender="male" label="Male" data={data} color="text-blue-500" />
      </div>
    </div>
  );
}

const FUNNEL_STAGES: { key: keyof Pick<LeadDeepDiveResponse, 'generated' | 'booked' | 'arrived' | 'converted'>; label: string }[] = [
  { key: 'generated', label: 'Leads' },
  { key: 'booked', label: 'Booked' },
  { key: 'arrived', label: 'Arrived' },
  { key: 'converted', label: 'Converted' },
];

function stageValue(stage: LeadGenderFunnelStage | undefined, gender: 'male' | 'female'): number {
  return stage ? (gender === 'male' ? stage.male : stage.female) ?? 0 : 0;
}

function FunnelColumn({
  label,
  gender,
  color,
  data,
}: {
  label: string;
  gender: 'male' | 'female';
  color: string;
  data: LeadDeepDiveResponse;
}) {
  const top = stageValue(data.generated, gender);
  if (top === 0) {
    return (
      <div className="rounded-md bg-surface p-3 text-center">
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-fg-muted">{label}</div>
        <div className="py-4 text-[12px] text-fg-subtle">no data</div>
      </div>
    );
  }
  return (
    <div className="rounded-md bg-surface p-3">
      <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-fg-muted">{label} · {top.toLocaleString()}</div>
      <div className="space-y-2">
        {FUNNEL_STAGES.map((s) => {
          const v = stageValue(data[s.key], gender);
          const pct = (v / top) * 100;
          const ratePct = s.key === 'generated' ? '100%' : `${pct.toFixed(1)}%`;
          return (
            <div key={s.key}>
              <div className="flex justify-between text-[11px]">
                <span className="text-fg-subtle">{s.label}</span>
                <span className="text-fg">{ratePct}</span>
              </div>
              <div className="mt-0.5 h-2 w-full overflow-hidden rounded-full bg-hairline/60">
                <div className={cn('h-full rounded-full', color)} style={{ width: `${Math.max(3, pct).toFixed(2)}%` }} />
              </div>
              <div className="mt-0.5 text-right text-[11px] tabular-nums text-fg">{v.toLocaleString()}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function LeakCard({
  gender,
  label,
  data,
  color,
}: {
  gender: 'male' | 'female';
  label: string;
  data: LeadDeepDiveResponse;
  color: string;
}) {
  const stages = FUNNEL_STAGES.map((s) => s.key);
  let worst: { from: string; to: string; retention: number; drop: number } | null = null;
  for (let i = 1; i < stages.length; i++) {
    const prev = stageValue(data[stages[i - 1]], gender);
    const cur = stageValue(data[stages[i]], gender);
    if (prev === 0) continue;
    const retention = (cur / prev) * 100;
    const drop = 100 - retention;
    if (!worst || drop > worst.drop) {
      worst = {
        from: FUNNEL_STAGES[i - 1].label,
        to: FUNNEL_STAGES[i].label,
        retention,
        drop,
      };
    }
  }
  if (!worst) {
    return <div className="rounded-md bg-surface p-3 text-[12px] text-fg-subtle">No {gender} data</div>;
  }
  return (
    <div className={cn('rounded-md bg-surface p-3 text-[12px]', color)}>
      <div className="text-[11px] font-semibold uppercase tracking-wide text-fg-muted">{label} leak</div>
      <div className="mt-1 text-fg">
        <strong>{worst.from} → {worst.to}</strong>
      </div>
      <div className="text-fg-subtle">{worst.retention.toFixed(1)}% retained</div>
    </div>
  );
}

/* -------- RESCUE -------- */

function RescueView({ data }: { data: LeadDeepDiveResponse }) {
  const rescue = data.rescue;
  if (!rescue || rescue.stuck_total === 0) {
    return <MdEmpty>No stuck leads in range</MdEmpty>;
  }
  const f = rescue.female;
  const m = rescue.male;
  const total = rescue.potential_total;
  const fShare = total > 0 ? (f.potential / total) * 100 : 0;
  const mShare = total > 0 ? (m.potential / total) * 100 : 0;

  return (
    <div className="space-y-3">
      <div className="rounded-md bg-surface px-4 py-3 text-center">
        <div className="text-[11.5px] uppercase tracking-wide text-fg-subtle">Recoverable revenue at risk</div>
        <div className="mt-1 text-2xl font-semibold tracking-tight text-fg">{mdCurrencyFull(total)}</div>
        <div className="mt-1 text-[11.5px] text-fg-subtle">
          {rescue.stuck_total.toLocaleString()} leads stuck in funnel · {rescue.rescue_rate_pct.toFixed(0)}% rescue rate
        </div>
      </div>
      <div className="flex h-3 overflow-hidden rounded-full bg-hairline/60">
        <div className="h-full bg-pink-400" style={{ width: `${fShare.toFixed(1)}%` }} title={`Female: ${mdCurrencyFull(f.potential)}`} />
        <div className="h-full bg-blue-400" style={{ width: `${mShare.toFixed(1)}%` }} title={`Male: ${mdCurrencyFull(m.potential)}`} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <RescueCol label="Female" side={f} color="text-pink-500" />
        <RescueCol label="Male" side={m} color="text-blue-500" />
      </div>
      <div className="rounded-md bg-surface p-3 text-[11.5px] text-fg-muted">
        <strong className="text-fg">How it's computed:</strong> stuck leads × avg revenue per converted lead × 20% rescue rate. Conservative estimate — actual recovery depends on re-engagement execution.
      </div>
    </div>
  );
}

function RescueCol({
  label,
  side,
  color,
}: {
  label: string;
  side: NonNullable<LeadDeepDiveResponse['rescue']>['female'];
  color: string;
}) {
  return (
    <div className="rounded-md bg-surface p-3 text-[12px]">
      <div className={cn('text-[11px] font-semibold uppercase tracking-wide', color)}>
        {label} · {mdCurrencyFull(side.potential)}
      </div>
      <div className="mt-1.5 space-y-1">
        <div className="flex justify-between"><span className="text-fg-subtle">No-show after booking</span><span className="font-medium">{side.stuck_booked.toLocaleString()} leads</span></div>
        <div className="flex justify-between"><span className="text-fg-subtle">Arrived, didn't convert</span><span className="font-medium">{side.stuck_arrived.toLocaleString()} leads</span></div>
        <div className="flex justify-between text-fg-subtle"><span>Avg revenue / conversion</span><span>{mdCurrencyFull(side.rev_per_conv)}</span></div>
      </div>
    </div>
  );
}

/* -------- ECONOMICS -------- */

function EconomicsView({ data }: { data: LeadDeepDiveResponse }) {
  const eco = data.economics;
  if (!eco) return <MdEmpty>No economics data</MdEmpty>;
  const f = eco.female;
  const m = eco.male;
  const fRate = f.leads > 0 ? (f.conversions / f.leads) * 100 : 0;
  const mRate = m.leads > 0 ? (m.conversions / m.leads) * 100 : 0;

  const verdict = economicsVerdict(f, m);
  const maturity = eco.maturity_days ?? 0;

  return (
    <div className="space-y-3">
      {verdict && (
        <div className="rounded-md bg-surface px-3 py-2 text-[12px] text-fg">{verdict}</div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <EconomicsCard label="Female" side={f} rate={fRate} ink="text-pink-500" />
        <EconomicsCard label="Male" side={m} rate={mRate} ink="text-blue-500" />
      </div>
      <EconomicsCategories categories={eco.by_category} />
      {maturity > 0 && (
        <div className="rounded-md bg-surface p-2.5 text-[11.5px] text-fg-subtle">
          Category rates &amp; RPL exclude leads younger than {maturity} days (they haven't had time to close yet).
        </div>
      )}
    </div>
  );
}

function economicsVerdict(f: LeadDeepDiveEconomicsSide, m: LeadDeepDiveEconomicsSide): React.ReactNode {
  if (!(f.rev_per_lead > 0 && m.rev_per_lead > 0)) return null;
  const ratio = f.rev_per_lead / m.rev_per_lead;
  const dealRatio =
    m.rev_per_conv > 0 && f.rev_per_conv > 0 ? m.rev_per_conv / f.rev_per_conv : null;

  const primary =
    ratio >= 1.1 ? (
      <><strong className="text-pink-500">Female</strong> leads generate <strong>{ratio.toFixed(1)}× more revenue per lead</strong></>
    ) : ratio <= 0.9 ? (
      <><strong className="text-blue-500">Male</strong> leads generate <strong>{(1 / ratio).toFixed(1)}× more revenue per lead</strong></>
    ) : (
      <>Per-lead economics are on par across genders</>
    );

  let secondary: React.ReactNode = null;
  if (dealRatio !== null) {
    if (dealRatio >= 1.3) secondary = <> — but <strong className="text-blue-500">male</strong> conversions are ~{dealRatio.toFixed(1)}× larger each.</>;
    else if (dealRatio <= 0.77) secondary = <> — and <strong className="text-pink-500">female</strong> conversions are ~{(1 / dealRatio).toFixed(1)}× larger each.</>;
    else secondary = <>.</>;
  }

  return <>{primary}{secondary}</>;
}

function EconomicsCard({
  label,
  side,
  rate,
  ink,
}: {
  label: string;
  side: LeadDeepDiveEconomicsSide;
  rate: number;
  ink: string;
}) {
  const pill = (label === 'Female' ? '♀' : '♂') + ' ' + label;
  const rplDelta = side.delta?.rev_per_lead_pct;
  return (
    <div className="rounded-md bg-surface p-3">
      <div className={cn('text-[11px] font-semibold uppercase tracking-wide', ink)}>{pill}</div>
      <div className="mt-1 text-xl font-semibold tracking-tight text-fg tabular-nums">
        {mdCurrencyFull(side.rev_per_lead)}
      </div>
      <div className="text-[11.5px] text-fg-subtle">
        per lead · {side.leads.toLocaleString()} leads <DeltaChip pct={rplDelta ?? null} />
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-x-2 gap-y-1 text-[11.5px]">
        <dt className="text-fg-subtle">Converted</dt>
        <dd className="text-right tabular-nums">{side.conversions.toLocaleString()} · {rate.toFixed(1)}%</dd>
        <dt className="text-fg-subtle">Revenue</dt>
        <dd className="text-right tabular-nums">{mdCurrencyFull(side.revenue)}</dd>
        <dt className="text-fg-subtle">Value / conv.</dt>
        <dd className="text-right tabular-nums">{mdCurrencyFull(side.rev_per_conv)}</dd>
      </dl>
    </div>
  );
}

function DeltaChip({ pct }: { pct: number | null | undefined }) {
  if (pct === null || pct === undefined) {
    return <span className="text-fg-subtle" title="No prior-period baseline">n/a</span>;
  }
  if (pct >= 1) return <span className="text-success">↑ {pct.toFixed(1)}%</span>;
  if (pct <= -1) return <span className="text-danger">↓ {Math.abs(pct).toFixed(1)}%</span>;
  return <span className="text-fg-subtle">flat</span>;
}

function EconomicsCategories({ categories }: { categories: LeadDeepDiveCategory[] }) {
  const [metric, setMetric] = useState<'rate' | 'rpl'>('rate');
  if (!categories || categories.length === 0) {
    return <div className="rounded-md bg-surface p-3 text-[12px] text-fg-subtle">No category data</div>;
  }

  const MIN_LEADS = 20;
  const significant = categories.filter((c) => (c.female.leads || 0) + (c.male.leads || 0) >= MIN_LEADS);
  const lowVolume = categories.length - significant.length;

  if (significant.length === 0) {
    return <div className="rounded-md bg-surface p-3 text-[12px] text-fg-subtle">No high-volume categories in range</div>;
  }

  const getF = metric === 'rpl' ? (c: LeadDeepDiveCategory) => c.female.rev_per_lead || 0 : (c: LeadDeepDiveCategory) => c.female.rate || 0;
  const getM = metric === 'rpl' ? (c: LeadDeepDiveCategory) => c.male.rev_per_lead || 0 : (c: LeadDeepDiveCategory) => c.male.rate || 0;
  const max = significant.reduce((mx, c) => Math.max(mx, getF(c), getM(c)), 1);

  return (
    <div className="rounded-md bg-surface p-3">
      <div className="mb-2 flex items-center justify-between">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-fg-muted">By service area</div>
        <ViewToggle
          value={metric}
          onChange={setMetric}
          options={[
            { value: 'rate', label: 'Rate' },
            { value: 'rpl', label: 'RPL' },
          ]}
          ariaLabel="Category metric"
        />
      </div>
      <ul className="space-y-1.5">
        {significant.map((c) => {
          const fVal = getF(c);
          const mVal = getM(c);
          const fW = Math.max(2, (fVal / max) * 100);
          const mW = Math.max(2, (mVal / max) * 100);
          const totalLeads = (c.female.leads || 0) + (c.male.leads || 0);
          return (
            <li key={c.service_id} className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2 text-[11.5px]">
              <span className="truncate text-fg" title={c.service_name}>
                {c.service_name}
                <small className="ml-1 text-fg-subtle">· {totalLeads.toLocaleString()} leads</small>
                {c.low_confidence && (
                  <span
                    className="ml-1 rounded bg-warning/15 px-1 py-px text-[10px] font-semibold text-warning"
                    title="Fewer than 15 leads in at least one gender — result may flip on a handful of new leads"
                  >
                    low confidence
                  </span>
                )}
                {(c.unknown_pct ?? 0) >= 5 && (
                  <span
                    className="ml-1 rounded bg-hairline/70 px-1 py-px text-[10px] font-semibold text-fg-subtle"
                    title={`${c.unknown_leads ?? 0} leads with unknown gender not shown in the F/M bars`}
                  >
                    {(c.unknown_pct ?? 0).toFixed(0)}% unknown
                  </span>
                )}
              </span>
              <CategorySide side={c.female} value={fVal} metric={metric} width={fW} barClass="bg-pink-400" inkClass="text-pink-500" />
              <CategorySide side={c.male} value={mVal} metric={metric} width={mW} barClass="bg-blue-400" inkClass="text-blue-500" />
              <CategoryBadge c={c} metric={metric} />
            </li>
          );
        })}
      </ul>
      {lowVolume > 0 && (
        <div className="mt-2 text-[11px] text-fg-subtle">
          {lowVolume} low-volume categor{lowVolume === 1 ? 'y' : 'ies'} hidden (&lt;{MIN_LEADS} leads)
        </div>
      )}
    </div>
  );
}

function CategorySide({
  side,
  value,
  metric,
  width,
  barClass,
  inkClass,
}: {
  side: LeadDeepDiveCategorySide;
  value: number;
  metric: 'rate' | 'rpl';
  width: number;
  barClass: string;
  inkClass: string;
}) {
  const display =
    metric === 'rpl'
      ? side.cross_sold
        ? <span className="text-fg-subtle italic">cross-sold</span>
        : mdCurrencyFull(value)
      : `${(value || 0).toFixed(1)}%`;
  return (
    <span className="flex items-center gap-1.5">
      <span className="h-1.5 w-full overflow-hidden rounded-full bg-hairline/60">
        <span className={cn('block h-full rounded-full', barClass)} style={{ width: `${width.toFixed(1)}%` }} />
      </span>
      <span className={cn('shrink-0 tabular-nums', inkClass)}>{display}</span>
    </span>
  );
}

function CategoryBadge({ c, metric }: { c: LeadDeepDiveCategory; metric: 'rate' | 'rpl' }) {
  const winnerKey = metric === 'rpl' ? 'rpl_winner' : 'rate_winner';
  const gapKey = metric === 'rpl' ? 'rpl_gap_factor' : 'rate_gap_factor';
  const winner = c[winnerKey];
  const gap = c[gapKey] ?? null;

  if (metric === 'rpl' && c.female.cross_sold && c.male.cross_sold) {
    return <span className="rounded bg-warning/20 px-1.5 py-0.5 text-[10px] font-semibold text-warning">Cross-sold</span>;
  }
  if (winner === 'none' || c.no_conversions) {
    return <span className="rounded bg-hairline/60 px-1.5 py-0.5 text-[10px] font-semibold text-fg-subtle">No conversions</span>;
  }
  if (!winner || winner === 'tie') {
    return <span className="rounded bg-hairline/60 px-1.5 py-0.5 text-[10px] font-semibold text-fg-subtle">Tied</span>;
  }
  const isF = winner === 'female';
  const cls = isF ? 'bg-pink-100 text-pink-600' : 'bg-blue-100 text-blue-600';
  const text = `${isF ? 'F' : 'M'} · ${gap ? `${gap.toFixed(1)}× higher` : 'higher'}`;
  return <span className={cn('rounded px-1.5 py-0.5 text-[10px] font-semibold', cls)}>{text}</span>;
}

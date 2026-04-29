import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { cn } from '@/lib/cn';
import {
  compositeZ,
  type AggregatedUtilization,
  type PeopleRowStats,
} from '@/lib/management-dashboard/practitioners/derive';
import { Z_BANDS, ACTION_QUEUE_THRESHOLDS } from '@/lib/management-dashboard/practitioners/thresholds';
import type { AtRiskByDoctorRow, PeopleRow } from '@/lib/management-dashboard/types';
import type { NarrativeFilter } from './briefing-strip';
import { DOT_METRICS, RosterRow, resolveMetric, type DotMetric } from './roster-row';

type SortDir = 'asc' | 'desc';

export function RosterPanel({
  rows,
  stats,
  utilByResource,
  atRiskByDoctor,
  selectedId,
  filter,
  onSelect,
  onAction,
}: {
  rows: PeopleRow[];
  stats: PeopleRowStats;
  utilByResource: ReadonlyMap<number, AggregatedUtilization>;
  atRiskByDoctor: AtRiskByDoctorRow[] | null;
  selectedId: number | null;
  filter: NarrativeFilter;
  onSelect: (id: number) => void;
  onAction: (doctorId: number, kind: 'view' | 'schedule' | 'open_at_risk') => void;
}) {
  const [sortMetric, setSortMetric] = useState<DotMetric | 'composite'>('composite');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  const atRiskByDoctorMap = useMemo(() => {
    const m = new Map<number, AtRiskByDoctorRow>();
    if (atRiskByDoctor) for (const r of atRiskByDoctor) m.set(r.doctor_id, r);
    return m;
  }, [atRiskByDoctor]);

  const filteredRows = useMemo(() => {
    if (!filter) return rows;
    return rows.filter((r) => {
      const z = compositeZ(r, stats);
      if (filter === 'stars') return z >= Z_BANDS.good;
      if (filter === 'middle') return z > Z_BANDS.bad && z < Z_BANDS.good;
      if (filter === 'attention') {
        if (z <= Z_BANDS.bad) return true;
        const util = utilByResource.get(r.resource_id)?.util_pct;
        return typeof util === 'number' && util < ACTION_QUEUE_THRESHOLDS.lowUtilPct;
      }
      return true;
    });
  }, [rows, filter, stats, utilByResource]);

  const sorted = useMemo(() => {
    const copy = filteredRows.slice();
    if (sortMetric === 'composite') {
      copy.sort((a, b) => {
        const za = compositeZ(a, stats);
        const zb = compositeZ(b, stats);
        return sortDir === 'desc' ? zb - za : za - zb;
      });
    } else {
      copy.sort((a, b) => {
        const va = resolveMetric(a, sortMetric, utilByResource);
        const vb = resolveMetric(b, sortMetric, utilByResource);
        const na = typeof va === 'number' ? va : -Infinity;
        const nb = typeof vb === 'number' ? vb : -Infinity;
        return sortDir === 'desc' ? nb - na : na - nb;
      });
    }
    return copy;
  }, [filteredRows, sortMetric, sortDir, stats, utilByResource]);

  const handleSort = (metric: DotMetric | 'composite') => {
    if (metric === sortMetric) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortMetric(metric);
      setSortDir('desc');
    }
  };

  return (
    <section className="flex h-full flex-col rounded-lg border border-hairline/60 bg-elevated">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline/60 px-3 py-2">
        <div>
          <h3 className="text-[12.5px] font-semibold tracking-tight text-fg">
            Practitioner roster
          </h3>
          <p className="mt-0.5 text-[11px] text-fg-subtle">
            {filteredRows.length} of {rows.length} · sorted by{' '}
            <button
              type="button"
              onClick={() => handleSort(sortMetric)}
              className="font-medium text-fg hover:underline"
            >
              {sortMetric === 'composite'
                ? 'composite performance'
                : DOT_METRICS.find((m) => m.key === sortMetric)?.label}{' '}
              {sortDir === 'desc' ? '↓' : '↑'}
            </button>
          </p>
        </div>
        <SortHeaderRow sortMetric={sortMetric} sortDir={sortDir} onSort={handleSort} />
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {sorted.length === 0 ? (
          <div className="flex h-full items-center justify-center px-4 py-10 text-center text-[12.5px] text-fg-subtle">
            No practitioners match the active filter.
          </div>
        ) : (
          sorted.map((r) => (
            <RosterRow
              key={r.resource_id}
              row={r}
              stats={stats}
              utilByResource={utilByResource}
              atRisk={atRiskByDoctorMap.get(r.resource_id) ?? null}
              selected={selectedId === r.resource_id}
              onSelect={() => onSelect(r.resource_id)}
              onAction={(kind) => onAction(r.resource_id, kind)}
            />
          ))
        )}
      </div>
    </section>
  );
}

function SortHeaderRow({
  sortMetric,
  sortDir,
  onSort,
}: {
  sortMetric: DotMetric | 'composite';
  sortDir: SortDir;
  onSort: (metric: DotMetric | 'composite') => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-0.5">
      <SortChip
        active={sortMetric === 'composite'}
        dir={sortDir}
        label="Composite"
        onClick={() => onSort('composite')}
      />
      {DOT_METRICS.map((m) => (
        <SortChip
          key={m.key}
          active={sortMetric === m.key}
          dir={sortDir}
          label={m.shortLabel}
          title={m.label}
          onClick={() => onSort(m.key)}
        />
      ))}
    </div>
  );
}

function SortChip({
  active,
  dir,
  label,
  title,
  onClick,
}: {
  active: boolean;
  dir: SortDir;
  label: string;
  title?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title ?? label}
      className={cn(
        'inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium transition-colors',
        active
          ? 'bg-fg text-elevated'
          : 'bg-transparent text-fg-subtle hover:bg-surface hover:text-fg',
      )}
    >
      {label}
      {active ? (
        dir === 'desc' ? (
          <ArrowDown className="size-2.5" />
        ) : (
          <ArrowUp className="size-2.5" />
        )
      ) : null}
    </button>
  );
}

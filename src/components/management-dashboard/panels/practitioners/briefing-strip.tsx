import { cn } from '@/lib/cn';
import type { NarrativeCounts } from '@/lib/management-dashboard/practitioners/derive';
import type { PeopleRow } from '@/lib/management-dashboard/types';

export type NarrativeFilter = 'stars' | 'middle' | 'attention' | null;

/**
 * Narrative briefing — a single sentence summarising the cohort with
 * interactive bolded terms. Replaces the standard tile strip. Reads like a
 * one-line management briefing: who's in scope, who's a star, who needs
 * attention, who moved the most.
 *
 * The bolded segments are buttons that filter the roster below or open a
 * specific practitioner's drawer.
 */
export function BriefingStrip({
  counts,
  biggestMover,
  filter,
  onFilterChange,
  onOpenDoctor,
}: {
  counts: NarrativeCounts;
  biggestMover: { row: PeopleRow; rankDelta: number } | null;
  filter: NarrativeFilter;
  onFilterChange: (next: NarrativeFilter) => void;
  onOpenDoctor: (id: number) => void;
}) {
  if (counts.total === 0) {
    return (
      <div className="rounded-lg border border-hairline/60 bg-elevated px-4 py-3 text-[12.5px] text-fg-subtle">
        No practitioners in scope. Adjust date or branch filters.
      </div>
    );
  }

  const toggle = (next: NarrativeFilter) =>
    onFilterChange(filter === next ? null : next);

  return (
    <div className="rounded-lg border border-hairline/60 bg-elevated px-4 py-3 text-[13px] leading-relaxed text-fg">
      Across{' '}
      <Strong>{counts.total} practitioners</Strong>, you have{' '}
      <Pill active={filter === 'stars'} onClick={() => toggle('stars')} tone="good">
        {counts.stars} star{counts.stars === 1 ? '' : 's'}
      </Pill>{' '}
      delivering <Strong>{counts.topConcentrationPct}% of revenue</Strong>
      {counts.topN > 0 ? <span className="text-fg-subtle"> from the top {counts.topN}</span> : null},{' '}
      <Pill active={filter === 'middle'} onClick={() => toggle('middle')} tone="muted">
        {counts.middle} in the middle
      </Pill>
      , and{' '}
      <Pill active={filter === 'attention'} onClick={() => toggle('attention')} tone="bad">
        {counts.attention} needing attention
      </Pill>
      .
      {biggestMover ? (
        <>
          {' '}
          <button
            type="button"
            onClick={() => onOpenDoctor(biggestMover.row.resource_id)}
            className="font-semibold underline-offset-2 hover:underline"
          >
            {biggestMover.row.resource_name}
          </button>{' '}
          {biggestMover.rankDelta < 0 ? (
            <span>
              dropped <Strong>{Math.abs(biggestMover.rankDelta)}</Strong> rank
              {Math.abs(biggestMover.rankDelta) === 1 ? '' : 's'} this period.
            </span>
          ) : (
            <span>
              climbed <Strong>{biggestMover.rankDelta}</Strong> rank
              {biggestMover.rankDelta === 1 ? '' : 's'} this period.
            </span>
          )}
        </>
      ) : null}
    </div>
  );
}

function Strong({ children }: { children: React.ReactNode }) {
  return <span className="font-semibold tabular-nums text-fg">{children}</span>;
}

function Pill({
  children,
  onClick,
  active,
  tone,
}: {
  children: React.ReactNode;
  onClick: () => void;
  active: boolean;
  tone: 'good' | 'bad' | 'muted';
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'rounded-full px-2 py-0.5 font-semibold tabular-nums transition-colors',
        'ring-1 ring-inset',
        active && tone === 'good' && 'bg-emerald-50 text-emerald-800 ring-emerald-200',
        active && tone === 'bad' && 'bg-rose-50 text-rose-800 ring-rose-200',
        active && tone === 'muted' && 'bg-slate-100 text-slate-800 ring-slate-200',
        !active && 'bg-transparent text-fg ring-transparent hover:ring-hairline',
      )}
      aria-pressed={active}
    >
      {children}
    </button>
  );
}

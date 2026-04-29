import { useEffect, useMemo, useState } from 'react';
import { useQueries, useQuery, keepPreviousData } from '@tanstack/react-query';
import { mdApi } from '@/lib/management-dashboard/api';
import { useManagementFilters } from '@/lib/management-dashboard/filter-context';
import {
  actionQueueRules,
  aggregateUtilizationByResource,
  computePeopleStats,
  narrativeCounts,
  type AggregatedUtilization,
} from '@/lib/management-dashboard/practitioners/derive';
import type {
  AtRiskByDoctorRow,
  PeopleRow,
} from '@/lib/management-dashboard/types';
import { Skeleton } from '@/components/ui/skeleton';

import { BriefingStrip, type NarrativeFilter } from '../panels/practitioners/briefing-strip';
import { HeatStrip } from '../panels/practitioners/heat-strip';
import { InboxPanel } from '../panels/practitioners/inbox-panel';
import { RosterPanel } from '../panels/practitioners/roster-panel';
import { WorkloadBalanceStrip } from '../panels/practitioners/workload-balance-strip';
import { RetentionLeakScatter } from '../panels/practitioners/retention-leak-scatter';
import { ConcentrationFooter } from '../panels/practitioners/concentration-footer';
import { PractitionerDrawer } from '../panels/practitioners/practitioner-drawer';

/**
 * Practitioners section — management decision-support page.
 *
 * Layout (top → bottom):
 *   1. Briefing strip (narrative paragraph, interactive bolded terms)
 *   2. Heat strip (revenue concentration as horizontal bars)
 *   3. Inbox (left third) + Roster (right two-thirds)
 *   4. Workload balance strip
 *   5. Retention vs leak scatter
 *   6. Concentration footer (top-3 / 5 / 10 cumulative share)
 *   7. Drawer (right pane on row/bar/point click)
 *
 * Spine: nationwide-aggregated `mdApi.people()` (one row per practitioner
 * across all branches). Utilisation is fetched separately and aggregated
 * by resource_id client-side. At-risk-by-doctor and previous-period
 * people queries enrich the inbox + roster.
 */
export function PractitionersSection() {
  const { committed } = useManagementFilters();
  const [narrativeFilter, setNarrativeFilter] = useState<NarrativeFilter>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Reset filter & selection when scope changes meaningfully.
  useEffect(() => {
    setNarrativeFilter(null);
  }, [committed.from, committed.to, committed.branches?.join(',')]);

  const previousRange = useMemo(
    () => previousPeriod(committed.from, committed.to),
    [committed.from, committed.to],
  );

  const queries = useQueries({
    queries: [
      {
        queryKey: ['md', 'practitioners', 'people', committed],
        queryFn: () => mdApi.people(committed, 'doctor'),
        placeholderData: keepPreviousData,
        staleTime: 60_000,
      },
      {
        queryKey: ['md', 'practitioners', 'people-prev', previousRange, committed.branches],
        queryFn: () =>
          mdApi.people(
            { from: previousRange.from, to: previousRange.to, branches: committed.branches },
            'doctor',
          ),
        placeholderData: keepPreviousData,
        staleTime: 60_000,
      },
      {
        queryKey: ['md', 'practitioners', 'utilization', committed],
        queryFn: () => mdApi.utilization(committed),
        placeholderData: keepPreviousData,
        staleTime: 60_000,
      },
    ],
  });

  const [peopleQ, peoplePrevQ, utilQ] = queries;

  const atRiskQ = useQuery({
    queryKey: ['md', 'practitioners', 'at-risk-by-doctor', committed.branches],
    queryFn: () => mdApi.atRiskByDoctor(committed.branches ?? []),
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
    // Stage 3 backend addition — endpoint may 404 in early stages; tolerate.
    retry: false,
  });

  const rows: PeopleRow[] = peopleQ.data?.rows ?? [];
  const previousRows: PeopleRow[] | null = peoplePrevQ.data?.rows ?? null;
  const utilRows = utilQ.data?.rows ?? [];
  const atRiskRows: AtRiskByDoctorRow[] | null = atRiskQ.data?.rows ?? null;

  const utilByResource = useMemo<Map<number, AggregatedUtilization>>(
    () => aggregateUtilizationByResource(utilRows),
    [utilRows],
  );

  const stats = useMemo(
    () => computePeopleStats(rows, utilByResource),
    [rows, utilByResource],
  );

  const counts = useMemo(
    () => narrativeCounts(rows, stats, utilByResource),
    [rows, stats, utilByResource],
  );

  const biggestMover = useMemo(() => {
    if (!previousRows || previousRows.length === 0 || rows.length === 0) return null;
    const rankCurrent = new Map<number, number>();
    rows
      .slice()
      .sort((a, b) => b.revenue - a.revenue)
      .forEach((r, i) => rankCurrent.set(r.resource_id, i + 1));
    const rankPrev = new Map<number, number>();
    previousRows
      .slice()
      .sort((a, b) => b.revenue - a.revenue)
      .forEach((r, i) => rankPrev.set(r.resource_id, i + 1));
    let best: { row: PeopleRow; rankDelta: number } | null = null;
    for (const r of rows) {
      const cur = rankCurrent.get(r.resource_id);
      const prev = rankPrev.get(r.resource_id);
      if (cur === undefined || prev === undefined) continue;
      const delta = prev - cur; // positive = climbed; negative = dropped
      if (best === null || Math.abs(delta) > Math.abs(best.rankDelta)) {
        best = { row: r, rankDelta: delta };
      }
    }
    return best && Math.abs(best.rankDelta) >= 2 ? best : null;
  }, [rows, previousRows]);

  const actionItems = useMemo(
    () =>
      actionQueueRules({
        current: rows,
        previous: previousRows,
        utilByResource,
        atRiskByDoctor: atRiskRows,
      }),
    [rows, previousRows, utilByResource, atRiskRows],
  );

  const utilAggregatedRows: AggregatedUtilization[] = useMemo(
    () => Array.from(utilByResource.values()),
    [utilByResource],
  );

  const atRiskByDoctorMap = useMemo(() => {
    const m = new Map<number, AtRiskByDoctorRow>();
    if (atRiskRows) for (const r of atRiskRows) m.set(r.doctor_id, r);
    return m;
  }, [atRiskRows]);

  const selectedRow = selectedId
    ? rows.find((r) => r.resource_id === selectedId) ?? null
    : null;

  const openDrawer = (id: number) => {
    setSelectedId(id);
    setDrawerOpen(true);
  };

  const closeDrawer = (open: boolean) => {
    setDrawerOpen(open);
    if (!open) {
      // Keep selectedId so heat-strip / scatter highlight persists; clear if user
      // selects something different next time.
    }
  };

  // Each panel is responsible for its own empty/loading state. The
  // orchestrator only blocks the *first* paint with a single banner, then
  // panels light up progressively as queries settle. People is the spine,
  // so it gates the briefing/heat/inbox/roster; everything else is best-
  // effort. This stops the whole page from sitting on skeletons for the
  // 30s cold-cache fill.
  const peopleLoading = peopleQ.isLoading && rows.length === 0;

  return (
    <div className="space-y-3">
      {peopleQ.isError ? (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-[12.5px] text-rose-800">
          Failed to load practitioners. {(peopleQ.error as Error)?.message ?? 'Unknown error.'} —
          check that you're authenticated and the backend is running at <code>cutera-upgradation.test</code>.
        </div>
      ) : null}

      {peopleLoading && !peopleQ.isError ? (
        <div className="rounded-lg border border-hairline/60 bg-elevated px-4 py-3 text-[12.5px]">
          <div className="flex items-center gap-2 text-fg-subtle">
            <span className="size-1.5 animate-pulse rounded-full bg-teal-400/70" />
            Computing practitioner cohort… first load is slow (~30s) while the
            backend warms its caches.
          </div>
          {/* Diagnostic strip — shows real query states. If you see all four
              "fetching" for >40s the request itself is hung; if any flips to
              "error" check the message; "success" means the panel just hasn't
              re-rendered yet (try clicking somewhere). */}
          <div className="mt-2 flex flex-wrap gap-2 text-[11px] font-mono text-fg-subtle/80">
            <QueryStatePill label="people" status={peopleQ.status} fetching={peopleQ.isFetching} count={rows.length} />
            <QueryStatePill label="people-prev" status={peoplePrevQ.status} fetching={peoplePrevQ.isFetching} count={previousRows?.length ?? 0} />
            <QueryStatePill label="utilization" status={utilQ.status} fetching={utilQ.isFetching} count={utilRows.length} />
            <QueryStatePill label="at-risk-by-doctor" status={atRiskQ.status} fetching={atRiskQ.isFetching} count={atRiskRows?.length ?? 0} />
          </div>
        </div>
      ) : null}

      {/* 1. Briefing strip */}
      {peopleLoading ? (
        <Skeleton className="h-16 w-full rounded-lg" />
      ) : (
        <BriefingStrip
          counts={{ ...counts, biggestMover: biggestMover ? { name: biggestMover.row.resource_name, rankDelta: biggestMover.rankDelta } : null }}
          biggestMover={biggestMover}
          filter={narrativeFilter}
          onFilterChange={setNarrativeFilter}
          onOpenDoctor={openDrawer}
        />
      )}

      {/* 2. Heat strip */}
      {peopleLoading ? (
        <Skeleton className="h-24 w-full rounded-lg" />
      ) : (
        <HeatStrip
          rows={rows}
          stats={stats}
          selectedId={selectedId}
          onSelect={openDrawer}
        />
      )}

      {/* 3. Inbox + Roster */}
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <div className="min-h-[480px]">
          {peopleLoading ? (
            <Skeleton className="h-full w-full rounded-lg" />
          ) : (
            <InboxPanel
              items={actionItems}
              onOpenDoctor={openDrawer}
              onAction={(item, kind) => {
                if (kind === 'view') openDrawer(item.doctor_id);
                else if (kind === 'open_at_risk') openDrawer(item.doctor_id);
                else if (kind === 'schedule' || kind === 'reassign') {
                  openDrawer(item.doctor_id);
                }
              }}
            />
          )}
        </div>
        <div className="min-h-[480px]">
          {peopleLoading ? (
            <Skeleton className="h-full w-full rounded-lg" />
          ) : (
            <RosterPanel
              rows={rows}
              stats={stats}
              utilByResource={utilByResource}
              atRiskByDoctor={atRiskRows}
              selectedId={selectedId}
              filter={narrativeFilter}
              onSelect={openDrawer}
              onAction={(doctorId, kind) => {
                if (kind === 'view' || kind === 'open_at_risk' || kind === 'schedule') {
                  openDrawer(doctorId);
                }
              }}
            />
          )}
        </div>
      </div>

      {/* 4. Workload balance — independent of people query */}
      {utilQ.isLoading && utilAggregatedRows.length === 0 ? (
        <Skeleton className="h-32 w-full rounded-lg" />
      ) : (
        <WorkloadBalanceStrip
          rows={utilAggregatedRows}
          selectedId={selectedId}
          onSelect={openDrawer}
        />
      )}

      {/* 5. Retention vs leak scatter */}
      {peopleLoading ? (
        <Skeleton className="h-64 w-full rounded-lg" />
      ) : (
        <RetentionLeakScatter
          rows={rows}
          selectedId={selectedId}
          onSelect={openDrawer}
        />
      )}

      {/* 6. Concentration footer */}
      {peopleLoading ? null : <ConcentrationFooter rows={rows} />}

      {/* 7. Drill drawer */}
      <PractitionerDrawer
        open={drawerOpen}
        onOpenChange={closeDrawer}
        row={selectedRow}
        stats={stats}
        utilByResource={utilByResource}
        atRisk={selectedId !== null ? atRiskByDoctorMap.get(selectedId) ?? null : null}
        onAction={(kind) => {
          // Stub for now — wires to external systems later. Kind is ignored.
          void kind;
        }}
      />
    </div>
  );
}

function QueryStatePill({
  label,
  status,
  fetching,
  count,
}: {
  label: string;
  status: 'pending' | 'error' | 'success';
  fetching: boolean;
  count: number;
}) {
  const tone =
    status === 'error'
      ? 'bg-rose-50 text-rose-800 ring-rose-200'
      : status === 'success'
        ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
        : 'bg-amber-50 text-amber-800 ring-amber-200';
  const display =
    status === 'success'
      ? `${label}: ok (${count})`
      : status === 'error'
        ? `${label}: error`
        : fetching
          ? `${label}: fetching…`
          : `${label}: idle`;
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 ring-1 ring-inset ${tone}`}>
      {display}
    </span>
  );
}

/** Compute the same-length previous calendar window for a given range. */
function previousPeriod(from: string, to: string): { from: string; to: string } {
  const f = new Date(from);
  const t = new Date(to);
  const days = Math.floor((t.getTime() - f.getTime()) / 86_400_000) + 1;
  const prevTo = new Date(f.getTime() - 86_400_000);
  const prevFrom = new Date(prevTo.getTime() - (days - 1) * 86_400_000);
  return { from: iso(prevFrom), to: iso(prevTo) };
}

function iso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

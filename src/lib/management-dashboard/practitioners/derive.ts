import type {
  AtRiskByDoctorRow,
  PeopleRow,
  UtilizationRow,
} from '../types';
import {
  ACTION_QUEUE_THRESHOLDS,
  Z_BANDS,
  type ActionKind,
  type ActionSeverity,
} from './thresholds';

/** Aggregated utilization per practitioner (summed across branches). */
export type AggregatedUtilization = {
  resource_id: number;
  resource_name: string;
  available_minutes: number;
  busy_minutes: number;
  cancelled_minutes: number;
  consult_minutes: number;
  treatment_minutes: number;
  util_pct: number | null;
};

/** A row in the Action Queue inbox. */
export type ActionQueueItem = {
  id: string;
  doctor_id: number;
  doctor_name: string;
  severity: ActionSeverity;
  kind: ActionKind;
  /** Short human label, e.g. "Feedback dropped 0.7 pts". */
  detail: string;
  /** Sortable magnitude for stable severity ordering. */
  magnitude: number;
};

/** Standard z-score helper. Returns 0 when σ is zero (no variance). */
export function zScore(value: number, mean: number, stddev: number): number {
  if (!Number.isFinite(value) || stddev === 0 || !Number.isFinite(stddev)) {
    return 0;
  }
  return (value - mean) / stddev;
}

/** Mean + population stddev for a numeric series. NaN/Infinity values dropped. */
export function meanAndStddev(values: ReadonlyArray<number | null | undefined>): {
  mean: number;
  stddev: number;
  n: number;
} {
  const xs = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (xs.length === 0) return { mean: 0, stddev: 0, n: 0 };
  const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
  const variance = xs.reduce((s, x) => s + (x - mean) ** 2, 0) / xs.length;
  return { mean, stddev: Math.sqrt(variance), n: xs.length };
}

/** Median + Q1/Q3 for box-plot / quartile classification. */
export function medianAndQuartiles(values: ReadonlyArray<number | null | undefined>): {
  q1: number;
  median: number;
  q3: number;
  n: number;
} {
  const xs = values
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
    .slice()
    .sort((a, b) => a - b);
  if (xs.length === 0) return { q1: 0, median: 0, q3: 0, n: 0 };
  const pick = (p: number): number => {
    const idx = (xs.length - 1) * p;
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    if (lo === hi) return xs[lo]!;
    return xs[lo]! + (xs[hi]! - xs[lo]!) * (idx - lo);
  };
  return { q1: pick(0.25), median: pick(0.5), q3: pick(0.75), n: xs.length };
}

/** Composite z-score over the metrics that drive the heat strip + sort.
 *  Equal-weighted mean of available metric z-scores; missing fields skipped
 *  (a doctor with no feedback history doesn't get penalised on that axis). */
export function compositeZ(
  row: PeopleRow,
  stats: PeopleRowStats,
): number {
  const parts: number[] = [];
  parts.push(zScore(row.revenue, stats.revenue.mean, stats.revenue.stddev));
  if (row.conversion_rate !== null) {
    parts.push(zScore(row.conversion_rate, stats.conversion_rate.mean, stats.conversion_rate.stddev));
  }
  if (row.feedback_score !== null) {
    parts.push(zScore(row.feedback_score, stats.feedback_score.mean, stats.feedback_score.stddev));
  }
  parts.push(zScore(row.upsell_revenue, stats.upsell_revenue.mean, stats.upsell_revenue.stddev));
  if (row.return_rate !== null) {
    parts.push(zScore(row.return_rate, stats.return_rate.mean, stats.return_rate.stddev));
  }
  if (parts.length === 0) return 0;
  return parts.reduce((s, x) => s + x, 0) / parts.length;
}

/** Pre-computed mean+stddev for every numeric `PeopleRow` field. Computed
 *  once per cohort, then read by every component that needs z-scores. */
export type PeopleRowStats = {
  revenue: ReturnType<typeof meanAndStddev>;
  conversion_rate: ReturnType<typeof meanAndStddev>;
  avg_client_value: ReturnType<typeof meanAndStddev>;
  upsell_revenue: ReturnType<typeof meanAndStddev>;
  feedback_score: ReturnType<typeof meanAndStddev>;
  return_rate: ReturnType<typeof meanAndStddev>;
  return_rate_any_doctor: ReturnType<typeof meanAndStddev>;
  patients_seen: ReturnType<typeof meanAndStddev>;
  utilization_pct: ReturnType<typeof meanAndStddev>;
};

export function computePeopleStats(
  rows: ReadonlyArray<PeopleRow>,
  utilByResource: ReadonlyMap<number, AggregatedUtilization>,
): PeopleRowStats {
  return {
    revenue: meanAndStddev(rows.map((r) => r.revenue)),
    conversion_rate: meanAndStddev(rows.map((r) => r.conversion_rate)),
    avg_client_value: meanAndStddev(rows.map((r) => r.avg_client_value)),
    upsell_revenue: meanAndStddev(rows.map((r) => r.upsell_revenue)),
    feedback_score: meanAndStddev(rows.map((r) => r.feedback_score)),
    return_rate: meanAndStddev(rows.map((r) => r.return_rate)),
    return_rate_any_doctor: meanAndStddev(rows.map((r) => r.return_rate_any_doctor ?? null)),
    patients_seen: meanAndStddev(rows.map((r) => r.patients_seen)),
    utilization_pct: meanAndStddev(
      rows.map((r) => utilByResource.get(r.resource_id)?.util_pct ?? null),
    ),
  };
}

/** Map a z-score to a Tailwind class suffix: 'good' | 'bad' | 'muted'. */
export function zBand(z: number): 'good' | 'bad' | 'muted' {
  if (z >= Z_BANDS.good) return 'good';
  if (z <= Z_BANDS.bad) return 'bad';
  return 'muted';
}

/** Aggregate per-(resource, branch) utilization rows into a single row per
 *  practitioner — sums minute counts, recomputes util %. */
export function aggregateUtilizationByResource(
  rows: ReadonlyArray<UtilizationRow>,
): Map<number, AggregatedUtilization> {
  const out = new Map<number, AggregatedUtilization>();
  for (const r of rows) {
    const prev = out.get(r.resource_id);
    if (prev) {
      prev.available_minutes += r.available_minutes;
      prev.busy_minutes += r.busy_minutes;
      prev.cancelled_minutes += r.cancelled_minutes;
      prev.consult_minutes += r.mix?.consult_minutes ?? 0;
      prev.treatment_minutes += r.mix?.treatment_minutes ?? 0;
    } else {
      out.set(r.resource_id, {
        resource_id: r.resource_id,
        resource_name: r.resource_name,
        available_minutes: r.available_minutes,
        busy_minutes: r.busy_minutes,
        cancelled_minutes: r.cancelled_minutes,
        consult_minutes: r.mix?.consult_minutes ?? 0,
        treatment_minutes: r.mix?.treatment_minutes ?? 0,
        util_pct: null,
      });
    }
  }
  for (const a of out.values()) {
    a.util_pct = a.available_minutes > 0
      ? Math.round((a.busy_minutes / a.available_minutes) * 1000) / 10
      : null;
  }
  return out;
}

/** Counts that drive the briefing-strip narrative paragraph. */
export type NarrativeCounts = {
  total: number;
  stars: number;
  middle: number;
  attention: number;
  topConcentrationPct: number;
  topN: number;
  biggestMover: { name: string; rankDelta: number } | null;
};

export function narrativeCounts(
  rows: ReadonlyArray<PeopleRow>,
  stats: PeopleRowStats,
  utilByResource: ReadonlyMap<number, AggregatedUtilization>,
): NarrativeCounts {
  const composites = rows.map((r) => ({ row: r, z: compositeZ(r, stats) }));
  const stars = composites.filter((c) => c.z >= Z_BANDS.good).length;
  const attention = composites.filter((c) => {
    if (c.z <= Z_BANDS.bad) return true;
    const util = utilByResource.get(c.row.resource_id)?.util_pct;
    if (util !== null && util !== undefined && util < ACTION_QUEUE_THRESHOLDS.lowUtilPct) return true;
    return false;
  }).length;
  const middle = Math.max(0, rows.length - stars - attention);

  const topN = Math.min(3, rows.length);
  const totalRev = rows.reduce((s, r) => s + r.revenue, 0);
  const topRev = rows
    .slice()
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, topN)
    .reduce((s, r) => s + r.revenue, 0);
  const topConcentrationPct = totalRev > 0 ? Math.round((topRev / totalRev) * 100) : 0;

  return {
    total: rows.length,
    stars,
    middle,
    attention,
    topConcentrationPct,
    topN,
    biggestMover: null,
  };
}

/** Derive the Action Queue from the available signals. Each signal is
 *  evaluated independently — a single doctor can produce multiple alerts. */
export function actionQueueRules(args: {
  current: ReadonlyArray<PeopleRow>;
  previous: ReadonlyArray<PeopleRow> | null;
  utilByResource: ReadonlyMap<number, AggregatedUtilization>;
  atRiskByDoctor: ReadonlyArray<AtRiskByDoctorRow> | null;
}): ActionQueueItem[] {
  const { current, previous, utilByResource, atRiskByDoctor } = args;
  const items: ActionQueueItem[] = [];
  const T = ACTION_QUEUE_THRESHOLDS;

  const previousById = new Map<number, PeopleRow>();
  if (previous) {
    for (const r of previous) previousById.set(r.resource_id, r);
  }

  for (const r of current) {
    if (previous && r.feedback_score !== null) {
      const prior = previousById.get(r.resource_id);
      if (prior?.feedback_score !== null && prior?.feedback_score !== undefined) {
        const drop = prior.feedback_score - r.feedback_score;
        if (drop >= T.feedbackDropPts) {
          items.push({
            id: `fd:${r.resource_id}`,
            doctor_id: r.resource_id,
            doctor_name: r.resource_name,
            severity: drop >= T.feedbackDropCriticalPts ? 'critical' : 'warning',
            kind: 'feedback_drop',
            detail: `Feedback dropped ${drop.toFixed(1)} pts (${prior.feedback_score.toFixed(1)} → ${r.feedback_score.toFixed(1)})`,
            magnitude: drop,
          });
        }
      }
    }

    const util = utilByResource.get(r.resource_id)?.util_pct;
    if (util !== null && util !== undefined && util < T.lowUtilPct) {
      items.push({
        id: `lu:${r.resource_id}`,
        doctor_id: r.resource_id,
        doctor_name: r.resource_name,
        severity: util < T.lowUtilCriticalPct ? 'critical' : 'warning',
        kind: 'low_util',
        detail: `Utilisation ${util.toFixed(0)}% — capacity sitting idle`,
        magnitude: T.lowUtilPct - util,
      });
    }

    if (
      r.trend_slope_pct !== undefined &&
      r.trend_slope_pct !== null &&
      r.trend_slope_pct <= T.trendSlopePctMin
    ) {
      items.push({
        id: `td:${r.resource_id}`,
        doctor_id: r.resource_id,
        doctor_name: r.resource_name,
        severity: r.trend_slope_pct <= T.trendSlopePctCritical ? 'critical' : 'warning',
        kind: 'trend_down',
        detail: `Revenue trend ${r.trend_slope_pct.toFixed(1)}%/mo — declining`,
        magnitude: -r.trend_slope_pct,
      });
    }
  }

  if (atRiskByDoctor) {
    for (const a of atRiskByDoctor) {
      if (a.at_risk_count >= T.atRiskCountMin) {
        items.push({
          id: `ar:${a.doctor_id}`,
          doctor_id: a.doctor_id,
          doctor_name: a.doctor_name,
          severity: a.at_risk_count >= T.atRiskCountCritical ? 'critical' : 'warning',
          kind: 'at_risk_count',
          detail: `${a.at_risk_count} at-risk patients · PKR ${formatCompact(a.recoverable_value)} recoverable`,
          magnitude: a.at_risk_count,
        });
      }
    }
  }

  const severityRank: Record<ActionSeverity, number> = { critical: 0, warning: 1, info: 2 };
  items.sort((a, b) => {
    const sev = severityRank[a.severity] - severityRank[b.severity];
    if (sev !== 0) return sev;
    return b.magnitude - a.magnitude;
  });

  return items;
}

function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`;
  return Math.round(n).toString();
}

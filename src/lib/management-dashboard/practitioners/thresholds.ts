/**
 * Tunable thresholds for the Practitioner-tab Action Queue and z-score colour
 * banding. Lifted out of the panels so product/leadership can tune the alert
 * sensitivity without touching component code.
 */

export const ACTION_QUEUE_THRESHOLDS = {
  /** Minimum drop in feedback (points) vs prior period to flag. */
  feedbackDropPts: 0.5,
  /** Critical-severity feedback drop. */
  feedbackDropCriticalPts: 1.0,
  /** Utilization below this fires the "low utilisation" alert. */
  lowUtilPct: 50,
  /** Utilization below this escalates to critical. */
  lowUtilCriticalPct: 35,
  /** Minimum at-risk patient count to flag a doctor. */
  atRiskCountMin: 5,
  /** At-risk count escalating to critical. */
  atRiskCountCritical: 10,
  /** Trend slope (% per month) at or below this fires the trend-down alert. */
  trendSlopePctMin: -3,
  /** Trend slope escalating to critical. */
  trendSlopePctCritical: -5,
} as const;

/**
 * Z-score bands controlling colour wash on numeric cells. Anything inside
 * the band is rendered muted (no colour) — colour is "earned" by being
 * meaningfully above or below the cohort.
 */
export const Z_BANDS = {
  /** z >= this → green wash. */
  good: 0.5,
  /** z <= this → red wash. */
  bad: -0.5,
} as const;

export type ActionSeverity = 'critical' | 'warning' | 'info';

export type ActionKind =
  | 'feedback_drop'
  | 'low_util'
  | 'at_risk_count'
  | 'trend_down';

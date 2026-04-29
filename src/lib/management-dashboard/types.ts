/**
 * Management Dashboard API payload types. Shapes come from
 * app/Services/ManagementDashboard/ManagementDashboardService.
 */

export type StatsBlock = {
  sales: number | null;
  revenue: number | null;
  consultations_arrived: number | null;
  consultations_total: number | null;
  treatments_arrived: number | null;
  treatments_total: number | null;
  /**
   * Prior-period deltas (same window shifted one calendar month back).
   * `null` for any metric where the baseline was zero — division can't
   * yield a meaningful percentage there. Feeds the KPI tile delta chips.
   */
  deltas?: {
    sales_pct: number | null;
    revenue_pct: number | null;
    consultations_arrived_pct: number | null;
    treatments_arrived_pct: number | null;
  };
};

export type CentreSalesRow = {
  branch_id: number;
  branch_name: string;
  sales: number;
};

export type CentreSales = {
  rows: CentreSalesRow[];
  total: number;
};

export type SalesDeltaBlock = {
  current: number;
  previous: number;
  delta_pct: number | null;
  from: string;
  to: string;
} | null;

export type SalesDeltas = {
  current: number;
  mom: SalesDeltaBlock;
  yoy: SalesDeltaBlock;
};

export type OverviewResponse = {
  stats: StatsBlock;
  centre_sales: CentreSales;
  sales_deltas: SalesDeltas;
};

export type BranchRow = {
  branch_id: number;
  branch_name: string;
  net_revenue: number;
  conversion_rate: number | null;
  avg_value: number | null;
};

export type BranchFeedbackRow = {
  branch_id: number;
  branch_name: string;
  avg_rating: number;
  total_feedback: number;
  treatment_count: number;
  coverage_pct: number | null;
};

export type BranchFeedbackResponse = {
  rows: BranchFeedbackRow[];
  coverage: {
    total_treatments: number;
    total_treatment_feedback: number;
    percentage: number | null;
  };
};

export type DoctorFeedbackRow = {
  doctor_id: number;
  doctor_name: string;
  avg_rating: number;
  total_feedback: number;
  treatment_count: number;
  coverage_pct: number | null;
};

export type BranchDoctorFeedbackResponse = {
  branch_id: number;
  branch_name: string | null;
  rows: DoctorFeedbackRow[];
  coverage: {
    total_treatments: number;
    total_treatment_feedback: number;
    percentage: number | null;
  };
};

/**
 * Per-doctor breakdown at a single branch — powers the hover card on
 * the Sales by Centre list. Mirrors the same three metrics the parent
 * pill toggle uses so the card emphasises whichever lens is active.
 *
 * `conversion_rate` is converted/arrived for consultations.
 * `total_sales` = cash ledger in range on any package originated by this
 * doctor's consult at the branch.
 * `conversion_sales` = same ledger, restricted to consults converted
 * inside the window (matches the "Conversion Report" concept).
 * `avg_value` = conversion_sales / converted consults.
 */
export type BranchDoctorPerformanceRow = {
  doctor_id: number;
  doctor_name: string;
  appts_total: number;
  appts_arrived: number;
  appts_converted: number;
  conversion_rate: number | null;
  total_sales: number;
  conversion_sales: number;
  avg_value: number | null;
};

export type BranchDoctorPerformanceResponse = {
  branch_id: number;
  branch_name: string | null;
  rows: BranchDoctorPerformanceRow[];
  totals: {
    appts_total: number;
    appts_arrived: number;
    appts_converted: number;
    conversion_rate: number | null;
    total_sales: number;
    conversion_sales: number;
    avg_value: number | null;
  };
};

export type DoctorRetentionRow = {
  doctor_id: number;
  doctor_name: string;
  cohort_count: number;
  /** Branch retention — patient returned to the same branch (any doctor). */
  returned_count: number;
  retention_rate: number | null;
  /** Same-doctor retention — patient returned and was seen by this doctor again. */
  same_doctor_returned_count: number;
  same_doctor_retention_rate: number | null;
};

export type BranchDoctorRetentionResponse = {
  branch_id: number;
  branch_name: string | null;
  rows: DoctorRetentionRow[];
  totals: {
    cohort_count: number;
    returned_count: number;
    retention_rate: number | null;
  };
};

export type ArrivalRateRow = {
  id: number;
  name: string;
  total: number;
  arrived: number;
  walkin: number;
  arrival_rate: number | null;
};

export type ArrivalRateResponse = {
  rows: ArrivalRateRow[];
  totals: {
    total: number;
    arrived: number;
    walkin: number;
    arrival_rate: number | null;
  };
};

export type NewReturningRow = {
  branch_id: number;
  branch_name: string;
  new_patients: number;
  returning_patients: number;
  new_pct: number;
  returning_pct: number;
  new_revenue: number;
  new_revenue_pct: number;
  retention_rate: number | null;
  retained_from_prior: number;
  prior_active: number;
  follow_up_rate: number | null;
  follow_up_returned: number;
  follow_up_treated: number;
  health: 'green' | 'amber' | 'red' | null;
};

export type ServiceCategoryTrendResponse = {
  months: string[]; // e.g. "2026-01"
  categories: { id: string | number; name: string }[];
  series: Record<string, number[]>;
  other_members: { id?: string | number; name: string; total: number }[];
};

export type AvgSeriesPoint = { month: string; atv?: number; acv?: number };
export type AvgValueResponse = {
  series: AvgSeriesPoint[];
  latest: { atv?: number; acv?: number } | null;
  prior3_delta_pct: number | null;
};

export type GenderRevenueResponse = {
  female: { revenue: number; share: number; avg_per_patient: number };
  male: { revenue: number; share: number; avg_per_patient: number };
  unknown: { revenue: number; share: number; avg_per_patient: number };
  total: { revenue: number };
};

export type ServiceInterestRow = {
  service_id: number | string;
  service_name: string;
  female: number;
  male: number;
  unknown: number;
  total: number;
};

export type LeadGenderFunnelStage = {
  male: number;
  female: number;
  unknown: number;
  total: number;
};

export type LeadDeepDiveCategorySide = {
  leads: number;
  conv: number;
  conversions: number;
  rate: number;
  rev_per_lead: number;
  cross_sold?: boolean;
};

export type LeadDeepDiveCategory = {
  service_id: number | string;
  service_name: string;
  female: LeadDeepDiveCategorySide;
  male: LeadDeepDiveCategorySide;
  unknown_leads?: number;
  unknown_pct?: number;
  low_confidence?: boolean;
  no_conversions?: boolean;
  rate_winner?: 'female' | 'male' | 'tie' | 'none';
  rate_gap_factor?: number | null;
  rpl_winner?: 'female' | 'male' | 'tie' | 'none';
  rpl_gap_factor?: number | null;
};

export type LeadDeepDiveEconomicsSide = {
  leads: number;
  conversions: number;
  revenue: number;
  rev_per_lead: number;
  rev_per_conv: number;
  delta?: { rev_per_lead_pct: number | null } | null;
};

export type LeadDeepDiveResponse = {
  generated: LeadGenderFunnelStage;
  booked: LeadGenderFunnelStage;
  arrived: LeadGenderFunnelStage;
  converted: LeadGenderFunnelStage;
  trend?: { series: { week_start: string; f_rate: number; m_rate: number }[] } | null;
  sources?: {
    source_id: number | string;
    source_name: string;
    total: number;
    female: { gen: number; conv: number; rate: number };
    male: { gen: number; conv: number; rate: number };
  }[];
  economics?: {
    female: LeadDeepDiveEconomicsSide;
    male: LeadDeepDiveEconomicsSide;
    by_category: LeadDeepDiveCategory[];
    maturity_days?: number;
  } | null;
  rescue?: {
    stuck_total: number;
    potential_total: number;
    rescue_rate_pct: number;
    female: {
      potential: number;
      stuck_booked: number;
      stuck_arrived: number;
      rev_per_conv: number;
    };
    male: {
      potential: number;
      stuck_booked: number;
      stuck_arrived: number;
      rev_per_conv: number;
    };
  } | null;
};

/**
 * Activity types curated for the dashboard feed by ActivityPulseMetric
 * (see app/Services/Dashboard/Metrics/ActivityPulseMetric.php). Kept in
 * lockstep with the backend's NOTABLE_TYPES constant so every row that
 * reaches the frontend has a known icon. Unknown types render with a
 * neutral fallback.
 */
export type ActivityType =
  | 'payment_received'
  | 'refund_made'
  | 'feedback_added'
  | 'membership_assigned'
  | 'membership_renewed'
  | 'membership_cancelled'
  | 'appointment_cancelled'
  | 'package_created'
  | 'voucher_refunded'
  | 'invoice_cancelled';

/** Severity values produced by ActivityPulseMetric::severityFor(). */
export type ActivitySeverity = 'positive' | 'info' | 'warning' | 'negative' | 'neutral';

export type TodayActivityRow = {
  id: number;
  activity_type?: ActivityType | string;
  severity?: ActivitySeverity | string;
  description?: string;
  /** Pre-rendered by ActivityLogRenderer::renderCompact — render with dangerouslySetInnerHTML. */
  description_html?: string;
  time?: string;
  time_for_humans?: string;
  /** Pre-extracted by the backend; render as a currency chip in the row. */
  amount?: number | null;
  patient?: string;
  service?: string;
  branch_id?: number | null;
  /* Optional structured enrichment — used by dev stubs and any future
     producer that wants the cleaner two-line format. Real rows from
     ActivityPulseMetric don't populate these; the description_html
     fallback path handles them. */
  title?: string;
  subtitle?: string;
  href?: string;
};

export type TodayActivitiesResponse = {
  rows: TodayActivityRow[];
  has_more: boolean;
  next_cursor: string | null;
};

export type CohortCell = {
  size: number;
  retention: Record<string, number | null>;
};

export type PatientsResponse = {
  retention: {
    months: string[];
    windows: number[];
    cohorts: Record<string, CohortCell>;
  };
  concentration: {
    top_20_pct_share: number;
    top_10_pct_share: number;
    total_patients: number;
    total_revenue: number;
    lorenz: { x: number; y: number }[];
  };
};

export type PeopleRow = {
  resource_id: number;
  resource_type: string;
  resource_name: string;
  revenue: number;
  conversion_rate: number | null;
  feedback_score: number | null;
  /** Already returned by the backend `ResourceLeaderboardMetric` — surfaced
   *  here so the practitioner page can render avg client value, upsell, and
   *  same-doctor return rate without extra round-trips. */
  avg_client_value: number;
  upsell_revenue: number;
  /** Same-doctor return rate (45-day window). Existing semantic — measures
   *  loyalty: did this doctor's treated patients come back to *this same
   *  doctor* in 45 days? */
  return_rate: number | null;
  patients_seen: number;
  /** NEW (Stage 1). Six monthly revenue points, oldest→newest. Empty until
   *  backend ships. Used for the row sparkline + drawer trend chart. */
  trend_series?: number[];
  /** NEW (Stage 1). Linear-regression slope of monthly revenue, expressed as
   *  %/month relative to mean. Null when fewer than two non-zero points. */
  trend_slope_pct?: number | null;
  /** NEW (Stage 2). Any-doctor return rate — did this doctor's treated
   *  patients come back to *anyone* in the network? Higher than
   *  `return_rate` ⇒ patient leak (practice retains, this doctor doesn't). */
  return_rate_any_doctor?: number | null;
};

export type PeopleResponse = {
  rows: PeopleRow[];
  /** Cohort-level averages from the backend. Used for fallback comparisons
   *  when client-side z-scores aren't meaningful (n<3). */
  company_avg?: Partial<Record<keyof PeopleRow, number>>;
};

/** At-risk pool aggregated by owning doctor across the user's branches.
 *  Backed by the new `/api/management-dashboard/at-risk-by-doctor` endpoint
 *  which reuses `AtRiskPatientsMetric`'s per-branch pool cache. */
export type AtRiskByDoctorRow = {
  doctor_id: number;
  doctor_name: string;
  at_risk_count: number;
  recoverable_value: number;
  prepaid_unused: number;
  signal_breakdown: {
    cadence_break: number;
    abandoned_package: number;
    broken_commitment: number;
  };
};

export type AtRiskByDoctorResponse = {
  rows: AtRiskByDoctorRow[];
};

/**
 * Practitioner utilization — service time delivered versus rota-available
 * time, per doctor. Busy minutes come from arrived appointments only
 * (both consultations and treatments), summed via `services.duration`.
 * Available minutes come from `resource_has_rota_days` minus a
 * shift-length-derived break (60/45/30). Missing rota for a date =
 * practitioner off; PTO rows also zero out the day.
 *
 * `health` bands are set by the backend so the UI just renders the dot:
 *   green >60, amber 40–60, red <40.
 *
 * `cancelled_minutes` is informational — schedule leakage in the same
 * window, NOT counted in busy_minutes or util_pct.
 */
export type UtilizationRow = {
  resource_id: number;
  resource_name: string;
  branch_id: number | null;
  available_minutes: number;
  busy_minutes: number;
  util_pct: number | null;
  cancelled_minutes: number;
  health: 'green' | 'amber' | 'red' | null;
  /** Arrived-minute split between appointment types 1 (Consultancy) + 2 (Treatment). */
  mix: {
    consult_minutes: number;
    treatment_minutes: number;
  };
  /**
   * One cell per day in the window, in date order, including zero-
   * available days so the sparkline stays continuous. Keys are short
   * (d/a/b/u) to keep per-doctor payload small when the pool is large.
   */
  daily: Array<{
    d: string; // YYYY-MM-DD
    a: number; // available_minutes
    b: number; // busy_minutes
    u: number | null; // util_pct
  }>;
};

export type UtilizationResponse = {
  rows: UtilizationRow[];
  totals: {
    available_minutes: number;
    busy_minutes: number;
    cancelled_minutes: number;
    util_pct: number | null;
  };
  window: { from: string; to: string; days: number };
  notes?: {
    /**
     * Count of arrived appointments whose linked service has no duration
     * on the catalog. These are silently skipped in busy-minute math; the
     * panel can surface a small warning when > 0 so the data-quality gap
     * is visible.
     */
    appointments_without_duration?: number;
  };
};

/**
 * Hour × day-of-week utilization heatmap — one cell per (dow, hour)
 * combination (always 168 cells) aggregating the whole doctor pool in
 * scope. `dow` is ISO-ordered: 0 = Monday through 6 = Sunday.
 */
export type UtilizationHeatmapCell = {
  dow: number;
  hour: number;
  available_minutes: number;
  busy_minutes: number;
  util_pct: number | null;
};

export type UtilizationHeatmapResponse = {
  cells: UtilizationHeatmapCell[];
  totals: {
    available_minutes: number;
    busy_minutes: number;
    util_pct: number | null;
  };
  window: { from: string; to: string; days: number };
};

/**
 * Pool-level utilization trend — one data point per calendar month in
 * the trailing window (inclusive of the current, possibly partial,
 * month). The backend derives the range from `now()`, not the top-bar
 * filter, because this is a fixed-horizon historical view.
 */
export type UtilizationTrendPoint = {
  month: string; // 'YYYY-MM'
  month_label: string; // e.g. "Mar '26"
  available_minutes: number;
  busy_minutes: number;
  util_pct: number | null;
};

export type UtilizationTrendResponse = {
  series: UtilizationTrendPoint[];
  totals: {
    available_minutes: number;
    busy_minutes: number;
    util_pct: number | null;
  };
  window: { from: string; to: string; months: number };
};

/**
 * Per-branch utilization trend. Each branch carries its own monthly
 * series plus a window-wide totals object. Ordered by window util
 * desc so the top-left of a small-multiples grid is the busiest branch.
 */
/**
 * The three slippage signals the at-risk pipeline evaluates. ANY signal
 * firing places a patient in the at-risk pool. See AtRiskPatientsMetric
 * (backend) for the precise rules.
 */
export type AtRiskSignal =
  | 'cadence_break'
  | 'abandoned_package'
  | 'broken_commitment';

/** Priority bucket of the abandoned-package signal. Set whenever the
 *  abandoned_package signal fires, regardless of which signal is primary.
 *  null when the patient has no actionable abandoned package. */
export type AtRiskPriority = 'high' | 'medium' | 'low';

export type ValueTier = 'vip' | 'high' | 'mid' | 'low';

export type AtRiskRow = {
  patient_id: number;
  patient_name: string;
  phone: string | null;
  /** Most recent arrived treatment date, all-time at the branch. May be null
   *  in defensive cases where a patient entered the pool only via a package. */
  last_visit_date: string | null;
  last_doctor_id: number | null;
  last_doctor_name: string | null;
  /** All slippage signals firing on this patient. */
  signals: AtRiskSignal[];
  /** Highest-priority signal — drives the row's primary classification. */
  primary_signal: AtRiskSignal;
  /** Priority of the abandoned-package signal when it fires; null when no
   *  actionable abandoned package. May be set even if primary_signal is
   *  cadence_break or broken_commitment (informational about the package). */
  priority: AtRiskPriority | null;
  /** Days since last arrived treatment (null if no last visit on file). */
  days_since_last: number | null;
  /** Median visit gap in the trailing 180-day baseline window; null when <2 visits. */
  median_gap_days: number | null;
  /** Cadence-break trigger threshold: max(1.5 × median_gap, 30). */
  threshold_days: number | null;
  /** days_since_last - threshold_days; only populated when cadence_break fires. */
  days_overdue: number | null;
  /** days_since_last / median_gap; UI badge for cadence_break rows. */
  overdue_multiplier: number | null;
  value_tier: ValueTier;
  trailing_12mo_spend: number;
  /** Sum of unused_value across all abandoned packages. */
  recoverable_value: number;
  prepaid_unused: number;
  unbilled_commitment: number;
  abandoned_package_count: number;
  lifetime_visits: number;
  /** Visits in the trailing 180-day baseline window. */
  visits_in_baseline: number;
  /** Cancelled appointments after last successful visit, last 90 days. */
  cancelled_since: number;
  /** No-show appointments after last successful visit, last 90 days. */
  no_show_since: number;
  /** Most recent cancelled/no-show date, if any. */
  last_broken_date: string | null;
};

export type AtRiskSignalCounts = {
  cadence_break: number;
  abandoned_package: number;
  broken_commitment: number;
  priority_high: number;
  priority_medium: number;
  priority_low: number;
};

export type AtRiskListResponse = {
  branch_id: number;
  branch_name: string | null;
  rows: AtRiskRow[];
  total_count: number;
  signal_counts: Partial<AtRiskSignalCounts>;
};

export type AtRiskBranchRow = {
  branch_id: number;
  branch_name: string | null;
  at_risk_count: number;
  recoverable_value: number;
  prepaid_unused: number;
  unbilled_commitment: number;
  cadence_break_count: number;
  abandoned_package_count: number;
  broken_commitment_count: number;
  priority_high_count: number;
  priority_medium_count: number;
  priority_low_count: number;
};

/** Patient row carried in the cross-branch top-N lists; same shape as
 *  AtRiskRow with branch context attached. */
export type AtRiskPatientWithBranch = AtRiskRow & {
  branch_id: number;
  branch_name: string | null;
};

export type AtRiskOverviewResponse = {
  branches: AtRiskBranchRow[];
  top_patients_by_recoverable: AtRiskPatientWithBranch[];
  top_patients_by_spend: AtRiskPatientWithBranch[];
  pool_total: number;
  pool_recoverable: number;
};

/**
 * Monthly retention-rate trend. Each point is a matured 30–60 day
 * cohort anchored at the month-end, so every data point has had the
 * same ≥30-day window to rebook. Per-branch series + a pool series
 * (dedupes patients across branches — a patient who treated at two
 * branches in the cohort window only counts once in the pool).
 */
export type RetentionTrendPoint = {
  month: string; // 'YYYY-MM'
  cohort: number;
  returned: number;
  rate: number | null;
};

export type RetentionTrendResponse = {
  months: string[];
  rows: Array<{
    branch_id: number;
    branch_name: string;
    points: RetentionTrendPoint[];
  }>;
  pool: RetentionTrendPoint[];
};

/**
 * Per-doctor monthly retention trend for a single branch. Mirrors
 * `RetentionTrendResponse` but rows are doctors and the pool is the
 * branch-level series (so the SPA can render "this branch overall"
 * alongside the doctor lines for comparison).
 */
export type BranchDoctorRetentionTrendResponse = {
  branch_id: number;
  branch_name: string | null;
  months: string[];
  rows: Array<{
    doctor_id: number;
    doctor_name: string;
    points: RetentionTrendPoint[];
  }>;
  branch_pool: RetentionTrendPoint[];
};

/**
 * Monthly feedback-rating trend. Each point is the simple average of
 * treatment-feedback ratings whose appointment was scheduled in that
 * calendar month — same set BranchFeedbackMetric counts, so the
 * snapshot and trend numbers reconcile. Multi-branch view returns
 * a row per branch + a feedback-weighted pool series.
 */
export type FeedbackTrendPoint = {
  month: string; // 'YYYY-MM'
  avg_rating: number | null;
  total_feedback: number;
};

export type BranchFeedbackTrendResponse = {
  months: Array<{ key: string; label: string }>;
  rows: Array<{
    branch_id: number;
    branch_name: string;
    points: FeedbackTrendPoint[];
  }>;
  pool: FeedbackTrendPoint[];
};

/**
 * Per-doctor monthly feedback trend for a single branch. Inactive
 * doctors are excluded from `rows` (current-roster view); the
 * `branch_pool` still includes everyone so the branch-level number
 * reconciles with the snapshot.
 */
export type BranchDoctorFeedbackTrendResponse = {
  branch_id: number;
  branch_name: string | null;
  months: Array<{ key: string; label: string }>;
  rows: Array<{
    doctor_id: number;
    doctor_name: string;
    points: FeedbackTrendPoint[];
  }>;
  branch_pool: FeedbackTrendPoint[];
};

export type UtilizationTrendByBranchResponse = {
  branches: Array<{
    branch_id: number;
    branch_name: string;
    series: UtilizationTrendPoint[];
    totals: {
      available_minutes: number;
      busy_minutes: number;
      util_pct: number | null;
    };
  }>;
  window: { from: string; to: string; months: number };
};

/**
 * Per-doctor monthly utilization trend for a single branch — powers the
 * FDM dashboard's Trend tab. Each row is an active doctor; `branch_pool`
 * is the branch-level series so the operator can compare doctor lines
 * against the branch's overall trend.
 */
export type BranchDoctorUtilizationTrendResponse = {
  branch_id: number;
  branch_name: string | null;
  rows: Array<{
    doctor_id: number;
    doctor_name: string;
    series: UtilizationTrendPoint[];
    totals: {
      available_minutes: number;
      busy_minutes: number;
      util_pct: number | null;
    };
  }>;
  branch_pool: {
    series: UtilizationTrendPoint[];
    totals: {
      available_minutes: number;
      busy_minutes: number;
      util_pct: number | null;
    };
  };
  window: { from: string; to: string; months: number };
};

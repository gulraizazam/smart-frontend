/**
 * Management Dashboard API client. Thin wrappers around the shared `api.get`
 * that construct branches[]= + range=custom&from=&to= params and hit
 * /api/management-dashboard/* (see routes/api/dashboard.php). Always
 * sending `range=custom` lets the backend use the dates we picked
 * client-side instead of re-deriving a preset in its own timezone.
 */

import { api } from '@/lib/api';
import type {
  ArrivalRateResponse,
  AtRiskByDoctorResponse,
  AvgValueResponse,
  BranchDoctorFeedbackResponse,
  BranchDoctorFeedbackTrendResponse,
  AtRiskListResponse,
  AtRiskOverviewResponse,
  BranchDoctorPerformanceResponse,
  BranchDoctorRetentionResponse,
  BranchDoctorRetentionTrendResponse,
  RetentionTrendResponse,
  AtRiskSignal,
  ValueTier,
  BranchFeedbackResponse,
  BranchFeedbackTrendResponse,
  BranchRow,
  GenderRevenueResponse,
  LeadDeepDiveResponse,
  NewReturningRow,
  OverviewResponse,
  PatientsResponse,
  PeopleResponse,
  ServiceCategoryTrendResponse,
  ServiceInterestRow,
  TodayActivitiesResponse,
  UtilizationHeatmapResponse,
  UtilizationResponse,
  UtilizationTrendByBranchResponse,
  UtilizationTrendResponse,
  BranchDoctorUtilizationTrendResponse,
} from './types';

export type FilterParams = {
  from: string;
  to: string;
  branches?: number[];
};

function buildQuery(params: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(params)) {
    if (v === null || v === undefined || v === '') continue;
    if (Array.isArray(v)) {
      for (const item of v) {
        parts.push(`${encodeURIComponent(k)}[]=${encodeURIComponent(String(item))}`);
      }
    } else {
      parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
    }
  }
  return parts.length ? `?${parts.join('&')}` : '';
}

function filterQuery(f: FilterParams, extra: Record<string, unknown> = {}): string {
  const q: Record<string, unknown> = {
    range: 'custom',
    from: f.from,
    to: f.to,
    ...extra,
  };
  if (f.branches && f.branches.length > 0) q.branches = f.branches;
  return buildQuery(q);
}

const BASE = '/api/management-dashboard';

export const mdApi = {
  overview: (f: FilterParams) => api.get<OverviewResponse>(`${BASE}/overview${filterQuery(f)}`),

  branches: (f: FilterParams) =>
    api.get<{ rows: BranchRow[] }>(`${BASE}/branches${filterQuery(f)}`),

  branchDoctorBreakdown: (f: FilterParams, branchId: number) =>
    api.get<BranchDoctorPerformanceResponse>(
      `${BASE}/branch-doctor-breakdown${filterQuery(f, { branch_id: branchId })}`,
    ),

  branchFeedback: (f: FilterParams) =>
    api.get<BranchFeedbackResponse>(`${BASE}/branch-feedback${filterQuery(f)}`),

  branchDoctorFeedback: (f: FilterParams, branchId: number) =>
    api.get<BranchDoctorFeedbackResponse>(
      `${BASE}/branch-doctor-feedback${filterQuery(f, { branch_id: branchId })}`,
    ),

  branchFeedbackTrend: (months = 6, branches: number[] = []) =>
    api.get<BranchFeedbackTrendResponse>(
      `${BASE}/branch-feedback-trend${buildQuery({ months, branches })}`,
    ),

  branchDoctorFeedbackTrend: (branchId: number, months = 6) =>
    api.get<BranchDoctorFeedbackTrendResponse>(
      `${BASE}/branch-doctor-feedback-trend${buildQuery({ branch_id: branchId, months })}`,
    ),

  branchDoctorRetention: (branchId: number) =>
    api.get<BranchDoctorRetentionResponse>(
      `${BASE}/branch-doctor-retention${buildQuery({ branch_id: branchId })}`,
    ),

  retentionTrend: (months = 6, branches: number[] = []) =>
    api.get<RetentionTrendResponse>(
      `${BASE}/retention-trend${buildQuery({ months, branches })}`,
    ),

  branchDoctorRetentionTrend: (branchId: number, months = 6) =>
    api.get<BranchDoctorRetentionTrendResponse>(
      `${BASE}/branch-doctor-retention-trend${buildQuery({ branch_id: branchId, months })}`,
    ),

  atRiskOverview: (branches: number[] = [], patientLimit = 25) =>
    api.get<AtRiskOverviewResponse>(
      `${BASE}/at-risk-overview${buildQuery({ branches, patient_limit: patientLimit })}`,
    ),

  atRiskList: (
    branchId: number,
    opts: {
      signals?: AtRiskSignal[];
      valueTiers?: ValueTier[];
      limit?: number;
      offset?: number;
    } = {},
  ) =>
    api.get<AtRiskListResponse>(
      `${BASE}/at-risk-list${buildQuery({
        branch_id: branchId,
        signals: opts.signals && opts.signals.length > 0 ? opts.signals.join(',') : undefined,
        value_tiers: opts.valueTiers && opts.valueTiers.length > 0 ? opts.valueTiers.join(',') : undefined,
        limit: opts.limit ?? 50,
        offset: opts.offset ?? 0,
      })}`,
    ),

  /** At-risk pool aggregated per owning doctor across the requested branches.
   *  Backend reuses the per-branch pool cache, so warm path is one cache hit
   *  per branch + a small group-by — cheap. No date range; at-risk is "as
   *  of now". */
  atRiskByDoctor: (branches: number[] = []) =>
    api.get<AtRiskByDoctorResponse>(
      `${BASE}/at-risk-by-doctor${buildQuery({ branches })}`,
    ),

  arrivalRate: (
    f: FilterParams,
    type: 'consultation' | 'treatment',
    groupBy: 'branch' | 'category',
  ) =>
    api.get<ArrivalRateResponse>(
      `${BASE}/arrival-rate${filterQuery(f, { type, group_by: groupBy })}`,
    ),

  newReturning: (f: FilterParams) =>
    api.get<{ rows: NewReturningRow[] }>(`${BASE}/new-returning${filterQuery(f)}`),

  serviceCategoryTrend: (f: FilterParams, months = 6) =>
    api.get<ServiceCategoryTrendResponse>(
      `${BASE}/service-category-trend${filterQuery(f, { months })}`,
    ),

  serviceSalesTrend: (f: FilterParams, months = 6) =>
    api.get<ServiceCategoryTrendResponse>(
      `${BASE}/service-sales-trend${filterQuery(f, { months })}`,
    ),

  avgTransactionValue: (branches: number[] = []) =>
    api.get<AvgValueResponse>(`${BASE}/avg-transaction-value${buildQuery({ branches })}`),

  avgConversionValue: (branches: number[] = []) =>
    api.get<AvgValueResponse>(`${BASE}/avg-conversion-value${buildQuery({ branches })}`),

  leadGenderFunnel: (f: FilterParams) =>
    api.get<LeadDeepDiveResponse>(`${BASE}/lead-gender-funnel${filterQuery(f)}`),

  leadServiceInterest: (f: FilterParams) =>
    api.get<{ rows: ServiceInterestRow[] }>(`${BASE}/lead-service-interest${filterQuery(f)}`),

  genderRevenue: (f: FilterParams) =>
    api.get<GenderRevenueResponse>(`${BASE}/gender-revenue${filterQuery(f)}`),

  todayActivities: (branches: number[] = [], limit = 50, cursor?: string | null) =>
    api.get<TodayActivitiesResponse>(
      `${BASE}/today-activities${buildQuery({ branches, limit, cursor })}`,
    ),

  patients: (f: FilterParams, cohortMonths = 12, extendedWindows = false) =>
    api.get<PatientsResponse>(
      `${BASE}/patients${filterQuery(f, {
        cohort_months: cohortMonths,
        extended_windows: extendedWindows ? 1 : 0,
      })}`,
    ),

  people: (f: FilterParams, role: string) =>
    api.get<PeopleResponse>(`${BASE}/people${filterQuery(f, { role })}`),

  utilization: (f: FilterParams) =>
    api.get<UtilizationResponse>(`${BASE}/utilization${filterQuery(f)}`),

  utilizationHeatmap: (f: FilterParams) =>
    api.get<UtilizationHeatmapResponse>(`${BASE}/utilization-heatmap${filterQuery(f)}`),

  utilizationTrend: (months = 6) =>
    api.get<UtilizationTrendResponse>(
      `${BASE}/utilization-trend${buildQuery({ months })}`,
    ),

  utilizationTrendByBranch: (months = 6) =>
    api.get<UtilizationTrendByBranchResponse>(
      `${BASE}/utilization-trend-by-branch${buildQuery({ months })}`,
    ),

  branchDoctorUtilizationTrend: (branchId: number, months = 6) =>
    api.get<BranchDoctorUtilizationTrendResponse>(
      `${BASE}/branch-doctor-utilization-trend${buildQuery({ branch_id: branchId, months })}`,
    ),

  // -------------------------------------------------------------------------
  // FDM dashboard endpoints (used only by the FDM tab — branch-scoped to the
  // user's allowedBranchIds, optional `branch_id` for the picker).
  // -------------------------------------------------------------------------

  todayStatusBoard: (branchId?: number | null) =>
    api.get<TodayStatusBoardResponse>(
      `${BASE}/today-status-board${buildQuery(branchId != null ? { branch_id: branchId } : {})}`,
    ),

  noShowTrend: (branchId?: number | null, weeks = 8) =>
    api.get<NoShowTrendResponse>(
      `${BASE}/no-show-trend${buildQuery({
        weeks,
        ...(branchId != null ? { branch_id: branchId } : {}),
      })}`,
    ),

  targetPacing: (branchId?: number | null) =>
    api.get<TargetPacingResponse>(
      `${BASE}/target-pacing${buildQuery(branchId != null ? { branch_id: branchId } : {})}`,
    ),
};

// =============================================================================
// FDM-specific response types — kept in this file because they're consumed
// only by FDM panels (no cross-cutting need to live in the shared types module).
// =============================================================================

export type TodayStatusBoardStatus = {
  id: number;
  name: string;
  count: number;
  is_arrived: boolean;
  is_cancelled: boolean;
  is_unscheduled: boolean;
  is_default: boolean;
};

export type TodayStatusBoardResponse = {
  today: string;
  total: number;
  statuses: TodayStatusBoardStatus[];
};

export type NoShowTrendWeek = {
  start: string;
  end: string;
  total_scheduled: number;
  arrived: number;
  cancelled: number;
  no_show: number;
  cancelled_pct: number;
  no_show_pct: number;
  combined_pct: number;
};

export type NoShowTrendResponse = {
  weeks: NoShowTrendWeek[];
};

export type TargetPacingResponse = {
  month: string;
  target: number;
  mtd_actual: number;
  /** null when target is unconfigured for this scope. */
  mtd_pct: number | null;
  projected: number;
  projected_pct: number | null;
  days_elapsed: number;
  days_in_month: number;
  /** false when no target row exists in centretargetmeta for the month/scope. */
  configured: boolean;
};

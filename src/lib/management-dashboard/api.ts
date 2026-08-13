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
  SalesByCategoryResponse,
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

  salesByServiceCategory: (f: FilterParams) =>
    api.get<SalesByCategoryResponse>(
      `${BASE}/sales-by-service-category${filterQuery(f)}`,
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

  // -------------------------------------------------------------------
  // Leads-reporting dashboard (Marketing tab — new in phase 1).
  // Every endpoint returns the standard {success,data,...} envelope;
  // api.get<T> unwraps to T. See src/lib/management-dashboard/types.ts
  // for the response shapes.
  // -------------------------------------------------------------------
  leadsOverview: (f: FilterParams) =>
    api.get<LeadsOverviewResponse>(`${BASE}/leads-overview${filterQuery(f)}`),
  leadsOverTime: (f: FilterParams) =>
    api.get<LeadsOverTimeResponse>(`${BASE}/leads-over-time${filterQuery(f)}`),
  leadsStatusSplit: (f: FilterParams) =>
    api.get<LeadsSplitResponse>(`${BASE}/leads-status-split${filterQuery(f)}`),
  leadsSourceSplit: (f: FilterParams) =>
    api.get<LeadsSplitResponse>(`${BASE}/leads-source-split${filterQuery(f)}`),
  leadsServiceSplit: (f: FilterParams) =>
    api.get<LeadsSplitResponse>(`${BASE}/leads-service-split${filterQuery(f)}`),
  leadsDepartmentSplit: (f: FilterParams) =>
    api.get<LeadsSplitResponse>(`${BASE}/leads-department-split${filterQuery(f)}`),
  leadsFunnel: (f: FilterParams) =>
    api.get<LeadsFunnelResponse>(`${BASE}/leads-funnel${filterQuery(f)}`),
  leadsAgentLeaderboard: (f: FilterParams) =>
    api.get<LeadsAgentLeaderboardResponse>(`${BASE}/leads-agent-leaderboard${filterQuery(f)}`),
  leadsTimeToConversion: (f: FilterParams) =>
    api.get<LeadsTimeMetricResponse>(`${BASE}/leads-time-to-conversion${filterQuery(f)}`),
  leadsResponseTime: (f: FilterParams) =>
    api.get<LeadsResponseTimeResponse>(`${BASE}/leads-response-time${filterQuery(f)}`),
  leadsRevenue: (f: FilterParams) =>
    api.get<LeadsRevenueResponse>(`${BASE}/leads-revenue${filterQuery(f)}`),
};

// -------------------------------------------------------------------
// Response types for the leads-reporting endpoints. Kept in this file
// (not types.ts) so they're colocated with the callers — small enough
// that the extra jump would be pure friction.
// -------------------------------------------------------------------

export interface LeadsOverviewResponse {
  total: number;
  converted: number;
  converted_pct: number;
  junk: number;
  junk_pct: number;
  revenue: number;
}

export interface LeadsOverTimePoint {
  bucket: string;
  generated: number;
  booked: number;
  arrived: number;
  converted: number;
  junk: number;
}

export interface LeadsOverTimeResponse {
  bucket: 'day' | 'week' | 'month';
  series: LeadsOverTimePoint[];
}

export interface LeadsSplitItem {
  // Shape varies slightly by dimension (status has extra bit fields, service
  // has service_id, etc.) — kept as an index type to keep the API surface
  // small; the panel just needs (name, count).
  name: string;
  count: number;
  status_id?: number | null;
  source_id?: number | null;
  service_id?: number | null;
  department_id?: number | null;
  is_junk?: boolean;
  is_booked?: boolean;
  is_arrived?: boolean;
  is_converted?: boolean;
}

export interface LeadsSplitResponse {
  items: LeadsSplitItem[];
}

export interface LeadsFunnelStage {
  key: 'generated' | 'booked' | 'arrived' | 'converted';
  label: string;
  count: number;
  pct_of_prev: number;
}

export interface LeadsFunnelResponse {
  stages: LeadsFunnelStage[];
}

export interface LeadsAgentRow {
  user_id: number | null;
  name: string;
  generated: number;
  converted: number;
  conversion_pct: number;
  revenue: number;
}

export interface LeadsAgentLeaderboardResponse {
  items: LeadsAgentRow[];
}

export interface LeadsTimeMetricResponse {
  median_days: number;
  p90_days: number;
  sample_size: number;
}

export interface LeadsResponseTimeResponse {
  median_hours: number;
  p90_hours: number;
  sample_size: number;
  pending_first_touch: number;
}

export interface LeadsRevenueResponse {
  total: number;
  series: { bucket: string; revenue: number }[];
  top_leads: { lead_id: number; name: string; revenue: number }[];
}

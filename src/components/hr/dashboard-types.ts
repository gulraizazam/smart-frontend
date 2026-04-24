import type { LeaveDetail } from './leave-types';

/**
 * Wire format for the HR dashboard endpoints.
 *
 *   GET /api/hr/dashboard                 → HrDashboardPayload (unified)
 *   GET /api/hr/dashboard/kpis            → HrDashboardKpis
 *   GET /api/hr/dashboard/pending-leaves  → HrDashboardLeavesPaginated
 *   GET /api/hr/dashboard/upcoming-leaves → HrDashboardLeavesPaginated + window_days
 *   GET /api/hr/dashboard/recent-hires    → HrDashboardRecentHiresResponse
 */

export type HrDashboardKpis = {
  total_employees: number;
  pending_leaves: number;
  approved_this_month: number;
  open_candidates: number;
  on_leave_today: number;
};

export type HrRecentHire = {
  id: number;
  name: string;
  designation: string | null;
  department: string | null;
  hire_date: string | null;
};

export type HrDashboardPayload = {
  kpis: HrDashboardKpis;
  pending_leaves: LeaveDetail[];
  upcoming_leaves: LeaveDetail[];
  recent_hires: HrRecentHire[];
  generated_at: string;
};

export type HrDashboardLeavesPaginated = {
  window_days?: number;
  items: LeaveDetail[];
  meta: {
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
  };
};

export type HrDashboardRecentHiresResponse = {
  window_days: number;
  items: HrRecentHire[];
};

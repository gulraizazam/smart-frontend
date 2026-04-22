/**
 * Leave application wire format.
 *
 *   POST /api/hr/leave-applications/datatable → { data: LeaveRow[], meta, permissions, filter_values }
 *   GET  /api/hr/leave-applications/{id}      → LeaveDetail
 *   POST /api/hr/leave-applications/{id}/approve   body: { review_notes? }
 *   POST /api/hr/leave-applications/{id}/reject    body: { review_notes } (required)
 *   POST /api/hr/leave-applications/{id}/cancel
 */

import type { HrLeaveStatus } from '@/store/hr-leaves-slice';

export type LeaveRow = {
  id: number;
  employee_name: string;
  leave_type: string;
  start_date: string;
  end_date: string;
  total_days: number;
  hours_display?: string | null;
  duration_type?: string | null;
  status: HrLeaveStatus;
  applied_on: string;
  designation?: string;
};

export type LeaveListPermissions = {
  approve?: boolean;
};

export type LeaveDatatableResponse = {
  data: LeaveRow[];
  permissions?: LeaveListPermissions;
  filter_values?: {
    statuses?: Record<HrLeaveStatus, string>;
  };
  meta: {
    field: string;
    page: number;
    pages: number;
    perpage: number;
    total: number;
    sort: string;
  };
};

/* ------------------------------------------------------------------ *
 * New REST endpoints (preferred going forward):
 *
 *   GET  /api/hr/leave-applications          → LeavesIndexResponse (paginated)
 *   GET  /api/hr/leave-applications/summary  → LeavesSummary
 *   GET  /api/hr/leave-applications/calendar → LeavesCalendarResponse
 *   GET  /api/hr/leave-applications/export   → CSV stream
 *   POST /api/hr/leave-applications          → LeaveDetail  (HR on-behalf)
 *
 * The `index` response reuses the full LeaveDetail shape per row, which is
 * richer than the legacy datatable row — we get reviewer, hours, shift
 * snapshot, etc., without re-fetching.
 * ------------------------------------------------------------------ */

export type LeavesIndexResponse = {
  items: LeaveDetail[];
  meta: {
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
  };
};

export type LeavesSummary = {
  pending: number;
  approved: number;
  rejected: number;
  cancelled: number;
  total: number;
};

export type LeavesCalendarItem = {
  id: number;
  user_id: number;
  user_name: string;
  leave_type: string;
  status: 'pending' | 'approved';
  start_date: string;
  end_date: string;
  total_days: number;
};

export type LeavesCalendarResponse = {
  month: number;
  year: number;
  items: LeavesCalendarItem[];
};

export type LeaveDetail = {
  id: number;
  employee: { id: number; name: string; designation?: string | null } | null;
  leave_type: { id: number; name: string } | null;
  duration_type?: string;
  duration_label?: string;
  start_date?: string | null;
  end_date?: string | null;
  total_days: number;
  custom_hours?: number | null;
  shift_hours_snapshot?: number | null;
  total_hours?: number | null;
  reason?: string | null;
  status: HrLeaveStatus;
  status_label?: string;
  review_notes?: string | null;
  reviewed_by?: { id: number; name: string } | null;
  reviewed_at?: string | null;
  created_at?: string;
  updated_at?: string;
};

/**
 * Self-service "My Leaves" API client — the SPA twin of the Blade
 * profile → My Leaves page. Every endpoint is ownership-scoped server-side
 * (MyHrmController, `Auth::id()`), so it needs NO `hr_*` permission: any
 * signed-in user can view and apply for their OWN leave.
 *
 * Backend routes (routes/api/hr.php → prefix `hr/my`):
 *   GET  /api/hr/my/leaves              → MyLeavesData
 *   POST /api/hr/my/leaves/apply        → MyLeaveApplication
 *   PUT  /api/hr/my/leaves/{id}         → MyLeaveApplication  (pending only)
 *   POST /api/hr/my/leaves/{id}/cancel  → void
 */

import { api } from '@/lib/api';

export type LeaveDurationType = 'full' | 'half' | 'short' | 'custom';

export type LeaveTypeOption = { id: number; name: string };

export type MyLeaveBalance = {
  leave_type_id: number;
  allocated: number;
  used: number;
  remaining: number;
  fiscal_year: string;
};

export type MyLeaveApplication = {
  id: number;
  leave_type: { id: number; name: string } | null;
  duration_type: LeaveDurationType | null;
  duration_label: string | null;
  start_date: string | null;
  end_date: string | null;
  total_days: number;
  custom_hours: number | null;
  total_hours: number | null;
  reason: string | null;
  status: string | null;
  status_label: string | null;
  review_notes: string | null;
  reviewed_at: string | null;
  created_at: string | null;
};

export type MyLeavesData = {
  fiscal_year: string;
  /** Profile shift length — required for `custom` (by-hours) leaves. */
  shift_hours: number | null;
  leave_types: LeaveTypeOption[];
  balances: MyLeaveBalance[];
  applications: MyLeaveApplication[];
};

export type ApplyLeaveInput = {
  leave_type_id: number;
  start_date: string;
  end_date: string;
  duration_type: LeaveDurationType;
  custom_hours?: number | null;
  reason: string;
};

export const myLeavesApi = {
  list: () => api.get<MyLeavesData>('/api/hr/my/leaves'),

  apply: (input: ApplyLeaveInput) =>
    api.post<MyLeaveApplication>('/api/hr/my/leaves/apply', input),

  /** Edit an own PENDING application — same payload as apply. */
  update: (id: number, input: ApplyLeaveInput) =>
    api.put<MyLeaveApplication>(`/api/hr/my/leaves/${id}`, input),

  cancel: (id: number) =>
    api.post<void>(`/api/hr/my/leaves/${id}/cancel`, {}),
};

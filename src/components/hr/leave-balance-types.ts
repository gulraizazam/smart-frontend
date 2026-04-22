/**
 * Leave balance wire format.
 *
 *   GET    /api/hr/leave-balances                    → { items, meta }  (paginated)
 *   GET    /api/hr/leave-balances/matrix             → { fiscal_year, leave_types, rows }
 *   GET    /api/hr/leave-balances/fiscal-year        → { fiscal_year, start_date, end_date }
 *   GET    /api/hr/leave-balances/employee/{user}    → { user, fiscal_year, balances }
 *   GET    /api/hr/leave-balances/export?fiscal_year=X → text/csv stream
 *   POST   /api/hr/leave-balances/allocate            { user_id, leave_type_id, allocated, fiscal_year }
 *   POST   /api/hr/leave-balances/bulk-allocate       { user_ids[], leave_type_id, allocated, fiscal_year }
 *   DELETE /api/hr/leave-balances/{id}                (409 when used > 0)
 *
 * `fiscal_year` shape is "YYYY-YY" e.g. "2025-26". LeaveService derives it
 * server-side; use the fiscal-year endpoint for the default / helper.
 */

export type LeaveBalanceRow = {
  id: number;
  user_id: number;
  leave_type_id: number;
  fiscal_year: string;
  allocated: number;
  used: number;
  remaining: number;
  user?: { id: number; name: string } | null;
  leave_type?: { id: number; name: string; is_paid: boolean } | null;
  created_at?: string;
  updated_at?: string;
};

export type LeaveBalancesListResponse = {
  items: LeaveBalanceRow[];
  meta: {
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
  };
};

export type LeaveBalanceMatrixCell = {
  leave_type_id: number;
  leave_type_name: string;
  allocated: number;
  used: number;
  remaining: number;
};

export type LeaveBalanceMatrixRow = {
  user_id: number;
  user_name: string;
  balances: LeaveBalanceMatrixCell[];
};

export type LeaveBalanceMatrix = {
  fiscal_year: string;
  leave_types: Array<{ id: number; name: string; is_paid: boolean }>;
  rows: LeaveBalanceMatrixRow[];
};

export type FiscalYearHint = {
  fiscal_year: string;
  start_date: string;
  end_date: string;
};

export type AllocateLeaveBalancePayload = {
  user_id: number;
  leave_type_id: number;
  allocated: number;
  fiscal_year: string;
};

export type BulkAllocateLeaveBalancePayload = {
  user_ids: number[];
  leave_type_id: number;
  allocated: number;
  fiscal_year: string;
};

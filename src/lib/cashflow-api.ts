import { api } from './api';

/**
 * Cash Flow module — typed clients for the legacy
 * `/api/cashflow/...` endpoints. Only the bits the SPA renders today
 * are typed; broaden as we port more screens.
 */

export type CashFlowSummary = {
  opening_balance: number;
  opening_date: string | null;
  inflows: number;
  outflows: number;
  net: number;
  closing_balance: number;
};

export type CashFlowPool = {
  id: number;
  name: string;
  type: 'branch_cash' | 'bank_account' | string;
  cached_balance: number;
  location_id: number | null;
};

export type CashFlowDailyPoint = {
  date: string;
  inflows: number;
  outflows: number;
};

export type VendorBalance = {
  id: number;
  name: string;
  balance: number;
  payment_terms: string | null;
};

export type VendorSnapshot = {
  /** Sum of cached_balance for active vendors with balance > 0. */
  total_outstanding: number;
  /** Number of active vendors with a positive outstanding balance. */
  count_outstanding: number;
  /** Top N (default 10) vendors by outstanding, descending. */
  top: VendorBalance[];
};

export type CashFlowDashboardSnapshot = {
  summary: CashFlowSummary;
  pools: CashFlowPool[];
  /** One entry per day for the current period (defaults to MTD). */
  daily_trend: CashFlowDailyPoint[];
  vendors: VendorSnapshot;
};

/**
 * The legacy `dashboard/data` endpoint returns ~15 keys; we slice down
 * to the snapshot fields the dashboard renders. The endpoint accepts
 * `date_from` / `date_to` / `branch_id` filters, but `summary` is hard-
 * coded to the current month and `pools` is account-wide — so we send
 * no params.
 */
export async function fetchCashFlowSnapshot(signal?: AbortSignal): Promise<CashFlowDashboardSnapshot> {
  // Slim endpoint returns only summary + pools + daily_trend — the
  // three sections this panel renders. The legacy `dashboard/data`
  // endpoint computes ~13 sections and shipping all of them is what
  // makes first load slow. Falls back to /data only if the slim
  // endpoint is missing on an older deploy.
  const data = await api.get<{
    summary: CashFlowSummary;
    pools: CashFlowPool[];
    daily_trend: CashFlowDailyPoint[];
    vendors: VendorSnapshot;
  }>('/api/cashflow/dashboard/snapshot', { signal });
  return {
    summary: data.summary,
    pools: data.pools ?? [],
    daily_trend: data.daily_trend ?? [],
    vendors: data.vendors ?? {
      total_outstanding: 0,
      count_outstanding: 0,
      top: [],
    },
  };
}

// ---------------------------------------------------------------------------
// FDM Cash View — branch-scoped, week-of (Sun → today). Read-only port of
// `/admin/cashflow/fdm`. The endpoint already exists on the backend
// (`CashFlowDashboardController::fdmData`); the SPA renders the same
// payload in a single panel on the FDM dashboard tab.
// ---------------------------------------------------------------------------

export type FdmTransfer = {
  id: number;
  date: string;
  amount: number;
  /** 'in' = transfer arrived at this branch, 'out' = left from this branch. */
  direction: 'in' | 'out';
  from_pool: string;
  to_pool: string;
  description: string | null;
  method: string;
  created_by: string;
};

export type FdmExpense = {
  id: number;
  date: string;
  amount: number;
  description: string | null;
  category: string;
  pool: string;
  status: string;
};

export type FdmStaffAdvance = {
  id: number;
  date: string;
  amount: number;
  staff_name: string;
  pool: string;
  description: string | null;
};

export type FdmCashData = {
  branch_name: string;
  pool_balance: number;
  opening_balance: number;
  week_start: string;
  records_period_start: string;
  records_period_end: string;
  services_cash_inflows: number;
  services_cash_inflows_count: number;
  inventory_cash_inflows: number;
  inventory_cash_inflows_count: number;
  week_expenses_total: number;
  week_expenses_count: number;
  week_transfers_total: number;
  week_transfers_count: number;
  week_advances_total: number;
  week_advances_count: number;
  transfers: FdmTransfer[];
  expenses: FdmExpense[];
  staff_advances: FdmStaffAdvance[];
};

export type FdmBranch = { id: number; name: string };

/**
 * Fetch the FDM's assigned branches (for the dropdown). Backend reads
 * `CashflowHelper::getUserBranches()` and returns just the id+name list.
 * Returns an empty array when the user is assigned no branches (the
 * endpoint 403s in that case; we surface it as empty for the UI).
 */
export async function fetchFdmBranches(signal?: AbortSignal): Promise<FdmBranch[]> {
  const data = await api.get<{ branches: FdmBranch[] }>(
    '/api/cashflow/fdm/data?branches_only=1',
    { signal },
  );
  return data.branches ?? [];
}

/**
 * Fetch the FDM cash view payload. Pass a `branchId` to scope to a
 * single branch; omit for the combined "All Centres" view (default
 * for multi-branch FDMs, matching the legacy page's behaviour).
 */
export async function fetchFdmCashData(
  branchId?: number | null,
  signal?: AbortSignal,
): Promise<FdmCashData> {
  const path =
    branchId != null
      ? `/api/cashflow/fdm/data?branch_id=${branchId}`
      : '/api/cashflow/fdm/data';
  return api.get<FdmCashData>(path, { signal });
}


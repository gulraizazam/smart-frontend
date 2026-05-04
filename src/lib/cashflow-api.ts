import { api } from './api';

/**
 * Cash Flow module — typed clients for the legacy
 * `/api/cashflow/...` endpoints. Only the bits the SPA renders today
 * are typed; broaden as we port more screens.
 */

// ---------------------------------------------------------------------------
// Settings — general configuration, payment-mode → pool mapping, audit logs.
// Shape mirrors `CashFlowSettingsController::settingsData`.
// ---------------------------------------------------------------------------

/** Free-form key/value bag — all settings values come back as strings even if numeric. */
export type CashFlowSettings = Record<string, string | number | null>;

export type CashFlowPaymentMode = {
  id: number;
  name: string;
  /** Numeric category id; legacy column. */
  payment_type?: number | string;
};

export type CashFlowSettingsData = {
  settings: CashFlowSettings;
  pools: CashFlowPoolDetailed[];
  categories: CashFlowCategory[];
  payment_modes: CashFlowPaymentMode[];
  has_period_locks: boolean;
};

export async function fetchCashFlowSettings(signal?: AbortSignal): Promise<CashFlowSettingsData> {
  return api.get<CashFlowSettingsData>('/api/cashflow/settings/data', { signal });
}

/** Save general settings (key/value pairs). The server writes the keys you send and leaves the rest alone. */
export async function saveCashFlowSettings(settings: Record<string, string | number | null>): Promise<void> {
  await api.post<unknown>('/api/cashflow/settings/save', { settings });
}

export async function resetCashFlowModule(confirm: 'RESET'): Promise<void> {
  await api.post<unknown>('/api/cashflow/settings/reset-module', { confirm });
}

// ---------------------------------------------------------------------------
// Pools — head-office cash, branch cash, and bank-account buckets.
// ---------------------------------------------------------------------------

export type CashFlowPoolType = 'branch_cash' | 'head_office_cash' | 'bank_account';

export type CashFlowPoolDetailed = {
  id: number;
  name: string;
  type: CashFlowPoolType;
  account_id: number;
  location_id: number | null;
  opening_balance: number | string;
  cached_balance: number | string;
  is_active: number | boolean;
  opening_balance_frozen?: number | boolean;
  location?: { id: number; name: string } | null;
};

export async function fetchCashFlowPools(signal?: AbortSignal): Promise<CashFlowPoolDetailed[]> {
  return api.get<CashFlowPoolDetailed[]>('/api/cashflow/pools', { signal });
}

export type PoolCreateInput = {
  name: string;
  type: 'head_office_cash' | 'bank_account';
  opening_balance?: number;
};

export async function createCashFlowPool(input: PoolCreateInput): Promise<CashFlowPoolDetailed> {
  return api.post<CashFlowPoolDetailed>('/api/cashflow/pools/store', input);
}

export type PoolUpdateInput = {
  name?: string;
  opening_balance?: number;
  is_active?: 0 | 1 | boolean;
};

export async function updateCashFlowPool(id: number, input: PoolUpdateInput): Promise<CashFlowPoolDetailed> {
  return api.post<CashFlowPoolDetailed>(`/api/cashflow/pools/${id}/update`, input);
}

export async function deleteCashFlowPool(id: number): Promise<void> {
  await api.post<unknown>(`/api/cashflow/pools/${id}/delete`);
}

export async function initializeBranchPools(): Promise<void> {
  await api.post<unknown>('/api/cashflow/pools/initialize');
}

export type PoolRecalcResult = {
  pool: string;
  old_balance: number;
  new_balance: number;
  diff: number;
};

export async function recalculateCashFlowPools(): Promise<PoolRecalcResult[]> {
  return (await api.post<PoolRecalcResult[] | null>('/api/cashflow/pools/recalculate')) ?? [];
}

// ---------------------------------------------------------------------------
// Categories — expense categories.
// ---------------------------------------------------------------------------

export type CashFlowCategory = {
  id: number;
  account_id: number;
  name: string;
  description: string | null;
  vendor_emphasis: number | boolean;
  is_active: number | boolean;
  is_system?: number | boolean;
};

export async function fetchCashFlowCategories(signal?: AbortSignal): Promise<CashFlowCategory[]> {
  return api.get<CashFlowCategory[]>('/api/cashflow/categories', { signal });
}

export type CategoryUpsertInput = {
  name: string;
  description?: string | null;
  vendor_emphasis?: 0 | 1 | boolean;
};

export async function createCashFlowCategory(input: CategoryUpsertInput): Promise<CashFlowCategory> {
  return api.post<CashFlowCategory>('/api/cashflow/categories/store', input);
}

export async function updateCashFlowCategory(id: number, input: CategoryUpsertInput): Promise<CashFlowCategory> {
  return api.post<CashFlowCategory>(`/api/cashflow/categories/${id}/update`, input);
}

export async function toggleCashFlowCategory(id: number): Promise<CashFlowCategory> {
  return api.post<CashFlowCategory>(`/api/cashflow/categories/${id}/toggle`);
}

// ---------------------------------------------------------------------------
// Eligible-staff & audit log endpoints share the settings card layout.
// ---------------------------------------------------------------------------

export type EligibleStaffMember = {
  id: number;
  name: string;
  email: string | null;
  is_advance_eligible: number | boolean;
};

export async function fetchEligibleStaff(signal?: AbortSignal): Promise<EligibleStaffMember[]> {
  return api.get<EligibleStaffMember[]>('/api/cashflow/settings/eligible-staff', { signal });
}

export async function toggleStaffEligibility(userId: number, eligible: boolean): Promise<void> {
  await api.post<unknown>('/api/cashflow/settings/toggle-eligibility', {
    user_id: userId,
    is_advance_eligible: eligible,
  });
}

// ---------------------------------------------------------------------------
// Expenses — list, filters, CRUD-ish (create / approve / reject / resubmit /
// edit / void / unflag), per-entity audit log, CSV export.
// ---------------------------------------------------------------------------

export type ExpenseStatus = 'pending' | 'approved' | 'rejected';

/** Status filter values accepted by the list endpoint — includes derived/virtual ones. */
export type ExpenseStatusFilter =
  | ''
  | ExpenseStatus
  | 'flagged'
  | 'voided'
  | 'edited'
  | 'my_pending'
  | 'my_rejected';

export type ExpenseListItem = {
  id: number;
  account_id: number;
  expense_date: string;
  amount: number | string;
  category_id: number;
  paid_from_pool_id: number | null;
  for_branch_id: number | null;
  is_for_general: boolean | number;
  payment_method_id: number;
  vendor_id: number | null;
  staff_id: number | null;
  description: string;
  reference_no: string | null;
  attachment_url: string | null;
  notes: string | null;
  status: ExpenseStatus;
  is_flagged: boolean | number;
  flag_reason: string | null;
  rejection_reason: string | null;
  edit_reason: string | null;
  void_reason: string | null;
  voided_at: string | null;
  created_at: string;
  category?: { id: number; name: string } | null;
  paid_from_pool?: { id: number; name: string; type?: string } | null;
  paidFromPool?: { id: number; name: string; type?: string } | null;
  for_branch?: { id: number; name: string } | null;
  forBranch?: { id: number; name: string } | null;
  payment_method?: { id: number; name: string } | null;
  paymentMethod?: { id: number; name: string } | null;
  vendor?: { id: number; name: string } | null;
  staff?: { id: number; name: string } | null;
  creator?: { id: number; name: string } | null;
  verifier?: { id: number; name: string } | null;
  /** Server returns the most recent edit-log row when the expense has been edited. */
  last_edit_log?: { id: number; user?: { id: number; name: string } | null; changes?: unknown; created_at?: string } | null;
  lastEditLog?: { id: number; user?: { id: number; name: string } | null; changes?: unknown; created_at?: string } | null;
};

export type ExpenseStatusCounts = {
  pending: number;
  approved: number;
  rejected: number;
  flagged: number;
};

export type ExpenseListFilters = {
  status?: ExpenseStatusFilter;
  branch_id?: number | 'general' | '';
  pool_id?: number | '';
  category_id?: number | '';
  date_from?: string;
  date_to?: string;
  flagged?: 0 | 1;
  voided?: 0 | 1;
  search?: string;
};

export type ExpenseListResponse = {
  data: ExpenseListItem[];
  meta: { current_page: number; last_page: number; per_page: number; total: number };
  status_counts: ExpenseStatusCounts;
};

/** Fetch a page of expenses. Server returns the envelope { data, meta, status_counts } at top level. */
export async function fetchExpenses(
  filters: ExpenseListFilters,
  page: number,
  perPage: number,
  signal?: AbortSignal,
): Promise<ExpenseListResponse> {
  const params = new URLSearchParams();
  params.set('page', String(page));
  params.set('per_page', String(perPage));
  for (const [k, v] of Object.entries(filters)) {
    if (v == null || v === '') continue;
    params.set(k, String(v));
  }
  // The expenses endpoint returns the envelope with sibling `meta` +
  // `status_counts` outside of `data`, so use raw mode.
  const raw = await api.get<{
    success: boolean;
    data: ExpenseListItem[];
    meta: ExpenseListResponse['meta'];
    status_counts: ExpenseStatusCounts;
  }>(`/api/cashflow/expenses/data?${params.toString()}`, { signal, raw: true });
  return {
    data: raw.data ?? [],
    meta: raw.meta ?? { current_page: page, last_page: 1, per_page: perPage, total: 0 },
    status_counts: raw.status_counts ?? { pending: 0, approved: 0, rejected: 0, flagged: 0 },
  };
}

export type ExpenseFormBranch = { id: number; name: string };
export type ExpenseFormVendor = { id: number; name: string; cached_balance?: number | string };
export type ExpenseFormStaff = { id: number; name: string };

export type ExpenseFormData = {
  pools: CashFlowPoolDetailed[];
  categories: CashFlowCategory[];
  branches: ExpenseFormBranch[];
  payment_modes: CashFlowPaymentMode[];
  vendors: ExpenseFormVendor[];
  staff: ExpenseFormStaff[];
  /** PKR amount above which an expense needs admin approval (`pending` status). */
  threshold: number;
};

export async function fetchExpenseFormData(signal?: AbortSignal): Promise<ExpenseFormData> {
  return api.get<ExpenseFormData>('/api/cashflow/expenses/form-data', { signal });
}

export type ExpenseCreateInput = {
  expense_date: string;
  amount: number;
  category_id: number;
  paid_from_pool_id?: number | null;
  for_branch_id?: number | null;
  is_for_general?: boolean;
  payment_method_id: number;
  vendor_id?: number | null;
  staff_id?: number | null;
  description: string;
  reference_no?: string | null;
  attachment_url?: string | null;
  notes?: string | null;
};

export async function createExpense(input: ExpenseCreateInput): Promise<ExpenseListItem> {
  return api.post<ExpenseListItem>('/api/cashflow/expenses/store', input);
}

export type ExpenseUpdateInput = ExpenseCreateInput & { edit_reason: string };

export async function adminEditExpense(id: number, input: ExpenseUpdateInput): Promise<ExpenseListItem> {
  return api.post<ExpenseListItem>(`/api/cashflow/expenses/${id}/edit`, input);
}

export async function approveExpense(id: number): Promise<void> {
  await api.post<unknown>(`/api/cashflow/expenses/${id}/approve`);
}

export async function rejectExpense(id: number, reason: string): Promise<void> {
  await api.post<unknown>(`/api/cashflow/expenses/${id}/reject`, { rejection_reason: reason });
}

export async function resubmitExpense(id: number, payload: Partial<ExpenseCreateInput>): Promise<void> {
  await api.post<unknown>(`/api/cashflow/expenses/${id}/resubmit`, payload);
}

export async function voidExpense(id: number, reason: string): Promise<void> {
  await api.post<unknown>(`/api/cashflow/expenses/${id}/void`, { void_reason: reason });
}

export async function unflagExpense(id: number): Promise<void> {
  await api.post<unknown>(`/api/cashflow/expenses/${id}/unflag`);
}

export type CashflowAuditEntry = {
  id: number;
  action: string;
  entity_type: string;
  entity_id: number;
  old_values: unknown;
  new_values: unknown;
  reason: string | null;
  created_at: string;
  user?: { id: number; name: string } | null;
};

export async function fetchExpenseAudit(id: number, signal?: AbortSignal): Promise<CashflowAuditEntry[]> {
  return api.get<CashflowAuditEntry[]>(`/api/cashflow/expenses/${id}/audit`, { signal });
}

// ---------------------------------------------------------------------------
// Transfers — pool-to-pool money movements. Methods limited to physical_cash
// or bank_deposit. Edit requires an `edit_reason` (5-50 chars). Void requires
// a `void_reason` (5-100 chars). Backend dates >= 7 days ago.
// ---------------------------------------------------------------------------

export type TransferMethod = 'physical_cash' | 'bank_deposit';

export type CashTransferItem = {
  id: number;
  account_id: number;
  transfer_date: string;
  amount: number | string;
  from_pool_id: number;
  to_pool_id: number;
  method: TransferMethod;
  reference_no: string | null;
  attachment_url: string | null;
  description: string | null;
  voided_at: string | null;
  voided_by: number | null;
  void_reason: string | null;
  edit_reason: string | null;
  created_at: string;
  from_pool?: { id: number; name: string; type?: string; location?: { id: number; name: string } | null } | null;
  to_pool?: { id: number; name: string; type?: string; location?: { id: number; name: string } | null } | null;
  fromPool?: { id: number; name: string; type?: string; location?: { id: number; name: string } | null } | null;
  toPool?: { id: number; name: string; type?: string; location?: { id: number; name: string } | null } | null;
  creator?: { id: number; name: string } | null;
};

export type TransferListFilters = {
  date_from?: string;
  date_to?: string;
  pool_id?: number;
  method?: TransferMethod;
  search?: string;
};

export type TransferListResponse = {
  data: CashTransferItem[];
  meta: { current_page: number; last_page: number; per_page: number; total: number };
};

export async function fetchTransfers(
  filters: TransferListFilters,
  page: number,
  perPage: number,
  signal?: AbortSignal,
): Promise<TransferListResponse> {
  const params = new URLSearchParams();
  params.set('page', String(page));
  params.set('per_page', String(perPage));
  for (const [k, v] of Object.entries(filters)) {
    if (v == null || v === '') continue;
    params.set(k, String(v));
  }
  const raw = await api.get<{
    success: boolean;
    data: CashTransferItem[];
    meta: TransferListResponse['meta'];
  }>(`/api/cashflow/transfers/data?${params.toString()}`, { signal, raw: true });
  return {
    data: raw.data ?? [],
    meta: raw.meta ?? { current_page: page, last_page: 1, per_page: perPage, total: 0 },
  };
}

export type TransferCreateInput = {
  transfer_date: string;
  amount: number;
  from_pool_id: number;
  to_pool_id: number;
  method: TransferMethod;
  reference_no?: string | null;
  attachment_url: string;
  description?: string | null;
};

export async function createTransfer(input: TransferCreateInput): Promise<CashTransferItem> {
  return api.post<CashTransferItem>('/api/cashflow/transfers/store', input);
}

export type TransferUpdateInput = {
  amount: number;
  from_pool_id: number;
  to_pool_id: number;
  method: TransferMethod;
  attachment_url: string;
  description?: string | null;
  edit_reason: string;
};

export async function editTransfer(id: number, input: TransferUpdateInput): Promise<CashTransferItem> {
  return api.post<CashTransferItem>(`/api/cashflow/transfers/${id}/edit`, input);
}

export async function voidTransfer(id: number, reason: string): Promise<void> {
  await api.post<unknown>(`/api/cashflow/transfers/${id}/void`, { void_reason: reason });
}

export async function fetchTransferAudit(id: number, signal?: AbortSignal): Promise<CashflowAuditEntry[]> {
  return api.get<CashflowAuditEntry[]>(`/api/cashflow/transfers/${id}/audit`, { signal });
}

// ---------------------------------------------------------------------------
// Vendors — full surface. Split-pane UI: list + overview/ledger.
// ---------------------------------------------------------------------------

export type VendorPaymentTerms = 'upfront' | 'net_7' | 'net_15' | 'net_30' | 'custom';

export type CashFlowVendor = {
  id: number;
  account_id: number;
  name: string;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  payment_terms: VendorPaymentTerms;
  category: string | null;
  category_id: number | null;
  opening_balance: number | string;
  cached_balance: number | string;
  is_active: number | boolean;
  notes: string | null;
  created_by: number | null;
  created_at: string;
  creator?: { id: number; name: string } | null;
};

export type VendorListFilters = {
  search?: string;
  is_active?: '0' | '1' | '';
  sort?: 'name' | 'outstanding_desc' | 'outstanding_asc';
};

export type VendorListResponse = {
  data: CashFlowVendor[];
  meta: { current_page: number; last_page: number; per_page: number; total: number };
};

export async function fetchVendors(
  filters: VendorListFilters,
  page: number,
  perPage: number,
  signal?: AbortSignal,
): Promise<VendorListResponse> {
  const params = new URLSearchParams();
  params.set('page', String(page));
  params.set('per_page', String(perPage));
  for (const [k, v] of Object.entries(filters)) {
    if (v == null || v === '') continue;
    params.set(k, String(v));
  }
  const raw = await api.get<{
    success: boolean;
    data: CashFlowVendor[];
    meta: VendorListResponse['meta'];
  }>(`/api/cashflow/vendors/data?${params.toString()}`, { signal, raw: true });
  return {
    data: raw.data ?? [],
    meta: raw.meta ?? { current_page: page, last_page: 1, per_page: perPage, total: 0 },
  };
}

export type VendorTransactionType = 'purchase' | 'payment';
export type VendorTransactionStatus = 'ordered' | 'delivered';

export type VendorTransaction = {
  id: number;
  vendor_id: number;
  type: VendorTransactionType;
  status: VendorTransactionStatus;
  amount: number | string;
  description: string | null;
  reference_no: string | null;
  attachment_url: string | null;
  transaction_date: string | null;
  is_for_general: boolean | number | null;
  for_branch_id: number | null;
  expense_id: number | null;
  created_at: string;
  creator?: { id: number; name: string } | null;
  vendor?: { id: number; name: string } | null;
  for_branch?: { id: number; name: string } | null;
  forBranch?: { id: number; name: string } | null;
  expense?: { id: number; description: string; expense_date: string; attachment_url: string | null } | null;
};

export type VendorTransactionPaginator = {
  data: VendorTransaction[];
  current_page: number;
  last_page: number;
  per_page: number;
  total: number;
};

export type VendorOverview = {
  total_opening_balance: number;
  total_outstanding: number;
  vendor_count: number;
  vendors_with_balance: number;
  month_purchases: number;
  month_payments: number;
  recent_purchases: VendorTransactionPaginator;
  recent_payments: VendorTransactionPaginator;
  active_vendors: Array<{ id: number; name: string }>;
};

export type VendorOverviewParams = {
  purchase_page?: number;
  payment_page?: number;
  purchase_status?: VendorTransactionStatus;
  payment_vendor_id?: number;
};

export async function fetchVendorsOverview(params: VendorOverviewParams, signal?: AbortSignal): Promise<VendorOverview> {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v == null) continue;
    const s = String(v);
    if (s === '') continue;
    sp.set(k, s);
  }
  return api.get<VendorOverview>(`/api/cashflow/vendors/overview?${sp.toString()}`, { signal });
}

export type VendorLedgerLine = VendorTransaction & {
  /** Server-computed running balance for ledger rows (post this transaction, in DESC iteration). */
  running_balance?: number;
};

export type VendorLedgerResponse = {
  vendor: CashFlowVendor;
  opening_balance: number;
  closing_balance: number;
  period_purchases: number;
  period_payments: number;
  period_count: number;
  date_from: string;
  date_to: string;
  transactions: {
    data: VendorLedgerLine[];
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
  };
};

export async function fetchVendorLedger(
  vendorId: number,
  filters: { type?: VendorTransactionType; date_from?: string; date_to?: string; status?: VendorTransactionStatus; per_page?: number; page?: number },
  signal?: AbortSignal,
): Promise<VendorLedgerResponse> {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) {
    if (v == null || v === '') continue;
    sp.set(k, String(v));
  }
  return api.get<VendorLedgerResponse>(`/api/cashflow/vendors/${vendorId}/ledger?${sp.toString()}`, { signal });
}

export type VendorUpsertInput = {
  name: string;
  contact_person: string;
  phone: string;
  email?: string | null;
  address?: string | null;
  payment_terms?: VendorPaymentTerms;
  category_id: number;
  opening_balance?: number;
  notes?: string | null;
  is_active?: 0 | 1 | boolean;
};

export async function createVendor(input: VendorUpsertInput): Promise<CashFlowVendor> {
  return api.post<CashFlowVendor>('/api/cashflow/vendors/store', input);
}

export async function updateVendor(id: number, input: Partial<VendorUpsertInput>): Promise<CashFlowVendor> {
  return api.post<CashFlowVendor>(`/api/cashflow/vendors/${id}/update`, input);
}

export async function toggleVendorActive(id: number): Promise<CashFlowVendor> {
  return api.post<CashFlowVendor>(`/api/cashflow/vendors/${id}/toggle`);
}

export type VendorPurchaseInput = {
  amount: number;
  description: string;
  reference_no?: string | null;
  attachment_url?: string | null;
  transaction_date: string;
  is_for_general?: boolean;
  for_branch_id?: number | null;
  status: VendorTransactionStatus;
};

export async function recordVendorPurchase(vendorId: number, input: VendorPurchaseInput): Promise<VendorTransaction> {
  return api.post<VendorTransaction>(`/api/cashflow/vendors/${vendorId}/purchase`, input);
}

export async function updateVendorTransaction(
  vendorId: number,
  txId: number,
  input: VendorPurchaseInput,
): Promise<VendorTransaction> {
  return api.post<VendorTransaction>(`/api/cashflow/vendors/${vendorId}/transactions/${txId}/update`, input);
}

export async function deliverVendorTransaction(
  vendorId: number,
  txId: number,
  attachmentUrl: string,
): Promise<VendorTransaction> {
  return api.post<VendorTransaction>(`/api/cashflow/vendors/${vendorId}/transactions/${txId}/deliver`, {
    attachment_url: attachmentUrl,
  });
}

export async function deleteVendorTransaction(vendorId: number, txId: number): Promise<void> {
  await api.post<unknown>(`/api/cashflow/vendors/${vendorId}/transactions/${txId}/delete`);
}

export async function fetchVendorTransactionAudit(
  vendorId: number,
  txId: number,
  signal?: AbortSignal,
): Promise<CashflowAuditEntry[]> {
  return api.get<CashflowAuditEntry[]>(
    `/api/cashflow/vendors/${vendorId}/transactions/${txId}/audit`,
    { signal },
  );
}

// Vendor requests — submitted by users without `cashflow_vendor_create`,
// approved/dismissed by admins.
export type VendorRequest = {
  id: number;
  account_id: number;
  name: string;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  reason: string | null;
  status: 'pending' | 'approved' | 'dismissed';
  admin_notes: string | null;
  created_by: number | null;
  created_at: string;
  creator?: { id: number; name: string } | null;
};

export async function fetchVendorRequests(
  status: 'pending' | 'approved' | 'dismissed' | '' = '',
  signal?: AbortSignal,
): Promise<{ data: VendorRequest[]; meta: { current_page: number; last_page: number; per_page: number; total: number } }> {
  const sp = new URLSearchParams();
  if (status) sp.set('status', status);
  const raw = await api.get<{
    data: VendorRequest[];
    meta: { current_page: number; last_page: number; per_page: number; total: number };
  }>(`/api/cashflow/vendor-requests/data?${sp.toString()}`, { signal, raw: true });
  return {
    data: raw.data ?? [],
    meta: raw.meta ?? { current_page: 1, last_page: 1, per_page: 25, total: 0 },
  };
}

/**
 * Vendor-suggestion submission. Mirrors `StoreVendorSuggestionRequest` —
 * required: name, contact_person, phone, payment_terms, category_id; the
 * rest are optional. The shape intentionally matches the regular vendor
 * form so a non-creator user fills out the same dialog.
 */
export type VendorRequestInput = {
  name: string;
  contact_person: string;
  phone: string;
  email?: string | null;
  payment_terms: VendorPaymentTerms;
  category_id: number;
  opening_balance?: number | null;
  address?: string | null;
  notes?: string | null;
};

export async function createVendorRequest(input: VendorRequestInput): Promise<VendorRequest> {
  return api.post<VendorRequest>('/api/cashflow/vendor-requests/store', input);
}

export async function approveVendorRequest(id: number): Promise<VendorRequest> {
  return api.post<VendorRequest>(`/api/cashflow/vendor-requests/${id}/approve`);
}

export async function dismissVendorRequest(id: number, adminNotes?: string): Promise<VendorRequest> {
  return api.post<VendorRequest>(`/api/cashflow/vendor-requests/${id}/dismiss`, {
    admin_notes: adminNotes ?? null,
  });
}

// ---------------------------------------------------------------------------
// Staff Advances & Returns — money fronted to staff members from a pool, and
// the corresponding returns/expense settlements. Backend mirrors the legacy
// `/admin/cashflow/staff` view: summary card per staff, ledger drill-down,
// advance/return create + void, plus per-entity audit trail.
// ---------------------------------------------------------------------------

export type StaffSummaryRow = {
  user_id: number;
  name: string;
  is_advance_eligible: number | boolean;
  total_advances: number;
  total_returns: number;
  total_expenses: number;
  outstanding: number;
};

export async function fetchStaffSummary(signal?: AbortSignal): Promise<StaffSummaryRow[]> {
  return api.get<StaffSummaryRow[]>('/api/cashflow/staff/summary', { signal });
}

export type StaffActivityItem = {
  id: number;
  description: string | null;
  staff_name: string | null;
  pool_name: string | null;
  amount: number;
  date: string | null;
};

export type StaffRecentActivity = {
  advances: StaffActivityItem[];
  returns: StaffActivityItem[];
};

export async function fetchStaffRecentActivity(signal?: AbortSignal): Promise<StaffRecentActivity> {
  return api.get<StaffRecentActivity>('/api/cashflow/staff/recent-activity', { signal });
}

export type StaffAdvanceItem = {
  id: number;
  account_id: number;
  user_id: number;
  pool_id: number;
  amount: number | string;
  description: string | null;
  voided_at: string | null;
  voided_by: number | null;
  void_reason: string | null;
  edit_reason: string | null;
  created_at: string;
  pool?: { id: number; name: string } | null;
  creator?: { id: number; name: string } | null;
};

export type StaffReturnItem = {
  id: number;
  account_id: number;
  user_id: number;
  pool_id: number;
  amount: number | string;
  description: string | null;
  voided_at: string | null;
  voided_by: number | null;
  void_reason: string | null;
  created_at: string;
  pool?: { id: number; name: string } | null;
  creator?: { id: number; name: string } | null;
};

/** Expense rows attributed to a staff member (i.e. cash they fronted). */
export type StaffExpenseItem = {
  id: number;
  expense_date: string;
  amount: number | string;
  description: string;
  status: 'pending' | 'approved' | 'rejected';
  voided_at: string | null;
  category?: { id: number; name: string } | null;
  creator?: { id: number; name: string } | null;
};

export type StaffLedger = {
  user: { id: number; name: string; is_advance_eligible: number | boolean };
  advances: StaffAdvanceItem[];
  returns: StaffReturnItem[];
  expenses: StaffExpenseItem[];
  total_advances: number;
  total_returns: number;
  total_expenses: number;
  outstanding: number;
};

export async function fetchStaffLedger(userId: number, signal?: AbortSignal): Promise<StaffLedger> {
  return api.get<StaffLedger>(`/api/cashflow/staff/${userId}/ledger`, { signal });
}

export type EligibleStaffForAdvance = {
  id: number;
  name: string;
  outstanding: number;
};

export async function fetchEligibleStaffForAdvance(signal?: AbortSignal): Promise<EligibleStaffForAdvance[]> {
  return api.get<EligibleStaffForAdvance[]>('/api/cashflow/staff/eligible', { signal });
}

export type StaffAdvanceInput = {
  user_id: number;
  pool_id: number;
  amount: number;
  description?: string | null;
};

export async function createStaffAdvance(input: StaffAdvanceInput): Promise<StaffAdvanceItem> {
  return api.post<StaffAdvanceItem>('/api/cashflow/staff/advance/store', input);
}

export type StaffAdvanceUpdateInput = {
  amount: number;
  pool_id: number;
  description?: string | null;
  edit_reason: string;
};

export async function updateStaffAdvance(id: number, input: StaffAdvanceUpdateInput): Promise<StaffAdvanceItem> {
  return api.post<StaffAdvanceItem>(`/api/cashflow/staff/advance/${id}/update`, input);
}

export async function voidStaffAdvance(id: number, reason: string): Promise<void> {
  await api.post<unknown>(`/api/cashflow/staff/advance/${id}/void`, { void_reason: reason });
}

export async function fetchStaffAdvanceAudit(id: number, signal?: AbortSignal): Promise<CashflowAuditEntry[]> {
  return api.get<CashflowAuditEntry[]>(`/api/cashflow/staff/advance/${id}/audit`, { signal });
}

export type StaffReturnInput = {
  user_id: number;
  pool_id: number;
  amount: number;
  description?: string | null;
};

export async function createStaffReturn(input: StaffReturnInput): Promise<StaffReturnItem> {
  return api.post<StaffReturnItem>('/api/cashflow/staff/return/store', input);
}

export async function voidStaffReturn(id: number, reason: string): Promise<void> {
  await api.post<unknown>(`/api/cashflow/staff/return/${id}/void`, { void_reason: reason });
}

export async function fetchStaffReturnAudit(id: number, signal?: AbortSignal): Promise<CashflowAuditEntry[]> {
  return api.get<CashflowAuditEntry[]>(`/api/cashflow/staff/return/${id}/audit`, { signal });
}

// Vendor form-data lookup — categories with vendor_emphasis enabled.
// The backend returns { vendor_categories: [...] }; remap to `categories`
// so the client side stays consistent with other form-data shapes.
export type VendorFormData = {
  categories: Array<{ id: number; name: string }>;
};

export async function fetchVendorFormData(signal?: AbortSignal): Promise<VendorFormData> {
  const raw = await api.get<{ vendor_categories?: Array<{ id: number; name: string }>; categories?: Array<{ id: number; name: string }> }>(
    '/api/cashflow/vendors/form-data',
    { signal },
  );
  return { categories: raw.vendor_categories ?? raw.categories ?? [] };
}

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

/**
 * Accountant-action counters shown as the colored tile row on the
 * dashboard. Field names mirror DashboardService::getPendingActions on
 * the backend so we don't drift if a new tile is added later.
 */
export type PendingActions = {
  pending_expenses: number;
  flagged_entries: number;
  no_receipt_count: number;
  today_total: number;
  mtd_total: number;
  advances_outstanding: number;
};

/**
 * Single row of the "Pending Approval" table. Matches the slim column
 * set returned by DashboardService::getPendingExpensesList — full
 * expense details (pool, branch, etc.) live on /api/cashflow/expenses
 * and aren't repeated here.
 */
export type PendingExpenseListItem = {
  id: number;
  expense_date: string;
  amount: number | string;
  description: string | null;
  category_id: number;
  attachment_url: string | null;
  created_by: number;
  category?: { id: number; name: string } | null;
  creator?: { id: number; name: string } | null;
};

/** One slice of `getCategoryBreakdown` — drives the donut chart. */
export type CategoryBreakdownPoint = {
  category: string;
  total: number | string;
  count: number;
};

/** Vendors due within 7 days or already overdue. */
export type VendorDueSoon = {
  id: number;
  name: string;
  balance: number;
  payment_terms: string;
  due_date: string;
  days_until_due: number;
  is_overdue: boolean;
};

/** Per-staff outstanding advances (advances - expenses - returns). */
export type StaffAdvanceOutstanding = {
  user_id: number;
  name: string;
  outstanding: number;
  days_since_last: number;
  /** Backend bucket: green/amber/red, scaled by `advance_aging_days` setting. */
  aging: 'green' | 'amber' | 'red';
};

/** Slim row for the recent-staff-expenses panel. */
export type StaffExpenseRow = {
  id: number;
  expense_date: string;
  amount: number | string;
  description: string | null;
  staff_id: number;
  category_id: number;
  status: ExpenseStatus;
  staff?: { id: number; name: string } | null;
  category?: { id: number; name: string } | null;
};

/** Flagged-entries panel row. */
export type FlaggedEntryRow = {
  id: number;
  expense_date: string;
  amount: number | string;
  description: string | null;
  flag_reason: string | null;
  category?: { id: number; name: string } | null;
  creator?: { id: number; name: string } | null;
};

/** Most-recent expenses panel row. */
export type RecentEntryRow = {
  id: number;
  expense_date: string;
  amount: number | string;
  description: string | null;
  category_id: number;
  paid_from_pool_id: number | null;
  for_branch_id: number | null;
  created_by: number;
  category?: { id: number; name: string } | null;
  pool?: { id: number; name: string } | null;
  creator?: { id: number; name: string } | null;
};

export type CashFlowDashboardWidgets = {
  pending_actions: PendingActions;
  pending_expenses: PendingExpenseListItem[];
  category_breakdown: CategoryBreakdownPoint[];
  vendor_due_soon: VendorDueSoon[];
  staff_advances: StaffAdvanceOutstanding[];
  staff_expenses: StaffExpenseRow[];
  flagged_entries: FlaggedEntryRow[];
  recent_entries: RecentEntryRow[];
};

const EMPTY_PENDING_ACTIONS: PendingActions = {
  pending_expenses: 0,
  flagged_entries: 0,
  no_receipt_count: 0,
  today_total: 0,
  mtd_total: 0,
  advances_outstanding: 0,
};

/**
 * Widgets endpoint — every dashboard slice the page renders below the
 * snapshot. Backend reuses the same DashboardService methods the legacy
 * `dashboard/data` endpoint uses, projected down to just what this view
 * needs. Kept separate from /snapshot so the top of the page can paint
 * while these heavier aggregations stream in.
 */
export async function fetchCashFlowDashboardWidgets(
  signal?: AbortSignal,
): Promise<CashFlowDashboardWidgets> {
  const data = await api.get<Partial<CashFlowDashboardWidgets>>(
    '/api/cashflow/dashboard/widgets',
    { signal },
  );
  return {
    pending_actions: data.pending_actions ?? EMPTY_PENDING_ACTIONS,
    pending_expenses: data.pending_expenses ?? [],
    category_breakdown: data.category_breakdown ?? [],
    vendor_due_soon: data.vendor_due_soon ?? [],
    staff_advances: data.staff_advances ?? [],
    staff_expenses: data.staff_expenses ?? [],
    flagged_entries: data.flagged_entries ?? [],
    recent_entries: data.recent_entries ?? [],
  };
}

// ---------------------------------------------------------------------------
// Reconciliation widget — admin-only, on-demand.
// ---------------------------------------------------------------------------

export type ReconciliationResult = {
  cached_total: number;
  calculated_total: number;
  opening_balances?: number;
  patient_payments?: number;
  patient_refunds?: number;
  total_expenses?: number;
  /** cached - calculated; positive means caches over-state, negative under-state. */
  discrepancy?: number;
  /** Optional per-pool breakdown when present. */
  pools?: Array<{
    pool_id: number;
    name: string;
    cached_balance: number;
    calculated_balance: number;
    discrepancy: number;
  }>;
  [key: string]: unknown;
};

export async function runCashFlowReconciliation(
  signal?: AbortSignal,
): Promise<ReconciliationResult> {
  return api.get<ReconciliationResult>(
    '/api/cashflow/dashboard/reconciliation',
    { signal },
  );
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


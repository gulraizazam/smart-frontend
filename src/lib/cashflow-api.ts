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
// Period locks — admin-only month/year closures that block backdated writes.
// `PeriodLockService::getLocks` returns the rows with `lockedByUser` and
// `unlockedByUser` relations eager-loaded.
// ---------------------------------------------------------------------------

export type PeriodLock = {
  id: number;
  account_id: number;
  month: number;
  year: number;
  locked_by: number;
  locked_at?: string | null;
  unlocked_by: number | null;
  unlocked_at: string | null;
  unlock_reason: string | null;
  /** JSON column: balance snapshot at lock-time. Shape varies; treat as opaque. */
  balance_snapshot: unknown;
  created_at: string;
  updated_at: string;
  lockedByUser?: { id: number; name: string } | null;
  unlockedByUser?: { id: number; name: string } | null;
};

export async function fetchPeriodLocks(signal?: AbortSignal): Promise<PeriodLock[]> {
  return api.get<PeriodLock[]>('/api/cashflow/period-locks/data', { signal });
}

export async function lockPeriod(month: number, year: number): Promise<PeriodLock> {
  return api.post<PeriodLock>('/api/cashflow/period-locks/lock', { month, year });
}

export async function unlockPeriod(id: number, reason: string): Promise<PeriodLock> {
  return api.post<PeriodLock>(`/api/cashflow/period-locks/${id}/unlock`, { reason });
}

// ---------------------------------------------------------------------------
// Module-wide audit log — paginated viewer on the Settings page. Per-entity
// audit dialogs use the dedicated `/expenses/{id}/audit` etc routes; this is
// the cross-entity admin viewer.
// ---------------------------------------------------------------------------

/** Subset of the response shape returned by `CashFlowSettingsController::auditLogs`. */
export type CashflowAuditLogsResponse = {
  data: CashflowAuditEntry[];
  meta: { current_page: number; last_page: number; per_page: number; total: number };
};

export type CashflowAuditLogFilters = {
  entity_type?: string;
  action?: string;
};

export async function fetchCashflowAuditLogs(
  filters: CashflowAuditLogFilters,
  page: number,
  perPage: number,
  signal?: AbortSignal,
): Promise<CashflowAuditLogsResponse> {
  const params = new URLSearchParams();
  params.set('page', String(page));
  params.set('per_page', String(perPage));
  if (filters.entity_type) params.set('entity_type', filters.entity_type);
  if (filters.action) params.set('action', filters.action);
  // The audit-logs endpoint returns the envelope with `meta` sibling outside
  // of `data` (same shape as expenses list). Use raw mode so api.ts doesn't
  // strip the meta block.
  const raw = await api.get<{
    success: boolean;
    data: CashflowAuditEntry[];
    meta: CashflowAuditLogsResponse['meta'];
  }>(`/api/cashflow/settings/audit-logs?${params.toString()}`, { signal, raw: true });
  return { data: raw.data, meta: raw.meta };
}

// ---------------------------------------------------------------------------
// Expenses — list, filters, CRUD-ish (create / approve / reject / resubmit /
// edit / void / unflag), per-entity audit log, CSV export.
// ---------------------------------------------------------------------------

export type ExpenseStatus = 'pending' | 'approved' | 'rejected';

/**
 * Status filter values accepted by the list endpoint — real statuses plus
 * the derived/virtual ones (flagged/voided/edited). Personal "my_pending" /
 * "my_rejected" pseudo-statuses were retired 2026-05-13 alongside the
 * chips that exposed them.
 */
// Status filter values used by the list query. `''` = all rows;
// `'flagged' | 'voided'` are derived flags rather than the row's
// `status` column. The base `ExpenseStatus` enum members
// ('approved' | 'pending' | 'rejected') all carry meaning in the
// reject/approve cycle (reinstated 2026-05-14 under Model B —
// status reflects record-validity, no balance impact except via void).
export type ExpenseStatusFilter =
  | ''
  | ExpenseStatus
  | 'flagged'
  | 'voided'
  /** `flag:<reason>` drills into a specific flag rule (e.g.
   *  `flag:No invoice`). Backend matches `flag_reason LIKE '%<reason>%'`
   *  scoped to flagged + non-voided rows. */
  | `flag:${string}`;

/**
 * Flag-reason chips shown in the quick-filter rail. This is the
 * CURATED subset of `ExpenseService::checkAndFlag()`'s 9 rules — the
 * other 5 (Above threshold, Duplicate description, Voided twin,
 * Vendor overpaid, Pool negative) still tag rows and surface in the
 * per-row flag badge, they just don't get a top-level chip.
 *
 * Order matters — chips render left-to-right in this sequence.
 */
export const FLAG_REASONS = [
  'No invoice',
  'Reused receipt',
  'Duplicate vendor + amount',
  'Vendor missing',
] as const;
export type FlagReason = typeof FLAG_REASONS[number];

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
  /** Uploaded receipts/invoices (R2-backed). Legacy rows use `attachment_url` instead and have an empty list here. */
  attachments?: ExpenseAttachment[];
};

/**
 * One uploaded receipt/invoice attached to a payment. The list endpoint
 * returns the bare metadata; signed download URLs are minted on demand
 * via `getExpenseAttachmentSignedUrl()` so the URLs stay short-lived.
 */
export type ExpenseAttachment = {
  id: number;
  expense_id: number | null;
  file_name: string;
  file_size: number;
  mime_type: string;
  sha256: string;
  uploaded_at?: string;
};

/**
 * Response shape from POST /attachments. The server bakes a 15-min
 * signed URL into the response so the SPA can render an instant
 * preview without a second round-trip.
 */
export type UploadAttachmentResponse = ExpenseAttachment & {
  signed_url: string;
  signed_url_expires_at: string;
};

export type SignedUrlResponse = {
  url: string;
  expires_at: string;
};

/**
 * Upload one invoice/receipt file. `expense_id` is optional — the SPA
 * uploads while the form is still being filled, then passes the
 * returned IDs along when the expense is finally saved.
 */
export async function uploadExpenseAttachment(
  file: File,
  expenseId?: number,
  signal?: AbortSignal,
): Promise<UploadAttachmentResponse> {
  const fd = new FormData();
  fd.append('file', file);
  if (expenseId) fd.append('expense_id', String(expenseId));
  return api.post<UploadAttachmentResponse>(
    '/api/cashflow/expenses/attachments',
    fd,
    { signal },
  );
}

/** Fresh 15-min signed URL for previewing/downloading an attachment. */
export async function getExpenseAttachmentSignedUrl(
  id: number,
  signal?: AbortSignal,
): Promise<SignedUrlResponse> {
  return api.get<SignedUrlResponse>(
    `/api/cashflow/expenses/attachments/${id}/signed-url`,
    { signal },
  );
}

/** Soft-delete an attachment (R2 blob stays per keep-forever policy). */
export async function deleteExpenseAttachment(id: number): Promise<void> {
  await api.delete<unknown>(`/api/cashflow/expenses/attachments/${id}`);
}

// ─── Cash-transfer attachments (pool→pool movements, post 2026-05-15) ───
// Direct mirror of the expense attachment endpoints. Same R2 bucket;
// the controller dedups across both sides via SHA. New transfers bind
// uploaded IDs in the create payload's `attachment_ids[]`; legacy rows
// keep rendering `attachment_url` (drive link) alongside.

export type MovementAttachment = {
  id: number;
  cash_transfer_id: number | null;
  file_name: string;
  file_size: number;
  mime_type: string;
  sha256: string;
  uploaded_at?: string;
};

export type UploadMovementAttachmentResponse = MovementAttachment & {
  signed_url: string;
  signed_url_expires_at: string;
};

export async function uploadMovementAttachment(
  file: File,
  signal?: AbortSignal,
): Promise<UploadMovementAttachmentResponse> {
  const fd = new FormData();
  fd.append('file', file);
  return api.post<UploadMovementAttachmentResponse>(
    '/api/cashflow/movements/attachments',
    fd,
    { signal },
  );
}

export async function getMovementAttachmentSignedUrl(
  id: number,
  signal?: AbortSignal,
): Promise<SignedUrlResponse> {
  return api.get<SignedUrlResponse>(
    `/api/cashflow/movements/attachments/${id}/signed-url`,
    { signal },
  );
}

export async function deleteMovementAttachment(id: number): Promise<void> {
  await api.delete<unknown>(`/api/cashflow/movements/attachments/${id}`);
}

// ─── Vendor transaction attachments (purchases / payments, 2026-05-17) ───
// Exact mirror of the expense / cash-transfer attachment endpoints. Same
// private `invoices` R2 bucket, same content-addressed dedup. Purchases
// bind uploaded IDs via the create/update payload's `attachment_ids[]`;
// deliver binds them too. Legacy rows keep rendering `attachment_url`.

export type VendorTransactionAttachment = {
  id: number;
  vendor_transaction_id: number | null;
  file_name: string;
  file_size: number;
  mime_type: string;
  sha256: string;
  uploaded_at?: string;
};

export type UploadVendorTransactionAttachmentResponse = VendorTransactionAttachment & {
  signed_url: string;
  signed_url_expires_at: string;
};

export async function uploadVendorTransactionAttachment(
  file: File,
  vendorTransactionId?: number,
  signal?: AbortSignal,
): Promise<UploadVendorTransactionAttachmentResponse> {
  const fd = new FormData();
  fd.append('file', file);
  if (vendorTransactionId) fd.append('vendor_transaction_id', String(vendorTransactionId));
  return api.post<UploadVendorTransactionAttachmentResponse>(
    '/api/cashflow/vendors/attachments',
    fd,
    { signal },
  );
}

export async function getVendorTransactionAttachmentSignedUrl(
  id: number,
  signal?: AbortSignal,
): Promise<SignedUrlResponse> {
  return api.get<SignedUrlResponse>(
    `/api/cashflow/vendors/attachments/${id}/signed-url`,
    { signal },
  );
}

export async function deleteVendorTransactionAttachment(id: number): Promise<void> {
  await api.delete<unknown>(`/api/cashflow/vendors/attachments/${id}`);
}

// ─── Staff-side movement attachments (advance / return / handover) ───
// Separate from cash-transfer attachments above — different table,
// polymorphic across the three staff kinds. Same R2 bucket, same
// content-addressed dedup. The kind is set at bind time (server-side)
// based on the source/dest combo of the form being submitted.

export type StaffMovementAttachment = {
  id: number;
  movement_kind: 'staff_advance' | 'staff_return' | 'staff_transfer' | null;
  movement_id: number | null;
  file_name: string;
  file_size: number;
  mime_type: string;
  sha256: string;
  uploaded_at?: string;
};

export type UploadStaffMovementAttachmentResponse = StaffMovementAttachment & {
  signed_url: string;
  signed_url_expires_at: string;
};

export async function uploadStaffMovementAttachment(
  file: File,
  signal?: AbortSignal,
): Promise<UploadStaffMovementAttachmentResponse> {
  const fd = new FormData();
  fd.append('file', file);
  return api.post<UploadStaffMovementAttachmentResponse>(
    '/api/cashflow/movements/staff-attachments',
    fd,
    { signal },
  );
}

export async function getStaffMovementAttachmentSignedUrl(
  id: number,
  signal?: AbortSignal,
): Promise<SignedUrlResponse> {
  return api.get<SignedUrlResponse>(
    `/api/cashflow/movements/staff-attachments/${id}/signed-url`,
    { signal },
  );
}

export async function deleteStaffMovementAttachment(id: number): Promise<void> {
  await api.delete<unknown>(`/api/cashflow/movements/staff-attachments/${id}`);
}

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
  /** Single-row lookup. Used by the view drawer's "jump to matching payment"
   *  affordance on Reused-receipt flags. Server still applies account scoping,
   *  so a foreign ID returns an empty page rather than leaking. */
  id?: number;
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
  /** True when the account has at least one active period lock. Backend rejects
   *  create/edit/void if the chosen `expense_date` falls inside a locked range. */
  has_period_locks?: boolean;
};

export async function fetchExpenseFormData(signal?: AbortSignal): Promise<ExpenseFormData> {
  return api.get<ExpenseFormData>('/api/cashflow/expenses/form-data', { signal });
}

/**
 * Single-row lookup by id. Drives the view drawer's "jump to matching payment"
 * affordance — clicking a `#234` link in a Reused-receipt flag fetches that
 * row and swaps it into the open drawer without ever leaving the page.
 *
 * Returns null when the id doesn't exist (or belongs to a different tenant,
 * which the server scopes out before the query runs).
 */
export async function fetchExpenseById(
  id: number,
  signal?: AbortSignal,
): Promise<ExpenseListItem | null> {
  const resp = await fetchExpenses({ id }, 1, 1, signal);
  return resp.data[0] ?? null;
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
  /** IDs of freshly-uploaded attachments to bind to this expense. */
  attachment_ids?: number[];
  /** Edit only: explicit signal to drop the legacy `attachment_url`. */
  remove_attachment_url?: boolean;
};

export async function createExpense(input: ExpenseCreateInput): Promise<ExpenseListItem> {
  return api.post<ExpenseListItem>('/api/cashflow/expenses/store', input);
}

export type ExpenseUpdateInput = ExpenseCreateInput & { edit_reason: string };

export async function adminEditExpense(id: number, input: ExpenseUpdateInput): Promise<ExpenseListItem> {
  return api.post<ExpenseListItem>(`/api/cashflow/expenses/${id}/edit`, input);
}

export async function voidExpense(id: number, reason: string): Promise<void> {
  await api.post<unknown>(`/api/cashflow/expenses/${id}/void`, { void_reason: reason });
}

/**
 * Reject a payment and send it back to its creator for revisions.
 *
 * Three-state cycle (2026-05-14): admin rejects (pool refunded, record
 * stops counting on the books) → creator's edit moves the row to
 * Pending → admin approves to close the loop. Different from `voidExpense`
 * in that the row stays in the list (with a "Pending" / "Rejected"
 * badge) instead of being terminal.
 */
export async function rejectExpense(id: number, reason: string): Promise<void> {
  await api.post<unknown>(`/api/cashflow/expenses/${id}/reject`, { rejection_reason: reason });
}

/**
 * Approve a Pending payment (the "fixed-and-resubmitted-after-reject"
 * state). Re-debits the pool and flips status back to Approved.
 */
export async function approveExpense(id: number): Promise<void> {
  await api.post<unknown>(`/api/cashflow/expenses/${id}/approve`);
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
// Movements — unified surface over Transfers + StaffAdvances + StaffReturns.
// Phase A: backend dispatches each create to the existing per-kind service,
// so every invariant they enforce (period-lock, eligibility, threshold,
// outstanding cap, attachment, transfer-date window) keeps firing untouched.
// Phase B will add `staff_transfer` kind once `staff_transfers` table ships.
// ---------------------------------------------------------------------------

export type MovementKind = 'transfer' | 'staff_advance' | 'staff_return' | 'staff_transfer';

export type MovementWalletType = 'pool' | 'staff';

export type MovementWallet = {
  type: MovementWalletType;
  id: number;
  name: string;
};

export type Movement = {
  id: number;
  kind: MovementKind;
  /** ISO `YYYY-MM-DD`. */
  date: string;
  amount: number;
  source: MovementWallet;
  dest: MovementWallet;
  description: string | null;
  /** Transfer-only fields. */
  reference_no?: string | null;
  method?: TransferMethod | null;
  attachment_url?: string | null;
  /** Drop-zone attachments (transfers only). Lightweight summary — fetch
   *  a fresh signed URL via `getMovementAttachmentSignedUrl()` to open. */
  attachments?: Array<{
    id: number;
    file_name: string;
    mime_type: string;
    file_size: number;
  }>;
  status: 'active' | 'voided';
  voided_at: string | null;
  void_reason: string | null;
  created_by: number;
  creator?: { id: number; name: string } | null;
  created_at: string;
};

export type MovementListFilters = {
  date_from?: string;
  date_to?: string;
  source_type?: MovementWalletType;
  source_id?: number;
  dest_type?: MovementWalletType;
  dest_id?: number;
  kind?: MovementKind;
  search?: string;
  voided?: 'active' | 'voided';
};

export type MovementListResponse = {
  data: Movement[];
  meta: { current_page: number; last_page: number; per_page: number; total: number };
};

export async function fetchMovements(
  filters: MovementListFilters,
  page: number,
  perPage: number,
  signal?: AbortSignal,
): Promise<MovementListResponse> {
  const params = new URLSearchParams();
  params.set('page', String(page));
  params.set('per_page', String(perPage));
  for (const [k, v] of Object.entries(filters)) {
    if (v == null || v === '') continue;
    params.set(k, String(v));
  }
  const raw = await api.get<{
    success: boolean;
    data: Movement[];
    meta: MovementListResponse['meta'];
  }>(`/api/cashflow/movements/data?${params.toString()}`, { signal, raw: true });
  return {
    data: raw.data ?? [],
    meta: raw.meta ?? { current_page: page, last_page: 1, per_page: perPage, total: 0 },
  };
}

export type MovementFormPool = {
  id: number;
  name: string;
  type: CashFlowPoolType;
  location_id: number | null;
};

export type MovementFormStaff = { id: number; name: string };

export type MovementFormData = {
  pools: MovementFormPool[];
  eligible_staff: MovementFormStaff[];
};

export async function fetchMovementsFormData(signal?: AbortSignal): Promise<MovementFormData> {
  return api.get<MovementFormData>('/api/cashflow/movements/form-data', { signal });
}

export type MovementCreateInput = {
  source_type: MovementWalletType;
  source_id: number;
  dest_type: MovementWalletType;
  dest_id: number;
  amount: number;
  description?: string | null;
  /** Required for pool→pool only. */
  transfer_date?: string;
  /** Legacy single-URL attachment (pre 2026-05-15). New SPA does not
   *  send this; kept on the type for legacy callers. */
  attachment_url?: string | null;
  /** New drop-zone uploads (pool→pool only). IDs of orphan attachment
   *  rows returned by the upload endpoint; the backend binds them to
   *  the freshly-created transfer on save. */
  attachment_ids?: number[];
};

export async function createMovement(input: MovementCreateInput): Promise<Movement> {
  return api.post<Movement>('/api/cashflow/movements/store', input);
}

export async function voidMovement(kind: MovementKind, id: number, reason: string): Promise<void> {
  await api.post<unknown>(`/api/cashflow/movements/${kind}/${id}/void`, { void_reason: reason });
}

export async function fetchMovementAudit(
  kind: MovementKind,
  id: number,
  signal?: AbortSignal,
): Promise<CashflowAuditEntry[]> {
  return api.get<CashflowAuditEntry[]>(`/api/cashflow/movements/${kind}/${id}/audit`, { signal });
}

export async function fetchPoolLedger(
  poolId: number,
  params?: { dateFrom?: string; dateTo?: string },
  signal?: AbortSignal,
): Promise<Movement[]> {
  const u = new URLSearchParams();
  if (params?.dateFrom) u.set('date_from', params.dateFrom);
  if (params?.dateTo) u.set('date_to', params.dateTo);
  const qs = u.toString();
  return api.get<Movement[]>(
    `/api/cashflow/movements/pool/${poolId}/ledger${qs ? '?' + qs : ''}`,
    { signal },
  );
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
  /** R2-backed uploads (eager-loaded by the ledger). Legacy rows have an
   *  empty list and render `attachment_url` instead. Fetch a fresh signed
   *  URL via `getVendorTransactionAttachmentSignedUrl()` to open one. */
  attachments?: VendorTransactionAttachment[];
  /** Attached server-side by `VendorService::getVendorLedger`. Null for
   *  ordered (not-yet-delivered) purchases since they don't affect balance. */
  running_balance?: number | null;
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

export type VendorLedgerPeriodStats = {
  total_purchases: number;
  total_payments: number;
  net: number;
  count: number;
};

export type VendorLedgerResponse = {
  /** Null for the unified "all vendors" view. */
  vendor: CashFlowVendor | null;
  opening_balance: number;
  closing_balance: number;
  date_from: string;
  date_to: string;
  period_stats: VendorLedgerPeriodStats;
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

/**
 * Unified vendor-transactions stream across every vendor (or one, via
 * `vendor_id`). Same shape as the per-vendor ledger — backend reuses
 * `getVendorLedger`. Powers the "All vendors" panel.
 */
export async function fetchAllVendorTransactions(
  filters: {
    vendor_id?: number;
    type?: VendorTransactionType;
    status?: VendorTransactionStatus;
    date_from?: string;
    date_to?: string;
    per_page?: number;
    page?: number;
  },
  signal?: AbortSignal,
): Promise<VendorLedgerResponse> {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) {
    if (v == null || v === '') continue;
    sp.set(k, String(v));
  }
  return api.get<VendorLedgerResponse>(`/api/cashflow/vendors/transactions?${sp.toString()}`, { signal });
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
  /** R2-backed uploads — fresh attachment ids to bind to this row. */
  attachment_ids?: number[];
  /** Edit-only — required by backend on PATCH; ignored on create. */
  edit_reason?: string;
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
  attachmentIds: number[],
): Promise<VendorTransaction> {
  return api.post<VendorTransaction>(`/api/cashflow/vendors/${vendorId}/transactions/${txId}/deliver`, {
    attachment_ids: attachmentIds,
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
  payment_terms: VendorPaymentTerms | null;
  category_id: number | null;
  opening_balance: number | string | null;
  address: string | null;
  /** Requester's submitted note (backend column is `note`, not `reason`). */
  note: string | null;
  status: 'pending' | 'approved' | 'dismissed';
  admin_notes: string | null;
  requested_by: number | null;
  /** Set once approved → the created vendor. */
  vendor_id: number | null;
  created_at: string;
  requester?: { id: number; name: string } | null;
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

/**
 * Category suggestion — submitted by users without the manage permission.
 * Backend rules per `StoreCategorySuggestionRequest.php`: `name` required (max 255),
 * `description` optional (max 500). An admin reviews via the Categories page.
 */
export type CategorySuggestionInput = {
  name: string;
  description?: string | null;
};

export type CategorySuggestion = {
  id: number;
  account_id: number;
  name: string;
  description: string | null;
  // Backend enum is App\Enums\RequestStatus: pending|approved|dismissed
  // (NOT 'rejected' — the dismiss action stores 'dismissed').
  status: 'pending' | 'approved' | 'dismissed';
  admin_notes: string | null;
  requested_by: number | null;
  /** Set once approved → the created category. */
  category_id: number | null;
  created_at: string;
  /** Eager-loaded by `CategoryService::getCategoryRequests` (requester:id,name). */
  requester?: { id: number; name: string } | null;
};

export async function createCategorySuggestion(
  input: CategorySuggestionInput,
): Promise<CategorySuggestion> {
  return api.post<CategorySuggestion>('/api/cashflow/category-requests/store', input);
}

/** Paginated category-suggestion fetch — admin review surface. */
export async function fetchCategorySuggestions(
  status: 'pending' | 'approved' | 'dismissed' | '' = '',
  signal?: AbortSignal,
): Promise<{
  data: CategorySuggestion[];
  meta: { current_page: number; last_page: number; per_page: number; total: number };
}> {
  const sp = new URLSearchParams();
  if (status) sp.set('status', status);
  const raw = await api.get<{
    data: CategorySuggestion[];
    meta: { current_page: number; last_page: number; per_page: number; total: number };
  }>(`/api/cashflow/category-requests/data?${sp.toString()}`, { signal, raw: true });
  return {
    data: raw.data ?? [],
    meta: raw.meta ?? { current_page: 1, last_page: 1, per_page: 25, total: 0 },
  };
}

export async function approveCategorySuggestion(id: number): Promise<CategorySuggestion> {
  return api.post<CategorySuggestion>(`/api/cashflow/category-requests/${id}/approve`);
}

export async function dismissCategorySuggestion(id: number, adminNotes?: string): Promise<CategorySuggestion> {
  return api.post<CategorySuggestion>(`/api/cashflow/category-requests/${id}/dismiss`, {
    admin_notes: adminNotes ?? null,
  });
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

export async function fetchStaffSummary(
  params?: { dateFrom?: string; dateTo?: string },
  signal?: AbortSignal,
): Promise<StaffSummaryRow[]> {
  const qs = staffDateRangeQuery(params);
  return api.get<StaffSummaryRow[]>(`/api/cashflow/staff/summary${qs}`, { signal });
}

/**
 * Serialise the optional `{ dateFrom, dateTo }` filter into a query string.
 * Backend ignores partial input (date_from without date_to or vice versa),
 * so we mirror that here — both must be present for the param to ship.
 */
function staffDateRangeQuery(params?: { dateFrom?: string; dateTo?: string }): string {
  if (!params?.dateFrom || !params?.dateTo) return '';
  const u = new URLSearchParams();
  u.set('date_from', params.dateFrom);
  u.set('date_to', params.dateTo);
  return `?${u.toString()}`;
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
  /** Persisted movement date (since 2026-05-15); null on pre-cutover
   *  stragglers — callers fall back to created_at. */
  advance_date: string | null;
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
  /** Persisted movement date (since 2026-05-15); null on pre-cutover
   *  stragglers — callers fall back to created_at. */
  return_date: string | null;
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

/**
 * Phase-B peer handovers — staff ↔ staff. Each row carries one "other"
 * user (the source side carries `to_user`, the destination side carries
 * `from_user`); the SPA shows both directions in the staff ledger.
 */
export type StaffTransferItem = {
  id: number;
  account_id: number;
  from_user_id: number;
  to_user_id: number;
  amount: number | string;
  description: string | null;
  voided_at: string | null;
  voided_by: number | null;
  void_reason: string | null;
  /** Persisted movement date (since 2026-05-15); null on pre-cutover
   *  stragglers — callers fall back to created_at. */
  transfer_date: string | null;
  created_at: string;
  fromUser?: { id: number; name: string } | null;
  toUser?: { id: number; name: string } | null;
  creator?: { id: number; name: string } | null;
};

export type StaffLedger = {
  user: { id: number; name: string; is_advance_eligible: number | boolean };
  advances: StaffAdvanceItem[];
  returns: StaffReturnItem[];
  expenses: StaffExpenseItem[];
  /** Phase B: peer handovers RECEIVED by this user. */
  transfers_in?: StaffTransferItem[];
  /** Phase B: peer handovers GIVEN by this user. */
  transfers_out?: StaffTransferItem[];
  total_advances: number;
  total_returns: number;
  total_expenses: number;
  total_transfers_in?: number;
  total_transfers_out?: number;
  outstanding: number;
};

export async function fetchStaffLedger(
  userId: number,
  params?: { dateFrom?: string; dateTo?: string },
  signal?: AbortSignal,
): Promise<StaffLedger> {
  const qs = staffDateRangeQuery(params);
  return api.get<StaffLedger>(`/api/cashflow/staff/${userId}/ledger${qs}`, { signal });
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
  /** True if any period is locked — lets purchase/deliver pre-empt a
   *  locked-period server rejection. */
  has_period_locks: boolean;
};

export async function fetchVendorFormData(signal?: AbortSignal): Promise<VendorFormData> {
  const raw = await api.get<{
    vendor_categories?: Array<{ id: number; name: string }>;
    categories?: Array<{ id: number; name: string }>;
    has_period_locks?: boolean;
  }>('/api/cashflow/vendors/form-data', { signal });
  return {
    categories: raw.vendor_categories ?? raw.categories ?? [],
    has_period_locks: raw.has_period_locks ?? false,
  };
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
  summary: CashFlowSummary | null;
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
  } | null>('/api/cashflow/dashboard/snapshot', { signal });
  // A null/empty envelope (endpoint returns no body for the window, or an
  // upstream strips it) must degrade to an empty snapshot — the panel guards
  // `summary?.`, so a null summary renders blank instead of crashing on
  // `data.summary` of null.
  return {
    summary: data?.summary ?? null,
    pools: data?.pools ?? [],
    daily_trend: data?.daily_trend ?? [],
    vendors: data?.vendors ?? {
      total_outstanding: 0,
      count_outstanding: 0,
      top: [],
    },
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
  /** Staff user id — drives the `/cashflow/staff?focus=<id>` drill-down. */
  user_id: number;
  date: string;
  amount: number;
  staff_name: string;
  pool: string;
  description: string | null;
};

/**
 * Plan C-4: the 9-component breakdown of the opening balance. Returned by
 * the backend when the displayed week is past the first-week-post-go-live
 * threshold; null otherwise (the SPA renders the scalar only in that case).
 */
export type FdmOpeningBalanceBreakdown = {
  static_opening: number;
  services_in: number;
  services_out: number;
  inventory_sales: number;
  inventory_refunds: number;
  expenses: number;
  transfers_out: number;
  transfers_in: number;
  staff_advances: number;
  staff_returns: number;
  calculated_opening: number;
  last_saturday: string;
};

export type FdmCashData = {
  branch_name: string;
  pool_balance: number;
  opening_balance: number;
  opening_balance_breakdown?: FdmOpeningBalanceBreakdown | null;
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
 * Fetch the FDM's assigned branches (for the dashboard branch picker).
 *
 * Reads the management-dashboard `filter-branches` endpoint, which returns
 * the caller's OWN assigned centres (scoped server-side by
 * `user_has_locations`) and is gated only by dashboard access
 * (`dashboard_fdm`, held by every FDM) — NOT by the cash-view permission.
 *
 * Deliberately decoupled from `cashflow.fdm.view`: the branch list is
 * self-scoped user data (it only ever returns your own centres), so it must
 * not vanish — turning the whole dashboard into "No branches assigned" — when
 * an admin turns the FDM cash panel off for the role.
 *
 * Returns an empty array when the user is assigned no branches.
 */
export async function fetchFdmBranches(signal?: AbortSignal): Promise<FdmBranch[]> {
  const data = await api.get<{ branches: FdmBranch[] }>(
    '/api/management-dashboard/filter-branches',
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
  dateFrom?: string,
  dateTo?: string,
  signal?: AbortSignal,
): Promise<FdmCashData> {
  const params = new URLSearchParams();
  if (branchId != null) params.set('branch_id', String(branchId));
  if (dateFrom) params.set('date_from', dateFrom);
  if (dateTo) params.set('date_to', dateTo);
  const qs = params.toString();
  const path = qs ? `/api/cashflow/fdm/data?${qs}` : '/api/cashflow/fdm/data';
  return api.get<FdmCashData>(path, { signal });
}


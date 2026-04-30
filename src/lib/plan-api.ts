/**
 * Typed wrappers around the legacy plan create/edit endpoints.
 *
 * Strategy: server is the source of truth for tax, discount, and net-amount
 * math. The SPA sends (service_id, discount_id) and stores whatever the
 * server returns for the row. No client-side pricing calculations — the
 * legacy JS/PHP pair has diverged in production; mirroring would introduce
 * paisa-level drift that fails the discount-limit validator on save.
 *
 * The create flow is row-at-a-time:
 *
 *   1. GET  /api/packages/create              → random_id + lookup data
 *   2. for each row:
 *        GET  /api/packages/getserviceinfo    → service price + tax basis
 *        GET  /api/packages/getdiscountinfo   → discount type + price + net
 *        POST /api/packages/savepackagesservice (→ makePackagesServicesData)
 *             creates a package_bundles row tagged with random_id (no package_id yet)
 *   3. POST /api/packages/savepackages        → binds all random_id rows
 *             to a newly-created packages row inside a DB transaction
 *
 * If the user cancels the dialog, we POST /api/packages/deletepackagesservice
 * for each staged row so they don't orphan. The legacy admin has a cleanup
 * job as a backstop.
 */

import { api } from '@/lib/api';

// ── Create form prefill ─────────────────────────────────

export type PlanCreateFormData = {
  locations: Record<string, string>;
  random_id: string;
  paymentmodes: Record<string, string>;
  range: [string | number, string | number];
  discount_type: Record<string, string>;
  discounts: Array<{ id: number; name: string }>;
  patient_specific_data_loaded?: boolean;
  patient_name?: string;
  last_consultation_location_id?: number;
  last_consultation_id?: number;
  last_consultation_location_name?: string;
  /**
   * Patient's arrived/converted consultations across every accessible
   * centre, latest first. Populated by `getCreateFormDataForPatient`.
   * Each entry already includes the branch info baked into the label
   * plus a numeric `location_id` so the dialog can derive the centre
   * from the chosen consultation.
   */
  appointmentArray?: Array<{
    id: string;
    name: string;
    doctor_id?: number;
    location_id?: number;
  }>;
  patient_membership?: string | null;
};

export function fetchPlanCreateData(patientId?: number): Promise<PlanCreateFormData> {
  // Backend route is `GET /api/plans/{id}/createplan` (see
  // routes/api/appointments-admin.php → PackagesController::create). The
  // controller branches on `$patientId`:
  //   - truthy id → calls getCreateFormDataForPatient(centres, id), which
  //     populates `last_consultation_location_id`, `last_consultation_id`,
  //     `appointmentArray`, `patient_membership`. This is the data the
  //     auto-select branch logic depends on.
  //   - 0 / falsy → falls through to getCreateFormData(centres), the
  //     pre-patient general payload (locations, payment modes, discounts,
  //     random_id) without the last-consultation fields.
  // Pass `0` when the dialog opens before a patient is picked; React Query
  // refetches automatically once `patientId` becomes real.
  const id = patientId ?? 0;
  return api.get<PlanCreateFormData>(`/api/plans/${id}/createplan`);
}

// ── Patient search ──────────────────────────────────────

export type PatientSearchResult = {
  id: number;
  name: string;
  phone?: string | null;
};

export async function searchPatients(query: string): Promise<PatientSearchResult[]> {
  if (!query || query.length < 2) return [];
  const qs = new URLSearchParams({ search: query }).toString();
  const resp = await api.get<{ patients: PatientSearchResult[] }>(
    `/api/users/getpatient-optimized?${qs}`,
  );
  return resp.patients ?? [];
}

// ── Appointment lookup ──────────────────────────────────

export type PlanAppointmentEntry = {
  /** Composite appointment key: "{id}.A" for existing, "{consultationId}.N" for create-new. */
  id: string;
  label: string;
  type: 'A' | 'N';
  /**
   * Branch the consultation happened at. Only populated by the
   * `appointmentArray` block on the create-plan formdata response (which
   * spans every centre in the patient's history). The legacy
   * `getappointmentinfo` endpoint is location-scoped and doesn't echo it
   * back; callers that need it should derive from the surrounding query.
   */
  location_id?: number;
};

type RawAppointmentEntry = {
  id: string;
  name: string;
  doctor_id?: number;
  location_id?: number;
};

type RawAppointmentResp = {
  appointments?: Record<string, RawAppointmentEntry> | RawAppointmentEntry[];
  membership?: string | null;
  users?: Record<string, string>;
  selected_doctor_id?: number | null;
  latest_consultation_id?: number | null;
};

export async function fetchAppointmentsForPlan(
  patientId: number,
  locationId: number,
): Promise<PlanAppointmentEntry[]> {
  const qs = new URLSearchParams({
    patient_id: String(patientId),
    location_id: String(locationId),
  }).toString();
  const resp = await api.get<RawAppointmentResp>(
    `/api/packages/getappointmentinfo?${qs}`,
  );
  const raw = resp.appointments ?? [];
  // Server returns a dict keyed by appointment.id; normalise to an ordered array.
  const entries: RawAppointmentEntry[] = Array.isArray(raw) ? raw : Object.values(raw);
  return entries.map((a) => ({
    id: a.id,
    label: a.name,
    type: a.id.endsWith('.N') ? 'N' : 'A',
  }));
}

// ── Service + discount lookup ───────────────────────────

export type ServiceCatalogItem = {
  id: number;
  name: string;
  price: string | number;
  tax_treatment_type_id?: number;
};

export async function fetchServicesForLocation(locationId: number): Promise<ServiceCatalogItem[]> {
  const qs = new URLSearchParams({ location_id: String(locationId) }).toString();
  const resp = await api.get<{ service: ServiceCatalogItem[] }>(
    `/api/packages/getservice?${qs}`,
  );
  return resp.service ?? [];
}

export type BundleCatalogItem = {
  id: number;
  name: string;
  price: string | number;
  tax_treatment_type_id?: number;
};

export async function fetchBundlesForLocation(locationId: number): Promise<BundleCatalogItem[]> {
  const qs = new URLSearchParams({ location_id: String(locationId) }).toString();
  const resp = await api.get<{ bundles: BundleCatalogItem[] }>(
    `/api/packages/getbundles?${qs}`,
  );
  return resp.bundles ?? [];
}

export type MembershipTypeItem = {
  id: number;
  name: string;
  amount: string | number;
};

export async function fetchMembershipTypes(
  locationId: number,
  patientId: number,
): Promise<MembershipTypeItem[]> {
  const qs = new URLSearchParams({
    location_id: String(locationId),
    patient_id: String(patientId),
  }).toString();
  const resp = await api.get<{ memberships: MembershipTypeItem[] }>(
    `/api/packages/getmemberships?${qs}`,
  );
  return resp.memberships ?? [];
}

export type MembershipCode = {
  id: number;
  code: string;
};

export async function searchMembershipCodes(
  search: string,
  membershipTypeId?: number,
): Promise<MembershipCode[]> {
  if (!search || search.length < 2) return [];
  const qs = new URLSearchParams({
    search,
    ...(membershipTypeId ? { membership_type_id: String(membershipTypeId) } : {}),
  }).toString();
  const resp = await api.get<{ codes: MembershipCode[] }>(
    `/api/packages/searchmembershipcodes?${qs}`,
    { raw: true },
  ).catch(() => ({ codes: [] as MembershipCode[] }));
  // searchmembershipcodes returns {status, data:{codes:[...]}} not the standard envelope.
  // api.get with raw:true gives us the full object; peek at data.codes.
  const anyResp = resp as unknown as { status?: boolean; data?: { codes?: MembershipCode[] }; codes?: MembershipCode[] };
  return anyResp.data?.codes ?? anyResp.codes ?? [];
}

export type MembershipInfo = {
  name: string;
  amount: string | number;
  tax_percentage?: string | number;
};

export async function fetchMembershipInfo(membershipTypeId: number): Promise<MembershipInfo | null> {
  const qs = new URLSearchParams({ membership_id: String(membershipTypeId) }).toString();
  try {
    return await api.get<MembershipInfo>(`/api/packages/getmembershipinfo?${qs}`);
  } catch {
    return null;
  }
}

export type ServiceInfo = {
  service_price: string | number;
  net_amount: string | number;
  tax_percentage?: string | number;
  discount_id?: number | null;
};

/**
 * Plan-create has two parallel "get info" endpoint families on the
 * legacy API:
 *
 *   /api/packages/getserviceinfo           → looks up `bundle_id` in the
 *      `Bundles` table (used by the bundle subtype where the catalogue
 *      is bundles + service-bundles)
 *   /api/packages/getserviceinfo_for_plan  → looks up `service_id` in
 *      the `Services` table (used by the plan subtype where the
 *      catalogue is raw services)
 *
 * Same split for getdiscountinfo and getdiscountinfo_custom. Hitting
 * the wrong family silently returns `net_amount: 0` (the bundle path
 * 404s on a raw service id; the plan path doesn't recognise a bundle
 * id) — and the staged row ends up with Net=0/Tax=0/Total=0 in the UI.
 *
 * `subtype` routes to the right URL. Defaults to 'plan' since that's
 * the dominant create flow.
 */
export type PlanSubtype = 'plan' | 'bundle';

const serviceInfoPath = (subtype: PlanSubtype) =>
  subtype === 'bundle' ? '/api/packages/getserviceinfo' : '/api/packages/getserviceinfo_for_plan';

const discountInfoPath = (subtype: PlanSubtype) =>
  subtype === 'bundle' ? '/api/packages/getdiscountinfo' : '/api/packages/getdiscountinfo_for_plan';

const customDiscountInfoPath = (subtype: PlanSubtype) =>
  subtype === 'bundle'
    ? '/api/packages/getdiscountinfo_custom'
    : '/api/packages/getdiscountinfocustom_for_plan';

export async function fetchServiceInfo(params: {
  service_id: number;
  location_id: number;
  /**
   * Required for the plan subtype — `getserviceinfo_for_plan` reads
   * the patient's active membership (line 801) to filter the discount
   * list back into the response. The bundle subtype ignores it but
   * doesn't object to its presence; pass it on every call.
   */
  patient_id?: number;
  discount_id?: number | null;
  subtype?: PlanSubtype;
}): Promise<ServiceInfo | null> {
  const qs = new URLSearchParams({
    service_id: String(params.service_id),
    location_id: String(params.location_id),
    ...(params.patient_id ? { patient_id: String(params.patient_id) } : {}),
    ...(params.discount_id ? { discount_id: String(params.discount_id) } : {}),
  }).toString();
  try {
    return await api.get<ServiceInfo>(`${serviceInfoPath(params.subtype ?? 'plan')}?${qs}`);
  } catch {
    return null;
  }
}

export type ConfigurablePreviewRow = {
  service_id: number;
  service_name: string;
  service_price: number | string;
  net_amount: number | string;
  discount_type: string;
  row_type: 'buy' | 'get';
};

export type DiscountInfo = {
  discount_type: string;
  discount_price: string | number;
  net_amount: string | number;
  custom_checked: 0 | 1;
  discount_is_voucher: boolean;
  /** Set to true by the backend when the picked discount is a Buy/Get
   *  configurable. The SPA branches on this in `addServiceRow` (multi-row
   *  response) and surfaces `preview_rows` so the operator sees the
   *  expanded BUY+GET breakdown before adding. */
  is_configurable?: boolean;
  preview_rows?: ConfigurablePreviewRow[];
  total_net_amount?: number | string;
  slug?: string;
};

export async function fetchDiscountInfo(params: {
  service_id: number;
  discount_id: number;
  patient_id: number;
  location_id: number;
  subtype?: PlanSubtype;
}): Promise<DiscountInfo | null> {
  const qs = new URLSearchParams({
    service_id: String(params.service_id),
    discount_id: String(params.discount_id),
    patient_id: String(params.patient_id),
    location_id: String(params.location_id),
  }).toString();
  try {
    return await api.get<DiscountInfo>(`${discountInfoPath(params.subtype ?? 'plan')}?${qs}`);
  } catch {
    return null;
  }
}

export type CustomDiscountInfo = {
  net_amount: string | number;
};

/**
 * Calculate a custom-discount price. `discount_value` + `discount_type` are
 * user-entered; server validates against the sys-discounts range setting
 * and returns false on out-of-bounds.
 */
export async function fetchCustomDiscountInfo(params: {
  service_id: number;
  discount_id: number;
  discount_value: number;
  discount_type: 'Fixed' | 'Percentage';
  patient_id: number;
  location_id: number;
  subtype?: PlanSubtype;
}): Promise<CustomDiscountInfo | null> {
  const qs = new URLSearchParams({
    service_id: String(params.service_id),
    discount_id: String(params.discount_id),
    discount_value: String(params.discount_value),
    discount_type: params.discount_type,
    patient_id: String(params.patient_id),
    location_id: String(params.location_id),
  }).toString();
  try {
    return await api.get<CustomDiscountInfo>(`${customDiscountInfoPath(params.subtype ?? 'plan')}?${qs}`);
  } catch {
    return null;
  }
}

// ── Voucher reserve / refund ───────────────────────────

export async function reserveVoucher(params: {
  voucher_id: number;
  patient_id: number;
  amount: number;
}): Promise<void> {
  await api.post('/api/plans/voucher/reserve', params);
}

export async function refundVoucher(params: {
  voucher_id: number;
  patient_id: number;
  amount: number;
}): Promise<void> {
  await api.post('/api/plans/voucher/refund', params);
}

// ── Row create / delete ─────────────────────────────────

export type StagedPlanRow = {
  id: number;
  service_id: number;
  service_name: string;
  service_price: string | number;
  discount_name: string | null;
  discount_type: string | null;
  discount_price: string | number;
  net_amount: string | number;
  tax_percentage: string | number;
  tax_price: string | number;
  tax_including_price: string | number;
  sold_by: number | null;
  sold_by_name: string | null;
  /** Server-side delete-rule pre-check for this bundle. Mirrors
   *  `PlanDiscountService::deleteConfigurablePackageService` — true when
   *  no service in this bundle and no service in the same `config_group_id`
   *  has been consumed yet. SPA disables the trash button when false. */
  can_remove?: boolean;
  remove_blocked_reason?: string | null;
  /** Per-bundle session counts (edit-mode only). Used by the edit dialog
   *  to render "X / N consumed" — a bundle can carry multiple sessions
   *  with mixed consumed states, so the per-session boolean used by the
   *  detail dialog isn't representative here. */
  session_count?: number;
  consumed_count?: number;
  /** Set on rows produced by a configurable Buy/Get save. All rows
   *  generated by the same save share the BUY row's id as their
   *  group key, so the UI can render them together and treat a
   *  "remove" click as removing the whole group. `null` on simple
   *  rows. */
  configurable_group_id?: number | null;
};

/**
 * Response shape from the legacy `saveServiceForPlan` endpoint
 * (PlanDiscountService.php). The plan subtype goes through the
 * `_for_plan` family because it operates on the `services` table
 * directly — the new SPA stub at POST /api/packages/savepackagesservice
 * (`makePackagesServicesData` → `addServiceToPackage`) builds in-memory
 * data with a random_int id but never INSERTs into package_bundles or
 * package_services, which is why earlier saves landed a `packages` row
 * with empty bundles + zero session count + zero total.
 *
 * Hitting the legacy endpoint persists correctly and returns the real
 * package_bundles row id we need to bind on final save.
 */
type ServiceRowRaw = {
  record: {
    id: number;
    net_amount: string | number;
    tax_percentage: string | number;
    tax_price: string | number;
    tax_including_price: string | number;
    tax_exclusive_net_amount?: string | number;
  };
  record_detail?: unknown;
  random_id?: string;
  service_id?: number;
  service_name: string;
  service_price: string | number;
  discount_name: string | null;
  discount_type: string | null;
  discount_price: string | number;
  net_amount?: string | number;
  total?: string | number;
};

type SaveServiceForPlanResp =
  | { is_configurable?: false; myarray: ServiceRowRaw }
  | { is_configurable: true; rows: ServiceRowRaw[]; grand_total?: string | number };

/**
 * Stage a service row on the plan. Returns an array because configurable
 * Buy/Get discounts produce multiple rows on a single save (one BUY row
 * + one or more GET rows). For simple discounts the array is length 1.
 *
 * Each returned row carries `configurable_group_id` set to the BUY row's
 * id when applicable, so the UI can render the group together and treat
 * a "remove BUY" click as removing the whole group (mirrors legacy
 * `deleteConfigurablePlanRows`).
 */
export async function addServiceRow(payload: {
  bundle_id: number;
  discount_id: number | null;
  discount_price: number;
  net_amount: number;
  random_id: string;
  location_id: number;
  user_id: number;
  sold_by?: number | null;
  plan_type?: 'plan' | 'bundle' | 'membership';
}): Promise<StagedPlanRow[]> {
  // The legacy admin's plan-form.js passes the request as a GET with
  // every field on the URL. Mirror that contract so the SPA hits the
  // same persistence path — no duplicate logic.
  const qs = new URLSearchParams({
    random_id: payload.random_id,
    service_id: String(payload.bundle_id),
    discount_id: payload.discount_id ? String(payload.discount_id) : '',
    discount_price: String(payload.discount_price),
    net_amount: String(payload.net_amount),
    location_id: String(payload.location_id),
    user_id: String(payload.user_id),
    is_exclusive: '0',
    package_total: '0', // only used by the Configurable branch on the server
    ...(payload.sold_by ? { sold_by: String(payload.sold_by) } : {}),
  }).toString();

  const resp = await api.get<SaveServiceForPlanResp>(
    `/api/packages/savepackages_service_for_plan?${qs}`,
  );

  const sentinelOrNull = (v: string | null | undefined) =>
    v === '-' || v === undefined || v === null ? null : v;

  const toStaged = (m: ServiceRowRaw, groupId: number | null): StagedPlanRow => ({
    id: m.record.id,
    service_id: m.service_id ?? payload.bundle_id,
    service_name: m.service_name,
    service_price: m.service_price,
    discount_name: sentinelOrNull(m.discount_name ?? null),
    discount_type: sentinelOrNull(m.discount_type ?? null),
    discount_price: m.discount_price,
    net_amount: m.record.net_amount,
    tax_percentage: m.record.tax_percentage,
    tax_price: m.record.tax_price,
    tax_including_price: m.record.tax_including_price,
    sold_by: payload.sold_by ?? null,
    // saveServiceForPlan doesn't echo the operator's name back; the
    // staged row carries no display value here. The final-save flow
    // re-resolves sold_by_name on the server side.
    sold_by_name: null,
    configurable_group_id: groupId,
  });

  // Configurable: backend returns N rows (1 BUY + GETs). The first row
  // is always the BUY anchor — its id is the group id every other row
  // in the same save shares, so the UI can group them visually and
  // remove the whole set on a single delete.
  if (resp.is_configurable && Array.isArray(resp.rows)) {
    if (resp.rows.length === 0) return [];
    const groupId = resp.rows[0].record.id;
    return resp.rows.map((m) => toStaged(m, groupId));
  }

  // Simple: single row.
  if (!resp.is_configurable && 'myarray' in resp) {
    return [toStaged(resp.myarray, null)];
  }

  return [];
}

type BundleSaveResp = {
  bundlesData: {
    id: number;
    service_name: string;
    service_price: string | number;
    net_amount: string | number;
    tax_percentage: string | number;
    tax_price: string | number;
    tax_including_price: string | number;
  };
};

export async function addBundleRow(payload: {
  bundle_id: number;
  location_id: number;
  net_amount: number;
  random_id: string;
  sold_by?: number | null;
}): Promise<StagedPlanRow> {
  const resp = await api.post<BundleSaveResp>('/api/packages/savebundle_service', {
    ...payload,
    source_type: 'bundle',
  });
  const bd = resp.bundlesData;
  return {
    id: bd.id,
    service_id: payload.bundle_id,
    service_name: bd.service_name,
    service_price: bd.service_price,
    discount_name: null,
    discount_type: null,
    discount_price: 0,
    net_amount: bd.net_amount,
    tax_percentage: bd.tax_percentage,
    tax_price: bd.tax_price,
    tax_including_price: bd.tax_including_price,
    sold_by: payload.sold_by ?? null,
    sold_by_name: null,
  };
}

export async function deleteServiceRow(
  packageBundleId: number,
  randomId: string,
): Promise<void> {
  await api.post('/api/packages/deletepackagesservice', {
    package_bundle_id: packageBundleId,
    random_id: randomId,
  });
}

// ── Final save ──────────────────────────────────────────

export type SavePlanPayload = {
  random_id: string;
  patient_id: number;
  location_id: number;
  /** Composite key from getappointmentinfo: "{id}.A" or "{consultationId}.N". */
  appointment_id: string;
  plan_type: 'plan' | 'bundle' | 'membership';
  /** Numeric string; legacy expects str_replace(',','') at server side. */
  total: string;
  /** IDs of the staged package_bundles rows. Server binds them to the new package. */
  package_bundles: number[];
  payment_mode_id?: number | null;
  cash_amount?: number;
};

export async function savePlan(payload: SavePlanPayload): Promise<{ status: boolean; package_id?: number; message?: string }> {
  return await api.post<{ status: boolean; package_id?: number; message?: string }>(
    '/api/packages/savepackages',
    payload,
    { raw: true },
  );
}

// ── Membership save ────────────────────────────────────

export type MembershipLine = {
  /** Matches PlanService::storeMembershipData expectations (field names follow
   *  legacy PascalCase form keys). */
  membershipId: number;
  membershipCodeId: number;
  RegularPrice: string;
  Amount: string;
  Tax: string;
  DiscountName?: string | null;
  Type?: string | null;
  DiscountValue?: number;
};

export type SaveMembershipPayload = {
  random_id: string;
  patient_id: number;
  location_id: number;
  appointment_id: string;
  plan_type: 'membership';
  total: string;
  package_memberships: MembershipLine[];
  payment_mode_id?: number | null;
  cash_amount?: number;
};

export async function saveMembershipPlan(
  payload: SaveMembershipPayload,
): Promise<{ status: boolean; package_id?: number; message?: string }> {
  return await api.post<{ status: boolean; package_id?: number; message?: string }>(
    '/api/packages/savepackages',
    payload,
    { raw: true },
  );
}

// ── Edit prefill + update ──────────────────────────────

export type EditFormData = {
  package: {
    id: number;
    random_id: string;
    patient_id: number;
    location_id: number;
    appointment_id: number | null;
    plan_type: string;
    total_price: string | number;
    name: string;
    active?: number | boolean | null;
    /** Eager-loaded patient relation — needed to hydrate the patient picker
     *  in edit mode without a second fetch. */
    user?: {
      id: number;
      name: string;
      phone?: string | null;
    } | null;
    /** Eager-loaded centre relation — used by the edit-mode summary strip. */
    location?: {
      id: number;
      name: string;
    } | null;
  };
  packagebundles: StagedPlanRow[];
  /** Total session lines on the plan (pre-aggregated by the backend so the
   *  edit-mode summary doesn't have to walk packagebundles.packageservice). */
  session_count?: number;
  /** Sessions already consumed. Same source as the dashboard at-risk metric. */
  consumed_count?: number;
  /** Pre-formatted display label for the consultation this plan is
   *  anchored to (e.g. "Hair Loss - February 1,2022 05:15 PM - Dr Huma Akram").
   *  Lets the edit-mode header render the consultation as read-only
   *  context without re-querying or re-formatting client-side. */
  selectedAppointmentLabel?: string | null;
  /** Backend filters out `is_cancel` + `is_adjustment` server-side, so this
   *  list is already trimmed to the rows that should appear in the edit
   *  dialog's payment history. Same shape as the detail dialog's advance
   *  rows so the shared `PaymentHistoryList` component renders both. */
  packageadvances: Array<{
    id: number;
    cash_flow: 'in' | 'out';
    cash_amount: number | string;
    is_setteled?: number | boolean;
    is_refund?: number | boolean;
    is_cancel?: number | boolean;
    is_adjustment?: number | boolean;
    payment_mode_id?: number;
    created_at_formated?: string | null;
    paymentmode?: { id: number; name: string } | null;
  }>;
  is_settled: boolean;
  /** True when a configurable discount group on this plan was consumed
   *  out of order. Mirrors `PlanService::validateConsumptionOrder`'s
   *  predicate; the backend will throw on any update with new rows
   *  while this is true. SPA disables the Add row button + renders a
   *  banner with `add_lock_reason`. */
  add_locked?: boolean;
  add_lock_reason?: string | null;
};

export function fetchPlanEditData(packageId: number): Promise<EditFormData> {
  // Route is registered under the `plans/*` prefix
  // (routes/api/appointments-admin.php:146), not `packages/*`. The earlier
  // `packages/edit/{id}` path 404'd because no route with that prefix is
  // defined — `packages.edit_cash` and `packages.refund.edit` exist but are
  // different endpoints.
  return api.get<EditFormData>(`/api/plans/edit/${packageId}`);
}

/**
 * Update existing plan. Note: legacy uses GET /packages/updatepackages
 * (weird for a mutation — predates the REST convention), so the SPA goes
 * through the same URL with a GET that carries the payload in query params.
 * The safer path is to mirror the legacy endpoint; calling with POST would
 * 405 against the `GET` route declaration.
 */
export async function updatePlan(payload: {
  random_id: string;
  patient_id: number;
  location_id: number;
  appointment_id: string;
  total: string;
  package_bundles: number[];
  payment_mode_id?: number | null;
  cash_amount?: number;
}): Promise<{ status: boolean; message?: string; data?: { setteled?: number } }> {
  // Legacy route is GET with a long query string — flatten the array.
  const qs = new URLSearchParams();
  Object.entries(payload).forEach(([k, v]) => {
    if (v === null || v === undefined) return;
    if (Array.isArray(v)) {
      v.forEach((item) => qs.append(`${k}[]`, String(item)));
    } else {
      qs.append(k, String(v));
    }
  });
  return await api.get<{ status: boolean; message?: string; data?: { setteled?: number } }>(
    `/api/packages/updatepackages?${qs.toString()}`,
    { raw: true },
  );
}

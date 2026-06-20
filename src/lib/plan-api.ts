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

import { api, downloadBlob } from '@/lib/api';

// ── Create form prefill ─────────────────────────────────

export type PlanCreateFormData = {
  locations: Record<string, string>;
  random_id: string;
  paymentmodes: Record<string, string>;
  range: [string | number, string | number];
  discount_type: Record<string, string>;
  discounts: Array<{
    id: number;
    name: string;
    /** Discount kind on the `discounts.type` enum — 'Fixed' / 'Percentage'
     *  for simple discounts, 'Configurable' for Buy/Get groups. */
    type: string;
    /** Category on `discounts.discount_type` — 'voucher' for patient-
     *  assigned vouchers (also stored in this table), otherwise the
     *  legacy "Treatment" / NULL marker used for regular discounts.
     *  The dialog uses this to suffix the option label with
     *  `(voucher)` vs `(discount)` so operators can tell the two apart
     *  before picking. */
    discount_type?: string | null;
    /** Services this discount is allocated to. The dropdown only shows
     *  the discount when the operator's selected service is in this
     *  list. Sourced from:
     *    • Configurable → `base_discount_services` (BUY anchors only;
     *      the backend auto-applies the GET portions at save time).
     *    • Simple / voucher → `discount_has_locations` allocations
     *      (vouchers use the same service-allocation table). */
    service_ids: number[];
  }>;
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

export async function searchPatients(
  query: string,
  opts: { network?: boolean } = {},
): Promise<PatientSearchResult[]> {
  if (!query || query.length < 2) return [];
  const params: Record<string, string> = { search: query };
  // `network=1` asks the API to search the whole account instead of just the
  // caller's centre. Honoured server-side only for order-creating roles; other
  // callers stay centre-scoped regardless. Used by the New order flow.
  if (opts.network) params.network = '1';
  const qs = new URLSearchParams(params).toString();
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

/** "Sold by" candidate set for a (patient, centre) pair. The list is
 *  the eligible-staff dropdown the legacy plan form renders next to
 *  Add — sourced server-side by `PlanService::getAppointmentInfo`:
 *    • universe = doctors with `doctor_has_locations.is_allocated = 1`
 *      at this centre,
 *    • visible  = the consultation's doctor (auto-pick) ∪ doctors who
 *      treated this patient at this centre in the last 30 days,
 *    • selectedDoctorId = the auto-pick (most-recent consultation's
 *      doctor, only if still allocated to the centre — otherwise null).
 *
 *  Use this exact response shape across every Add-row surface (plan
 *  service add, bundle add, membership add) so attribution rules stay
 *  in lockstep with the legacy admin and there's a single backend
 *  source of truth. */
export type SoldByCandidates = {
  /** Map of user_id (string) → display name. Empty when the centre
   *  has no allocated doctors AND no recent treatments. */
  users: Record<string, string>;
  /** Auto-pick — the most-recent consultation's doctor, if still
   *  eligible at this centre. */
  selectedDoctorId: number | null;
};

export async function fetchSoldByCandidates(
  patientId: number,
  locationId: number,
): Promise<SoldByCandidates> {
  const qs = new URLSearchParams({
    patient_id: String(patientId),
    location_id: String(locationId),
  }).toString();
  const resp = await api.get<RawAppointmentResp>(
    `/api/packages/getappointmentinfo?${qs}`,
  );
  return {
    users: resp.users ?? {},
    selectedDoctorId: resp.selected_doctor_id ?? null,
  };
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
  /** Catalog regular total — sum of component services at full rate
   *  for `bundle`s, or `service.price × sessions` for `service_bundle`s.
   *  Backend `getbundles` returns this as `regular_price`; we surface
   *  it on the staged row so the edit dialog's "Regular" column reads
   *  the catalog value immediately after Add (before the row is saved
   *  and re-fetched with the eager-loaded bundle relation). */
  regular_price?: number | string;
  /** `bundle` (Bundles table) | `service_bundle` (multi-session pack
   *  of one service). The add path needs both to populate the right
   *  shape on the staged row's eager-loaded-relation surrogate. */
  source_type?: 'bundle' | 'service_bundle';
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
  /** Backend `getMembershipTypes` selects `amount as price` — this is
   *  the catalog list price for the membership type before any
   *  patient-specific discount or tax. The earlier type definition
   *  expected `amount`, which silently resolved to `undefined` and
   *  rendered the dropdown subtitle as "NaN". */
  price: string | number;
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
  /** Custom (cap) discounts only. The operator-entered value is validated
   *  against these server-side: `max_percentage` caps a % input (the
   *  allocation's "up to X%"); `max_fixed_amount` caps a flat-rupee input
   *  (= service price × max_percentage / 100). Surfaced so the SPA can show
   *  the exact allowed range instead of a generic one. */
  max_percentage?: number | string;
  max_fixed_amount?: number | string;
  service_price?: number | string;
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

/**
 * One service inside a bundle. The bundle's tax-including-price is the sum
 * of its children's tax-including-prices (`Bundles::calculatePrices`
 * distributes proportionally + last-session absorbs rounding). Both the
 * `addBundleService` create-mode response and the `getEditFormData`
 * eager-loaded `packageservice` relation map onto this shape — see the
 * mappers below.
 */
export type BundleChildRow = {
  service_id: number;
  name: string;
  tax_including_price: string | number;
  tax_price: string | number;
  tax_exclusive_price?: string | number;
  is_consumed?: boolean;
  sold_by_name?: string | null;
  /** Per-session consumption queue position for configurable Buy/Get
   *  groups: 1 = BUY, 2 = priced GET, 3 = complimentary GET. The
   *  backend rejects out-of-order consumes (BUY must clear before
   *  GETs), so surfacing the order in the UI lets the operator see
   *  which session they're allowed to consume next without trial-
   *  and-error against a 4xx. Zero / undefined on non-configurable
   *  rows where the order is irrelevant. */
  consumption_order?: number;
};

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
  /** Bundle children — present on `package_bundles` rows whose
   *  `source_type` is 'bundle' or 'service_bundle'. Mirrors how
   *  legacy `display.blade.php` and `edit-bundle.blade.php` reconstruct
   *  the parent → child grouping by joining `package_services` to
   *  `package_bundles` via `package_bundle_id`. The bundle parent row
   *  carries the bundle's tax-including total; children carry their
   *  own per-session breakdown for display only — they don't add to
   *  the plan total (the parent's total already includes them). */
  children?: BundleChildRow[];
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
  /** Server-side column is `package_bundles.config_group_id` and the
   *  edit-data payload echoes that name verbatim — keep this matching
   *  so grouping works on the edit dialog. The save-row path
   *  (`addServiceRow`) tagged it `configurable_group_id` historically;
   *  we accept either when reading legacy responses. */
  config_group_id?: number | null;
  configurable_group_id?: number | null;
  /** For configurable Buy/Get group rows ONLY — the queue position
   *  the operator must consume in (1 = BUY, 2 = priced GET, 3 =
   *  complimentary GET). Bubbled up from the first
   *  `package_services` child by `fetchPlanEditData` since each
   *  configurable bundle holds exactly one session. Zero / undefined
   *  on non-configurable rows. */
  consumption_order?: number;
  /** Membership-only fields (present when the bundle row is a
   *  `package_bundles.membership_type_id != null`). Surfaced flat by
   *  `getEditFormData` so the membership edit dialog can render the
   *  type name + assigned code chip without an extra fetch. */
  membership_type_id?: number | null;
  membership_code_id?: number | null;
  membership_type_name?: string | null;
  membership_code?: string | null;
  /** Eager-loaded bundle catalog row. `services_price` is the sum of
   *  component services at FULL catalog rate (the "Regular" column on
   *  /bundles); `price` is the bundle's sold price. The edit dialog's
   *  Regular column must read `bundle.services_price`, NOT the row-level
   *  `service_price` (which is the already-distributed sold price stored
   *  on `package_bundles`). Without this, identical-price bundles would
   *  read Regular = Sold and the discount column would collapse to "—". */
  bundle?: {
    id: number;
    name?: string;
    services_price?: number | string | null;
    price?: number | string | null;
  } | null;
  /** Eager-loaded service_bundle row (multi-session pack of a single
   *  service). Catalog regular = `service.price × session_count`. */
  service_bundle?: {
    id: number;
    service?: { id: number; price?: number | string | null } | null;
  } | null;
  /** Discount id stamped on this bundle row (= `package_bundles.discount_id`).
   *  Null when the row was added without a discount. The edit-mode trash
   *  handler uses this together with `discount.discount_type` to decide
   *  whether the row is voucher-discounted (which gets immediate-delete
   *  treatment so the voucher balance becomes available again in the
   *  same dialog session). */
  discount_id?: number | null;
  /** Eager-loaded `Discounts` row matching `discount_id`. We rely on its
   *  `discount_type` column to detect voucher rows even when the voucher
   *  itself has been depleted (and is therefore filtered out of the
   *  `formData.discounts` catalog) — a cross-ref against the catalog
   *  alone would miss those rows. */
  discount?: {
    id: number;
    name?: string;
    discount_type?: string | null;
  } | null;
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
  /** Set when the caller already invoked `reserveVoucher` for this row.
   *  The backend's `consumeVoucherForBundle` would otherwise decrement
   *  `user_vouchers.amount` a second time on top of the SPA's reserve
   *  — observed double-charging the voucher on production plan #47275.
   *  When this flag is on, the backend skips the second decrement and
   *  only writes the PackageVouchers journal row with the
   *  pre-reserved amount (= `discount_price`). The delete path
   *  refunds from that journal, so the round-trip is correct. */
  voucher_pre_reserved?: boolean;
}): Promise<StagedPlanRow[]> {
  // Staging a row is a state change — POST, not GET. (The legacy admin's
  // plan-form.js used GET-with-query, which is CSRF-exposed; the backend
  // keeps the GET route as a legacy alias but the SPA uses the POST twin.)
  // The controller reads these via $request->all(), so the field names are
  // unchanged from the old query string.
  const body = {
    random_id: payload.random_id,
    service_id: payload.bundle_id,
    discount_id: payload.discount_id ?? '',
    discount_price: payload.discount_price,
    net_amount: payload.net_amount,
    location_id: payload.location_id,
    user_id: payload.user_id,
    is_exclusive: '0',
    package_total: '0', // only used by the Configurable branch on the server
    ...(payload.sold_by ? { sold_by: payload.sold_by } : {}),
    ...(payload.voucher_pre_reserved ? { voucher_pre_reserved: '1' } : {}),
  };

  const resp = await api.post<SaveServiceForPlanResp>(
    '/api/packages/savepackages_service_for_plan',
    body,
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
    config_group_id: groupId,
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
  // Backend `PlanService::addBundleService` returns the row under
  // `servicesData.bundlesData` — same envelope as `savepackages_service_for_plan`.
  // Reading the top-level `bundlesData` produced "Cannot read properties
  // of undefined (reading 'id')" when adding a bundle row to a new plan.
  servicesData: {
    service_name?: string;
    service_price?: string | number;
    bundlesData: {
      id: number;
      service_name: string;
      service_price: string | number;
      net_amount: string | number;
      tax_percentage: string | number;
      tax_price: string | number;
      tax_including_price: string | number;
    };
    // Per-service breakdown of the bundle — same field-naming as the
    // backend's `addBundleService` response. Each entry maps onto a
    // `BundleChildRow` via `mapPackageServicesData` below.
    packageServicesData?: Array<{
      name: string;
      service_id: number;
      tax_exclusive_price: string | number;
      tax_price: string | number;
      tax_including_price: string | number;
      is_consumed?: boolean | number;
      actual_price?: string | number;
    }>;
  };
};

function mapPackageServicesData(
  rows: BundleSaveResp['servicesData']['packageServicesData'],
): BundleChildRow[] {
  return (rows ?? []).map((s) => ({
    service_id: s.service_id,
    name: s.name,
    tax_including_price: s.tax_including_price,
    tax_price: s.tax_price,
    tax_exclusive_price: s.tax_exclusive_price,
    is_consumed: !!s.is_consumed,
  }));
}

export async function addBundleRow(payload: {
  bundle_id: number;
  location_id: number;
  net_amount: number;
  random_id: string;
  sold_by?: number | null;
  /** Catalog regular total + source type from the dropdown selection.
   *  When provided, the returned StagedPlanRow carries a synthetic
   *  `bundle` (or `service_bundle`) shape so the edit dialog's
   *  Regular column shows the catalog value immediately on Add —
   *  without waiting for the saved-then-refetched payload that would
   *  arrive with the eager-loaded relation. */
  catalog_regular_price?: number;
  catalog_source_type?: 'bundle' | 'service_bundle';
}): Promise<StagedPlanRow> {
  // `stage_draft: 1` opts into the SPA-side persistence flow. Backend
  // creates a draft PackageBundles + PackageService set with random_id
  // and package_id=null, returning the persisted PackageBundles.id.
  // The final savePlan call then sends those ids and the simple-id
  // branch in storePackageBundlesOptimized binds them by random_id.
  // Without this flag, addBundleService falls back to legacy behaviour
  // (no DB writes; bundlesData.id is the catalog bundle id) which the
  // legacy create-bundle.js still relies on and the simple-id save
  // path cannot match.
  const resp = await api.post<BundleSaveResp>('/api/packages/savebundle_service', {
    ...payload,
    // Send the ACTUAL kind the operator picked. Hardcoding 'bundle' made the
    // server resolve a service_bundle's id against the `bundles` table (an
    // id-collision) and return the wrong item — e.g. picking "Coolglide face"
    // (service_bundle) showed "CoolGlide - Forehead" (bundle). The catalog
    // dropdown tags each item's source_type; forward it.
    source_type: payload.catalog_source_type ?? 'bundle',
    stage_draft: 1,
  });
  const bd = resp.servicesData.bundlesData;
  // Surrogate for the eager-loaded relations the edit-data endpoint
  // returns. Only `services_price` matters to the UI's Regular column;
  // populating it here means a freshly-staged bundle row reads the
  // catalog regular without a round-trip refetch. service_bundle rows
  // get a `service.price` of (regular ÷ sessions) so the same
  // `service.price × sessions` math used by the saved-row path lands
  // on the same number.
  const catalogRegular = payload.catalog_regular_price;
  const sourceType = payload.catalog_source_type;
  let bundleRel: StagedPlanRow['bundle'] = null;
  let serviceBundleRel: StagedPlanRow['service_bundle'] = null;
  if (catalogRegular !== undefined && sourceType === 'bundle') {
    bundleRel = {
      id: payload.bundle_id,
      name: bd.service_name,
      services_price: catalogRegular,
      price: bd.service_price,
    };
  } else if (catalogRegular !== undefined && sourceType === 'service_bundle') {
    const childCount = (resp.servicesData.packageServicesData ?? []).length || 1;
    serviceBundleRel = {
      id: payload.bundle_id,
      service: { id: payload.bundle_id, price: catalogRegular / childCount },
    };
  }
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
    bundle: bundleRel,
    service_bundle: serviceBundleRel,
    children: mapPackageServicesData(resp.servicesData.packageServicesData),
  };
}

/**
 * Atomic cascade delete for a configurable Buy/Get group (or any
 * batch of rows that should rise/fall together). Wraps voucher
 * refunds + per-row deletes in a single backend DB transaction so a
 * mid-batch failure rolls back EVERYTHING — closes the historical
 * "voucher refunded but row still here" / "rows 1–3 gone, row 4
 * fails" half-state problem the sequential loop produced.
 *
 * Falls back to the per-row `deleteServiceRow` only when the caller
 * is deleting a single non-grouped row (orphan in create mode); for
 * any group teardown, prefer this endpoint so the transactional
 * guarantee holds.
 */
export async function cascadeDeleteGroup(payload: {
  ids: number[];
  random_id?: string;
  package_total?: number | string;
  patient_id?: number;
  vouchers?: Array<{ voucher_id: number; amount: number }>;
}): Promise<{ removed_ids: number[]; voucher_refunds: number }> {
  return api.post<{ removed_ids: number[]; voucher_refunds: number }>(
    '/api/plans/cascade-delete',
    payload,
  );
}

export async function deleteServiceRow(
  packageBundleId: number,
  randomId: string,
  packageTotal?: number | string,
): Promise<void> {
  // Backend (`PlanService::deletePackageService`) reads `id`, not
  // `package_bundle_id`. The mismatch silently failed the SPA's
  // edit-mode delete: the trash fired but nothing happened because
  // the server couldn't find the bundle. Mirrors the legacy admin's
  // plan-form.js / create-plan.js call shape.
  await api.post('/api/packages/deletepackagesservice', {
    id: packageBundleId,
    random_id: randomId,
    package_total: packageTotal ?? 0,
    update_status: 1,
  });
}

/**
 * Delete a cash advance (payment row) from a saved plan. Routes to
 * `PackagesController::deletepackageadvancescash` →
 * `PlanService::deletePayment`. The server enforces a "cash_in must
 * still cover cash_out" rule and refuses if deleting this row would
 * leave consumed services uncovered.
 */
export async function deletePackageAdvance(params: {
  packageAdvanceId: number;
  /** Sum of all current cash inflows on the plan (legacy backend uses
   *  this to recompute the post-delete remaining-cash figure). */
  cashReceiveRemain?: number | string;
}): Promise<{ status?: boolean; message?: string; data?: { id: number; cash_receveive_remain?: string } }> {
  return api.post<{ status?: boolean; message?: string; data?: { id: number; cash_receveive_remain?: string } }>(
    '/api/packages/delete/cash',
    {
      package_advance_id: params.packageAdvanceId,
      // Backend column has the legacy "receveive" typo — mirror it
      // to stay wire-compatible.
      cash_receveive_remain: params.cashReceiveRemain ?? 0,
    },
    { raw: true },
  );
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
    {
      raw: true,
      // STABLE idempotency key per plan-creation attempt. The dialog
      // threads one random_id through the whole staging session, so a
      // double-click / reclick-after-lost-ACK re-POSTs the SAME key and the
      // backend replays the first response instead of creating a SECOND
      // plan. (api.ts only auto-generates a random key when none is set.)
      headers: { 'Idempotency-Key': `plan-create-${payload.random_id}` },
    },
  );
}

// ── Membership pre-stage + save ─────────────────────────

/**
 * Server-computed pricing breakdown for a membership row. Mirrors
 * `PlanService::addMembershipService:4028` — tax is computed
 * tax-inclusive against the location's `tax_percentage`. The SPA needs
 * `tax_price` and `tax_including_price` to populate the legacy
 * `Tax` / `Total` fields on the final-save payload; sending them as
 * `'0'` / undefined caused `storeMembershipData` to throw on
 * `Undefined array key "Total"` and silently inserted zero tax.
 */
export type MembershipRowBreakdown = {
  membership_type_id: number;
  service_name: string;
  service_price: string | number;
  net_amount: string | number;
  tax_percentage: string | number;
  tax_exclusive_net_amount: string | number;
  tax_price: string | number;
  tax_including_price: string | number;
};

type MembershipServiceResp = {
  servicesData: {
    membershipsData: {
      id: number;
      membership_type_id: number;
      service_name: string;
      service_price: string | number;
      net_amount: string | number;
      tax_percentage: string | number;
      tax_exclusive_net_amount: string | number;
      tax_price: string | number;
      tax_including_price: string | number;
    };
  };
};

/**
 * Pre-stage a membership row to get the tax breakdown (no DB writes —
 * mirrors how legacy create-membership.js calls savemembership_service
 * to populate the table before the final save). Returns the calculated
 * `tax_price`/`tax_including_price` the save payload needs.
 */
export async function addMembershipRow(payload: {
  membership_id: number;
  location_id: number;
  net_amount: number;
  sold_by?: number | null;
}): Promise<MembershipRowBreakdown> {
  const resp = await api.post<MembershipServiceResp>(
    '/api/packages/savemembership_service',
    payload,
  );
  const md = resp.servicesData.membershipsData;
  return {
    membership_type_id: md.membership_type_id,
    service_name: md.service_name,
    service_price: md.service_price,
    net_amount: md.net_amount,
    tax_percentage: md.tax_percentage,
    tax_exclusive_net_amount: md.tax_exclusive_net_amount,
    tax_price: md.tax_price,
    tax_including_price: md.tax_including_price,
  };
}

export type MembershipLine = {
  /** Matches PlanService::storeMembershipData expectations (field names follow
   *  legacy PascalCase form keys). All keys are required by the backend —
   *  in particular `Total` must be present (storeMembershipData does
   *  `str_replace(',', '', $membership['Total'])` with no null-coalesce
   *  and throws on undefined). `Tax` must be the server-computed value
   *  from `addMembershipRow`, not `'0'`. */
  membershipId: number;
  membershipCodeId: number;
  RegularPrice: string;
  Amount: string;
  Tax: string;
  Total: string;
  serviceName?: string;
  DiscountName?: string | null;
  Type?: string | null;
  DiscountValue?: string;
  sold_by?: number | null;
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

/** File-validation rules that mirror the backend's
 *  `StudentVerificationService::isAllowedFile` exactly. Surfaced here so
 *  the membership dialog can client-side validate before upload, giving
 *  the operator immediate feedback instead of silent server-side skips. */
export const STUDENT_DOC_RULES = {
  allowedExtensions: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'pdf'] as const,
  allowedMimes: [
    'image/jpeg',
    'image/png',
    'image/gif',
    'image/webp',
    'application/pdf',
  ] as const,
  maxFileSizeBytes: 10 * 1024 * 1024,
  /** Cap the upload at 2 documents per submit — typical pair is the
   *  student card front + back / institution ID; more usually means
   *  the operator is dumping unrelated files into the verification
   *  record. */
  maxFiles: 2,
} as const;

export async function saveMembershipPlan(
  payload: SaveMembershipPayload,
  studentDocuments?: File[],
): Promise<{ status: boolean; package_id?: number; message?: string }> {
  // Multipart path when student documents are attached. The backend
  // (`PackagesController::savepackages`) reads `student_documents[]`
  // off `$request->file(...)` and stores them immediately under
  // storage/app/student_verifications, then carries the resulting
  // paths into `PlanService::storeMembershipData` via the
  // `pre_stored_document_paths` data key. Nested arrays (notably
  // `package_memberships`) get JSON-stringified into a single form
  // field — the backend already handles both array-and-string-shaped
  // inputs at that key.
  if (studentDocuments && studentDocuments.length > 0) {
    const fd = new FormData();
    fd.append('random_id', payload.random_id);
    fd.append('patient_id', String(payload.patient_id));
    fd.append('location_id', String(payload.location_id));
    fd.append('appointment_id', payload.appointment_id);
    fd.append('plan_type', payload.plan_type);
    fd.append('total', payload.total);
    fd.append('package_memberships', JSON.stringify(payload.package_memberships));
    if (payload.payment_mode_id != null) fd.append('payment_mode_id', String(payload.payment_mode_id));
    if (payload.cash_amount != null) fd.append('cash_amount', String(payload.cash_amount));
    fd.append('has_student_documents', '1');
    for (const file of studentDocuments) {
      fd.append('student_documents[]', file);
    }
    return await api.post<{ status: boolean; package_id?: number; message?: string }>(
      '/api/packages/savepackages',
      fd,
      { raw: true },
    );
  }

  return await api.post<{ status: boolean; package_id?: number; message?: string }>(
    '/api/packages/savepackages',
    payload,
    { raw: true },
  );
}

/**
 * Edit/update an existing membership plan. Maps to the legacy
 * `PackagesController::updateMembershipPlan` (POST
 * `/api/packages/update_membership_plan`).
 *
 * Backend handles three orthogonal operations in one request:
 *   1. Document removal — `documents_to_remove` is a JSON-stringified
 *      array of file paths to delete from `student_verifications`.
 *   2. Document upload — `student_documents[]` files are stored and
 *      appended to (or initialise) the verification record.
 *   3. Payment add — when `payment_mode_id` + `cash_amount > 0` are
 *      present, a new `package_advances` row is written.
 *
 * After the writes the backend recomputes paid-status. If the plan is
 * fully paid (and, for student memberships, has at least one document),
 * the membership is consumed (is_consumed=1, start/end dates set on the
 * `memberships` row, assigned_at stamped). Operator never has to flip
 * activation manually.
 */
export type UpdateMembershipPlanPayload = {
  packageId: number;
  patientId: number;
  locationId: number;
  appointmentId: number | string | null;
  membershipTypeId: number;
  isStudentMembership: boolean;
  /** Server-relative paths to remove from `student_verifications`. */
  documentsToRemove: string[];
  /** New documents to upload. */
  studentDocuments: File[];
  paymentModeId: number | null;
  cashAmount: number;
  /** Currently-known plan total — used by the backend to guard the
   *  consume-on-fully-paid check. Pass the same `taxIncluding` total
   *  the dialog displays. */
  grandTotal: number;
};

export async function updateMembershipPlan(
  payload: UpdateMembershipPlanPayload,
): Promise<{ status: boolean; message?: string; consumed?: boolean }> {
  const fd = new FormData();
  fd.append('package_id', String(payload.packageId));
  fd.append('patient_id', String(payload.patientId));
  fd.append('location_id', String(payload.locationId));
  if (payload.appointmentId != null) {
    fd.append('appointment_id', String(payload.appointmentId));
  }
  fd.append('membership_type_id', String(payload.membershipTypeId));
  fd.append('is_student_membership', payload.isStudentMembership ? '1' : '0');
  if (payload.documentsToRemove.length > 0) {
    fd.append('documents_to_remove', JSON.stringify(payload.documentsToRemove));
  }
  for (const file of payload.studentDocuments) {
    fd.append('student_documents[]', file);
  }
  if (payload.paymentModeId != null && payload.cashAmount > 0) {
    fd.append('payment_mode_id', String(payload.paymentModeId));
    fd.append('cash_amount', String(payload.cashAmount));
  }
  fd.append('grand_total', String(payload.grandTotal));

  return await api.post<{ status: boolean; message?: string; consumed?: boolean }>(
    '/api/packages/update_membership_plan',
    fd,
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
  /** Doctor on the consultation that anchors this plan. Used by the
   *  add-row flow as a fallback when `formData.appointmentArray`
   *  doesn't yet (or doesn't ever) carry the matching entry — without
   *  this, newly staged `package_services.sold_by` would silently
   *  resolve to `null` and the rows would drop out of upsell reports. */
  appointment_doctor_id?: number | null;
  /** "Sold by" candidate set already resolved server-side at edit
   *  load time — same shape as `fetchSoldByCandidates`, so the dialog
   *  can populate the dropdown without a second roundtrip. The
   *  backend keys this `users` and `selectedUserId` (legacy naming).
   *  Mirrored in this type as the same field names. */
  users?: Record<string, string>;
  selectedUserId?: number | null;
  /** Membership-only: paths of student verification documents already
   *  on the server for this plan. Backend resolves these from the
   *  `student_verifications` row keyed by `package_id`; empty array
   *  when no verification record exists. The membership edit dialog
   *  uses this to seed previews and to compute `documents_to_remove`
   *  on save. */
  student_documents?: string[];
};

export async function fetchPlanEditData(packageId: number): Promise<EditFormData> {
  // Route is registered under the `plans/*` prefix
  // (routes/api/appointments-admin.php:146), not `packages/*`. The earlier
  // `packages/edit/{id}` path 404'd because no route with that prefix is
  // defined — `packages.edit_cash` and `packages.refund.edit` exist but are
  // different endpoints.
  type RawPackageService = {
    service_id: number;
    service?: { id: number; name: string } | null;
    tax_including_price: string | number;
    tax_price: string | number;
    tax_exclusive_price?: string | number;
    is_consumed?: boolean | number;
    // Per-session consumption queue position for configurable Buy/Get
    // groups: 1 = BUY, 2 = priced GET, 3 = complimentary GET. Zero on
    // non-configurable sessions. Pulled through to `BundleChildRow`
    // and bubbled up to `StagedPlanRow.consumption_order` for
    // configurable groups so the UI can show the queue order.
    consumption_order?: number;
    // Laravel's default `$snakeAttributes = true` snake-cases the
    // `soldBy()` relation key on toJson, so the eager-loaded User
    // lands here as `sold_by` (overwriting the int column of the same
    // name). The earlier `soldBy` lookup always read undefined and
    // every child row's "Sold by" column rendered "—" even when the
    // DB had a name on it.
    sold_by?: { id: number; name: string } | number | null;
  };
  type RawEditData = Omit<EditFormData, 'packagebundles'> & {
    packagebundles: Array<StagedPlanRow & { packageservice?: RawPackageService[] }>;
  };

  const raw = await api.get<RawEditData>(`/api/plans/edit/${packageId}`);
  // Eager-loaded `packageservice` relation lands as a sibling array on
  // each bundle row (see `PlanService::getEditFormData` lines 1234,
  // 1260). Reshape it into `children` so the staged-row consumers
  // (plan create/edit dialog → PlanServicesTable) can render parent +
  // indented child services without each surface re-deriving the
  // structure.
  return {
    ...raw,
    packagebundles: (raw.packagebundles ?? []).map(({ packageservice, ...pb }) => {
      const children = (packageservice ?? []).map((ps) => ({
        service_id: ps.service_id,
        name: ps.service?.name ?? `Service #${ps.service_id}`,
        tax_including_price: ps.tax_including_price,
        tax_price: ps.tax_price,
        tax_exclusive_price: ps.tax_exclusive_price,
        is_consumed: !!ps.is_consumed,
        consumption_order: ps.consumption_order ?? 0,
        // `sold_by` is either the eager-loaded User (when the relation
        // was loaded) or the int column (when it wasn't). Only pull
        // the name when it's the User shape.
        sold_by_name:
          ps.sold_by && typeof ps.sold_by === 'object' ? ps.sold_by.name ?? null : null,
      }));
      // Bubble the configurable consumption order up to the bundle
      // row so the table can render a queue-position badge without
      // expanding children. Configurable bundles are 1 session each,
      // so the first child's order IS the bundle's order. Zero on
      // non-configurable rows.
      const bubbleOrder = pb.config_group_id != null
        ? (children[0]?.consumption_order ?? 0)
        : 0;
      return {
        ...pb,
        consumption_order: bubbleOrder,
        children,
      };
    }),
  };
}

/**
 * Update existing plan. The legacy route was GET /packages/updatepackages
 * (a mutation behind GET — predates REST + CSRF-exposed). The backend now
 * also exposes a POST twin (same controller method, which reads via
 * $request->all()); the SPA uses POST. The GET alias stays for legacy
 * callers but the SPA never issues a GET-mutate.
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
  return await api.post<{ status: boolean; message?: string; data?: { setteled?: number } }>(
    '/api/packages/updatepackages',
    payload,
    { raw: true },
  );
}

/**
 * Download the plan's PDF invoice as a real file. Rendered server-side
 * (dompdf, GET /api/packages/pdf/{id} — account-scoped + permission-gated);
 * the saved filename comes from the server's Content-Disposition
 * (C-{patient_id}-{plan_id}.pdf). This backs the dialog's
 * "Save PDF" button — it must download immediately, not open the
 * print-styled tab (that's the Print button's job).
 */
export function downloadPlanPdf(planId: number): Promise<void> {
  return downloadBlob('GET', `/api/packages/pdf/${planId}`);
}

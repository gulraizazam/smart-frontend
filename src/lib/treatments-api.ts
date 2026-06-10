/**
 * Treatments API client.
 *
 * REST backend routes (see routes/api/api-resources.php → prefix `treatment`):
 *   GET    /api/treatment                          list (paginated)
 *   POST   /api/treatment                          create
 *   GET    /api/treatment/{id}                     show
 *   PUT    /api/treatment/{id}                     update
 *   DELETE /api/treatment/{id}                     delete
 *   PUT    /api/treatment/{id}/status              update status
 *   POST   /api/treatment/{id}/schedule            schedule
 *   GET    /api/treatment/scheduled/list           scheduled
 *   GET    /api/treatment/non-scheduled/list       non-scheduled
 *   GET    /api/treatment/statistics/data          statistics
 *   GET    /api/treatment/{id}/whatsapp-data       whatsapp prefill
 *   POST   /api/treatment/export                   xlsx export
 *   GET    /api/treatment/services/by-location     service dropdown for a centre
 *   GET    /api/treatment/resources/available      available machines for a centre/service
 *
 *   GET    /api/consultancy/invoice/{id}           invoice load (shared)
 *   POST   /api/consultancy/invoice                invoice save (shared)
 *   POST   /api/consultancy/invoice/calculate      base + discount + tax (shared)
 *   POST   /api/consultancy/invoice/calculate-custom    (shared)
 *   POST   /api/consultancy/invoice/check-custom        (shared)
 *   POST   /api/consultancy/invoice/calculate-final     (shared)
 *
 * Treatment is just an appointment of type `treatment`, so the existing
 * consultancy invoice subsystem already handles it (the calculator
 * keys on the appointment row, not the type).  No separate
 * /api/treatment/invoice/* endpoints exist; the SPA reuses the
 * consultancy ones for treatments.
 */

import { api, downloadBlob } from '@/lib/api';
import { consultationsApi, type ConsultancyInvoice } from '@/lib/consultations-api';

/**
 * Treatment invoice payload — superset of the consultancy shape with
 * the treatment-only `packages` / `service_in_plan` fields the
 * dedicated `GET /api/treatment/invoice/{id}` endpoint surfaces.
 */
export type TreatmentInvoice = ConsultancyInvoice & {
  /** Patient's active packages at this centre with unconsumed
   * sessions for the booked service. Operator picks one to consume
   * from; if empty (and `service_in_plan` is also false), a cash flow
   * invoice is the only option. */
  packages?: Array<{ id: number; name: string }>;
  /** True when the service is in any of the patient's active
   * packages at this centre (consumed or not). Drives the "this is
   * an out-of-plan service" warning when packages is empty but the
   * service exists in a depleted plan. */
  service_in_plan?: boolean;
  /** Pre-computed tax-exclusive amount (the legacy save endpoint
   * expects this rather than recomputing). */
  amount_create?: number | string | null;
  /** Pre-computed tax amount. */
  tax_create?: number | string | null;
  /** Saved invoice's `invoice_details` row — only present once the
   *  consumption has been committed. Lets the printable show the
   *  regular price + discount applied, rather than a row of zeros for
   *  complimentary services (which made the saved receipt look like a
   *  consultation invoice with no signal that a discount happened). */
  invoice_line?: {
    service_price: number;
    discount_name: string | null;
    discount_type: string | null;
    discount_price: number;
    net_amount: number;
    tax_exclusive_serviceprice: number;
    tax_percentage: number;
    tax_price: number;
    tax_including_price: number;
  } | null;
};

export type NamedRef = { id: number; name: string };
export type LocationRef = { id: number; name: string; city?: string | null };
export type PatientRef = {
  id: number;
  name: string;
  phone?: string;
  /** Server returns '0' | '1' | '2' (female/male/other) when exposed. */
  gender?: number | string | null;
};

export type Treatment = {
  id: number;
  name: string | null;
  phone?: string | null;
  gender?: number | string | null;
  patient_id: number | null;
  lead_id: number | null;
  appointment_type_id?: number | null;
  appointment_status_id?: number | null;
  service_id?: number | null;
  doctor_id?: number | null;
  location_id?: number | null;
  /** Treatment-specific: the booked machine / operator resource. */
  resource_id?: number | null;
  service?: NamedRef;
  doctor?: NamedRef;
  location?: LocationRef;
  resource?: NamedRef | null;
  appointment_status?: NamedRef & {
    is_arrived?: boolean;
    is_converted?: boolean;
    is_unscheduled?: boolean;
    is_cancelled?: boolean;
  };
  appointment_type?: NamedRef;
  scheduled_date: string | null; // Y-m-d
  scheduled_time: string | null; // H:i:s
  scheduled_at: string | null;   // "Apr 24, 2026 at 03:30 PM"
  arrived_at: string | null;
  converted_at: string | null;
  patient?: PatientRef;
  lead?: NamedRef;
  created_by?: NamedRef | null;
  updated_by?: NamedRef | null;
  rescheduled_by?: NamedRef | null;
  /**
   * Backend-computed lock signals — see consultations-api.ts for the full
   * rationale. `has_paid_invoice` mirrors AppointmentService's paid-invoice
   * lock; `has_children` mirrors AppointmentHelper::isChildExists.
   */
  has_paid_invoice?: boolean;
  has_children?: boolean;
  /** True when a treatment-feedback row exists for this appointment.
   *  Drives the yellow star icon on the listing so operators can spot
   *  which arrived treatments already have feedback recorded. */
  has_feedback?: boolean;
  created_at: string | null;
  updated_at: string | null;
};

/**
 * Same envelope shape the consultations module uses; pagination meta
 * sits as a sibling of `data` at the envelope root.
 */
export type Paginated<T> = {
  success?: boolean;
  status?: boolean;
  message?: string;
  data: T[];
  meta?: {
    current_page: number;
    per_page: number;
    total: number;
    last_page: number;
    from: number | null;
    to: number | null;
  };
  links?: {
    first?: string | null;
    last?: string | null;
    prev?: string | null;
    next?: string | null;
  };
};

/** Sortable columns. Whitelist enforced server-side too — anything
 * not in this set silently falls back to created_at DESC. */
export type TreatmentSortField =
  | 'name'
  | 'scheduled_date'
  | 'created_at'
  | 'updated_at'
  | 'appointment_status_id'
  | 'location_id'
  | 'doctor_id'
  | 'service_id';

export type TreatmentSort = {
  field: TreatmentSortField;
  sort: 'asc' | 'desc';
};

export type TreatmentListFilters = {
  /** Unified patient search — id / phone / name routed by the backend
   * classifier (PatientSearchService::applyPatientFilter). */
  q?: string;
  patient_id?: number | string;
  phone?: string;
  location_id?: number | string;
  doctor_id?: number | string;
  service_id?: number | string;
  /** Mutually exclusive with `service_id` — when the operator picks a
   * service category on the tree filter, send the parent id here and
   * the backend expands to every active child of that category. */
  service_parent_id?: number | string;
  appointment_status_id?: number | string;
  scheduled_date_from?: string;
  scheduled_date_to?: string;
  created_date_from?: string;
  created_date_to?: string;
  /** "true" | "false" — backend checks string value. */
  scheduled?: 'true' | 'false';
  created_by?: number | string;
  updated_by?: number | string;
  rescheduled_by?: number | string;
  sort?: TreatmentSort;
  per_page?: number;
  page?: number;
};

export type TreatmentStatistics = Record<string, number | string>;

export type CreateTreatmentInput = {
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  gender?: 0 | 1 | 2 | null;
  reason?: string | null;
  patient_id?: number | null;
  lead_id?: number | null;
  service_id?: number | null;
  doctor_id?: number | null;
  location_id?: number | null;
  resource_id?: number | null;
  appointment_status_id?: number | null;
  appointment_type_id?: number | null;
  city_id?: number | null;
  town_id?: number | null;
  scheduled_date?: string | null;
  scheduled_time?: string | null;
  start?: string | null;
  end?: string | null;
  referred_by?: number | null;
  send_message?: boolean | null;
  new_patient?: boolean | null;
  old_phone?: string | null;
};

export type UpdateTreatmentInput = CreateTreatmentInput;

export type UpdateTreatmentStatusInput = {
  appointment_status_id: number;
  reason?: string;
  /** Required when the chosen status carries `is_cancelled`. FK to
   * cancellation_reasons.id; the backend rejects the change with 422
   * if the status is_cancelled but this is missing. */
  cancellation_reason_id?: number;
};

export type ScheduleTreatmentInput = {
  start: string;       // ISO date/time
  doctor_id: number;
  location_id: number;
  /** Optional machine for treatments — schedule a slot on a specific
   * resource. Backend column is `resource_id`. */
  resource_id?: number | null;
};

/* ───────── Treatment invoice — plan tree + price + save ───────── */

/** A `package_bundles` row joined with the bundle/service name and
 * discount summary. The bundle table renders one of these per row,
 * with its child services nested underneath. */
export type TreatmentInvoiceBundle = {
  id: number;
  package_id: number;
  bundle_id: number | null;
  config_group_id: number | null;
  bundlename: string | null;
  discountname: string | null;
  type: string | null;
  price: number | string | null;
  net_amount: number | string | null;
  tax_including_price: number | string | null;
  tax_price: number | string | null;
  tax_exclusive_price: number | string | null;
  is_exclusive?: number | string | null;
  is_allocate?: number | string | null;
  discount_id?: number | null;
  discount_type?: string | null;
  discount_price?: number | string | null;
  discount_name?: string | null;
};

/** A `package_services` row joined with its service name + the
 * package_bundle's config_group_id. The bundle table picks one of
 * these to consume. */
export type TreatmentInvoiceService = {
  id: number;
  package_id: number;
  service_id: number;
  package_bundle_id: number | null;
  servicename: string | null;
  config_group_id: number | null;
  is_consumed: number | boolean;
  consumption_order: number | null;
  tax_exclusive_price: number | string | null;
  tax_price: number | string | null;
  tax_including_price: number | string | null;
  tax_percentage: number | string | null;
  price: number | string | null;
  /** Minimum cumulative payment this session needs before it can be consumed
   *  — the REGULAR price for a bundle/package line (floored at sold), else the
   *  sold price. Server-computed (mirrors saveinvoice). The consume gate uses
   *  this instead of the sold `tax_including_price`. */
  required_to_consume?: number | string | null;
};

/** Response from `GET /api/treatment/invoice/{id}/plan/{packageId}`. */
export type TreatmentInvoicePlanInfo = {
  package_bundles: TreatmentInvoiceBundle[];
  package_services: TreatmentInvoiceService[];
  /** Total of `package_advances.cash_amount` where `cash_flow = 'in'`. */
  total_plan_payments: number;
  /** Sum of `tax_including_price` across already-consumed services. */
  total_consumed_value: number;
  /** Cumulative REGULAR requirement of already-consumed sessions (mirrors
   *  saveinvoice's `consumedRequired`). The gate adds this to the current
   *  session's `required_to_consume`, capped at `total_plan_value`. */
  total_consumed_required?: number;
  /** Sold plan total — caps the requirement so a client never has to pay more
   *  than the plan's price. */
  total_plan_value?: number;
  /** True when payments cover the full plan (1-rupee tolerance). */
  is_plan_fully_paid: boolean;
  /** Map of `config_group_id → services in that group` (for the
   * client-side ordering lock check). */
  config_group_services: Record<string, Array<{
    id: number;
    is_consumed: number | boolean;
    consumption_order: number;
    tax_including_price: number | string;
    config_group_id: number;
    servicename: string;
  }>>;
};

/** Response from `GET /api/treatment/invoice/{id}/package-price`. */
export type TreatmentInvoicePackagePrice = {
  amount: number;
  tax_price: number;
  service_price: number;
  outstanding: number;
  settle_amount: number;
  balance: number;
  remaining: number;
};

/** Payload for `POST /api/treatment/invoice` — the full plan-consumption
 * save. Mirrors the legacy `AppointmentInvoiceController::saveinvoice`
 * request shape. */
export type SaveTreatmentInvoiceInput = {
  appointment_id: number;
  package_id: number | null;
  package_service_id: number | null;
  amount_create: number;
  tax_create: number;
  price: number;
  cash: number;
  settle: number;
  outstand: number;
  balance: number;
  remaining: number;
  package_mode_id: number | string;
  /** 1 = consuming a service from the bundle, 0 = paying for the
   * bundle as a whole. The legacy modal flips this based on which
   * checkbox the operator picks; for our flow it's always 1 since the
   * SPA only surfaces the consume-a-service path. */
  checked_treatment: 0 | 1;
  /** When `checked_treatment = 1` and the appointment has the
   * `tax_both` treatment, this is the `is_exclusive` toggle. We pass
   * 0 (inclusive) by default. */
  exclusive_or_bundle: number | string;
  tax_treatment_type_id: number | null;
  /** Optional consultancy upsell tag — `{id}.A` or `{id}.P`. Out of
   * scope for now. */
  appointment_id_consultancy?: string | null;
  /** Optional ISO `created_at` override — used by backdate validation. */
  created_at?: string | null;
};

/** Response from `GET /api/treatments/check-patient-last-treatment`. */
export type CheckPatientLastTreatmentResp = {
  last_treatment: {
    id: number;
    doctor_id: number;
    doctor_name: string;
    service_id: number;
    service_name: string;
    scheduled_date: string | null;
    scheduled_time: string | null;
    /** True when the previous doctor has rota for the proposed slot —
     * we can offer the operator the "schedule with previous doctor"
     * radio without them needing override permission. */
    has_doctor_rota: boolean;
  } | null;
  /** `Gate::allows('can_edit_doctor')` — operators without it can only
   * proceed if the previous doctor is bookable at the new slot. */
  can_edit_doctor: boolean;
};

function toQuery(params: Record<string, unknown>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    if (k === 'sort' && typeof v === 'object') {
      const s = v as Partial<TreatmentSort>;
      if (s.field) qs.set('sort[field]', s.field);
      if (s.sort) qs.set('sort[sort]', s.sort);
      continue;
    }
    qs.set(k, String(v));
  }
  const s = qs.toString();
  return s ? `?${s}` : '';
}

export const treatmentsApi = {
  list: (filters: TreatmentListFilters = {}) =>
    api.get<Paginated<Treatment>>(`/api/treatment${toQuery(filters)}`, { raw: true }),

  show: (id: number) => api.get<Treatment>(`/api/treatment/${id}`),

  create: (input: CreateTreatmentInput) =>
    api.post<Treatment>('/api/treatment', input),

  update: (id: number, input: UpdateTreatmentInput) =>
    api.put<Treatment>(`/api/treatment/${id}`, input),

  remove: (id: number) => api.delete<void>(`/api/treatment/${id}`),

  updateStatus: (id: number, input: UpdateTreatmentStatusInput) =>
    api.put<Treatment>(`/api/treatment/${id}/status`, input),

  schedule: (id: number, input: ScheduleTreatmentInput) =>
    api.post<Treatment>(`/api/treatment/${id}/schedule`, input),

  scheduled: (filters: Partial<TreatmentListFilters> = {}) =>
    api.get<Treatment[]>(`/api/treatment/scheduled/list${toQuery(filters)}`),

  nonScheduled: (filters: Partial<TreatmentListFilters> = {}) =>
    api.get<Treatment[]>(`/api/treatment/non-scheduled/list${toQuery(filters)}`),

  statistics: (filters: Partial<TreatmentListFilters> = {}) =>
    api.get<TreatmentStatistics>(`/api/treatment/statistics/data${toQuery(filters)}`),

  /**
   * Check whether the same patient already has an "Arrived" treatment
   * for this service performed by a different doctor. Powers the
   * create/edit form's "use the previous doctor" warning panel.
   *
   * Endpoint: GET /api/treatments/check-patient-last-treatment
   * Returns `{ last_treatment: { id, doctor_id, doctor_name, service_id,
   * service_name, scheduled_date, scheduled_time, has_doctor_rota } | null,
   * can_edit_doctor: boolean }`. `last_treatment === null` means no
   * conflict — proceed normally.
   */
  checkPatientLastTreatment: (params: {
    patient_id: number;
    service_id: number;
    location_id: number;
    /** ISO `YYYY-MM-DDTHH:mm:ss` — used to validate the previous doctor
     * still has rota at the new slot. */
    start?: string | null;
    /** Pass the row id when checking on edit so the check ignores the
     * row itself; omit on create. */
    exclude_appointment_id?: number | null;
  }) => {
    const qs = new URLSearchParams();
    qs.set('patient_id', String(params.patient_id));
    qs.set('service_id', String(params.service_id));
    qs.set('location_id', String(params.location_id));
    if (params.start) qs.set('start', params.start);
    if (params.exclude_appointment_id) qs.set('exclude_appointment_id', String(params.exclude_appointment_id));
    return api.get<CheckPatientLastTreatmentResp>(
      `/api/treatments/check-patient-last-treatment?${qs.toString()}`,
    );
  },

  exportXlsx: (filters: Partial<TreatmentListFilters> = {}) =>
    downloadBlob('POST', '/api/treatment/export', filters, 'treatments.xlsx'),

  /** Treatment-specific lookup: services available at a given centre. */
  servicesByLocation: (locationId: number) =>
    api.get<Array<{ id: number; name: string }>>(
      `/api/treatment/services/by-location?location_id=${locationId}`,
    ),

  /** Treatment-specific lookup: machines/operators available for a
   * given centre (and optionally narrowed to a service). */
  availableResources: (locationId: number, serviceId?: number | null) => {
    const params = new URLSearchParams({ location_id: String(locationId) });
    if (serviceId) params.set('service_id', String(serviceId));
    return api.get<Array<{ id: number; name: string; machine_type?: { id: number; name: string } | null }>>(
      `/api/treatment/resources/available?${params.toString()}`,
    );
  },

  /**
   * Invoice subsystem.
   *
   * Treatments use a *dedicated* `show` endpoint
   * (`GET /api/treatment/invoice/{id}`) because the payload differs
   * from consultancy: it surfaces patient packages with unconsumed
   * sessions for the booked service, the `service_in_plan` flag, and
   * the pre-computed tax breakdown the save endpoint expects. The
   * consultancy invoice endpoint doesn't compute any of that.
   *
   * Calculate / save / discount endpoints remain shared with
   * consultancy — those are appointment_id-keyed and the math is the
   * same regardless of appointment type.
   */
  invoice: {
    ...consultationsApi.invoice,
    show: (appointmentId: number) =>
      api.get<TreatmentInvoice>(`/api/treatment/invoice/${appointmentId}`),

    /**
     * Bundle + service tree for a chosen plan. Fired when the operator
     * picks a plan from the dropdown — returns the full set of bundles
     * and their child services plus the consumption-lock data the
     * client-side `checkConsumptionLock` rules need.
     */
    plan: (appointmentId: number, packageId: number) =>
      api.get<TreatmentInvoicePlanInfo>(
        `/api/treatment/invoice/${appointmentId}/plan/${packageId}`,
      ),

    /**
     * Per-service price lookup. Fired when the operator selects a
     * specific service row in the bundle table — returns the
     * tax-exclusive amount, the tax, the live outstanding/settle, the
     * patient's plan balance, and the `remaining` flag the save
     * payload needs to know whether this is a partial bundle
     * consumption.
     */
    packagePrice: (appointmentId: number, params: { package_id: number; package_service_id: number }) => {
      const qs = new URLSearchParams({
        package_id: String(params.package_id),
        package_service_id: String(params.package_service_id),
      });
      return api.get<TreatmentInvoicePackagePrice>(
        `/api/treatment/invoice/${appointmentId}/package-price?${qs.toString()}`,
      );
    },

    /**
     * Save the consumed-from-plan invoice. Routed at the legacy
     * `AppointmentInvoiceController::saveinvoice` so all the package
     * advances writes, audit logging, SMS triggers and Arrived-status
     * transition stay in one canonical place. Returns
     * `{ invoice_id }` on success or `{ setteled: 1 }` /
     * `{ consumption_locked: 1 }` on the two known business-error paths.
     */
    saveTreatment: (input: SaveTreatmentInvoiceInput) =>
      api.post<{ invoice_id: number }>('/api/treatment/invoice', input),
  },
};

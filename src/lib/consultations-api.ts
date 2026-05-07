/**
 * Consultations API client.
 *
 * REST backend routes (see routes/api/api-resources.php → prefix `consultancy`):
 *   GET    /api/consultancy                              list (paginated)
 *   POST   /api/consultancy                              create
 *   GET    /api/consultancy/{id}                         show
 *   PUT    /api/consultancy/{id}                         update
 *   DELETE /api/consultancy/{id}                         delete
 *   PUT    /api/consultancy/{id}/status                  update status
 *   POST   /api/consultancy/{id}/schedule                schedule
 *   GET    /api/consultancy/scheduled/list               scheduled
 *   GET    /api/consultancy/non-scheduled/list           non-scheduled
 *   GET    /api/consultancy/statistics/data              statistics
 *   GET    /api/consultancy/{id}/whatsapp-data           whatsapp prefill
 *   POST   /api/consultancy/export                       xlsx export
 *
 *   GET    /api/consultancy/invoice/{id}                 invoice load
 *   POST   /api/consultancy/invoice                      invoice save
 *   POST   /api/consultancy/invoice/calculate            base + discount + tax
 *   POST   /api/consultancy/invoice/calculate-custom     custom-discount preview
 *   POST   /api/consultancy/invoice/check-custom         is the discount custom?
 *   POST   /api/consultancy/invoice/calculate-final      outstanding + settle
 *
 * Backend UI label is "Consultancies"; the resource is an appointment of
 * type `consultancy` so several nested fields share appointment shape.
 */

import { api, downloadBlob } from '@/lib/api';

export type ConsultancyType = 'in_person' | 'virtual';

export type NamedRef = { id: number; name: string };
export type LocationRef = { id: number; name: string; city?: string | null };
export type PatientRef = {
  id: number;
  name: string;
  phone?: string;
  /** Server returns '0' | '1' | '2' (female/male/other) when exposed. */
  gender?: number | string | null;
};

export type Consultancy = {
  id: number;
  name: string | null;
  phone?: string | null;
  /** Server may return gender as a top-level field when exposed. */
  gender?: number | string | null;
  patient_id: number | null;
  lead_id: number | null;
  consultancy_type: ConsultancyType | null;
  consultancy_type_label: string;
  service?: NamedRef;
  doctor?: NamedRef;
  location?: LocationRef;
  appointment_status?: NamedRef & {
    /** Flag fields surfaced so the SPA can distinguish system-managed
     *  statuses without a fragile substring match on the name. */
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
  /** User who last modified the row (audit column `updated_by`). */
  updated_by?: NamedRef | null;
  /** User who marked the appointment as converted/arrived. The legacy
   * admin surfaces this column under the "Rescheduled By" label, so the
   * naming sticks here for parity. */
  rescheduled_by?: NamedRef | null;
  /**
   * Backend-computed lock signals so the SPA's status dialog and Delete
   * affordance can mirror the server-side guards without an extra round
   * trip. `has_paid_invoice` mirrors AppointmentService::updateAppointmentStatus
   * paid-invoice lock; `has_children` mirrors AppointmentHelper::isChildExists.
   * Optional during the rollout — older backends omit them and the SPA
   * falls back to its in-memory status-flag check.
   */
  has_paid_invoice?: boolean;
  has_children?: boolean;
  created_at: string | null;
  updated_at: string | null;
};

/**
 * Raw envelope from `GET /api/consultancy`. Pagination metadata lives
 * **alongside** `data`, not nested inside it:
 *
 *   { success, message, data: Consultancy[], meta: {...}, links: {...} }
 *
 * Because the api client's default unwrap returns `envelope.data`, we
 * lose the sibling `meta`/`links` fields — so this endpoint needs
 * `{ raw: true }` on the fetch. `paginate=false` returns the same shape
 * minus `meta`/`links` (flat array at `data`).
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

/**
 * Columns the backend will accept for sorting. See
 * `Api\ConsultancyController::resolveSort()` — anything outside this
 * allow-list silently falls back to `created_at DESC` server-side.
 */
export type ConsultancySortField =
  | 'name'
  | 'scheduled_date'
  | 'created_at'
  | 'updated_at'
  | 'appointment_status_id'
  | 'location_id'
  | 'doctor_id'
  | 'service_id';

export type ConsultancySort = {
  field: ConsultancySortField;
  /** Mirrors the legacy datatable wire format — lowercase asc/desc. */
  sort: 'asc' | 'desc';
};

export type ConsultancyListFilters = {
  /** Unified patient search — id / phone / name routed by the backend
   * classifier (PatientSearchService::applyPatientFilter). */
  q?: string;
  patient_id?: number | string;
  phone?: string;
  location_id?: number | string;
  doctor_id?: number | string;
  service_id?: number | string;
  appointment_status_id?: number | string;
  scheduled_date_from?: string;
  scheduled_date_to?: string;
  created_date_from?: string;
  created_date_to?: string;
  /** "true" | "false" (backend checks string value). Omit to include both. */
  scheduled?: 'true' | 'false';
  /** Advanced filters — only honoured once the backend `index` action
   * reads them from `$request->only([...])`. Submitted as opt-in from
   * the "Add filter" shelf on the list page. */
  created_by?: number | string;
  updated_by?: number | string;
  rescheduled_by?: number | string;
  /** Mirrors the legacy datatable shape `?sort[field]=…&sort[sort]=…`.
   * Encoded by `toQuery` into the same nested form. */
  sort?: ConsultancySort;
  per_page?: number;
  page?: number;
};

export type ConsultancyStatistics = Record<string, number | string>;

export type CreateConsultancyInput = {
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  gender?: 0 | 1 | 2 | null;
  consultancy_type?: ConsultancyType | null;
  coming_from?: string | null;
  reason?: string | null;
  patient_id?: number | null;
  lead_id?: number | null;
  service_id?: number | null;
  doctor_id?: number | null;
  location_id?: number | null;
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

export type UpdateConsultancyInput = CreateConsultancyInput;

export type UpdateConsultancyStatusInput = {
  appointment_status_id: number;
  /** Optional reason/notes the backend may persist alongside the change. */
  reason?: string;
  /** Required when the chosen status carries `is_cancelled`. FK to
   * cancellation_reasons.id; the backend rejects the change with 422
   * if the status is_cancelled but this is missing. */
  cancellation_reason_id?: number;
};

export type ScheduleConsultancyInput = {
  start: string;       // ISO date/time
  doctor_id: number;
  location_id: number;
};

function toQuery(params: Record<string, unknown>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    // Sort is the only nested key — emit as `sort[field]` / `sort[sort]`
    // so the existing Laravel `getSortBy()`-style consumers parse it
    // exactly the same as the legacy datatable does.
    if (k === 'sort' && typeof v === 'object') {
      const s = v as Partial<ConsultancySort>;
      if (s.field) qs.set('sort[field]', s.field);
      if (s.sort) qs.set('sort[sort]', s.sort);
      continue;
    }
    qs.set(k, String(v));
  }
  const s = qs.toString();
  return s ? `?${s}` : '';
}

/* ───────── WhatsApp prefill ───────── */

export type WhatsappPrefill = {
  /** Phone in PK country-coded form (e.g. `923011234567`). */
  whatsapp: string;
  /** Templated message with `#token#` placeholders already substituted. */
  message: string;
};

/* ───────── Per-consultation activity timeline ───────── */

export type ConsultationActivityRow = {
  id: number;
  /** Activity type slug (e.g. `appointment_rescheduled`, `invoice_created`). */
  type: string;
  /** Plain-text description (HTML stripped). */
  description: string;
  /** Description as rendered by ActivityLogRenderer — leading uppercase
   *  tag (LEAD / APT / RESC / EDIT / RCVD …) becomes a coloured pill in
   *  the SPA via the shared `DescriptionWithTag` component. */
  description_html: string;
  created_at: string | null;
  time_formatted: string | null;
  time_short: string | null;
  actor: { id: number; name: string } | null;
};

/* ───────── Invoice ───────── */

/**
 * `payment_modes` arrives as `{ "0": "Select", "12": "Cash", ... }` —
 * id-keyed object built by `pluck('name', 'id')->prepend('Select','0')`.
 * Discounts arrive as an array (or, in pathological cases, `null` when
 * none configured — coerce to `[]` on read).
 */
export type InvoiceDiscount = {
  id: number;
  name: string;
  slug?: string;
  type?: 'Fixed' | 'Percentage' | string;
  amount?: number | string;
  /** Some payloads include `is_custom` directly; others just rely on slug==='custom'. */
  is_custom?: boolean;
};

export type ConsultancyInvoice = {
  invoice_status: boolean;
  /** Set when `invoice_status === true` — id of the existing paid
   * invoice so the preview can offer reprint without a second fetch. */
  invoice_id?: number | null;
  appointment_id: number;
  price: number | string | null;
  tax: number | string | null;
  tax_amt: number | string | null;
  settle_amount: number | string | null;
  outstanding: number | string | null;
  cash: number | string | null;
  price_tax: number | string | null;
  service: { id: number; name: string; price?: number | string; tax_treatment_type_id?: number | null } | null;
  appointment_type: { id: number; name: string } | null;
  /** `location_info` is the raw Locations row — fields beyond the basic
   * `id/name/tax_percentage` (address, NTN, STN, fdo_phone) are surfaced
   * for the printable invoice header. All optional because not every
   * deployment populates them. */
  location_info: {
    id: number;
    name: string;
    tax_percentage?: number | string;
    address?: string | null;
    fdo_phone?: string | null;
    ntn?: string | null;
    stn?: string | null;
    city?: { id: number; name: string } | null;
  } | null;
  discounts: InvoiceDiscount[] | null;
  payment_modes: Record<string, string> | null;
  patient: { id: number; name: string; phone?: string } | null;
  doctor: { id: number; name: string } | null;
  /** Account model exposes `name`; some deployments also store `email`. */
  account: { id: number; name?: string; email?: string | null } | null;
};

export type CalculateInvoiceInput = {
  /** Required by the request rule even though the service ignores it
   * — the backend FormRequest validates it on every call. */
  appointment_id: number;
  location_id: number;
  price_for_calculation: number;
  discount_id?: number | null;
  tax_treatment_type_id?: number | null;
  /** "1" / "0" — backend reads it as a string for legacy reasons. */
  is_exclusive_consultancy?: '1' | '0';
};

export type CalculateInvoiceResult = {
  status: boolean;
  discount_ava_check?: 'true' | 'false';
  discount_type?: 'Fixed' | 'Percentage' | string;
  discount_price?: number | string;
  /** Net (post-discount) line price. */
  price?: number | string;
  /** Tax percentage applied. */
  tax?: number | string;
  /** Total including tax. */
  tax_amt?: number | string;
};

export type CalculateCustomDiscountInput = {
  location_id: number;
  discount_id: number;
  price: number;
  discount_value: number;
  discount_type: 'Fixed' | 'Percentage';
  tax_treatment_type_id?: number | null;
  is_exclusive_consultancy?: '1' | '0';
};

export type CalculateFinalInput = {
  /** 0 = "amount remaining is real", anything else short-circuits to 0/0. */
  amount_type: number;
  cash?: number;
  price?: number;
  balance?: number;
  outstanding?: number;
  settleamount?: number;
};

export type CalculateFinalResult = {
  status: true;
  outstanding: number;
  settle_amount: number;
};

export type SaveInvoiceInput = {
  appointment_id: number;
  price: number;
  amount_create: number;
  tax_create: number;
  cash: number;
  settle: number;
  payment_mode_id: number | string;
  discount_id?: number | null;
  discount_type?: 'Fixed' | 'Percentage' | null;
  discount_value?: number | null;
  tax_treatment_type_id?: number | null;
  is_exclusive?: 0 | 1;
};

export const consultationsApi = {
  list: (filters: ConsultancyListFilters = {}) =>
    // `raw: true` is required because pagination `meta` sits as a
    // sibling of `data` at the envelope root; the default unwrap
    // would discard it.
    api.get<Paginated<Consultancy>>(`/api/consultancy${toQuery(filters)}`, { raw: true }),

  show: (id: number) => api.get<Consultancy>(`/api/consultancy/${id}`),

  create: (input: CreateConsultancyInput) =>
    api.post<Consultancy>('/api/consultancy', input),

  update: (id: number, input: UpdateConsultancyInput) =>
    api.put<Consultancy>(`/api/consultancy/${id}`, input),

  remove: (id: number) => api.delete<void>(`/api/consultancy/${id}`),

  updateStatus: (id: number, input: UpdateConsultancyStatusInput) =>
    api.put<Consultancy>(`/api/consultancy/${id}/status`, input),

  schedule: (id: number, input: ScheduleConsultancyInput) =>
    api.post<Consultancy>(`/api/consultancy/${id}/schedule`, input),

  scheduled: (filters: Partial<ConsultancyListFilters> = {}) =>
    api.get<Consultancy[]>(`/api/consultancy/scheduled/list${toQuery(filters)}`),

  nonScheduled: (filters: Partial<ConsultancyListFilters> = {}) =>
    api.get<Consultancy[]>(`/api/consultancy/non-scheduled/list${toQuery(filters)}`),

  statistics: (filters: Partial<ConsultancyListFilters> = {}) =>
    api.get<ConsultancyStatistics>(`/api/consultancy/statistics/data${toQuery(filters)}`),

  whatsappData: (id: number) =>
    api.get<WhatsappPrefill>(`/api/consultancy/${id}/whatsapp-data`),

  activities: (id: number) =>
    api.get<{ rows: ConsultationActivityRow[]; count: number }>(
      `/api/consultancy/${id}/activities`,
    ),

  /**
   * Stream the filtered list as an .xlsx. Filters mirror the index;
   * the backend re-keys them to its legacy shape and forces appointment
   * type = consultancy so this can never bleed treatment rows.
   */
  exportXlsx: (filters: Partial<ConsultancyListFilters> = {}) =>
    downloadBlob('POST', '/api/consultancy/export', filters, 'consultancies.xlsx'),

  /* Invoice subsystem */

  invoice: {
    show: (appointmentId: number) =>
      api.get<ConsultancyInvoice>(`/api/consultancy/invoice/${appointmentId}`),

    calculate: (input: CalculateInvoiceInput) =>
      api.post<CalculateInvoiceResult>('/api/consultancy/invoice/calculate', input),

    calculateCustom: (input: CalculateCustomDiscountInput) =>
      api.post<CalculateInvoiceResult>('/api/consultancy/invoice/calculate-custom', input),

    checkCustom: (discountId: number) =>
      api.post<{ is_custom: boolean }>('/api/consultancy/invoice/check-custom', { discount_id: discountId }),

    calculateFinal: (input: CalculateFinalInput) =>
      api.post<CalculateFinalResult>('/api/consultancy/invoice/calculate-final', input),

    save: (input: SaveInvoiceInput) =>
      api.post<{ invoice_id: number }>('/api/consultancy/invoice', input),
  },
};

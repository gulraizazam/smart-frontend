/**
 * Consultations API client.
 *
 * REST backend routes (see routes/api/api-resources.php → prefix `consultancy`):
 *   GET    /api/consultancy                     list (paginated)
 *   POST   /api/consultancy                     create
 *   GET    /api/consultancy/{id}                show
 *   PUT    /api/consultancy/{id}                update
 *   DELETE /api/consultancy/{id}                delete
 *   PUT    /api/consultancy/{id}/status         update status
 *   POST   /api/consultancy/{id}/schedule       schedule
 *   GET    /api/consultancy/scheduled/list      scheduled
 *   GET    /api/consultancy/non-scheduled/list  non-scheduled
 *   GET    /api/consultancy/statistics/data     statistics
 *
 * Backend UI label is "Consultancies"; the resource is an appointment of
 * type `consultancy` so several nested fields share appointment shape.
 */

import { api } from '@/lib/api';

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
  appointment_status?: NamedRef;
  appointment_type?: NamedRef;
  scheduled_date: string | null; // Y-m-d
  scheduled_time: string | null; // H:i:s
  scheduled_at: string | null;   // "Apr 24, 2026 at 03:30 PM"
  arrived_at: string | null;
  converted_at: string | null;
  patient?: PatientRef;
  lead?: NamedRef;
  created_by?: NamedRef;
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

export type ConsultancyListFilters = {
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
    qs.set(k, String(v));
  }
  const s = qs.toString();
  return s ? `?${s}` : '';
}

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
};

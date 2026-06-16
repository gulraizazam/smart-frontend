/**
 * Shared lookup hooks for the appointments / consultancy / treatment UIs.
 *
 * All endpoints live on `/api/appointments/*` under the `auth.api.dual`
 * middleware (token + session both work). Each returns a Laravel-envelope
 * payload with a `dropdown` field that is either an id-keyed object
 * (`{ 3: "Centre A", 7: "Centre B" }`) or a list of objects. We normalise
 * both shapes to `{ id, name }[]` for React consumers.
 *
 * All hooks are React Query-backed and cache aggressively — these lookups
 * change slowly and many dialogs open/close repeatedly during a session.
 */

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

export type LookupItem = { id: number; name: string };

/** Normalise `{ dropdown: ... }` where `...` is either `{ [id]: name }` or `{ id, name }[]`. */
function normaliseDropdown(raw: unknown): LookupItem[] {
  if (!raw) return [];
  // Array of `{ id, name }`
  if (Array.isArray(raw)) {
    return raw
      .map((x) => {
        if (typeof x !== 'object' || x === null) return null;
        const o = x as Record<string, unknown>;
        const id = Number(o.id ?? o.value ?? 0);
        const name = String(o.name ?? o.label ?? o.text ?? '');
        if (!id || !name) return null;
        return { id, name };
      })
      .filter((x): x is LookupItem => x !== null);
  }
  // Id-keyed object
  if (typeof raw === 'object') {
    return Object.entries(raw as Record<string, unknown>)
      .map(([id, name]) => ({ id: Number(id), name: String(name ?? '') }))
      .filter((x) => x.id && x.name);
  }
  return [];
}

type DropdownResp = { dropdown?: unknown };

/* ───────── Locations ───────── */

/**
 * Locations the current user has access to. Optionally scoped to a city.
 * Endpoint: POST /api/appointments/load-locations.
 */
export function useLocations(opts: { cityId?: number; enabled?: boolean } = {}) {
  const { cityId, enabled = true } = opts;
  return useQuery({
    queryKey: ['lookup', 'locations', cityId ?? null],
    queryFn: async () => {
      const raw = await api.post<DropdownResp>('/api/appointments/load-locations', cityId ? { city_id: cityId } : {});
      return normaliseDropdown(raw.dropdown);
    },
    enabled,
    staleTime: 5 * 60_000,
  });
}

/* ───────── Doctors ───────── */

/**
 * Doctors at a location. Returns an empty array when no location is selected.
 * Three role-scoped variants:
 *   - default (`any`)        → POST /api/appointments/load-doctors (all centre doctors)
 *   - `consultant: true`     → consultant-eligible (Consultant / Lifestyle
 *     Consultant / Aesthetic Doctor with can_perform_consultation) — for consultations
 *   - `treatment: true`      → treatment-eligible (Consultant / Lifestyle
 *     Consultant / ALL Aesthetic Doctors) — for treatments
 * `treatment` takes precedence over `consultant` if both are set.
 */
export function useDoctors(
  locationId: number | undefined,
  opts: { consultant?: boolean; treatment?: boolean; enabled?: boolean } = {},
) {
  const { consultant = false, treatment = false, enabled = true } = opts;
  const variant = treatment ? 'treatment' : consultant ? 'consultant' : 'any';
  return useQuery({
    queryKey: ['lookup', 'doctors', variant, locationId ?? null],
    queryFn: async () => {
      if (!locationId) return [] as LookupItem[];
      const path = treatment
        ? '/api/appointments/load-treatment-doctors'
        : consultant
          ? '/api/appointments/load-consultant-doctors'
          : '/api/appointments/load-doctors';
      const raw = await api.post<DropdownResp>(path, { location_id: locationId });
      return normaliseDropdown(raw.dropdown);
    },
    enabled: enabled && !!locationId,
    staleTime: 2 * 60_000,
  });
}

/* ───────── Patient (phone) search ───────── */

export type PatientLead = {
  status: number;
  patient_id: number | string;
  phone: string | null;
  cnic: string | null;
  gender: string | null;
  dob: string | null;
  address: string | null;
  town_id: number | null;
  referred_by: number | null;
  name: string | null;
  email: string | null;
  service_id: number | null;
  lead_source_id: number | null;
  lead_id?: number | string;
};

/**
 * Fetch-by-phone patient lookup used by the legacy "check if patient
 * exists" flow inside the create form. `status=0` means a patient was
 * found; `status=1` means not — the caller will create a new one inline.
 * Endpoint: POST /api/appointments/load/lead.
 */
export function usePatientByPhone(phone: string | undefined, opts: { enabled?: boolean } = {}) {
  const { enabled = true } = opts;
  return useQuery({
    queryKey: ['lookup', 'patient-by-phone', phone ?? ''],
    queryFn: () => api.post<PatientLead>('/api/appointments/load/lead', { phone }),
    enabled: enabled && !!phone && phone.length >= 4,
    staleTime: 30_000,
  });
}

/* ───────── Appointment status tree (for a specific appointment) ───────── */

export type StatusBase = { id: number; name: string; is_comment?: number | boolean; parent_id?: number | null };
export type AppointmentWithStatus = {
  id: number;
  appointment_status?: {
    id: number;
    name?: string;
    parent_id?: number | null;
    is_comment?: number | boolean;
  } | null;
  appointment_status_id?: number;
  // Saved cancellation reason + free-text comment, so the status dialog can
  // pre-fill them when reopened on an already-cancelled appointment.
  cancellation_reason_id?: number | null;
  reason?: string | null;
};

export type StatusTreeResponse = {
  appointment: AppointmentWithStatus | null;
  /**
   * Parent (base) status list. Backend uses `pluck('name', 'id')` so
   * this is an id-keyed object (`{ "1": "Scheduled" }`) at the wire —
   * typed as `unknown` here; consumers should normalise via
   * `normaliseStatusDropdown`.
   */
  base_appointment_statuses: unknown;
  /** Children of the currently-selected parent — same id-keyed shape. */
  appointment_statuses: unknown;
  /** Map of id → { id, parent_id, is_comment }, used to decide whether to show the reason textarea. */
  base_appointments: Record<string, { id: number; parent_id: number | null; is_comment: number | boolean }>;
  /**
   * Config id of the "Didn't show up" status
   * (`config('constants.appointment_status_not_show')`, value 3 in the
   * default seed). Used by the backend's no-show counter logic — it is
   * NOT a list of statuses to hide from the dropdown, despite the
   * misleading variable name. Kept here for future SPA flows that need
   * to apply the same no-show counter rule.
   */
  appointment_status_not_show?: number;
  cancellation_reason_other_reason?: number | string;
};

/**
 * Load the status tree scoped to a specific appointment. The response
 * carries current children for whatever parent the appointment is on,
 * plus a full base_appointments map so we can compute `is_comment` and
 * parent/child relationships purely client-side after the initial load.
 * Endpoint: GET /api/appointments/show/status?id={appointmentId}.
 */
export function useAppointmentStatusTree(appointmentId: number | undefined, opts: { enabled?: boolean } = {}) {
  const { enabled = true } = opts;
  return useQuery({
    queryKey: ['lookup', 'appointment-status-tree', appointmentId ?? null],
    queryFn: () => api.get<StatusTreeResponse>(`/api/appointments/show/status?id=${appointmentId}`),
    enabled: enabled && !!appointmentId,
    staleTime: 60_000,
  });
}

/**
 * Load the children of a given parent status. Used when the user
 * switches the parent in the status-change dialog. Endpoint:
 * POST /api/appointments/load-child-appointment-statuses.
 *
 * The backend uses `pluck('name', 'id')`, which serialises as an
 * id-keyed object (`{ "1": "Scheduled" }`) — not an array — so we
 * normalise here via the shared helper.
 */
export function loadChildStatuses(baseStatusId: number): Promise<StatusBase[]> {
  return api
    .post<{ dropdown: unknown; count: number }>(
      '/api/appointments/load-child-appointment-statuses',
      { appointment_status_id: baseStatusId },
    )
    .then((r) =>
      normaliseDropdown(r.dropdown).map((x) => ({ id: x.id, name: x.name }) as StatusBase),
    )
    .catch(() => []);
}

/** Exposed for callers that receive the same `pluck('name', 'id')` shape. */
export function normaliseStatusDropdown(raw: unknown): StatusBase[] {
  return normaliseDropdown(raw).map((x) => ({ id: x.id, name: x.name }) as StatusBase);
}

/* ───────── Services (tree, categories, children) ───────── */

type ServicesDatatableResp = {
  data: Array<{ id: number; name: string; parent_id: number | null; active?: number }>;
};

export type ServiceRow = { id: number; name: string; parent_id: number | null };

export type ServiceTreeNode = {
  id: number;
  name: string;
  children: Array<{ id: number; name: string }>;
};

/**
 * Base fetch — every active service in the account, flat. All other
 * service hooks below are derived selectors on top of this single
 * cache entry so the form, the filter, and the tree picker all hit
 * one round trip and share a single staleTime window.
 *
 * The legacy `/api/services/datatable` is the only endpoint that
 * returns the full service set in one call; pagination is forced to a
 * generous page so we get every row.
 */
export function useAllActiveServices(opts: { enabled?: boolean } = {}) {
  const { enabled = true } = opts;
  return useQuery({
    queryKey: ['lookup', 'services-all-active'],
    queryFn: async (): Promise<ServiceRow[]> => {
      const resp = await api.post<ServicesDatatableResp>(
        '/api/services/datatable',
        {
          pagination: { page: 1, perpage: 1000 },
          query: { search: { status: '1' } },
        },
        { raw: true },
      );
      return (resp.data ?? []).map((s) => ({
        id: s.id,
        name: s.name,
        // Normalise `0` → `null` so "is parent" checks read consistently.
        parent_id: s.parent_id && s.parent_id !== 0 ? s.parent_id : null,
      }));
    },
    enabled,
    staleTime: 5 * 60_000,
  });
}

/**
 * Parent-level services — the "Service Category" dropdown on the
 * consultation form and consultations list filter. Derived from the
 * shared services fetch.
 */
export function useServiceCategories(opts: { enabled?: boolean } = {}) {
  const all = useAllActiveServices(opts);
  return {
    ...all,
    data: all.data?.filter((s) => s.parent_id === null).map((s) => ({ id: s.id, name: s.name } as LookupItem)),
  };
}

/**
 * Active **child** services — used by the treatment form's service
 * dropdown. Treatments are always booked against a leaf service (the
 * Laravel page hides parents from this dropdown intentionally).
 */
export function useActiveChildServices(opts: { enabled?: boolean } = {}) {
  const all = useAllActiveServices(opts);
  return {
    ...all,
    data: all.data?.filter((s) => s.parent_id !== null).map((s) => ({ id: s.id, name: s.name } as LookupItem)),
  };
}

/**
 * Service tree — parents with their children nested underneath, sorted
 * alphabetically at each level. Powers the tree-style filter pill on
 * the treatments list. Parents with zero children are still emitted so
 * the operator can see categories that have no services yet.
 */
export function useServiceTree(opts: { enabled?: boolean } = {}) {
  const all = useAllActiveServices(opts);
  const tree = useMemo<ServiceTreeNode[] | undefined>(() => {
    if (!all.data) return undefined;
    const parents = all.data.filter((s) => s.parent_id === null);
    const childrenByParent = new Map<number, Array<{ id: number; name: string }>>();
    for (const s of all.data) {
      if (s.parent_id === null) continue;
      const list = childrenByParent.get(s.parent_id) ?? [];
      list.push({ id: s.id, name: s.name });
      childrenByParent.set(s.parent_id, list);
    }
    return parents
      .map((p) => ({
        id: p.id,
        name: p.name,
        children: (childrenByParent.get(p.id) ?? []).slice().sort((a, b) =>
          a.name.localeCompare(b.name),
        ),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [all.data]);
  return { ...all, data: tree };
}

/* ───────── Dropdown of all appointment statuses (flat) ───────── */

/**
 * Flat list of every status (parent + child). Suitable for the Status
 * filter pill on list pages where we don't care about parent/child
 * semantics. Endpoint: GET /api/appointment_statuses/dropdown.
 */
export type AppointmentStatusOption = {
  id: number;
  name: string;
  parent_id: number | null;
  /** Set automatically by the consultation invoice payment path —
   * cannot be picked manually. */
  is_arrived?: boolean;
  /** Set automatically by the package payment path — cannot be
   * picked manually. */
  is_converted?: boolean;
  /** Derived from a missing scheduled_date+time on a treatment —
   * cannot be picked manually. */
  is_unscheduled?: boolean;
  is_cancelled?: boolean;
};

export function useAllAppointmentStatuses(opts: { enabled?: boolean } = {}) {
  const { enabled = true } = opts;
  return useQuery({
    queryKey: ['lookup', 'appointment-statuses-flat'],
    queryFn: () => api.get<AppointmentStatusOption[]>('/api/appointment_statuses/dropdown'),
    enabled,
    staleTime: 5 * 60_000,
  });
}

/* ───────── Cancellation reasons ───────── */

/**
 * Active cancellation reasons for the caller's account, optionally
 * filtered by appointment_type_id. Used by the consultation /
 * treatment status-update dialogs to populate the required
 * Cancellation reason dropdown when an `is_cancelled` status is
 * picked. Backend endpoint: GET /api/cancellation-reasons.
 */
export function useCancellationReasons(opts: {
  appointmentTypeId?: number;
  enabled?: boolean;
} = {}) {
  const { appointmentTypeId, enabled = true } = opts;
  const qs = appointmentTypeId ? `?appointment_type_id=${appointmentTypeId}` : '';
  return useQuery({
    queryKey: ['lookup', 'cancellation-reasons', appointmentTypeId ?? null],
    queryFn: () => api.get<LookupItem[]>(`/api/cancellation-reasons${qs}`),
    enabled,
    staleTime: 5 * 60_000,
  });
}

/* ───────── Active application users (for filter dropdowns) ───────── */

/**
 * Active application users (administrators + operators) scoped to the
 * caller's account. Feeds the Created/Updated/Rescheduled-by filters
 * on the consultations screen — anywhere a user-id filter is offered,
 * we want a name picker, not a "type the id" textbox.
 *
 * Endpoint: GET /api/users/dropdown/application-users.
 */
export function useApplicationUsers(opts: { enabled?: boolean } = {}) {
  const { enabled = true } = opts;
  return useQuery({
    queryKey: ['lookup', 'application-users'],
    queryFn: () => api.get<LookupItem[]>('/api/users/dropdown/application-users'),
    enabled,
    staleTime: 5 * 60_000,
  });
}

/* ───────── Doctor rota (for a given date + doctor) ───────── */

/**
 * Doctor rota + existing appointments + selected time-slot flags for a
 * specific date. Used by the schedule dialog to disable unavailable
 * slots. Endpoint: POST /api/appointments/load-doctor-rota.
 */
export type RotaResponse = {
  resource_has_rota_day?: unknown;
  machine_has_rota_day?: unknown;
  selected?: unknown;
};

export function loadDoctorRota(params: {
  doctor_id: number;
  scheduled_date: string;
  location_id: number;
  appointment_id?: number | null;
}): Promise<RotaResponse> {
  return api.post<RotaResponse>('/api/appointments/load-doctor-rota', params);
}

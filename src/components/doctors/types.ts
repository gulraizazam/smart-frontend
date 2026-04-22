/**
 * Doctor wire-format — from:
 *   POST   /api/doctors/datatable
 *   GET    /api/doctors/create
 *   POST   /api/doctors                   { name, email, phone, gender, password, roles?, user_type_id?, can_perform_consultation? }
 *   GET    /api/doctors/{id}/edit
 *   PUT    /api/doctors/{id}              { name, email, phone, gender, roles?, user_type_id?, can_perform_consultation? }
 *   DELETE /api/doctors/{id}
 *   POST   /api/doctors/status            { id, status }
 *   GET    /api/doctors/password/{id}
 *   PATCH  /api/doctors/password          { id, password, password_confirmation }   (id is a plain int — unlike users)
 */

export type DoctorRow = {
  id: number;
  name: string;
  email: string;
  phone?: string | null;
  gender: string;
  roles: string[];
  active: 0 | 1 | boolean;
  /** Duplicate of `active` in the wire format — ignore either. */
  status?: 0 | 1 | boolean;
  created_at: string;
};

export type DoctorsListPermissions = {
  edit?: boolean;
  change_password?: boolean;
  active?: boolean;
  inactive?: boolean;
  delete?: boolean;
  allocate?: boolean;
  contact?: boolean;
};

export type DoctorsDatatableResponse = {
  data: DoctorRow[];
  permissions?: DoctorsListPermissions;
  filter_values?: {
    roles?: Record<string, string>;
    gender_array?: Record<string, string>;
    status?: Record<string, string>;
  };
  meta: {
    field: string;
    page: number;
    pages: number;
    perpage: number;
    total: number;
    sort: string;
  };
};

export type UserTypeLookup = Record<string, string>;

export type DoctorCreateLookup = {
  locations?: Record<string, string>;
  userstype?: UserTypeLookup;
  roles?: Record<string, string>;
  /** Permission groups tree returned by NodesTree — kept as unknown-shaped since we don't render it in the modal. */
  Services?: unknown;
  DoctorServices?: unknown;
  user?: { gender?: number | null; phone?: string | null };
};

export type DoctorEditLookup = DoctorCreateLookup & {
  user: {
    id: number;
    name: string;
    email: string;
    phone?: string | null;
    gender?: number | string | null;
    user_type_id?: number | null;
    can_perform_consultation?: 0 | 1;
  };
  user_has_locations?: number[];
  user_roles?: number[];
};

export type DoctorPasswordLookup = {
  id: number;
  name: string;
  email: string;
};

export type DoctorFormPayload = {
  name: string;
  email: string;
  phone: string;
  gender: '1' | '2';
  user_type_id?: number;
  roles?: number[];
  password?: string;
  can_perform_consultation?: 0 | 1;
};

/* ------------------------------------------------------------------ *
 * Allocation (locations + services)
 *
 *   GET  /api/doctors/locations/{id}          → { doctor, location, doctor_has_location }
 *   GET  /api/doctors/get-service             → { services, locaiton_id_1 }
 *       ^ query: ?doctor_id={id}&id={locationId}
 *       ^ note: `locaiton_id_1` is a typo in the backend payload; kept as-is.
 *   POST /api/doctors/save_service            { doctor_id, id: "locId,svcId" }
 *   POST /api/doctors/delete_service          { id: allocationId }
 *
 * Both POSTs use the SimpleApiResponse shape `{ status: bool, message, data }`
 * and non-success cases arrive as HTTP 200 — the api client's envelope-failure
 * branch already surfaces these as ApiError with the backend message.
 * ------------------------------------------------------------------ */

/** Row shape the location endpoint returns for existing allocations. */
export type DoctorLocationAllocation = {
  id: number;
  user_id: number;
  location_id: number;
  service_id: number;
  is_allocated?: 0 | 1;
  service?: { id: number; name: string; parent_id?: number | null; slug?: string } | null;
  location?: {
    id: number;
    name: string;
    city?: { id: number; name: string } | null;
  } | null;
};

/** `LocationsWidget::generateDropDownArray` — region → children grouping. */
export type LocationDropdownNode = {
  id: number | string;
  name?: string;
  optgroup?: string;
  region_name?: string;
  children?:
    | Record<string, { id: number | string; name?: string; slug?: string }>
    | Array<{ id: number | string; name?: string; slug?: string }>;
};

export type DoctorAllocationLookup = {
  doctor: { id: number; name?: string };
  location:
    | Array<LocationDropdownNode>
    | Record<string, LocationDropdownNode | string>;
  doctor_has_location: DoctorLocationAllocation[];
};

/** Service tree branch as returned by `get-service`. */
export type DoctorServiceTreeNode = {
  id: number;
  name: string;
  parent_id?: number | null;
  slug?: string;
  children?: Record<string, DoctorServiceTreeNode>;
};

export type DoctorServicesLookup = {
  services: Record<string, DoctorServiceTreeNode> | DoctorServiceTreeNode[];
  /** Legacy typo preserved on the wire. */
  locaiton_id_1?: number | string;
};


/**
 * Application-user wire-format types.
 *
 * Server contracts (see app/Http/Controllers/Api/ApplicationUserController +
 * app/Http/Resources/User/ApplicationUserResource):
 *
 *   POST   /api/users/datatable    → { data: UserRow[], meta, permissions, filter_values, active_filters }
 *   GET    /api/users/create       → { roles, locations, warehouse, user }
 *   POST   /api/users              → {}
 *   GET    /api/users/{user}/edit  → { user, roles, locations, warehouse, user_has_locations, user_has_warehouse, user_roles }
 *   PUT    /api/users/{user}       → {}
 *   DELETE /api/users/{user}       → {}
 *   POST   /api/users/status       → {}       body: { id, status }
 *   GET    /api/users/password/{id}            (HTML modal in legacy; we derive the encrypted id client-side via the edit endpoint)
 *   PATCH  /api/users/password     → {}       body: { id (encrypted), password, password_confirmation }
 */

export type UserRow = {
  id: number;
  name: string;
  email: string;
  /** Whittled to '***********' when the caller lacks the `contact` gate. */
  phone?: string | null;
  gender: string;
  locations: string[];
  roles: string[];
  created_at: string;
  active: 0 | 1 | boolean;
  hr_managed?: 0 | 1;
};

export type UsersListPermissions = {
  edit?: boolean;
  change_password?: boolean;
  active?: boolean;
  inactive?: boolean;
  delete?: boolean;
  contact?: boolean;
};

export type UsersFilterValues = {
  roles?: Record<string, string>;      // { id: name }
  locations?: Record<string, string>;  // { id: full_address }
  status?: Record<string, string>;
};

export type UsersDatatableResponse = {
  data: UserRow[];
  meta: {
    field: string;
    page: number;
    pages: number;
    perpage: number;
    total: number;
    sort: string;
  };
  permissions?: UsersListPermissions;
  filter_values?: UsersFilterValues;
  active_filters?: Record<string, unknown>;
};

/** Location tree row returned by `LocationsWidget::generateDropDownArray`. */
export type LocationDropdownNode = {
  id: number | string;
  name?: string;
  optgroup?: string;
  region_name?: string;
  children?:
    | Record<string, { id: number | string; name?: string; slug?: string }>
    | Array<{ id: number | string; name?: string; slug?: string }>;
};

/** Role / location lookup returned by GET /api/users/create */
export type UserCreateLookup = {
  roles: Array<{ id: number; name: string }>;
  locations: Array<LocationDropdownNode> | Record<string, LocationDropdownNode | string>;
  warehouse?: Array<{ id: number; name?: string }>;
};

export type UserEditLookup = {
  user: {
    id: number;
    name: string;
    email: string;
    phone?: string | null;
    gender?: number | string | null;
    hr_managed?: 0 | 1;
  };
  /** Role lookup in {id: name} form (see ApplicationUserService::getEditData). */
  roles: Record<string, string>;
  locations: Array<LocationDropdownNode> | Record<string, LocationDropdownNode | string>;
  warehouse?: Array<{ id: number; name?: string }>;
  /** `generatelocationArrayEdit` returns a flat array of selected location ids. */
  user_has_locations?: Array<number | string>;
  user_has_warehouse?: number[];
  user_roles?: number[];
};

export type UserFormPayload = {
  name: string;
  email: string;
  phone?: string;
  gender?: '1' | '2';
  password?: string;
  roles: number[];
  centers?: Array<number | string>;
  warehouse?: Array<number | string>;
  hr_managed?: 0 | 1;
  old_phone?: string;
};

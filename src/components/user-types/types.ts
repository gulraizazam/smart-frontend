/**
 * User-type wire format (UserTypeResource):
 *
 *   POST   /api/user_types/datatable      → { data: UserTypeRow[], meta, permissions }
 *   GET    /api/user_types/create         → { types: UserTypeOptions }
 *   POST   /api/user_types                 body: { name, type }
 *   GET    /api/user_types/{id}           → { usertype: UserTypeRow }
 *   GET    /api/user_types/{id}/edit      → { usertype: UserTypeRow, types: UserTypeOptions }
 *   PUT    /api/user_types/{id}            body: { name, type }
 *
 * `types` is a `{ value: label }` map sourced from config/constants.user_types
 * (currently "application user", "patient", "practitioner").
 */

export type UserTypeRow = {
  id: number;
  name: string;
  type: string;
  active: 0 | 1 | boolean;
  created_at?: string;
  updated_at?: string;
};

export type UserTypesListPermissions = {
  edit?: boolean;
};

export type UserTypesDatatableResponse = {
  data: UserTypeRow[];
  permissions?: UserTypesListPermissions;
  meta: {
    field: string;
    page: number;
    pages: number;
    perpage: number;
    total: number;
    sort: string;
  };
};

/** `{ key: label }` map returned for the `type` picker. */
export type UserTypeOptions = Record<string, string>;

/**
 * Canonical `type` enum — mirrors `config/constants.user_types` on the
 * backend. Kept here because the two endpoints that expose it disagree
 * on shape:
 *   • `/api/user_types/create`  → `types: UserType[]`   (full records)
 *   • `/api/user_types/{id}/edit` → `types: { key: label }` (config map)
 * The frontend shouldn't care which one it hit — we normalise to this
 * list. Keep in sync with the backend config.
 */
export const USER_TYPE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'application user', label: 'Application user' },
  { value: 'patient', label: 'Patient' },
  { value: 'practitioner', label: 'Practitioner' },
];

/**
 * Normalise whatever `types` payload shape an endpoint hands back into
 * `{ value, label }`. Falls back to USER_TYPE_OPTIONS if the payload is
 * an array of records (so the filter/form always has something to show).
 */
export function normalizeUserTypeOptions(
  raw: unknown,
): Array<{ value: string; label: string }> {
  if (!raw) return USER_TYPE_OPTIONS;
  // `{ key: 'label' }` — the getTypeOptions() shape.
  if (
    typeof raw === 'object' &&
    !Array.isArray(raw) &&
    Object.values(raw as Record<string, unknown>).every((v) => typeof v === 'string')
  ) {
    return Object.entries(raw as Record<string, string>).map(([value, label]) => ({
      value,
      label,
    }));
  }
  // Record-array shape — fall back to the config enum since we'd otherwise
  // render `[object Object]`.
  return USER_TYPE_OPTIONS;
}

export type UserTypePayload = {
  name: string;
  type: string;
};

/**
 * Role wire-format — derived from:
 *   POST /api/roles/datatable
 *   GET  /api/roles/create
 *   GET  /api/roles/{id}/edit
 *   POST /api/roles          { name, permission?[] }
 *   PUT  /api/roles/{id}     { name, permission?[] }
 *   POST /api/roles/duplicate { name, permission?[] }
 *   DELETE /api/roles/{id}
 *
 * The "/create" and "/{id}/edit" endpoints return an identical permissions
 * tree — categories grouping permission families with their children. The
 * SPA flattens the whole thing into a category-scoped checkbox panel.
 *
 * NB: the backend resource still emits `commission` on the row payload for
 * legacy callers. We don't surface it in the SPA — the field is hidden in
 * list/create/edit, and the create/edit dialogs no longer send it back.
 */

export type RoleRow = {
  id: number;
  name: string;
  guard_name?: string;
  created_at?: string;
  updated_at?: string;
  /** Populated by `Role::query()->withCount('users')` on the backend. */
  users_count?: number;
};

export type RolesListPermissions = {
  edit?: boolean;
  duplicate?: boolean;
  delete?: boolean;
};

export type RolesDatatableResponse = {
  data: RoleRow[];
  permissions?: RolesListPermissions;
  meta: {
    field: string;
    page: number;
    pages: number;
    perpage: number;
    total: number;
    sort: string;
  };
};

export type PermissionLeaf = {
  id: number;
  title: string;
  name: string;
  parent_id: number;
};

export type PermissionGroup = {
  id: number;
  title: string;
  name: string;
  parent_id: number;
  category?: string | null;
  /** `name → leaf` map from the backend. */
  children: Record<string, PermissionLeaf>;
  key: string;
};

/** `CategoryName → { groupId: PermissionGroup }` */
export type PermissionCategories = Record<string, Record<string, PermissionGroup>>;

export type RoleFormLookup = {
  categories: PermissionCategories;
  /** Subset excluding Dashboard + Reports — rendered in the main pane. */
  permissions: Record<string, PermissionGroup>;
  dashboard_permissions: Record<string, PermissionGroup>;
  reports_permissions: Record<string, PermissionGroup>;
  /** `{ permissionId: permissionName }` already granted on the role. */
  allowed_permissions: Record<string, string>;
  /** Present on the edit endpoint, absent on create. */
  role?: RoleRow;
};

export type RolePayload = {
  name: string;
  /** Permission *names* (not ids) — the spatie Role API resolves by name. */
  permission?: string[];
};

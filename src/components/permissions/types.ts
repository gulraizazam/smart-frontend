/**
 * Permission module wire-format. Derived from:
 *   POST /api/permissions/datatable
 *   GET  /api/permissions/parent-groups
 *   GET  /api/permissions/create           → { permissions: ParentGroupLookup }
 *   GET  /api/permissions/{id}             → { permission }
 *   GET  /api/permissions/{id}/edit        → { permission, permissions: ParentGroupLookup }
 *   POST /api/permissions                  { name, title?, parent_id?, status? }
 *   PUT  /api/permissions/{id}             { name, title?, parent_id?, status? }
 *   DELETE /api/permissions/{id}
 */

export type PermissionParent = {
  id: number;
  name: string;
};

export type PermissionRow = {
  id: number;
  name: string;
  title?: string | null;
  main_group: 0 | 1;
  parent_id?: number | null;
  status: 0 | 1 | boolean;
  guard_name?: string;
  created_at?: string;
  sort_order?: number | null;
  parent?: PermissionParent | null;
};

export type PermissionsListPermissions = {
  create?: boolean;
  edit?: boolean;
  delete?: boolean;
  manage?: boolean;
};

export type PermissionsDatatableResponse = {
  data: PermissionRow[];
  permissions?: PermissionsListPermissions;
  meta: {
    field: string;
    page: number;
    pages: number;
    perpage: number;
    total: number;
    sort: string;
  };
};

/**
 * Keyed lookup the backend uses for parent-group pickers. Keys are strings
 * (id, plus the two sentinels '' and '0'); values are display labels.
 *   ''  → "Select a Parent Group"
 *   0   → "This is Parent Group"  (creates a top-level group)
 *   <n> → "Title (name)"          (a specific parent)
 */
export type ParentGroupLookup = Record<string, string>;

export type PermissionFormPayload = {
  name: string;
  title?: string;
  /**
   * `0` = top-level parent group (the DB column is NOT NULL, so sending
   * a literal 0 is the correct sentinel — null would trigger
   * "Column 'parent_id' cannot be null" on insert). Otherwise the id of
   * the containing group.
   */
  parent_id?: number;
  status?: 0 | 1;
};

/**
 * Tree-shaped catalogue returned by `GET /api/permissions/tree`. One
 * round-trip; cached server-side and busted on every CRUD via
 * `PermissionService::clearCache`.
 */
export type PermissionTreeChild = {
  id: number;
  name: string;
  title: string | null;
  status: boolean;
  guard_name: string;
  parent_id: number | null;
};

export type PermissionTreeNode = {
  id: number;
  name: string;
  title: string | null;
  status: boolean;
  guard_name: string;
  children: PermissionTreeChild[];
};

export type PermissionTreeResponse = {
  tree: PermissionTreeNode[];
  permissions?: PermissionsListPermissions;
};

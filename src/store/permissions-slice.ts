import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

/**
 * Permissions list UI state. Server data lives in react-query; this slice
 * holds filters/pagination/sort and the dialog target.
 *
 * parent_id filter semantics (mirrors PermissionService::applyParentFilter):
 *   ''  → no filter
 *   '0' → top-level parent groups only
 *   '5' → children of parent 5
 */

export type PermissionsFilters = {
  search: string;
  parentId: string;
};

export type PermissionsSort = {
  field: 'id' | 'name' | 'title' | 'parent.name' | 'created_at';
  dir: 'asc' | 'desc';
};

export type PermissionsDialog =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; permissionId: number }
  | { kind: 'delete'; permissionId: number; name: string; isParent: boolean }
  | { kind: 'status'; permissionId: number; name: string; nextStatus: 0 | 1 };

type PermissionsState = {
  filters: PermissionsFilters;
  page: number;
  perPage: number;
  sort: PermissionsSort;
  dialog: PermissionsDialog;
};

const INITIAL_FILTERS: PermissionsFilters = { search: '', parentId: '' };

const INITIAL: PermissionsState = {
  filters: INITIAL_FILTERS,
  page: 1,
  perPage: 25,
  sort: { field: 'name', dir: 'asc' },
  dialog: { kind: 'none' },
};

const slice = createSlice({
  name: 'permissions',
  initialState: INITIAL,
  reducers: {
    setSearch(state, action: PayloadAction<string>) {
      state.filters.search = action.payload;
      state.page = 1;
    },
    setParentId(state, action: PayloadAction<string>) {
      state.filters.parentId = action.payload;
      state.page = 1;
    },
    clearFilters(state) {
      state.filters = INITIAL_FILTERS;
      state.page = 1;
    },
    setPage(state, action: PayloadAction<number>) {
      state.page = Math.max(1, action.payload);
    },
    setPerPage(state, action: PayloadAction<number>) {
      state.perPage = action.payload;
      state.page = 1;
    },
    setSort(state, action: PayloadAction<PermissionsSort>) {
      state.sort = action.payload;
    },
    openDialog(state, action: PayloadAction<PermissionsDialog>) {
      state.dialog = action.payload;
    },
    closeDialog(state) {
      state.dialog = { kind: 'none' };
    },
  },
});

export const {
  setSearch,
  setParentId,
  clearFilters,
  setPage,
  setPerPage,
  setSort,
  openDialog,
  closeDialog,
} = slice.actions;

export default slice.reducer;

import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

/**
 * Roles list UI state — filters, pagination, sort, and the currently-open
 * dialog target. Server data lives in the react-query cache; this slice
 * is client-only UI state shared by the page and its dialogs.
 */

export type RolesFilters = {
  name: string;
  commission: string;
};

export type RolesSort = {
  field: 'name' | 'commission' | 'created_at';
  dir: 'asc' | 'desc';
};

// Only the delete confirmation stays as a modal — create/edit/duplicate
// moved to dedicated pages (/roles/new, /roles/:id/edit, /roles/:id/duplicate)
// because the permission matrix is too dense for a dialog.
export type RolesDialog =
  | { kind: 'none' }
  | { kind: 'delete'; roleId: number; name: string };

type RolesState = {
  filters: RolesFilters;
  page: number;
  perPage: number;
  sort: RolesSort;
  dialog: RolesDialog;
};

const INITIAL_FILTERS: RolesFilters = { name: '', commission: '' };

const INITIAL: RolesState = {
  filters: INITIAL_FILTERS,
  page: 1,
  perPage: 25,
  sort: { field: 'name', dir: 'asc' },
  dialog: { kind: 'none' },
};

const slice = createSlice({
  name: 'roles',
  initialState: INITIAL,
  reducers: {
    setSearch(state, action: PayloadAction<string>) {
      state.filters.name = action.payload;
      state.page = 1;
    },
    setCommission(state, action: PayloadAction<string>) {
      state.filters.commission = action.payload;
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
    setSort(state, action: PayloadAction<RolesSort>) {
      state.sort = action.payload;
    },
    openDialog(state, action: PayloadAction<RolesDialog>) {
      state.dialog = action.payload;
    },
    closeDialog(state) {
      state.dialog = { kind: 'none' };
    },
  },
});

export const {
  setSearch,
  setCommission,
  clearFilters,
  setPage,
  setPerPage,
  setSort,
  openDialog,
  closeDialog,
} = slice.actions;

export default slice.reducer;

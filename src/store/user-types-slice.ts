import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

/**
 * User-types list UI state — filters/pagination/sort + the dialog target.
 * Only create/edit are wired per the current API scope; add/remove
 * delete/status dialog kinds when those endpoints are integrated.
 */

export type UserTypesFilters = {
  name: string;
  type: string;
};

export type UserTypesSort = {
  field: 'name' | 'type' | 'created_at';
  dir: 'asc' | 'desc';
};

export type UserTypesDialog =
  | { kind: 'none' }
  | { kind: 'edit'; userTypeId: number }
  | { kind: 'status'; userTypeId: number; name: string; nextStatus: 0 | 1 };

type UserTypesState = {
  filters: UserTypesFilters;
  page: number;
  perPage: number;
  sort: UserTypesSort;
  dialog: UserTypesDialog;
};

const INITIAL_FILTERS: UserTypesFilters = { name: '', type: '' };

const INITIAL: UserTypesState = {
  filters: INITIAL_FILTERS,
  page: 1,
  perPage: 25,
  sort: { field: 'name', dir: 'asc' },
  dialog: { kind: 'none' },
};

const slice = createSlice({
  name: 'userTypes',
  initialState: INITIAL,
  reducers: {
    setSearch(state, action: PayloadAction<string>) {
      state.filters.name = action.payload;
      state.page = 1;
    },
    setType(state, action: PayloadAction<string>) {
      state.filters.type = action.payload;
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
    setSort(state, action: PayloadAction<UserTypesSort>) {
      state.sort = action.payload;
    },
    openDialog(state, action: PayloadAction<UserTypesDialog>) {
      state.dialog = action.payload;
    },
    closeDialog(state) {
      state.dialog = { kind: 'none' };
    },
  },
});

export const {
  setSearch,
  setType,
  clearFilters,
  setPage,
  setPerPage,
  setSort,
  openDialog,
  closeDialog,
} = slice.actions;

export default slice.reducer;

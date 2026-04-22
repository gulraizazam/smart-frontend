import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

export type SettingsFilters = {
  name: string;
};

export type SettingsSort = {
  field: 'name' | 'slug' | 'data';
  dir: 'asc' | 'desc';
};

export type SettingsDialog =
  | { kind: 'none' }
  | { kind: 'edit'; id: number; name: string };

type State = {
  filters: SettingsFilters;
  page: number;
  perPage: number;
  sort: SettingsSort;
  dialog: SettingsDialog;
};

const INITIAL: State = {
  filters: { name: '' },
  page: 1,
  perPage: 25,
  sort: { field: 'name', dir: 'asc' },
  dialog: { kind: 'none' },
};

const slice = createSlice({
  name: 'settings',
  initialState: INITIAL,
  reducers: {
    setSearch(state, action: PayloadAction<string>) {
      state.filters.name = action.payload;
      state.page = 1;
    },
    clearFilters(state) {
      state.filters = { name: '' };
      state.page = 1;
    },
    setPage(state, action: PayloadAction<number>) {
      state.page = Math.max(1, action.payload);
    },
    setPerPage(state, action: PayloadAction<number>) {
      state.perPage = action.payload;
      state.page = 1;
    },
    setSort(state, action: PayloadAction<SettingsSort>) {
      state.sort = action.payload;
    },
    openDialog(state, action: PayloadAction<SettingsDialog>) {
      state.dialog = action.payload;
    },
    closeDialog(state) {
      state.dialog = { kind: 'none' };
    },
  },
});

export const {
  setSearch,
  clearFilters,
  setPage,
  setPerPage,
  setSort,
  openDialog,
  closeDialog,
} = slice.actions;

export default slice.reducer;

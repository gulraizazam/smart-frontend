import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

export type BusinessClosuresFilters = {
  title: string;
  locationId: string;
  startDate: string;
  endDate: string;
};

export type BusinessClosuresSort = {
  field: 'title' | 'start_date' | 'end_date' | 'created_at';
  dir: 'asc' | 'desc';
};

export type BusinessClosuresDialog =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; id: number }
  | { kind: 'delete'; id: number; title: string };

type State = {
  filters: BusinessClosuresFilters;
  page: number;
  perPage: number;
  sort: BusinessClosuresSort;
  dialog: BusinessClosuresDialog;
};

const INITIAL: State = {
  filters: { title: '', locationId: '', startDate: '', endDate: '' },
  page: 1,
  perPage: 25,
  sort: { field: 'start_date', dir: 'desc' },
  dialog: { kind: 'none' },
};

const slice = createSlice({
  name: 'businessClosures',
  initialState: INITIAL,
  reducers: {
    setFilter<K extends keyof BusinessClosuresFilters>(
      state: State,
      action: PayloadAction<{ key: K; value: BusinessClosuresFilters[K] }>,
    ) {
      state.filters[action.payload.key] = action.payload.value;
      state.page = 1;
    },
    setDateRange(state, action: PayloadAction<{ from: string; to: string }>) {
      state.filters.startDate = action.payload.from;
      state.filters.endDate = action.payload.to;
      state.page = 1;
    },
    clearFilters(state) {
      state.filters = { title: '', locationId: '', startDate: '', endDate: '' };
      state.page = 1;
    },
    setPage(state, action: PayloadAction<number>) {
      state.page = Math.max(1, action.payload);
    },
    setPerPage(state, action: PayloadAction<number>) {
      state.perPage = action.payload;
      state.page = 1;
    },
    setSort(state, action: PayloadAction<BusinessClosuresSort>) {
      state.sort = action.payload;
    },
    openDialog(state, action: PayloadAction<BusinessClosuresDialog>) {
      state.dialog = action.payload;
    },
    closeDialog(state) {
      state.dialog = { kind: 'none' };
    },
  },
});

export const {
  setFilter,
  setDateRange,
  clearFilters,
  setPage,
  setPerPage,
  setSort,
  openDialog,
  closeDialog,
} = slice.actions;

export default slice.reducer;

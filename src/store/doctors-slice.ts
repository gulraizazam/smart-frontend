import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

/**
 * Doctors list UI state — filters, pagination, sort, dialog target.
 * Mirrors the users slice since the datatable contract is nearly
 * identical; differences live in the form dialog (doctor-specific
 * fields like `user_type_id`, `can_perform_consultation`).
 */

export type DoctorStatusFilter = '' | '0' | '1';
export type DoctorGenderFilter = '' | '1' | '2';

export type DoctorsFilters = {
  search: string;
  email: string;
  phone: string;
  gender: DoctorGenderFilter;
  roleId: string;
  status: DoctorStatusFilter;
  /** `YYYY-MM-DD` local TZ, or '' when unset. */
  createdAtFrom: string;
  createdAtTo: string;
};

/** Secondary filters shown via the "+ Add filter" shelf. */
export type DoctorsSecondaryKey = 'phone' | 'email' | 'createdAt';

export type DoctorsSort = {
  field: 'name' | 'email' | 'created_at';
  dir: 'asc' | 'desc';
};

export type DoctorsDialog =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; doctorId: number }
  | { kind: 'delete'; doctorId: number; name: string }
  | { kind: 'password'; doctorId: number; name: string }
  | { kind: 'status'; doctorId: number; name: string; nextStatus: 0 | 1 }
  | { kind: 'allocate'; doctorId: number; name: string };

type DoctorsState = {
  filters: DoctorsFilters;
  page: number;
  perPage: number;
  sort: DoctorsSort;
  dialog: DoctorsDialog;
  revealed: DoctorsSecondaryKey[];
};

const INITIAL_FILTERS: DoctorsFilters = {
  search: '',
  email: '',
  phone: '',
  gender: '',
  roleId: '',
  status: '',
  createdAtFrom: '',
  createdAtTo: '',
};

const INITIAL: DoctorsState = {
  filters: INITIAL_FILTERS,
  page: 1,
  perPage: 25,
  sort: { field: 'created_at', dir: 'desc' },
  dialog: { kind: 'none' },
  revealed: [],
};

const slice = createSlice({
  name: 'doctors',
  initialState: INITIAL,
  reducers: {
    setSearch(state, action: PayloadAction<string>) {
      state.filters.search = action.payload;
      state.page = 1;
    },
    setFilter<K extends keyof DoctorsFilters>(
      state: DoctorsState,
      action: PayloadAction<{ key: K; value: DoctorsFilters[K] }>,
    ) {
      state.filters[action.payload.key] = action.payload.value;
      state.page = 1;
    },
    clearFilters(state) {
      state.filters = INITIAL_FILTERS;
      state.page = 1;
      state.revealed = [];
    },
    setCreatedAtRange(
      state,
      action: PayloadAction<{ from: string; to: string }>,
    ) {
      state.filters.createdAtFrom = action.payload.from;
      state.filters.createdAtTo = action.payload.to;
      state.page = 1;
    },
    revealSecondary(state, action: PayloadAction<DoctorsSecondaryKey>) {
      if (!state.revealed.includes(action.payload)) {
        state.revealed.push(action.payload);
      }
    },
    hideSecondary(state, action: PayloadAction<DoctorsSecondaryKey>) {
      state.revealed = state.revealed.filter((k) => k !== action.payload);
      switch (action.payload) {
        case 'phone':
          state.filters.phone = '';
          break;
        case 'email':
          state.filters.email = '';
          break;
        case 'createdAt':
          state.filters.createdAtFrom = '';
          state.filters.createdAtTo = '';
          break;
      }
      state.page = 1;
    },
    setPage(state, action: PayloadAction<number>) {
      state.page = Math.max(1, action.payload);
    },
    setPerPage(state, action: PayloadAction<number>) {
      state.perPage = action.payload;
      state.page = 1;
    },
    setSort(state, action: PayloadAction<DoctorsSort>) {
      state.sort = action.payload;
    },
    openDialog(state, action: PayloadAction<DoctorsDialog>) {
      state.dialog = action.payload;
    },
    closeDialog(state) {
      state.dialog = { kind: 'none' };
    },
  },
});

export const {
  setSearch,
  setFilter,
  clearFilters,
  setCreatedAtRange,
  revealSecondary,
  hideSecondary,
  setPage,
  setPerPage,
  setSort,
  openDialog,
  closeDialog,
} = slice.actions;

export default slice.reducer;

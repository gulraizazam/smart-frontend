import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

export type HrEmployeesFilters = {
  search: string;
  status: '' | '0' | '1';
  designationId: string;
  locationId: string;
};

export type HrEmployeesSort = {
  field: 'name' | 'email' | 'hire_date' | 'designation' | 'active';
  dir: 'asc' | 'desc';
};

export type HrEmployeesDialog =
  | { kind: 'none' }
  | { kind: 'delete'; userId: number; name: string }
  | { kind: 'status'; userId: number; name: string; nextStatus: 0 | 1 };

type State = {
  filters: HrEmployeesFilters;
  page: number;
  perPage: number;
  sort: HrEmployeesSort;
  dialog: HrEmployeesDialog;
};

const INITIAL_FILTERS: HrEmployeesFilters = {
  search: '',
  status: '',
  designationId: '',
  locationId: '',
};

const INITIAL: State = {
  filters: INITIAL_FILTERS,
  page: 1,
  perPage: 25,
  sort: { field: 'name', dir: 'asc' },
  dialog: { kind: 'none' },
};

const slice = createSlice({
  name: 'hrEmployees',
  initialState: INITIAL,
  reducers: {
    setSearch(state, action: PayloadAction<string>) {
      state.filters.search = action.payload;
      state.page = 1;
    },
    setStatus(state, action: PayloadAction<HrEmployeesFilters['status']>) {
      state.filters.status = action.payload;
      state.page = 1;
    },
    setDesignationId(state, action: PayloadAction<string>) {
      state.filters.designationId = action.payload;
      state.page = 1;
    },
    setLocationId(state, action: PayloadAction<string>) {
      state.filters.locationId = action.payload;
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
    setSort(state, action: PayloadAction<HrEmployeesSort>) {
      state.sort = action.payload;
    },
    openDialog(state, action: PayloadAction<HrEmployeesDialog>) {
      state.dialog = action.payload;
    },
    closeDialog(state) {
      state.dialog = { kind: 'none' };
    },
  },
});

export const {
  setSearch,
  setStatus,
  setDesignationId,
  setLocationId,
  clearFilters,
  setPage,
  setPerPage,
  setSort,
  openDialog,
  closeDialog,
} = slice.actions;

export default slice.reducer;

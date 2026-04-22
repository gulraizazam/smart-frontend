import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

export type HrLeaveStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export type HrLeavesFilters = {
  employeeName: string;
  status: '' | HrLeaveStatus;
  leaveTypeId: string;
  dateFrom: string;
  dateTo: string;
};

export type HrLeavesSort = {
  field: 'employee_name' | 'leave_type' | 'start_date' | 'end_date' | 'status' | 'created_at';
  dir: 'asc' | 'desc';
};

export type HrLeavesDialog =
  | { kind: 'none' }
  | { kind: 'detail'; applicationId: number }
  | { kind: 'reject'; applicationId: number; employeeName: string }
  | { kind: 'cancel'; applicationId: number; employeeName: string; status: HrLeaveStatus };

type State = {
  filters: HrLeavesFilters;
  page: number;
  perPage: number;
  sort: HrLeavesSort;
  dialog: HrLeavesDialog;
};

const INITIAL: State = {
  filters: { employeeName: '', status: '', leaveTypeId: '', dateFrom: '', dateTo: '' },
  page: 1,
  perPage: 25,
  sort: { field: 'created_at', dir: 'desc' },
  dialog: { kind: 'none' },
};

const slice = createSlice({
  name: 'hrLeaves',
  initialState: INITIAL,
  reducers: {
    setFilter<K extends keyof HrLeavesFilters>(
      state: State,
      action: PayloadAction<{ key: K; value: HrLeavesFilters[K] }>,
    ) {
      state.filters[action.payload.key] = action.payload.value;
      state.page = 1;
    },
    setDateRange(state, action: PayloadAction<{ from: string; to: string }>) {
      state.filters.dateFrom = action.payload.from;
      state.filters.dateTo = action.payload.to;
      state.page = 1;
    },
    clearFilters(state) {
      state.filters = { employeeName: '', status: '', leaveTypeId: '', dateFrom: '', dateTo: '' };
      state.page = 1;
    },
    setPage(state, action: PayloadAction<number>) {
      state.page = Math.max(1, action.payload);
    },
    setPerPage(state, action: PayloadAction<number>) {
      state.perPage = action.payload;
      state.page = 1;
    },
    setSort(state, action: PayloadAction<HrLeavesSort>) {
      state.sort = action.payload;
    },
    openDialog(state, action: PayloadAction<HrLeavesDialog>) {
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

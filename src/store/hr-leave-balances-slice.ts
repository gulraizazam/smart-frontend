import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

export type LeaveBalancesView = 'matrix' | 'list';

export type LeaveBalancesFilters = {
  fiscalYear: string;
  /** Free-text employee search (matches the pattern used on other list pages). */
  employeeSearch: string;
  /** Server-side exact-id filter (still used by the List view's queryKey). */
  userId: string;
  leaveTypeId: string;
};

export type LeaveBalancesDialog =
  | { kind: 'none' }
  | { kind: 'allocate'; presetUserId?: number; presetLeaveTypeId?: number }
  | { kind: 'bulk' };

type State = {
  view: LeaveBalancesView;
  filters: LeaveBalancesFilters;
  page: number;
  perPage: number;
  dialog: LeaveBalancesDialog;
};

const INITIAL: State = {
  view: 'matrix',
  filters: { fiscalYear: '', employeeSearch: '', userId: '', leaveTypeId: '' },
  page: 1,
  perPage: 25,
  dialog: { kind: 'none' },
};

const slice = createSlice({
  name: 'hrLeaveBalances',
  initialState: INITIAL,
  reducers: {
    setView(state, action: PayloadAction<LeaveBalancesView>) {
      state.view = action.payload;
    },
    setFiscalYear(state, action: PayloadAction<string>) {
      state.filters.fiscalYear = action.payload;
      state.page = 1;
    },
    setEmployeeSearch(state, action: PayloadAction<string>) {
      state.filters.employeeSearch = action.payload;
      state.page = 1;
    },
    setUserFilter(state, action: PayloadAction<string>) {
      state.filters.userId = action.payload;
      state.page = 1;
    },
    setLeaveTypeFilter(state, action: PayloadAction<string>) {
      state.filters.leaveTypeId = action.payload;
      state.page = 1;
    },
    clearFilters(state) {
      state.filters = {
        ...state.filters,
        employeeSearch: '',
        userId: '',
        leaveTypeId: '',
      };
      state.page = 1;
    },
    setPage(state, action: PayloadAction<number>) {
      state.page = Math.max(1, action.payload);
    },
    setPerPage(state, action: PayloadAction<number>) {
      state.perPage = action.payload;
      state.page = 1;
    },
    openDialog(state, action: PayloadAction<LeaveBalancesDialog>) {
      state.dialog = action.payload;
    },
    closeDialog(state) {
      state.dialog = { kind: 'none' };
    },
  },
});

export const {
  setView,
  setFiscalYear,
  setEmployeeSearch,
  setUserFilter,
  setLeaveTypeFilter,
  clearFilters,
  setPage,
  setPerPage,
  openDialog,
  closeDialog,
} = slice.actions;

export default slice.reducer;

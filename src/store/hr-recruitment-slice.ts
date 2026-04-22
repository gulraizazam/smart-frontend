import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { CandidateStatus } from '@/components/hr/recruitment-types';

export type HrRecruitmentFilters = {
  search: string;
  status: '' | CandidateStatus;
  designationId: string;
  locationId: string;
  onlyOpen: boolean;
};

export type HrRecruitmentDialog =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; candidateId: number }
  | { kind: 'detail'; candidateId: number }
  | { kind: 'convert'; candidateId: number; candidateName: string }
  | { kind: 'delete'; candidateId: number; candidateName: string };

type State = {
  filters: HrRecruitmentFilters;
  page: number;
  perPage: number;
  dialog: HrRecruitmentDialog;
};

const INITIAL: State = {
  filters: { search: '', status: '', designationId: '', locationId: '', onlyOpen: false },
  page: 1,
  perPage: 25,
  dialog: { kind: 'none' },
};

const slice = createSlice({
  name: 'hrRecruitment',
  initialState: INITIAL,
  reducers: {
    setFilter<K extends keyof HrRecruitmentFilters>(
      state: State,
      action: PayloadAction<{ key: K; value: HrRecruitmentFilters[K] }>,
    ) {
      state.filters[action.payload.key] = action.payload.value;
      state.page = 1;
    },
    clearFilters(state) {
      state.filters = { search: '', status: '', designationId: '', locationId: '', onlyOpen: false };
      state.page = 1;
    },
    setPage(state, action: PayloadAction<number>) {
      state.page = Math.max(1, action.payload);
    },
    setPerPage(state, action: PayloadAction<number>) {
      state.perPage = action.payload;
      state.page = 1;
    },
    openDialog(state, action: PayloadAction<HrRecruitmentDialog>) {
      state.dialog = action.payload;
    },
    closeDialog(state) {
      state.dialog = { kind: 'none' };
    },
  },
});

export const {
  setFilter,
  clearFilters,
  setPage,
  setPerPage,
  openDialog,
  closeDialog,
} = slice.actions;

export default slice.reducer;

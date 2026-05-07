import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

export type PaymentModesFilters = {
  name: string;
  paymentType: string;
  type: string;
};

export type PaymentModesSort = {
  field: 'name' | 'type' | 'payment_type' | 'active' | 'sort_number';
  dir: 'asc' | 'desc';
};

export type PaymentModesDialog =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; id: number }
  | { kind: 'delete'; id: number; name: string }
  | { kind: 'toggle'; id: number; name: string; nextActive: 0 | 1 }
  | { kind: 'sort' };

type State = {
  filters: PaymentModesFilters;
  page: number;
  perPage: number;
  sort: PaymentModesSort;
  dialog: PaymentModesDialog;
};

const INITIAL: State = {
  filters: { name: '', paymentType: '', type: '' },
  page: 1,
  perPage: 25,
  sort: { field: 'sort_number', dir: 'asc' },
  dialog: { kind: 'none' },
};

const slice = createSlice({
  name: 'paymentModes',
  initialState: INITIAL,
  reducers: {
    setFilter<K extends keyof PaymentModesFilters>(
      state: State,
      action: PayloadAction<{ key: K; value: PaymentModesFilters[K] }>,
    ) {
      state.filters[action.payload.key] = action.payload.value;
      state.page = 1;
    },
    clearFilters(state) {
      state.filters = { name: '', paymentType: '', type: '' };
      state.page = 1;
    },
    setPage(state, action: PayloadAction<number>) {
      state.page = Math.max(1, action.payload);
    },
    setPerPage(state, action: PayloadAction<number>) {
      state.perPage = action.payload;
      state.page = 1;
    },
    setSort(state, action: PayloadAction<PaymentModesSort>) {
      state.sort = action.payload;
    },
    openDialog(state, action: PayloadAction<PaymentModesDialog>) {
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
  setSort,
  openDialog,
  closeDialog,
} = slice.actions;

export default slice.reducer;

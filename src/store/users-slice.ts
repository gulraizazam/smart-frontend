import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

/**
 * Users (application users) UI state — filters, pagination, sort, and the
 * ids of the currently-open dialogs. Server data itself lives in the
 * react-query cache (queryKey: ['users', 'datatable', …]); putting that
 * here too would just duplicate the cache and drift.
 *
 * Why Redux for this slice at all: filters and dialog targets are shared
 * across the page, command bar, and a few dialogs. Keeping them in one
 * store makes the reducer the single source of truth — a component that
 * opens the edit dialog and a menu item that opens the password dialog
 * both dispatch against the same state.
 */

export type UserStatusFilter = '' | '0' | '1';
export type UserGenderFilter = '' | '1' | '2';

export type UsersListFilters = {
  search: string;
  email: string;
  phone: string;
  gender: UserGenderFilter;
  roleId: string;
  locationId: string;
  status: UserStatusFilter;
  /** `YYYY-MM-DD` in the user's local TZ, or '' when unset. */
  createdAtFrom: string;
  createdAtTo: string;
};

/**
 * Secondary filters the user has opted into via the "Add filter" menu.
 * Persisted in the slice (not local component state) so navigation back
 * to the users list preserves the shelf layout the user built.
 */
export type UsersSecondaryKey = 'phone' | 'email' | 'createdAt';

export type UsersListSort = {
  field: 'name' | 'email' | 'created_at';
  dir: 'asc' | 'desc';
};

export type UsersDialog =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; userId: number }
  | { kind: 'delete'; userId: number; name: string }
  | { kind: 'password'; userId: number; name: string }
  | { kind: 'status'; userId: number; name: string; nextStatus: 0 | 1 };

export type UsersState = {
  filters: UsersListFilters;
  page: number;
  perPage: number;
  sort: UsersListSort;
  dialog: UsersDialog;
  /** Secondary filters the user has added via the "Add filter" menu. */
  revealed: UsersSecondaryKey[];
};

const INITIAL_FILTERS: UsersListFilters = {
  search: '',
  email: '',
  phone: '',
  gender: '',
  roleId: '',
  locationId: '',
  status: '',
  createdAtFrom: '',
  createdAtTo: '',
};

const INITIAL_STATE: UsersState = {
  filters: INITIAL_FILTERS,
  page: 1,
  perPage: 25,
  sort: { field: 'name', dir: 'asc' },
  dialog: { kind: 'none' },
  revealed: [],
};

const slice = createSlice({
  name: 'users',
  initialState: INITIAL_STATE,
  reducers: {
    setSearch(state, action: PayloadAction<string>) {
      state.filters.search = action.payload;
      state.page = 1;
    },
    setFilter<K extends keyof UsersListFilters>(
      state: UsersState,
      action: PayloadAction<{ key: K; value: UsersListFilters[K] }>,
    ) {
      state.filters[action.payload.key] = action.payload.value;
      state.page = 1;
    },
    clearFilters(state) {
      state.filters = INITIAL_FILTERS;
      state.page = 1;
      // Also collapse any secondary filters that were added via the
      // "Add filter" menu — clearing should reset the shelf shape too.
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
    revealSecondary(state, action: PayloadAction<UsersSecondaryKey>) {
      if (!state.revealed.includes(action.payload)) {
        state.revealed.push(action.payload);
      }
    },
    hideSecondary(state, action: PayloadAction<UsersSecondaryKey>) {
      state.revealed = state.revealed.filter((k) => k !== action.payload);
      // Blank the underlying value so a hidden pill isn't still filtering.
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
    setSort(state, action: PayloadAction<UsersListSort>) {
      state.sort = action.payload;
    },
    openDialog(state, action: PayloadAction<UsersDialog>) {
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

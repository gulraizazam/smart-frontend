import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

export type DepartmentsDialog =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; departmentId: number }
  | { kind: 'delete'; departmentId: number; name: string }
  | { kind: 'status'; departmentId: number; name: string; nextStatus: 0 | 1 };

type State = { dialog: DepartmentsDialog };

const INITIAL: State = { dialog: { kind: 'none' } };

const slice = createSlice({
  name: 'hrDepartments',
  initialState: INITIAL,
  reducers: {
    openDialog(state, action: PayloadAction<DepartmentsDialog>) {
      state.dialog = action.payload;
    },
    closeDialog(state) {
      state.dialog = { kind: 'none' };
    },
  },
});

export const { openDialog, closeDialog } = slice.actions;
export default slice.reducer;

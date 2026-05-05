import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

export type LeaveTypesDialog =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; leaveTypeId: number }
  | { kind: 'delete'; leaveTypeId: number; name: string }
  | { kind: 'status'; leaveTypeId: number; name: string; nextStatus: 0 | 1 };

type State = { dialog: LeaveTypesDialog };

const INITIAL: State = { dialog: { kind: 'none' } };

const slice = createSlice({
  name: 'hrLeaveTypes',
  initialState: INITIAL,
  reducers: {
    openDialog(state, action: PayloadAction<LeaveTypesDialog>) {
      state.dialog = action.payload;
    },
    closeDialog(state) {
      state.dialog = { kind: 'none' };
    },
  },
});

export const { openDialog, closeDialog } = slice.actions;
export default slice.reducer;

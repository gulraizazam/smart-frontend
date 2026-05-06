import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

export type DesignationsDialog =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; designationId: number }
  | { kind: 'delete'; designationId: number; name: string }
  | { kind: 'status'; designationId: number; name: string; nextStatus: 0 | 1 };

type State = { dialog: DesignationsDialog };

const INITIAL: State = { dialog: { kind: 'none' } };

const slice = createSlice({
  name: 'hrDesignations',
  initialState: INITIAL,
  reducers: {
    openDialog(state, action: PayloadAction<DesignationsDialog>) {
      state.dialog = action.payload;
    },
    closeDialog(state) {
      state.dialog = { kind: 'none' };
    },
  },
});

export const { openDialog, closeDialog } = slice.actions;
export default slice.reducer;

import { configureStore } from '@reduxjs/toolkit';
import { useDispatch, useSelector, type TypedUseSelectorHook } from 'react-redux';
import usersReducer from './users-slice';
import rolesReducer from './roles-slice';
import permissionsReducer from './permissions-slice';
import doctorsReducer from './doctors-slice';
import userTypesReducer from './user-types-slice';
import hrEmployeesReducer from './hr-employees-slice';
import hrLeavesReducer from './hr-leaves-slice';
import hrLeaveTypesReducer from './hr-leave-types-slice';
import hrDesignationsReducer from './hr-designations-slice';
import hrDepartmentsReducer from './hr-departments-slice';
import hrLeaveBalancesReducer from './hr-leave-balances-slice';
import hrRecruitmentReducer from './hr-recruitment-slice';
import businessClosuresReducer from './business-closures-slice';
import settingsReducer from './settings-slice';
import paymentModesReducer from './payment-modes-slice';

/**
 * Single app-wide Redux store. Currently only the `users` slice lives
 * here — add more slices (roles, permissions, etc.) as the admin grows.
 *
 * Server data stays in react-query; Redux is reserved for client-side UI
 * state that multiple components need to share (filters, selection,
 * dialog targets).
 */
export const store = configureStore({
  reducer: {
    users: usersReducer,
    roles: rolesReducer,
    permissions: permissionsReducer,
    doctors: doctorsReducer,
    userTypes: userTypesReducer,
    hrEmployees: hrEmployeesReducer,
    hrLeaves: hrLeavesReducer,
    hrLeaveTypes: hrLeaveTypesReducer,
    hrDesignations: hrDesignationsReducer,
    hrDepartments: hrDepartmentsReducer,
    hrLeaveBalances: hrLeaveBalancesReducer,
    hrRecruitment: hrRecruitmentReducer,
    businessClosures: businessClosuresReducer,
    settings: settingsReducer,
    paymentModes: paymentModesReducer,
  },
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

export const useAppDispatch: () => AppDispatch = useDispatch;
export const useAppSelector: TypedUseSelectorHook<RootState> = useSelector;

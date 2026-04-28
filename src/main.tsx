import React from 'react';
import ReactDOM from 'react-dom/client';
import { RouterProvider, createBrowserRouter, Navigate } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { Provider as ReduxProvider } from 'react-redux';
import { store } from '@/store';
import { queryClient } from '@/lib/query-client';
import { AuthProvider } from '@/lib/auth';
import { RequireAuth } from '@/lib/require-auth';
import { Shell } from '@/components/shell/shell';
import LoginPage from '@/routes/login';
import DashboardPage from '@/routes/dashboard';
import LeadsPage from '@/routes/leads';
import PatientsPage from '@/routes/patients';
import PatientDetailPage from '@/routes/patient-detail';
import LeadSourcesPage from '@/routes/lead-sources';
import LeadStatusesPage from '@/routes/lead-statuses';
import ServicesPage from '@/routes/services';
import BundlesPage from '@/routes/bundles';
import DiscountsPage from '@/routes/discounts';
import VoucherTypesPage from '@/routes/voucher-types';
import VouchersPage from '@/routes/vouchers';
import MembershipTypesPage from '@/routes/membership-types';
import MembershipsPage from '@/routes/memberships';
import BrandsPage from '@/routes/brands';
import ProductsPage from '@/routes/products';
import OrdersPage from '@/routes/orders';
import PlansPage from '@/routes/plans';
import PlanLogPage from '@/routes/plan-log';
import UsersPage from '@/routes/users';
import RolesPage from '@/routes/roles';
import RoleEditPage from '@/routes/role-edit';
import PermissionsPage from '@/routes/permissions';
import DoctorsPage from '@/routes/doctors';
import UserTypesPage from '@/routes/user-types';
import HrDashboardPage from '@/routes/hr-dashboard';
import HrEmployeesPage from '@/routes/hr-employees';
import HrEmployeeEditPage from '@/routes/hr-employee-edit';
import HrEmployeeDetailPage from '@/routes/hr-employee-detail';
import HrLeavesPage from '@/routes/hr-leaves';
import HrLeaveTypesPage from '@/routes/hr-leave-types';
import HrDesignationsPage from '@/routes/hr-designations';
import HrDepartmentsPage from '@/routes/hr-departments';
import HrLeaveBalancesPage from '@/routes/hr-leave-balances';
import HrRecruitmentPage from '@/routes/hr-recruitment';
import BusinessClosuresPage from '@/routes/business-closures';
import GlobalSettingsPage from '@/routes/settings-global';
import BusinessWorkingDaysPage from '@/routes/business-working-days';
import OperatorSettingsPage from '@/routes/operator-settings';
import PaymentModesPage from '@/routes/payment-modes';
import RegionsPage from '@/routes/regions';
import CitiesPage from '@/routes/cities';
import TownsPage from '@/routes/towns';
import CentresPage from '@/routes/centres';
import AppointmentStatusesPage from '@/routes/appointment-statuses';
import MachineTypesPage from '@/routes/machine-types';
import ResourcesPage from '@/routes/resources';
import CentreTargetsPage from '@/routes/centre-targets';
import InvoicesPage from '@/routes/invoices';
import SMSTemplatesPage from '@/routes/sms-templates';
import PackagesPage from '@/routes/packages';
import ConsultationsPage from '@/routes/consultations';
import TreatmentsPage from '@/routes/treatments';
import SchedulingShiftsPage from '@/routes/scheduling-shifts';
import SchedulingShiftsRepeatingPage from '@/routes/scheduling-shifts-repeating';
import DesignSystemPage from '@/routes/design';
import ComingSoonPage from '@/routes/coming-soon';
import './styles/globals.css';

// Router basename mirrors Vite's BASE_URL. Dev → '/', production → '/admin-v2'
// so visiting http://host/admin-v2/leads routes correctly without prefix
// duplication. import.meta.env.BASE_URL always ends with a slash.
const routerBase = import.meta.env.BASE_URL.replace(/\/$/, '') || '/';

const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    element: (
      <RequireAuth>
        <Shell />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'leads', element: <LeadsPage /> },
      { path: 'patients', element: <PatientsPage /> },
      { path: 'patients/:id', element: <PatientDetailPage /> },
      { path: 'settings/lead-sources', element: <LeadSourcesPage /> },
      { path: 'settings/lead-statuses', element: <LeadStatusesPage /> },
      { path: 'services', element: <ServicesPage /> },
      { path: 'bundles', element: <BundlesPage /> },
      { path: 'discounts', element: <DiscountsPage /> },
      { path: 'voucher-types', element: <VoucherTypesPage /> },
      { path: 'vouchers', element: <VouchersPage /> },
      { path: 'membership-types', element: <MembershipTypesPage /> },
      { path: 'memberships', element: <MembershipsPage /> },
      { path: 'inventory/brands', element: <BrandsPage /> },
      { path: 'inventory/products', element: <ProductsPage /> },
      { path: 'inventory/orders', element: <OrdersPage /> },
      { path: 'plans', element: <PlansPage /> },
      { path: 'plans/log/:id', element: <PlanLogPage /> },
      { path: 'users', element: <UsersPage /> },
      { path: 'roles', element: <RolesPage /> },
      { path: 'roles/new', element: <RoleEditPage mode="create" /> },
      { path: 'roles/:id/edit', element: <RoleEditPage mode="edit" /> },
      { path: 'roles/:id/duplicate', element: <RoleEditPage mode="duplicate" /> },
      { path: 'permissions', element: <PermissionsPage /> },
      { path: 'doctors', element: <DoctorsPage /> },
      { path: 'user-types', element: <UserTypesPage /> },
      { path: 'hr/dashboard', element: <HrDashboardPage /> },
      { path: 'hr/employees', element: <HrEmployeesPage /> },
      { path: 'hr/employees/new', element: <HrEmployeeEditPage mode="create" /> },
      { path: 'hr/employees/:id', element: <HrEmployeeDetailPage /> },
      { path: 'hr/employees/:id/edit', element: <HrEmployeeEditPage mode="edit" /> },
      { path: 'hr/leave-applications', element: <HrLeavesPage /> },
      { path: 'hr/leave-types', element: <HrLeaveTypesPage /> },
      { path: 'hr/designations', element: <HrDesignationsPage /> },
      { path: 'hr/departments', element: <HrDepartmentsPage /> },
      { path: 'hr/leave-balances', element: <HrLeaveBalancesPage /> },
      { path: 'hr/recruitment', element: <HrRecruitmentPage /> },
      { path: 'business-closures', element: <BusinessClosuresPage /> },
      { path: 'settings', element: <GlobalSettingsPage /> },
      { path: 'business-working-days', element: <BusinessWorkingDaysPage /> },
      { path: 'settings/operators', element: <OperatorSettingsPage /> },
      { path: 'payment-modes', element: <PaymentModesPage /> },
      { path: 'settings/regions', element: <RegionsPage /> },
      { path: 'settings/cities', element: <CitiesPage /> },
      { path: 'settings/towns', element: <TownsPage /> },
      { path: 'settings/centres', element: <CentresPage /> },
      { path: 'settings/appointment-statuses', element: <AppointmentStatusesPage /> },
      { path: 'settings/machine-types', element: <MachineTypesPage /> },
      { path: 'settings/resources', element: <ResourcesPage /> },
      { path: 'centre-targets', element: <CentreTargetsPage /> },
      { path: 'invoices', element: <InvoicesPage /> },
      { path: 'settings/sms', element: <SMSTemplatesPage /> },
      { path: 'packages', element: <PackagesPage /> },
      { path: 'consultancies', element: <ConsultationsPage /> },
      { path: 'treatments', element: <TreatmentsPage /> },
      { path: 'scheduling-shifts', element: <SchedulingShiftsPage /> },
      { path: 'scheduling-shifts/repeating', element: <SchedulingShiftsRepeatingPage /> },
      { path: '_design', element: <DesignSystemPage /> },
      { path: 'coming-soon', element: <ComingSoonPage /> },
      // Catch all unimplemented sidebar destinations and route them
      // to the same friendly stub so users never hit a hard 404.
      { path: '*', element: <ComingSoonPage /> },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
], { basename: routerBase });

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ReduxProvider store={store}>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </QueryClientProvider>
    </ReduxProvider>
  </React.StrictMode>,
);

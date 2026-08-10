import React, { lazy } from 'react';
import ReactDOM from 'react-dom/client';
import { RouterProvider, createBrowserRouter, Navigate } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { Provider as ReduxProvider } from 'react-redux';
import { store } from '@/store';
import { queryClient } from '@/lib/query-client';
import { AuthProvider } from '@/lib/auth';
import { RequireAuth } from '@/lib/require-auth';
import { Shell } from '@/components/shell/shell';
import { AppErrorBoundary } from '@/components/shell/app-error-boundary';
import { RouteErrorBoundary } from '@/components/shell/route-error-boundary';
import { initMonitoring, wrapCreateBrowserRouter } from '@/lib/monitoring';
import LoginPage from '@/routes/login';
import './styles/globals.css';

// Routes are split into per-page chunks so the initial bundle stays small.
// First navigation to a route fetches its chunk; the Suspense fallback in
// `Shell` covers the brief load. Login stays eager — it's the entry point
// after a cold cache and shouldn't flash a spinner before the form paints.
const DashboardPage = lazy(() => import('@/routes/dashboard'));
const LeadsPage = lazy(() => import('@/routes/leads'));
const PatientsPage = lazy(() => import('@/routes/patients'));
const PatientDetailPage = lazy(() => import('@/routes/patient-detail'));
const LeadSourcesPage = lazy(() => import('@/routes/lead-sources'));
const LeadStatusesPage = lazy(() => import('@/routes/lead-statuses'));
const LeadDepartmentsPage = lazy(() => import('@/routes/lead-departments'));
const ServicesPage = lazy(() => import('@/routes/services'));
const BundlesPage = lazy(() => import('@/routes/bundles'));
const DiscountsPage = lazy(() => import('@/routes/discounts'));
const PlansPage = lazy(() => import('@/routes/plans'));
const PlanLogPage = lazy(() => import('@/routes/plan-log'));
const UsersPage = lazy(() => import('@/routes/users'));
const RolesPage = lazy(() => import('@/routes/roles'));
const RoleEditPage = lazy(() => import('@/routes/role-edit'));
const PermissionsPage = lazy(() => import('@/routes/permissions'));
const DoctorsPage = lazy(() => import('@/routes/doctors'));
const UserTypesPage = lazy(() => import('@/routes/user-types'));
const HrDashboardPage = lazy(() => import('@/routes/hr-dashboard'));
const HrEmployeesPage = lazy(() => import('@/routes/hr-employees'));
const HrEmployeeEditPage = lazy(() => import('@/routes/hr-employee-edit'));
const HrEmployeeDetailPage = lazy(() => import('@/routes/hr-employee-detail'));
const HrLeavesPage = lazy(() => import('@/routes/hr-leaves'));
const HrLeaveTypesPage = lazy(() => import('@/routes/hr-leave-types'));
const HrDesignationsPage = lazy(() => import('@/routes/hr-designations'));
const HrDepartmentsPage = lazy(() => import('@/routes/hr-departments'));
const HrLeaveBalancesPage = lazy(() => import('@/routes/hr-leave-balances'));
const HrRecruitmentPage = lazy(() => import('@/routes/hr-recruitment'));
const BusinessClosuresPage = lazy(() => import('@/routes/business-closures'));
const GlobalSettingsPage = lazy(() => import('@/routes/settings-global'));
const BusinessWorkingDaysPage = lazy(() => import('@/routes/business-working-days'));
const OperatorSettingsPage = lazy(() => import('@/routes/operator-settings'));
const PaymentModesPage = lazy(() => import('@/routes/payment-modes'));
const RegionsPage = lazy(() => import('@/routes/regions'));
const CitiesPage = lazy(() => import('@/routes/cities'));
const TownsPage = lazy(() => import('@/routes/towns'));
const CentresPage = lazy(() => import('@/routes/centres'));
const AppointmentStatusesPage = lazy(() => import('@/routes/appointment-statuses'));
const MachineTypesPage = lazy(() => import('@/routes/machine-types'));
const ResourcesPage = lazy(() => import('@/routes/resources'));
const CentreTargetsPage = lazy(() => import('@/routes/centre-targets'));
const InvoicesPage = lazy(() => import('@/routes/invoices'));
const SMSTemplatesPage = lazy(() => import('@/routes/sms-templates'));
const PackagesPage = lazy(() => import('@/routes/packages'));
const ConsultationsPage = lazy(() => import('@/routes/consultations'));
const CashflowHubPage = lazy(() => import('@/routes/cashflow-hub'));
const CashFlowSettingsPage = lazy(() => import('@/routes/cashflow-settings'));
const CashFlowExpensesPage = lazy(() => import('@/routes/cashflow-expenses'));
const CashFlowMovementsPage = lazy(() => import('@/routes/cashflow-movements'));
const WhatsAppPage = lazy(() => import('@/routes/whatsapp'));
const CashFlowVendorsPage = lazy(() => import('@/routes/cashflow-vendors'));
const CashFlowFdmPage = lazy(() => import('@/routes/cashflow-fdm'));
const MyLeavesPage = lazy(() => import('@/routes/my-leaves'));
const FeedbacksManagePage = lazy(() => import('@/routes/feedbacks-manage'));
const GeneralSalesReportPage = lazy(() => import('@/routes/reports-general-sales'));
const MembershipReportPage = lazy(() => import('@/routes/reports-memberships'));
const WrongConversionsPage = lazy(() => import('@/routes/wrong-conversions'));
const AppointmentsReportPage = lazy(() => import('@/routes/reports-appointments'));
const DoctorIncentiveReportPage = lazy(() => import('@/routes/reports-doctor-incentive'));
const CsrDashboardReportPage = lazy(() => import('@/routes/reports-csr-dashboard'));
const NonConvertedReportPage = lazy(() => import('@/routes/reports-non-converted'));
const ConversionReportPage = lazy(() => import('@/routes/reports-conversion'));
const ActivityLogsReportPage = lazy(() => import('@/routes/reports-activity-logs'));
const StaffArrivalReportPage = lazy(() => import('@/routes/reports-staff-arrival'));
const FollowUpReportPage = lazy(() => import('@/routes/reports-follow-up'));
const FutureTreatmentsReportPage = lazy(() => import('@/routes/reports-future-treatments'));
const DoctorUpsellingReportPage = lazy(() => import('@/routes/reports-upselling'));
const DoctorUpsellingDetailPage = lazy(() => import('@/routes/reports-upselling-doctor-detail'));
const DoctorCollectedDetailPage = lazy(() => import('@/routes/reports-upselling-collected-detail'));
const ConsultantRevenueReportPage = lazy(() => import('@/routes/reports-consultant-revenue'));
const DoctorRatingsDetailPage = lazy(() => import('@/routes/reports-doctor-ratings-detail'));
const DoctorFeedbackDetailPage = lazy(() => import('@/routes/reports-doctor-feedback-detail'));
const DoctorRevenueReportPage = lazy(() => import('@/routes/reports-doctor-revenue'));
const InventoryReportPage = lazy(() => import('@/routes/reports-inventory'));
const TaxCalculationReportPage = lazy(() => import('@/routes/reports-tax'));
const ReportsHubPage = lazy(() => import('@/routes/reports-hub'));
const HrHubPage = lazy(() => import('@/routes/hr-hub'));
const SettingsHubPage = lazy(() => import('@/routes/settings-hub'));
const CelebrationsReportPage = lazy(() => import('@/routes/reports-celebrations'));
const RefundsPage = lazy(() => import('@/routes/refunds'));
const PatientRefundsPage = lazy(() => import('@/routes/patient-refunds'));
const DesignSystemPage = lazy(() => import('@/routes/design'));
const ComingSoonPage = lazy(() => import('@/routes/coming-soon'));
const PlanPrintPage = lazy(() => import('@/routes/plan-print'));
const ConsultationInvoicePrintPage = lazy(() => import('@/routes/consultation-invoice-print'));
const ConsultationFormPrintPage = lazy(() => import('@/routes/consultation-form-print'));
const TreatmentInvoicePrintPage = lazy(() => import('@/routes/treatment-invoice-print'));
const OrderInvoicePrintPage = lazy(() => import('@/routes/order-invoice-print'));
const InvoicePrintPage = lazy(() => import('@/routes/invoice-print'));
const ForgotPasswordPage = lazy(() => import('@/routes/forgot-password'));
const ResetPasswordPage = lazy(() => import('@/routes/reset-password'));
const VoucherTypesPage = lazy(() => import('@/routes/voucher-types'));
const VouchersPage = lazy(() => import('@/routes/vouchers'));
const MembershipTypesPage = lazy(() => import('@/routes/membership-types'));
const MembershipsPage = lazy(() => import('@/routes/memberships'));
const BrandsPage = lazy(() => import('@/routes/brands'));
const ProductsPage = lazy(() => import('@/routes/products'));
const OrdersPage = lazy(() => import('@/routes/orders'));
const TreatmentsPage = lazy(() => import('@/routes/treatments'));
const SchedulingShiftsPage = lazy(() => import('@/routes/scheduling-shifts'));
const SchedulingShiftsRepeatingPage = lazy(() => import('@/routes/scheduling-shifts-repeating'));

// Router basename mirrors Vite's BASE_URL. The SPA is served at the domain
// root (portal.smartaesthetics.pk) so BASE_URL is '/'; if ever mounted under a sub-path
// again, the basename follows it automatically. BASE_URL always ends with a slash.
const routerBase = import.meta.env.BASE_URL.replace(/\/$/, '') || '/';

// Error + light-tracing monitoring. No-op without VITE_SENTRY_DSN. Init before
// the tree renders so the global error/rejection handlers catch first-paint errors.
initMonitoring();

// NOTE: stale-chunk recovery (a deploy replacing hashed route chunks under an
// open tab) is handled by a single path — the RouteErrorBoundary errorElement
// below, with AppErrorBoundary as the outer net. We deliberately do NOT add a
// `vite:preloadError` listener: Vite's default re-throw already surfaces the
// failed import to those boundaries, and a second listener-driven reload only
// races them (showing a "reload" prompt while a reload is already in flight).

const router = wrapCreateBrowserRouter(createBrowserRouter)([
  { path: '/login', element: <LoginPage /> },
  // Forgot/reset are public so an unauthenticated user from a reset
  // email link can land here. Backend endpoints (/api/password/email
  // and /api/password/reset) handle their own throttling and token
  // validation; the broker is the source of truth for token validity.
  { path: '/forgot-password', element: <ForgotPasswordPage /> },
  { path: '/reset-password/:token', element: <ResetPasswordPage /> },
  // Print routes render bare (no Shell chrome) so the printable fills
  // the page and `window.print()` doesn't capture a sidebar. We don't
  // wrap in RequireAuth here: the AuthProvider's session cache lives in
  // `sessionStorage` which is per-tab, so a new tab opened via
  // `window.open` boots with no cached user and RequireAuth fires its
  // redirect before `/api/user` resolves the session cookie. The page's
  // backend endpoint is gated by `managePlans` already — an
  // unauthenticated visitor gets a 401 from the data fetch and the page
  // redirects to /login from there.
  {
    path: '/plans/:id/print',
    element: <PlanPrintPage />,
  },
  {
    path: '/consultations/:id/invoice/print',
    element: <ConsultationInvoicePrintPage />,
  },
  {
    path: '/consultations/:id/form/print',
    element: <ConsultationFormPrintPage />,
  },
  {
    path: '/treatments/:id/invoice/print',
    element: <TreatmentInvoicePrintPage />,
  },
  {
    path: '/orders/:id/invoice/print',
    element: <OrderInvoicePrintPage />,
  },
  // Reprint route for the Invoices module — shares the layout family
  // with the consultation/treatment/plan receipts so a reprint from the
  // Invoices list reads visually identical to the original issuing module.
  {
    path: '/invoices/:id/print',
    element: <InvoicePrintPage />,
  },
  {
    element: (
      <RequireAuth>
        <Shell />
      </RequireAuth>
    ),
    // Catch lazy-route chunk-load failures (stale chunk after a deploy) across
    // every app page and reload to the new build, instead of React Router's
    // raw error screen. See RouteErrorBoundary / chunk-error.ts.
    errorElement: <RouteErrorBoundary />,
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'leads', element: <LeadsPage /> },
      { path: 'patients', element: <PatientsPage /> },
      { path: 'patients/:id', element: <PatientDetailPage /> },
      { path: 'settings/lead-sources', element: <LeadSourcesPage /> },
      { path: 'settings/lead-statuses', element: <LeadStatusesPage /> },
      { path: 'settings/lead-departments', element: <LeadDepartmentsPage /> },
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
      { path: 'hr', element: <HrHubPage /> },
      { path: 'hr/dashboard', element: <HrDashboardPage /> },
      { path: 'hr/employees', element: <HrEmployeesPage /> },
      { path: 'hr/employees/new', element: <HrEmployeeEditPage mode="create" /> },
      { path: 'hr/employees/:id', element: <HrEmployeeDetailPage /> },
      { path: 'hr/employees/:id/edit', element: <HrEmployeeEditPage mode="edit" /> },
      { path: 'hr/leave-applications', element: <HrLeavesPage /> },
      // Self-service "My Leaves" — no HR permission; opened from the
      // profile menu. The admin HRM leave screen above stays gated.
      { path: 'my/leaves', element: <MyLeavesPage /> },
      { path: 'hr/leave-types', element: <HrLeaveTypesPage /> },
      { path: 'hr/designations', element: <HrDesignationsPage /> },
      { path: 'hr/departments', element: <HrDepartmentsPage /> },
      { path: 'hr/leave-balances', element: <HrLeaveBalancesPage /> },
      { path: 'hr/recruitment', element: <HrRecruitmentPage /> },
      { path: 'business-closures', element: <BusinessClosuresPage /> },
      { path: 'settings', element: <SettingsHubPage /> },
      // Global Settings moved from /settings to /settings/general (2026-08-10)
      // so /settings could host the hub. Old bookmarks landing at /settings
      // now hit the hub, which surfaces Global Settings as a card — a soft
      // migration path without a hard redirect.
      { path: 'settings/general', element: <GlobalSettingsPage /> },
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
      { path: 'cashflow', element: <CashflowHubPage /> },
      { path: 'cashflow/settings', element: <CashFlowSettingsPage /> },
      { path: 'cashflow/payments', element: <CashFlowExpensesPage /> },
      // Legacy redirect — the route was renamed from /cashflow/expenses to
      // /cashflow/payments on 2026-05-13. Keep any old bookmarks working.
      { path: 'cashflow/expenses', element: <Navigate to="/cashflow/payments" replace /> },
      { path: 'cashflow/movements', element: <CashFlowMovementsPage /> },
      { path: 'whatsapp', element: <WhatsAppPage /> },
      // Legacy /cashflow/transfers and /cashflow/staff redirect to the
      // unified Cash Movements page. Any bookmarks (or external email
      // links from older sessions) land in the right place; the FDM
      // drill-down has already been updated to point directly at
      // /cashflow/movements with the appropriate token.
      { path: 'cashflow/transfers', element: <Navigate to="/cashflow/movements" replace /> },
      { path: 'cashflow/vendors', element: <CashFlowVendorsPage /> },
      { path: 'cashflow/fdm', element: <CashFlowFdmPage /> },
      { path: 'cashflow/staff', element: <Navigate to="/cashflow/movements" replace /> },
      { path: 'doctor-ratings', element: <FeedbacksManagePage /> },
      { path: 'reports', element: <ReportsHubPage /> },
      { path: 'reports/feedbacks', element: <Navigate to="/doctor-ratings" replace /> },
      { path: 'reports/feedbacks/:doctorId', element: <DoctorFeedbackDetailPage /> },
      { path: 'reports/general-sales', element: <GeneralSalesReportPage /> },
      { path: 'reports/gender-wise-sales', element: <GeneralSalesReportPage /> },
      { path: 'reports/services-sold', element: <GeneralSalesReportPage /> },
      { path: 'reports/memberships', element: <MembershipReportPage /> },
      { path: 'wrong-conversions', element: <WrongConversionsPage /> },
      { path: 'reports/appointments', element: <AppointmentsReportPage /> },
      { path: 'reports/doctor-incentive', element: <DoctorIncentiveReportPage /> },
      { path: 'reports/csr', element: <CsrDashboardReportPage /> },
      { path: 'reports/non-converted', element: <NonConvertedReportPage /> },
      { path: 'reports/conversion', element: <ConversionReportPage /> },
      { path: 'reports/activity-logs', element: <ActivityLogsReportPage /> },
      { path: 'reports/staff-arrival', element: <StaffArrivalReportPage /> },
      { path: 'reports/follow-up', element: <FollowUpReportPage /> },
      { path: 'reports/future-treatments', element: <FutureTreatmentsReportPage /> },
      { path: 'reports/upselling', element: <DoctorUpsellingReportPage /> },
      { path: 'reports/upselling/doctor/:doctorId', element: <DoctorUpsellingDetailPage /> },
      { path: 'reports/upselling/collected/:doctorId', element: <DoctorCollectedDetailPage /> },
      { path: 'reports/consultant-revenue', element: <ConsultantRevenueReportPage /> },
      { path: 'reports/feedback-detail', element: <DoctorRatingsDetailPage /> },
      { path: 'reports/doctor-revenue', element: <DoctorRevenueReportPage /> },
      { path: 'reports/inventory', element: <InventoryReportPage /> },
      { path: 'reports/tax', element: <TaxCalculationReportPage /> },
      { path: 'reports/celebrations', element: <CelebrationsReportPage /> },
      { path: 'refunds', element: <RefundsPage /> },
      { path: 'patients/:id/refunds', element: <PatientRefundsPage /> },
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
    <AppErrorBoundary>
      <ReduxProvider store={store}>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <RouterProvider router={router} />
          </AuthProvider>
        </QueryClientProvider>
      </ReduxProvider>
    </AppErrorBoundary>
  </React.StrictMode>,
);

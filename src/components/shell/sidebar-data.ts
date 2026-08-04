/**
 * Sidebar information architecture — single source of truth for the
 * navigation tree. Started as a mirror of
 * `resources/views/admin/partials/sidebar-v2.blade.php` (same 8 groups, same
 * order) but now intentionally diverges (2026-06-10 IA clean-up):
 * - labels: Consultations, plural Inventory, no "Report" suffix, Front Desk
 *   Cash, Closed Periods / Working Days
 * - placement: Plans sits in Clinic (patient purchases, not catalog);
 *   Working Days / Closed Periods / Scheduling Shifts sit in Settings →
 *   Scheduling (clinic-time configuration, not daily work)
 *
 * `to` is a SPA route. `implemented: false` items render with a "Soon" pill
 * and route to /coming-soon — Sprint 1 only ships Dashboard + Leads.
 *
 * Sprint 2 follow-up: replace this static list with a server response from
 * `/api/me/navigation` so permissions + branch scoping become authoritative.
 */

import type { LucideIcon } from 'lucide-react';
import {
  LayoutDashboard,
  // MessageCircle, // WhatsApp nav entry commented out (2026-06-20)
  Stethoscope,
  Layers,
  Wallet,
  Banknote,
  Warehouse,
  BarChart3,
  Users,
  Settings,
} from 'lucide-react';

export type NavLeaf = {
  label: string;
  to: string;
  implemented?: boolean;
  /**
   * Optional permission gate(s) — names mirror Laravel's `Gate::allows`.
   * Single string = required gate; string[] = user needs ANY of them.
   * Omit to make the item visible to every authenticated user (default).
   * The page itself must still enforce; this only hides menu/cmd-palette
   * surfaces for users who'd otherwise see entries they can't open.
   */
  permission?: string | string[];
};

export type NavSubsection = {
  type: 'subsection';
  label: string;
  items: NavLeaf[];
};

export type NavGroup = {
  key: string;
  label: string;
  icon: LucideIcon;
  items: (NavLeaf | NavSubsection)[];
};

export type NavItem =
  | { type: 'link'; label: string; to: string; icon: LucideIcon; implemented?: boolean; permission?: string | string[] }
  | { type: 'group'; group: NavGroup };

/** Type guard — TS can't narrow NavLeaf vs NavSubsection without a shared
 * discriminant on NavLeaf, so we test for the absence of `type`. */
export function isSubsection(item: NavLeaf | NavSubsection): item is NavSubsection {
  return (item as NavSubsection).type === 'subsection';
}

export const NAV: NavItem[] = [
  {
    type: 'link',
    label: 'Dashboard',
    to: '/',
    icon: LayoutDashboard,
    implemented: true,
  },
  // WhatsApp hidden from the sidebar for all users (2026-06-20). Re-enable by
  // un-commenting this entry and the `MessageCircle` icon import above.
  // {
  //   type: 'link',
  //   label: 'WhatsApp',
  //   to: '/whatsapp',
  //   icon: MessageCircle,
  //   implemented: true,
  //   permission: 'whatsapp.inbox.view',
  // },
  {
    type: 'group',
    group: {
      key: 'clinic',
      label: 'Clinic',
      icon: Stethoscope,
      items: [
        { label: 'Patients', to: '/patients', implemented: true, permission: 'patients.list.view' },
        { label: 'Leads', to: '/leads', implemented: true, permission: 'leads.list.view' },
        { label: 'Consultations', to: '/consultancies', implemented: true, permission: 'consultations.list.view' },
        { label: 'Treatments', to: '/treatments', implemented: true, permission: 'treatments.list.view' },
        // Plans live here, not Catalog: a plan is a patient's purchase
        // (package_advances), part of the daily clinical/sales flow —
        // Catalog holds only the sellable definitions.
        { label: 'Plans', to: '/plans', implemented: true, permission: 'plans.list.view' },
      ],
    },
  },
  {
    type: 'group',
    group: {
      key: 'catalog',
      label: 'Catalog',
      icon: Layers,
      items: [
        { label: 'Services', to: '/services', implemented: true, permission: 'services.list.view' },
        { label: 'Bundles', to: '/bundles', implemented: true, permission: 'bundles.list.view' },
        { label: 'Packages', to: '/packages', implemented: true, permission: 'packages.list.view' },
        { label: 'Discounts', to: '/discounts', implemented: true, permission: 'discounts.list.view' },
        { label: 'Voucher Types', to: '/voucher-types', implemented: true, permission: 'voucher_types.list.view' },
        { label: 'Vouchers', to: '/vouchers', implemented: true, permission: 'vouchers.list.view' },
        { label: 'Membership Types', to: '/membership-types', implemented: true, permission: 'membership_types.list.view' },
        { label: 'Memberships', to: '/memberships', implemented: true, permission: 'memberships.list.view' },
        { label: 'Doctor Ratings', to: '/doctor-ratings', implemented: true, permission: 'feedbacks_manage' },
      ],
    },
  },
  {
    type: 'group',
    group: {
      key: 'finance',
      label: 'Finance',
      icon: Wallet,
      items: [
        { label: 'Invoices', to: '/invoices', implemented: true, permission: 'invoices.list.view' },
        { label: 'Refunds', to: '/refunds', implemented: true, permission: 'refunds.list.view' },
        { label: 'Payment Modes', to: '/payment-modes', implemented: true, permission: 'payment_modes.list.view' },
      ],
    },
  },
  {
    type: 'group',
    group: {
      key: 'cashflow',
      label: 'Cash Flow',
      icon: Banknote,
      items: [
        // Each Cash Flow screen has its own view gate (defined in
        // `2026_06_09_120000_add_cashflow_module_permissions` + CashFlowPolicy).
        // `cashflow.manage` is the admin override that grants every screen —
        // pass both as an array so `filterNavByPermissions` uses any-of
        // semantics. A user with zero cashflow permissions sees no items
        // here, and `filterNavByPermissions` then prunes the entire Cash
        // Flow group so the section header disappears too.
        { label: 'Payments', to: '/cashflow/payments', implemented: true, permission: ['cashflow.expense.view', 'cashflow.manage'] },
        // Cash Movements is the unified home for Transfers + Staff Advances +
        // Staff Returns + Staff-to-Staff handovers. The legacy
        // /cashflow/transfers and /cashflow/staff paths still resolve (they
        // redirect to /cashflow/movements via main.tsx) so any stale
        // bookmarks land here.
        { label: 'Cash Movements', to: '/cashflow/movements', implemented: true, permission: ['cashflow.transfer.view', 'cashflow.staff_advance.view', 'cashflow.manage'] },
        { label: 'Vendors', to: '/cashflow/vendors', implemented: true, permission: ['cashflow.vendor.view', 'cashflow.vendor.manage', 'cashflow.manage'] },
        // Front Desk Cash — the branch-cash screen FDMs live in. Mirrors the
        // Blade `admin.cashflow.fdm` item ("FDM View") gated on `cashflow_fdm_view`
        // (→ dotted `cashflow.fdm.view`). Without it an FDM — whose ONLY
        // cashflow perm is `cashflow.fdm.view` — saw no Cash Flow menu at
        // all in the SPA while Blade showed them this item.
        { label: 'Front Desk Cash', to: '/cashflow/fdm', implemented: true, permission: ['cashflow.fdm.view', 'cashflow.manage'] },
        // Settings is deliberately gated on `cashflow.settings.manage` ALONE —
        // the module-wide `cashflow.manage` override does NOT grant it (backend
        // `routes/cashflow.php` settings group + inline
        // `Gate::denies('cashflow.settings.manage')` enforce the narrower slug).
        // Including `cashflow.manage` here showed the item to managers who then
        // hit "not authorized" inside — the gate must mirror the backend so the
        // item is hidden, not shown-then-blocked.
        { label: 'Settings', to: '/cashflow/settings', implemented: true, permission: 'cashflow.settings.manage' },
      ],
    },
  },
  {
    type: 'group',
    group: {
      key: 'inventory',
      label: 'Inventory',
      icon: Warehouse,
      items: [
        // Each item gates on its OWN view perm only — mirroring the
        // backend, which gates Brand/Product/Order on `brand_manage` /
        // `product_manage` / `order_manage` (BrandsController etc.), and
        // matching the Blade sidebar. `inventory.manage` is NOT an
        // admin-all override here: roles hold it for group visibility
        // (the dotted twin of crm2's `inventory_manage`) while lacking the
        // specific item access — e.g. FDM has `inventory.manage` +
        // `inventory.order.view` but no brand/product perms, so it must
        // see Order only. Including `inventory.manage` here previously
        // showed Brand + Product to FDM (then 403'd on click), diverging
        // from Blade. Every role that should see Brand/Product holds the
        // granular `inventory.*.view` perm, so this hides nothing it shouldn't.
        { label: 'Brands', to: '/inventory/brands', implemented: true, permission: 'inventory.brand.view' },
        { label: 'Products', to: '/inventory/products', implemented: true, permission: 'inventory.product.view' },
        { label: 'Orders', to: '/inventory/orders', implemented: true, permission: 'inventory.order.view' },
      ],
    },
  },
  {
    type: 'group',
    group: {
      key: 'reports',
      label: 'Reports',
      icon: BarChart3,
      items: [
        // Each item's `permission` mirrors the gate the page itself enforces
        // (the `has(...)` in the matching src/routes/reports-*.tsx). The page
        // stays authoritative; this just stops roles like FDM seeing menu
        // entries for reports they can't open. Array = any-of.
        { label: 'General Sales', to: '/reports/general-sales', implemented: true, permission: 'finance_general_revenue_reports_manage' },
        // Gender-wise and Services Sold are tabs inside General Sales Report
        // (/reports/general-sales → Gender-wise / Services Sold), so neither is
        // a separate sidebar item. Their routes (/reports/gender-wise-sales,
        // /reports/services-sold) stay wired so deep links / the tabs work.
        { label: 'Tax Calculation', to: '/reports/tax', implemented: true, permission: 'operations_reports_operations_tax_calculation_report' },
        // Keeps the "Reports" suffix — a bare "Memberships" would duplicate
        // the Catalog → Memberships item in the menu + filter search.
        { label: 'Membership Reports', to: '/reports/memberships', implemented: true, permission: 'operations_reports_manage' },
        { label: 'Doctor Incentive', to: '/reports/doctor-incentive', implemented: true, permission: 'doctor_incentive_report' },
        { label: 'Appointments', to: '/reports/appointments', implemented: true, permission: 'appointment_reports_manage' },
        { label: 'CSR Dashboard', to: '/reports/csr', implemented: true, permission: 'csr_dashboard_report' },
        { label: 'Non-Converted Customers', to: '/reports/non-converted', implemented: true, permission: 'non_converted_customers_manage' },
        { label: 'Conversion', to: '/reports/conversion', implemented: true, permission: 'conversion_report_manage' },
        { label: 'Activity Logs', to: '/reports/activity-logs', implemented: true, permission: 'activity_logs_report' },
        { label: 'Staff Wise Arrival', to: '/reports/staff-arrival', implemented: true, permission: ['staff_wise_arrival_manage', 'reports_staff_arrival_manage'] },
        { label: 'Follow Up', to: '/reports/follow-up', implemented: true, permission: 'follow_up_manage' },
        { label: 'Inventory', to: '/reports/inventory', implemented: true, permission: 'inventory_report_manage' },
        // Keeps the "Report" suffix — a bare "Doctor Ratings" would duplicate
        // the Catalog → Doctor Ratings item in the menu + filter search.
        { label: 'Doctor Ratings Report', to: '/reports/feedback-detail', implemented: true, permission: 'feedbacks_manage' },
        { label: 'Future Treatments', to: '/reports/future-treatments', implemented: true, permission: 'followuppatient_manage' },
        { label: 'Doctors Upselling', to: '/reports/upselling', implemented: true, permission: 'upselling_report' },
        { label: 'Consultants Revenue', to: '/reports/consultant-revenue', implemented: true, permission: 'consultant_revenue_report' },
        { label: 'Doctor Revenue', to: '/reports/doctor-revenue', implemented: true, permission: ['doctor_revenue_manage', 'finance_doctor_revenue_manage'] },
        { label: 'Celebrations', to: '/reports/celebrations', implemented: true, permission: 'hr_employees_view' },
      ],
    },
  },
  {
    type: 'group',
    group: {
      key: 'people',
      label: 'People',
      icon: Users,
      items: [
        {
          type: 'subsection',
          label: 'HR',
          items: [
            // Gates mirror the in-controller `Gate::allows('hr_*_view')` checks
            // (DashboardController, EmployeeController, …). This whole HRM
            // section is admin-facing — in Blade it's the "HRM" module FDM
            // and other non-HR staff have NO access to. Self-service "my
            // leaves" (view own + apply) lives in the profile menu → My
            // Leaves (`/my/leaves`), NOT here, matching Blade. So
            // `Leave Applications` is gated on `hr_leave_view` like the rest
            // — leaving it ungated showed the admin leave screen (People
            // module) to FDM, who has no HRM access in Blade.
            { label: 'Dashboard', to: '/hr/dashboard', implemented: true, permission: 'hr_dashboard_view' },
            { label: 'Employees', to: '/hr/employees', implemented: true, permission: 'hr_employees_view' },
            { label: 'Departments', to: '/hr/departments', implemented: true, permission: 'hr_departments_view' },
            { label: 'Designations', to: '/hr/designations', implemented: true, permission: 'hr_designations_view' },
            { label: 'Leave Types', to: '/hr/leave-types', implemented: true, permission: 'hr_leave_view' },
            { label: 'Leave Balances', to: '/hr/leave-balances', implemented: true, permission: 'hr_leave_view' },
            { label: 'Leave Applications', to: '/hr/leave-applications', implemented: true, permission: 'hr_leave_view' },
            { label: 'Recruitment', to: '/hr/recruitment', implemented: true, permission: 'hr_recruitment_view' },
          ],
        },
        {
          type: 'subsection',
          label: 'Access',
          items: [
            { label: 'Application Users', to: '/users', implemented: true, permission: 'users_manage' },
            { label: 'Roles', to: '/roles', implemented: true, permission: 'roles_manage' },
            { label: 'Permissions', to: '/permissions', implemented: true, permission: 'permissions_manage' },
            { label: 'User Types', to: '/user-types', implemented: true, permission: 'user_types_manage' },
            { label: 'Doctors', to: '/doctors', implemented: true, permission: 'doctors_manage' },
            { label: 'Centre Targets', to: '/centre-targets', implemented: true, permission: 'centre_targets_manage' },
          ],
        },
      ],
    },
  },
  {
    type: 'group',
    group: {
      key: 'settings',
      label: 'Settings',
      icon: Settings,
      items: [
        {
          type: 'subsection',
          label: 'General',
          items: [
            { label: 'Global Settings', to: '/settings', implemented: true, permission: 'settings_manage' },
            { label: 'Operator Settings', to: '/settings/operators', implemented: true, permission: 'user_operator_settings_manage' },
            { label: 'SMS Templates', to: '/settings/sms', implemented: true, permission: 'sms_templates_manage' },
            { label: 'Google Reviews', to: '/settings/google-reviews', implemented: false, permission: 'settings_manage' },
          ],
        },
        {
          type: 'subsection',
          label: 'Scheduling',
          items: [
            // Set-and-forget clinic-time configuration, moved out of Clinic
            // (2026-06-10) so that group stays daily-work only. Order: the
            // weekly open pattern, then closure exceptions, then staff rotas.
            { label: 'Working Days', to: '/business-working-days', implemented: true, permission: ['business_working_days.list.view', 'business_working_days.edit'] },
            { label: 'Closed Periods', to: '/business-closures', implemented: true, permission: 'business_closures.list.view' },
            { label: 'Scheduling Shifts', to: '/scheduling-shifts', implemented: true, permission: 'scheduling_shifts.list.view' },
          ],
        },
        {
          type: 'subsection',
          label: 'Locations',
          items: [
            { label: 'Regions', to: '/settings/regions', implemented: true, permission: 'regions_manage' },
            { label: 'Cities', to: '/settings/cities', implemented: true, permission: 'cities_manage' },
            { label: 'Towns', to: '/settings/towns', implemented: true, permission: 'towns_manage' },
            { label: 'Centres', to: '/settings/centres', implemented: true, permission: 'locations_manage' },
          ],
        },
        {
          type: 'subsection',
          label: 'Taxonomies',
          items: [
            { label: 'Lead Sources', to: '/settings/lead-sources', implemented: true, permission: 'lead_sources_manage' },
            { label: 'Lead Statuses', to: '/settings/lead-statuses', implemented: true, permission: 'lead_statuses_manage' },
            { label: 'Lead Departments', to: '/settings/lead-departments', implemented: true, permission: 'leads.departments.manage' },
            { label: 'Appointment Statuses', to: '/settings/appointment-statuses', implemented: true, permission: 'appointment_statuses_manage' },
            // `machineType_manage` is camelCase in the seed catalog — keep it
            // verbatim or the gate never matches.
            { label: 'Machine Type', to: '/settings/machine-types', implemented: true, permission: 'machineType_manage' },
            { label: 'Resource', to: '/settings/resources', implemented: true, permission: 'resources_manage' },
          ],
        },
        {
          type: 'subsection',
          label: 'Forms',
          items: [
            { label: 'Custom Forms', to: '/settings/custom-forms', implemented: false, permission: 'custom_forms_manage' },
            { label: 'Custom Form Feedbacks', to: '/settings/form-feedbacks', implemented: false, permission: 'custom_forms_manage' },
          ],
        },
      ],
    },
  },
];

/**
 * Filter NAV to only the items the current user is allowed to see, based
 * on each leaf's optional `permission` gate. Leaves without a `permission`
 * field stay visible to everyone. Empty subsections and empty groups are
 * pruned so the sidebar doesn't render hollow chevrons.
 *
 * `has(gate)` is the same predicate `usePermissions` exposes — passing it
 * in (rather than calling the hook here) keeps this file framework-free
 * so it can be unit-tested without a React tree.
 */
export function filterNavByPermissions(
  items: NavItem[],
  has: (gate: string) => boolean,
): NavItem[] {
  const allow = (perm: NavLeaf['permission']): boolean => {
    if (perm == null) return true;
    if (Array.isArray(perm)) return perm.some((p) => has(p));
    return has(perm);
  };

  const out: NavItem[] = [];
  for (const item of items) {
    if (item.type === 'link') {
      if (allow(item.permission)) out.push(item);
      continue;
    }
    const g = item.group;
    const filteredItems: (NavLeaf | NavSubsection)[] = [];
    for (const sub of g.items) {
      if (isSubsection(sub)) {
        const leaves = sub.items.filter((l) => allow(l.permission));
        if (leaves.length > 0) filteredItems.push({ ...sub, items: leaves });
      } else if (allow(sub.permission)) {
        filteredItems.push(sub);
      }
    }
    if (filteredItems.length > 0) {
      out.push({ type: 'group', group: { ...g, items: filteredItems } });
    }
  }
  return out;
}

/** Resolve which group key owns a given path so the sidebar auto-expands it. */
export function activeGroupForPath(pathname: string): string {
  for (const item of NAV) {
    if (item.type === 'group') {
      const matches = item.group.items.some((sub) => {
        if (isSubsection(sub)) {
          return sub.items.some((leaf) => pathname === leaf.to || pathname.startsWith(leaf.to + '/'));
        }
        return pathname === sub.to || pathname.startsWith(sub.to + '/');
      });
      if (matches) return item.group.key;
    }
  }
  return '';
}

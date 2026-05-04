/**
 * Sidebar information architecture — single source of truth for the
 * navigation tree. Mirrors `resources/views/admin/partials/sidebar-v2.blade.php`
 * exactly (same 8 groups, same labels, same order).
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
  | { type: 'link'; label: string; to: string; icon: LucideIcon; implemented?: boolean }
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
  {
    type: 'group',
    group: {
      key: 'clinic',
      label: 'Clinic',
      icon: Stethoscope,
      items: [
        { label: 'Patients', to: '/patients', implemented: true },
        { label: 'Leads', to: '/leads', implemented: true },
        { label: 'Consultancies', to: '/consultancies', implemented: true },
        { label: 'Treatments', to: '/treatments', implemented: true },
        { label: 'Scheduling Shifts', to: '/scheduling-shifts', implemented: true },
        { label: 'Business Closed Periods', to: '/business-closures', implemented: true },
        { label: 'Business Working Days', to: '/business-working-days', implemented: true },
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
        { label: 'Services', to: '/services', implemented: true },
        { label: 'Bundles', to: '/bundles', implemented: true },
        { label: 'Packages', to: '/packages', implemented: true },
        { label: 'Plans', to: '/plans', implemented: true },
        { label: 'Discounts', to: '/discounts', implemented: true },
        { label: 'Voucher Types', to: '/voucher-types', implemented: true },
        { label: 'Vouchers', to: '/vouchers', implemented: true },
        { label: 'Membership Types', to: '/membership-types', implemented: true },
        { label: 'Memberships', to: '/memberships', implemented: true },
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
        { label: 'Invoices', to: '/invoices', implemented: true },
        { label: 'Refunds', to: '/refunds', implemented: true },
        { label: 'Advances', to: '/advances' },
        { label: 'Payment Modes', to: '/payment-modes', implemented: true },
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
        { label: 'Dashboard', to: '/cashflow' },
        { label: 'Expenses', to: '/cashflow/expenses', implemented: true },
        { label: 'Transfers', to: '/cashflow/transfers', implemented: true },
        { label: 'Vendors', to: '/cashflow/vendors', implemented: true },
        { label: 'Staff Advances', to: '/cashflow/staff', implemented: true },
        { label: 'FDM View', to: '/cashflow/fdm', implemented: true },
        { label: 'Reports', to: '/cashflow/reports' },
        { label: 'Settings', to: '/cashflow/settings', implemented: true },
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
        { label: 'Brand', to: '/inventory/brands', implemented: true },
        { label: 'Product', to: '/inventory/products', implemented: true },
        { label: 'Order', to: '/inventory/orders', implemented: true },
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
        { label: 'Doctor Ratings', to: '/reports/feedbacks', implemented: true },
        { label: 'General Sales Report', to: '/reports/general-sales', implemented: true },
        { label: 'Tax Calculation Report', to: '/reports/tax', implemented: true },
        { label: 'Membership Reports', to: '/reports/memberships', implemented: true },
        { label: 'Doctor Incentive Report', to: '/reports/doctor-incentive', implemented: true },
        { label: 'Appointments Report', to: '/reports/appointments', implemented: true },
        { label: 'CSR Dashboard', to: '/reports/csr', implemented: true },
        { label: 'Non-Converted Customer Report', to: '/reports/non-converted', implemented: true },
        { label: 'Conversion Report', to: '/reports/conversion', implemented: true },
        { label: 'Wrong Conversions', to: '/wrong-conversions', implemented: true },
        { label: 'Activity Logs', to: '/reports/activity-logs', implemented: true },
        { label: 'Staff Wise Arrival Report', to: '/reports/staff-arrival', implemented: true },
        { label: 'Follow Up Report', to: '/reports/follow-up', implemented: true },
        { label: 'Inventory Report', to: '/reports/inventory', implemented: true },
        { label: 'Doctor Ratings Report', to: '/reports/feedback-detail', implemented: true },
        { label: 'Future Treatments Report', to: '/reports/future-treatments', implemented: true },
        { label: 'Doctors Upselling Report', to: '/reports/upselling', implemented: true },
        { label: 'Consultants Revenue Report', to: '/reports/consultant-revenue', implemented: true },
        { label: 'Doctor Revenue Report', to: '/reports/doctor-revenue', implemented: true },
        { label: 'Celebrations Report', to: '/reports/celebrations', implemented: true },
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
            { label: 'Dashboard', to: '/hr/dashboard', implemented: true },
            { label: 'Employees', to: '/hr/employees', implemented: true },
            { label: 'Departments', to: '/hr/departments', implemented: true },
            { label: 'Designations', to: '/hr/designations', implemented: true },
            { label: 'Leave Types', to: '/hr/leave-types', implemented: true },
            { label: 'Leave Balances', to: '/hr/leave-balances', implemented: true },
            { label: 'Leave Applications', to: '/hr/leave-applications', implemented: true },
            { label: 'Recruitment', to: '/hr/recruitment', implemented: true },
          ],
        },
        {
          type: 'subsection',
          label: 'Access',
          items: [
            { label: 'Application Users', to: '/users', implemented: true },
            { label: 'Branch Assignments', to: '/users/branches' },
            { label: 'Roles', to: '/roles', implemented: true },
            { label: 'Permissions', to: '/permissions', implemented: true },
            { label: 'User Types', to: '/user-types', implemented: true },
            { label: 'Doctors', to: '/doctors', implemented: true },
            { label: 'Centre Targets', to: '/centre-targets', implemented: true },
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
            { label: 'Global Settings', to: '/settings', implemented: true },
            { label: 'Operator Settings', to: '/settings/operators', implemented: true },
            { label: 'SMS Templates', to: '/settings/sms', implemented: true },
            { label: 'Google Reviews', to: '/settings/google-reviews' },
          ],
        },
        {
          type: 'subsection',
          label: 'Locations',
          items: [
            { label: 'Regions', to: '/settings/regions', implemented: true },
            { label: 'Cities', to: '/settings/cities', implemented: true },
            { label: 'Towns', to: '/settings/towns', implemented: true },
            { label: 'Centres', to: '/settings/centres', implemented: true },
          ],
        },
        {
          type: 'subsection',
          label: 'Taxonomies',
          items: [
            { label: 'Lead Sources', to: '/settings/lead-sources', implemented: true },
            { label: 'Lead Statuses', to: '/settings/lead-statuses', implemented: true },
            { label: 'Appointment Statuses', to: '/settings/appointment-statuses', implemented: true },
            { label: 'Machine Type', to: '/settings/machine-types', implemented: true },
            { label: 'Resource', to: '/settings/resources', implemented: true },
          ],
        },
        {
          type: 'subsection',
          label: 'Forms',
          items: [
            { label: 'Custom Forms', to: '/settings/custom-forms' },
            { label: 'Custom Form Feedbacks', to: '/settings/form-feedbacks' },
          ],
        },
      ],
    },
  },
];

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

/**
 * Sidebar information architecture — flat sections with uppercase headers
 * (2026-08-10 reskin). Previous version used 8 nested `type: 'group'` accordions
 * with `type: 'subsection'` children; this version promotes subsections to
 * their own top-level sections and drops the accordion in favor of always-
 * visible flat items under each section header. Routes and permission gates
 * are unchanged — only the tree ordering / grouping moved.
 *
 * `to` is a SPA route. `implemented: false` items render with a "Soon" pill
 * and route to /coming-soon.
 */

import type { LucideIcon } from 'lucide-react';
import {
  LayoutDashboard,
  Users,
  UserPlus,
  MessageCircle,
  Syringe,
  Layers,
  Package,
  Crown,
  Percent,
  Star,
  FileText,
  Undo2,
  DollarSign,
  Wallet,
  CreditCard,
  Building2,
  Tag,
  ShoppingCart,
  BarChart3,
  Briefcase,
  Stethoscope,
  Shield,
  Settings,
  MapPin,
  Boxes,
  ClipboardList,
} from 'lucide-react';

export type NavLeaf = {
  label: string;
  to: string;
  icon?: LucideIcon;
  implemented?: boolean;
  /**
   * Optional permission gate(s) — names mirror Laravel's `Gate::allows`.
   * Single string = required gate; string[] = user needs ANY of them.
   * Omit to make the item visible to every authenticated user (default).
   */
  permission?: string | string[];
};

/** Kept as a distinct type for back-compat with any consumer that
 *  imported the union — no group in the new tree renders subsections. */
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

/** Type guard — unchanged for back-compat, always returns false in the new tree. */
export function isSubsection(item: NavLeaf | NavSubsection): item is NavSubsection {
  return (item as NavSubsection).type === 'subsection';
}

export const NAV: NavItem[] = [
  // ── MAIN ──────────────────────────────────────────────────────────────
  {
    type: 'group',
    group: {
      key: 'main',
      label: 'Main',
      icon: LayoutDashboard,
      items: [
        { label: 'Dashboard', to: '/', icon: LayoutDashboard, implemented: true },
        { label: 'Patients', to: '/patients', icon: Users, implemented: true, permission: 'patients.list.view' },
        { label: 'Leads', to: '/leads', icon: UserPlus, implemented: true, permission: 'leads.list.view' },
        { label: 'Consultations', to: '/consultancies', icon: MessageCircle, implemented: true, permission: 'consultations.list.view' },
        { label: 'Treatments', to: '/treatments', icon: Syringe, implemented: true, permission: 'treatments.list.view' },
        { label: 'Plans', to: '/plans', icon: Layers, implemented: true, permission: 'plans.list.view' },
      ],
    },
  },

  // ── CATALOG ───────────────────────────────────────────────────────────
  {
    type: 'group',
    group: {
      key: 'catalog',
      label: 'Catalog',
      icon: Package,
      items: [
        { label: 'Services', to: '/services', icon: Package, implemented: true, permission: 'services.list.view' },
        { label: 'Bundles', to: '/bundles', icon: Boxes, implemented: true, permission: 'bundles.list.view' },
        { label: 'Packages', to: '/packages', icon: Package, implemented: true, permission: 'packages.list.view' },
        { label: 'Memberships', to: '/memberships', icon: Crown, implemented: true, permission: 'memberships.list.view' },
        { label: 'Membership Types', to: '/membership-types', icon: Crown, implemented: true, permission: 'membership_types.list.view' },
        { label: 'Discounts', to: '/discounts', icon: Percent, implemented: true, permission: 'discounts.list.view' },
        { label: 'Vouchers', to: '/vouchers', icon: Tag, implemented: true, permission: 'vouchers.list.view' },
        { label: 'Voucher Types', to: '/voucher-types', icon: Tag, implemented: true, permission: 'voucher_types.list.view' },
        { label: 'Doctor Ratings', to: '/doctor-ratings', icon: Star, implemented: true, permission: 'feedbacks_manage' },
      ],
    },
  },

  // ── FINANCE ───────────────────────────────────────────────────────────
  {
    type: 'group',
    group: {
      key: 'finance',
      label: 'Finance',
      icon: Wallet,
      items: [
        { label: 'Invoices', to: '/invoices', icon: FileText, implemented: true, permission: 'invoices.list.view' },
        { label: 'Refunds', to: '/refunds', icon: Undo2, implemented: true, permission: 'refunds.list.view' },
        { label: 'Payment Modes', to: '/payment-modes', icon: CreditCard, implemented: true, permission: 'payment_modes.list.view' },
      ],
    },
  },

  // ── CASH FLOW ─────────────────────────────────────────────────────────
  {
    type: 'group',
    group: {
      key: 'cashflow',
      label: 'Cash Flow',
      icon: DollarSign,
      items: [
        { label: 'Payments', to: '/cashflow/payments', icon: DollarSign, implemented: true, permission: ['cashflow.expense.view', 'cashflow.manage'] },
        { label: 'Cash Movements', to: '/cashflow/movements', icon: DollarSign, implemented: true, permission: ['cashflow.transfer.view', 'cashflow.staff_advance.view', 'cashflow.manage'] },
        { label: 'Vendors', to: '/cashflow/vendors', icon: Building2, implemented: true, permission: ['cashflow.vendor.view', 'cashflow.vendor.manage', 'cashflow.manage'] },
        { label: 'Front Desk Cash', to: '/cashflow/fdm', icon: Wallet, implemented: true, permission: ['cashflow.fdm.view', 'cashflow.manage'] },
        { label: 'Cash Flow Settings', to: '/cashflow/settings', icon: Settings, implemented: true, permission: 'cashflow.settings.manage' },
      ],
    },
  },

  // ── INVENTORY ─────────────────────────────────────────────────────────
  {
    type: 'group',
    group: {
      key: 'inventory',
      label: 'Inventory',
      icon: Package,
      items: [
        { label: 'Brands', to: '/inventory/brands', icon: Tag, implemented: true, permission: 'inventory.brand.view' },
        { label: 'Products', to: '/inventory/products', icon: Package, implemented: true, permission: 'inventory.product.view' },
        { label: 'Orders', to: '/inventory/orders', icon: ShoppingCart, implemented: true, permission: 'inventory.order.view' },
      ],
    },
  },

  // ── REPORTS ───────────────────────────────────────────────────────────
  {
    type: 'group',
    group: {
      key: 'reports',
      label: 'Reports',
      icon: BarChart3,
      items: [
        { label: 'General Sales', to: '/reports/general-sales', icon: BarChart3, implemented: true, permission: 'finance_general_revenue_reports_manage' },
        { label: 'Tax Calculation', to: '/reports/tax', icon: BarChart3, implemented: true, permission: 'operations_reports_operations_tax_calculation_report' },
        { label: 'Membership Reports', to: '/reports/memberships', icon: BarChart3, implemented: true, permission: 'operations_reports_manage' },
        { label: 'Doctor Incentive', to: '/reports/doctor-incentive', icon: BarChart3, implemented: true, permission: 'doctor_incentive_report' },
        { label: 'Appointments', to: '/reports/appointments', icon: BarChart3, implemented: true, permission: 'appointment_reports_manage' },
        { label: 'CSR Dashboard', to: '/reports/csr', icon: BarChart3, implemented: true, permission: 'csr_dashboard_report' },
        { label: 'Non-Converted', to: '/reports/non-converted', icon: BarChart3, implemented: true, permission: 'non_converted_customers_manage' },
        { label: 'Conversion', to: '/reports/conversion', icon: BarChart3, implemented: true, permission: 'conversion_report_manage' },
        { label: 'Activity Logs', to: '/reports/activity-logs', icon: BarChart3, implemented: true, permission: 'activity_logs_report' },
        { label: 'Staff Arrival', to: '/reports/staff-arrival', icon: BarChart3, implemented: true, permission: ['staff_wise_arrival_manage', 'reports_staff_arrival_manage'] },
        { label: 'Follow Up', to: '/reports/follow-up', icon: BarChart3, implemented: true, permission: 'follow_up_manage' },
        { label: 'Inventory Report', to: '/reports/inventory', icon: BarChart3, implemented: true, permission: 'inventory_report_manage' },
        { label: 'Doctor Ratings Report', to: '/reports/feedback-detail', icon: BarChart3, implemented: true, permission: 'feedbacks_manage' },
        { label: 'Future Treatments', to: '/reports/future-treatments', icon: BarChart3, implemented: true, permission: 'followuppatient_manage' },
        { label: 'Doctors Upselling', to: '/reports/upselling', icon: BarChart3, implemented: true, permission: 'upselling_report' },
        { label: 'Consultants Revenue', to: '/reports/consultant-revenue', icon: BarChart3, implemented: true, permission: 'consultant_revenue_report' },
        { label: 'Doctor Revenue', to: '/reports/doctor-revenue', icon: BarChart3, implemented: true, permission: ['doctor_revenue_manage', 'finance_doctor_revenue_manage'] },
        { label: 'Celebrations', to: '/reports/celebrations', icon: BarChart3, implemented: true, permission: 'hr_employees_view' },
      ],
    },
  },

  // ── HR ────────────────────────────────────────────────────────────────
  {
    type: 'group',
    group: {
      key: 'hr',
      label: 'HR',
      icon: Briefcase,
      items: [
        { label: 'HR Dashboard', to: '/hr/dashboard', icon: LayoutDashboard, implemented: true, permission: 'hr_dashboard_view' },
        { label: 'Employees', to: '/hr/employees', icon: Users, implemented: true, permission: 'hr_employees_view' },
        { label: 'Departments', to: '/hr/departments', icon: Briefcase, implemented: true, permission: 'hr_departments_view' },
        { label: 'Designations', to: '/hr/designations', icon: Briefcase, implemented: true, permission: 'hr_designations_view' },
        { label: 'Leave Types', to: '/hr/leave-types', icon: ClipboardList, implemented: true, permission: 'hr_leave_view' },
        { label: 'Leave Balances', to: '/hr/leave-balances', icon: ClipboardList, implemented: true, permission: 'hr_leave_view' },
        { label: 'Leave Applications', to: '/hr/leave-applications', icon: ClipboardList, implemented: true, permission: 'hr_leave_view' },
        { label: 'Recruitment', to: '/hr/recruitment', icon: Briefcase, implemented: true, permission: 'hr_recruitment_view' },
      ],
    },
  },

  // ── ACCESS & TEAM ─────────────────────────────────────────────────────
  {
    type: 'group',
    group: {
      key: 'access',
      label: 'Access & Team',
      icon: Shield,
      items: [
        { label: 'Application Users', to: '/users', icon: Users, implemented: true, permission: 'users_manage' },
        { label: 'Roles', to: '/roles', icon: Shield, implemented: true, permission: 'roles_manage' },
        { label: 'Permissions', to: '/permissions', icon: Shield, implemented: true, permission: 'permissions_manage' },
        { label: 'User Types', to: '/user-types', icon: Users, implemented: true, permission: 'user_types_manage' },
        { label: 'Doctors', to: '/doctors', icon: Stethoscope, implemented: true, permission: 'doctors_manage' },
        { label: 'Centre Targets', to: '/centre-targets', icon: BarChart3, implemented: true, permission: 'centre_targets_manage' },
      ],
    },
  },

  // ── SETTINGS: GENERAL ─────────────────────────────────────────────────
  {
    type: 'group',
    group: {
      key: 'settings-general',
      label: 'Settings',
      icon: Settings,
      items: [
        { label: 'Global Settings', to: '/settings', icon: Settings, implemented: true, permission: 'settings_manage' },
        { label: 'Operator Settings', to: '/settings/operators', icon: Settings, implemented: true, permission: 'user_operator_settings_manage' },
        { label: 'SMS Templates', to: '/settings/sms', icon: MessageCircle, implemented: true, permission: 'sms_templates_manage' },
        { label: 'Google Reviews', to: '/settings/google-reviews', icon: Star, implemented: false, permission: 'settings_manage' },
      ],
    },
  },

  // ── SETTINGS: SCHEDULING ──────────────────────────────────────────────
  {
    type: 'group',
    group: {
      key: 'settings-scheduling',
      label: 'Scheduling',
      icon: ClipboardList,
      items: [
        { label: 'Working Days', to: '/business-working-days', icon: ClipboardList, implemented: true, permission: ['business_working_days.list.view', 'business_working_days.edit'] },
        { label: 'Closed Periods', to: '/business-closures', icon: ClipboardList, implemented: true, permission: 'business_closures.list.view' },
        { label: 'Scheduling Shifts', to: '/scheduling-shifts', icon: ClipboardList, implemented: true, permission: 'scheduling_shifts.list.view' },
      ],
    },
  },

  // ── SETTINGS: LOCATIONS ───────────────────────────────────────────────
  {
    type: 'group',
    group: {
      key: 'settings-locations',
      label: 'Locations',
      icon: MapPin,
      items: [
        { label: 'Regions', to: '/settings/regions', icon: MapPin, implemented: true, permission: 'regions_manage' },
        { label: 'Cities', to: '/settings/cities', icon: MapPin, implemented: true, permission: 'cities_manage' },
        { label: 'Towns', to: '/settings/towns', icon: MapPin, implemented: true, permission: 'towns_manage' },
        { label: 'Centres', to: '/settings/centres', icon: Building2, implemented: true, permission: 'locations_manage' },
      ],
    },
  },

  // ── SETTINGS: TAXONOMIES ──────────────────────────────────────────────
  {
    type: 'group',
    group: {
      key: 'settings-taxonomies',
      label: 'Taxonomies',
      icon: Tag,
      items: [
        { label: 'Lead Sources', to: '/settings/lead-sources', icon: Tag, implemented: true, permission: 'lead_sources_manage' },
        { label: 'Lead Statuses', to: '/settings/lead-statuses', icon: Tag, implemented: true, permission: 'lead_statuses_manage' },
        { label: 'Lead Departments', to: '/settings/lead-departments', icon: Tag, implemented: true, permission: 'leads.departments.manage' },
        { label: 'Appointment Statuses', to: '/settings/appointment-statuses', icon: Tag, implemented: true, permission: 'appointment_statuses_manage' },
        { label: 'Machine Type', to: '/settings/machine-types', icon: Tag, implemented: true, permission: 'machineType_manage' },
        { label: 'Resource', to: '/settings/resources', icon: Tag, implemented: true, permission: 'resources_manage' },
      ],
    },
  },

  // ── SETTINGS: FORMS ───────────────────────────────────────────────────
  {
    type: 'group',
    group: {
      key: 'settings-forms',
      label: 'Forms',
      icon: FileText,
      items: [
        { label: 'Custom Forms', to: '/settings/custom-forms', icon: FileText, implemented: false, permission: 'custom_forms_manage' },
        { label: 'Custom Form Feedbacks', to: '/settings/form-feedbacks', icon: FileText, implemented: false, permission: 'custom_forms_manage' },
      ],
    },
  },
];

/**
 * Filter NAV to only the items the current user is allowed to see, based
 * on each leaf's optional `permission` gate. Empty groups are pruned.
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

/** Resolve which group key owns a given path (used to highlight the section).
 * Picks the group whose matching leaf has the LONGEST `to` — so a leaf at
 * `/settings/regions` wins over one at `/settings` (the bare Global Settings
 * leaf). Without this, any /settings/* URL is claimed by whichever group
 * happens to hold `/settings` first. */
export function activeGroupForPath(pathname: string): string {
  let bestKey = '';
  let bestLen = -1;
  const consider = (leafTo: string, key: string) => {
    if ((pathname === leafTo || pathname.startsWith(leafTo + '/')) && leafTo.length > bestLen) {
      bestLen = leafTo.length;
      bestKey = key;
    }
  };
  for (const item of NAV) {
    if (item.type !== 'group') continue;
    for (const sub of item.group.items) {
      if (isSubsection(sub)) {
        for (const leaf of sub.items) consider(leaf.to, item.group.key);
      } else {
        consider(sub.to, item.group.key);
      }
    }
  }
  return bestKey;
}

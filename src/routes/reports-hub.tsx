import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  BarChart3,
  ChevronRight,
  Wallet,
  Stethoscope,
  ClipboardList,
  TrendingUp,
  UserCheck,
  Users,
  Calendar,
  Activity,
  // Package — used by the HIDDEN 2026-08-10 Inventory Report card. Re-add
  // when un-hiding that entry.
  UserX,
  Star,
  MessageSquare,
  DollarSign,
  Cake,
  type LucideIcon,
} from 'lucide-react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { usePermissions } from '@/lib/permissions';
import { cn } from '@/lib/cn';

/**
 * Reports Hub — one landing page that folds the 18 individual report items
 * (previously a 20-row tall sidebar section) into a scannable tabbed grid.
 * The individual report routes stay wired in main.tsx so bookmarks and
 * deep links keep working; the sidebar just points here now instead of
 * listing every report.
 *
 * Tabs by audience:
 *   Clinical   — patient outcomes + doctor performance
 *   Financial  — revenue, tax, conversion
 *   Operations — CSR, activity, inventory, staff, celebrations
 *
 * Each card is permission-gated: users only see reports they can open.
 * A tab with zero visible reports collapses to an "empty" state.
 * The active tab persists in `?tab=` so a URL is shareable.
 */

type ReportCard = {
  label: string;
  to: string;
  description: string;
  icon: LucideIcon;
  permission: string | string[];
};

type Section = { key: 'clinical' | 'financial' | 'operations'; label: string; items: ReportCard[] };

const SECTIONS: Section[] = [
  {
    key: 'clinical',
    label: 'Clinical',
    items: [
      {
        label: 'Doctor Incentive',
        to: '/reports/doctor-incentive',
        description: 'Per-doctor incentive earned in the period',
        icon: TrendingUp,
        permission: 'doctor_incentive_report',
      },
      {
        label: 'Doctor Ratings',
        to: '/reports/feedback-detail',
        description: 'Patient feedback and ratings by doctor',
        icon: Star,
        permission: 'feedbacks_manage',
      },
      {
        label: 'Doctor Revenue',
        to: '/reports/doctor-revenue',
        description: 'Revenue attributed to each doctor',
        icon: DollarSign,
        permission: ['doctor_revenue_manage', 'finance_doctor_revenue_manage'],
      },
      {
        label: 'Doctors Upselling',
        to: '/reports/upselling',
        description: 'Doctor-level upsell added on top of the plan',
        icon: TrendingUp,
        permission: 'upselling_report',
      },
      {
        label: 'Consultants Revenue',
        to: '/reports/consultant-revenue',
        description: 'Revenue attributed to each consultant',
        icon: Stethoscope,
        permission: 'consultant_revenue_report',
      },
      {
        label: 'Appointments',
        to: '/reports/appointments',
        description: 'Volume, no-shows and arrival by centre',
        icon: Calendar,
        permission: 'appointment_reports_manage',
      },
      {
        label: 'Future Treatments',
        to: '/reports/future-treatments',
        description: 'Upcoming treatments scheduled for follow-up',
        icon: Calendar,
        permission: 'followuppatient_manage',
      },
    ],
  },
  {
    key: 'financial',
    label: 'Financial',
    items: [
      {
        label: 'General Sales',
        to: '/reports/general-sales',
        description: 'Sales headline plus gender-wise and services-sold tabs',
        icon: Wallet,
        permission: 'finance_general_revenue_reports_manage',
      },
      {
        label: 'Tax Calculation',
        to: '/reports/tax',
        description: 'Tax breakdown per invoice',
        icon: DollarSign,
        permission: 'operations_reports_operations_tax_calculation_report',
      },
      {
        label: 'Conversion',
        to: '/reports/conversion',
        description: 'Lead → patient → paying conversion',
        icon: TrendingUp,
        permission: 'conversion_report_manage',
      },
      {
        label: 'Non-Converted',
        to: '/reports/non-converted',
        description: 'Leads that did not convert to paying patients',
        icon: UserX,
        permission: 'non_converted_customers_manage',
      },
      {
        label: 'Membership Reports',
        to: '/reports/memberships',
        description: 'Active memberships, churn, MRR',
        icon: UserCheck,
        permission: 'operations_reports_manage',
      },
      {
        label: 'Follow Up',
        to: '/reports/follow-up',
        description: 'Payment-follow-up queue for outstanding balances',
        icon: MessageSquare,
        permission: 'follow_up_manage',
      },
    ],
  },
  {
    key: 'operations',
    label: 'Operations',
    items: [
      {
        label: 'CSR Dashboard',
        to: '/reports/csr',
        description: 'Front-desk call-centre performance',
        icon: MessageSquare,
        permission: 'csr_dashboard_report',
      },
      {
        label: 'Activity Logs',
        to: '/reports/activity-logs',
        description: 'System audit of who did what, when',
        icon: Activity,
        permission: 'activity_logs_report',
      },
      // HIDDEN 2026-08-10 — Inventory Report hidden per product ask (the
      // whole Inventory module is hidden from the sidebar too). Route stays
      // wired in main.tsx (direct URL still works); remove the comment
      // markers to bring the card back.
      // {
      //   label: 'Inventory Report',
      //   to: '/reports/inventory',
      //   description: 'Stock movement and low-stock alerts',
      //   icon: Package,
      //   permission: 'inventory_report_manage',
      // },
      {
        label: 'Staff Wise Arrival',
        to: '/reports/staff-arrival',
        description: 'Attendance and arrival time per staff',
        icon: Users,
        permission: ['staff_wise_arrival_manage', 'reports_staff_arrival_manage'],
      },
      {
        label: 'Celebrations',
        to: '/reports/celebrations',
        description: 'Birthdays and work anniversaries this month',
        icon: Cake,
        permission: 'hr_employees_view',
      },
    ],
  },
];

export default function ReportsHubPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { has } = usePermissions();

  const visible = useMemo(() => {
    const allow = (p: ReportCard['permission']) =>
      Array.isArray(p) ? p.some((g) => has(g)) : has(p);
    return SECTIONS.map((s) => ({ ...s, items: s.items.filter((i) => allow(i.permission)) }));
  }, [has]);

  const availableSections = visible.filter((s) => s.items.length > 0);
  const requested = searchParams.get('tab');
  const activeTab =
    requested && availableSections.some((s) => s.key === requested)
      ? requested
      : availableSections[0]?.key ?? 'clinical';

  const setTab = (next: string) => {
    setSearchParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        p.set('tab', next);
        return p;
      },
      { replace: true },
    );
  };

  const totalCount = availableSections.reduce((n, s) => n + s.items.length, 0);

  return (
    <div className="mx-auto max-w-[1500px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-22 font-semibold tracking-tight text-fg">Reports</h1>
          <p className="mt-1 text-13 text-fg-subtle">
            {totalCount > 0
              ? `${totalCount} report${totalCount === 1 ? '' : 's'} available`
              : 'You don’t have access to any reports yet'}
          </p>
        </div>
        <div className="flex size-11 items-center justify-center rounded-xl bg-accent-cyan-soft text-accent-cyan">
          <BarChart3 className="size-5" strokeWidth={2} />
        </div>
      </header>

      {availableSections.length === 0 ? (
        <NoAccess />
      ) : (
        <Tabs value={activeTab} onValueChange={setTab}>
          <TabsList>
            {availableSections.map((s) => (
              <TabsTrigger key={s.key} value={s.key}>
                {s.label} <span className="ml-2 text-11 text-fg-subtle">{s.items.length}</span>
              </TabsTrigger>
            ))}
          </TabsList>
          {availableSections.map((s) => (
            <TabsContent key={s.key} value={s.key} className="mt-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {s.items.map((item) => (
                  <ReportTile key={item.to} item={item} />
                ))}
              </div>
            </TabsContent>
          ))}
        </Tabs>
      )}
    </div>
  );
}

function ReportTile({ item }: { item: ReportCard }) {
  const Icon = item.icon;
  return (
    <Link
      to={item.to}
      className={cn(
        'group relative flex items-start gap-4 rounded-2xl border border-hairline bg-elevated p-5 shadow-sm transition-all',
        'hover:border-accent-cyan/40 hover:shadow-md hover:-translate-y-0.5',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan',
      )}
    >
      <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-cyan-soft text-accent-cyan">
        <Icon className="size-5" strokeWidth={2} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <div className="text-14 font-semibold text-fg">{item.label}</div>
          <ChevronRight
            className="size-4 shrink-0 text-fg-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-accent-cyan"
            aria-hidden
          />
        </div>
        <p className="mt-1 text-12p5 leading-relaxed text-fg-muted">{item.description}</p>
      </div>
    </Link>
  );
}

function NoAccess() {
  return (
    <div className="rounded-2xl border border-hairline bg-elevated px-6 py-12 text-center">
      <ClipboardList className="mx-auto size-8 text-fg-subtle" strokeWidth={1.75} />
      <div className="mt-3 text-14 font-medium text-fg">No reports available</div>
      <div className="mx-auto mt-1 max-w-md text-12p5 text-fg-subtle">
        Your role doesn’t include access to any of the reports. Ask an
        administrator to grant a report permission if you need one.
      </div>
    </div>
  );
}

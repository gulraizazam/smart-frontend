import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  Briefcase,
  ChevronRight,
  ClipboardList,
  LayoutDashboard,
  Users,
  Building2,
  UserPlus,
  Award,
  CalendarCheck,
  Wallet,
  FileCheck,
  type LucideIcon,
} from 'lucide-react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { usePermissions } from '@/lib/permissions';
import { cn } from '@/lib/cn';

/**
 * HR Hub — collapses the 8 HR sidebar items into one landing page with
 * two tabs (People + Leaves). Individual routes at /hr/* stay wired in
 * main.tsx for bookmarks; the sidebar just points here now.
 *
 * Each card is permission-gated to mirror the leaf's gate — users only
 * see the sections they can open. A tab with zero visible cards
 * disappears; if every card is gated out, the hub shows an empty state
 * and the sidebar link disappears too (the hub leaf carries an OR of
 * every HR gate, matching pre-hub prune behaviour).
 */

type HrCard = {
  label: string;
  to: string;
  description: string;
  icon: LucideIcon;
  permission: string | string[];
};

type Section = { key: 'people' | 'leaves'; label: string; items: HrCard[] };

const SECTIONS: Section[] = [
  {
    key: 'people',
    label: 'People',
    items: [
      {
        label: 'HR Dashboard',
        to: '/hr/dashboard',
        description: 'Headcount, arrivals, celebrations and leave load at a glance',
        icon: LayoutDashboard,
        permission: 'hr_dashboard_view',
      },
      {
        label: 'Employees',
        to: '/hr/employees',
        description: 'Roster: personal details, contracts, salary and documents',
        icon: Users,
        permission: 'hr_employees_view',
      },
      {
        label: 'Departments',
        to: '/hr/departments',
        description: 'Departments and their reporting structure',
        icon: Building2,
        permission: 'hr_departments_view',
      },
      {
        label: 'Designations',
        to: '/hr/designations',
        description: 'Job titles and grade levels',
        icon: Award,
        permission: 'hr_designations_view',
      },
      {
        label: 'Recruitment',
        to: '/hr/recruitment',
        description: 'Open positions, applicants and hiring pipeline',
        icon: UserPlus,
        permission: 'hr_recruitment_view',
      },
    ],
  },
  {
    key: 'leaves',
    label: 'Leaves',
    items: [
      {
        label: 'Leave Applications',
        to: '/hr/leave-applications',
        description: 'Pending, approved and rejected applications across staff',
        icon: FileCheck,
        permission: 'hr_leave_view',
      },
      {
        label: 'Leave Balances',
        to: '/hr/leave-balances',
        description: 'Available leave per employee by type',
        icon: Wallet,
        permission: 'hr_leave_view',
      },
      {
        label: 'Leave Types',
        to: '/hr/leave-types',
        description: 'Leave categories, annual entitlements and rules',
        icon: CalendarCheck,
        permission: 'hr_leave_view',
      },
    ],
  },
];

export default function HrHubPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { has } = usePermissions();

  const visible = useMemo(() => {
    const allow = (p: HrCard['permission']) =>
      Array.isArray(p) ? p.some((g) => has(g)) : has(p);
    return SECTIONS.map((s) => ({ ...s, items: s.items.filter((i) => allow(i.permission)) }));
  }, [has]);

  const availableSections = visible.filter((s) => s.items.length > 0);
  const requested = searchParams.get('tab');
  const activeTab =
    requested && availableSections.some((s) => s.key === requested)
      ? requested
      : availableSections[0]?.key ?? 'people';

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
          <h1 className="text-22 font-semibold tracking-tight text-fg">HR</h1>
          <p className="mt-1 text-13 text-fg-subtle">
            {totalCount > 0
              ? `${totalCount} area${totalCount === 1 ? '' : 's'} available`
              : 'You don’t have access to any HR areas yet'}
          </p>
        </div>
        <div className="flex size-11 items-center justify-center rounded-xl bg-accent-cyan-soft text-accent-cyan">
          <Briefcase className="size-5" strokeWidth={2} />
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
                  <HrTile key={item.to} item={item} />
                ))}
              </div>
            </TabsContent>
          ))}
        </Tabs>
      )}
    </div>
  );
}

function HrTile({ item }: { item: HrCard }) {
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
      <div className="mt-3 text-14 font-medium text-fg">No HR access</div>
      <div className="mx-auto mt-1 max-w-md text-12p5 text-fg-subtle">
        Your role doesn’t include HR permissions. Ask an administrator to
        grant an HR permission if you need one.
      </div>
    </div>
  );
}

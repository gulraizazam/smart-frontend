import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  Settings,
  ChevronRight,
  ClipboardList,
  UserCog,
  MessageSquare,
  Star,
  CalendarCheck,
  CalendarX,
  Timer,
  MapPin,
  Building2,
  Tag,
  ListChecks,
  Cpu,
  Package,
  FileText,
  Users,
  Target,
  type LucideIcon,
} from 'lucide-react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { usePermissions } from '@/lib/permissions';
import { cn } from '@/lib/cn';

/**
 * Settings Hub — collapses 19 settings items (previously spread across 5
 * separate sidebar sections) into one landing page at /settings with 5
 * tabs matching the old section names.
 *
 * Global Settings moved to /settings/general so /settings could host the
 * hub. Every other individual /settings/* route stays wired in main.tsx
 * for deep links and bookmarks.
 *
 * Each card is permission-gated to the same slug the leaf enforced.
 * `implemented: false` cards (Google Reviews, Custom Forms, Custom Form
 * Feedbacks) render with a "Soon" pill and no click affordance.
 */

type SettingsCard = {
  label: string;
  to: string;
  description: string;
  icon: LucideIcon;
  permission: string | string[];
  implemented?: boolean;
};

type Section = {
  key: 'general' | 'scheduling' | 'locations' | 'taxonomies' | 'forms';
  label: string;
  items: SettingsCard[];
};

const SECTIONS: Section[] = [
  {
    key: 'general',
    label: 'General',
    items: [
      {
        label: 'Global Settings',
        to: '/settings/general',
        description: 'App-wide preferences: currency, timezone, feature flags',
        icon: Settings,
        permission: 'settings_manage',
      },
      {
        label: 'Operator Settings',
        to: '/settings/operators',
        description: 'Per-user front-desk defaults and quick-action layout',
        icon: UserCog,
        permission: 'user_operator_settings_manage',
      },
      {
        label: 'SMS Templates',
        to: '/settings/sms',
        description: 'Outgoing SMS text templates and variables',
        icon: MessageSquare,
        permission: 'sms_templates_manage',
      },
      {
        label: 'Google Reviews',
        to: '/settings/google-reviews',
        description: 'Post-visit review prompts and thresholds',
        icon: Star,
        permission: 'settings_manage',
        implemented: false,
      },
    ],
  },
  {
    key: 'scheduling',
    label: 'Scheduling',
    items: [
      {
        label: 'Working Days',
        to: '/business-working-days',
        description: 'Weekly open days, per-centre overrides',
        icon: CalendarCheck,
        permission: ['business_working_days.list.view', 'business_working_days.edit'],
      },
      {
        label: 'Closed Periods',
        to: '/business-closures',
        description: 'Holidays and scheduled clinic closures',
        icon: CalendarX,
        permission: 'business_closures.list.view',
      },
      {
        label: 'Scheduling Shifts',
        to: '/scheduling-shifts',
        description: 'Doctor and staff shift rotations',
        icon: Timer,
        permission: 'scheduling_shifts.list.view',
      },
    ],
  },
  {
    key: 'locations',
    label: 'Locations',
    items: [
      {
        label: 'Regions',
        to: '/settings/regions',
        description: 'Top-level geographic regions',
        icon: MapPin,
        permission: 'regions_manage',
      },
      {
        label: 'Cities',
        to: '/settings/cities',
        description: 'Cities under each region',
        icon: MapPin,
        permission: 'cities_manage',
      },
      {
        label: 'Towns',
        to: '/settings/towns',
        description: 'Towns under each city',
        icon: MapPin,
        permission: 'towns_manage',
      },
      {
        label: 'Centres',
        to: '/settings/centres',
        description: 'Clinic branches, contact details and address',
        icon: Building2,
        permission: 'locations_manage',
      },
      {
        label: 'Centre Targets',
        to: '/centre-targets',
        description: 'Monthly revenue and treatment targets per centre',
        icon: Target,
        permission: 'centre_targets_manage',
      },
    ],
  },
  {
    key: 'taxonomies',
    label: 'Taxonomies',
    items: [
      {
        label: 'Lead Sources',
        to: '/settings/lead-sources',
        description: 'How a lead came in: Facebook, walk-in, referral, …',
        icon: Tag,
        permission: 'lead_sources_manage',
      },
      {
        label: 'Lead Statuses',
        to: '/settings/lead-statuses',
        description: 'Stages a lead moves through',
        icon: ListChecks,
        permission: 'lead_statuses_manage',
      },
      {
        label: 'Lead Departments',
        to: '/settings/lead-departments',
        description: 'Which team owns which type of lead',
        icon: Tag,
        permission: 'leads.departments.manage',
      },
      {
        label: 'Appointment Statuses',
        to: '/settings/appointment-statuses',
        description: 'Confirmed / waiting / no-show / done, per centre',
        icon: ListChecks,
        permission: 'appointment_statuses_manage',
      },
      {
        label: 'Machine Type',
        to: '/settings/machine-types',
        description: 'Equipment categories used in treatments',
        icon: Cpu,
        permission: 'machineType_manage',
      },
      {
        label: 'Resource',
        to: '/settings/resources',
        description: 'Rooms, machines and other bookable resources',
        icon: Package,
        permission: 'resources_manage',
      },
      {
        label: 'User Types',
        to: '/user-types',
        description: 'Employee-type classifications (Doctor, Nurse, FDM, …)',
        icon: Users,
        permission: 'user_types_manage',
      },
    ],
  },
  {
    key: 'forms',
    label: 'Forms',
    items: [
      {
        label: 'Custom Forms',
        to: '/settings/custom-forms',
        description: 'Custom intake, feedback and consent forms',
        icon: FileText,
        permission: 'custom_forms_manage',
        implemented: false,
      },
      {
        label: 'Custom Form Feedbacks',
        to: '/settings/form-feedbacks',
        description: 'Responses submitted through custom forms',
        icon: FileText,
        permission: 'custom_forms_manage',
        implemented: false,
      },
    ],
  },
];

export default function SettingsHubPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { has } = usePermissions();

  const visible = useMemo(() => {
    const allow = (p: SettingsCard['permission']) =>
      Array.isArray(p) ? p.some((g) => has(g)) : has(p);
    return SECTIONS.map((s) => ({ ...s, items: s.items.filter((i) => allow(i.permission)) }));
  }, [has]);

  const availableSections = visible.filter((s) => s.items.length > 0);
  const requested = searchParams.get('tab');
  const activeTab =
    requested && availableSections.some((s) => s.key === requested)
      ? requested
      : availableSections[0]?.key ?? 'general';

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
          <h1 className="text-22 font-semibold tracking-tight text-fg">Settings</h1>
          <p className="mt-1 text-13 text-fg-subtle">
            {totalCount > 0
              ? `${totalCount} area${totalCount === 1 ? '' : 's'} available`
              : 'You don’t have access to any Settings areas yet'}
          </p>
        </div>
        <div className="flex size-11 items-center justify-center rounded-xl bg-accent-cyan-soft text-accent-cyan">
          <Settings className="size-5" strokeWidth={2} />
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
                  <SettingsTile key={item.to} item={item} />
                ))}
              </div>
            </TabsContent>
          ))}
        </Tabs>
      )}
    </div>
  );
}

function SettingsTile({ item }: { item: SettingsCard }) {
  const Icon = item.icon;
  const soon = item.implemented === false;
  const commonClass = cn(
    'group relative flex items-start gap-4 rounded-2xl border border-hairline bg-elevated p-5 shadow-sm transition-all',
    !soon && 'hover:border-accent-cyan/40 hover:shadow-md hover:-translate-y-0.5',
    !soon && 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan',
    soon && 'opacity-70',
  );
  const inner = (
    <>
      <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-cyan-soft text-accent-cyan">
        <Icon className="size-5" strokeWidth={2} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="text-14 font-semibold text-fg">{item.label}</div>
            {soon && (
              <span className="rounded-full bg-accent-cyan/15 px-2 py-0.5 text-10 font-semibold uppercase tracking-wide text-accent-cyan">
                Soon
              </span>
            )}
          </div>
          {!soon && (
            <ChevronRight
              className="size-4 shrink-0 text-fg-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-accent-cyan"
              aria-hidden
            />
          )}
        </div>
        <p className="mt-1 text-12p5 leading-relaxed text-fg-muted">{item.description}</p>
      </div>
    </>
  );

  if (soon) {
    return (
      <div className={commonClass} title="Coming soon" aria-disabled>
        {inner}
      </div>
    );
  }
  return (
    <Link to={item.to} className={commonClass}>
      {inner}
    </Link>
  );
}

function NoAccess() {
  return (
    <div className="rounded-2xl border border-hairline bg-elevated px-6 py-12 text-center">
      <ClipboardList className="mx-auto size-8 text-fg-subtle" strokeWidth={1.75} />
      <div className="mt-3 text-14 font-medium text-fg">No Settings access</div>
      <div className="mx-auto mt-1 max-w-md text-12p5 text-fg-subtle">
        Your role doesn’t include Settings permissions. Ask an administrator
        to grant a Settings permission if you need one.
      </div>
    </div>
  );
}

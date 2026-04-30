import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Cake, Download, Trophy, Users } from 'lucide-react';
import { ApiError } from '@/lib/api';
import {
  type CelebrationDayEvent,
  type CelebrationEmployee,
  type CelebrationsResponse,
  type CelebrationsTab,
  downloadCelebrationsExport,
  fetchCelebrations,
} from '@/lib/reports/celebrations-api';
import { cn } from '@/lib/cn';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorBox } from '@/components/ui/error-box';
import { Skeleton } from '@/components/ui/skeleton';

const PERMISSION_GATE = 'hr_employees_view';
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * Tailwind class palettes per tab. Tailwind needs literal strings (no
 * dynamic interpolation) to keep classes in the JIT output, so we keep
 * the two themes spelled out rather than building names at runtime.
 *
 * Birthdays: violet (celebratory). Anniversaries: blue (professional).
 */
const THEME = {
  birthdays: {
    accent: 'text-violet-600',
    bgSoft: 'bg-violet-50',
    bgSofter: 'bg-violet-50/60',
    border: 'border-violet-300',
    chip: 'bg-violet-100 text-violet-700',
    ring: 'ring-violet-200',
    todayBg: 'bg-violet-500',
    gradient: 'bg-gradient-to-br from-violet-600 to-purple-700',
    monthBg: 'bg-violet-600',
    activeTab: 'bg-white text-fg shadow-xs',
    icon: Cake,
  },
  anniversaries: {
    accent: 'text-blue-600',
    bgSoft: 'bg-blue-50',
    bgSofter: 'bg-blue-50/60',
    border: 'border-blue-300',
    chip: 'bg-blue-100 text-blue-700',
    ring: 'ring-blue-200',
    todayBg: 'bg-blue-500',
    gradient: 'bg-gradient-to-br from-blue-600 to-indigo-700',
    monthBg: 'bg-blue-600',
    activeTab: 'bg-white text-fg shadow-xs',
    icon: Trophy,
  },
} as const;

export default function CelebrationsReportPage() {
  const { has } = usePermissions();
  const canView = has(PERMISSION_GATE);

  const [tab, setTab] = useState<CelebrationsTab>('birthdays');
  const [month, setMonth] = useState<number>(new Date().getMonth() + 1);
  const [departmentId, setDepartmentId] = useState<number | null>(null);

  const query = useQuery({
    queryKey: ['reports', 'celebrations', tab, month, departmentId] as const,
    queryFn: ({ signal }) =>
      fetchCelebrations({ tab, month, department_id: departmentId }, signal),
    enabled: canView,
    placeholderData: keepPreviousData,
  });

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Celebrations</h1>
          <p className="mt-2 text-[13px] text-fg-muted">
            You don't have permission to view this report.
          </p>
        </Card>
      </div>
    );
  }

  const data = query.data;
  const theme = THEME[tab];

  const handleExport = (scope: 'month' | 'all') => {
    downloadCelebrationsExport(tab, scope, month, departmentId).catch((e) =>
      toast.error((e as ApiError).message || 'Could not export CSV'),
    );
  };

  return (
    <div className="mx-auto max-w-[1500px] space-y-4 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Celebrations</h1>
        <p className="text-[12.5px] text-fg-subtle">
          Birthdays and work anniversaries for the team this month.
        </p>
      </div>

      {/* Tabs + Exports */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex gap-1 rounded-xl bg-surface p-1 ring-1 ring-inset ring-hairline">
          <TabButton
            active={tab === 'birthdays'}
            onClick={() => setTab('birthdays')}
            icon={Cake}
            label="Birthdays"
            activeClass={theme.activeTab}
            activeIconClass={tab === 'birthdays' ? THEME.birthdays.accent : ''}
          />
          <TabButton
            active={tab === 'anniversaries'}
            onClick={() => setTab('anniversaries')}
            icon={Trophy}
            label="Anniversaries"
            activeClass={theme.activeTab}
            activeIconClass={tab === 'anniversaries' ? THEME.anniversaries.accent : ''}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => handleExport('month')}
            disabled={!data}
          >
            <Download className="size-3.5" />
            Export {data?.months.find((m) => m.value === month)?.label ?? '…'}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => handleExport('all')}
            disabled={!data}
          >
            <Download className="size-3.5" /> Export all
          </Button>
        </div>
      </div>

      {/* Filters */}
      <Card className="px-4 py-3">
        <div className="flex flex-wrap items-end gap-3">
          <FilterSelect
            label="Month"
            value={String(month)}
            onChange={(v) => setMonth(Number(v))}
            options={
              data?.months.map((m) => ({ value: String(m.value), label: m.label })) ??
              defaultMonths()
            }
          />
          <FilterSelect
            label="Department"
            value={departmentId ? String(departmentId) : ''}
            onChange={(v) => setDepartmentId(v ? Number(v) : null)}
            options={[
              { value: '', label: 'All departments' },
              ...(data?.departments.map((d) => ({ value: String(d.id), label: d.name })) ?? []),
            ]}
          />
          {data && (
            <div className="ml-auto inline-flex items-center gap-1.5 text-[12.5px] text-fg-muted">
              <Users className="size-3.5" />
              {data.employees.length}{' '}
              {data.employees.length === 1 ? 'employee' : 'employees'}
            </div>
          )}
        </div>
      </Card>

      {query.error && (
        <ErrorBox>
          Couldn't load celebrations: {(query.error as ApiError).message}
        </ErrorBox>
      )}

      {!data && query.isLoading ? (
        <Card className="space-y-3 px-4 py-6">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-64 w-full" />
        </Card>
      ) : data ? (
        <>
          <CalendarCard tab={tab} data={data} theme={theme} />
          <CardsCard tab={tab} data={data} theme={theme} />
        </>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Calendar card — Sun-Sat grid with event pills per day.
// ---------------------------------------------------------------------------

function CalendarCard({
  tab,
  data,
  theme,
}: {
  tab: CelebrationsTab;
  data: CelebrationsResponse;
  theme: typeof THEME[CelebrationsTab];
}) {
  const monthLabel = data.months.find((m) => m.value === data.month)?.label ?? '';
  const total = data.calendar.leading_blanks + data.calendar.days_in_month;
  const trailing = (7 - (total % 7)) % 7;
  const Icon = theme.icon;

  return (
    <Card className="overflow-hidden">
      <header className="flex items-center gap-2 border-b border-hairline px-4 py-3">
        <Icon className={cn('size-4', theme.accent)} />
        <h2 className="text-[14px] font-semibold text-fg">
          {monthLabel} {data.year}
        </h2>
        <span className="text-[11.5px] text-fg-subtle">
          {Object.keys(data.events_by_day).length}{' '}
          {Object.keys(data.events_by_day).length === 1 ? 'day with events' : 'days with events'}
        </span>
      </header>
      <div className="grid grid-cols-7 border-b border-hairline bg-surface/50">
        {WEEKDAYS.map((wd) => (
          <div
            key={wd}
            className="px-2 py-2 text-center text-[11px] font-semibold uppercase tracking-wider text-fg-subtle"
          >
            {wd}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {Array.from({ length: data.calendar.leading_blanks }).map((_, i) => (
          <div
            key={`lead-${i}`}
            className="min-h-[88px] border-b border-r border-hairline bg-surface/40 last:border-r-0 [&:nth-child(7n)]:border-r-0"
          />
        ))}
        {Array.from({ length: data.calendar.days_in_month }).map((_, i) => {
          const day = i + 1;
          const events = data.events_by_day[String(day)] ?? [];
          const isToday = data.calendar.today === day;
          const hasEvents = events.length > 0;
          return (
            <CalendarCell
              key={day}
              day={day}
              events={events}
              isToday={isToday}
              hasEvents={hasEvents}
              theme={theme}
              tab={tab}
            />
          );
        })}
        {Array.from({ length: trailing }).map((_, i) => (
          <div
            key={`trail-${i}`}
            className="min-h-[88px] border-b border-r border-hairline bg-surface/40 last:border-r-0 [&:nth-child(7n)]:border-r-0"
          />
        ))}
      </div>
    </Card>
  );
}

function CalendarCell({
  day,
  events,
  isToday,
  hasEvents,
  theme,
  tab,
}: {
  day: number;
  events: CelebrationDayEvent[];
  isToday: boolean;
  hasEvents: boolean;
  theme: typeof THEME[CelebrationsTab];
  tab: CelebrationsTab;
}) {
  const scrollToCards = () => {
    if (!hasEvents) return;
    document
      .querySelector(`#celebration-cards-${tab}`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  return (
    <button
      type="button"
      onClick={scrollToCards}
      disabled={!hasEvents}
      className={cn(
        'flex min-h-[88px] flex-col items-stretch gap-1 border-b border-r border-hairline px-2 py-2 text-left transition-colors',
        '[&:nth-child(7n)]:border-r-0',
        isToday && theme.bgSoft,
        hasEvents && !isToday && 'cursor-pointer hover:bg-surface',
        !hasEvents && 'cursor-default',
      )}
    >
      <span
        className={cn(
          'inline-flex size-6 items-center justify-center self-start rounded-full text-[12px] font-semibold',
          isToday ? cn(theme.todayBg, 'text-white') : 'text-fg',
        )}
      >
        {day}
      </span>
      {events.slice(0, 2).map((ev) => (
        <span
          key={ev.id}
          className={cn(
            'truncate rounded-md border px-1.5 py-0.5 text-[10.5px] font-medium',
            theme.border,
            theme.bgSofter,
            theme.accent,
          )}
          title={`${ev.name} — ${ev.sub}`}
        >
          {ev.name}
        </span>
      ))}
      {events.length > 2 && (
        <span className={cn('px-0.5 text-[10.5px] font-medium', theme.accent)}>
          +{events.length - 2} more
        </span>
      )}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Cards grid — one card per employee with date badge.
// ---------------------------------------------------------------------------

function CardsCard({
  tab,
  data,
  theme,
}: {
  tab: CelebrationsTab;
  data: CelebrationsResponse;
  theme: typeof THEME[CelebrationsTab];
}) {
  const Icon = theme.icon;
  const monthLabel = data.months.find((m) => m.value === data.month)?.label ?? '';
  return (
    <Card className="overflow-hidden" id={`celebration-cards-${tab}`}>
      <header className="flex items-center gap-2 border-b border-hairline px-4 py-3">
        <Icon className={cn('size-4', theme.accent)} />
        <h2 className="text-[14px] font-semibold text-fg">
          {tab === 'birthdays' ? 'Birthdays' : 'Anniversaries'} this month
        </h2>
      </header>
      <div className="px-4 py-4">
        {data.employees.length === 0 ? (
          <div className="rounded-xl border border-dashed border-hairline px-4 py-12 text-center">
            <Icon className={cn('mx-auto mb-2 size-8', theme.accent)} />
            <p className="text-[13px] text-fg-muted">
              No {tab === 'birthdays' ? 'birthdays' : 'anniversaries'} in {monthLabel}.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {data.employees.map((emp) => (
              <EmployeeCard key={emp.id} employee={emp} theme={theme} />
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}

function EmployeeCard({
  employee,
  theme,
}: {
  employee: CelebrationEmployee;
  theme: typeof THEME[CelebrationsTab];
}) {
  const initial = (employee.name || '?').trim().slice(0, 1).toUpperCase();
  const isToday = employee.is_event_today;
  const isPast = employee.is_event_past;
  const days = Math.abs(employee.days_away);

  return (
    <div
      className={cn(
        'relative flex items-center gap-3 overflow-hidden rounded-xl border px-4 py-4 transition-shadow hover:shadow-md',
        isToday ? cn(theme.gradient, 'border-transparent text-white') : 'border-hairline bg-elevated',
      )}
    >
      {/* Left ribbon — only on the non-today cards */}
      {!isToday && (
        <span
          className={cn('absolute left-0 top-0 bottom-0 w-1 rounded-l-xl', theme.gradient)}
          aria-hidden
        />
      )}

      {/* Avatar */}
      <div
        className={cn(
          'flex size-12 shrink-0 items-center justify-center rounded-full p-0.5',
          isToday ? 'bg-white/30' : theme.gradient,
        )}
      >
        <div
          className={cn(
            'flex size-full items-center justify-center rounded-full bg-white font-bold text-[16px]',
            theme.accent,
          )}
        >
          {initial}
        </div>
      </div>

      {/* Body */}
      <div className="min-w-0 flex-1">
        <h3
          className={cn(
            'truncate text-[14px] font-semibold leading-tight',
            isToday ? 'text-white' : 'text-fg',
          )}
        >
          {employee.name}
        </h3>
        <p
          className={cn(
            'mt-0.5 truncate text-[12px]',
            isToday ? 'text-white/80' : 'text-fg-subtle',
          )}
        >
          {employee.designation ?? '—'}
          {employee.department ? ` · ${employee.department}` : ''}
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {employee.magnitude_label && (
            <Chip
              tone={isToday ? 'on-today' : 'accent'}
              theme={theme}
              label={employee.magnitude_label}
            />
          )}
          {isToday ? (
            <Chip tone="today" theme={theme} label="🎉 Today" />
          ) : isPast ? (
            <Chip
              tone="past"
              theme={theme}
              label={`${days} ${days === 1 ? 'day' : 'days'} ago`}
            />
          ) : (
            <Chip
              tone={isToday ? 'on-today' : 'plain'}
              theme={theme}
              label={`in ${days} ${days === 1 ? 'day' : 'days'}`}
            />
          )}
        </div>
      </div>

      {/* Date badge */}
      <div
        className={cn(
          'shrink-0 overflow-hidden rounded-lg border text-center leading-none',
          isToday ? 'border-white/30 bg-white/15' : 'border-hairline bg-elevated',
        )}
        style={{ width: 56 }}
        aria-hidden
      >
        <div
          className={cn(
            'py-1 text-[10px] font-bold uppercase tracking-wider text-white',
            isToday ? 'bg-white text-fg' : theme.monthBg,
          )}
        >
          {employee.month_short}
        </div>
        <div
          className={cn(
            'py-1.5 text-[20px] font-bold tabular-nums',
            isToday ? 'text-white' : 'text-fg',
          )}
        >
          {String(employee.day).padStart(2, '0')}
        </div>
      </div>
    </div>
  );
}

function Chip({
  label,
  tone,
  theme,
}: {
  label: string;
  tone: 'accent' | 'plain' | 'past' | 'today' | 'on-today';
  theme: typeof THEME[CelebrationsTab];
}) {
  const palette =
    tone === 'today'
      ? 'bg-white text-fg'
      : tone === 'on-today'
        ? 'bg-white/20 text-white backdrop-blur'
        : tone === 'past'
          ? 'bg-surface text-fg-subtle'
          : tone === 'accent'
            ? theme.chip
            : 'bg-surface text-fg-muted';
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
        palette,
      )}
    >
      {label}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Filter primitives — matches the look used in other report pages.
// ---------------------------------------------------------------------------

function TabButton({
  active,
  onClick,
  icon: Icon,
  label,
  activeClass,
  activeIconClass,
}: {
  active: boolean;
  onClick: () => void;
  icon: typeof Cake;
  label: string;
  activeClass: string;
  activeIconClass: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-[13px] font-semibold transition-colors',
        active ? activeClass : 'text-fg-muted hover:text-fg',
      )}
    >
      <Icon className={cn('size-3.5', active ? activeIconClass : 'text-fg-subtle')} />
      {label}
    </button>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="inline-flex h-8 items-center gap-1 rounded-lg bg-elevated px-2 text-[12.5px] text-fg-muted shadow-xs ring-1 ring-inset ring-hairline">
      <span className="text-[11px] font-medium text-fg-subtle">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="bg-transparent pr-1 text-fg focus:outline-none"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function defaultMonths(): Array<{ value: string; label: string }> {
  return Array.from({ length: 12 }).map((_, i) => {
    const d = new Date(2000, i, 1);
    return { value: String(i + 1), label: d.toLocaleString('default', { month: 'long' }) };
  });
}

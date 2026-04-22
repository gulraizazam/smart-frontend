import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import {
  ArrowRight,
  BadgeCheck,
  CalendarClock,
  CalendarDays,
  Clock,
  Loader2,
  RefreshCcw,
  Sparkles,
  UserPlus2,
  Users,
} from 'lucide-react';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { usePermissions } from '@/lib/permissions';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import type {
  HrDashboardKpis,
  HrDashboardLeavesPaginated,
  HrDashboardPayload,
  HrDashboardRecentHiresResponse,
  HrRecentHire,
} from '@/components/hr/dashboard-types';
import type { LeaveDetail } from '@/components/hr/leave-types';

const UPCOMING_WINDOW_OPTIONS = [7, 14, 30, 60, 90];
const HIRE_WINDOW_OPTIONS = [30, 60, 90, 180, 365];

export default function HrDashboardPage() {
  const qc = useQueryClient();
  const { has } = usePermissions();
  const canView = has('hr_dashboard_view');

  const [upcomingDays, setUpcomingDays] = useState(7);
  const [recentHireDays, setRecentHireDays] = useState(30);

  // Unified payload — the source of truth for the initial render. KPIs come
  // from here too, then refresh via the lightweight /kpis endpoint.
  const dashboard = useQuery({
    queryKey: ['hr-dashboard', 'index'],
    queryFn: () =>
      api.get<HrDashboardPayload>(
        `/api/hr/dashboard?pending_limit=10&upcoming_days=${upcomingDays}&recent_hire_days=${recentHireDays}`,
      ),
    enabled: canView,
    staleTime: 60_000,
  });

  const kpis = useQuery({
    queryKey: ['hr-dashboard', 'kpis'],
    queryFn: () => api.get<HrDashboardKpis>('/api/hr/dashboard/kpis'),
    enabled: canView,
    staleTime: 30_000,
  });

  // Upcoming window is adjustable — refetch against the dedicated endpoint
  // whenever the user changes the horizon.
  const upcoming = useQuery({
    queryKey: ['hr-dashboard', 'upcoming', upcomingDays],
    queryFn: () =>
      api.get<HrDashboardLeavesPaginated>(
        `/api/hr/dashboard/upcoming-leaves?days=${upcomingDays}&per_page=20`,
      ),
    enabled: canView,
  });

  const recentHires = useQuery({
    queryKey: ['hr-dashboard', 'recent-hires', recentHireDays],
    queryFn: () =>
      api.get<HrDashboardRecentHiresResponse>(
        `/api/hr/dashboard/recent-hires?days=${recentHireDays}`,
      ),
    enabled: canView,
  });

  const effectiveKpis = kpis.data ?? dashboard.data?.kpis;
  const pendingList = dashboard.data?.pending_leaves ?? [];
  const upcomingList = upcoming.data?.items ?? dashboard.data?.upcoming_leaves ?? [];
  const hiresList = recentHires.data?.items ?? dashboard.data?.recent_hires ?? [];
  const generatedAt = dashboard.data?.generated_at;

  const anyLoading =
    dashboard.isFetching || kpis.isFetching || upcoming.isFetching || recentHires.isFetching;

  const refreshAll = () => {
    qc.invalidateQueries({ queryKey: ['hr-dashboard'] });
  };

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">HR Dashboard</h1>
          <p className="mt-2 text-[13px] text-fg-muted">
            You don't have permission to view the HR dashboard.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px] space-y-4 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">HR Dashboard</h1>
          <p className="mt-0.5 text-[12.5px] text-fg-muted">
            {generatedAt ? (
              <>Snapshot generated {new Date(generatedAt).toLocaleString()}</>
            ) : (
              <>Live overview of headcount, leaves and hiring</>
            )}
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={refreshAll} disabled={anyLoading}>
          {anyLoading ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <RefreshCcw className="size-3.5" />
          )}
          Refresh
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <KpiCard
          icon={Users}
          tone="brand"
          label="Total employees"
          value={effectiveKpis?.total_employees}
          loading={!effectiveKpis}
        />
        <KpiCard
          icon={Clock}
          tone="warning"
          label="Pending leaves"
          value={effectiveKpis?.pending_leaves}
          loading={!effectiveKpis}
          href="/hr/leave-applications"
        />
        <KpiCard
          icon={BadgeCheck}
          tone="success"
          label="Approved this month"
          value={effectiveKpis?.approved_this_month}
          loading={!effectiveKpis}
        />
        <KpiCard
          icon={Sparkles}
          tone="info"
          label="Open candidates"
          value={effectiveKpis?.open_candidates}
          loading={!effectiveKpis}
        />
        <KpiCard
          icon={CalendarClock}
          tone="danger"
          label="On leave today"
          value={effectiveKpis?.on_leave_today}
          loading={!effectiveKpis}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <PanelCard
          icon={Clock}
          title="Pending leaves"
          subtitle="Awaiting approval"
          action={
            <Link
              to="/hr/leave-applications"
              className="inline-flex items-center gap-1 text-[12px] font-medium text-accent-cyan hover:underline"
            >
              View all <ArrowRight className="size-3" />
            </Link>
          }
        >
          <LeaveList
            items={pendingList}
            loading={dashboard.isLoading}
            emptyLabel="No pending leaves right now."
          />
        </PanelCard>

        <PanelCard
          icon={CalendarDays}
          title="Upcoming leaves"
          subtitle={`Next ${upcomingDays} days`}
          action={
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-fg-subtle">Window</span>
              <Select
                value={String(upcomingDays)}
                onChange={(e) => setUpcomingDays(Number(e.target.value))}
                className="h-7 w-20"
              >
                {UPCOMING_WINDOW_OPTIONS.map((n) => (
                  <option key={n} value={n}>
                    {n}d
                  </option>
                ))}
              </Select>
            </div>
          }
        >
          <LeaveList
            items={upcomingList}
            loading={upcoming.isLoading && !dashboard.data}
            emptyLabel="No approved leaves in this window."
            showDates
          />
        </PanelCard>
      </div>

      <PanelCard
        icon={UserPlus2}
        title="Recent hires"
        subtitle={`Joined in the last ${recentHireDays} days`}
        action={
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] text-fg-subtle">Window</span>
            <Select
              value={String(recentHireDays)}
              onChange={(e) => setRecentHireDays(Number(e.target.value))}
              className="h-7 w-20"
            >
              {HIRE_WINDOW_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  {n}d
                </option>
              ))}
            </Select>
          </div>
        }
      >
        <RecentHiresList
          items={hiresList}
          loading={recentHires.isLoading && !dashboard.data}
        />
      </PanelCard>
    </div>
  );
}

function KpiCard({
  icon: Icon,
  tone,
  label,
  value,
  loading,
  href,
}: {
  icon: typeof Users;
  tone: 'brand' | 'warning' | 'success' | 'info' | 'danger';
  label: string;
  value: number | undefined;
  loading?: boolean;
  href?: string;
}) {
  const toneCls = {
    brand: 'bg-accent-cyan/10 text-accent-cyan',
    warning: 'bg-warning-soft text-warning',
    success: 'bg-success-soft text-success',
    info: 'bg-info-soft text-info',
    danger: 'bg-danger-soft text-danger',
  }[tone];
  const body = (
    <Card className="flex items-center gap-3 px-3 py-3 transition-colors hover:bg-surface/60">
      <div className={cn('flex size-9 items-center justify-center rounded-lg', toneCls)}>
        <Icon className="size-4" />
      </div>
      <div className="min-w-0">
        <div className="text-[11px] font-medium uppercase tracking-wide text-fg-subtle">{label}</div>
        {loading ? (
          <Skeleton className="mt-0.5 h-6 w-16" />
        ) : (
          <div className="text-[20px] font-semibold nums-tabular text-fg">
            {(value ?? 0).toLocaleString()}
          </div>
        )}
      </div>
    </Card>
  );
  return href ? (
    <Link to={href} className="block">
      {body}
    </Link>
  ) : (
    body
  );
}

function PanelCard({
  icon: Icon,
  title,
  subtitle,
  action,
  children,
}: {
  icon: typeof Users;
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-hairline px-4 py-2.5">
        <div className="flex items-center gap-2">
          <div className="flex size-7 items-center justify-center rounded-md bg-surface text-fg-muted">
            <Icon className="size-3.5" />
          </div>
          <div>
            <div className="text-[13px] font-semibold text-fg">{title}</div>
            {subtitle && <div className="text-[11px] text-fg-subtle">{subtitle}</div>}
          </div>
        </div>
        {action}
      </div>
      <div>{children}</div>
    </Card>
  );
}

function LeaveList({
  items,
  loading,
  emptyLabel,
  showDates,
}: {
  items: LeaveDetail[];
  loading?: boolean;
  emptyLabel: string;
  showDates?: boolean;
}) {
  if (loading) {
    return (
      <div className="divide-y divide-hairline/70">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 px-4 py-2.5">
            <Skeleton className="size-8 rounded-full" />
            <div className="flex-1 space-y-1">
              <Skeleton className="h-3.5 w-40" />
              <Skeleton className="h-3 w-28" />
            </div>
            <Skeleton className="h-5 w-16 rounded-full" />
          </div>
        ))}
      </div>
    );
  }
  if (items.length === 0) {
    return (
      <div className="px-4 py-8 text-center text-[12.5px] text-fg-muted">{emptyLabel}</div>
    );
  }
  return (
    <ul className="divide-y divide-hairline/70">
      {items.map((leave) => (
        <LeaveRow key={leave.id} leave={leave} showDates={showDates} />
      ))}
    </ul>
  );
}

function LeaveRow({ leave, showDates }: { leave: LeaveDetail; showDates?: boolean }) {
  const name = leave.employee?.name ?? 'Employee';
  const designation = leave.employee?.designation ?? null;
  const leaveType = leave.leave_type?.name ?? '';
  const dateLabel = useMemo(() => formatDateRange(leave.start_date, leave.end_date), [leave.start_date, leave.end_date]);
  const statusVariant =
    leave.status === 'approved' ? 'success' : leave.status === 'pending' ? 'warning' : 'neutral';
  return (
    <li>
      <Link
        to="/hr/leave-applications"
        className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-surface/50"
      >
        <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent-cyan/10 text-[11px] font-semibold text-accent-cyan">
          {initials(name)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-medium text-fg">{name}</div>
          <div className="truncate text-[11px] text-fg-subtle">
            {leaveType}
            {designation && <> · {designation}</>}
            {showDates && dateLabel && <> · {dateLabel}</>}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="hidden text-[11px] text-fg-subtle nums-tabular sm:inline">
            {leave.total_days} {leave.total_days === 1 ? 'day' : 'days'}
          </span>
          <Badge variant={statusVariant} dot>
            {leave.status_label ?? leave.status}
          </Badge>
        </div>
      </Link>
    </li>
  );
}

function RecentHiresList({ items, loading }: { items: HrRecentHire[]; loading?: boolean }) {
  if (loading) {
    return (
      <div className="grid grid-cols-1 divide-y divide-hairline/70 md:grid-cols-2 md:divide-x md:divide-y-0">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 px-4 py-2.5">
            <Skeleton className="size-9 rounded-full" />
            <div className="flex-1 space-y-1">
              <Skeleton className="h-3.5 w-40" />
              <Skeleton className="h-3 w-28" />
            </div>
          </div>
        ))}
      </div>
    );
  }
  if (items.length === 0) {
    return (
      <div className="px-4 py-8 text-center text-[12.5px] text-fg-muted">
        No one has joined in this window.
      </div>
    );
  }
  return (
    <ul className="grid grid-cols-1 divide-y divide-hairline/70 md:grid-cols-2 md:divide-x md:divide-y-0">
      {items.map((hire) => (
        <li key={hire.id}>
          <Link
            to={`/hr/employees/${hire.id}`}
            className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-surface/50"
          >
            <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-success-soft text-[11px] font-semibold text-success">
              {initials(hire.name)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium text-fg">{hire.name}</div>
              <div className="truncate text-[11px] text-fg-subtle">
                {[hire.designation, hire.department].filter(Boolean).join(' · ') || '—'}
              </div>
            </div>
            <div className="shrink-0 text-[11px] text-fg-subtle">
              {hire.hire_date ? new Date(hire.hire_date).toLocaleDateString() : '—'}
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || '?';
}

function formatDateRange(start?: string | null, end?: string | null): string {
  if (!start) return '';
  const s = new Date(start).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  if (!end) return s;
  const e = new Date(end).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return s === e ? s : `${s} → ${e}`;
}

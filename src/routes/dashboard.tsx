import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { ManagementFiltersProvider } from '@/lib/management-dashboard/filter-context';
import { ManagementTopBar } from '@/components/management-dashboard/top-bar';
import { OverviewSection } from '@/components/management-dashboard/sections/overview';
import { PractitionersSection } from '@/components/management-dashboard/sections/practitioners';
import { MarketingSection } from '@/components/management-dashboard/sections/marketing';
import { FdmSection } from '@/components/management-dashboard/sections/fdm';
import { FdmBranchPicker } from '@/components/management-dashboard/sections/fdm-branch-picker';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { tabHasAccess } from '@/lib/management-dashboard/permissions';
import { fetchFdmBranches, type FdmBranch } from '@/lib/cashflow-api';
import { usePermissions } from '@/lib/permissions';
import { Skeleton } from '@/components/ui/skeleton';

type DashboardSection = 'overview' | 'practitioners' | 'marketing' | 'fdm';

/**
 * Admin dashboard. Tab visibility is permission-driven: a tab trigger
 * only renders when the user has at least one panel permission inside
 * that tab. The section content respects the same gates per-panel via
 * `<Gated>` wrappers, so the user only sees the panels (and tabs) they
 * have rights to. Section state is preserved in `?section` for deep-
 * linking; if the URL points at a tab the user can't access, the page
 * falls back to the first available tab.
 */
export default function DashboardPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { list: permissions, isSuperAdmin } = usePermissions();

  // Compute available tabs once per permission change. Order matters —
  // it determines the fallback when the URL points at a forbidden tab.
  // Super admins bypass per-tab gating to mirror backend Gate::before.
  const availableTabs = useMemo<DashboardSection[]>(() => {
    const out: DashboardSection[] = [];
    const allow = (tab: 'overview' | 'practitioners' | 'marketing' | 'fdm') =>
      isSuperAdmin || tabHasAccess(permissions, tab);
    if (allow('overview')) out.push('overview');
    if (allow('practitioners')) out.push('practitioners');
    if (allow('marketing')) out.push('marketing');
    if (allow('fdm')) out.push('fdm');
    return out;
  }, [permissions, isSuperAdmin]);

  const raw = searchParams.get('section');
  const requested: DashboardSection =
    raw === 'practitioners' || raw === 'marketing' || raw === 'fdm'
      ? raw
      : raw === 'people'
        ? // Back-compat: old URLs used `?section=people`. Keep them working.
          'practitioners'
        : 'overview';
  // If the requested section isn't accessible, fall back to the first
  // tab the user can see. Empty list = no dashboard access at all.
  const section: DashboardSection | null = availableTabs.includes(requested)
    ? requested
    : availableTabs[0] ?? null;

  const setSection = (next: DashboardSection) => {
    setSearchParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        if (next === 'overview') p.delete('section');
        else p.set('section', next);
        return p;
      },
      { replace: true },
    );
  };

  // FDM branch state lives at the page level (not inside FdmSection)
  // so the picker can render in the page top-bar alongside the date
  // filter. Branches are fetched only when the FDM tab is accessible
  // to the user — avoids spurious requests for non-FDM roles.
  //
  // The FDM dashboard is intentionally single-branch only: the panels
  // (cash, target pacing, no-show trend, etc.) are meaningful only
  // when scoped to one front-desk's data. The section is *not*
  // mounted until a branch has been resolved — otherwise every
  // panel would fan out a no-branch ("all centres") query first and
  // refetch as soon as the picker landed on the first branch.
  const fdmBranchesQ = useQuery({
    queryKey: ['cashflow', 'fdm-branches'],
    queryFn: ({ signal }) => fetchFdmBranches(signal),
    enabled: availableTabs.includes('fdm'),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const fdmBranches = fdmBranchesQ.data ?? [];
  const [fdmSelectedBranchId, setFdmSelectedBranchId] = useState<number | null>(null);
  // Derive the effective selection synchronously (no useEffect gap)
  // so the picker and the section both see the same branch on the
  // very first render after the list resolves.
  const effectiveFdmBranchId = fdmSelectedBranchId ?? fdmBranches[0]?.id ?? null;

  // Legacy keybindings — "g o" → Overview, "g p" → Practitioners,
  // "g m" → Marketing, "g f" → FDM. Ignore while typing; ignore
  // destinations the user can't access.
  const lastKey = useRef<{ key: string; at: number } | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase() ?? '';
      if (['input', 'textarea', 'select'].includes(tag)) return;
      const now = Date.now();
      if (lastKey.current?.key === 'g' && now - lastKey.current.at < 1500) {
        const map: Record<string, DashboardSection> = { o: 'overview', p: 'practitioners', m: 'marketing', f: 'fdm' };
        const next = map[e.key];
        if (next && availableTabs.includes(next)) {
          e.preventDefault();
          setSection(next);
          lastKey.current = null;
          return;
        }
      }
      if (e.key === 'g') {
        lastKey.current = { key: 'g', at: now };
        return;
      }
      lastKey.current = null;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [availableTabs]);

  return (
    <ManagementFiltersProvider>
      <div className="mx-auto max-w-[1500px] space-y-4 px-4 py-4 sm:px-6 lg:px-8">
        <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {/* Tab switcher only when the user can reach MORE THAN ONE tab —
              with a single accessible tab there's nothing to switch to, so
              the bar is hidden and that tab's content renders on its own. */}
          {section && availableTabs.length > 1 && (
            <Tabs value={section} onValueChange={(v) => setSection(v as DashboardSection)}>
              <TabsList>
                {availableTabs.includes('overview') && (
                  <TabsTrigger value="overview">Overview</TabsTrigger>
                )}
                {availableTabs.includes('practitioners') && (
                  <TabsTrigger value="practitioners">Practitioners</TabsTrigger>
                )}
                {availableTabs.includes('marketing') && (
                  <TabsTrigger value="marketing">Marketing</TabsTrigger>
                )}
                {availableTabs.includes('fdm') && (
                  <TabsTrigger value="fdm">FDM</TabsTrigger>
                )}
              </TabsList>
            </Tabs>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-3">
            {section === 'fdm' && (
              <FdmBranchPicker
                branches={fdmBranches}
                selectedBranchId={effectiveFdmBranchId}
                onChange={setFdmSelectedBranchId}
                loading={fdmBranchesQ.isLoading}
              />
            )}
            <ManagementTopBar />
          </div>
        </header>

        {section === null ? (
          <NoDashboardAccess />
        ) : (
          <>
            {section === 'overview' && <OverviewSection />}
            {section === 'marketing' && <MarketingSection />}
            {section === 'practitioners' && <PractitionersSection />}
            {section === 'fdm' &&
              (fdmBranchesQ.isLoading || effectiveFdmBranchId == null ? (
                <FdmBootstrapState
                  loading={fdmBranchesQ.isLoading}
                  branches={fdmBranches}
                />
              ) : (
                <FdmSection
                  branches={fdmBranches}
                  selectedBranchId={effectiveFdmBranchId}
                />
              ))}
          </>
        )}
      </div>
    </ManagementFiltersProvider>
  );
}

function NoDashboardAccess() {
  return (
    <div className="rounded-xl border border-hairline bg-surface px-6 py-12 text-center">
      <div className="mx-auto max-w-md text-13p5 text-fg-subtle">
        You don't have permission to view any dashboard sections. Ask an
        administrator to grant access on your role.
      </div>
    </div>
  );
}

/**
 * Placeholder shown while the FDM branch list is in flight (or when the
 * user has no branches assigned). Holding off on the FdmSection mount
 * keeps every panel from firing a no-branch ("all centres") request
 * that would refetch as soon as the picker resolves to the first
 * branch — which is what the user saw flash on the retention panel.
 */
function FdmBootstrapState({
  loading,
  branches,
}: {
  loading: boolean;
  branches: FdmBranch[];
}) {
  if (!loading && branches.length === 0) {
    return (
      <div className="rounded-xl border border-hairline bg-surface px-6 py-8 text-center">
        <div className="mx-auto max-w-md text-13 text-fg-subtle">
          No branches assigned. Ask an administrator to attach you to one.
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Skeleton className="h-44 rounded-xl" />
        <Skeleton className="h-44 rounded-xl" />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Skeleton className="h-32 rounded-xl" />
        <Skeleton className="h-32 rounded-xl" />
        <Skeleton className="h-32 rounded-xl" />
        <Skeleton className="h-32 rounded-xl" />
      </div>
    </div>
  );
}

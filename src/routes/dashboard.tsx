import { useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { ManagementFiltersProvider } from '@/lib/management-dashboard/filter-context';
import { ManagementTopBar } from '@/components/management-dashboard/top-bar';
import { OverviewSection } from '@/components/management-dashboard/sections/overview';
import { PractitionersSection } from '@/components/management-dashboard/sections/practitioners';
import { MarketingSection } from '@/components/management-dashboard/sections/marketing';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { tabHasAccess } from '@/lib/management-dashboard/permissions';
import { usePermissions } from '@/lib/permissions';

type DashboardSection = 'overview' | 'practitioners' | 'marketing';

/**
 * Admin dashboard. Tab visibility is permission-driven: a tab trigger
 * only renders when the user has at least one panel permission inside
 * that tab. The section content respects the same gates per-panel via
 * `<Gated>` wrappers, so the user only sees the panels (and tabs) they
 * have rights to. Section state is preserved in `?section` for deep-
 * linking; if the URL points at a tab the user can't access, the page
 * falls back to the first available tab.
 *
 * The FDM tab was retired 2026-08-10 (product ask). The multi-branch
 * scope it provided moved into the shared top-bar CentresPill so the
 * remaining tabs can each be scoped to one or more centres.
 */
export default function DashboardPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { list: permissions, isSuperAdmin } = usePermissions();

  // Compute available tabs once per permission change. Order matters —
  // it determines the fallback when the URL points at a forbidden tab.
  // Super admins bypass per-tab gating to mirror backend Gate::before.
  const availableTabs = useMemo<DashboardSection[]>(() => {
    const out: DashboardSection[] = [];
    const allow = (tab: 'overview' | 'practitioners' | 'marketing') =>
      isSuperAdmin || tabHasAccess(permissions, tab);
    if (allow('overview')) out.push('overview');
    if (allow('practitioners')) out.push('practitioners');
    if (allow('marketing')) out.push('marketing');
    return out;
  }, [permissions, isSuperAdmin]);

  const raw = searchParams.get('section');
  const requested: DashboardSection =
    raw === 'practitioners' || raw === 'marketing'
      ? raw
      : raw === 'people'
        ? // Back-compat: old URLs used `?section=people`. Keep them working.
          'practitioners'
        : raw === 'fdm'
          ? // The FDM tab was retired 2026-08-10; land old ?section=fdm
            // URLs on Overview instead of a 404-like empty state.
            'overview'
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

  // Legacy keybindings — "g o" → Overview, "g p" → Practitioners,
  // "g m" → Marketing. Ignore while typing; ignore destinations the user
  // can't access. (FDM shortcut "g f" retired with the tab.)
  const lastKey = useRef<{ key: string; at: number } | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase() ?? '';
      if (['input', 'textarea', 'select'].includes(tag)) return;
      const now = Date.now();
      if (lastKey.current?.key === 'g' && now - lastKey.current.at < 1500) {
        const map: Record<string, DashboardSection> = { o: 'overview', p: 'practitioners', m: 'marketing' };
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
              </TabsList>
            </Tabs>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-3">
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

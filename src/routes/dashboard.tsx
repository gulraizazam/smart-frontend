import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { ManagementFiltersProvider } from '@/lib/management-dashboard/filter-context';
import { ManagementTopBar } from '@/components/management-dashboard/top-bar';
import { OverviewSection } from '@/components/management-dashboard/sections/overview';
import { PractitionersSection } from '@/components/management-dashboard/sections/practitioners';
import { MarketingSection } from '@/components/management-dashboard/sections/marketing';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

type DashboardSection = 'overview' | 'people' | 'marketing';

/**
 * Admin dashboard — ports the legacy /admin/management-dashboard/* view,
 * which is two sections (Overview and Practitioners) sharing a single
 * top-bar with date range + branch filters. The section switch is kept in
 * a ?section URL param so deep links and back/forward still land on the
 * right view, but stays on `/` per the product ask.
 */
export default function DashboardPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const raw = searchParams.get('section');
  const section: DashboardSection =
    raw === 'people' || raw === 'marketing' ? raw : 'overview';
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

  // Legacy keybindings.js — "g o" → Overview, "g p" → Practitioners,
  // "g m" → Marketing. Ignore while typing in an input.
  const lastKey = useRef<{ key: string; at: number } | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase() ?? '';
      if (['input', 'textarea', 'select'].includes(tag)) return;
      const now = Date.now();
      if (lastKey.current?.key === 'g' && now - lastKey.current.at < 1500) {
        const map: Record<string, DashboardSection> = { o: 'overview', p: 'people', m: 'marketing' };
        const next = map[e.key];
        if (next) {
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
  }, []);

  return (
    <ManagementFiltersProvider>
      <div className="mx-auto max-w-[1500px] space-y-4 px-4 py-4 sm:px-6 lg:px-8">
        <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-hairline pb-3">
          <Tabs value={section} onValueChange={(v) => setSection(v as DashboardSection)}>
            <TabsList>
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="people">Practitioners</TabsTrigger>
              <TabsTrigger value="marketing">Marketing</TabsTrigger>
            </TabsList>
          </Tabs>
          <div className="ml-auto">
            <ManagementTopBar />
          </div>
        </header>

        {section === 'overview' && <OverviewSection />}
        {section === 'marketing' && <MarketingSection />}
        {section === 'people' && <PractitionersSection />}
      </div>
    </ManagementFiltersProvider>
  );
}

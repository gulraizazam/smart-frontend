import { describe, it, expect } from 'vitest';
import { Stethoscope } from 'lucide-react';
import { NAV, activeGroupForPath, filterNavByPermissions, isSubsection } from './sidebar-data';

/**
 * Sidebar is a flat sectioned tree (2026-08-10 reskin) — every NAV entry is
 * a `type: 'group'`, no top-level links, no nested subsections. Section keys:
 * main / catalog / finance / cashflow / inventory / reports / hr / access /
 * settings.
 *
 * The Reports / HR / Cash Flow / Settings sections were later collapsed
 * to a single hub link each — per-area gating (Scheduling / Locations /
 * Taxonomies / Forms / …) now lives inside the hub pages, not the sidebar.
 * See `routes/reports-hub.tsx`, `hr-hub.tsx`, `cashflow-hub.tsx`,
 * `settings-hub.tsx`.
 */

/** Flatten every leaf in NAV so per-leaf assertions don't care about nesting. */
function allLeaves(): Array<{ to?: string; label: string; implemented?: boolean; permission?: string | string[] }> {
  const leaves: Array<{ to?: string; label: string; implemented?: boolean; permission?: string | string[] }> = [];
  for (const n of NAV) {
    if (n.type === 'link') { leaves.push(n); continue; }
    for (const item of n.group.items) {
      if (isSubsection(item)) leaves.push(...item.items);
      else leaves.push(item);
    }
  }
  return leaves;
}

/** Get the leaf labels inside a given group key (flat, ignoring any subsections). */
function labelsIn(key: string): string[] {
  const g = NAV.find((n) => n.type === 'group' && n.group.key === key);
  if (!g || g.type !== 'group') return [];
  return g.group.items.flatMap((i) => (isSubsection(i) ? i.items.map((l) => l.label) : [i.label]));
}

describe('sidebar IA — flat sectioned tree', () => {
  it('every NAV entry is a group; no top-level links or nested subsections', () => {
    const nonGroups = NAV.filter((n) => n.type !== 'group');
    expect(nonGroups).toEqual([]);
    for (const item of NAV) {
      if (item.type === 'group') {
        for (const sub of item.group.items) {
          expect(isSubsection(sub)).toBe(false);
        }
      }
    }
  });

  it('Dashboard is the first leaf in the Main section', () => {
    const main = labelsIn('main');
    expect(main[0]).toBe('Dashboard');
  });

  it('WhatsApp is hidden from the sidebar', () => {
    expect(allLeaves().find((l) => l.to === '/whatsapp')).toBeUndefined();
  });

  it('Cash Flow section is a single Hub link pointing at /cashflow', () => {
    // 2026-08-10 hub reorg: the 5 Cash Flow leaves collapsed into one
    // /cashflow hub page. The old cashflow-index redirector was removed
    // together with its firstAllowedCashflowChild helper.
    expect(labelsIn('cashflow')).toEqual(['Cash Flow Hub']);
    const hubLeaf = allLeaves().find((l) => l.to === '/cashflow');
    expect(hubLeaf).toBeTruthy();
    expect(hubLeaf?.label).toBe('Cash Flow Hub');
  });

  it('Leads is implemented and lives in Main', () => {
    const leads = allLeaves().find((l) => l.to === '/leads');
    expect(leads).toBeTruthy();
    expect(leads?.implemented).toBe(true);
    expect(labelsIn('main')).toContain('Leads');
  });

  it('Plans lives in Main (patient purchase — not a catalog definition)', () => {
    expect(labelsIn('main')).toContain('Plans');
    expect(labelsIn('catalog')).not.toContain('Plans');
  });
});

describe('activeGroupForPath', () => {
  it('returns the owning section key for a leaf path (hub links only for reports/hr/cashflow/settings)', () => {
    expect(activeGroupForPath('/leads')).toBe('main');
    expect(activeGroupForPath('/plans')).toBe('main');
    // Reports / HR / Cash Flow / Settings sections point at their hubs;
    // individual leaf routes only appear in the sidebar via the hub link,
    // so their `activeGroupForPath` result is '' unless we hit the hub path.
    expect(activeGroupForPath('/reports')).toBe('reports');
    expect(activeGroupForPath('/hr')).toBe('hr');
    expect(activeGroupForPath('/cashflow')).toBe('cashflow');
    expect(activeGroupForPath('/settings')).toBe('settings');
    expect(activeGroupForPath('/settings/general')).toBe('settings');
    expect(activeGroupForPath('/settings/regions')).toBe('settings');
    expect(activeGroupForPath('/users')).toBe('access');
    expect(activeGroupForPath('/doctors')).toBe('access');
  });

  it('returns "main" for the dashboard root and empty for unknown paths', () => {
    expect(activeGroupForPath('/')).toBe('main');
    expect(activeGroupForPath('/totally-fake-path')).toBe('');
  });

  it('matches subpaths of a leaf (e.g. /leads/123)', () => {
    expect(activeGroupForPath('/leads/123')).toBe('main');
  });
});

describe('isSubsection type guard', () => {
  it('discriminates a leaf vs a subsection', () => {
    expect(isSubsection({ label: 'X', to: '/x' })).toBe(false);
    expect(isSubsection({ type: 'subsection', label: 'HR', items: [] })).toBe(true);
  });
});

describe('filterNavByPermissions', () => {
  /**
   * 2026-08-10 hub reorg: Settings sections (General / Scheduling /
   * Locations / Taxonomies / Forms) collapsed to one /settings Hub link.
   * Per-area gating now lives in routes/settings-hub.tsx — the sidebar
   * just shows/hides the Settings section based on ANY settings gate.
   */
  it('Settings section stays visible when the user has ANY settings gate (e.g. settings_manage or scheduling_shifts.list.view)', () => {
    for (const gate of ['settings_manage', 'scheduling_shifts.list.view', 'regions_manage']) {
      const filtered = filterNavByPermissions(NAV, (g) => g === gate);
      const settings = filtered.find((n) => n.type === 'group' && n.group.key === 'settings');
      expect(settings, `gate ${gate}`).toBeTruthy();
      if (settings?.type === 'group') {
        const labels = settings.group.items.map((i) => !isSubsection(i) && i.label);
        expect(labels, `gate ${gate}`).toEqual(['Settings Hub']);
      }
    }
  });

  it('homes Plans in Main (patient purchase — not a catalog definition)', () => {
    expect(labelsIn('main')).toContain('Plans');
    expect(labelsIn('catalog')).not.toContain('Plans');
    // The old schedule-config leaves (Working Days / Closed Periods /
    // Scheduling Shifts) are no longer in the sidebar at all — they live
    // in the Settings hub's Scheduling tab. Their permission gates are
    // pinned in the hub file, not here.
    for (const leaf of ['Working Days', 'Closed Periods', 'Scheduling Shifts']) {
      expect(labelsIn('main')).not.toContain(leaf);
      expect(labelsIn('settings')).not.toContain(leaf);
    }
  });

  it('prunes a group when every item is gated out', () => {
    const synthetic = [
      {
        type: 'group' as const,
        group: {
          key: 'demo',
          label: 'Demo',
          icon: Stethoscope,
          items: [
            { label: 'A', to: '/a', permission: 'never' },
            { label: 'B', to: '/b', permission: ['never1', 'never2'] },
          ],
        },
      },
    ];
    expect(filterNavByPermissions(synthetic, () => false)).toEqual([]);
  });

  it('Reports section shows the single Hub leaf if the user has ANY report gate (FDM-style)', () => {
    // 2026-08-10 hub reorg: the sidebar no longer lists individual reports —
    // it points at /reports (the hub page), which does the per-report gating
    // itself. So any user with any one report permission sees the Hub leaf.
    const filtered = filterNavByPermissions(NAV, (g) => g === 'conversion_report_manage');
    const reports = filtered.find((n) => n.type === 'group' && n.group.key === 'reports');
    expect(reports).toBeTruthy();
    if (reports?.type === 'group') {
      const labels = reports.group.items.map((i) => !isSubsection(i) && i.label);
      expect(labels).toEqual(['Reports Hub']);
    }
  });

  it('Reports Hub link surfaces on ANY single report gate (doctor_incentive_report / staff_wise_arrival_manage)', () => {
    for (const gate of ['doctor_incentive_report', 'staff_wise_arrival_manage']) {
      const filtered = filterNavByPermissions(NAV, (g) => g === gate);
      const reports = filtered.find((n) => n.type === 'group' && n.group.key === 'reports');
      expect(reports).toBeTruthy();
      if (reports?.type === 'group') {
        const labels = reports.group.items.map((i) => !isSubsection(i) && i.label);
        expect(labels).toEqual(['Reports Hub']);
      }
    }
  });

  it('Reports Hub points at /reports, not any individual report path', () => {
    const reports = NAV.find((n) => n.type === 'group' && n.group.key === 'reports');
    expect(reports?.type === 'group'
      ? reports.group.items.map((i) => !isSubsection(i) && i.to)
      : []).toEqual(['/reports']);
  });

  it('prunes the entire Reports section when the user has no report gates', () => {
    const filtered = filterNavByPermissions(NAV, (g) => g === 'patients.card.view');
    expect(filtered.find((n) => n.type === 'group' && n.group.key === 'reports')).toBeUndefined();
  });

  it('prunes the Settings section when the user has no settings gates', () => {
    const filtered = filterNavByPermissions(NAV, () => false);
    expect(filtered.find((n) => n.type === 'group' && n.group.key === 'settings')).toBeUndefined();
  });

  it('Settings section is a single Hub link pointing at /settings', () => {
    const settings = NAV.find((n) => n.type === 'group' && n.group.key === 'settings');
    expect(settings?.type === 'group'
      ? settings.group.items.map((i) => !isSubsection(i) && i.to)
      : []).toEqual(['/settings']);
  });

  it('hides HR + Access sections for a user with no HR/Access permissions (FDM-style)', () => {
    const filtered = filterNavByPermissions(NAV, () => false);
    expect(filtered.find((n) => n.type === 'group' && n.group.key === 'hr')).toBeUndefined();
    expect(filtered.find((n) => n.type === 'group' && n.group.key === 'access')).toBeUndefined();
  });

  it('HR section shows the HR Hub link when the user has ANY HR gate (e.g. hr_leave_view)', () => {
    // 2026-08-10 hub reorg: HR sidebar collapsed to one /hr Hub link.
    // Per-area gating (Leave Applications etc.) now happens on the hub
    // page itself (routes/hr-hub.tsx); the sidebar just shows/hides the
    // Hub entry based on ANY HR gate.
    const filtered = filterNavByPermissions(NAV, (g) => g === 'hr_leave_view');
    const hr = filtered.find((n) => n.type === 'group' && n.group.key === 'hr');
    expect(hr).toBeTruthy();
    if (hr?.type === 'group') {
      const labels = hr.group.items.map((i) => !isSubsection(i) && i.label);
      expect(labels).toEqual(['HR Hub']);
    }
  });

  it('HR Hub points at /hr, not any individual /hr/* path', () => {
    const hr = NAV.find((n) => n.type === 'group' && n.group.key === 'hr');
    expect(hr?.type === 'group'
      ? hr.group.items.map((i) => !isSubsection(i) && i.to)
      : []).toEqual(['/hr']);
  });

  it('shows HR + Access + Settings + Reports + Cash Flow hub sections when every gate is granted (admin)', () => {
    const filtered = filterNavByPermissions(NAV, () => true);
    const keys = ['hr', 'access', 'settings', 'reports', 'cashflow'];
    for (const k of keys) {
      expect(filtered.find((n) => n.type === 'group' && n.group.key === k), `key ${k}`).toBeTruthy();
    }
  });

  /**
   * 2026-08-10 hub reorg: Cash Flow sidebar collapsed to one /cashflow Hub
   * link. Per-area permission gating (Payments / Cash Movements / Vendors /
   * Front Desk Cash / Cash Flow Settings) now lives in routes/cashflow-hub.tsx
   * — the sidebar just decides whether to show the Hub entry at all, based
   * on an OR of every Cash Flow gate.
   */
  it('shows the Cash Flow Hub link for ANY single Cash Flow gate', () => {
    for (const gate of [
      'cashflow.expense.view',
      'cashflow.transfer.view',
      'cashflow.staff_advance.view',
      'cashflow.vendor.view',
      'cashflow.vendor.manage',
      'cashflow.fdm.view',
      'cashflow.manage',
      'cashflow.settings.manage',
    ]) {
      const filtered = filterNavByPermissions(NAV, (g) => g === gate);
      const cashflow = filtered.find((n) => n.type === 'group' && n.group.key === 'cashflow');
      expect(cashflow, `gate ${gate}`).toBeTruthy();
      if (cashflow?.type === 'group') {
        const labels = cashflow.group.items.map((i) => !isSubsection(i) && i.label);
        expect(labels, `gate ${gate}`).toEqual(['Cash Flow Hub']);
      }
    }
  });

  it('prunes the Cash Flow section when the user has no Cash Flow gates', () => {
    const filtered = filterNavByPermissions(NAV, (g) => g === 'patients.card.view');
    expect(filtered.find((n) => n.type === 'group' && n.group.key === 'cashflow')).toBeUndefined();
  });

  it('Inventory section is HIDDEN 2026-08-10 — no inventory group appears in the sidebar for anyone', () => {
    // The entire Inventory group is commented out of NAV per product ask.
    // /inventory/* routes still work directly (main.tsx unchanged). If you
    // un-hide the section, restore the two prior tests (FDM sees Orders
    // only; stock-keeper sees Brands+Products) — they were pinning subtle
    // permission-OR behavior worth keeping.
    const filtered = filterNavByPermissions(NAV, () => true);
    expect(filtered.find((n) => n.type === 'group' && n.group.key === 'inventory')).toBeUndefined();
  });

  it('uses concise labels; no leaf label collisions across sections', () => {
    const leafLabels = allLeaves().map((l) => l.label);
    expect(leafLabels).toContain('Consultations');
    expect(leafLabels).not.toContain('Consultancies');
    // Closed Periods / Working Days / Scheduling Shifts / FDM View / etc.
    // live inside hub pages now, not the sidebar — they're pinned in the
    // hub route files, not here.
    // Every leaf label in the sidebar must be unique.
    expect(new Set(leafLabels).size).toBe(leafLabels.length);
  });

  it('Catalog HIDDEN items (Memberships / Membership Types / Vouchers / Voucher Types) do not appear in the sidebar', () => {
    // HIDDEN 2026-08-10 per product ask. Routes still wired for direct URLs.
    const filtered = filterNavByPermissions(NAV, () => true);
    const catalog = filtered.find((n) => n.type === 'group' && n.group.key === 'catalog');
    const labels = catalog?.type === 'group'
      ? catalog.group.items.map((i) => !isSubsection(i) && i.label)
      : [];
    for (const hidden of ['Memberships', 'Membership Types', 'Vouchers', 'Voucher Types']) {
      expect(labels, `hidden leaf ${hidden}`).not.toContain(hidden);
    }
    // Sanity: Catalog isn't entirely gone — the surviving leaves are still there.
    for (const kept of ['Services', 'Bundles', 'Packages', 'Discounts', 'Doctor Ratings']) {
      expect(labels, `kept leaf ${kept}`).toContain(kept);
    }
  });
});

/**
 * The per-report permission slugs (originally pinned here as a QA regression
 * after 2026-06-19 QA #16) now live in `src/routes/reports-hub.tsx` because
 * that's where the individual report cards render and enforce their gates.
 * The sidebar only carries the umbrella `/reports` hub link — see the tests
 * above. If a report ever moves back into the sidebar, add its slug-pin back.
 */

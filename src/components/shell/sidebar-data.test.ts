import { describe, it, expect } from 'vitest';
import { Stethoscope } from 'lucide-react';
import { NAV, activeGroupForPath, filterNavByPermissions, isSubsection } from './sidebar-data';

/**
 * Sidebar is a flat sectioned tree (2026-08-10 reskin) — every NAV entry is
 * a `type: 'group'`, no top-level links, no nested subsections. Section keys:
 * main / catalog / finance / cashflow / inventory / reports / hr / access /
 * settings-general / settings-scheduling / settings-locations /
 * settings-taxonomies / settings-forms.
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

  it('Cash Flow section has no "Dashboard" entry pointing at /cashflow', () => {
    expect(labelsIn('cashflow').find((_l, i) => labelsIn('cashflow')[i] === 'Dashboard')).toBeUndefined();
    expect(allLeaves().find((l) => l.to === '/cashflow')).toBeUndefined();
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
  it('returns the owning section key for a leaf path', () => {
    expect(activeGroupForPath('/leads')).toBe('main');
    expect(activeGroupForPath('/plans')).toBe('main');
    expect(activeGroupForPath('/scheduling-shifts')).toBe('settings-scheduling');
    expect(activeGroupForPath('/business-working-days')).toBe('settings-scheduling');
    expect(activeGroupForPath('/cashflow/payments')).toBe('cashflow');
    expect(activeGroupForPath('/hr/employees')).toBe('hr');
    expect(activeGroupForPath('/settings/regions')).toBe('settings-locations');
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
  it('hides Scheduling Shifts when scheduling_shifts.list.view is missing', () => {
    const granted = new Set(['settings_manage']);
    const filtered = filterNavByPermissions(NAV, (g) => granted.has(g));
    // Scheduling section itself must be pruned since its ONLY items are the
    // three gated ones and none of them are granted here.
    const scheduling = filtered.find((n) => n.type === 'group' && n.group.key === 'settings-scheduling');
    expect(scheduling).toBeUndefined();
    // The general Settings section survives — Global Settings uses settings_manage.
    const general = filtered.find((n) => n.type === 'group' && n.group.key === 'settings-general');
    expect(general).toBeTruthy();
    if (general?.type === 'group') {
      expect(general.group.items.map((i) => !isSubsection(i) && i.label)).toContain('Global Settings');
    }
  });

  it('keeps Scheduling Shifts (Scheduling section) when its gate is granted', () => {
    const filtered = filterNavByPermissions(NAV, (g) => g === 'scheduling_shifts.list.view');
    const scheduling = filtered.find((n) => n.type === 'group' && n.group.key === 'settings-scheduling');
    expect(scheduling).toBeTruthy();
    if (scheduling?.type === 'group') {
      const labels = scheduling.group.items.map((i) => !isSubsection(i) && i.label);
      expect(labels).toEqual(['Scheduling Shifts']);
    }
  });

  it('homes Plans in Main and the schedule config in Scheduling', () => {
    expect(labelsIn('main')).toContain('Plans');
    expect(labelsIn('catalog')).not.toContain('Plans');
    for (const moved of ['Working Days', 'Closed Periods', 'Scheduling Shifts']) {
      expect(labelsIn('main')).not.toContain(moved);
      expect(labelsIn('settings-scheduling')).toContain(moved);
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

  it('prunes every settings-* section when the user has no settings gates', () => {
    const filtered = filterNavByPermissions(NAV, () => false);
    const keys = ['settings-general', 'settings-scheduling', 'settings-locations', 'settings-taxonomies', 'settings-forms'];
    for (const k of keys) {
      expect(filtered.find((n) => n.type === 'group' && n.group.key === k)).toBeUndefined();
    }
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

  it('shows the full HR + Access + all settings-* sections when every gate is granted (admin)', () => {
    const filtered = filterNavByPermissions(NAV, () => true);
    const keys = ['hr', 'access', 'settings-general', 'settings-scheduling', 'settings-locations', 'settings-taxonomies', 'settings-forms'];
    for (const k of keys) {
      expect(filtered.find((n) => n.type === 'group' && n.group.key === k)).toBeTruthy();
    }
  });

  it('shows Cash Movements as the only cashflow-movement menu entry (legacy entries retired)', () => {
    const filtered = filterNavByPermissions(NAV, () => true);
    const cashflow = filtered.find((n) => n.type === 'group' && n.group.key === 'cashflow');
    expect(cashflow).toBeTruthy();
    if (cashflow?.type === 'group') {
      const labels = cashflow.group.items.map((i) => !isSubsection(i) && i.label);
      expect(labels).toContain('Cash Movements');
      expect(labels).not.toContain('Transfers');
      expect(labels).not.toContain('Staff Advances');
    }
  });

  it('hides Cash Flow → Cash Flow Settings for a cashflow.manage-only user (matches backend)', () => {
    const filtered = filterNavByPermissions(NAV, (g) => g === 'cashflow.manage');
    const cashflow = filtered.find((n) => n.type === 'group' && n.group.key === 'cashflow');
    expect(cashflow).toBeTruthy();
    if (cashflow?.type === 'group') {
      const labels = cashflow.group.items.map((i) => !isSubsection(i) && i.label);
      expect(labels).toContain('Payments');
      expect(labels).toContain('Vendors');
      expect(labels).not.toContain('Cash Flow Settings');
    }
  });

  it('shows Cash Flow Settings only for cashflow.settings.manage holders', () => {
    const filtered = filterNavByPermissions(NAV, (g) => g === 'cashflow.settings.manage');
    const cashflow = filtered.find((n) => n.type === 'group' && n.group.key === 'cashflow');
    expect(cashflow?.type === 'group'
      ? cashflow.group.items.map((i) => !isSubsection(i) && i.label)
      : []).toContain('Cash Flow Settings');
  });

  it('surfaces Cash Flow → Vendors for a vendor-manager (cashflow.vendor.manage)', () => {
    const filtered = filterNavByPermissions(NAV, (g) => g === 'cashflow.vendor.manage');
    const cashflow = filtered.find((n) => n.type === 'group' && n.group.key === 'cashflow');
    expect(cashflow?.type === 'group'
      ? cashflow.group.items.map((i) => !isSubsection(i) && i.label)
      : []).toContain('Vendors');
  });

  it('shows Cash Flow → Front Desk Cash to an FDM (cashflow.fdm.view only)', () => {
    const filtered = filterNavByPermissions(NAV, (g) => g === 'cashflow.fdm.view');
    const cashflow = filtered.find((n) => n.type === 'group' && n.group.key === 'cashflow');
    expect(cashflow).toBeTruthy();
    if (cashflow?.type === 'group') {
      const labels = cashflow.group.items.map((i) => !isSubsection(i) && i.label);
      expect(labels).toEqual(['Front Desk Cash']);
    }
  });

  it('shows only Orders in Inventory for an FDM (inventory.manage + inventory.order.view)', () => {
    const fdm = new Set(['inventory.manage', 'inventory.order.view']);
    const filtered = filterNavByPermissions(NAV, (g) => fdm.has(g));
    const inventory = filtered.find((n) => n.type === 'group' && n.group.key === 'inventory');
    expect(inventory).toBeTruthy();
    if (inventory?.type === 'group') {
      const labels = inventory.group.items.map((i) => !isSubsection(i) && i.label);
      expect(labels).toEqual(['Orders']);
    }
  });

  it('uses concise labels; no leaf label collisions across sections', () => {
    const leafLabels = allLeaves().map((l) => l.label);
    expect(leafLabels).toContain('Consultations');
    expect(leafLabels).toContain('Closed Periods');
    expect(leafLabels).toContain('Working Days');
    expect(leafLabels).not.toContain('Consultancies');
    expect(leafLabels).not.toContain('FDM View');
    // Every leaf label must be unique — duplicates would confuse the menu +
    // ⌘K search. The historical "Report(s)" suffixes exist to avoid collision
    // between Catalog and Reports items (Doctor Ratings, Memberships).
    expect(new Set(leafLabels).size).toBe(leafLabels.length);
  });

  it('shows Brands + Products (not Orders) to a stock-keeper holding the granular view perms', () => {
    const stocks = new Set(['inventory.brand.view', 'inventory.product.view']);
    const filtered = filterNavByPermissions(NAV, (g) => stocks.has(g));
    const inventory = filtered.find((n) => n.type === 'group' && n.group.key === 'inventory');
    expect(inventory).toBeTruthy();
    if (inventory?.type === 'group') {
      const labels = inventory.group.items.map((i) => !isSubsection(i) && i.label);
      expect(labels).toContain('Brands');
      expect(labels).toContain('Products');
      expect(labels).not.toContain('Orders');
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

import { describe, it, expect } from 'vitest';
import { Stethoscope } from 'lucide-react';
import { NAV, activeGroupForPath, filterNavByPermissions, isSubsection } from './sidebar-data';

describe('sidebar IA', () => {
  it('Dashboard is the only top-level link, rest are groups', () => {
    const links = NAV.filter((n) => n.type === 'link');
    const groups = NAV.filter((n) => n.type === 'group');
    expect(links).toHaveLength(1);
    expect(links[0].type === 'link' && links[0].label).toBe('Dashboard');
    expect(groups.length).toBe(8); // Clinic, Catalog, Finance, Cash Flow, Inventory, Reports, People, Settings
  });

  /**
   * /cashflow is a permission-aware redirector (cashflow-index.tsx →
   * first allowed child), not a real page — surfacing it as a menu
   * entry duplicates the destination and confuses users. Pinned after
   * a 2026-05-12 regression where a merge re-introduced the entry.
   */
  it('Cash Flow group has no "Dashboard" entry pointing at /cashflow', () => {
    const cashflow = NAV.find((n) => n.type === 'group' && n.group.key === 'cashflow');
    expect(cashflow).toBeTruthy();
    if (cashflow?.type === 'group') {
      const dashEntry = cashflow.group.items.find(
        (i) => !isSubsection(i) && (i as { to: string }).to === '/cashflow',
      );
      expect(dashEntry).toBeUndefined();
    }
  });

  it('Leads is implemented in the Clinic group', () => {
    const clinic = NAV.find((n) => n.type === 'group' && n.group.key === 'clinic');
    expect(clinic).toBeTruthy();
    if (clinic?.type === 'group') {
      const leads = clinic.group.items.find(
        (i) => !isSubsection(i) && i.label === 'Leads',
      );
      expect(leads).toBeTruthy();
      expect(leads && !isSubsection(leads) && leads.implemented).toBe(true);
    }
  });
});

describe('activeGroupForPath', () => {
  it('returns the owning group key for a leaf path', () => {
    expect(activeGroupForPath('/leads')).toBe('clinic');
    expect(activeGroupForPath('/cashflow/payments')).toBe('cashflow');
    expect(activeGroupForPath('/hr/employees')).toBe('people');
    expect(activeGroupForPath('/settings/regions')).toBe('settings');
  });

  it('returns empty string for unmatched paths', () => {
    expect(activeGroupForPath('/')).toBe('');
    expect(activeGroupForPath('/totally-fake-path')).toBe('');
  });

  it('matches subpaths of a leaf (e.g. /leads/123)', () => {
    expect(activeGroupForPath('/leads/123')).toBe('clinic');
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
   * Pins the gate on Scheduling Shifts. FDM and other roles without
   * `scheduling_shifts.list.view` reported the entry was visible despite
   * the underlying page returning the "you don't have permission" panel —
   * the menu must hide it up-front.
   */
  it('hides Scheduling Shifts when scheduling_shifts.list.view is missing', () => {
    const filtered = filterNavByPermissions(NAV, () => false);
    const clinic = filtered.find((n) => n.type === 'group' && n.group.key === 'clinic');
    expect(clinic).toBeTruthy();
    if (clinic?.type === 'group') {
      const labels = clinic.group.items
        .filter((i) => !isSubsection(i))
        .map((i) => (i as { label: string }).label);
      expect(labels).not.toContain('Scheduling Shifts');
      // Sanity: ungated entries in the same group survive.
      expect(labels).toContain('Treatments');
    }
  });

  it('keeps Scheduling Shifts when scheduling_shifts.list.view is granted', () => {
    const filtered = filterNavByPermissions(
      NAV,
      (g) => g === 'scheduling_shifts.list.view',
    );
    const clinic = filtered.find((n) => n.type === 'group' && n.group.key === 'clinic');
    if (clinic?.type === 'group') {
      const labels = clinic.group.items
        .filter((i) => !isSubsection(i))
        .map((i) => (i as { label: string }).label);
      expect(labels).toContain('Scheduling Shifts');
    }
  });

  it('prunes a group when every item is gated out', () => {
    // Build a synthetic NAV slice where the entire group is gated.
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

  /**
   * Reports are gated per-page; the menu must mirror that. Regression:
   * an FDM user saw every report entry even though the pages return the
   * "no permission" panel. Each Reports item now carries the same gate
   * its route enforces.
   */
  it('shows only the reports the user is permitted for (FDM-style)', () => {
    // FDM-style: holds exactly one report gate.
    const filtered = filterNavByPermissions(NAV, (g) => g === 'conversion_report_manage');
    const reports = filtered.find((n) => n.type === 'group' && n.group.key === 'reports');
    expect(reports).toBeTruthy();
    if (reports?.type === 'group') {
      const labels = reports.group.items
        .filter((i) => !isSubsection(i))
        .map((i) => (i as { label: string }).label);
      expect(labels).toEqual(['Conversion Report']);
    }
  });

  it('prunes the entire Reports group when the user has no report gates', () => {
    const filtered = filterNavByPermissions(NAV, (g) => g === 'patients.card.view');
    expect(
      filtered.find((n) => n.type === 'group' && n.group.key === 'reports'),
    ).toBeUndefined();
  });

  /**
   * Cash Movements is the unified surface for Transfers + Staff Advances +
   * Staff Returns + Staff-to-Staff handovers. The legacy menu items were
   * retired 2026-05-13. Their routes remain registered (main.tsx) so direct
   * bookmarks keep working, but the sidebar shows only the one entry.
   */
  it('shows Cash Movements as the only cashflow-movement menu entry (legacy entries retired)', () => {
    const filtered = filterNavByPermissions(NAV, () => true);
    const cashflow = filtered.find((n) => n.type === 'group' && n.group.key === 'cashflow');
    expect(cashflow).toBeTruthy();
    if (cashflow?.type === 'group') {
      const labels = cashflow.group.items
        .filter((i) => !isSubsection(i))
        .map((i) => (i as { label: string }).label);
      expect(labels).toContain('Cash Movements');
      expect(labels).not.toContain('Transfers');
      expect(labels).not.toContain('Staff Advances');
    }
  });
});

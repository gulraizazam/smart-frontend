import { describe, it, expect } from 'vitest';
import { Stethoscope } from 'lucide-react';
import { NAV, activeGroupForPath, filterNavByPermissions, isSubsection } from './sidebar-data';

describe('sidebar IA', () => {
  it('Dashboard + WhatsApp are the only top-level links, rest are groups', () => {
    const links = NAV.filter((n) => n.type === 'link');
    const groups = NAV.filter((n) => n.type === 'group');
    // WhatsApp joined Dashboard at top level 2026-06-10: it's a daily-use
    // comms surface (inbox), not a member of any catalog/finance group.
    expect(links.map((l) => l.type === 'link' && l.label)).toEqual(['Dashboard', 'WhatsApp']);
    expect(groups.length).toBe(8); // Clinic, Catalog, Finance, Cash Flow, Inventory, Reports, People, Settings
  });

  it('WhatsApp entry is gated by the inbox view permission', () => {
    const whatsapp = NAV.find((n) => n.type === 'link' && n.to === '/whatsapp');
    expect(whatsapp?.type === 'link' && whatsapp.permission).toBe('whatsapp.inbox.view');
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
    expect(activeGroupForPath('/plans')).toBe('clinic');
    expect(activeGroupForPath('/scheduling-shifts')).toBe('settings');
    expect(activeGroupForPath('/business-working-days')).toBe('settings');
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
   * Pins the gate on Scheduling Shifts (now under Settings → Scheduling —
   * 2026-06-10 IA clean-up). FDM and other roles without
   * `scheduling_shifts.list.view` reported the entry was visible despite
   * the underlying page returning the "you don't have permission" panel —
   * the menu must hide it up-front.
   */
  it('hides Scheduling Shifts when scheduling_shifts.list.view is missing', () => {
    // Grant a settings perm so the Settings group itself survives pruning.
    const granted = new Set(['settings_manage']);
    const filtered = filterNavByPermissions(NAV, (g) => granted.has(g));
    const settings = filtered.find((n) => n.type === 'group' && n.group.key === 'settings');
    expect(settings).toBeTruthy();
    if (settings?.type === 'group') {
      const leaves = settings.group.items.flatMap((i) => (isSubsection(i) ? i.items : [i]));
      expect(leaves.map((l) => l.label)).not.toContain('Scheduling Shifts');
      // Sanity: entries the user does hold survive.
      expect(leaves.map((l) => l.label)).toContain('Global Settings');
    }
  });

  it('keeps Scheduling Shifts (Settings → Scheduling) when scheduling_shifts.list.view is granted', () => {
    const filtered = filterNavByPermissions(
      NAV,
      (g) => g === 'scheduling_shifts.list.view',
    );
    const settings = filtered.find((n) => n.type === 'group' && n.group.key === 'settings');
    expect(settings).toBeTruthy();
    if (settings?.type === 'group') {
      const scheduling = settings.group.items.find(
        (i) => isSubsection(i) && i.label === 'Scheduling',
      );
      expect(scheduling).toBeTruthy();
      if (scheduling && isSubsection(scheduling)) {
        expect(scheduling.items.map((l) => l.label)).toEqual(['Scheduling Shifts']);
      }
    }
  });

  /**
   * 2026-06-10 IA clean-up, pinned so a merge can't drift items back:
   * - Plans = a patient's purchase (package_advances), so it lives in
   *   Clinic with the rest of the daily patient flow — NOT in Catalog,
   *   which holds only sellable definitions.
   * - Working Days / Closed Periods / Scheduling Shifts are clinic-time
   *   configuration → Settings → Scheduling, keeping Clinic daily-work only.
   */
  it('homes Plans in Clinic and the schedule config in Settings → Scheduling', () => {
    const group = (key: string) =>
      NAV.find((n) => n.type === 'group' && n.group.key === key);
    const labelsOf = (key: string) => {
      const g = group(key);
      return g?.type === 'group'
        ? g.group.items.flatMap((i) => (isSubsection(i) ? i.items.map((l) => l.label) : [i.label]))
        : [];
    };

    expect(labelsOf('clinic')).toContain('Plans');
    expect(labelsOf('catalog')).not.toContain('Plans');
    for (const moved of ['Working Days', 'Closed Periods', 'Scheduling Shifts']) {
      expect(labelsOf('clinic')).not.toContain(moved);
      expect(labelsOf('settings')).toContain(moved);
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
      expect(labels).toEqual(['Conversion']);
    }
  });

  /**
   * Doctor Incentive has its own dedicated gate (`doctor_incentive_report`)
   * so a role's access to it can be toggled independently of Staff Wise
   * Arrival. It previously shared `staff_wise_arrival_manage`, which meant
   * revoking one revoked both. Pinned both directions: the new gate reveals
   * it, and the old shared gate no longer does.
   */
  it('gates Doctor Incentive on its own doctor_incentive_report permission', () => {
    const shown = filterNavByPermissions(NAV, (g) => g === 'doctor_incentive_report');
    const reports = shown.find((n) => n.type === 'group' && n.group.key === 'reports');
    expect(reports?.type === 'group'
      ? reports.group.items.filter((i) => !isSubsection(i)).map((i) => (i as { label: string }).label)
      : []).toEqual(['Doctor Incentive']);

    // Staff Wise Arrival's gate must no longer surface Doctor Incentive.
    const arrivalOnly = filterNavByPermissions(NAV, (g) => g === 'staff_wise_arrival_manage');
    const arrivalReports = arrivalOnly.find((n) => n.type === 'group' && n.group.key === 'reports');
    expect(arrivalReports?.type === 'group'
      ? arrivalReports.group.items.filter((i) => !isSubsection(i)).map((i) => (i as { label: string }).label)
      : []).not.toContain('Doctor Incentive');
  });

  /**
   * Gender-wise Sales is a tab inside the General Sales report, so the
   * standalone "Gender-wise Sales" sidebar entry was removed as redundant. Its
   * route (/reports/gender-wise-sales) stays wired for deep links, but the
   * menu shows only General Sales. Pinned so a merge can't re-add it.
   */
  it('does not list a standalone Gender-wise Sales entry (folded into General Sales)', () => {
    const filtered = filterNavByPermissions(
      NAV,
      (g) => g === 'finance_general_revenue_reports_manage',
    );
    const reports = filtered.find((n) => n.type === 'group' && n.group.key === 'reports');
    expect(reports).toBeTruthy();
    if (reports?.type === 'group') {
      const labels = reports.group.items
        .filter((i) => !isSubsection(i))
        .map((i) => (i as { label: string }).label);
      expect(labels).toContain('General Sales');
      expect(labels).not.toContain('Gender-wise Sales');
    }
  });

  it('prunes the entire Reports group when the user has no report gates', () => {
    const filtered = filterNavByPermissions(NAV, (g) => g === 'patients.card.view');
    expect(
      filtered.find((n) => n.type === 'group' && n.group.key === 'reports'),
    ).toBeUndefined();
  });

  /**
   * Settings is admin-only. Pinned 2026-05-22 — every entry under Settings
   * now carries its backend Gate slug (settings_manage, regions_manage,
   * sms_templates_manage, etc.). An FDM-style user (none of those gates) must
   * see the entire Settings group disappear, not just individual rows. The
   * previous behaviour shipped every Settings child to every authenticated
   * user; pages then 403'd, which was a worse UX than just hiding them.
   */
  it('prunes the entire Settings group when the user has no settings gates', () => {
    const filtered = filterNavByPermissions(NAV, () => false);
    expect(
      filtered.find((n) => n.type === 'group' && n.group.key === 'settings'),
    ).toBeUndefined();
  });

  /**
   * People (HR + Access) is the admin "HRM" module — every entry is gated on
   * the matching backend slug (`hr_*_view`, `users_manage`, …), including
   * `Leave Applications` (`hr_leave_view`). Self-service "my leaves" lives in
   * the profile menu → My Leaves (`/my/leaves`), NOT here, so a user with no
   * HR/Access permission (e.g. FDM) sees no People group at all — matching the
   * Blade HRM module, which FDM can't access.
   */
  it('hides the entire People group for a user with no HR/Access permissions (FDM-style)', () => {
    const filtered = filterNavByPermissions(NAV, () => false);
    const people = filtered.find((n) => n.type === 'group' && n.group.key === 'people');
    expect(people).toBeUndefined();
  });

  it('gates People → Leave Applications on hr_leave_view', () => {
    const filtered = filterNavByPermissions(NAV, (g) => g === 'hr_leave_view');
    const people = filtered.find((n) => n.type === 'group' && n.group.key === 'people');
    expect(people).toBeTruthy();
    if (people?.type === 'group') {
      const hr = people.group.items.find(
        (i) => isSubsection(i) && (i as { label: string }).label === 'HR',
      );
      expect(hr && isSubsection(hr) ? hr.items.map((l) => l.label) : []).toContain('Leave Applications');
    }
  });

  it('shows the full People + Settings groups when every gate is granted (admin)', () => {
    const filtered = filterNavByPermissions(NAV, () => true);
    const people = filtered.find((n) => n.type === 'group' && n.group.key === 'people');
    const settings = filtered.find((n) => n.type === 'group' && n.group.key === 'settings');
    expect(people).toBeTruthy();
    expect(settings).toBeTruthy();
    if (settings?.type === 'group') {
      const subs = settings.group.items.filter(isSubsection).map((s) => s.label);
      expect(subs).toEqual(['General', 'Scheduling', 'Locations', 'Taxonomies', 'Forms']);
    }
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

  /**
   * The sidebar gate for each Cash Flow leaf must mirror the backend's
   * authorization (routes/cashflow.php). The module-wide `cashflow.manage`
   * override grants Payments / Movements / Vendors — but NOT Settings, which
   * the backend gates on `cashflow.settings.manage` alone. A user holding only
   * `cashflow.manage` (e.g. the FDM role) must therefore NOT see the Settings
   * item: showing it leads to a "not authorized" message inside the page.
   */
  it('hides Cash Flow → Settings for a cashflow.manage-only user (matches backend)', () => {
    const filtered = filterNavByPermissions(NAV, (g) => g === 'cashflow.manage');
    const cashflow = filtered.find((n) => n.type === 'group' && n.group.key === 'cashflow');
    expect(cashflow).toBeTruthy();
    if (cashflow?.type === 'group') {
      const labels = cashflow.group.items
        .filter((i) => !isSubsection(i))
        .map((i) => (i as { label: string }).label);
      // manage grants these screens server-side…
      expect(labels).toContain('Payments');
      expect(labels).toContain('Vendors');
      // …but NOT Settings (needs cashflow.settings.manage).
      expect(labels).not.toContain('Settings');
    }
  });

  it('shows Cash Flow → Settings only for cashflow.settings.manage holders', () => {
    const filtered = filterNavByPermissions(NAV, (g) => g === 'cashflow.settings.manage');
    const cashflow = filtered.find((n) => n.type === 'group' && n.group.key === 'cashflow');
    expect(cashflow?.type === 'group' ? cashflow.group.items
      .filter((i) => !isSubsection(i))
      .map((i) => (i as { label: string }).label) : []).toContain('Settings');
  });

  it('surfaces Cash Flow → Vendors for a vendor-manager (cashflow.vendor.manage)', () => {
    const filtered = filterNavByPermissions(NAV, (g) => g === 'cashflow.vendor.manage');
    const cashflow = filtered.find((n) => n.type === 'group' && n.group.key === 'cashflow');
    expect(cashflow?.type === 'group' ? cashflow.group.items
      .filter((i) => !isSubsection(i))
      .map((i) => (i as { label: string }).label) : []).toContain('Vendors');
  });

  /**
   * Coexistence with Blade: an FDM holds `cashflow.fdm.view` only (no
   * `cashflow.manage`/expense/etc.), so the SPA must show the Cash Flow →
   * Front Desk Cash item — mirroring the Blade `admin.cashflow.fdm` entry
   * (labelled "FDM View" there). Pre-fix the SPA had no such item, so an
   * FDM saw no Cash Flow menu.
   */
  it('shows Cash Flow → Front Desk Cash to an FDM (cashflow.fdm.view only)', () => {
    const filtered = filterNavByPermissions(NAV, (g) => g === 'cashflow.fdm.view');
    const cashflow = filtered.find((n) => n.type === 'group' && n.group.key === 'cashflow');
    expect(cashflow).toBeTruthy();
    if (cashflow?.type === 'group') {
      const labels = cashflow.group.items
        .filter((i) => !isSubsection(i))
        .map((i) => (i as { label: string }).label);
      expect(labels).toEqual(['Front Desk Cash']);
    }
  });

  /**
   * Coexistence with Blade: an FDM holds `inventory.manage` (group-visibility
   * twin of crm2's `inventory_manage`) + `inventory.order.view`, but NO
   * brand/product perms. It must see ONLY Orders — matching Blade and the
   * backend (which gates Brand/Product on brand_manage/product_manage).
   * Pre-fix `inventory.manage` was an item-level OR, so Brands + Products
   * showed too (then 403'd on click).
   */
  it('shows only Orders in Inventory for an FDM (inventory.manage + inventory.order.view)', () => {
    const fdm = new Set(['inventory.manage', 'inventory.order.view']);
    const filtered = filterNavByPermissions(NAV, (g) => fdm.has(g));
    const inventory = filtered.find((n) => n.type === 'group' && n.group.key === 'inventory');
    expect(inventory).toBeTruthy();
    if (inventory?.type === 'group') {
      const labels = inventory.group.items
        .filter((i) => !isSubsection(i))
        .map((i) => (i as { label: string }).label);
      expect(labels).toEqual(['Orders']);
    }
  });

  /**
   * Naming clean-up (2026-06-10): menu labels are concise — "Consultations"
   * (not the misnomer "Consultancies"), no "Business" prefix on Closed
   * Periods / Working Days, plural Inventory items, "Front Desk Cash" (not
   * the jargon "FDM View"), and no "Report(s)" suffix inside the Reports
   * group. The ONLY suffixed reports are the two whose bare name would
   * duplicate a Catalog item (Doctor Ratings, Memberships) — two identical
   * labels in the menu/filter would be worse than the suffix. Pinned so a
   * merge from the Blade-mirroring era can't silently restore old labels
   * or introduce a duplicate.
   */
  it('uses concise labels; "Report(s)" suffix survives only to avoid duplicate menu entries', () => {
    const leafLabels: string[] = [];
    for (const item of NAV) {
      if (item.type !== 'group') continue;
      for (const sub of item.group.items) {
        if (isSubsection(sub)) leafLabels.push(...sub.items.map((l) => l.label));
        else leafLabels.push(sub.label);
      }
    }

    expect(leafLabels).toContain('Consultations');
    expect(leafLabels).toContain('Closed Periods');
    expect(leafLabels).toContain('Working Days');
    expect(leafLabels).not.toContain('Consultancies');
    expect(leafLabels).not.toContain('FDM View');

    const reports = NAV.find((n) => n.type === 'group' && n.group.key === 'reports');
    const reportLabels =
      reports?.type === 'group'
        ? reports.group.items.filter((i) => !isSubsection(i)).map((i) => (i as { label: string }).label)
        : [];
    const suffixed = reportLabels.filter((l) => / Reports?$/.test(l)).sort();
    expect(suffixed).toEqual(['Doctor Ratings Report', 'Membership Reports']);

    // No two menu entries may share a label — the invariant behind the
    // two suffix exceptions above.
    expect(new Set(leafLabels).size).toBe(leafLabels.length);
  });

  it('shows Brands + Products (not Orders) to a stock-keeper holding the granular view perms', () => {
    const stocks = new Set(['inventory.brand.view', 'inventory.product.view']);
    const filtered = filterNavByPermissions(NAV, (g) => stocks.has(g));
    const inventory = filtered.find((n) => n.type === 'group' && n.group.key === 'inventory');
    expect(inventory).toBeTruthy();
    if (inventory?.type === 'group') {
      const labels = inventory.group.items
        .filter((i) => !isSubsection(i))
        .map((i) => (i as { label: string }).label);
      expect(labels).toContain('Brands');
      expect(labels).toContain('Products');
      expect(labels).not.toContain('Orders');
    }
  });
});

describe('report menu entries gate on the real catalog slug (2026-06-19 QA #16)', () => {
  // Flatten nav leaves (top links + group items + one level of subsection items)
  // so a report entry's permission is assertable regardless of nesting.
  function allLeaves(): Array<{ to?: string; permission?: string | string[] }> {
    const leaves: Array<{ to?: string; permission?: string | string[] }> = [];
    for (const n of NAV) {
      if (n.type === 'link') {
        leaves.push(n);
        continue;
      }
      for (const item of n.group.items) {
        if (isSubsection(item)) {
          for (const sub of item.items) leaves.push(sub);
        } else {
          leaves.push(item);
        }
      }
    }
    return leaves;
  }

  const permissionFor = (to: string) => allLeaves().find((l) => l.to === to)?.permission;

  it('Appointments gates on appointment_reports_manage (was the catalog-absent plural typo)', () => {
    expect(permissionFor('/reports/appointments')).toBe('appointment_reports_manage');
  });

  it('Activity Logs gates on activity_logs_report (was the catalog-absent activity_logs_manage)', () => {
    expect(permissionFor('/reports/activity-logs')).toBe('activity_logs_report');
  });
});

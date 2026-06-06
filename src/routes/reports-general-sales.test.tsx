import { describe, it, expect } from 'vitest';
import { TABS } from './reports-general-sales';

/**
 * The Gender-wise and Services Sold tabs are visible to anyone who can open
 * the General Sales Report. They were previously gated on
 * `finance_general_revenue_reports_conversion_report`, which does NOT exist in
 * the crm3 permission set — so the tabs were hidden from every non-super-admin
 * (the reports looked "missing"). The backend doesn't separately restrict these
 * report types (ReportType::gate() is null), so the screen's own
 * `finance_general_revenue_reports_manage` is the correct gate.
 */
describe('General Sales Report — sub-report tab gates', () => {
  const gateOf = (key: string) => TABS.find((t) => t.key === key)?.gate;

  it('gates Gender-wise + Services Sold on the report\'s own (existing) permission', () => {
    expect(gateOf('gender_wise_revenue')).toBe('finance_general_revenue_reports_manage');
    expect(gateOf('services_sold')).toBe('finance_general_revenue_reports_manage');
  });

  it('keeps the existing summary / detail / doctor-wise gates intact', () => {
    expect(gateOf('general_revenue_report_summary')).toBe(
      'finance_general_revenue_reports_general_revenue__summary_report',
    );
    expect(gateOf('general_revenue_report_detail')).toBe(
      'finance_general_revenue_reports_general_revenue__detail_report',
    );
    expect(gateOf('daily_employee_stats')).toBe('finance_general_revenue_reports_daily_employee_stats');
  });

  it('leaves no sub-report tab ungated (every tab carries a permission gate)', () => {
    for (const tab of TABS) {
      expect(tab.gate, `tab "${tab.label}" must carry a gate`).toBeTruthy();
    }
  });
});

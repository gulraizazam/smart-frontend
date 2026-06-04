import { describe, it, expect } from 'vitest';
import { TABS } from './reports-general-sales';

/**
 * The General Sales Report sub-report tabs must gate exactly like the
 * Blade `accountsalesreport` view, so an FDM (who holds the summary +
 * detail gates but NOT `finance_general_revenue_reports_conversion_report`)
 * sees the same tabs in crm3 as in crm2: Sales Summary + Sales Detail only.
 *
 * Regression: Gender-wise and Services Sold had no `gate`, so they always
 * showed in the SPA while Blade hid them. They share the conversion-report
 * gate (the backend ReportType::gate() enforces the same slug).
 */
describe('General Sales Report — sub-report tab gates', () => {
  const gateOf = (key: string) => TABS.find((t) => t.key === key)?.gate;

  it('gates Gender-wise + Services Sold on the conversion-report perm (matches Blade)', () => {
    expect(gateOf('gender_wise_revenue')).toBe('finance_general_revenue_reports_conversion_report');
    expect(gateOf('services_sold')).toBe('finance_general_revenue_reports_conversion_report');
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

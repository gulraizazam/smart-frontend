import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DetailTable, DoctorWiseTable, TABS } from './reports-general-sales';
import type {
  DoctorWiseSummaryRow,
  GeneralSalesResponse,
  SalesDetailRow,
} from '@/lib/reports/general-sales-api';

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

describe('Sales Detail table — patient identity columns', () => {
  function detailResponse(): GeneralSalesResponse<SalesDetailRow> {
    return {
      rows: [
        {
          id: 3,
          name: 'Lahore',
          city: 'Lahore',
          region: 'Central',
          revenue_data: [
            {
              patient_id: 4567,
              patient: 'Ayesha Khan',
              gender: 'Female',
              phone: '03001234567',
              transtype: 'Plan',
              payment_mode: 'Cash',
              cash_flow: null,
              revenue_cash_in: 1000,
              revenue_card_in: 0,
              revenue_bank_in: 0,
              refund_out: 0,
              balance: 0,
              created_at: '2026-06-01 10:00:00',
            },
          ],
        },
      ],
      totals: {},
      meta: { report_type: 'general_revenue_report_detail', start_date: '2026-06-01', end_date: '2026-06-09' },
    };
  }

  it('shows the patient id, name and phone for each transaction', async () => {
    render(<DetailTable response={detailResponse()} />);

    // Rows live inside the collapsed centre group — expand it first.
    await userEvent.click(screen.getByRole('button', { name: /Lahore/i }));

    expect(screen.getByText('Ayesha Khan')).toBeInTheDocument();
    // Patient id is surfaced alongside the name (prefixed with #).
    expect(screen.getByText(/#4567/)).toBeInTheDocument();
    // Phone is rendered (PhoneLink shows it on both the tel link + copy button).
    expect(screen.getAllByText('03001234567').length).toBeGreaterThan(0);
  });

  it('shows the transaction time alongside the date (not just the date)', async () => {
    render(<DetailTable response={detailResponse()} />);
    await userEvent.click(screen.getByRole('button', { name: /Lahore/i }));

    // The column now renders date + time via DateTimeCell. Previously it
    // sliced the timestamp to the date only, dropping the time.
    expect(screen.getByText(/10:00\s*AM/i)).toBeInTheDocument();
    expect(screen.getByText(/Jun 1/i)).toBeInTheDocument();
  });

  it('copies the patient id and phone number on click', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(<DetailTable response={detailResponse()} />);
    await userEvent.click(screen.getByRole('button', { name: /Lahore/i }));

    // Patient id → copies the raw id (no `#` prefix).
    await userEvent.click(screen.getByRole('button', { name: /Copy patient id 4567/i }));
    expect(writeText).toHaveBeenLastCalledWith('4567');

    // Phone → copies the number.
    await userEvent.click(screen.getByRole('button', { name: /Copy phone number/i }));
    expect(writeText).toHaveBeenLastCalledWith('03001234567');
  });
});

describe('Doctor-wise table — total row when a doctor is filtered', () => {
  function doctorResponse(): GeneralSalesResponse<DoctorWiseSummaryRow> {
    return {
      rows: [
        {
          id: 7,
          name: 'Dr. Ahmed',
          records: [
            { id: 1, name: 'Laser', amount: 1500 },
            { id: 2, name: 'Facial', amount: 2500 },
          ],
        },
      ],
      totals: {},
      meta: { report_type: 'daily_employee_stats', start_date: '2026-06-01', end_date: '2026-06-09' },
    };
  }

  it('shows a Total row summing every service amount when a doctor filter is applied', () => {
    render(<DoctorWiseTable response={doctorResponse()} showTotal />);

    expect(screen.getByText(/^Total$/i)).toBeInTheDocument();
    // 1500 + 2500 = 4000 (formatted by <Money>).
    expect(screen.getByText(/4,000/)).toBeInTheDocument();
  });

  it('hides the Total row when no doctor filter is applied', () => {
    render(<DoctorWiseTable response={doctorResponse()} showTotal={false} />);

    expect(screen.queryByText(/^Total$/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/4,000/)).not.toBeInTheDocument();
  });
});

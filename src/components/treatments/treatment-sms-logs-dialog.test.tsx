import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

/**
 * Thin wrapper over the shared SmsLogsDialog (behaviour is tested in
 * sms-logs-dialog.test.tsx). This pins only that the treatment wrapper
 * forwards the right scope/subject so its cache key and copy stay correct.
 */
vi.mock('@/components/sms/sms-logs-dialog', () => ({
  SmsLogsDialog: (props: { scope: string; subject: string }) => (
    <div data-testid="dlg" data-scope={props.scope} data-subject={props.subject} />
  ),
}));

import { TreatmentSmsLogsDialog } from './treatment-sms-logs-dialog';

describe('TreatmentSmsLogsDialog', () => {
  it('renders the shared dialog scoped to treatments', () => {
    render(<TreatmentSmsLogsDialog id={1} onOpenChange={() => {}} />);
    const dlg = screen.getByTestId('dlg');
    expect(dlg).toHaveAttribute('data-scope', 'treatments');
    expect(dlg).toHaveAttribute('data-subject', 'treatment');
  });
});

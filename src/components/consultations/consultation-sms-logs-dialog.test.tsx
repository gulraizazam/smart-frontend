import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

/**
 * Thin wrapper over the shared SmsLogsDialog (behaviour is tested in
 * sms-logs-dialog.test.tsx). This pins only that the consultation wrapper
 * forwards the right scope/subject so its cache key and copy stay correct.
 */
vi.mock('@/components/sms/sms-logs-dialog', () => ({
  SmsLogsDialog: (props: { scope: string; subject: string }) => (
    <div data-testid="dlg" data-scope={props.scope} data-subject={props.subject} />
  ),
}));

import { ConsultationSmsLogsDialog } from './consultation-sms-logs-dialog';

describe('ConsultationSmsLogsDialog', () => {
  it('renders the shared dialog scoped to consultations', () => {
    render(<ConsultationSmsLogsDialog id={1} onOpenChange={() => {}} />);
    const dlg = screen.getByTestId('dlg');
    expect(dlg).toHaveAttribute('data-scope', 'consultations');
    expect(dlg).toHaveAttribute('data-subject', 'consultation');
  });
});

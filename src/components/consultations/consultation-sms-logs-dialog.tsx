import { SmsLogsDialog } from '@/components/sms/sms-logs-dialog';

/**
 * SMS log viewer for a consultation. Consultations are appointments
 * server-side, so this is a thin wrapper over the shared SmsLogsDialog.
 */
interface Props {
  id: number | null;
  onOpenChange: (open: boolean) => void;
}

export function ConsultationSmsLogsDialog({ id, onOpenChange }: Props) {
  return (
    <SmsLogsDialog id={id} scope="consultations" subject="consultation" onOpenChange={onOpenChange} />
  );
}

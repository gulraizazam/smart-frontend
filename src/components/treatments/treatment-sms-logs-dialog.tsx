import { SmsLogsDialog } from '@/components/sms/sms-logs-dialog';

/**
 * SMS log viewer for a treatment. Treatments are appointments server-side,
 * so this is a thin wrapper over the shared SmsLogsDialog.
 */
interface Props {
  id: number | null;
  onOpenChange: (open: boolean) => void;
}

export function TreatmentSmsLogsDialog({ id, onOpenChange }: Props) {
  return (
    <SmsLogsDialog id={id} scope="treatments" subject="treatment" onOpenChange={onOpenChange} />
  );
}

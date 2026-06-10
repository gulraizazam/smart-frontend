/**
 * Shared SMS-log shapes + payload parsing for the consultation and treatment
 * SMS history dialogs. Both hit the same endpoint:
 *   GET /api/appointments/sms_logs/{id}
 *
 * The backend wraps the rows under a `SMSLogs` key (alongside a `sms_statuses`
 * map): after api.ts unwraps the envelope's `data`, the client receives
 * `{ SMSLogs: [...], sms_statuses: {...} }` — NOT a bare array. Reading only
 * an array / `data` key silently produced an empty list ("No SMS activity
 * yet") even when logs existed. parseSmsLogRows() tolerates all three shapes.
 */

export type SmsLogRow = {
  id?: number | string;
  phone?: string | null;
  to?: string | null;
  message?: string | null;
  text?: string | null;
  status?: string | number | null;
  log_type?: string | null;
  is_refund?: string | null;
  template?: string | null;
  sent_at?: string | null;
  created_at?: string | null;
};

type SmsLogsPayload = SmsLogRow[] | { SMSLogs?: SmsLogRow[]; data?: SmsLogRow[] } | null | undefined;

/** Extract the SMS-log rows from whichever envelope shape the server returns. */
export function parseSmsLogRows(payload: SmsLogsPayload): SmsLogRow[] {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.SMSLogs)) return payload.SMSLogs;
  if (Array.isArray(payload?.data)) return payload.data;
  return [];
}

/**
 * `log_type` → human label, mirroring the backend's `constants.sms_array`
 * (sms = 1st SMS, 2nd_sms = 2nd SMS, 3rd_sms = 3rd SMS). Unknown types
 * (e.g. `inventory`) title-case the raw value rather than blank out.
 */
const SMS_TYPE_LABELS: Record<string, string> = {
  sms: '1st SMS',
  '2nd_sms': '2nd SMS',
  '3rd_sms': '3rd SMS',
};

export function smsTypeLabel(logType: string | null | undefined): string {
  if (!logType) return '—';
  return SMS_TYPE_LABELS[logType] ?? logType.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/** The `status` column is 1 = delivered to the gateway, 0 = not sent. */
export function smsSentLabel(status: string | number | null | undefined): 'Yes' | 'No' {
  return Number(status) === 1 ? 'Yes' : 'No';
}

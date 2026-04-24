/**
 * SMS templates wire format.
 *
 *   GET    /api/sms_templates                     → SMSTemplatesIndexResponse
 *   GET    /api/sms_templates/dropdown            → { id, name, slug }[]
 *   POST   /api/sms_templates/create              → SMSTemplate   body: { name, content, active? }
 *   GET    /api/sms_templates/{id}                → SMSTemplate (with `variables`)
 *   GET    /api/sms_templates/{id}/variables      → SMSTemplateVariables
 *   PATCH  /api/sms_templates/{id}                → SMSTemplate
 *   PATCH  /api/sms_templates/{id}/status         → SMSTemplate   body: { status: 0 | 1 }
 *   DELETE /api/sms_templates/{id}                → {}
 */

export type SMSTemplate = {
  id: number;
  name: string;
  slug: string | null;
  content: string | null;
  active: boolean;
  /** Present on show responses (`variables` keyed by group → token → label).
   *  Grouping is intentional so the UI can render category headings. */
  variables?: SMSTemplateVariables;
  created_at?: string;
  updated_at?: string;
};

/** Shape from `GeneralFunctions::smsTemplateVariables`:
 *  `{ "Appointments": { "##patient_name##": "Patient Name", … }, … }`. */
export type SMSTemplateVariables = Record<string, Record<string, string>>;

export type SMSTemplatesIndexResponse = {
  items: SMSTemplate[];
  meta: {
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
  };
};

export type SMSTemplateDropdownItem = {
  id: number;
  name: string;
  slug: string | null;
};

export type SMSTemplateFormPayload = {
  name: string;
  content: string;
  active?: 0 | 1;
};

/**
 * Invoices wire format.
 *
 *   GET  /api/invoices                         → InvoicesIndexResponse (paginated)
 *   GET  /api/invoices/{id}                    → InvoiceDetail
 *   POST /api/invoices/{id}/cancel             → {} (gated by invoices_cancel)
 *   GET  /api/invoices/{id}/sms-logs           → InvoiceSMSLog[]
 *   POST /api/invoices/{id}/resend-sms         → {} body: { id: number }
 */

export type Invoice = {
  id: number;
  invoice_number: string;
  total_price: number;
  is_exclusive: boolean;
  is_settlement: boolean;
  appointment_type_id: number | null;
  appointment_type_label: string | null;
  appointment_id: number | null;
  package_id: number | null;
  patient_id: number | null;
  patient_name?: string | null;
  patient_phone?: string | null;
  location_id: number | null;
  location_name?: string | null;
  service_id?: number | null;
  service_name?: string | null;
  invoice_status_id: number | null;
  invoice_status_name?: string | null;
  invoice_status_slug?: string | null;
  active: boolean;
  created_at?: string;
  updated_at?: string;
};

export type InvoicesIndexResponse = {
  items: Invoice[];
  meta: {
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
  };
};

export type InvoiceDetail = {
  id: number;
  invoice_number: string;
  total_price: number;
  is_exclusive: boolean;
  is_settlement: boolean;
  appointment_id: number | null;
  appointment_type_id: number | null;
  appointment_type_label: string | null;
  package_id: number | null;
  active: boolean;
  patient: {
    id: number;
    name: string | null;
    phone: string | null;
    email: string | null;
    address: string | null;
  } | null;
  location: {
    id: number;
    name: string;
    address: string | null;
    fdo_phone?: string | null;
    ntn?: string | null;
    stn?: string | null;
    city?: { id: number; name: string } | null;
  } | null;
  invoice_status: { id: number; name: string; slug: string | null } | null;
  account: { id: number; name: string | null; email?: string | null } | null;
  doctor: { id: number; name: string | null } | null;
  detail: {
    service_id: number | null;
    service_name: string | null;
    discount_id: number | null;
    discount_type: string | null;
    discount_price: number | null;
    service_price: number | null;
    net_amount: number | null;
    tax_exclusive_serviceprice: number | null;
    tax_percentage: number | null;
    tax_price: number | null;
    tax_including_price: number | null;
    is_exclusive: boolean;
    package_id: number | null;
  } | null;
  created_at?: string;
  updated_at?: string;
};

export type InvoiceSMSLog = {
  id: number;
  invoice_id: number | null;
  to: string | null;
  text: string | null;
  status: number | null;
  sent_successfully: boolean;
  created_at?: string;
  updated_at?: string;
};

import { api } from '../api';

/**
 * Tax Calculation Report client.
 *
 *   POST /api/invoices/calculate-amounts        → JSON breakdown
 *   POST /api/invoices/export-exempt            → XLSX download
 *   POST /api/invoices/download-invoices-zip    → ZIP of per-invoice PDFs
 *
 * The endpoints reuse `Admin\InvoiceGenerationController` (the same code
 * the legacy /admin/invoices/* routes call); only the URL prefix differs
 * so the SPA can hit them through Vite's /api proxy in dev.
 *
 * The first call is the source of truth — its result is session-cached on
 * the server and reused by the Excel and ZIP exports, so they always match
 * what the user just saw on screen.
 */

export type TaxCalculationParams = {
  /** "MM/DD/YYYY - MM/DD/YYYY" — the format the legacy endpoint expects. */
  date_range: string;
  location_ids: number[];
  /** Percent of bank+card+cash% pool that should be taxable (0–100). */
  bank_taxable: number;
  /** Percent of cash income to include in the pool (0–100). */
  cash_percent: number;
  /** Allowed values are 1500 or 2000 — controlled by the backend's `in:` rule. */
  consultation_amount: 1500 | 2000;
  /** Tax % applied on taxable invoices (default 13). */
  tax_percent?: number;
  /** Cap on taxable invoices issued per patient per day (1–10, default 2). */
  max_invoices_per_day?: number;
};

export type TaxCalculationResult = {
  parameters: {
    date_from: string;
    date_to: string;
    location_ids: number[];
    bank_taxable_percent: number;
    cash_percent: number;
    consultation_amount: number;
    tax_percent: number;
    max_invoices_per_day: number;
  };
  capacity: {
    working_days: number;
    invoice_days_per_patient: number;
    max_invoices_per_patient: number;
    max_exempt_per_patient: number;
  };
  totals: {
    bank: { total: number; count: number };
    card: { total: number; count: number };
    cash: { total: number; count: number; percent_used: number; amount_used: number };
    refunds: {
      total: number;
      count: number;
      bank: number;
      card: number;
      cash: number;
    };
    bank_plus_card: number;
    grand_total: number;
  };
  pool: {
    total: number;
    exempt_percent: number;
    taxable_percent: number;
    target_exempt: number;
    target_taxable: number;
    actual_taxable_invoiced: number;
    target_range: {
      min: number;
      max: number;
      min_percent: number;
      max_percent: number;
    };
    taxable_range: {
      min: number;
      max: number;
      min_percent: number;
      max_percent: number;
    };
  };
  feasibility: {
    max_possible_exempt: number;
    max_possible_percent: number;
    target_percent: number;
    target_range: string;
    is_achievable: boolean;
    shortfall: number;
  };
  patient_distribution: Array<{
    patient_id: number;
    pool_share: number;
    category: 'capped' | 'medium' | 'small';
    exempt_percent: number;
    exempt_amount: number;
    taxable_amount: number;
  }>;
  exempt_invoices: Array<{
    invoice_number: string;
    patient_id: number;
    plan_id: number | null;
    invoice_date: string;
    amount: number;
  }>;
  taxable_invoices: Array<{
    invoice_number: string;
    patient_id: number;
    plan_id: number | null;
    invoice_date: string;
    amount: number;
  }>;
  summary: {
    total_patients: number;
    total_pool: number;
    total_exempt_calculated: number;
    total_exempt_invoiced: number;
    exempt_remainder: number;
    total_taxable_calculated: number;
    total_taxable_invoiced: number;
    taxable_remainder: number;
    exempt_percent: number;
    taxable_percent: number;
    total_exempt_invoices: number;
    total_taxable_invoices: number;
    total_invoices: number;
    verification: {
      pool_total: number;
      total_invoiced: number;
      total_remainders: number;
      sum: number;
      match: boolean;
    };
  };
};

export async function calculateTaxAmounts(
  params: TaxCalculationParams,
  signal?: AbortSignal,
): Promise<TaxCalculationResult> {
  return api.post<TaxCalculationResult>('/api/invoices/calculate-amounts', toBody(params), {
    signal,
  });
}

/** Build the JSON body. The endpoint accepts only the fields below. */
export function toBody(params: TaxCalculationParams): Record<string, unknown> {
  const body: Record<string, unknown> = {
    date_range: params.date_range,
    location_ids: params.location_ids,
    bank_taxable: params.bank_taxable,
    cash_percent: params.cash_percent,
    consultation_amount: params.consultation_amount,
  };
  if (params.tax_percent !== undefined) body.tax_percent = params.tax_percent;
  if (params.max_invoices_per_day !== undefined) {
    body.max_invoices_per_day = params.max_invoices_per_day;
  }
  return body;
}

/** Build the legacy "MM/DD/YYYY - MM/DD/YYYY" string from ISO Y-m-d inputs. */
export function buildLegacyDateRange(fromIso: string, toIso: string): string {
  return `${formatLegacy(fromIso)} - ${formatLegacy(toIso)}`;
}

function formatLegacy(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${m}/${d}/${y}`;
}

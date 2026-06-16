import { api } from '../api';

/**
 * Inventory Reports client. Wraps the four sub-reports under
 * `/api/reports/inventory/*` plus the shared filters endpoint.
 *
 *   GET  /api/reports/inventory/filters       → centres + brands + doctors
 *   GET  /api/reports/inventory/doctors       → doctors narrowed to centres
 *   POST /api/reports/inventory/stock         → stock report (opening/in/out)
 *   POST /api/reports/inventory/sales         → orders + payment-mode totals
 *   POST /api/reports/inventory/doctor-sales  → sales grouped by doctor
 *   POST /api/reports/inventory/addition      → stock-IN events
 *   POST /api/reports/inventory/{type}/export → PDF / XLSX
 */

export type InventoryFilters = {
  locations: Array<{ id: number; name: string }>;
  brands: Array<{ id: number; name: string }>;
  doctors: Array<{ id: number; name: string }>;
};

export type InventoryReportType = 'stock' | 'sales' | 'doctor-sales' | 'addition';

export type StockRow = {
  product_name: string;
  opening_stock: number;
  addition: number;
  total_stock: number;
  sold_stock: number;
  remaining_stock: number;
};

export type SalesRow = {
  order_id: number;
  location_name: string;
  order_date: string | null;
  patient_id: number | null;
  patient_phone: string | null;
  purchased_by: string;
  product_name: string;
  quantity: string;
  payment_mode: number | null;
  total_revenue: number;
};

export type DoctorSalesProduct = {
  product_name: string;
  total_quantity: number;
  subtotal: number;
  order_dates: string[];
};

export type DoctorSalesRow = {
  doctor_name: string;
  grand_total: number;
  product_sales: DoctorSalesProduct[];
};

export type AdditionRow = {
  product_name: string;
  location_name: string;
  quantity: number;
  created_at: string | null;
};

type Meta = { count: number; elapsed_ms?: number };

export type StockResponse = { rows: StockRow[]; meta: Meta };
export type SalesResponse = {
  rows: SalesRow[];
  totals: { cash: number; card: number; bank_transfer: number; overall: number };
  meta: Meta;
};
export type DoctorSalesResponse = {
  rows: DoctorSalesRow[];
  totals: { overall: number };
  meta: Meta;
};
export type AdditionResponse = { rows: AdditionRow[]; meta: Meta };

type BaseRequest = {
  centre_id?: number[];
  date_range: string;
};

export type StockRequest = BaseRequest & { brand_id?: number | null };
export type SalesRequest = BaseRequest;
export type DoctorSalesRequest = BaseRequest & { doctor_id?: number | null };
export type AdditionRequest = BaseRequest & { brand_id?: number | null };

export async function fetchInventoryFilters(signal?: AbortSignal): Promise<InventoryFilters> {
  return api.get<InventoryFilters>('/api/reports/inventory/filters', { signal });
}

export async function fetchDoctorsForCentres(
  centreIds: number[],
  signal?: AbortSignal,
): Promise<Array<{ id: number; name: string }>> {
  const sp = new URLSearchParams();
  for (const id of centreIds) sp.append('centre_ids[]', String(id));
  const qs = sp.toString();
  const url = qs ? `/api/reports/inventory/doctors?${qs}` : '/api/reports/inventory/doctors';
  const data = await api.get<{ doctors: Array<{ id: number; name: string }> }>(url, { signal });
  return data.doctors ?? [];
}

export async function fetchStockReport(payload: StockRequest, signal?: AbortSignal): Promise<StockResponse> {
  return api.post<StockResponse>('/api/reports/inventory/stock', buildStockBody(payload), { signal });
}

export async function fetchSalesReport(payload: SalesRequest, signal?: AbortSignal): Promise<SalesResponse> {
  return api.post<SalesResponse>('/api/reports/inventory/sales', buildSalesBody(payload), { signal });
}

export async function fetchDoctorSalesReport(
  payload: DoctorSalesRequest,
  signal?: AbortSignal,
): Promise<DoctorSalesResponse> {
  return api.post<DoctorSalesResponse>(
    '/api/reports/inventory/doctor-sales',
    buildDoctorSalesBody(payload),
    { signal },
  );
}

export async function fetchAdditionReport(
  payload: AdditionRequest,
  signal?: AbortSignal,
): Promise<AdditionResponse> {
  return api.post<AdditionResponse>('/api/reports/inventory/addition', buildAdditionBody(payload), { signal });
}

export function buildDateRange(from: string, to: string): string {
  return `${from} - ${to}`;
}

export function buildStockExportBody(payload: StockRequest, format: 'pdf' | 'excel') {
  return { ...buildStockBody(payload), format };
}

export function buildSalesExportBody(payload: SalesRequest, format: 'pdf' | 'excel') {
  return { ...buildSalesBody(payload), format };
}

export function buildDoctorSalesExportBody(payload: DoctorSalesRequest, format: 'pdf' | 'excel') {
  return { ...buildDoctorSalesBody(payload), format };
}

export function buildAdditionExportBody(payload: AdditionRequest, format: 'pdf' | 'excel') {
  return { ...buildAdditionBody(payload), format };
}

function buildStockBody(p: StockRequest): Record<string, unknown> {
  const body: Record<string, unknown> = { date_range: p.date_range };
  if (p.centre_id && p.centre_id.length > 0) body.centre_id = p.centre_id;
  if (p.brand_id) body.brand_id = p.brand_id;
  return body;
}

function buildSalesBody(p: SalesRequest): Record<string, unknown> {
  const body: Record<string, unknown> = { date_range: p.date_range };
  if (p.centre_id && p.centre_id.length > 0) body.centre_id = p.centre_id;
  return body;
}

function buildDoctorSalesBody(p: DoctorSalesRequest): Record<string, unknown> {
  const body: Record<string, unknown> = { date_range: p.date_range };
  if (p.centre_id && p.centre_id.length > 0) body.centre_id = p.centre_id;
  if (p.doctor_id) body.doctor_id = p.doctor_id;
  return body;
}

function buildAdditionBody(p: AdditionRequest): Record<string, unknown> {
  const body: Record<string, unknown> = { date_range: p.date_range };
  if (p.centre_id && p.centre_id.length > 0) body.centre_id = p.centre_id;
  if (p.brand_id) body.brand_id = p.brand_id;
  return body;
}

export function paymentModeLabel(mode: number | null): string {
  switch (mode) {
    case 1: return 'Cash';
    case 2: return 'Card';
    case 3: return 'Bank transfer';
    default: return '—';
  }
}

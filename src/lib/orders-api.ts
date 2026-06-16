/**
 * Orders module API.
 *
 * Endpoints (verified against `Admin\OrdersController` + `OrderService`):
 *   POST   /api/orders/datatable                — paginated sales list
 *   POST   /api/orders/refund/datatable         — paginated refunds list
 *   GET    /api/orders/getproducts              — product picker for the sale form
 *   GET    /api/orders/getdiscounts             — discount picker
 *   GET    /api/orders/displayInvoice/{id}      — invoice page (Blade view)
 *   GET    /api/invoices/pdf/{id}/{download?}   — invoice PDF (download=1 forces download)
 *   POST   /api/get-employees                   — { location_id } → users
 *   POST   /api/get-doctors                     — doctors+FDM at a centre
 *   POST   /api/get-doctors-for-sales           — doctors filtered for sales
 *   POST   /api/get-centre-doctors              — doctors at a centre
 *   POST   /api/orders                          — store
 *   GET    /api/orders/{id}/edit                — edit prefill
 *   POST   /api/orders/update/{id}              — update
 *   GET    /api/orders/refund/{id}/detail       — refund detail
 *   POST   /api/orders/{id}/refund              — issue refund
 *   DELETE /api/orders/{id}                     — delete
 *   GET    /api/orders/check_membership         — membership check at order time
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export type LookupDict = Record<string, string>;

export interface OrderRow {
  id: number;
  /** Server flattens to centre/warehouse name. */
  order_have?: string;
  /** Server flattens 1 → "completed", 0 → "pending". */
  status: string | number | boolean;
  patient_id?: number | null;
  /** Flattened off the eager-loaded patient relation — also carries the
   * employee's name when `buyer_type === 'employee'` (server picks the
   * right source). */
  patient_name?: string | null;
  patient_phone?: string | null;
  /** 'patient' (default) or 'employee'. Drives the "Employee" badge in
   * the row and disables the patient-detail link for employee sales. */
  buyer_type?: 'patient' | 'employee';
  employee_id?: number | null;
  user_id?: number | null;
  location_id?: number | null;
  warehouse_id?: number | null;
  total?: number | string;
  total_price?: number | string;
  net_amount?: number | string;
  payment_mode?: string | number;
  sold_to?: string;
  doctor_id?: number | null;
  order_type?: string;
  created_at?: string | null;
  updated_at?: string | null;
  /** Flattened from `orderDetail[].product.name` — for the row's product summary cell. */
  product_names?: string[];
  [key: string]: unknown;
}

export interface OrderPermissions {
  manage?: boolean;
  create?: boolean;
  refund?: boolean;
  edit?: boolean;
  delete?: boolean;
  view?: boolean;
}

export interface OrderDatatableResponse {
  data: OrderRow[];
  meta: {
    field: string;
    page: number;
    pages: number;
    perpage: number;
    total: number;
    sort: string;
  };
  permissions?: OrderPermissions;
  filter_values?: {
    centres?: LookupDict;
    users?: Record<string, unknown>;
    products?: Record<string, unknown>;
    warehouse?: LookupDict;
  };
  active_filters?: Record<string, unknown>;
  status?: boolean;
  message?: string;
}

export interface OrderDatatableQuery {
  page: number;
  perpage: number;
  order_id?: string;
  patient_id?: number;
  /** Patient phone — backend does a LIKE %term% on `users.phone` via the
   *  patients relation. */
  phone?: string;
  user_id?: number;
  location_id?: number;
  warehouse_id?: number;
  product_id?: number;
  status?: string;
  /** "YYYY-MM-DD - YYYY-MM-DD" — same convention as products' created_at. */
  created_at?: string;
}

export function useOrdersDatatable(q: OrderDatatableQuery) {
  return useQuery({
    queryKey: [
      'orders',
      'datatable',
      q.page,
      q.perpage,
      q.order_id ?? '',
      q.patient_id ?? '',
      q.phone ?? '',
      q.user_id ?? '',
      q.location_id ?? '',
      q.warehouse_id ?? '',
      q.product_id ?? '',
      q.status ?? '',
      q.created_at ?? '',
    ],
    queryFn: () =>
      api.post<OrderDatatableResponse>(
        '/api/orders/datatable',
        {
          pagination: { page: q.page, perpage: q.perpage },
          query: {
            search: {
              order_id: q.order_id || undefined,
              patient_id: q.patient_id || undefined,
              phone: q.phone || undefined,
              user_id: q.user_id || undefined,
              location_id: q.location_id || undefined,
              warehouse_id: q.warehouse_id || undefined,
              product_id: q.product_id || undefined,
              status: q.status || undefined,
              created_at: q.created_at || undefined,
            },
          },
        },
        { raw: true },
      ),
  });
}

/* ────── Refunds datatable ────── */

export interface RefundRow {
  id: number;
  order_id?: number;
  order_have?: string;
  total?: number | string;
  reason?: string | null;
  patient_id?: number | null;
  patient_name?: string | null;
  location_id?: number | null;
  warehouse_id?: number | null;
  created_at?: string | null;
  [key: string]: unknown;
}

export interface RefundDatatableResponse {
  data: RefundRow[];
  meta: {
    field: string;
    page: number;
    pages: number;
    perpage: number;
    total: number;
    sort: string;
  };
  permissions?: { create?: boolean; delete?: boolean; manage?: boolean };
  filter_values?: OrderDatatableResponse['filter_values'];
  active_filters?: Record<string, unknown>;
}

export interface RefundDatatableQuery {
  page: number;
  perpage: number;
  order_id?: string;
  patient_id?: number;
  user_id?: number;
  location_id?: number;
  warehouse_id?: number;
  created_at?: string;
}

export function useRefundsDatatable(q: RefundDatatableQuery) {
  return useQuery({
    queryKey: [
      'refunds',
      'datatable',
      q.page,
      q.perpage,
      q.order_id ?? '',
      q.patient_id ?? '',
      q.user_id ?? '',
      q.location_id ?? '',
      q.warehouse_id ?? '',
      q.created_at ?? '',
    ],
    queryFn: () =>
      api.post<RefundDatatableResponse>(
        '/api/orders/refund/datatable',
        {
          pagination: { page: q.page, perpage: q.perpage },
          query: {
            search: {
              order_id: q.order_id || undefined,
              patient_id: q.patient_id || undefined,
              user_id: q.user_id || undefined,
              location_id: q.location_id || undefined,
              warehouse_id: q.warehouse_id || undefined,
              created_at: q.created_at || undefined,
            },
          },
        },
        { raw: true },
      ),
  });
}

/* ────── Order CRUD ────── */

export interface OrderProduct {
  id: number;
  name: string;
  sku?: string;
  /** Sale price effective at the requested location's inventory row. */
  sale_price?: number | string | null;
  /** Available qty (stock-ins minus prior sales) at the requested location. */
  available_quantity?: number;
  /** Source inventory row id — sent on order detail so the backend can
   *  deduct from this specific (product, location) pair. */
  inventory_id?: number;
  product_type?: string;
  location_id?: number;
  inventory_date?: string | null;
  [key: string]: unknown;
}

/**
 * Fetch the for-sale products carried by a specific centre, with their
 * location-effective sale price and the live available quantity. Backend
 * uses the legacy `from_id` query param (= location id) + `type=order`.
 * Returns an empty list when no location is supplied.
 */
export function useOrderProducts(locationId: number | null, enabled = true) {
  return useQuery({
    queryKey: ['orders', 'products', locationId ?? null],
    queryFn: () => {
      if (!locationId) return Promise.resolve({ products: [] as OrderProduct[] });
      const qs = `?from_id=${locationId}&type=order`;
      return api.get<{ products: OrderProduct[] }>(`/api/orders/getproducts${qs}`);
    },
    enabled: enabled && !!locationId,
    staleTime: 60_000,
  });
}

export interface OrderDiscount {
  id: number;
  name: string;
  amount: number | string;
}

export function useOrderDiscounts(enabled = true) {
  return useQuery({
    queryKey: ['orders', 'discounts'],
    queryFn: () => api.get<{ discounts: OrderDiscount[] }>('/api/orders/getdiscounts'),
    enabled,
    staleTime: 60_000,
  });
}

export interface OrderEditData {
  order: OrderRow & { details?: unknown[] };
  [key: string]: unknown;
}

export function useOrderEdit(id: number | null | undefined) {
  return useQuery({
    queryKey: ['orders', 'edit', id],
    queryFn: () => api.get<OrderEditData>(`/api/orders/${id}/edit`),
    enabled: !!id,
  });
}

export interface OrderStorePayload {
  patient_id?: number | null;
  /**
   * New-patient entry (ORDER-ONLY carve-out, 2026-06-01): when no
   * `patient_id` is selected for a patient sale, send `name` + `phone`
   * and the backend registers a proper, account-scoped patient (or
   * resolves an existing one by phone) — matching legacy crm2 so the
   * shared patient data stays consistent during coexistence. See
   * OrderService::createOrder + project_patient_creation_rule.
   */
  name?: string | null;
  phone?: string | null;
  doctor_id?: number | null;
  location_id?: number | null;
  warehouse_id?: number | null;
  payment_mode: string;
  sold_to: 'patient' | 'staff' | 'walkin';
  details: Array<{
    product_id: number;
    quantity: number;
    price: number;
    discount_id?: number | null;
  }>;
  [key: string]: unknown;
}

export function useStoreOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: OrderStorePayload) => api.post<number>('/api/orders', body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['orders', 'datatable'] });
      // A sale decrements stock, so the available quantity surfaced by the
      // order-create product list shifts. Forget every location's cached
      // list — the next open re-reads the live quantity.
      qc.invalidateQueries({ queryKey: ['orders', 'products'] });
    },
  });
}

export function useUpdateOrder(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: OrderStorePayload) =>
      api.post(`/api/orders/update/${id}`, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['orders', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['orders', 'edit', id] });
      // Editing an order re-runs the stock deduction/restore, moving
      // availability — drop the cached list.
      qc.invalidateQueries({ queryKey: ['orders', 'products'] });
    },
  });
}

export function useDeleteOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.delete(`/api/orders/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['orders', 'datatable'] });
      // Deleting an order restores its stock, so availability rolls
      // back — drop the cached list.
      qc.invalidateQueries({ queryKey: ['orders', 'products'] });
    },
  });
}

/* ────── Refund detail + create ────── */

export interface RefundDetailLine {
  id?: number;
  product_id?: number;
  product_name?: string;
  quantity?: number;
  refunded_quantity?: number;
  price?: number | string;
  total?: number | string;
  [key: string]: unknown;
}

export interface RefundDetailResponse {
  /** Backend wraps the refund detail under `data` (raw JSON, no envelope). */
  data?: {
    order?: OrderRow;
    details?: RefundDetailLine[];
    [key: string]: unknown;
  };
}

export function useOrderRefundDetail(orderId: number | null) {
  return useQuery({
    queryKey: ['orders', 'refund-detail', orderId],
    queryFn: () =>
      api.get<RefundDetailResponse>(
        `/api/orders/refund/${orderId}/detail`,
        { raw: true },
      ),
    enabled: !!orderId,
  });
}

export interface RefundLineInput {
  order_detail_id?: number;
  product_id: number;
  quantity: number;
  price: number | string;
  total?: number | string;
}

export interface RefundPayload {
  reason?: string;
  details: RefundLineInput[];
  [key: string]: unknown;
}

export function useIssueRefund(orderId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: RefundPayload) =>
      api.post(`/api/orders/${orderId}/refund`, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['orders', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['refunds', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['orders', 'refund-detail', orderId] });
      // A refund restores stock, shifting availability — drop the cached list.
      qc.invalidateQueries({ queryKey: ['orders', 'products'] });
    },
  });
}

/* ────── Personnel pickers ────── */

interface UserItem {
  id: number;
  name: string;
  [key: string]: unknown;
}

function makeLookup(path: string, queryKey: string) {
  return (locationId?: number | number[] | null, enabled = true) =>
    useQuery({
      queryKey: [queryKey, locationId ?? null],
      queryFn: () =>
        // These legacy endpoints respond with `{ users: ... }` at the top
        // level instead of the standard `{ success, data }` envelope, so
        // the default unwrap would resolve to null. `raw: true` bypasses
        // the unwrap and gives us the body verbatim.
        api.post<{ users: UserItem[] | Record<string, string> }>(
          path,
          { location_id: locationId ?? undefined },
          { raw: true },
        ),
      enabled,
      staleTime: 60_000,
    });
}

/* eslint-disable react-hooks/rules-of-hooks */
export const useEmployees = makeLookup('/api/get-employees', 'orders-employees');
export const useDoctorsWithFDM = makeLookup('/api/get-doctors', 'orders-doctors-fdm');
export const useDoctorsForSales = makeLookup(
  '/api/get-doctors-for-sales',
  'orders-doctors-for-sales',
);
export const useCentreDoctors = makeLookup('/api/get-centre-doctors', 'orders-centre-doctors');
/* eslint-enable react-hooks/rules-of-hooks */

/* ────── Membership check ────── */

// Shape mirrors OrderService::checkMembership (backend). Field names are the
// server's — read `has_active_membership` (NOT `has_membership`) and the flat
// `membership_*` fields, or the active-member badge + 10% discount preview
// never render.
export interface OrderMembershipCheck {
  has_active_membership?: boolean;
  membership_code?: string | null;
  membership_status?: string | null;
  membership_start_date?: string | null;
  membership_end_date?: string | null;
  membership_type_id?: number | null;
  membership_type?: string | null;
  [key: string]: unknown;
}

export function useCheckMembership(patientId: number | null) {
  return useQuery({
    queryKey: ['orders', 'check-membership', patientId],
    queryFn: () =>
      api.get<OrderMembershipCheck>(
        `/api/orders/check_membership?patient_id=${patientId}`,
      ),
    enabled: !!patientId,
  });
}


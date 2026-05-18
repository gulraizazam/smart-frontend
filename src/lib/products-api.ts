/**
 * Products module API — inventory management.
 *
 * Endpoints (verified against `Admin\ProductsController`):
 *   POST   /api/products/datatable          — paginated list
 *   GET    /api/products/create             — { centres, warehouse, brands } dicts
 *   POST   /api/products                    — store {name, brand_id, sku, sale_price?}
 *   GET    /api/products/{id}/edit          — { product, product_detail, quantity }
 *   PUT    /api/products/{id}/{detail}      — generic update (legacy `detail` segment is a no-op flag)
 *   POST   /api/products/status             — { id, status }
 *   DELETE /api/products/{id}               — delete (404s when child rows exist)
 *   POST   /api/products/save_allocate      — { product_id, location_id, quantity, sale_price }
 *   GET    /api/products/products/{id}      — { product, location } location-allocation tree
 *   GET    /api/products/{id}/saleprice     — fetch the product (sale-price form prefill)
 *   POST   /api/products/{id}/updatesaleprice — { sale_price }
 *   POST   /api/products/{id}/addstock      — { inventory_id, quantity, purchase_price, total_purchase_price }
 *   POST   /api/products/stock-detail/{id}  — Stock ledger rows
 *   POST   /api/products/inventory-detail/{id} — Inventory rows (qty per warehouse/centre)
 *   GET    /api/products/transfer-product/{inventoryId} — { product, centres, warehouse }
 *   POST   /api/products/transfer-product   — execute transfer
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export interface ProductRow {
  id: number;
  name: string;
  slug?: string;
  sku: string;
  /** Server flattens this to brand NAME for the datatable. */
  brand_id: string | number;
  product_type: string;
  /** Sale price flattened to "N/A" string when null. */
  sale_price: string | number;
  active?: boolean | number;
  status?: boolean | number;
  account_id?: number;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface ProductPermissions {
  active?: boolean;
  edit?: boolean;
  manage?: boolean;
  delete?: boolean;
  create?: boolean;
  sale_price?: boolean;
  add_stock?: boolean;
  stock_detail?: boolean;
  transfer_product?: boolean;
  log?: boolean;
}

export interface ProductDatatableResponse {
  data: ProductRow[];
  meta: {
    field: string;
    page: number;
    pages: number;
    perpage: number;
    total: number;
    sort: string;
  };
  permissions?: ProductPermissions;
  filter_values?: {
    brands?: Record<string, string>;
    centres?: Record<string, string>;
    warehouse?: Record<string, string>;
    status?: Record<string, string>;
  };
  active_filters?: Record<string, unknown>;
  status?: boolean;
  message?: string;
}

export interface ProductDatatableQuery {
  page: number;
  perpage: number;
  name?: string;
  brand_id?: number;
  centre_id?: number;
  warehouse_id?: number;
  status?: string;
  product_type?: string;
  /** Date range string in the legacy "YYYY-MM-DD - YYYY-MM-DD" format
   *  (single space + dash + space separator). Backend parses via
   *  ParsesDateRange::parseDateRangeForFilter. */
  created_at?: string;
}

export function useProductsDatatable(q: ProductDatatableQuery) {
  return useQuery({
    queryKey: [
      'products',
      'datatable',
      q.page,
      q.perpage,
      q.name ?? '',
      q.brand_id ?? '',
      q.centre_id ?? '',
      q.warehouse_id ?? '',
      q.status ?? '',
      q.product_type ?? '',
      q.created_at ?? '',
    ],
    queryFn: () =>
      api.post<ProductDatatableResponse>(
        '/api/products/datatable',
        {
          pagination: { page: q.page, perpage: q.perpage },
          query: {
            search: {
              name: q.name || undefined,
              brand_id: q.brand_id || undefined,
              centre_id: q.centre_id || undefined,
              warehouse_id: q.warehouse_id || undefined,
              status: q.status || undefined,
              product_type: q.product_type || undefined,
              created_at: q.created_at || undefined,
            },
          },
        },
        { raw: true },
      ),
  });
}

/* ────── Create/Edit form data ────── */

export type LookupDict = Record<string, string>;

export interface ProductCreateData {
  centres: LookupDict;
  warehouse: LookupDict;
  brands: LookupDict;
}

export function useProductCreateData(enabled = true) {
  return useQuery({
    queryKey: ['products', 'create'],
    queryFn: () => api.get<ProductCreateData>('/api/products/create'),
    enabled,
    staleTime: 5 * 60_000,
  });
}

export interface ProductEditData {
  product: {
    id: number;
    name: string;
    sku: string;
    brand_id: number;
    sale_price: number | string | null;
    purchase_price?: number | string | null;
    product_type: string;
    [key: string]: unknown;
  };
  product_detail: unknown[];
  quantity: { stock_quantity: number; stock_available: boolean };
}

export function useProductEdit(id: number | null | undefined) {
  return useQuery({
    queryKey: ['products', 'edit', id],
    queryFn: () => api.get<ProductEditData>(`/api/products/${id}/edit`),
    enabled: !!id,
  });
}

export interface ProductStorePayload {
  name: string;
  brand_id: number;
  sku: string;
  sale_price?: number | null;
  [key: string]: unknown;
}

export function useStoreProduct() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ProductStorePayload) => api.post('/api/products', body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['products', 'datatable'] }),
  });
}

/**
 * Product update — backend signature includes a numeric `{detail}` path
 * segment that the controller no-ops as a flag (legacy from when the
 * route differentiated sub-sections). We always send `detail=1`.
 */
export interface ProductUpdatePayload {
  name?: string;
  brand_id?: number;
  sku?: string;
  sale_price?: number | null;
  [key: string]: unknown;
}

export function useUpdateProduct(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ProductUpdatePayload) =>
      api.put(`/api/products/${id}/1`, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['products', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['products', 'edit', id] });
    },
  });
}

export function useDeleteProduct() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.delete(`/api/products/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['products', 'datatable'] }),
  });
}

export function useToggleProductStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: number; status: 0 | 1 }) =>
      api.post('/api/products/status', { id, status }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['products', 'datatable'] }),
  });
}

/* ────── Sale price ────── */

export function useProductSalePrice(id: number | null | undefined) {
  return useQuery({
    queryKey: ['products', 'sale-price', id],
    queryFn: () => api.get<ProductRow>(`/api/products/${id}/saleprice`),
    enabled: !!id,
  });
}

export function useUpdateProductSalePrice(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (sale_price: number) =>
      api.post(`/api/products/${id}/updatesaleprice`, { sale_price }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['products', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['products', 'sale-price', id] });
    },
  });
}

/* ────── Add stock ────── */

export interface AddStockPayload {
  /** Modern path — backend resolves the inventory at this centre and
   *  auto-allocates one when this is the product's first receipt. */
  centre_id?: number;
  /** Legacy path — supply when you already know the inventory row id.
   *  Modern callers can leave this off and let the backend resolve via
   *  centre_id. */
  inventory_id?: number;
  /** Required only on first allocation (when no inventory exists at the
   *  chosen centre yet). Sets the customer-facing sale price; subsequent
   *  receipts at the same centre don't touch sale price. */
  sale_price?: number;
  quantity: number;
  purchase_price: number;
  total_purchase_price: number;
}

export function useAddProductStock(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AddStockPayload) =>
      api.post(`/api/products/${id}/addstock`, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['products', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['products', 'stock-detail', id] });
      qc.invalidateQueries({ queryKey: ['products', 'inventory-detail', id] });
      // A new FIFO batch (or a refreshed centre sale price) changes the
      // price the order-create dialog previews for this product. Forget
      // the cached order-products list so it re-derives the live price.
      qc.invalidateQueries({ queryKey: ['orders', 'products'] });
    },
  });
}

/* ────── Stock & Inventory detail ────── */

export interface StockDetailRow {
  id: number;
  product_id: number;
  quantity: number;
  stock_type?: string;
  location_id?: number | null;
  warehouse_id?: number | null;
  product_detail_id?: number | null;
  created_at?: string | null;
  product?: { id: number; name: string } | null;
  [key: string]: unknown;
}

export interface InventoryDetailRow {
  id: number;
  product_id: number;
  location_id: number | null;
  warehouse_id: number | null;
  quantity: number;
  sale_price: number | string | null;
  is_saleable?: boolean | number;
  created_at?: string | null;
  product?: { id: number; name: string } | null;
  warehouse?: { id: number; name: string } | null;
  centre?: { id: number; name: string } | null;
  [key: string]: unknown;
}

export interface PaginatedDetailResponse<T> {
  data: T[];
  meta: {
    field: string;
    page: number;
    pages: number;
    perpage: number;
    total: number;
    sort: string;
  };
}

export function useProductStockDetail(id: number | null) {
  return useQuery({
    queryKey: ['products', 'stock-detail', id],
    queryFn: () =>
      api.post<PaginatedDetailResponse<StockDetailRow>>(
        `/api/products/stock-detail/${id}`,
        {},
        { raw: true },
      ),
    enabled: !!id,
  });
}

export function useProductInventoryDetail(id: number | null) {
  return useQuery({
    queryKey: ['products', 'inventory-detail', id],
    queryFn: () =>
      api.post<PaginatedDetailResponse<InventoryDetailRow>>(
        `/api/products/inventory-detail/${id}`,
        {},
        { raw: true },
      ),
    enabled: !!id,
  });
}

/* ────── FIFO batches ────── */

export interface ProductBatchRow {
  batch_id: number;
  location_id: number | null;
  location_name: string | null;
  warehouse_id: number | null;
  warehouse_name: string | null;
  received_quantity: number;
  remaining_quantity: number;
  sale_price: number;
  received_at: string | null;
}

/**
 * FIFO batches for a product. Each row is a `stocks` IN entry with
 * `remaining_quantity > 0`, ordered oldest-first within each location —
 * the same order the order-create FIFO consumer will draw from. Useful
 * for showing operators which batch a future sale will deplete and at
 * what price.
 */
export function useProductBatches(id: number | null) {
  return useQuery({
    queryKey: ['products', 'batches', id],
    queryFn: () =>
      api.get<{ data: ProductBatchRow[] }>(`/api/products/${id}/batches`, { raw: true }),
    enabled: !!id,
  });
}

/* ────── Allocation ────── */

export interface LocationTreeChild {
  id: number;
  name: string;
  slug?: string;
}

export interface LocationTreeNode {
  id: number;
  name: string;
  optgroup: string;
  children: Record<string, LocationTreeChild>;
}

export interface ProductAllocationResponse {
  product: ProductRow;
  location: Record<string, LocationTreeNode>;
}

export function useProductLocationAllocation(id: number | null | undefined) {
  return useQuery({
    queryKey: ['products', 'allocation', id],
    queryFn: () =>
      api.get<ProductAllocationResponse>(`/api/products/products/${id}`),
    enabled: !!id,
  });
}

export interface SaveAllocatePayload {
  product_id: number;
  location_id: number;
  quantity: number;
  sale_price: number;
}

export function useSaveProductAllocation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveAllocatePayload) =>
      api.post('/api/products/save_allocate', body),
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: ['products', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['products', 'allocation', variables.product_id] });
      qc.invalidateQueries({ queryKey: ['products', 'inventory-detail', variables.product_id] });
      // Allocating stock to a centre adds a FIFO batch there — the
      // order-create price preview for that product changes.
      qc.invalidateQueries({ queryKey: ['orders', 'products'] });
    },
  });
}

/* ────── Transfer ────── */

export interface TransferProductData {
  product: {
    id: number;
    name: string;
    sku: string;
    warehouse_id: number | null;
    location_id: number | null;
    quantity: number;
    [key: string]: unknown;
  };
  centres: LookupDict;
  warehouse: LookupDict;
}

export function useTransferProductData(inventoryId: number | null) {
  return useQuery({
    queryKey: ['products', 'transfer-data', inventoryId],
    queryFn: () =>
      api.get<TransferProductData>(
        `/api/products/transfer-product/${inventoryId}`,
      ),
    enabled: !!inventoryId,
  });
}

export interface TransferProductPayload {
  product_id: number;
  quantity: number;
  /** "in_warehouse" — destination is a warehouse; otherwise "in_branch". */
  product_type_option_to: 'in_warehouse' | 'in_branch';
  from_warehouse_id?: number | null;
  from_location_id?: number | null;
  to_warehouse_id?: number | null;
  to_location_id?: number | null;
}

export function useTransferProduct() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: TransferProductPayload) =>
      api.post('/api/products/transfer-product', body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['products', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['products', 'inventory-detail'] });
      qc.invalidateQueries({ queryKey: ['products', 'stock-detail'] });
      // Transferring stock moves FIFO batches between centres, changing
      // the order-create price/availability at both ends.
      qc.invalidateQueries({ queryKey: ['orders', 'products'] });
    },
  });
}

/* ────── Bulk delete (legacy datatable hook) ────── */

export function useBulkDeleteProducts() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: number[]) =>
      api.post(
        '/api/products/datatable',
        { query: { search: { delete: ids.join(',') } } },
        { raw: true },
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['products', 'datatable'] }),
  });
}

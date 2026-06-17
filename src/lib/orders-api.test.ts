import type { ReactNode } from 'react';
import { createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { api } from '@/lib/api';
import {
  useCentreDoctors,
  useCheckMembership,
  useDeleteOrder,
  useDoctorsForSales,
  useDoctorsWithFDM,
  useEmployees,
  useIssueRefund,
  useOrderDiscounts,
  useOrderEdit,
  useOrderProducts,
  useOrderRefundDetail,
  useOrdersDatatable,
  useRefundsDatatable,
  useStoreOrder,
  useUpdateOrder,
} from './orders-api';
import {
  useAddProductStock,
  useSaveProductAllocation,
  useTransferProduct,
} from './products-api';

// orders-api / products-api import { ApiError, api } from '@/lib/api'.
// Keep ApiError real so instanceof checks elsewhere stay valid; stub
// only the network surface.
vi.mock('@/lib/api', async (importActual) => {
  const actual = await importActual<typeof import('./api')>();
  return {
    ...actual,
    api: {
      get: vi.fn().mockResolvedValue({}),
      post: vi.fn().mockResolvedValue(1),
      delete: vi.fn().mockResolvedValue(undefined),
    },
  };
});

function makeWrapper() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const spy = vi.spyOn(qc, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: qc }, children);
  return { wrapper, spy, qc };
}

/** True if any invalidateQueries call targeted the order-products list. */
function invalidatedOrderProducts(spy: ReturnType<typeof vi.spyOn>): boolean {
  return spy.mock.calls.some(
    ([arg]: [unknown]) =>
      arg != null &&
      typeof arg === 'object' &&
      'queryKey' in arg &&
      Array.isArray((arg as { queryKey: unknown }).queryKey) &&
      (arg as { queryKey: unknown[] }).queryKey[0] === 'orders' &&
      (arg as { queryKey: unknown[] }).queryKey[1] === 'products',
  );
}

afterEach(() => vi.clearAllMocks());

describe('order-products cache invalidation', () => {
  // Regression: the order-create dialog previewed a stale FIFO price
  // (e.g. 1500 from a depleted batch) because no stock-mutating
  // operation forgot the cached ['orders','products', loc] list. Every
  // write that shifts the next FIFO batch must invalidate it.

  it('useStoreOrder forgets the order-products list after a sale', async () => {
    const { wrapper, spy } = makeWrapper();
    const { result } = renderHook(() => useStoreOrder(), { wrapper });

    await result.current.mutateAsync({
      payment_mode: '1',
      sold_to: 'patient',
      details: [],
    });

    await waitFor(() => expect(invalidatedOrderProducts(spy)).toBe(true));
  });

  it('useUpdateOrder forgets the order-products list after an edit', async () => {
    const { wrapper, spy } = makeWrapper();
    const { result } = renderHook(() => useUpdateOrder(7), { wrapper });

    await result.current.mutateAsync({
      payment_mode: '1',
      sold_to: 'patient',
      details: [],
    });

    await waitFor(() => expect(invalidatedOrderProducts(spy)).toBe(true));
  });

  it('useDeleteOrder forgets the order-products list after a delete', async () => {
    const { wrapper, spy } = makeWrapper();
    const { result } = renderHook(() => useDeleteOrder(), { wrapper });

    await result.current.mutateAsync(42);

    await waitFor(() => expect(invalidatedOrderProducts(spy)).toBe(true));
  });

  it('useIssueRefund forgets the order-products list after a refund', async () => {
    const { wrapper, spy } = makeWrapper();
    const { result } = renderHook(() => useIssueRefund(9), { wrapper });

    await result.current.mutateAsync({} as Parameters<typeof result.current.mutateAsync>[0]);

    await waitFor(() => expect(invalidatedOrderProducts(spy)).toBe(true));
  });

  it('useAddProductStock forgets the order-products list after a new batch', async () => {
    const { wrapper, spy } = makeWrapper();
    const { result } = renderHook(() => useAddProductStock(3), { wrapper });

    await result.current.mutateAsync({
      centre_id: 2,
      quantity: 15,
      purchase_price: 100,
      total_purchase_price: 1500,
      sale_price: 2000,
    });

    await waitFor(() => expect(invalidatedOrderProducts(spy)).toBe(true));
  });

  it('useSaveProductAllocation forgets the order-products list', async () => {
    const { wrapper, spy } = makeWrapper();
    const { result } = renderHook(() => useSaveProductAllocation(), { wrapper });

    await result.current.mutateAsync({
      product_id: 3,
      location_id: 2,
      quantity: 10,
      sale_price: 2000,
    });

    await waitFor(() => expect(invalidatedOrderProducts(spy)).toBe(true));
  });

  it('useTransferProduct forgets the order-products list', async () => {
    const { wrapper, spy } = makeWrapper();
    const { result } = renderHook(() => useTransferProduct(), { wrapper });

    await result.current.mutateAsync({
      product_id: 3,
      quantity: 5,
      product_type_option_to: 'in_branch',
      from_location_id: 2,
      to_location_id: 4,
    });

    await waitFor(() => expect(invalidatedOrderProducts(spy)).toBe(true));
  });
});

/**
 * Wire contracts for the order mutations: the exact endpoint each hook
 * hits and the exact caches it refreshes on success. The legacy routes
 * are odd on purpose (`/api/orders/update/{id}` POST twin, refund nested
 * under the order) — a typo'd path or a dropped invalidation key fails
 * silently in dev (the mock still resolves), so both are pinned here.
 */
describe('order mutation wire contracts', () => {
  it('useStoreOrder POSTs /api/orders and refreshes the orders datatable', async () => {
    const { wrapper, spy } = makeWrapper();
    const { result } = renderHook(() => useStoreOrder(), { wrapper });
    const body = { payment_mode: '1', sold_to: 'patient' as const, details: [] };

    await result.current.mutateAsync(body);

    expect(api.post).toHaveBeenCalledWith('/api/orders', body);
    await waitFor(() =>
      expect(spy).toHaveBeenCalledWith({ queryKey: ['orders', 'datatable'] }),
    );
  });

  it('useStoreOrder forwards a patient sale by patient_id and never name/phone', async () => {
    // Post-carve-out wire contract (2026-06-17): a patient order references an
    // ALREADY-REGISTERED patient_id. The order-time name+phone registration
    // carve-out was retired (those fields were removed from OrderStorePayload),
    // so the body must carry patient_id and no name/phone — the server 422s a
    // patient sale without patient_id. See project_patient_creation_rule.
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useStoreOrder(), { wrapper });
    const body = {
      payment_mode: '1',
      sold_to: 'patient' as const,
      patient_id: 777,
      details: [],
    };

    await result.current.mutateAsync(body);

    expect(api.post).toHaveBeenCalledWith('/api/orders', body);
    const sent = vi.mocked(api.post).mock.calls[0][1] as Record<string, unknown>;
    expect(sent.patient_id).toBe(777);
    expect('name' in sent).toBe(false);
    expect('phone' in sent).toBe(false);
  });

  it("useUpdateOrder POSTs /api/orders/update/{id} and refreshes the list plus that order's edit cache", async () => {
    const { wrapper, spy } = makeWrapper();
    const { result } = renderHook(() => useUpdateOrder(7), { wrapper });
    const body = { payment_mode: '1', sold_to: 'patient' as const, details: [] };

    await result.current.mutateAsync(body);

    expect(api.post).toHaveBeenCalledWith('/api/orders/update/7', body);
    await waitFor(() => {
      expect(spy).toHaveBeenCalledWith({ queryKey: ['orders', 'datatable'] });
      expect(spy).toHaveBeenCalledWith({ queryKey: ['orders', 'edit', 7] });
    });
  });

  it('useDeleteOrder DELETEs /api/orders/{id} and refreshes the orders datatable', async () => {
    const { wrapper, spy } = makeWrapper();
    const { result } = renderHook(() => useDeleteOrder(), { wrapper });

    await result.current.mutateAsync(42);

    expect(api.delete).toHaveBeenCalledWith('/api/orders/42');
    await waitFor(() =>
      expect(spy).toHaveBeenCalledWith({ queryKey: ['orders', 'datatable'] }),
    );
  });

  it('useIssueRefund POSTs /api/orders/{id}/refund and refreshes orders, refunds and the refund detail', async () => {
    const { wrapper, spy } = makeWrapper();
    const { result } = renderHook(() => useIssueRefund(9), { wrapper });
    const body = { reason: 'damaged', details: [] };

    await result.current.mutateAsync(body);

    expect(api.post).toHaveBeenCalledWith('/api/orders/9/refund', body);
    await waitFor(() => {
      expect(spy).toHaveBeenCalledWith({ queryKey: ['orders', 'datatable'] });
      expect(spy).toHaveBeenCalledWith({ queryKey: ['refunds', 'datatable'] });
      expect(spy).toHaveBeenCalledWith({ queryKey: ['orders', 'refund-detail', 9] });
    });
  });
});

/**
 * The four personnel pickers are factory-built (`makeLookup`) around
 * legacy endpoints that respond WITHOUT the standard envelope — each
 * must POST its own path with `raw: true` and cache under its own key
 * (a shared/blank key would cross-pollinate doctor lists between
 * pickers).
 */
describe('personnel lookup hooks', () => {
  const lookups: Array<
    [string, (locationId?: number | number[] | null) => unknown, string, string]
  > = [
    ['useEmployees', useEmployees, '/api/get-employees', 'orders-employees'],
    ['useDoctorsWithFDM', useDoctorsWithFDM, '/api/get-doctors', 'orders-doctors-fdm'],
    ['useDoctorsForSales', useDoctorsForSales, '/api/get-doctors-for-sales', 'orders-doctors-for-sales'],
    ['useCentreDoctors', useCentreDoctors, '/api/get-centre-doctors', 'orders-centre-doctors'],
  ];

  it.each(lookups)('%s POSTs its endpoint raw and caches under its own key', async (_name, hook, path, key) => {
    const { wrapper, qc } = makeWrapper();
    renderHook(() => hook(46), { wrapper });

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(path, { location_id: 46 }, { raw: true }),
    );
    expect(qc.getQueryCache().find({ queryKey: [key, 46] })).toBeDefined();
  });
});

/**
 * Query-hook wire contracts: exact endpoint, exact body shape (legacy
 * `pagination` + `query.search` nesting, raw envelope) and a cache key
 * that varies with every filter — a key that misses a filter serves
 * stale rows when only that filter changes.
 */
describe('order query hooks', () => {
  it('useOrdersDatatable POSTs the full search payload raw and keys the cache by every filter', async () => {
    const { wrapper, qc } = makeWrapper();
    const q = {
      page: 2,
      perpage: 50,
      order_id: '77',
      patient_id: 5,
      phone: '0300',
      user_id: 9,
      location_id: 46,
      warehouse_id: 3,
      product_id: 12,
      status: 'completed',
      created_at: '2026-06-01 - 2026-06-09',
    };
    const { result } = renderHook(() => useOrdersDatatable(q), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.post).toHaveBeenCalledWith(
      '/api/orders/datatable',
      {
        pagination: { page: 2, perpage: 50 },
        query: {
          search: {
            order_id: '77',
            patient_id: 5,
            phone: '0300',
            user_id: 9,
            location_id: 46,
            warehouse_id: 3,
            product_id: 12,
            status: 'completed',
            created_at: '2026-06-01 - 2026-06-09',
          },
        },
      },
      { raw: true },
    );
    expect(
      qc.getQueryCache().find({
        queryKey: ['orders', 'datatable', 2, 50, '77', 5, '0300', 9, 46, 3, 12, 'completed', '2026-06-01 - 2026-06-09'],
      }),
    ).toBeDefined();
  });

  it('useOrdersDatatable drops empty filters from the search body (undefined, not "")', async () => {
    const { wrapper } = makeWrapper();
    renderHook(() => useOrdersDatatable({ page: 1, perpage: 10, order_id: '' }), { wrapper });

    await waitFor(() => expect(api.post).toHaveBeenCalled());
    const body = vi.mocked(api.post).mock.calls[0][1] as {
      query: { search: Record<string, unknown> };
    };
    expect(body.query.search.order_id).toBeUndefined();
  });

  it('useRefundsDatatable POSTs /api/orders/refund/datatable raw and keys the cache by every filter', async () => {
    const { wrapper, qc } = makeWrapper();
    const q = { page: 1, perpage: 25, order_id: '88', patient_id: 6, user_id: 2, location_id: 46, warehouse_id: 1, created_at: '2026-06-01 - 2026-06-09' };
    const { result } = renderHook(() => useRefundsDatatable(q), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.post).toHaveBeenCalledWith(
      '/api/orders/refund/datatable',
      {
        pagination: { page: 1, perpage: 25 },
        query: {
          search: { order_id: '88', patient_id: 6, user_id: 2, location_id: 46, warehouse_id: 1, created_at: '2026-06-01 - 2026-06-09' },
        },
      },
      { raw: true },
    );
    expect(
      qc.getQueryCache().find({
        queryKey: ['refunds', 'datatable', 1, 25, '88', 6, 2, 46, 1, '2026-06-01 - 2026-06-09'],
      }),
    ).toBeDefined();
  });

  it('useOrderProducts GETs the centre product list with the legacy from_id + type=order params', async () => {
    const { wrapper } = makeWrapper();
    vi.mocked(api.get).mockResolvedValueOnce({ products: [] });
    const { result } = renderHook(() => useOrderProducts(46), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.get).toHaveBeenCalledWith('/api/orders/getproducts?from_id=46&type=order');
  });

  it('useOrderProducts stays idle (no request) without a location', () => {
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useOrderProducts(null), { wrapper });

    expect(result.current.fetchStatus).toBe('idle');
    expect(api.get).not.toHaveBeenCalled();
  });

  it('useOrderDiscounts GETs /api/orders/getdiscounts', async () => {
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useOrderDiscounts(), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.get).toHaveBeenCalledWith('/api/orders/getdiscounts');
  });

  it('useOrderEdit GETs /api/orders/{id}/edit only when an id is present', async () => {
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useOrderEdit(3), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.get).toHaveBeenCalledWith('/api/orders/3/edit');

    const { result: disabled } = renderHook(() => useOrderEdit(null), { wrapper });
    expect(disabled.current.fetchStatus).toBe('idle');
  });

  it('useOrderRefundDetail GETs the refund detail raw (no envelope on this legacy route)', async () => {
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useOrderRefundDetail(4), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.get).toHaveBeenCalledWith('/api/orders/refund/4/detail', { raw: true });
  });

  it('useCheckMembership GETs check_membership with the patient id in the query string', async () => {
    const { wrapper } = makeWrapper();
    const { result } = renderHook(() => useCheckMembership(11), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.get).toHaveBeenCalledWith('/api/orders/check_membership?patient_id=11');
  });
});

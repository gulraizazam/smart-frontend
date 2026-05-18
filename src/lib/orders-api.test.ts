import type { ReactNode } from 'react';
import { createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useDeleteOrder, useIssueRefund, useStoreOrder, useUpdateOrder } from './orders-api';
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
  return { wrapper, spy };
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

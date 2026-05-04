import { api } from './api';

/**
 * Wrong-conversions safety net — SPA-side API helpers.
 *
 * Backs the `/wrong-conversions` page (replacement for the legacy
 * /admin/wrong-conversions Blade view). The auto-revert pipeline in
 * `ConversionStateService::revertIfNeeded` covers the canonical
 * refund / payment-delete / plan-delete paths, but cannot catch
 * historical rows or out-of-band edits — finance uses this list to
 * scrub the rest.
 *
 * Endpoints:
 *   GET  /api/wrong-conversions?date=YYYY-MM-DD
 *   POST /api/wrong-conversions/{id}/reset
 *   POST /api/wrong-conversions/reset-all   { ids: number[] }
 */

export type WrongConversionRow = {
  id: number;
  patient: { id: number | null; name: string | null; phone: string | null };
  service: { id: number | null; name: string | null };
  location: { id: number | null; name: string | null };
  doctor: { id: number | null; name: string | null };
  scheduled_date: string | null;
  converted_at: string | null;
};

export type WrongConversionsResponse = {
  date: string;
  total_converted: number;
  valid_count: number;
  invalid_count: number;
  arrived_status_id: number | null;
  appointments: WrongConversionRow[];
};

export async function fetchWrongConversions(
  date: string,
  signal?: AbortSignal,
): Promise<WrongConversionsResponse> {
  const sp = new URLSearchParams({ date });
  return api.get<WrongConversionsResponse>(`/api/wrong-conversions?${sp.toString()}`, { signal });
}

export async function resetWrongConversion(id: number): Promise<{ appointment_id: number }> {
  return api.post<{ appointment_id: number }>(`/api/wrong-conversions/${id}/reset`);
}

export async function resetWrongConversions(ids: number[]): Promise<{ reset_ids: number[] }> {
  return api.post<{ reset_ids: number[] }>(`/api/wrong-conversions/reset-all`, { ids });
}

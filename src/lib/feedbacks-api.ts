/**
 * Doctor Ratings (feedback) management API.
 *
 * Backend (FeedbackController, verified):
 *   POST   /api/feedbacks/datatable              — paginated list
 *   GET    /api/feedbacks/available-treatments    — { patient_id } → completed treatments w/o feedback
 *   POST   /api/feedbacks                         — create { treatment, rating }
 *   PUT    /api/feedbacks/{id}                     — update { rating }
 *   DELETE /api/feedbacks/{id}                     — delete
 *
 * Feedback is tied to a completed treatment (one per appointment — DB unique
 * on appointment_id), so "add" picks a patient's eligible treatment.
 *
 * Note: the backend still accepts an optional `comment` (kept for crm2 on the
 * shared DB), but crm3 no longer collects it — it went unused across every
 * recorded feedback, so the UI captures the rating only.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export interface FeedbackRow {
  id: number;
  /** Note: backend key is misspelled `paient_*` — kept verbatim. */
  paient_id: number | null;
  paient_name: string | null;
  phone?: string | null;
  service_id: number | string;
  service: string;
  treatment: string;
  doctor: string;
  location: string;
  rating: number | string;
  comment: string;
  created_at: string | null;
  created_by: string;
}

export interface FeedbackPermissions {
  edit?: boolean;
  delete?: boolean;
  create?: boolean;
}

export interface FeedbackDatatableResponse {
  data: FeedbackRow[];
  meta: { field: string; page: number; pages: number; perpage: number; total: number };
  permissions?: FeedbackPermissions;
  [key: string]: unknown;
}

export interface FeedbacksDatatableQuery {
  page: number;
  perpage: number;
  patientId?: number | null;
  doctorId?: number | null;
  locationId?: number | null;
  /** Date range as "YYYY-MM-DD - YYYY-MM-DD". */
  createdAt?: string | null;
}

export function useFeedbacksDatatable(q: FeedbacksDatatableQuery) {
  // `filter: 'filter'` tells the legacy datatable to apply exactly the fields
  // present and clear any previously-saved ones — explicit, no surprise
  // persistence. Filters live under query.search (KTDatatable shape).
  const search: Record<string, unknown> = { filter: 'filter' };
  if (q.patientId) search.patient_id = q.patientId;
  if (q.doctorId) search.doctor_id = q.doctorId;
  if (q.locationId) search.location_id = q.locationId;
  if (q.createdAt) search.created_at = q.createdAt;

  return useQuery({
    queryKey: [
      'feedbacks',
      'datatable',
      q.page,
      q.perpage,
      q.patientId ?? '',
      q.doctorId ?? '',
      q.locationId ?? '',
      q.createdAt ?? '',
    ],
    queryFn: () =>
      api.post<FeedbackDatatableResponse>(
        '/api/feedbacks/datatable',
        { pagination: { page: q.page, perpage: q.perpage }, query: { search } },
        { raw: true },
      ),
  });
}

export interface AvailableTreatment {
  id: number;
  service_name: string;
  scheduled_date: string | null;
}

export function useAvailableTreatments(patientId: number | null, enabled = true) {
  return useQuery({
    queryKey: ['feedbacks', 'available-treatments', patientId],
    queryFn: () =>
      api.get<{ treatments: AvailableTreatment[] }>(
        `/api/feedbacks/available-treatments?patient_id=${patientId}`,
        // Endpoint returns a plain { treatments: [...] } (no { data } envelope),
        // so bypass the unwrap — otherwise api.get returns null and the picker
        // shows nothing.
        { raw: true },
      ),
    enabled: enabled && !!patientId,
    staleTime: 30_000,
  });
}

export function useStoreFeedback() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { treatment: number; rating: number }) =>
      api.post('/api/feedbacks', body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['feedbacks', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['feedbacks', 'available-treatments'] });
    },
  });
}

export function useUpdateFeedback() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: number; rating: number }) =>
      api.put(`/api/feedbacks/${id}`, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['feedbacks', 'datatable'] }),
  });
}

export function useDeleteFeedback() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.delete(`/api/feedbacks/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['feedbacks', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['feedbacks', 'available-treatments'] });
    },
  });
}

/**
 * Centre targets wire format.
 *
 *   GET    /api/centre_targets                 → CentreTargetsIndexResponse
 *   GET    /api/centre_targets/form-data       → { months, years }
 *   POST   /api/centre_targets/centres         → LoadCentresResponse   body: { month, year }
 *   POST   /api/centre_targets/create          → {} (upsert by month+year+account)
 *   GET    /api/centre_targets/{id}            → CentreTarget (loaded with meta + locations)
 *   PATCH  /api/centre_targets/{id}            → CentreTarget
 *   DELETE /api/centre_targets/{id}            → {}  (soft-delete + cascade)
 */

export type CentreTargetCentre = {
  location_id: number;
  location_name: string | null;
  target_amount: number;
};

export type CentreTarget = {
  id: number;
  year: number | null;
  month: number | null;
  month_name: string | null;
  working_days: number | null;
  total_target_amount?: number;
  centres?: CentreTargetCentre[];
  created_at?: string;
  updated_at?: string;
};

export type CentreTargetsIndexResponse = {
  items: CentreTarget[];
  meta: {
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
  };
};

export type CentreTargetFormData = {
  months: { id: number; name: string }[];
  years: number[];
};

export type LoadCentresResponse = {
  center_target_status: 0 | 1;
  center_target_working_days: number;
  target_location: Record<
    string,
    { location_id: number; location_name: string; target_amount: number | string }
  >;
};

export type CentreTargetFormPayload = {
  month: number;
  year: number;
  working_days?: number | null;
  target_amount: Record<string, number>;
};

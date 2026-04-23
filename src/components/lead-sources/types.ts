/**
 * Lead sources wire format (new envelope endpoints).
 *
 *   GET    /api/lead_sources                 → LeadSourcesIndexResponse
 *   GET    /api/lead_sources/dropdown        → { id, name }[]
 *   GET    /api/lead_sources/sorted          → LeadSource[]   (ordered)
 *   POST   /api/lead_sources/sort            → {}             body: { item_ids: number[] }
 *   POST   /api/lead_sources/create          → LeadSource     body: LeadSourceFormPayload
 *   GET    /api/lead_sources/{id}            → LeadSource
 *   PATCH  /api/lead_sources/{id}            → LeadSource     body: Partial<LeadSourceFormPayload>
 *   PATCH  /api/lead_sources/{id}/status     → LeadSource     body: { status: 0 | 1 }
 */

export type LeadSource = {
  id: number;
  name: string;
  active: boolean;
  sort_number: number | null;
  created_at?: string;
  updated_at?: string;
};

export type LeadSourcesIndexResponse = {
  items: LeadSource[];
  meta: {
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
  };
};

export type LeadSourceDropdownItem = {
  id: number;
  name: string;
};

export type LeadSourceFormPayload = {
  name: string;
  active?: 0 | 1;
};

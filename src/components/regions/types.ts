/**
 * Regions wire format.
 *
 *   GET    /api/regions                   → RegionsIndexResponse
 *   GET    /api/regions/dropdown          → { id, name }[]
 *   GET    /api/regions/sorted            → Region[]      (ordered)
 *   POST   /api/regions/sort              → {}            body: { item_ids: number[] }
 *   POST   /api/regions                   → Region        body: { name, active? }
 *   GET    /api/regions/{id}              → Region
 *   PATCH  /api/regions/{id}              → Region        body: { name?, active? }
 *   PATCH  /api/regions/{id}/status       → Region        body: { status: 0 | 1 }
 *   DELETE /api/regions/{id}              → {}
 */

export type Region = {
  id: number;
  name: string;
  slug: 'all' | 'custom' | string;
  is_root: boolean;
  active: boolean;
  sort_number: number | null;
  locations_count?: number;
  active_locations_count?: number;
  created_at?: string;
  updated_at?: string;
};

export type RegionsIndexResponse = {
  items: Region[];
  meta: {
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
  };
};

export type RegionFormPayload = {
  name: string;
  active?: 0 | 1;
};

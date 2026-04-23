/**
 * Cities wire format.
 *
 *   GET    /api/cities                    → CitiesIndexResponse
 *   GET    /api/cities/dropdown           → { id, name, region_id }[]
 *   GET    /api/cities/sorted             → City[]      (ordered)
 *   POST   /api/cities/sort               → {}          body: { item_ids: number[] }
 *   POST   /api/cities/create             → City        body: CityFormPayload
 *   GET    /api/cities/{id}               → City
 *   PATCH  /api/cities/{id}               → City        body: Partial<CityFormPayload>
 *   PATCH  /api/cities/{id}/status        → City        body: { status: 0 | 1 }
 */

export type City = {
  id: number;
  name: string;
  region_id: number;
  region_name?: string;
  active: boolean;
  is_featured: boolean;
  sort_number: number | null;
  towns_count?: number;
  active_towns_count?: number;
  locations_count?: number;
  active_locations_count?: number;
  created_at?: string;
  updated_at?: string;
};

export type CitiesIndexResponse = {
  items: City[];
  meta: {
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
  };
};

export type CityDropdownItem = {
  id: number;
  name: string;
  region_id: number;
};

export type CityFormPayload = {
  name: string;
  region_id: number;
  active?: 0 | 1;
  is_featured?: 0 | 1;
};

/**
 * Towns wire format.
 *
 *   GET    /api/towns                    → TownsIndexResponse
 *   GET    /api/towns/dropdown           → { id, name, city_id }[]
 *   POST   /api/towns/create             → Town        body: TownFormPayload
 *   GET    /api/towns/{id}               → Town
 *   PATCH  /api/towns/{id}               → Town        body: Partial<TownFormPayload>
 *   PATCH  /api/towns/{id}/status        → Town        body: { status: 0 | 1 }
 */

export type Town = {
  id: number;
  name: string;
  city_id: number;
  city_name?: string;
  region_id?: number;
  region_name?: string;
  active: boolean;
  locations_count?: number;
  active_locations_count?: number;
  created_at?: string;
  updated_at?: string;
};

export type TownsIndexResponse = {
  items: Town[];
  meta: {
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
  };
};

export type TownDropdownItem = {
  id: number;
  name: string;
  city_id: number;
};

export type TownFormPayload = {
  name: string;
  city_id: number;
  active?: 0 | 1;
};

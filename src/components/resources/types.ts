/**
 * Resources wire format.
 *
 *   GET    /api/resources                         → ResourcesIndexResponse
 *   GET    /api/resources/dropdown                → ResourceDropdownItem[]
 *   GET    /api/resources/form-data               → ResourceFormData
 *   GET    /api/resources/machine-types           → { id, name }[]  query: location_id
 *   POST   /api/resources/create                  → Resource
 *   GET    /api/resources/{id}                    → Resource
 *   PATCH  /api/resources/{id}                    → Resource
 *   PATCH  /api/resources/{id}/status             → Resource   body: { status: 0 | 1 }
 */

export type Resource = {
  id: number;
  name: string;
  resource_type_id: number | null;
  resource_type_name?: string | null;
  resource_type_slug?: string | null;
  location_id: number | null;
  location_name?: string | null;
  machine_type_id: number | null;
  machine_type_name?: string | null;
  external_id?: string | null;
  active: boolean;
  created_at?: string;
  updated_at?: string;
};

export type ResourcesIndexResponse = {
  items: Resource[];
  meta: {
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
  };
};

export type ResourceDropdownItem = {
  id: number;
  name: string;
  location_id: number;
  resource_type_id: number;
  machine_type_id: number;
};

/** `resource_types` comes back from the backend as `{ "<id>": "<name>", ... }`
 *  (Eloquent `pluck('name', 'id')`). The other two are proper object lists. */
export type ResourceFormData = {
  resource_types: Record<string, string>;
  locations: { id: number; name: string }[];
  machine_types: { id: number; name: string }[];
};

export type ResourceFormPayload = {
  name: string;
  resource_type_id: number;
  location_id: number;
  machine_type_id: number;
  active?: 0 | 1;
};

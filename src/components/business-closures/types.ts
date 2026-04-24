/**
 * Business Closure wire format.
 *
 *   POST   /api/business-closures/datatable     → ClosureDatatableResponse
 *   GET    /api/business-closures/create        → { locations: LocationOption[] }
 *   POST   /api/business-closures               → { closure }
 *   GET    /api/business-closures/{id}/edit     → { closure, location_ids, locations }
 *   PUT    /api/business-closures/{id}          → { closure }
 *   DELETE /api/business-closures/{id}          → {}
 */

export type LocationOption = { id: number; name: string };

export type ClosureDatatableRow = {
  id: number;
  title: string;
  locations: string; // comma-joined names (or "All Locations")
  start_date: string; // pre-formatted "Mon Jan 1, 2026"
  end_date: string;
  created_by: string;
  created_at: string;
};

export type ClosureListPermissions = {
  create?: boolean;
  edit?: boolean;
  delete?: boolean;
};

export type ClosureDatatableResponse = {
  data: ClosureDatatableRow[];
  meta: {
    field: string;
    page: number;
    pages: number;
    perpage: number;
    total: number;
    sort: string;
  };
  permissions?: ClosureListPermissions;
  filter_values?: {
    locations?: LocationOption[];
  };
  active_filters?: Record<string, unknown>;
};

export type ClosureRecord = {
  id: number;
  title: string;
  start_date: string;
  end_date: string;
  locations?: LocationOption[];
};

export type ClosureCreateLookup = {
  locations: LocationOption[];
};

export type ClosureEditLookup = {
  closure: ClosureRecord & { locations?: LocationOption[] };
  location_ids: number[];
  locations: LocationOption[];
};

export type ClosureFormPayload = {
  title: string;
  location_ids: number[];
  start_date: string; // YYYY-MM-DD
  end_date: string;   // YYYY-MM-DD
};

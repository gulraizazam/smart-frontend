/**
 * Centres wire format.
 *
 *   GET    /api/centres                      → CentresIndexResponse
 *   GET    /api/centres/dropdown             → { id, name, city_id, region_id }[]
 *   GET    /api/centres/sorted               → Centre[]   (ordered)
 *   POST   /api/centres/sort                 → {}         body: { item_ids: number[] }
 *   POST   /api/centres/create               → Centre     body: multipart/form-data
 *   GET    /api/centres/{id}                 → Centre
 *   PATCH  /api/centres/{id}                 → Centre     multipart via POST + _method=PATCH
 *   PATCH  /api/centres/{id}/status          → Centre     body: { status: 0 | 1 }
 *   GET    /api/centres/{id}/services        → { services, locaiton_id_1 }
 *   DELETE /api/centres/{id}                 → {}         409 on child-record conflict
 *
 * CentreResource shape (from app/Http/Resources/Centre/CentreResource.php).
 */

export type Centre = {
  id: number;
  name: string;
  slug?: string;
  fdo_name: string | null;
  fdo_phone: string | null;
  address: string | null;
  google_map: string | null;
  city_id: number | null;
  city_name?: string | null;
  region_id: number | null;
  region_name?: string | null;
  ntn: string | null;
  stn: string | null;
  tax_percentage: number | null;
  parent_id: number | null;
  image_src: string | null;
  image_url: string | null;
  active: boolean;
  sort_no: number | null;
  service_ids?: number[];
  created_at?: string;
  updated_at?: string;
};

export type CentresIndexResponse = {
  items: Centre[];
  meta: {
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
  };
};

export type CentreDropdownItem = {
  id: number;
  name: string;
  city_id: number;
  region_id: number;
};

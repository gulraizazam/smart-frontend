/**
 * Global settings wire format.
 *
 *   POST   /api/settings/datatable      → SettingsDatatableResponse
 *   GET    /api/settings/{id}/edit      → SettingEditResponse   (field_type polymorphic)
 *   PUT    /api/settings/{id}           → {}                    (body: SettingUpdatePayload)
 */

export type SettingRow = {
  id: number;
  name: string;
  slug: string;
  /** Pre-formatted for display, e.g. "Min: 5%, Max: 50%" or the raw text value. */
  data: string;
  active: 0 | 1 | boolean;
};

export type SettingsListPermissions = {
  edit?: boolean;
};

export type SettingsDatatableResponse = {
  data: SettingRow[];
  meta: {
    field: string;
    page: number;
    pages: number;
    perpage: number;
    total: number;
    sort: string;
  };
  permissions?: SettingsListPermissions;
};

export type SettingFieldType = 'text' | 'select' | 'minmax' | 'prepost';

/**
 * Edit payload. The shape is discriminated by `field_type`:
 *
 *   text    — { field_type: 'text' }
 *   select  — { field_type: 'select',  list: Record<string,string> | string[] }
 *   minmax  — { field_type: 'minmax',  min: string|number, max: string|number }
 *   prepost — { field_type: 'prepost', pre: string|number, post: string|number }
 */
export type SettingEditResponse = {
  id: number;
  name: string;
  slug: string;
  /** Raw stored value (unformatted). */
  data: string | null;
  active: 0 | 1 | boolean;
  field_type: SettingFieldType;
  /** For `select` fields — either { key: label } or a plain string[]. */
  list?: Record<string, string> | string[];
  /** For `minmax` */
  min?: string | number | null;
  max?: string | number | null;
  /** For `prepost` */
  pre?: string | number | null;
  post?: string | number | null;
};

export type SettingUpdatePayload = {
  name: string;
  data?: string;
  min?: number;
  max?: number;
  pre?: number;
  post?: number;
};

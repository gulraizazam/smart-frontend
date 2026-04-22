/**
 * Designation wire format.
 *   GET    /api/hr/designations                       → DesignationRow[]
 *       ?department_id=N filters server-side.
 *   GET    /api/hr/designations/{id}                  → DesignationRow
 *   POST   /api/hr/designations        { name, department_id?, active? }
 *   PATCH  /api/hr/designations/{id}   { name, department_id?, active? }
 *   DELETE /api/hr/designations/{id}
 */

export type DesignationRow = {
  id: number;
  name: string;
  department_id?: number | null;
  department?: { id: number; name: string } | null;
  active: boolean;
  created_at?: string;
  updated_at?: string;
};

export type DesignationPayload = {
  name: string;
  department_id?: number | null;
  active?: boolean;
};

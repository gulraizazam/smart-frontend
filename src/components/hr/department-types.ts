/**
 * Department wire format.
 *   GET    /api/hr/departments                 → DepartmentRow[]
 *   GET    /api/hr/departments/{id}            → DepartmentRow
 *   POST   /api/hr/departments       { name, active? }
 *   PATCH  /api/hr/departments/{id}  { name, active? }
 *   DELETE /api/hr/departments/{id}
 *
 * Server returns 409 if the department still has employees or designations
 * assigned. `designations_count` / `employees_count` only appear when the
 * controller runs `withCount()` (index + show).
 */

export type DepartmentRow = {
  id: number;
  name: string;
  active: boolean;
  designations_count?: number;
  employees_count?: number;
  created_at?: string;
  updated_at?: string;
};

export type DepartmentPayload = {
  name: string;
  active?: boolean;
};

/**
 * Leave type wire format.
 *   GET    /api/hr/leave-types
 *   POST   /api/hr/leave-types          { name, is_paid, active? }
 *   PATCH  /api/hr/leave-types/{id}     { name, is_paid, active? }
 *   DELETE /api/hr/leave-types/{id}
 */

export type LeaveTypeRow = {
  id: number;
  name: string;
  is_paid: boolean;
  active: boolean;
  created_at?: string;
  updated_at?: string;
};

export type LeaveTypePayload = {
  name: string;
  is_paid: boolean;
  active?: boolean;
};

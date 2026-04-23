/**
 * Appointment statuses wire format.
 *
 *   GET    /api/appointment_statuses                    → AppointmentStatusesIndexResponse
 *   GET    /api/appointment_statuses/dropdown           → { id, name, parent_id }[]
 *   GET    /api/appointment_statuses/parents            → AppointmentStatus[]  (top-level only)
 *   POST   /api/appointment_statuses/create             → AppointmentStatus
 *   GET    /api/appointment_statuses/{id}               → AppointmentStatus
 *   PATCH  /api/appointment_statuses/{id}               → AppointmentStatus
 *   PATCH  /api/appointment_statuses/{id}/status        → AppointmentStatus    body: { status: 0 | 1 }
 */

export type AppointmentStatus = {
  id: number;
  name: string;
  parent_id: number | null;
  parent_name: string | null;
  is_comment: boolean;
  is_default: boolean;
  is_arrived: boolean;
  is_converted: boolean;
  is_cancelled: boolean;
  is_unscheduled: boolean;
  allow_message: boolean;
  sort_no: number | null;
  active: boolean;
  created_at?: string;
  updated_at?: string;
};

export type AppointmentStatusesIndexResponse = {
  items: AppointmentStatus[];
  meta: {
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
  };
};

export type AppointmentStatusDropdownItem = {
  id: number;
  name: string;
  parent_id: number | null;
};

export type AppointmentStatusFormPayload = {
  name: string;
  parent_id?: number | null;
  is_comment?: 0 | 1;
  is_default?: 0 | 1;
  is_arrived?: 0 | 1;
  is_converted?: 0 | 1;
  is_cancelled?: 0 | 1;
  is_unscheduled?: 0 | 1;
  allow_message?: 0 | 1;
  active?: 0 | 1;
};

/**
 * HR Employee wire format — from:
 *   POST   /api/hr/employees/datatable   → { data: EmployeeRow[], meta, permissions, filter_values }
 *   POST   /api/hr/employees             → { ...EmployeeDetail }
 *   GET    /api/hr/employees/{id}        → { ...EmployeeDetail }
 *   PATCH  /api/hr/employees/{id}        → { ...EmployeeDetail }
 *   DELETE /api/hr/employees/{id}
 *   PATCH  /api/hr/employees/{id}/status { status: 0|1 }
 */

export type EmploymentType = 'full_time' | 'part_time' | 'contract';

export type EmployeeRow = {
  id: number;
  name: string;
  email: string;
  phone?: string | null;
  avatar_url?: string | null;
  designation?: string;
  hire_date?: string;
  active: 0 | 1;
};

export type EmployeeListPermissions = {
  view?: boolean;
  edit?: boolean;
};

export type EmployeeDatatableResponse = {
  data: EmployeeRow[];
  permissions?: EmployeeListPermissions;
  filter_values?: {
    status?: Record<string, string>;
    /**
     * `{ id: name }` map. Not yet populated by the backend — when
     * EmployeeDatatableController::datatable is extended to include this
     * the Designation pill upgrades from a numeric text input to a
     * searchable ComboPicker automatically.
     */
    designations?: Record<string, string>;
    /** Reserved — same story as `designations`. */
    departments?: Record<string, string>;
  };
  meta: {
    field: string;
    page: number;
    pages: number;
    perpage: number;
    total: number;
    sort: string;
  };
};

/* ------------------------------------------------------------------ *
 * Detail response — sectioned to mirror the backend resource.
 *
 * Sensitive fields (cnic, salary, bank_*, tax_id) are null unless the
 * session has `hr_employees_manage` — gated server-side.
 * ------------------------------------------------------------------ */

export type EmployeePersonalInformation = {
  avatar_url?: string | null;
  name: string;
  email: string;
  phone?: string | null;
  cnic?: string | null;
  dob?: string | null;
  gender?: 1 | 2 | null;
  gender_label?: string | null;
  address?: string | null;
  active: 0 | 1;
  hr_managed: 0 | 1;
  user_type_id?: number | null;
  user_type_label?: string | null;
};

export type EmployeeEmploymentDetails = {
  department?: { id: number; name: string } | null;
  designation?: { id: number; name: string } | null;
  manager?: { id: number; name: string } | null;
  hire_date?: string | null;
  employment_type?: EmploymentType | null;
  employment_type_label?: string | null;
  shift_hours?: number | null;
  salary?: number | null;
  bank_name?: string | null;
  bank_account_last4?: string | null;
  tax_id?: string | null;
  locations: Array<{ id: number; name: string }>;
};

export type EmployeeEmergencyContact = {
  name?: string | null;
  phone?: string | null;
  relation?: string | null;
} | null;

export type EmployeeDocument = {
  id: number;
  file_name: string;
  file_extension?: string | null;
  uploader?: { id: number; name: string } | null;
  uploaded_at?: string | null;
  drive_upload_status?: string | null;
  google_drive_url?: string | null;
  preview_url?: string | null;
  download_url?: string | null;
};

export type EmployeeDetail = {
  id: number;
  personal_information: EmployeePersonalInformation;
  employment_details: EmployeeEmploymentDetails;
  emergency_contact: EmployeeEmergencyContact;
  documents: EmployeeDocument[];
  created_at?: string;
  updated_at?: string;
};

export type EmployeeFormPayload = {
  name: string;
  email: string;
  password?: string;
  phone?: string;
  cnic?: string;
  dob?: string;
  gender: 1 | 2;
  address?: string;
  user_type_id?: number;

  department_id?: number;
  designation_id?: number;
  reporting_manager_id?: number;
  hire_date?: string;
  employment_type?: EmploymentType;
  shift_hours?: number;
  salary?: number;
  bank_name?: string;
  bank_account_number?: string;
  tax_id?: string;
  emergency_contact_name?: string;
  emergency_contact_phone?: string;
  emergency_contact_relation?: string;

  location_ids?: number[];
};

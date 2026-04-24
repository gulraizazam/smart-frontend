/**
 * Machine types wire format.
 *
 *   GET    /api/machine_types                     → MachineTypesIndexResponse
 *   GET    /api/machine_types/dropdown            → { id, name }[]
 *   POST   /api/machine_types/create              → MachineType   body: { name, services[], active? }
 *   GET    /api/machine_types/{id}                → MachineType
 *   PATCH  /api/machine_types/{id}                → MachineType   body: Partial<MachineTypeFormPayload>
 *   PATCH  /api/machine_types/{id}/status         → MachineType   body: { status: 0 | 1 }
 */

export type MachineTypeService = {
  id: number;
  name: string;
  parent_id: number | null;
};

export type MachineType = {
  id: number;
  name: string;
  active: boolean;
  services?: MachineTypeService[];
  service_ids?: number[];
  created_at?: string;
  updated_at?: string;
};

export type MachineTypesIndexResponse = {
  items: MachineType[];
  meta: {
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
  };
};

export type MachineTypeDropdownItem = {
  id: number;
  name: string;
};

export type MachineTypeFormPayload = {
  name: string;
  services: number[];
  active?: 0 | 1;
};

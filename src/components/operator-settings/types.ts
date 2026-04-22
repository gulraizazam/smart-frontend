/**
 * Operator settings wire format (SMS / marketing operators).
 *
 *   GET    /api/operator-settings                                → OperatorIndexResponse
 *   GET    /api/operator-settings/{id}                           → OperatorSetting
 *   PATCH  /api/operator-settings/{id}                           → OperatorSetting
 *   PATCH  /api/operator-settings/{id}/test-mode                 → OperatorSetting
 *   GET    /api/operator-settings/global                         → GlobalOperatorSetting[]
 *   GET    /api/operator-settings/global/{id}                    → GlobalOperatorSetting
 */

export type OperatorSetting = {
  id: number;
  operator_id: number | null;
  operator_name: string | null;
  url: string | null;
  username: string | null;
  /** Always comes back masked ("********") — never a real value. */
  password: string;
  mask: string | null;
  test_mode: 0 | 1;
  string_1: string | null;
  string_2: string | null;
  created_at?: string;
  updated_at?: string;
};

export type GlobalOperatorSetting = Omit<OperatorSetting, 'operator_id'> & {
  /** Global templates don't have an `operator_id` column. */
  operator_id?: number | null;
};

export type OperatorIndexResponse = {
  items: OperatorSetting[];
  meta: {
    current_page: number;
    last_page: number;
    per_page: number;
    total: number;
  };
};

export type OperatorUpdatePayload = Partial<{
  operator_name: string | null;
  url: string | null;
  username: string | null;
  /** Omit / empty = keep existing. */
  password: string;
  mask: string | null;
  test_mode: 0 | 1;
  string_1: string | null;
  string_2: string | null;
}>;

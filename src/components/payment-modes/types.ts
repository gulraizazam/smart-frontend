/**
 * Payment Modes wire format (legacy KTDatatable protocol).
 *
 *   POST   /api/payment_modes/datatable          → PaymentModesDatatableResponse
 *   POST   /api/payment_modes                    → { success, message }
 *   GET    /api/payment_modes/{id}/edit          → PaymentMode (under .data)
 *   PUT    /api/payment_modes/{id}               → { success, message }
 *   DELETE /api/payment_modes/{id}               → { success, message }
 *   POST   /api/payment_modes/status             → { success, message }       body: { id, status }
 *   POST   /api/payment_modes_sort_save          → { success, message }       body: { item_ids: number[] }
 *   GET    /api/payment_modes_sort               → PaymentMode[]              (ordered)
 */

export type PaymentMode = {
  id: number;
  name: string;
  /** Free-text type label (e.g. "cash", "card"). List emits it Title-Cased. */
  type: string;
  /** 1=Cash, 2=Credit Card, 3=Paypal, 4=Bank/Wire Transfer, 5=Payment Adjustment, 6=Settle Amount.
   * In the datatable response this is already resolved to a label string. */
  payment_type: number | string;
  active: 0 | 1 | boolean;
  sort_number?: number | null;
};

export const PAYMENT_TYPE_OPTIONS: Array<{ id: string; name: string }> = [
  { id: '1', name: 'Cash' },
  { id: '2', name: 'Credit Card' },
  { id: '3', name: 'Paypal' },
  { id: '4', name: 'Bank/Wire Transfer' },
  { id: '5', name: 'Payment Adjustment' },
  { id: '6', name: 'Settle Amount' },
];

export type PaymentModesListPermissions = {
  edit?: boolean;
  delete?: boolean;
  active?: boolean;
  inactive?: boolean;
};

export type PaymentModesDatatableResponse = {
  data: PaymentMode[];
  meta: {
    field: string;
    page: number;
    pages: number;
    perpage: number;
    total: number;
    sort: string;
  };
  permissions?: PaymentModesListPermissions;
  filter_values?: {
    payment_type?: Record<string, string>;
  };
  active_filters?: Record<string, unknown>;
};

export type PaymentModeFormPayload = {
  name: string;
  type: string;
  payment_type: number;
  active?: 0 | 1;
};

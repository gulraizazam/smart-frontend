import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Crown,
  Loader2,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import { ApiError, api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/toast';
import { useLocations } from '@/lib/lookups';
import { searchPatients, type PatientSearchResult } from '@/lib/plan-api';
import {
  useCheckMembership,
  useDoctorsWithFDM,
  useEmployees,
  useOrderProducts,
  useStoreOrder,
} from '@/lib/orders-api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';

/**
 * New order dialog — sales create flow.
 *
 * Backend signature is positional: parallel `product_id[]`, `quantity[]`,
 * `product_price[]` arrays plus a single `discount` percentage that
 * applies to every line. We translate the SPA's per-row line model into
 * those parallel arrays on submit.
 *
 * Sold-to modes:
 *   - "patient":  search patients. Discount auto-fills 10% when the
 *                 patient holds an active membership.
 *   - "employee": pick from the centre's employees. Discount auto-fills
 *                 to 20% always.
 *
 * The discount field hides entirely when neither rule applies — the
 * backend treats `discount` as 0 by default.
 */
interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type SoldTo = 'patient' | 'employee';

interface Line {
  /** Stable local id for React keys; not sent to backend. */
  key: string;
  product_id: number | '';
  inventory_id?: number;
  quantity: string;
  unit_price: string;
  /** Available stock at the chosen centre — used for client-side guards. */
  available?: number;
}

interface PaymentModeRow {
  id: number;
  name: string;
}

interface PaymentModeDatatableResponse {
  data: PaymentModeRow[];
}

const PATIENT_DISCOUNT_PCT = 10;
const EMPLOYEE_DISCOUNT_PCT = 20;

let _counter = 0;
function localId(): string {
  _counter += 1;
  return `ln-${Date.now().toString(36)}-${_counter}`;
}

function emptyLine(): Line {
  return { key: localId(), product_id: '', quantity: '1', unit_price: '' };
}

export function OrderCreateDialog({ open, onOpenChange }: Props) {
  const [locationId, setLocationId] = useState<string>('');
  const [soldTo, setSoldTo] = useState<SoldTo>('patient');
  const [paymentMode, setPaymentMode] = useState<string>('');
  const [doctorId, setDoctorId] = useState<string>('');

  // Patient mode
  const [patient, setPatient] = useState<PatientSearchResult | null>(null);
  const [patientQuery, setPatientQuery] = useState('');
  const [debouncedPatientQuery, setDebouncedPatientQuery] = useState('');

  // New-patient entry (ORDER-ONLY carve-out) — when the buyer isn't yet in
  // the system, the operator can register them inline from name + phone.
  // The backend resolves an existing patient by phone or creates a proper,
  // account-scoped one (mirrors legacy crm2). See OrderService::createOrder.
  const [newPatient, setNewPatient] = useState<{ name: string; phone: string } | null>(null);
  const [addingNew, setAddingNew] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');

  // Employee mode
  const [employeeId, setEmployeeId] = useState<string>('');

  const [lines, setLines] = useState<Line[]>(() => [emptyLine()]);
  const [error, setError] = useState<string | null>(null);

  const locations = useLocations();
  const products = useOrderProducts(locationId ? Number(locationId) : null);
  const doctors = useDoctorsWithFDM(locationId ? Number(locationId) : null, !!locationId);
  const employees = useEmployees(
    locationId ? Number(locationId) : null,
    !!locationId && soldTo === 'employee',
  );
  const membership = useCheckMembership(soldTo === 'patient' ? patient?.id ?? null : null);
  const storeMut = useStoreOrder();

  // Payment modes — reuse the datatable lookup since there isn't a
  // dedicated active-modes endpoint. Pulls a high page size; cached.
  const paymentModes = useQuery({
    queryKey: ['orders', 'payment-modes-lookup'],
    queryFn: () =>
      api.post<PaymentModeDatatableResponse>(
        '/api/payment_modes/datatable',
        { pagination: { page: 1, perpage: 100 } },
        { raw: true },
      ),
    enabled: open,
    staleTime: 5 * 60_000,
  });
  // Strip the "Settle …" mode from the dropdown — that mode is reserved
  // for the patient-ledger settle flow and isn't a valid payment method
  // on a newly-created order. The label has drifted ("Settle Payment"
  // → "Settle Amount" depending on the tenant), so match any name that
  // starts with "settle " case-insensitively rather than pinning exact
  // strings.
  const paymentOptions = (paymentModes.data?.data ?? []).filter((m) => {
    const name = (m.name ?? '').trim().toLowerCase();
    return !name.startsWith('settle');
  });

  // Debounce patient search.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedPatientQuery(patientQuery.trim()), 250);
    return () => clearTimeout(t);
  }, [patientQuery]);

  const patientSearch = useQuery({
    queryKey: ['order-patient-search', debouncedPatientQuery],
    queryFn: () => searchPatients(debouncedPatientQuery),
    enabled:
      open && soldTo === 'patient' && !patient && !newPatient && debouncedPatientQuery.length >= 2,
    staleTime: 30_000,
  });

  // Reset on close.
  useEffect(() => {
    if (open) return;
    setLocationId('');
    setSoldTo('patient');
    setPaymentMode('');
    setDoctorId('');
    setPatient(null);
    setPatientQuery('');
    setNewPatient(null);
    setAddingNew(false);
    setNewName('');
    setNewPhone('');
    setEmployeeId('');
    setLines([emptyLine()]);
    setError(null);
  }, [open]);

  // Centre change — last centre's doctor / employee / line items aren't
  // valid for the new one. Clear them so the operator re-picks against
  // the freshly loaded options.
  useEffect(() => {
    setDoctorId('');
    setEmployeeId('');
    setLines([emptyLine()]);
  }, [locationId]);

  // Build product lookup off the location-scoped fetch.
  const productById = useMemo(() => {
    const map = new Map<number, NonNullable<typeof products.data>['products'][number]>();
    products.data?.products.forEach((p) => map.set(p.id, p));
    return map;
  }, [products.data]);

  const updateLine = (key: string, patch: Partial<Line>) => {
    setLines((cur) => cur.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };

  const onPickProduct = (key: string, productId: number) => {
    const p = productById.get(productId);
    updateLine(key, {
      product_id: productId,
      inventory_id: p?.inventory_id,
      unit_price: p?.sale_price != null ? String(p.sale_price) : '',
      available: p?.available_quantity,
    });
  };

  const addLine = () => setLines((cur) => [...cur, emptyLine()]);
  const removeLine = (key: string) =>
    setLines((cur) => (cur.length === 1 ? cur : cur.filter((l) => l.key !== key)));

  // Discount auto-fill — patient with active membership: 10%, employee: 20%,
  // otherwise hide the field entirely.
  const hasActiveMembership = !!membership.data?.has_membership;
  const discountPct =
    soldTo === 'employee'
      ? EMPLOYEE_DISCOUNT_PCT
      : soldTo === 'patient' && hasActiveMembership
        ? PATIENT_DISCOUNT_PCT
        : 0;
  const showDiscount = discountPct > 0;

  const totals = useMemo(() => {
    let subtotal = 0;
    lines.forEach((l) => {
      const q = Number(l.quantity);
      const p = Number(l.unit_price);
      if (Number.isFinite(q) && Number.isFinite(p)) subtotal += q * p;
    });
    const discountAmount = discountPct > 0 ? subtotal * (discountPct / 100) : 0;
    const grand = subtotal - discountAmount;
    return { subtotal, discountAmount, grand };
  }, [lines, discountPct]);

  const doctorOptions = useMemo(() => normaliseUsers(doctors.data?.users), [doctors.data]);
  const employeeOptions = useMemo(() => normaliseUsers(employees.data?.users), [employees.data]);

  const onSubmit = async () => {
    setError(null);
    if (!locationId) return setError('Pick a centre.');
    if (!paymentMode) return setError('Pick a payment mode.');

    if (soldTo === 'patient') {
      if (!patient && !newPatient) return setError('Pick a patient, or add a new one.');
      if (!doctorId) return setError('Pick the prescribing doctor.');
    } else {
      if (!employeeId) return setError('Pick an employee.');
    }

    const cleanLines = lines.filter((l) => l.product_id !== '' && Number(l.quantity) > 0);
    if (cleanLines.length === 0) return setError('Add at least one product line with a quantity.');

    for (const l of cleanLines) {
      const q = Number(l.quantity);
      const p = Number(l.unit_price);
      if (!Number.isFinite(q) || q <= 0) return setError('Each line needs a positive quantity.');
      if (!Number.isFinite(p) || p < 0) return setError('Unit price must be a non-negative number.');
      if (l.available != null && q > l.available) {
        return setError(`Quantity ${q} exceeds available stock (${l.available}) at this centre.`);
      }
    }

    const product_id = cleanLines.map((l) => Number(l.product_id));
    const quantity = cleanLines.map((l) => Number(l.quantity));
    const product_price = cleanLines.map((l) => Number(l.unit_price));
    const inventory_id = cleanLines.map((l) => l.inventory_id ?? null);

    const payload: Record<string, unknown> = {
      product_id,
      quantity,
      product_price,
      inventory_id,
      // `orders.payment_mode` is a FK to payment_modes.id — send the
      // numeric id, not the human-readable name.
      payment_mode: Number(paymentMode),
      sold_to: soldTo,
      location_id: Number(locationId),
      // The legacy create code uses `location_type` to decide which
      // column the centre id lands in (location_id vs warehouse_id).
      // Sales always come from a centre, so hardcode it.
      location_type: 'location_id',
      discount: discountPct,
      grand_total: totals.grand,
      doctor_id: doctorId ? Number(doctorId) : null,
    };

    if (soldTo === 'patient') {
      if (patient) {
        payload.patient_id = patient.id;
      } else if (newPatient) {
        // No patient_id — the backend registers (or resolves by phone) the
        // patient from these fields. ORDER-ONLY carve-out; see OrderService.
        payload.name = newPatient.name;
        payload.phone = newPatient.phone;
      }
    } else {
      payload.employee_id = Number(employeeId);
    }

    try {
      const orderId = await storeMut.mutateAsync(
        payload as Parameters<typeof storeMut.mutateAsync>[0],
      );
      toast.success('Order created.');
      onOpenChange(false);

      // Auto-open the printable invoice in a new tab — same pattern as
      // the consultation invoice flow (see consultation-invoice-dialog.tsx).
      // `?auto=1` fires window.print() once the data + logo settle and
      // closes the tab on `afterprint`. BASE_URL handles the production
      // `/admin-v2/` basename.
      if (typeof orderId === 'number' && Number.isFinite(orderId)) {
        const popup = window.open(
          `${import.meta.env.BASE_URL}orders/${orderId}/invoice/print?auto=1`,
          '_blank',
          'noopener',
        );
        if (!popup) {
          toast.error('Popup blocked. Allow popups for this site to print.');
        }
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  const busy = storeMut.isPending;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onOpenChange(false)}>
      <DialogContent className="max-w-4xl p-0 overflow-hidden">
        <DialogHero
          icon={ShoppingBag}
          title="New order"
          description="Record a sale. Stock at the chosen centre is decremented automatically."
        />

        <div className="px-5 py-4 space-y-4 max-h-[70vh] overflow-y-auto">
          {/* Centre + Sold-to */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="ord-centre">
                Centre <span className="text-danger">*</span>
              </Label>
              <Select
                id="ord-centre"
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                searchable={(locations.data?.length ?? 0) > 8}
              >
                <option value="">Pick a centre…</option>
                {(locations.data ?? []).map((l) => (
                  <option key={l.id} value={l.id}>{l.name}</option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Sold to</Label>
              <div className="mt-1 inline-flex rounded-lg bg-elevated p-1 ring-1 ring-inset ring-hairline">
                <SoldToButton active={soldTo === 'patient'} onClick={() => setSoldTo('patient')}>
                  Patient
                </SoldToButton>
                <SoldToButton active={soldTo === 'employee'} onClick={() => setSoldTo('employee')}>
                  Employee
                </SoldToButton>
              </div>
            </div>
          </div>

          {/* Patient or Employee inputs */}
          {soldTo === 'patient' ? (
            <div>
              <Label>
                Patient <span className="text-danger">*</span>
              </Label>
              {patient || newPatient ? (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-surface/50 px-3 py-2 text-[13px]">
                  <div className="flex items-center gap-2">
                    <UserIcon className="size-3.5 text-fg-subtle" />
                    <span className="text-fg">{patient ? patient.name : newPatient!.name || 'New patient'}</span>
                    {(patient ? patient.phone : newPatient!.phone) && (
                      <span className="text-fg-subtle nums-tabular">· {patient ? patient.phone : newPatient!.phone}</span>
                    )}
                    {newPatient && (
                      <span className="rounded-full bg-warning/15 px-1.5 py-0.5 text-[10px] font-medium text-warning ring-1 ring-inset ring-warning/30">
                        New
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPatient(null);
                      setNewPatient(null);
                    }}
                    className="text-[11.5px] text-fg-subtle hover:text-fg"
                  >
                    Change
                  </button>
                </div>
              ) : addingNew ? (
                <div className="space-y-2 rounded-lg p-3 ring-1 ring-inset ring-hairline">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                      New patient
                    </span>
                    <button
                      type="button"
                      onClick={() => setAddingNew(false)}
                      className="text-[11.5px] text-fg-subtle hover:text-fg"
                    >
                      Cancel
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div>
                      <Label className="text-[11px]" htmlFor="np-name">
                        Name <span className="text-danger">*</span>
                      </Label>
                      <Input
                        id="np-name"
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        placeholder="Full name"
                        className="h-9"
                      />
                    </div>
                    <div>
                      <Label className="text-[11px]" htmlFor="np-phone">
                        Phone <span className="text-danger">*</span>
                      </Label>
                      <Input
                        id="np-phone"
                        value={newPhone}
                        onChange={(e) => setNewPhone(e.target.value)}
                        placeholder="03xx-xxxxxxx"
                        className="h-9 nums-tabular"
                      />
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      const nm = newName.trim();
                      const ph = newPhone.trim();
                      if (!nm) return setError('Enter a name for the new patient.');
                      if (!ph) return setError('Enter a phone number for the new patient.');
                      setNewPatient({ name: nm, phone: ph });
                      setAddingNew(false);
                      setPatientQuery('');
                      setError(null);
                    }}
                  >
                    <Plus className="size-3.5" /> Use this patient
                  </Button>
                  <p className="text-[11px] text-fg-subtle">
                    Registers a new patient if this phone isn&apos;t already on file (resolves the
                    existing record if it is).
                  </p>
                </div>
              ) : (
                <div className="space-y-1">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
                    <input
                      type="search"
                      value={patientQuery}
                      onChange={(e) => setPatientQuery(e.target.value)}
                      placeholder="Search by name or phone…"
                      className="h-9 w-full rounded-lg bg-elevated pl-9 pr-2 text-[13px] text-fg ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                    />
                  </div>
                  {debouncedPatientQuery.length >= 2 && (
                    <div className="max-h-[180px] overflow-y-auto rounded-lg ring-1 ring-inset ring-hairline">
                      {patientSearch.isLoading ? (
                        <div className="flex items-center gap-2 px-3 py-2 text-[12.5px] text-fg-subtle">
                          <Loader2 className="size-3.5 animate-spin" /> Searching…
                        </div>
                      ) : (patientSearch.data?.length ?? 0) === 0 ? (
                        <div className="px-3 py-2 text-[12.5px] text-fg-subtle">No matches.</div>
                      ) : (
                        <ul className="divide-y divide-hairline/60">
                          {patientSearch.data!.map((p) => (
                            <li key={p.id}>
                              <button
                                type="button"
                                onClick={() => {
                                  setPatient(p);
                                  setPatientQuery('');
                                }}
                                className="flex w-full items-center justify-between px-3 py-2 text-left text-[12.5px] hover:bg-surface"
                              >
                                <span className="truncate text-fg">{p.name}</span>
                                {p.phone && <span className="ml-2 shrink-0 text-fg-subtle nums-tabular">{p.phone}</span>}
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                  {/* Not in the system? Register inline (order-only carve-out). */}
                  <button
                    type="button"
                    onClick={() => {
                      const q = patientQuery.trim();
                      // If they typed digits, treat it as the phone; otherwise the name.
                      const looksLikePhone = /\d/.test(q) && /^[\d+\-\s()]+$/.test(q);
                      setNewName(looksLikePhone ? '' : q);
                      setNewPhone(looksLikePhone ? q : '');
                      setAddingNew(true);
                    }}
                    className="inline-flex items-center gap-1 pt-1 text-[11.5px] text-accent-cyan-hover hover:text-fg"
                  >
                    <Plus className="size-3" /> Patient not in the system? Add new
                  </button>
                </div>
              )}

              {patient && hasActiveMembership && (
                <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-accent-cyan/10 px-2 py-0.5 text-[11.5px] text-accent-cyan-hover ring-1 ring-inset ring-accent-cyan/20">
                  <Crown className="size-3" />
                  Active {membership.data?.membership?.type ?? 'member'} — {membership.data?.membership?.code}
                </div>
              )}
            </div>
          ) : (
            <div>
              <Label htmlFor="ord-emp">
                Employee <span className="text-danger">*</span>
              </Label>
              <Select
                id="ord-emp"
                value={employeeId}
                onChange={(e) => setEmployeeId(e.target.value)}
                disabled={!locationId || employees.isLoading}
                searchable={employeeOptions.length > 8}
              >
                <option value="">{!locationId ? 'Pick centre first…' : 'Pick an employee…'}</option>
                {employeeOptions.map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </Select>
            </div>
          )}

          {/* Doctor */}
          <div>
            <Label htmlFor="ord-doctor">
              Prescribed by {soldTo === 'patient' && <span className="text-danger">*</span>}
            </Label>
            <Select
              id="ord-doctor"
              value={doctorId}
              onChange={(e) => setDoctorId(e.target.value)}
              disabled={!locationId || doctors.isLoading}
              searchable={doctorOptions.length > 8}
            >
              <option value="">{!locationId ? 'Pick centre first…' : 'Pick…'}</option>
              {doctorOptions.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </Select>
            <p className="mt-1 text-[11.5px] text-fg-subtle">Doctors and FDM staff at this centre.</p>
          </div>

          {/* Line items */}
          <div className="rounded-lg ring-1 ring-inset ring-hairline">
            <div className="flex items-center justify-between border-b border-hairline px-3 py-2">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Items {locationId ? '' : '— pick a centre to load products'}
              </div>
              <Button type="button" size="sm" variant="secondary" onClick={addLine} disabled={!locationId}>
                <Plus className="size-3.5" /> Add line
              </Button>
            </div>
            <div className="divide-y divide-hairline/60">
              {lines.map((line) => {
                const q = Number(line.quantity);
                const p = Number(line.unit_price);
                const lineTotal = Number.isFinite(q) && Number.isFinite(p) ? q * p : 0;
                return (
                  <div key={line.key} className="grid grid-cols-[1fr_72px_110px_88px_28px] items-end gap-2 px-3 py-2">
                    <div>
                      <Label className="text-[11px]" htmlFor={`prod-${line.key}`}>Product</Label>
                      <Select
                        id={`prod-${line.key}`}
                        value={line.product_id === '' ? '' : String(line.product_id)}
                        onChange={(e) =>
                          e.target.value
                            ? onPickProduct(line.key, Number(e.target.value))
                            : updateLine(line.key, {
                                product_id: '',
                                inventory_id: undefined,
                                unit_price: '',
                                available: undefined,
                              })
                        }
                        searchable={(products.data?.products.length ?? 0) > 8}
                        disabled={!locationId || products.isLoading}
                        className="h-9"
                      >
                        <option value="">{products.isLoading ? 'Loading…' : 'Pick…'}</option>
                        {(products.data?.products ?? []).map((prod) => (
                          <option key={prod.id} value={prod.id}>
                            {prod.name}
                            {prod.available_quantity != null ? ` — ${prod.available_quantity} avail` : ''}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <Label className="text-[11px]" htmlFor={`qty-${line.key}`}>Qty</Label>
                      <Input
                        id={`qty-${line.key}`}
                        type="number"
                        min="1"
                        step="1"
                        value={line.quantity}
                        onChange={(e) => updateLine(line.key, { quantity: e.target.value })}
                        className="h-9 nums-tabular"
                      />
                    </div>
                    <div>
                      <Label className="text-[11px]" htmlFor={`price-${line.key}`}>Price</Label>
                      {/* Read-only — the server re-derives the unit
                          price from the oldest available batch at the
                          chosen centre (FIFO). The value shown here is
                          that next-to-be-consumed batch price as a
                          preview; the final order line uses whatever
                          batch price is authoritative at write time. */}
                      <Input
                        id={`price-${line.key}`}
                        type="number"
                        step="0.01"
                        min="0"
                        value={line.unit_price}
                        readOnly
                        disabled
                        title="Set by the oldest available stock batch at this centre."
                        className="h-9 nums-tabular bg-surface/50"
                      />
                    </div>
                    <div className="flex h-9 items-center justify-end text-[12.5px] nums-tabular text-fg">
                      {lineTotal.toLocaleString()}
                    </div>
                    <button
                      type="button"
                      aria-label="Remove line"
                      title="Remove line"
                      onClick={() => removeLine(line.key)}
                      disabled={lines.length === 1}
                      className="inline-flex h-9 size-7 items-center justify-center self-end rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-danger disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-fg-subtle"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Payment + (conditional) discount */}
          <div className={cn('grid grid-cols-1 gap-3', showDiscount ? 'sm:grid-cols-2' : '')}>
            <div>
              <Label htmlFor="ord-pay">
                Payment mode <span className="text-danger">*</span>
              </Label>
              <Select
                id="ord-pay"
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value)}
                searchable={paymentOptions.length > 8}
              >
                <option value="">Pick…</option>
                {paymentOptions.map((m) => (
                  <option key={m.id} value={String(m.id)}>{m.name}</option>
                ))}
              </Select>
            </div>
            {showDiscount && (
              <div>
                <Label>Discount</Label>
                <div className="mt-1 flex h-9 items-center justify-between rounded-lg bg-surface/50 px-3 ring-1 ring-inset ring-hairline">
                  <span className="text-[12.5px] text-fg-muted">
                    {soldTo === 'employee' ? 'Employee' : 'Membership'} discount
                  </span>
                  <span className="text-[13px] font-medium text-fg nums-tabular">{discountPct}%</span>
                </div>
                <p className="mt-1 text-[11.5px] text-fg-subtle">Auto-applied — not editable.</p>
              </div>
            )}
          </div>

          {/* Totals strip — estimate only. Server re-derives the
              authoritative total from the FIFO batch prices and any
              auto-applied discount, then returns the final invoice. */}
          <div className="space-y-1 rounded-lg bg-surface/50 px-3 py-2 text-[12.5px]">
            <div className="flex items-center justify-between">
              <span className="text-fg-muted">Subtotal (est.)</span>
              <span className="font-medium text-fg nums-tabular">{totals.subtotal.toLocaleString()}</span>
            </div>
            {totals.discountAmount > 0 && (
              <div className="flex items-center justify-between">
                <span className="text-fg-muted">Discount ({discountPct}%)</span>
                <span className="text-fg-muted nums-tabular">− {totals.discountAmount.toLocaleString()}</span>
              </div>
            )}
            <div className="flex items-center justify-between border-t border-hairline pt-1">
              <span className="font-medium text-fg">Grand total (est.)</span>
              <span className="text-[13px] font-semibold text-fg nums-tabular">{totals.grand.toLocaleString()}</span>
            </div>
            <p className="pt-1 text-[10.5px] text-fg-subtle">
              Final total is computed server-side from the actual stock batch prices at the chosen centre.
            </p>
          </div>

          {error && (
            <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
              {error}
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button size="sm" onClick={onSubmit} disabled={busy}>
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            Create order
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SoldToButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'rounded-md px-3 py-1 text-[12.5px] transition-colors',
        active ? 'bg-surface font-medium text-fg shadow-sm ring-1 ring-inset ring-hairline' : 'text-fg-muted hover:text-fg',
      )}
    >
      {children}
    </button>
  );
}

/**
 * Personnel lookups can come back as either an `[{id, name}]` array or
 * an `{id: name}` dict depending on the backend method. Normalise to
 * the option shape the dropdown wants.
 */
function normaliseUsers(raw: unknown): Array<{ id: number; name: string }> {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw
      .map((u) => ({
        id: Number((u as { id?: unknown }).id),
        name: String((u as { name?: unknown }).name ?? ''),
      }))
      .filter((u) => Number.isFinite(u.id) && u.name);
  }
  if (typeof raw === 'object') {
    return Object.entries(raw as Record<string, unknown>)
      .map(([id, name]) => ({
        id: Number(id),
        name:
          typeof name === 'string'
            ? name
            : String((name as { name?: unknown })?.name ?? ''),
      }))
      .filter((u) => Number.isFinite(u.id) && u.name);
  }
  return [];
}

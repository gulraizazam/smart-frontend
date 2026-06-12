import { useEffect, useMemo, useState } from 'react';
import {
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Crown,
  FileSpreadsheet,
  FileText,
  Gift,
  ListPlus,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Stethoscope,
  Tag,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/toast';
import { usePermissions } from '@/lib/permissions';
import { FilterPill, ComboPicker, RadioPicker, SearchableSelectPill, type LookupOption } from '@/components/filters/filter-pill';
import { DateRangePicker, formatDateRangeLabel } from '@/components/filters/date-range-picker';
import { AddFilterMenu } from '@/components/filters/add-filter-menu';
import { ListPageHeader } from '@/components/ui/list-page-header';
import { ListSearchInput } from '@/components/ui/list-search-input';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import {
  useDeleteMembership,
  useMembershipsDatatable,
  useSoldByUsers,
  useToggleMembershipStatus,
  type MembershipRow,
} from '@/lib/memberships-api';
import { PatientCell } from '@/components/ui/patient-cell';
import { MembershipFormDialog } from '@/components/memberships/membership-form-dialog';
import { MembershipBulkCodesDialog } from '@/components/memberships/membership-bulk-codes-dialog';
import { MembershipConsumptionDialog } from '@/components/memberships/membership-consumption-dialog';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

const STATUS_OPTIONS = [
  { id: 'active', name: 'Active (assigned + valid)' },
  { id: 'inactive', name: 'Inactive (unassigned)' },
  { id: 'expired', name: 'Expired' },
];

const ASSIGNED_OPTIONS = [
  { id: '1', name: 'Assigned' },
  { id: '0', name: 'Unassigned' },
];

/**
 * Secondary filters — hidden behind "+ Add filter" so the shelf shows only
 * Search + the two primary pills (Status, Type) by default. Each reveals on
 * pick and is removable from its own pill (✕ on the empty pill).
 */
type SecondaryKey = 'assignment' | 'location' | 'soldBy' | 'assignedAt';

const SECONDARY_FILTERS: { key: SecondaryKey; label: string; icon: typeof UserCheck }[] = [
  { key: 'assignment', label: 'Assignment', icon: UserCheck },
  { key: 'location', label: 'Location', icon: MapPin },
  { key: 'soldBy', label: 'Sold by', icon: Stethoscope },
  { key: 'assignedAt', label: 'Assigned at', icon: CalendarRange },
];

/**
 * Memberships — global membership-code catalog.
 *
 * Backend already returns the type **name** under `membership_type_id`
 * for display, plus `_raw` with the FK. Status filter has 3 buckets
 * (active/inactive/expired); assignment filter is a separate boolean
 * (assigned vs unassigned, regardless of expiry). Cancel + student-
 * verification are out of scope for the catalog page; they live next to
 * the patient profile.
 */
export default function MembershipsPage() {
  // Page-entry gate. Datatable and writes are also server-enforced; this
  // turns the API 403 into a clean no-permission card.
  const { has: hasPermission } = usePermissions();
  const canView = hasPermission('memberships.list.view');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [assignedFilter, setAssignedFilter] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<string>('');
  const [locationFilter, setLocationFilter] = useState<string>('');
  const [soldByFilter, setSoldByFilter] = useState<string>('');
  // "Assigned at" date range (ISO Y-m-d). Sent to the datatable as the
  // backend's combined "<from> - <to>" string (see assignedAtRange below).
  const [assignedFrom, setAssignedFrom] = useState<string>('');
  const [assignedTo, setAssignedTo] = useState<string>('');
  // Secondary filters revealed via "+ Add filter" (Status + Type are always
  // shown). A filter auto-reveals if it already holds a value so it can't be
  // hidden while still narrowing the list.
  const [revealed, setRevealed] = useState<SecondaryKey[]>([]);
  const revealSecondary = (k: SecondaryKey) =>
    setRevealed((r) => (r.includes(k) ? r : [...r, k]));
  const hideSecondary = (k: SecondaryKey) =>
    setRevealed((r) => r.filter((x) => x !== k));
  const isRevealed = (k: SecondaryKey, hasValue: boolean) =>
    hasValue || revealed.includes(k);
  const [addOpen, setAddOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [statusTarget, setStatusTarget] = useState<MembershipRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MembershipRow | null>(null);
  const [consumptionTarget, setConsumptionTarget] = useState<MembershipRow | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Backend parses `assigned_at` as a "<from> - <to>" string (strtotime, so
  // ISO Y-m-d works). Only send a completed range — a half-picked start
  // would parse its empty end to the epoch and filter out everything.
  const assignedAtRange =
    assignedFrom && assignedTo ? `${assignedFrom} - ${assignedTo}` : undefined;

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, statusFilter, assignedFilter, typeFilter, locationFilter, soldByFilter, assignedAtRange, perPage]);

  const list = useMembershipsDatatable({
    page,
    perpage: perPage,
    code: debouncedSearch || undefined,
    status: statusFilter || undefined,
    assigned: assignedFilter || undefined,
    membership_type_id: typeFilter ? Number(typeFilter) : undefined,
    location_id: locationFilter ? Number(locationFilter) : undefined,
    sold_by: soldByFilter ? Number(soldByFilter) : undefined,
    assigned_at: assignedAtRange,
  });

  const toggleStatus = useToggleMembershipStatus();
  const deleteRow = useDeleteMembership();

  const rows = list.data?.data ?? [];
  const total = list.data?.meta?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const perms = list.data?.permissions ?? {};
  const filterValues = list.data?.filter_values ?? {};

  const typeOptions = useMemo(
    () =>
      Object.entries(filterValues.membershipType ?? {}).map(([id, name]) => ({
        id,
        name: String(name),
      })),
    [filterValues.membershipType],
  );

  // Location options ship in the datatable `filter_values` as an { id: name }
  // dict (Laravel pluck), same shape as membershipType. The backend resolves
  // `location_id` (via the patient's appointments) and `sold_by` (via
  // package_services.sold_by) into membership filters.
  const locationOptions = useMemo<LookupOption[]>(
    () =>
      Object.entries(filterValues.locations ?? {}).map(([id, name]) => ({
        id,
        name: String(name),
      })),
    [filterValues.locations],
  );

  // Sold-by (doctor / FDM) options depend on the chosen location: with a
  // location the endpoint returns that centre's allocated doctors + its FDM
  // staff; with none, the full active doctor/FDM list. Re-fetches on change.
  const soldByUsers = useSoldByUsers(locationFilter ? Number(locationFilter) : null, canView);
  const soldByOptions = useMemo<LookupOption[]>(() => {
    const users = soldByUsers.data?.users;
    if (!users) return [];
    return Array.isArray(users)
      ? users.map((u) => ({ id: u.id, name: u.name }))
      : Object.entries(users).map(([id, name]) => ({ id, name: String(name) }));
  }, [soldByUsers.data]);

  // Changing the location invalidates a previously-picked doctor (they may not
  // work at the new centre), so reset the sold-by selection alongside it.
  const onLocationChange = (v: string) => {
    setLocationFilter(v);
    setSoldByFilter('');
  };

  const hasFilters = !!(
    debouncedSearch ||
    statusFilter ||
    assignedFilter ||
    typeFilter ||
    locationFilter ||
    soldByFilter ||
    assignedFrom ||
    assignedTo
  );

  const clearFilters = () => {
    setSearchInput('');
    setStatusFilter('');
    setAssignedFilter('');
    setTypeFilter('');
    setLocationFilter('');
    setSoldByFilter('');
    setAssignedFrom('');
    setAssignedTo('');
    setRevealed([]);
  };

  const onConfirmStatus = async () => {
    if (!statusTarget) return;
    const next: 0 | 1 = statusTarget.active ? 0 : 1;
    try {
      await toggleStatus.mutateAsync({ id: statusTarget.id, active: next });
      toast.success(next === 1 ? 'Membership activated.' : 'Membership deactivated.');
      setStatusTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  const onConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteRow.mutateAsync(deleteTarget.id);
      toast.success('Membership deleted.');
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : (err as Error).message);
    }
  };

  if (!canView) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Memberships</h1>
          <p className="mt-2 text-13 text-fg-muted">
            You don't have permission to view memberships.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <ListPageHeader
        title="Memberships"
        total={total}
        actions={
          <div className="flex items-center gap-2">
            {perms.export !== false && (
              <>
                <ExportLink
                  href={buildMembershipsExportUrl('pdf', {
                    code: debouncedSearch || undefined,
                    membership_type_id: typeFilter || undefined,
                    assigned: assignedFilter || undefined,
                    status: statusFilter || undefined,
                  })}
                  icon={FileText}
                  label="PDF"
                  title="Export current view to PDF (max 100 rows)"
                />
                <ExportLink
                  href={buildMembershipsExportUrl('excel', {
                    code: debouncedSearch || undefined,
                    membership_type_id: typeFilter || undefined,
                    assigned: assignedFilter || undefined,
                    status: statusFilter || undefined,
                  })}
                  icon={FileSpreadsheet}
                  label="Excel"
                  title="Export current view to Excel (max 1,000 rows)"
                />
              </>
            )}
            {perms.create !== false && (
              <>
                <Button variant="secondary" size="sm" onClick={() => setBulkOpen(true)}>
                  <ListPlus className="size-3.5" />
                  <span className="hidden xs:inline">Bulk codes</span>
                  <span className="xs:hidden">Bulk</span>
                </Button>
                <Button size="sm" onClick={() => setAddOpen(true)}>
                  <Plus className="size-3.5" />
                  <span className="hidden xs:inline">Add membership</span>
                  <span className="xs:hidden">Add</span>
                </Button>
              </>
            )}
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-1.5">
        <ListSearchInput
          value={searchInput}
          onChange={setSearchInput}
          placeholder="Search by code…"
          ariaLabel="Search memberships by code"
        />
        {/* Primary filters — always visible. */}
        <FilterPill
          icon={Tag}
          label="Status"
          value={STATUS_OPTIONS.find((o) => o.id === statusFilter)?.name}
          onClear={() => setStatusFilter('')}
          popover={
            <RadioPicker
              title="Status"
              options={STATUS_OPTIONS}
              value={statusFilter}
              onChange={setStatusFilter}
            />
          }
        />
        <FilterPill
          icon={Crown}
          label="Type"
          value={typeOptions.find((o) => o.id === typeFilter)?.name}
          onClear={() => setTypeFilter('')}
          popover={
            <ComboPicker
              title="Membership type"
              options={typeOptions}
              value={typeFilter}
              onChange={setTypeFilter}
            />
          }
        />

        {/* Secondary filters — revealed via "+ Add filter", removable from
            their own pill (✕ on the empty pill). */}
        {isRevealed('assignment', !!assignedFilter) && (
          <FilterPill
            icon={UserCheck}
            label="Assignment"
            value={ASSIGNED_OPTIONS.find((o) => o.id === assignedFilter)?.name}
            removable
            onRemove={() => {
              setAssignedFilter('');
              hideSecondary('assignment');
            }}
            onClear={() => setAssignedFilter('')}
            popover={
              <RadioPicker
                title="Assignment"
                options={ASSIGNED_OPTIONS}
                value={assignedFilter}
                onChange={setAssignedFilter}
              />
            }
          />
        )}
        {isRevealed('location', !!locationFilter) && (
          <SearchableSelectPill
            icon={MapPin}
            label="Location"
            options={locationOptions}
            value={locationFilter}
            onChange={onLocationChange}
            removable
            onRemove={() => {
              onLocationChange('');
              hideSecondary('location');
            }}
          />
        )}
        {isRevealed('soldBy', !!soldByFilter) && (
          <SearchableSelectPill
            icon={Stethoscope}
            label="Sold by"
            options={soldByOptions}
            value={soldByFilter}
            onChange={setSoldByFilter}
            removable
            onRemove={() => {
              setSoldByFilter('');
              hideSecondary('soldBy');
            }}
          />
        )}
        {isRevealed('assignedAt', !!(assignedFrom || assignedTo)) && (
          <FilterPill
            icon={CalendarRange}
            label="Assigned at"
            value={formatDateRangeLabel(assignedFrom, assignedTo)}
            removable
            onRemove={() => {
              setAssignedFrom('');
              setAssignedTo('');
              hideSecondary('assignedAt');
            }}
            onClear={() => {
              setAssignedFrom('');
              setAssignedTo('');
            }}
            popoverWidth="w-[300px]"
            popover={
              <DateRangePicker
                from={assignedFrom}
                to={assignedTo}
                presets={['today', 'yesterday', 'last7days', 'thisweek', 'thismonth', 'lastmonth']}
                onChange={(from, to) => {
                  setAssignedFrom(from);
                  setAssignedTo(to);
                }}
              />
            }
          />
        )}

        <AddFilterMenu
          items={SECONDARY_FILTERS}
          revealed={revealed}
          onAdd={revealSecondary}
        />
        {hasFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-12p5 font-medium text-fg-muted transition-colors hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          >
            <X className="size-3.5" /> Clear
          </button>
        )}
      </div>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="h-10 pl-4 text-11 font-semibold uppercase tracking-wide text-fg-subtle">
                Patient
              </TableHead>
              <TableHead className="h-10 text-11 font-semibold uppercase tracking-wide text-fg-subtle">
                Code
              </TableHead>
              <TableHead className="h-10 text-11 font-semibold uppercase tracking-wide text-fg-subtle">
                Type
              </TableHead>
              <TableHead className="hidden h-10 w-[180px] md:table-cell text-11 font-semibold uppercase tracking-wide text-fg-subtle">
                Validity
              </TableHead>
              <TableHead className="h-10 w-[110px] text-11 font-semibold uppercase tracking-wide text-fg-subtle">
                Status
              </TableHead>
              <TableHead className="h-10 w-[150px] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isLoading && Array.from({ length: 6 }).map((_, i) => (
              <TableRow key={`sk-${i}`}>
                <TableCell className="py-2.5 pl-4">
                  <div className="flex items-center gap-3">
                    <Skeleton className="size-8 rounded-full" />
                    <Skeleton className="h-4 w-32" />
                  </div>
                </TableCell>
                <TableCell className="py-2.5"><Skeleton className="h-4 w-24" /></TableCell>
                <TableCell className="py-2.5"><Skeleton className="h-4 w-32" /></TableCell>
                <TableCell className="hidden py-2.5 md:table-cell"><Skeleton className="h-4 w-32" /></TableCell>
                <TableCell className="py-2.5"><Skeleton className="h-5 w-20 rounded-full" /></TableCell>
                <TableCell />
              </TableRow>
            ))}
            {!list.isLoading && rows.map((row) => {
              const isAssigned = row.patient && row.patient !== 'N/A';
              const expired = isExpired(row.end_date);
              return (
                <TableRow key={row.id} className="transition-colors hover:bg-surface/40">
                  <TableCell className="py-2.5 pl-4">
                    {isAssigned ? (
                      <div className="flex items-center gap-2">
                        <PatientCell
                          name={row.patient}
                          patientId={row.patient_id}
                          phone={row.patient_phone ?? null}
                          search={debouncedSearch}
                          avatar
                        />
                        {row.is_referral && <Badge variant="accent">Ref</Badge>}
                      </div>
                    ) : (
                      <div className="flex items-center gap-3">
                        <Avatar className="size-8 shrink-0 opacity-60">
                          <AvatarFallback>—</AvatarFallback>
                        </Avatar>
                        <span className="text-13 text-fg-subtle">Unassigned</span>
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="py-2.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-12p5 font-medium text-fg tracking-wide">
                        {row.code}
                      </span>
                      {row.is_student_membership && (
                        <Badge variant="warning">Student</Badge>
                      )}
                    </div>
                    {/* Referral chain shown as a subtitle, not a chip — the
                        legacy admin's addReferral flow inserts referral
                        rows with the SAME code as the parent, so the chip
                        previously read as "every recent membership is a
                        referral" on the first page. The subtitle exposes the
                        relationship only when the parent code is genuinely
                        different from this row's own code, which is the
                        only case where the link is informative. */}
                    {row.parent_membership_code && row.parent_membership_code !== row.code && (
                      <div className="mt-0.5 text-11p5 text-fg-subtle">
                        Referred from <span className="font-mono">{row.parent_membership_code}</span>
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="py-2.5 text-13 text-fg-muted">
                    <span className="truncate" title={row.membership_type_id}>
                      {row.membership_type_id || '—'}
                    </span>
                  </TableCell>
                  <TableCell className="hidden py-2.5 text-12p5 text-fg-muted md:table-cell">
                    {row.start_date || row.end_date
                      ? `${row.start_date ?? '—'} → ${row.end_date ?? '—'}`
                      : '—'}
                  </TableCell>
                  <TableCell className="py-2.5">
                    {expired && isAssigned ? (
                      <Badge variant="warning">Expired</Badge>
                    ) : row.active ? (
                      <Badge variant="success" dot>Active</Badge>
                    ) : (
                      <Badge variant="neutral">Inactive</Badge>
                    )}
                  </TableCell>
                  <TableCell className="py-2.5 pr-3 text-end">
                    <div className="flex items-center justify-end gap-0.5">
                      {isAssigned && hasPermission('memberships.detail.view') && (
                        <RowIconAction
                          icon={Gift}
                          label="Consumption history"
                          onClick={() => setConsumptionTarget(row)}
                        />
                      )}
                      {(row.active ? perms.inactive : perms.active) !== false && (
                        <RowIconAction
                          icon={row.active ? PowerOff : Power}
                          label={row.active ? 'Deactivate' : 'Activate'}
                          onClick={() => setStatusTarget(row)}
                        />
                      )}
                      {perms.edit !== false && (
                        <RowIconAction
                          icon={Pencil}
                          label="Edit"
                          onClick={() => setEditId(row.id)}
                        />
                      )}
                      {perms.delete !== false && (
                        <RowIconAction
                          icon={Trash2}
                          label="Delete"
                          destructive
                          onClick={() => setDeleteTarget(row)}
                        />
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
            {!list.isLoading && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="py-10 text-center">
                  <div className="mx-auto flex max-w-md flex-col items-center justify-center text-center">
                    <Crown className="size-5 text-fg-subtle" />
                    <div className="mt-2 text-13 font-medium text-fg">
                      {hasFilters ? 'No memberships match your filters.' : 'No memberships yet.'}
                    </div>
                    <div className="mt-1 text-12 text-fg-muted">
                      {hasFilters
                        ? 'Try clearing the search or filters.'
                        : 'Create one with the Add membership button.'}
                    </div>
                  </div>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>

      {totalPages > 1 && (
        <div className="flex items-center justify-between gap-3 px-1">
          <div className="flex items-center gap-2 text-12 text-fg-muted nums-tabular">
            <span>{(page - 1) * perPage + 1}–{Math.min(page * perPage, total)} of {total.toLocaleString()}</span>
            <select
              value={perPage}
              onChange={(e) => setPerPage(Number(e.target.value))}
              className="h-7 rounded-md bg-elevated px-1.5 text-12 ring-1 ring-inset ring-hairline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            >
              {PAGE_SIZE_OPTIONS.map((n) => <option key={n} value={n}>{n}/page</option>)}
            </select>
          </div>
          <div className="flex items-center gap-1">
            <Button variant="secondary" size="sm" disabled={page <= 1 || list.isFetching} onClick={() => setPage((p) => Math.max(1, p - 1))}>
              <ChevronLeft className="size-3.5" /> Prev
            </Button>
            <div className="px-2 text-12 text-fg-muted">
              Page <span className="font-medium text-fg">{page}</span> of {totalPages}
            </div>
            <Button variant="secondary" size="sm" disabled={page >= totalPages || list.isFetching} onClick={() => setPage((p) => p + 1)}>
              Next <ChevronRight className="size-3.5" />
            </Button>
          </div>
        </div>
      )}

      <MembershipFormDialog open={addOpen} onOpenChange={setAddOpen} />
      <MembershipBulkCodesDialog open={bulkOpen} onOpenChange={setBulkOpen} />
      <MembershipFormDialog
        open={editId != null}
        onOpenChange={(o) => !o && setEditId(null)}
        membershipId={editId}
      />

      <MembershipConsumptionDialog
        membershipId={consumptionTarget?.id ?? null}
        code={consumptionTarget?.code}
        type={consumptionTarget?.membership_type_id}
        onClose={() => setConsumptionTarget(null)}
      />

      {/* Status toggle confirm */}
      <Dialog open={!!statusTarget} onOpenChange={(o) => !o && !toggleStatus.isPending && setStatusTarget(null)}>
        <DialogContent className="max-w-sm p-0 overflow-hidden">
          <DialogHero
            icon={statusTarget?.active ? PowerOff : Power}
            tone={statusTarget?.active ? 'warning' : 'brand'}
            title={statusTarget?.active ? 'Deactivate membership?' : 'Activate membership?'}
            description={
              statusTarget
                ? statusTarget.active
                  ? `Code “${statusTarget.code}” will be marked inactive. The patient (if any) keeps the record but membership privileges are paused.`
                  : `Code “${statusTarget.code}” will be marked active and become usable again.`
                : 'Confirm to continue.'
            }
          />
          <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
            <Button variant="secondary" size="sm" onClick={() => setStatusTarget(null)} disabled={toggleStatus.isPending}>
              Cancel
            </Button>
            <Button
              variant={statusTarget?.active ? 'secondary' : 'primary'}
              size="sm"
              onClick={onConfirmStatus}
              disabled={toggleStatus.isPending}
              className={statusTarget?.active ? 'text-danger' : undefined}
            >
              {toggleStatus.isPending && <Loader2 className="size-3.5 animate-spin" />}
              {statusTarget?.active ? 'Deactivate' : 'Activate'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirm */}
      <Dialog open={!!deleteTarget} onOpenChange={(o) => !o && !deleteRow.isPending && setDeleteTarget(null)}>
        <DialogContent className="max-w-sm p-0 overflow-hidden">
          <DialogHero
            icon={Trash2}
            tone="danger"
            title="Delete membership?"
            description={
              deleteTarget
                ? `Code “${deleteTarget.code}” will be permanently removed. This will fail server-side if the code is currently assigned to a patient.`
                : 'Confirm to delete.'
            }
          />
          <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
            <Button variant="secondary" size="sm" onClick={() => setDeleteTarget(null)} disabled={deleteRow.isPending}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" onClick={onConfirmDelete} disabled={deleteRow.isPending}>
              {deleteRow.isPending && <Loader2 className="size-3.5 animate-spin" />}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function isExpired(endDate: string | null): boolean {
  if (!endDate) return false;
  const t = Date.parse(endDate);
  if (Number.isNaN(t)) return false;
  return t < Date.now();
}

function RowIconAction({
  icon: Icon,
  label,
  onClick,
  destructive,
}: {
  icon: typeof Pencil;
  label: string;
  onClick: () => void;
  destructive?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        'inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors',
        'hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
        destructive ? 'hover:text-danger' : 'hover:text-fg',
      )}
    >
      <Icon className="size-3.5" />
    </button>
  );
}

/**
 * Build a URL for the memberships export endpoints. Filters mirror the
 * subset that the backend's exportPdf/exportDocs methods understand:
 *  - `code` — exact match
 *  - `membership_type_id` — id
 *  - `assigned` — "1" / "0"
 *  - `status` — "1" / "0" (active/inactive). The SPA's status filter
 *    also has "expired", which the backend can't distinguish at the SQL
 *    level, so we forward "active" as 1 and "inactive" as 0 and skip the
 *    rest. Better to leak a few extra rows in the export than to miss
 *    rows the operator expects to see.
 */
function buildMembershipsExportUrl(
  format: 'pdf' | 'excel',
  filters: {
    code?: string;
    membership_type_id?: string;
    assigned?: string;
    status?: string;
  },
): string {
  const path = format === 'pdf' ? '/api/memberships/export/pdf' : '/api/memberships/export/excel';
  const params = new URLSearchParams();
  if (filters.code) params.set('code', filters.code);
  if (filters.membership_type_id) params.set('membership_type_id', filters.membership_type_id);
  if (filters.assigned) params.set('assigned', filters.assigned);
  if (filters.status === 'active') params.set('status', '1');
  else if (filters.status === 'inactive') params.set('status', '0');
  if (format === 'excel') params.set('ext', 'xlsx');
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

/**
 * Anchor styled like the secondary Button. Uses a plain `<a>` so the
 * browser handles the file save dialog natively (cookie auth ride-along
 * just works because the SPA is on the same origin via the Vite proxy).
 */
function ExportLink({
  href,
  icon: Icon,
  label,
  title,
}: {
  href: string;
  icon: typeof FileText;
  label: string;
  title?: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={title}
      className={cn(
        'inline-flex h-8 items-center gap-1.5 rounded-lg bg-elevated px-2.5 text-12p5 font-medium text-fg-muted ring-1 ring-inset ring-hairline shadow-xs',
        'transition-colors hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
      )}
    >
      <Icon className="size-3.5" />
      {label}
    </a>
  );
}

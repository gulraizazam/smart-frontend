import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  Loader2,
  Pencil,
  Power,
  PowerOff,
  Search,
  Sparkles,
  Tag,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { toast } from '@/lib/toast';
import { ComboPicker, FilterPill, RadioPicker } from '@/components/filters/filter-pill';
import { ListPageHeader } from '@/components/ui/list-page-header';
import { ListSearchInput } from '@/components/ui/list-search-input';
import { PhoneLink } from '@/components/ui/phone-link';
import { CopyableId } from '@/components/ui/copyable-id';
import { RowActionsMenu } from '@/components/ui/row-actions-menu';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatPhone, formatTableDate } from '@/lib/format';
import { usePermissions } from '@/lib/permissions';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { UserAvatar } from '@/components/ui/user-avatar';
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
import { PatientFormDialog } from '@/components/patients/patient-form-dialog';
import type { PatientDatatableResponse } from '@/components/patients/types';

type SortField = 'name' | 'created_at' | 'phone';
type SortDir = 'asc' | 'desc';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

export default function PatientsPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { has } = usePermissions();

  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput.trim(), 300);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  /* Gender filter — server accepts `gender` as the raw enum value (1=Male,
     2=Female) per config/constants.gender_array. Empty string = no filter. */
  const [genderFilter, setGenderFilter] = useState<string>('');
  /* Membership filter — filtered by MembershipType id. The lookup options
     arrive on `filter_values.memberships` in the datatable response; we
     cache the first non-empty response so the pill still has labels after
     query-key changes. */
  const [membershipFilter, setMembershipFilter] = useState<string>('');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [sortField, setSortField] = useState<SortField>('created_at');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [editPatientId, setEditPatientId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: number; name: string } | null>(null);
  // Activate/deactivate confirmation target. Mirrors the deleteTarget shape
  // and the products/memberships modules' pattern — we never mutate status
  // straight from the row click; the user must confirm in the dialog first.
  const [statusTarget, setStatusTarget] = useState<{ id: number; name: string; active: boolean } | null>(null);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, statusFilter, genderFilter, membershipFilter, perPage]);

  const patients = useQuery({
    queryKey: ['patients', 'datatable', page, perPage, debouncedSearch, statusFilter, genderFilter, membershipFilter, sortField, sortDir],
    placeholderData: keepPreviousData,
    queryFn: () =>
      api.post<PatientDatatableResponse>(
        '/api/patients/datatable',
        {
          pagination: { page, perpage: perPage },
          query: {
            search: {
              // `q` is the unified search field — same engine Plans uses
              // (see PatientService::applyOptimizedFilters `q` handler):
              // classifier routes the input to id / phone / name buckets
              // server-side. Sending `name`/`phone`/`patient_id` instead
              // would only match that single column (the old behaviour
              // and the reason "03212423100" returned no rows).
              ...(debouncedSearch ? { q: debouncedSearch } : {}),
              ...(statusFilter !== 'all' ? { status: statusFilter === 'active' ? '1' : '0' } : {}),
              ...(genderFilter ? { gender: genderFilter } : {}),
              ...(membershipFilter ? { membership: membershipFilter } : {}),
            },
            sort: { field: sortField, sort: sortDir },
          },
        },
        { raw: true },
      ),
  });

  const onSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const rows = patients.data?.data ?? [];
  const meta = patients.data?.meta;
  const total = meta?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const hasFilters = !!(debouncedSearch || statusFilter !== 'all' || genderFilter || membershipFilter);

  /* MembershipType lookup — the datatable response ships a { name: id } map
     under filter_values.memberships. Cache the first non-empty map so the
     pill keeps resolving labels while a filter is in flight. */
  const filterValues = patients.data?.filter_values as
    | { memberships?: Record<string, number | string> }
    | undefined;
  const membershipOptions = Object.entries(filterValues?.memberships ?? {}).map(
    ([name, id]) => ({ id: String(id), name }),
  );
  const membershipLabel = membershipOptions.find((o) => o.id === membershipFilter)?.name;
  // Row/field gates come from the datatable response (PatientService::getPermissions).
  // `!== false` defaults to allow when the key is absent — legacy responses
  // that predate the flag shouldn't hide actions.
  const canViewContact = patients.data?.permissions?.contact !== false;
  const canEdit = patients.data?.permissions?.edit !== false;
  const canDelete = patients.data?.permissions?.delete !== false;
  const canActivate = patients.data?.permissions?.active !== false && has('patients.activate');
  const canInactivate = patients.data?.permissions?.inactive !== false && has('patients.deactivate');

  const clearFilters = () => {
    setSearchInput('');
    setStatusFilter('all');
    setGenderFilter('');
    setMembershipFilter('');
  };

  // DELETE — server returns an error if the patient has child records
  // (PatientService::delete line 351). We surface the message directly.
  const deleteMut = useMutation({
    mutationFn: (id: number) => api.delete(`/api/patients/${id}`),
    onSuccess: () => {
      setDeleteTarget(null);
      qc.invalidateQueries({ queryKey: ['patients', 'datatable'] });
    },
  });

  // Row-level Activate/Deactivate — legacy datatable module still uses the
  // POST `/status` envelope (mirrors /patients/{id} patient-detail page).
  // Toast wording follows the next-state so success copy matches what the
  // user just confirmed in the dialog ("Patient activated." vs "deactivated.").
  const statusMut = useMutation({
    mutationFn: ({ id, next }: { id: number; next: 0 | 1 }) =>
      api.post('/api/patients/status', { id, status: next }),
    onSuccess: (_data, vars) => {
      toast.success(vars.next === 1 ? 'Patient activated.' : 'Patient deactivated.');
      setStatusTarget(null);
      qc.invalidateQueries({ queryKey: ['patients', 'datatable'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not update status'),
  });

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <ListPageHeader title="Patients" total={total} />

      {/* Command rail — same shape as Leads. Filter pills flow inline
          with the search pill; shared primitives come from
          '@/components/filters/filter-pill'. */}
      <div className="flex flex-wrap items-center gap-1.5">
        <ListSearchInput
          value={searchInput}
          onChange={setSearchInput}
          placeholder="Search by name…"
          ariaLabel="Search patients"
        />
        <FilterPill
          icon={Tag}
          label="Status"
          value={statusFilter === 'active' ? 'Active' : statusFilter === 'inactive' ? 'Inactive' : undefined}
          onClear={() => setStatusFilter('all')}
          popover={
            <RadioPicker
              title="Status"
              options={[
                { id: 'active', name: 'Active' },
                { id: 'inactive', name: 'Inactive' },
              ]}
              value={statusFilter === 'all' ? '' : statusFilter}
              onChange={(v) => setStatusFilter((v || 'all') as typeof statusFilter)}
            />
          }
        />
        <FilterPill
          icon={Users}
          label="Gender"
          value={genderFilter === '1' ? 'Male' : genderFilter === '2' ? 'Female' : undefined}
          onClear={() => setGenderFilter('')}
          popover={
            <RadioPicker
              title="Gender"
              options={[
                { id: '1', name: 'Male' },
                { id: '2', name: 'Female' },
              ]}
              value={genderFilter}
              onChange={setGenderFilter}
            />
          }
        />
        <FilterPill
          icon={Sparkles}
          label="Membership"
          value={membershipLabel}
          onClear={() => setMembershipFilter('')}
          popover={
            <ComboPicker
              title="Membership"
              options={membershipOptions}
              value={membershipFilter}
              onChange={setMembershipFilter}
            />
          }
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
        {/* Desktop table */}
        <div className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow className="border-b border-hairline">
                <TableHead className="w-[34%] pl-4">
                  <SortHeader label="Patient" field="name" current={sortField} dir={sortDir} onSort={onSort} />
                </TableHead>
                <TableHead className="w-[10%] whitespace-nowrap" title="Most recent visit the patient arrived for">Last visit</TableHead>
                <TableHead className="w-[8%] text-right" title="Active plans on this patient">Plans</TableHead>
                <TableHead className="w-[12%] text-right" title="Total outstanding across active plans">Outstanding</TableHead>
                <TableHead className="hidden w-[10%] text-right xl:table-cell" title="Lifetime spend (cash received)">LTV</TableHead>
                <TableHead className="hidden w-[10%] xl:table-cell" title="Next scheduled appointment">Next visit</TableHead>
                <TableHead className="w-[8%]">Status</TableHead>
                <TableHead className="w-[100px] pr-3 text-end" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {patients.isLoading && Array.from({ length: 8 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-9 w-full max-w-[260px]" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-16" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="ml-auto h-4 w-8" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="ml-auto h-4 w-16" /></TableCell>
                  <TableCell className="hidden py-2.5 xl:table-cell"><Skeleton className="ml-auto h-4 w-16" /></TableCell>
                  <TableCell className="hidden py-2.5 xl:table-cell"><Skeleton className="h-4 w-16" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-14 rounded-full" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}
              {!patients.isLoading && rows.map((p) => {
                const outstanding = Number(p.outstanding_balance ?? 0);
                const ltv = Number(p.lifetime_value ?? 0);
                const activePlans = Number(p.active_packages_count ?? 0);
                const memberBadge = p.membership?.code ? membershipBadge(p.membership.type) : null;
                return (
                  <TableRow
                    key={p.id}
                    className="group cursor-pointer"
                    onClick={() => navigate(`/patients/${p.id}`)}
                    title={p.created_at ? `Added ${formatTableDate(p.created_at).date}` : undefined}
                  >
                    <TableCell className="py-2.5 pl-4 relative before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-accent-cyan before:opacity-0 group-hover:before:opacity-100 before:transition-opacity">
                      <div className="flex items-center gap-3">
                        <UserAvatar className="size-8 shrink-0" name={p.name} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                            <span className="truncate text-13 font-medium text-fg">
                              {p.name || 'Unnamed patient'}
                            </span>
                            {p.is_at_risk && (
                              <span
                                className="inline-flex items-center whitespace-nowrap rounded-full bg-rose-50 px-1.5 py-0.5 text-11 font-semibold text-rose-700 ring-1 ring-rose-200"
                                title="Patient is in the dashboard at-risk pool"
                              >
                                At-risk
                              </span>
                            )}
                            {memberBadge && (
                              <Badge variant={memberBadge.variant}>{memberBadge.label}</Badge>
                            )}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-11 text-fg-subtle">
                            <CopyableId value={String(p.id)} ariaLabel={`Copy patient id C-${p.id}`}>C-{p.id}</CopyableId>
                            {canViewContact && p.phone && (
                              <>
                                <span className="text-fg-subtle/40">·</span>
                                <PhoneLink phone={formatPhone(p.phone)} />
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="py-2.5 text-12">
                      <LastVisitCell daysAgo={p.last_visit_days_ago ?? null} iso={p.last_visit_at ?? null} />
                    </TableCell>
                    <TableCell className="py-2.5 text-right nums-tabular">
                      {activePlans > 0 ? (
                        <span className="font-medium text-fg">{activePlans}</span>
                      ) : (
                        <span className="text-fg-subtle">—</span>
                      )}
                    </TableCell>
                    <TableCell className="py-2.5 text-right nums-tabular text-12p5">
                      {outstanding > 0 ? (
                        <span className="font-medium text-warning">{fmtPKR(outstanding)}</span>
                      ) : outstanding < 0 ? (
                        <span className="font-medium text-info">{fmtPKR(outstanding)}</span>
                      ) : (
                        <span className="text-fg-subtle">—</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden py-2.5 text-right nums-tabular text-12p5 xl:table-cell">
                      {ltv > 0 ? (
                        <span className="text-fg">{fmtPKR(ltv)}</span>
                      ) : (
                        <span className="text-fg-subtle">—</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden py-2.5 text-12 xl:table-cell">
                      {p.next_appointment_at ? (
                        <span className="whitespace-nowrap text-fg">
                          {new Date(p.next_appointment_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                        </span>
                      ) : (
                        <span className="text-fg-subtle">—</span>
                      )}
                    </TableCell>
                    <TableCell className="py-2.5">
                      {p.active ? (
                        <Badge variant="success" dot>Active</Badge>
                      ) : (
                        <Badge variant="neutral" dot>Inactive</Badge>
                      )}
                    </TableCell>
                    <TableCell className="py-2.5 pr-3 text-end" onClick={(e) => e.stopPropagation()}>
                      {/* Row actions collapsed into a kebab (⋯) menu. Permission
                          gates set `hidden` so the menu lists only what the user
                          may actually do; an all-gated row shows no kebab. */}
                      <RowActionsMenu
                        label={`Actions for ${p.name || 'patient'}`}
                        actions={[
                          { icon: Eye, label: 'View patient', onClick: () => navigate(`/patients/${p.id}`) },
                          {
                            icon: p.active ? PowerOff : Power,
                            label: p.active ? 'Deactivate' : 'Activate',
                            hidden: !(p.active ? canInactivate : canActivate),
                            onClick: () => setStatusTarget({ id: p.id, name: p.name, active: !!p.active }),
                          },
                          { icon: Pencil, label: 'Edit', hidden: !canEdit, onClick: () => setEditPatientId(p.id) },
                          {
                            icon: Trash2,
                            label: 'Delete',
                            destructive: true,
                            hidden: !canDelete,
                            onClick: () => setDeleteTarget({ id: p.id, name: p.name }),
                          },
                        ]}
                      />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>

        {/* Mobile cards */}
        <div className="divide-y divide-hairline/70 md:hidden">
          {patients.isLoading && Array.from({ length: 4 }).map((_, i) => (
            <div key={`m-sk-${i}`} className="p-4">
              <Skeleton className="h-12 w-full" />
            </div>
          ))}
          {!patients.isLoading && rows.map((p) => (
            <div
              key={p.id}
              className="flex items-center gap-3 p-4 transition-colors hover:bg-surface"
            >
              <button
                type="button"
                onClick={() => navigate(`/patients/${p.id}`)}
                className="flex flex-1 items-center gap-3 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue"
              >
                <UserAvatar className="size-10 shrink-0" name={p.name} />
                <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="truncate text-14 font-medium text-fg">{p.name || 'Unnamed patient'}</div>
                  {p.active ? (
                    <Badge variant="success" dot>Active</Badge>
                  ) : (
                    <Badge variant="neutral" dot>Inactive</Badge>
                  )}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-12 text-fg-subtle">
                  <CopyableId value={String(p.id)} ariaLabel={`Copy patient id C-${p.id}`}>C-{p.id}</CopyableId>
                  {canViewContact && p.phone && (
                    <>
                      <span className="text-fg-subtle/40">·</span>
                      <PhoneLink phone={formatPhone(p.phone)} />
                    </>
                  )}
                  {p.is_at_risk && (
                    <span className="inline-flex items-center rounded-full bg-rose-50 px-1.5 py-0.5 text-11 font-semibold text-rose-700 ring-1 ring-rose-200">
                      At-risk
                    </span>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-11p5">
                  {(p.last_visit_days_ago ?? null) !== null && (
                    <span className="text-fg-subtle">
                      Last visit{' '}
                      <span className={cn(
                        'nums-tabular font-medium',
                        (p.last_visit_days_ago ?? 0) <= 30 ? 'text-fg' : (p.last_visit_days_ago ?? 0) <= 90 ? 'text-amber-600' : 'text-rose-600',
                      )}>
                        {p.last_visit_days_ago}d ago
                      </span>
                    </span>
                  )}
                  {Number(p.active_packages_count ?? 0) > 0 && (
                    <span className="text-fg-subtle">
                      <span className="font-medium text-fg nums-tabular">{p.active_packages_count}</span> plans
                    </span>
                  )}
                  {Number(p.outstanding_balance ?? 0) > 0 && (
                    <span className="text-fg-subtle">
                      Owed{' '}
                      <span className="font-medium text-warning nums-tabular">
                        {fmtPKR(Number(p.outstanding_balance))}
                      </span>
                    </span>
                  )}
                </div>
                </div>
              </button>
              {(p.active ? canInactivate : canActivate) && (
                <RowIconAction
                  icon={p.active ? PowerOff : Power}
                  label={p.active ? 'Deactivate' : 'Activate'}
                  onClick={() => setStatusTarget({ id: p.id, name: p.name, active: !!p.active })}
                />
              )}
            </div>
          ))}
        </div>

        {!patients.isLoading && rows.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <Search className="size-5" />
            </div>
            <h3 className="mt-4 text-14 font-medium text-fg">
              {hasFilters ? 'No patients match your filters' : 'No patients yet'}
            </h3>
            <p className="mt-1 max-w-xs text-12p5 text-fg-muted">
              {hasFilters ? 'Try clearing filters or adjusting your search.' : 'Add your first patient to get started.'}
            </p>
            {hasFilters && (
              <Button size="sm" variant="secondary" className="mt-4" onClick={clearFilters}>
                Clear filters
              </Button>
            )}
          </div>
        )}

        {patients.error && (
          <div className="border-t border-hairline bg-danger-soft px-4 py-3 text-12p5 text-danger">
            Couldn't load patients: {(patients.error as Error).message}
          </div>
        )}

        {!!meta && rows.length > 0 && (
          <div className="flex flex-col items-center justify-between gap-3 border-t border-hairline px-4 py-3 sm:flex-row">
            <div className="flex items-center gap-2 text-12p5 text-fg-muted">
              <span>Rows per page</span>
              <Select
                value={String(perPage)}
                onChange={(e) => setPerPage(Number(e.target.value))}
                className="h-8 w-20"
              >
                {PAGE_SIZE_OPTIONS.map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </Select>
              <span className="ml-2">
                {(page - 1) * perPage + 1}–{Math.min(page * perPage, total)} of {total.toLocaleString()}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <Button variant="secondary" size="sm" disabled={page <= 1 || patients.isFetching} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                <ChevronLeft className="size-3.5" /> Prev
              </Button>
              <div className="px-2 text-12p5 text-fg-muted">
                Page <span className="font-medium text-fg">{page}</span> of {totalPages}
              </div>
              <Button variant="secondary" size="sm" disabled={page >= totalPages || patients.isFetching} onClick={() => setPage((p) => p + 1)}>
                Next <ChevronRight className="size-3.5" />
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Edit modal — patients are never created here; they appear after a
          consultation, appointment, or treatment is booked with a new phone. */}
      {editPatientId !== null && (
        <PatientFormDialog
          patientId={editPatientId}
          open={editPatientId !== null}
          onOpenChange={(o) => !o && setEditPatientId(null)}
        />
      )}

      {/* Activate / Deactivate confirm — same dialog pattern as products /
          memberships. Hero icon + tone flip based on the direction we're
          moving in; the destructive look only kicks in for deactivate. */}
      <Dialog
        open={statusTarget !== null}
        onOpenChange={(o) => !o && !statusMut.isPending && setStatusTarget(null)}
      >
        <DialogContent className="max-w-sm p-0 overflow-hidden">
          <DialogHero
            icon={statusTarget?.active ? PowerOff : Power}
            tone={statusTarget?.active ? 'warning' : 'brand'}
            title={statusTarget?.active ? 'Deactivate patient?' : 'Activate patient?'}
            description={
              statusTarget ? (
                <>
                  <span className="font-medium text-fg">{statusTarget.name || 'This patient'}</span>{' '}
                  {statusTarget.active
                    ? 'will be marked inactive. They stay in records but get hidden from active pickers and lists. You can reactivate them anytime.'
                    : 'will be marked active again and show up in the standard patient pickers and lists.'}
                </>
              ) : (
                'Confirm to continue.'
              )
            }
          />
          <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setStatusTarget(null)}
              disabled={statusMut.isPending}
            >
              Cancel
            </Button>
            <Button
              variant={statusTarget?.active ? 'secondary' : 'primary'}
              size="sm"
              onClick={() =>
                statusTarget &&
                statusMut.mutate({ id: statusTarget.id, next: statusTarget.active ? 0 : 1 })
              }
              disabled={statusMut.isPending}
              className={statusTarget?.active ? 'text-danger' : undefined}
            >
              {statusMut.isPending && <Loader2 className="size-3.5 animate-spin" />}
              {statusTarget?.active ? 'Deactivate' : 'Activate'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirm — server may reject with a list of blocking child records */}
      <Dialog open={deleteTarget !== null} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="max-w-md p-0 overflow-hidden">
          <DialogHero
            icon={Trash2}
            tone="danger"
            title="Delete patient?"
            description={
              <>
                {deleteTarget?.name && <span className="font-medium text-fg">{deleteTarget.name}</span>} will be soft-deleted.{' '}
                <span className="font-medium text-danger">This cannot be undone.</span>{' '}
                The server will reject this if related leads or appointments exist — you'll see the reason here.
              </>
            }
          />
          {deleteMut.error && (
            <div role="alert" className="mx-5 mt-3 rounded-lg bg-danger-soft px-3 py-2 text-12p5 text-danger ring-1 ring-inset ring-danger/20">
              {(deleteMut.error as ApiError).message}
            </div>
          )}
          <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
            <Button variant="secondary" size="sm" onClick={() => setDeleteTarget(null)} disabled={deleteMut.isPending}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" onClick={() => deleteTarget && deleteMut.mutate(deleteTarget.id)} disabled={deleteMut.isPending}>
              {deleteMut.isPending && <Loader2 className="size-4 animate-spin" />}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {(deleteMut.isSuccess || deleteMut.isError) && (
        <FlashFeedback type={deleteMut.isSuccess ? 'success' : 'danger'} onDismiss={() => deleteMut.reset()}>
          {deleteMut.isSuccess ? 'Patient deleted' : null}
        </FlashFeedback>
      )}
    </div>
  );
}

function SortHeader({
  label,
  field,
  current,
  dir,
  onSort,
}: {
  label: string;
  field: SortField;
  current: SortField;
  dir: SortDir;
  onSort: (f: SortField) => void;
}) {
  const active = current === field;
  const Icon = !active ? ArrowUpDown : dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => onSort(field)}
      className={cn(
        'group/sort -mx-1 inline-flex items-center gap-1 rounded px-1 py-0.5 transition-colors',
        'hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue',
        active ? 'text-fg' : 'text-fg-subtle',
      )}
    >
      <span className="text-11 font-semibold uppercase tracking-wide">{label}</span>
      <Icon className={cn('size-3 transition-opacity', active ? 'opacity-100' : 'opacity-0 group-hover/sort:opacity-60')} />
    </button>
  );
}

function RowIconAction({
  icon: Icon,
  label,
  onClick,
  destructive,
}: {
  icon: typeof Eye;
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

function FlashFeedback({ type, children, onDismiss }: { type: 'success' | 'danger'; children: React.ReactNode; onDismiss: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDismiss, 3000);
    return () => clearTimeout(t);
  }, [onDismiss]);
  if (!children) return null;
  return (
    <div
      role="status"
      className={cn(
        'fixed bottom-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 rounded-lg px-3 py-2 text-13 shadow-md ring-1 ring-inset',
        type === 'success' ? 'bg-success-soft text-success ring-success/20' : 'bg-danger-soft text-danger ring-danger/20',
      )}
    >
      <Check className="size-3.5" /> {children}
    </div>
  );
}

/**
 * Last-visit cell — colour-coded by recency band so lapsed patients
 * stand out at a glance:
 *   • neutral  ≤30d (active)
 *   • amber    31–90d (cooling)
 *   • rose     >90d  (lapsed — at-risk territory)
 *   • subtle   never (no arrived appointment on file)
 */
function LastVisitCell({ daysAgo, iso }: { daysAgo: number | null; iso: string | null }) {
  if (daysAgo === null || iso === null) {
    return <span className="text-11p5 text-fg-subtle/70">Never</span>;
  }
  const tone =
    daysAgo <= 30
      ? 'text-fg'
      : daysAgo <= 90
        ? 'text-amber-600'
        : 'text-rose-600';
  const date = new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return (
    <div className={cn('leading-tight', tone)} title={`Last visit on ${date}`}>
      <div className="whitespace-nowrap nums-tabular">{daysAgo}d ago</div>
      <div className="text-11 opacity-80">{date}</div>
    </div>
  );
}

/** Compact PKR formatter — "12,400" / "1.2K" / "1.4M". */
function fmtPKR(n: number): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? '−' : '';
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(abs >= 10_000 ? 0 : 1)}K`;
  return `${sign}${Math.round(abs).toLocaleString()}`;
}

/**
 * Map a membership type name to its patient-list badge. Gold tiers
 * (including "Renewal - Gold Membership") read "Gold Member" in gold;
 * Student reads "Student Member" in blue. Any other type falls back to
 * its own name (or a plain "Member") in blue.
 */
export function membershipBadge(
  type: string | null | undefined,
): { label: string; variant: 'warning' | 'brand' } {
  const t = (type ?? '').toLowerCase();
  if (t.includes('gold')) return { label: 'Gold Member', variant: 'warning' };
  if (t.includes('student')) return { label: 'Student Member', variant: 'brand' };
  return { label: type || 'Member', variant: 'brand' };
}

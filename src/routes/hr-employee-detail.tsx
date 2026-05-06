import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import {
  ArrowLeft,
  Briefcase,
  Building2,
  Calendar,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Heart,
  Loader2,
  Mail,
  MapPin,
  MoreHorizontal,
  Pencil,
  Phone,
  Power,
  PowerOff,
  Shield,
  Trash2,
  Upload,
  UserCircle2,
  Wallet,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatPhone, initials } from '@/lib/format';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { safeHref } from '@/lib/url';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import type { EmployeeDetail, EmployeeDocument } from '@/components/hr/employee-types';
import { useAppDispatch, useAppSelector } from '@/store';
import { closeDialog, openDialog } from '@/store/hr-employees-slice';

/**
 * Employee detail page — hero header (brand gradient + overlapping avatar)
 * over a two-column detail grid. URL: /hr/employees/:id.
 *
 *   GET    /api/hr/employees/{id}
 *   DELETE /api/hr/employees/{id}
 *   PATCH  /api/hr/employees/{id}/status
 */
export default function HrEmployeeDetailPage() {
  const { id } = useParams<{ id: string }>();
  const userId = id ? Number(id) : NaN;
  const navigate = useNavigate();
  const qc = useQueryClient();
  const dispatch = useAppDispatch();
  const dialog = useAppSelector((s) => s.hrEmployees.dialog);
  const { has } = usePermissions();

  const canManage = has('hr_employees_manage');
  const canManageDocs = has('hr_documents_manage');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [docToDelete, setDocToDelete] = useState<EmployeeDocument | null>(null);

  const detail = useQuery({
    queryKey: ['hr-employees', 'detail', userId],
    queryFn: () => api.get<EmployeeDetail>(`/api/hr/employees/${userId}`),
    enabled: Number.isFinite(userId),
  });

  const deleteMut = useMutation({
    mutationFn: () => api.delete(`/api/hr/employees/${userId}`),
    onSuccess: () => {
      toast.error('Employee deleted');
      dispatch(closeDialog());
      qc.invalidateQueries({ queryKey: ['hr-employees', 'datatable'] });
      navigate('/hr/employees');
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not delete employee'),
  });

  const deleteDocMut = useMutation({
    mutationFn: (docId: number) => api.delete(`/api/hr/employees/documents/${docId}`),
    onSuccess: () => {
      toast.success('Document deleted');
      setDocToDelete(null);
      qc.invalidateQueries({ queryKey: ['hr-employees', 'detail', userId] });
    },
    onError: (err) =>
      toast.error((err as ApiError).message || 'Could not delete document'),
  });

  const uploadDocMut = useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.append('document', file);
      return api.post<{ id: number; file_name: string }>(
        `/api/hr/employees/${userId}/documents`,
        fd,
      );
    },
    onSuccess: (res) => {
      toast.success(`Uploaded ${res.file_name}`);
      qc.invalidateQueries({ queryKey: ['hr-employees', 'detail', userId] });
    },
    onError: (err) => {
      const e = err as ApiError;
      const fieldErrors = e.errors as Record<string, string[]> | undefined;
      const fieldMsg = fieldErrors?.document?.[0];
      toast.error(fieldMsg || e.message || 'Could not upload document');
    },
  });

  const statusMut = useMutation({
    mutationFn: (vars: { status: 0 | 1 }) =>
      api.patch(`/api/hr/employees/${userId}/status`, { status: vars.status }),
    onSuccess: (_data, vars) => {
      if (vars.status === 1) toast.success('Employee activated');
      else toast.error('Employee deactivated');
      dispatch(closeDialog());
      qc.invalidateQueries({ queryKey: ['hr-employees', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['hr-employees', 'detail', userId] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not update status'),
  });

  if (!Number.isFinite(userId)) return <NotFound />;

  if (detail.isLoading) {
    return (
      <div className="flex min-h-[calc(100vh-48px)] flex-col">
        <Skeleton className="h-[180px] w-full" />
        <div className="mx-auto w-full max-w-[1100px] -mt-10 space-y-4 px-4 py-5 sm:px-6 lg:px-8">
          <Skeleton className="h-28 w-full" />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Skeleton className="h-64" />
            <Skeleton className="h-64" />
          </div>
        </div>
      </div>
    );
  }

  if (detail.error || !detail.data) {
    return (
      <div className="mx-auto max-w-xl px-4 py-12 text-center">
        <Card className="p-5">
          <h2 className="text-base font-semibold">Employee not found</h2>
          <p className="mt-1 text-[12.5px] text-fg-muted">
            {(detail.error as Error | undefined)?.message || `No employee with id ${userId}.`}
          </p>
          <Button variant="secondary" size="sm" className="mt-4" asChild>
            <Link to="/hr/employees">
              <ArrowLeft className="size-3.5" /> Back to employees
            </Link>
          </Button>
        </Card>
      </div>
    );
  }

  const d = detail.data;
  const p = d.personal_information;
  const e = d.employment_details;
  const ec = d.emergency_contact;
  const docs = d.documents ?? [];
  const isActive = !!p.active;
  const tenure = tenureSince(e.hire_date);
  const hasEc = !!(ec && (ec.name || ec.phone || ec.relation));

  return (
    <div className="flex min-h-[calc(100vh-48px)] flex-col">
      {/* Sticky top nav — minimal, lets the hero breathe */}
      <div className="sticky top-0 z-30 border-b border-hairline bg-surface/85 backdrop-blur supports-[backdrop-filter]:bg-surface/70">
        <div className="mx-auto flex max-w-[1100px] items-center gap-3 px-4 py-2.5 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => navigate('/hr/employees')}
            className="inline-flex items-center gap-1 text-[12.5px] text-fg-muted transition-colors hover:text-fg"
          >
            <ArrowLeft className="size-3.5" /> Employees
          </button>
          <div className="mx-1 h-4 w-px bg-hairline" aria-hidden />
          <span className="truncate text-[13px] font-medium text-fg">{p.name}</span>
          <div className="ml-auto flex items-center gap-1.5">
            {canManage && (
              <Button size="sm" onClick={() => navigate(`/hr/employees/${d.id}/edit`)}>
                <Pencil className="size-3.5" /> Edit
              </Button>
            )}
            {canManage && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="secondary" size="sm" aria-label="More actions">
                    <MoreHorizontal className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-[180px]">
                  <DropdownMenuItem
                    onSelect={() =>
                      dispatch(
                        openDialog({
                          kind: 'status',
                          userId: d.id,
                          name: p.name,
                          nextStatus: isActive ? 0 : 1,
                        }),
                      )
                    }
                  >
                    {isActive ? <PowerOff className="size-3.5" /> : <Power className="size-3.5" />}
                    {isActive ? 'Deactivate' : 'Activate'}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onSelect={() =>
                      dispatch(openDialog({ kind: 'delete', userId: d.id, name: p.name }))
                    }
                    className="text-danger focus:bg-danger-soft focus:text-danger"
                  >
                    <Trash2 className="size-3.5" /> Delete employee
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
      </div>

      {/* Hero — brand gradient strip. Lives as a separate block so nothing
          inside it can clip content below. Height is intentionally short:
          just enough to frame the avatar, no more. */}
      <div className="relative h-[120px] bg-gradient-to-br from-brand-navy via-brand-navy-2 to-brand-navy">
        <div className="pointer-events-none absolute inset-0 opacity-[0.18] bg-[radial-gradient(circle_at_25%_30%,rgba(6,182,212,0.6),transparent_55%),radial-gradient(circle_at_80%_70%,rgba(37,99,235,0.5),transparent_50%)]" />
      </div>

      <div className="mx-auto w-full max-w-[1100px] flex-1 px-4 pb-10 sm:px-6 lg:px-8">
        {/* Identity card — sits just below the gradient; only the avatar
            protrudes upward into the navy. All text stays inside the white
            card so it reads properly against its own background. */}
        <Card className="p-4 pt-3 sm:p-5 sm:pt-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            {/* Avatar floats: -mt-14 pulls it up into the hero; ring-4 of
                the card colour gives it a cutout-sticker look. shrink-0
                prevents it from collapsing when the text row overflows. */}
            <div className="relative -mt-14 shrink-0">
              <Avatar className="size-[84px] ring-4 ring-elevated shadow-md">
                {p.avatar_url ? (
                  <img src={p.avatar_url} alt="" className="size-full rounded-full object-cover" />
                ) : (
                  <AvatarFallback className="text-2xl font-semibold bg-gradient-to-br from-accent-cyan to-accent-cyan-hover text-white">
                    {initials(p.name)}
                  </AvatarFallback>
                )}
              </Avatar>
              <span
                aria-label={isActive ? 'Active' : 'Inactive'}
                className={cn(
                  'absolute bottom-1 right-1 size-3.5 rounded-full ring-2 ring-elevated',
                  isActive ? 'bg-success' : 'bg-fg-subtle',
                )}
              />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <h1 className="truncate text-[22px] font-semibold tracking-tight text-fg">{p.name}</h1>
                <span className="text-[13px] text-fg-subtle nums-tabular">#{d.id}</span>
                {isActive ? (
                  <Badge variant="success" dot>Active</Badge>
                ) : (
                  <Badge variant="danger" dot>Inactive</Badge>
                )}
                {p.hr_managed ? (
                  <Badge variant="brand">HR managed</Badge>
                ) : null}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-fg-muted">
                {e.designation?.name && <span className="font-medium text-fg">{e.designation.name}</span>}
                {e.designation?.name && e.department?.name && <span aria-hidden>·</span>}
                {e.department?.name && <span>{e.department.name}</span>}
                {e.employment_type_label && (
                  <>
                    <span aria-hidden>·</span>
                    <span className="inline-flex items-center gap-1">
                      <Briefcase className="size-3 text-fg-subtle" /> {e.employment_type_label}
                    </span>
                  </>
                )}
              </div>

              {/* Contact chips — tap-able email / phone with copy affordance */}
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <ContactChip icon={Mail} href={`mailto:${p.email}`} copyValue={p.email}>
                  {p.email}
                </ContactChip>
                {p.phone && (
                  <ContactChip
                    icon={Phone}
                    href={`tel:${p.phone}`}
                    copyValue={p.phone}
                    mono
                  >
                    {formatPhone(p.phone)}
                  </ContactChip>
                )}
              </div>
            </div>
          </div>

          {/* Stats strip */}
          <div className="mt-4 grid grid-cols-2 gap-px rounded-lg bg-hairline/70 overflow-hidden ring-1 ring-inset ring-hairline sm:grid-cols-4">
            <Stat
              icon={Calendar}
              label="Hire date"
              value={e.hire_date ? formatDate(e.hire_date) : '—'}
              sub={tenure ?? undefined}
            />
            <Stat
              icon={Clock}
              label="Shift"
              value={e.shift_hours != null ? `${e.shift_hours} hrs` : '—'}
            />
            <Stat
              icon={Building2}
              label="Centres"
              value={e.locations.length > 0 ? String(e.locations.length) : '—'}
              sub={
                e.locations.length > 0
                  ? e.locations.slice(0, 2).map((l) => l.name).join(', ') +
                    (e.locations.length > 2 ? ` +${e.locations.length - 2}` : '')
                  : undefined
              }
            />
            <Stat
              icon={FileText}
              label="Documents"
              value={docs.length > 0 ? String(docs.length) : '—'}
            />
          </div>
        </Card>

        {/* Two-column detail grid */}
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Section icon={Shield} title="Personal information" accent="cyan">
            <Grid>
              <Row label="Email">
                <a href={`mailto:${p.email}`} className="break-all text-brand-blue hover:underline">
                  {p.email}
                </a>
              </Row>
              <Row label="Phone">
                {p.phone ? (
                  <span className="inline-flex items-center gap-1 nums-tabular">
                    <Phone className="size-3 text-fg-subtle" /> {formatPhone(p.phone)}
                  </span>
                ) : (
                  <Empty />
                )}
              </Row>
              <Row label="Gender">{p.gender_label || <Empty />}</Row>
              <Row label="Date of birth">{p.dob ? formatDate(p.dob) : <Empty />}</Row>
              {canManage && <Row label="CNIC">{p.cnic || <Empty />}</Row>}
              <Row label="User type">
                {p.user_type_label ? (
                  <span>{p.user_type_label}</span>
                ) : p.user_type_id != null ? (
                  <span className="nums-tabular">#{p.user_type_id}</span>
                ) : (
                  <Empty />
                )}
              </Row>
              <Row label="Address" fullWidth>
                {p.address ? <span className="whitespace-pre-wrap">{p.address}</span> : <Empty />}
              </Row>
            </Grid>
          </Section>

          <Section icon={Briefcase} title="Employment" accent="blue">
            <Grid>
              <Row label="Department">{e.department?.name || <Empty />}</Row>
              <Row label="Designation">{e.designation?.name || <Empty />}</Row>
              <Row label="Reports to">
                {e.manager?.name ? (
                  <span className="inline-flex items-center gap-1">
                    <UserCircle2 className="size-3 text-fg-subtle" /> {e.manager.name}
                  </span>
                ) : (
                  <Empty />
                )}
              </Row>
              <Row label="Hire date">{e.hire_date ? formatDate(e.hire_date) : <Empty />}</Row>
              <Row label="Type">
                {e.employment_type_label ? (
                  <Badge variant="brand">{e.employment_type_label}</Badge>
                ) : (
                  <Empty />
                )}
              </Row>
              <Row label="Shift hours">
                {e.shift_hours != null ? (
                  <span className="nums-tabular">{e.shift_hours} hrs</span>
                ) : (
                  <Empty />
                )}
              </Row>
              <Row label="Centres" fullWidth>
                {e.locations.length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    {e.locations.map((l) => (
                      <Badge key={l.id} variant="neutral">
                        <MapPin className="size-2.5" /> {l.name}
                      </Badge>
                    ))}
                  </div>
                ) : (
                  <Empty />
                )}
              </Row>
            </Grid>
          </Section>

          {canManage && (
            <Section icon={Wallet} title="Compensation" accent="warning">
              <Grid>
                <Row label="Salary">
                  {e.salary != null ? (
                    <span className="nums-tabular font-medium">{formatCurrency(e.salary)}</span>
                  ) : (
                    <Empty />
                  )}
                </Row>
                <Row label="Tax ID">{e.tax_id || <Empty />}</Row>
                <Row label="Bank">{e.bank_name || <Empty />}</Row>
                <Row label="Account">
                  {e.bank_account_last4 ? (
                    <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[12px]">
                      {e.bank_account_last4}
                    </code>
                  ) : (
                    <Empty />
                  )}
                </Row>
              </Grid>
            </Section>
          )}

          <Section icon={Heart} title="Emergency contact" accent="danger">
            {!hasEc ? (
              <div className="flex flex-col items-center justify-center py-6 text-center">
                <span className="inline-flex size-9 items-center justify-center rounded-full bg-surface text-fg-subtle ring-1 ring-inset ring-hairline">
                  <Heart className="size-4" />
                </span>
                <div className="mt-2 text-[13px] font-medium text-fg">No emergency contact</div>
                <p className="mt-0.5 max-w-xs text-[12px] text-fg-muted">
                  Add one from the edit screen.
                </p>
              </div>
            ) : (
              <Grid>
                <Row label="Name">{ec?.name || <Empty />}</Row>
                <Row label="Phone">
                  {ec?.phone ? (
                    <span className="inline-flex items-center gap-1 nums-tabular">
                      <Phone className="size-3 text-fg-subtle" /> {formatPhone(ec.phone)}
                    </span>
                  ) : (
                    <Empty />
                  )}
                </Row>
                <Row label="Relation">{ec?.relation || <Empty />}</Row>
              </Grid>
            )}
          </Section>

          {/* Documents spans both columns — file grid feels better wider */}
          <Section
            icon={FileText}
            title="Documents"
            accent="neutral"
            className="lg:col-span-2"
            meta={docs.length > 0 ? `${docs.length} file${docs.length === 1 ? '' : 's'}` : undefined}
            action={
              canManageDocs ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadDocMut.isPending}
                >
                  {uploadDocMut.isPending ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Upload className="size-3.5" />
                  )}
                  {uploadDocMut.isPending ? 'Uploading…' : 'Upload'}
                </Button>
              ) : undefined
            }
          >
            {docs.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <FileText className="size-6 text-fg-subtle" />
                <div className="mt-2 text-[13px] font-medium text-fg">No documents uploaded yet</div>
                <p className="mt-0.5 max-w-xs text-[12px] text-fg-muted">
                  {canManageDocs
                    ? 'Upload contracts, IDs, or certificates with the button above.'
                    : 'HR will upload contracts, IDs, and certificates here.'}
                </p>
                {canManageDocs && (
                  <Button
                    size="sm"
                    variant="secondary"
                    className="mt-3"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploadDocMut.isPending}
                  >
                    {uploadDocMut.isPending ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Upload className="size-3.5" />
                    )}
                    Upload first document
                  </Button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {docs.map((doc) => (
                  <DocumentCard
                    key={doc.id}
                    doc={doc}
                    onDelete={canManageDocs ? () => setDocToDelete(doc) : undefined}
                  />
                ))}
              </div>
            )}
            {/* Single hidden input shared by both buttons. Reset value on
                each pick so re-uploading the same file still fires `change`. */}
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                if (file.size > 5 * 1024 * 1024) {
                  toast.error('File must be 5 MB or smaller');
                  return;
                }
                uploadDocMut.mutate(file);
              }}
            />
          </Section>
        </div>

        {/* Footer metadata — created / updated */}
        {(d.created_at || d.updated_at) && (
          <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-[11px] text-fg-subtle">
            {d.created_at && (
              <span>
                Created <time dateTime={d.created_at}>{formatDate(d.created_at)}</time>
              </span>
            )}
            {d.created_at && d.updated_at && <span aria-hidden>·</span>}
            {d.updated_at && (
              <span>
                Last updated <time dateTime={d.updated_at}>{formatRelative(d.updated_at)}</time>
              </span>
            )}
          </div>
        )}
      </div>

      {/* Status confirm */}
      <Dialog
        open={dialog.kind === 'status'}
        onOpenChange={(o) => !o && !statusMut.isPending && dispatch(closeDialog())}
      >
        <DialogContent className="max-w-md p-0 overflow-hidden">
          {dialog.kind === 'status' && (
            <>
              <DialogHero
                icon={dialog.nextStatus === 1 ? Power : PowerOff}
                tone={dialog.nextStatus === 1 ? 'brand' : 'warning'}
                title={dialog.nextStatus === 1 ? 'Activate employee?' : 'Deactivate employee?'}
                description={
                  <>
                    <span className="font-medium text-fg">{dialog.name}</span>{' '}
                    {dialog.nextStatus === 1
                      ? 'will be able to sign in again.'
                      : "won't be able to sign in until reactivated."}
                  </>
                }
              />
              {statusMut.error && (
                <div role="alert" className="mx-5 mt-3 rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
                  {(statusMut.error as ApiError).message}
                </div>
              )}
              <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
                <Button variant="secondary" size="sm" onClick={() => dispatch(closeDialog())} disabled={statusMut.isPending}>
                  Cancel
                </Button>
                <Button
                  variant={dialog.nextStatus === 1 ? 'primary' : 'danger'}
                  size="sm"
                  onClick={() => statusMut.mutate({ status: dialog.nextStatus })}
                  disabled={statusMut.isPending}
                >
                  {statusMut.isPending && <Loader2 className="size-4 animate-spin" />}
                  {dialog.nextStatus === 1 ? 'Activate' : 'Deactivate'}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Delete confirm */}
      <Dialog
        open={dialog.kind === 'delete'}
        onOpenChange={(o) => !o && !deleteMut.isPending && dispatch(closeDialog())}
      >
        <DialogContent className="max-w-md p-0 overflow-hidden">
          <DialogHero
            icon={Trash2}
            tone="danger"
            title="Delete employee?"
            description={
              <>
                {dialog.kind === 'delete' && (
                  <><span className="font-medium text-fg">{dialog.name}</span> will be soft-deleted. </>
                )}
                <span className="font-medium text-danger">This cannot be undone.</span>
              </>
            }
          />
          {deleteMut.error && (
            <div role="alert" className="mx-5 mt-3 rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
              {(deleteMut.error as ApiError).message}
            </div>
          )}
          <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
            <Button variant="secondary" size="sm" onClick={() => dispatch(closeDialog())} disabled={deleteMut.isPending}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" onClick={() => deleteMut.mutate()} disabled={deleteMut.isPending}>
              {deleteMut.isPending && <Loader2 className="size-4 animate-spin" />}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete document confirm */}
      <Dialog
        open={docToDelete !== null}
        onOpenChange={(o) => !o && !deleteDocMut.isPending && setDocToDelete(null)}
      >
        <DialogContent className="max-w-md p-0 overflow-hidden">
          <DialogHero
            icon={Trash2}
            tone="danger"
            title="Delete document?"
            description={
              <>
                {docToDelete && (
                  <><span className="font-medium text-fg">{docToDelete.file_name}</span> will be removed from this employee's record and from R2 storage. </>
                )}
                <span className="font-medium text-danger">This cannot be undone.</span>
              </>
            }
          />
          {deleteDocMut.error && (
            <div role="alert" className="mx-5 mt-3 rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
              {(deleteDocMut.error as ApiError).message}
            </div>
          )}
          <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
            <Button variant="secondary" size="sm" onClick={() => setDocToDelete(null)} disabled={deleteDocMut.isPending}>
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => docToDelete && deleteDocMut.mutate(docToDelete.id)}
              disabled={deleteDocMut.isPending}
            >
              {deleteDocMut.isPending && <Loader2 className="size-4 animate-spin" />}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ───────── Components ───────── */

function ContactChip({
  icon: Icon,
  href,
  children,
  copyValue,
  mono,
}: {
  icon: typeof Mail;
  href: string;
  children: React.ReactNode;
  copyValue?: string;
  mono?: boolean;
}) {
  return (
    <span className="group inline-flex items-center gap-1 rounded-full bg-surface pl-2.5 pr-1 py-1 ring-1 ring-inset ring-hairline transition-colors hover:ring-hairline-strong">
      <Icon className="size-3 text-fg-subtle" />
      <a
        href={href}
        className={cn(
          'text-[12px] font-medium text-fg hover:text-accent-cyan-hover',
          mono && 'nums-tabular',
        )}
      >
        {children}
      </a>
      {copyValue && (
        <button
          type="button"
          aria-label="Copy"
          title="Copy"
          onClick={async (e) => {
            e.preventDefault();
            try {
              await navigator.clipboard.writeText(copyValue);
              toast.success('Copied');
            } catch {
              toast.error('Could not copy');
            }
          }}
          className="inline-flex size-5 items-center justify-center rounded-full text-fg-subtle opacity-0 transition-opacity hover:bg-elevated hover:text-fg group-hover:opacity-100 focus-visible:opacity-100"
        >
          <Copy className="size-2.5" />
        </button>
      )}
    </span>
  );
}

function Stat({
  icon: Icon,
  label,
  value,
  sub,
}: {
  icon: typeof Calendar;
  label: string;
  value: React.ReactNode;
  sub?: string;
}) {
  return (
    <div className="bg-elevated p-3">
      <div className="flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
        <Icon className="size-3" /> {label}
      </div>
      <div className="mt-0.5 truncate text-[14px] font-semibold text-fg">{value}</div>
      {sub && <div className="mt-0.5 truncate text-[11px] text-fg-subtle">{sub}</div>}
    </div>
  );
}

const ACCENT_TOKENS: Record<
  'cyan' | 'blue' | 'warning' | 'danger' | 'neutral',
  { bg: string; text: string; ring: string }
> = {
  cyan:    { bg: 'bg-accent-cyan-soft',  text: 'text-accent-cyan',  ring: 'ring-accent-cyan/20' },
  blue:    { bg: 'bg-brand-blue-soft',   text: 'text-brand-blue',   ring: 'ring-brand-blue/20' },
  warning: { bg: 'bg-warning-soft',      text: 'text-warning',      ring: 'ring-warning/20' },
  danger:  { bg: 'bg-danger-soft',       text: 'text-danger',       ring: 'ring-danger/20' },
  neutral: { bg: 'bg-surface',           text: 'text-fg-muted',     ring: 'ring-hairline' },
};

function Section({
  icon: Icon,
  title,
  meta,
  action,
  accent = 'neutral',
  className,
  children,
}: {
  icon: typeof Shield;
  title: string;
  meta?: string;
  action?: React.ReactNode;
  accent?: 'cyan' | 'blue' | 'warning' | 'danger' | 'neutral';
  className?: string;
  children: React.ReactNode;
}) {
  const tokens = ACCENT_TOKENS[accent];
  return (
    <Card className={cn('overflow-hidden', className)}>
      <div className="flex items-center gap-2.5 border-b border-hairline px-4 py-3">
        <span className={cn('inline-flex size-7 items-center justify-center rounded-md ring-1 ring-inset', tokens.bg, tokens.text, tokens.ring)}>
          <Icon className="size-3.5" />
        </span>
        <h2 className="text-[12.5px] font-semibold text-fg">{title}</h2>
        <div className="ml-auto flex items-center gap-2">
          {meta && <span className="text-[11px] text-fg-subtle nums-tabular">{meta}</span>}
          {action}
        </div>
      </div>
      <div className="p-4">{children}</div>
    </Card>
  );
}

function Grid({ children }: { children: React.ReactNode }) {
  return (
    <dl className="grid grid-cols-1 gap-x-5 gap-y-3 text-[13px] sm:grid-cols-2">{children}</dl>
  );
}

function Row({
  label,
  children,
  fullWidth,
}: {
  label: string;
  children: React.ReactNode;
  fullWidth?: boolean;
}) {
  return (
    <div className={cn('space-y-0.5', fullWidth && 'sm:col-span-2')}>
      <dt className="text-[10.5px] font-medium uppercase tracking-wide text-fg-subtle">{label}</dt>
      <dd className="text-[13px] text-fg break-words leading-snug">{children}</dd>
    </div>
  );
}

function Empty() {
  return <span className="text-fg-subtle">—</span>;
}

function DocumentCard({
  doc,
  onDelete,
}: {
  doc: EmployeeDocument;
  onDelete?: () => void;
}) {
  const ext = doc.file_extension?.toUpperCase();
  return (
    <div className="group flex items-center gap-3 rounded-lg bg-elevated p-3 ring-1 ring-inset ring-hairline transition-colors hover:ring-hairline-strong">
      <div className="relative inline-flex size-10 shrink-0 items-center justify-center rounded-md bg-accent-cyan-soft text-accent-cyan">
        <FileText className="size-5" />
        {ext && (
          <span className="absolute -bottom-1 -right-1 rounded px-1 py-px text-[9px] font-bold tracking-wide bg-accent-cyan text-white">
            {ext}
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-medium text-fg">{doc.file_name}</div>
        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-fg-subtle">
          {doc.uploader?.name && <span className="truncate">By {doc.uploader.name}</span>}
          {doc.uploader?.name && doc.uploaded_at && <span aria-hidden>·</span>}
          {doc.uploaded_at && (
            <time dateTime={doc.uploaded_at} title={new Date(doc.uploaded_at).toLocaleString()}>
              {formatRelative(doc.uploaded_at)}
            </time>
          )}
        </div>
        {doc.drive_upload_status && doc.drive_upload_status !== 'uploaded' && (
          <div className="mt-1">
            <Badge
              variant={doc.drive_upload_status === 'failed' ? 'danger' : 'warning'}
              dot
            >
              {doc.drive_upload_status}
            </Badge>
          </div>
        )}
      </div>
      <div className="flex items-center gap-0.5">
        {safeHref(doc.preview_url) && (
          <a
            href={safeHref(doc.preview_url)}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Preview"
            title="Preview"
            className="inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-fg"
          >
            <Eye className="size-3.5" />
          </a>
        )}
        {safeHref(doc.download_url) && (
          <a
            href={safeHref(doc.download_url)}
            aria-label="Download"
            title="Download"
            className="inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-fg"
          >
            <Download className="size-3.5" />
          </a>
        )}
        {safeHref(doc.google_drive_url) && (
          <a
            href={safeHref(doc.google_drive_url)}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open in Drive"
            title="Open in Drive"
            className="inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-brand-blue"
          >
            <ExternalLink className="size-3.5" />
          </a>
        )}
        {onDelete && (
          <button
            type="button"
            onClick={onDelete}
            aria-label="Delete document"
            title="Delete"
            className="inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-danger-soft hover:text-danger"
          >
            <Trash2 className="size-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

function NotFound() {
  return (
    <div className="mx-auto max-w-xl px-4 py-12 text-center">
      <Card className="p-5">
        <h2 className="text-base font-semibold">Invalid employee URL</h2>
      </Card>
    </div>
  );
}

/* ───────── formatters ───────── */

function formatDate(iso?: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatRelative(iso: string): string {
  const then = new Date(iso);
  const diff = (Date.now() - then.getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400)}d ago`;
  return then.toLocaleDateString();
}

function formatCurrency(v: number): string {
  try {
    return v.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  } catch {
    return String(v);
  }
}

/** "3 years · 2 months" relative string for the hire-date stat. */
function tenureSince(iso?: string | null): string | null {
  if (!iso) return null;
  const hired = new Date(iso);
  if (Number.isNaN(hired.getTime())) return null;
  const now = new Date();
  let years = now.getFullYear() - hired.getFullYear();
  let months = now.getMonth() - hired.getMonth();
  if (now.getDate() < hired.getDate()) months -= 1;
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  if (years <= 0 && months <= 0) return 'Joined today';
  const parts: string[] = [];
  if (years > 0) parts.push(`${years} year${years === 1 ? '' : 's'}`);
  if (months > 0) parts.push(`${months} month${months === 1 ? '' : 's'}`);
  return parts.join(' · ');
}

import { useMemo, useState } from 'react';
import { Link, useParams, useNavigate, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CalendarDays,
  CalendarPlus,
  ClipboardList,
  CreditCard,
  Crown,
  FileSignature,
  FileText,
  Gift,
  GraduationCap,
  History,
  Loader2,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Receipt,
  Stethoscope,
  Syringe,
  Ticket,
  User,
  type LucideIcon,
} from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDateOnly, formatPhone, formatTableDate, initials } from '@/lib/format';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { PhoneLink } from '@/components/ui/phone-link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { PatientFormDialog } from '@/components/patients/patient-form-dialog';
import { PatientNotesSection } from '@/components/patients/patient-notes-section';
import { PatientAppointmentsTable } from '@/components/patients/patient-appointments-table';
import { PatientActivityTab } from '@/components/patients/patient-activity-tab';
import { PatientDocumentsTab } from '@/components/patients/patient-documents-tab';
import { PatientStudentDocsTab } from '@/components/patients/patient-student-docs-tab';
import { PatientVouchersTable } from '@/components/patients/patient-vouchers-table';
import { PatientInvoicesTable } from '@/components/patients/patient-invoices-table';
import { usePatientVouchersDatatable } from '@/lib/user-vouchers-api';
import { formatCurrency } from '@/lib/format';
import {
  AddReferralDialog,
  AssignVoucherDialog,
} from '@/components/patients/patient-action-dialogs';
import type { PatientDetailResponse } from '@/components/patients/types';
import { PatientPlansInner } from '@/components/plans/patient-plans-inner';

// Tab permission map — every tab in the patient card gates on a
// patient-module perm. Each one is the local "can this user see this
// tab inside the patient card" toggle and is independent of the owning
// module's broader manage perm (consultations_manage / treatments_manage
// / plans_manage / invoices_manage / refunds_manage / vouchers_manage),
// which still gate the standalone modules. Revoking e.g.
// `patients.consultations.view` hides the tab here without affecting the
// user's access to the global Consultations page.
const TABS = [
  { id: 'profile',       label: 'Profile',       icon: User,           gate: 'patients.profile.view' },
  { id: 'consultations', label: 'Consultations', icon: Stethoscope,    gate: 'patients.consultations.view' },
  { id: 'treatments',    label: 'Treatments',    icon: Syringe,        gate: 'patients.treatments.view' },
  { id: 'plans',         label: 'Plans',         icon: ClipboardList,  gate: 'patients.plans.view' },
  { id: 'vouchers',      label: 'Vouchers',      icon: Ticket,         gate: 'patients.vouchers.view' },
  { id: 'invoices',      label: 'Invoices',      icon: Receipt,        gate: 'patients.invoices.view' },
  { id: 'refunds',       label: 'Refunds',       icon: CreditCard,     gate: 'patients.refunds.view' },
  { id: 'documents',     label: 'Documents',     icon: FileText,       gate: 'patients.documents.view' },
  { id: 'activity',      label: 'Activity',      icon: History,        gate: 'patients.activity.view' },
] as const;

type TabId = (typeof TABS)[number]['id'] | 'student-docs';

// Compulsory tab for student members — not permission-gated, because the
// docs exist precisely so management can verify the student membership.
// Appended to the visible tabs only when the patient is a student member.
const STUDENT_DOCS_TAB = { id: 'student-docs', label: 'Student Docs', icon: GraduationCap } as const;

type VisibleTab = { id: TabId; label: string; icon: LucideIcon };

export default function PatientDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { has } = usePermissions();
  const [searchParams, setSearchParams] = useSearchParams();

  const [editOpen, setEditOpen] = useState(false);
  const [voucherOpen, setVoucherOpen] = useState(false);
  const [referralOpen, setReferralOpen] = useState(false);
  const [launchingConsultation, setLaunchingConsultation] = useState(false);
  const [launchingTreatment, setLaunchingTreatment] = useState(false);

  const detail = useQuery({
    queryKey: ['patients', 'detail', id],
    queryFn: () => api.get<PatientDetailResponse>(`/api/patients/${id}`),
    enabled: !!id,
  });

  // Student members get a compulsory "Student Docs" tab appended after the
  // permission-gated tabs so management can verify their uploaded proof.
  const isStudentMember = !!detail.data?.student_verification?.is_student;
  const visibleTabs: ReadonlyArray<VisibleTab> = isStudentMember
    ? [...TABS.filter((t) => has(t.gate)), STUDENT_DOCS_TAB]
    : TABS.filter((t) => has(t.gate));
  const rawTab = searchParams.get('tab') as TabId | null;
  // Fall back to the first visible tab if the user lands on a URL pointing
  // at a section they can't view (or no tab at all).
  const fallbackTab: TabId = visibleTabs[0]?.id ?? 'profile';
  const tab: TabId = rawTab && visibleTabs.some((t) => t.id === rawTab) ? rawTab : fallbackTab;
  const setTab = (next: TabId) => setSearchParams({ tab: next }, { replace: true });

  const toggleStatus = useMutation({
    mutationFn: (newStatus: 0 | 1) =>
      api.post('/api/patients/status', { id: Number(id), status: newStatus }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['patients', 'detail', id] });
      qc.invalidateQueries({ queryKey: ['patients', 'datatable'] });
    },
  });

  const patient = detail.data?.patient;
  const membership = detail.data?.membership;
  const perms = detail.data?.permissions ?? {};

  // "New consultation" from the Consultations tab: jump to the booking
  // calendar pre-set to the centre of this patient's last arrived
  // consultation (backend falls back to their latest consultation; 404
  // when they have no consultation history → open with no centre). The
  // patient's phone rides along so a slot click resolves them in the
  // form via its existing phone lead-lookup. Gated on the patient-module
  // perm only — the standalone consultations module's own create gate
  // (appointments_consultancy / appointments_manage) controls the global
  // booking flow, which is a separate concern.
  const canCreateConsultation = has('patients.consultations.create');

  const handleNewConsultation = async () => {
    if (!patient || launchingConsultation) return;
    setLaunchingConsultation(true);
    const params = new URLSearchParams({ view: 'calendar' });
    if (patient.phone) params.set('patient_phone', String(patient.phone));
    try {
      const loc = await api.get<{ location_id: number; location_name?: string | null }>(
        `/api/patients/${patient.id}/consultation-launch-location`,
      );
      if (loc?.location_id) params.set('location_id', String(loc.location_id));
    } catch (err) {
      // 404 = no consultation history; open the calendar centre-unset.
      // Other failures get the same graceful fallback but are surfaced
      // so the operator knows why no centre was pre-selected.
      if (!(err instanceof ApiError && err.status === 404)) {
        toast.error(
          err instanceof ApiError
            ? err.message
            : 'Could not determine the centre — pick one on the calendar.',
        );
      }
    } finally {
      setLaunchingConsultation(false);
      navigate(`/consultancies?${params.toString()}`);
    }
  };

  // "New treatment" twin of the above. Same gating philosophy — the
  // patient-module create perm is the sole authority for the button in
  // the patient card.
  const canCreateTreatment = has('patients.treatments.create');

  const handleNewTreatment = async () => {
    if (!patient || launchingTreatment) return;
    setLaunchingTreatment(true);
    const params = new URLSearchParams({ view: 'calendar' });
    if (patient.phone) params.set('patient_phone', String(patient.phone));
    try {
      const loc = await api.get<{ location_id: number; location_name?: string | null }>(
        `/api/patients/${patient.id}/treatment-launch-location`,
      );
      if (loc?.location_id) params.set('location_id', String(loc.location_id));
    } catch (err) {
      // 404 = no treatment history; open the calendar centre-unset.
      // Other failures get the same graceful fallback but are surfaced
      // so the operator knows why no centre was pre-selected.
      if (!(err instanceof ApiError && err.status === 404)) {
        toast.error(
          err instanceof ApiError
            ? err.message
            : 'Could not determine the centre — pick one on the calendar.',
        );
      }
    } finally {
      setLaunchingTreatment(false);
      navigate(`/treatments?${params.toString()}`);
    }
  };

  const created = useMemo(
    () => (patient?.created_at ? formatTableDate(patient.created_at) : null),
    [patient?.created_at],
  );

  if (detail.isLoading) {
    return (
      <div className="mx-auto max-w-[1200px] space-y-4 px-4 py-5 sm:px-6 lg:px-8">
        <Skeleton className="h-9 w-48" />
        <Card className="p-5"><Skeleton className="h-32 w-full" /></Card>
      </div>
    );
  }

  if (detail.error || !patient) {
    return (
      <div className="mx-auto max-w-xl px-4 py-12 text-center">
        <Card className="p-6">
          <h2 className="text-base font-semibold">Patient not found</h2>
          <p className="mt-1 text-[13px] text-fg-muted">
            {(detail.error as ApiError | undefined)?.message || `No patient with id ${id}.`}
          </p>
          <Button variant="secondary" size="sm" className="mt-4" asChild>
            <Link to="/patients"><ArrowLeft className="size-3.5" /> Back to patients</Link>
          </Button>
        </Card>
      </div>
    );
  }

  const isActive = !!patient.active;
  const showPhone = perms.contact !== false;

  return (
    <div className="mx-auto max-w-[1200px] space-y-4 px-4 py-5 sm:px-6 lg:px-8">
      {/* Breadcrumb-ish back link */}
      <button
        onClick={() => navigate('/patients')}
        className="inline-flex items-center gap-1 text-[12.5px] text-fg-muted transition-colors hover:text-fg"
      >
        <ArrowLeft className="size-3.5" /> All patients
      </button>

      {/* Header card */}
      <Card className="overflow-hidden">
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start">
          <Avatar className="size-16 shrink-0">
            <AvatarFallback className="text-lg">{initials(patient.name)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-baseline gap-2">
              <h1 className="text-xl font-semibold tracking-tight">{patient.name}</h1>
              <span className="text-[13px] text-fg-subtle nums-tabular">C-{patient.id}</span>
              {isActive ? (
                <Badge variant="success" dot>Active</Badge>
              ) : (
                <Badge variant="danger" dot>Inactive</Badge>
              )}
              {membership?.code && (
                <Badge variant={membership.type?.toLowerCase().includes('gold') ? 'warning' : 'brand'}>
                  <Crown className="size-3" />
                  {membership.type || 'Member'} · {membership.code}
                </Badge>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-fg-muted">
              {showPhone && patient.phone && <PhoneLink phone={formatPhone(patient.phone)} />}
              {patient.email && <span className="truncate">{patient.email}</span>}
              {patient.gender_label && <span>· {patient.gender_label}</span>}
              {created && <span>· joined {created.date}</span>}
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {perms.edit !== false && (
              <Button variant="secondary" size="sm" onClick={() => setEditOpen(true)}>
                <Pencil className="size-3.5" /> Edit
              </Button>
            )}
            {(isActive ? perms.inactive : perms.active) !== false && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => toggleStatus.mutate(isActive ? 0 : 1)}
                disabled={toggleStatus.isPending}
                className={cn(isActive ? 'text-danger hover:bg-danger-soft' : 'text-success hover:bg-success-soft')}
              >
                {toggleStatus.isPending ? <Loader2 className="size-3.5 animate-spin" /> :
                  isActive ? <PowerOff className="size-3.5" /> : <Power className="size-3.5" />}
                {isActive ? 'Deactivate' : 'Activate'}
              </Button>
            )}
          </div>
        </div>

        {/* Tab nav */}
        <nav
          aria-label="Patient sections"
          className="flex overflow-x-auto border-t border-hairline bg-surface/50 px-2"
        >
          {visibleTabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={cn(
                  'flex shrink-0 items-center gap-1.5 px-3 py-2.5 text-[13px] font-medium transition-colors relative',
                  active ? 'text-fg' : 'text-fg-muted hover:text-fg',
                )}
              >
                <Icon className="size-3.5" />
                {t.label}
                {active && (
                  <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-accent-cyan" />
                )}
              </button>
            );
          })}
        </nav>
      </Card>

      {/* Tab content */}
      <Card className="p-5">
        {tab === 'profile' && (
          <ProfileTab
            patient={patient}
            membership={membership}
            permissions={perms}
            onAssignVoucher={() => setVoucherOpen(true)}
            onAddReferral={() => setReferralOpen(true)}
          />
        )}
        {tab === 'consultations' && (
          <div className="space-y-3">
            {canCreateConsultation && (
              <div className="flex justify-end">
                <Button
                  size="sm"
                  onClick={handleNewConsultation}
                  disabled={launchingConsultation}
                >
                  {launchingConsultation ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <CalendarPlus className="size-3.5" />
                  )}
                  New Consultation
                </Button>
              </div>
            )}
            <PatientAppointmentsTable
              patientId={patient.id}
              endpoint="consultations-datatable"
              emptyHint="No consultations recorded for this patient."
            />
          </div>
        )}
        {tab === 'treatments' && (
          <div className="space-y-3">
            {canCreateTreatment && (
              <div className="flex justify-end">
                <Button
                  size="sm"
                  onClick={handleNewTreatment}
                  disabled={launchingTreatment}
                >
                  {launchingTreatment ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <CalendarPlus className="size-3.5" />
                  )}
                  New Treatment
                </Button>
              </div>
            )}
            <PatientAppointmentsTable
              patientId={patient.id}
              endpoint="treatments-datatable"
              emptyHint="No treatments recorded for this patient."
            />
          </div>
        )}
        {tab === 'plans' && id && (
          <PatientPlansInner patientId={Number(id)} patientName={patient?.name} />
        )}
        {tab === 'vouchers' && (
          <PatientVouchersTable patientId={patient.id} canAssign={perms.assign_voucher !== false} />
        )}
        {tab === 'invoices' && id && (
          <PatientInvoicesTable patientId={Number(id)} />
        )}
        {tab === 'refunds' && (
          <ComingSoonStub
            icon={FileSignature}
            label="Refunds"
            note="Patient-scoped refunds ship with the Refunds module sprint."
          />
        )}
        {tab === 'documents' && <PatientDocumentsTab patientId={patient.id} />}
        {tab === 'student-docs' && (
          <PatientStudentDocsTab verification={detail.data?.student_verification} />
        )}
        {tab === 'activity' && <PatientActivityTab patientId={patient.id} />}
      </Card>

      {/* Modals */}
      {editOpen && (
        <PatientFormDialog
          patientId={patient.id}
          open={editOpen}
          onOpenChange={setEditOpen}
        />
      )}
      <AssignVoucherDialog patientId={patient.id} patientName={patient.name} open={voucherOpen} onOpenChange={setVoucherOpen} />
      <AddReferralDialog patientId={patient.id} open={referralOpen} onOpenChange={setReferralOpen} />
    </div>
  );
}

function ProfileTab({
  patient,
  membership,
  permissions,
  onAssignVoucher,
  onAddReferral,
}: {
  patient: PatientDetailResponse['patient'];
  membership: PatientDetailResponse['membership'] | undefined;
  permissions: PatientDetailResponse['permissions'];
  onAssignVoucher: () => void;
  onAddReferral: () => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      {/* Left: Personal info */}
      <div className="space-y-5 lg:col-span-2">
        <section>
          <h3 className="mb-2 text-[10.5px] font-semibold uppercase tracking-wider text-fg-subtle">
            Personal information
          </h3>
          <dl className="grid grid-cols-1 gap-x-4 gap-y-2.5 text-[13px] sm:grid-cols-2">
            <DetailRow label="Email" value={patient.email || '—'} />
            <DetailRow label="Gender" value={patient.gender_label || (patient.gender === 1 ? 'Male' : patient.gender === 2 ? 'Female' : '—')} />
            <DetailRow label="Date of birth" value={formatDateOnly(patient.dob)} />
            <DetailRow label="CNIC" value={patient.cnic || '—'} />
            <DetailRow
              label="Referred by"
              value={
                patient.referred_by
                  ? `${patient.referrer_name ?? 'Patient'} (#${patient.referred_by})`
                  : '—'
              }
            />
          </dl>
        </section>

        <PatientNotesSection patientId={patient.id} />
      </div>

      {/* Right: Membership card + actions */}
      <aside className="space-y-3">
        <Card className="bg-gradient-to-br from-brand-navy to-brand-navy-2 text-fg-on-dark p-4 ring-0">
          <div className="flex items-center gap-2">
            <Crown className="size-4 text-accent-cyan" />
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-white/60">Membership</span>
          </div>
          {membership?.code ? (
            <>
              <div className="mt-3 text-base font-semibold tracking-tight">{membership.type}</div>
              <div className="mt-0.5 text-[12.5px] font-mono text-white/60">{membership.code}</div>
              <div className="mt-3 flex items-center gap-2 text-[11.5px]">
                {membership.is_active ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-success/20 px-2 py-px text-success">
                    <span className="size-1.5 rounded-full bg-success" /> Active
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-warning/20 px-2 py-px text-warning">
                    Expired
                  </span>
                )}
                {membership.end_date && (
                  <span className="text-white/50">until {membership.end_date}</span>
                )}
              </div>
              {/* A patient with an ACTIVE membership doesn't need a referral —
                  they already hold their own card. Only offer "Add referral"
                  when the card has lapsed (expired). */}
              {permissions.add_referrals && !membership.is_active && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={onAddReferral}
                  className="mt-3 w-full justify-center text-white hover:bg-white/10"
                >
                  <Plus className="size-3.5" /> Add referral
                </Button>
              )}
            </>
          ) : (
            <>
              <div className="mt-3 text-[13px] text-white/70">No active membership.</div>
              {/* Memberships are sold via the Plans screen, not assigned here.
                  A patient with no membership is the typical referral recipient,
                  so the empty state offers "Add referral" — enter the Gold
                  member's code to make this patient their referral. */}
              {permissions.add_referrals && (
                <Button
                  variant="accent"
                  size="sm"
                  onClick={onAddReferral}
                  className="mt-3 w-full justify-center"
                >
                  <Plus className="size-3.5" /> Add referral
                </Button>
              )}
            </>
          )}
        </Card>

        <PatientVouchersSummaryCard patientId={patient.id} onAssignVoucher={onAssignVoucher} canAssign={permissions.assign_voucher !== false} />
      </aside>
    </div>
  );
}

function PatientVouchersSummaryCard({
  patientId,
  onAssignVoucher,
  canAssign,
}: {
  patientId: number;
  onAssignVoucher: () => void;
  canAssign: boolean;
}) {
  const q = usePatientVouchersDatatable(patientId, 1, 100);
  const rows = q.data?.data ?? [];
  const activeCount = rows.filter((r) => Number(r.amount) > 0).length;
  const totalBalance = rows.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
  const totalIssued = rows.length;

  return (
    <Card className="p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-wider text-fg-subtle">
          <Gift className="size-3.5" /> Vouchers
        </div>
        {totalIssued > 0 && (
          <Link
            to={`/patients/${patientId}?tab=vouchers`}
            className="text-[11.5px] text-accent-cyan-hover hover:text-accent-cyan"
          >
            View all →
          </Link>
        )}
      </div>

      {q.isLoading ? (
        <div className="mt-3 text-[12px] text-fg-subtle">Loading…</div>
      ) : totalIssued === 0 ? (
        <>
          <div className="mt-3 text-[12.5px] text-fg-muted">No vouchers issued.</div>
          {canAssign && (
            <Button variant="secondary" size="sm" className="mt-3 w-full justify-center" onClick={onAssignVoucher}>
              <Plus className="size-3.5" /> Assign voucher
            </Button>
          )}
        </>
      ) : (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <div>
              <div className="text-[11px] text-fg-subtle">Active</div>
              <div className="text-[14px] font-semibold text-fg nums-tabular">
                {activeCount} <span className="text-[11px] font-normal text-fg-subtle">/ {totalIssued}</span>
              </div>
            </div>
            <div>
              <div className="text-[11px] text-fg-subtle">Balance</div>
              <div className="text-[14px] font-semibold text-fg nums-tabular">
                {formatCurrency(totalBalance)}
              </div>
            </div>
          </div>
          {canAssign && (
            <Button variant="secondary" size="sm" className="mt-3 w-full justify-center" onClick={onAssignVoucher}>
              <Plus className="size-3.5" /> Assign voucher
            </Button>
          )}
        </>
      )}
    </Card>
  );
}

function DetailRow({ label, value, className }: { label: string; value: React.ReactNode; className?: string }) {
  return (
    <div className={cn('grid grid-cols-[110px_1fr] items-start gap-2', className)}>
      <dt className="text-[11px] font-medium uppercase tracking-wide text-fg-subtle">{label}</dt>
      <dd className="text-fg break-words">{value}</dd>
    </div>
  );
}

function ComingSoonStub({ icon: Icon, label, note }: { icon: typeof CalendarDays; label: string; note: string }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-hairline px-4 py-12 text-center">
      <Icon className="size-5 text-fg-subtle" />
      <div className="mt-2 text-[13px] font-medium text-fg">{label}</div>
      <div className="mt-1 max-w-md text-[12px] text-fg-muted">{note}</div>
    </div>
  );
}


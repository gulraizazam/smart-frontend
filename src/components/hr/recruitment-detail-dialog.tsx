import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import {
  AlertTriangle,
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  CalendarPlus,
  Check,
  ChevronDown,
  Download,
  ExternalLink,
  FileText,
  Hash,
  Loader2,
  Mail,
  MapPin,
  MessageSquare,
  Pencil,
  Phone,
  Plus,
  Star,
  Trash2,
  UserCircle2,
} from 'lucide-react';
import { api, ApiError, AUTH_MODE, tokenStore } from '@/lib/api';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/cn';
import { usePermissions } from '@/lib/permissions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { InterviewFormDialog } from './interview-form-dialog';
import {
  CANDIDATE_STATUSES,
  type CandidateStatus,
  type InterviewItem,
  type RecruitmentCandidate,
} from './recruitment-types';

interface Props {
  candidateId: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canConvert?: boolean;
  onConvertRequested?: (id: number, name: string) => void;
}

type InterviewDialogState =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; interview: InterviewItem }
  | { kind: 'delete'; interview: InterviewItem };

export function RecruitmentDetailDialog({
  candidateId,
  open,
  onOpenChange,
  canConvert,
  onConvertRequested,
}: Props) {
  const qc = useQueryClient();
  const { has } = usePermissions();
  const canManageInterviews = has('hr_recruitment_interview_manage');
  const canStatusUpdate = has('hr_recruitment_status_update');

  const [interviewDialog, setInterviewDialog] = useState<InterviewDialogState>({ kind: 'none' });

  const detail = useQuery({
    queryKey: ['hr-recruitment', 'detail', candidateId],
    queryFn: () => api.get<RecruitmentCandidate>(`/api/hr/recruitment/${candidateId}`),
    enabled: open && !!candidateId,
  });

  const interviewsQ = useQuery({
    queryKey: ['hr-recruitment', 'interviews', candidateId],
    queryFn: () =>
      api.get<InterviewItem[]>(`/api/hr/recruitment/${candidateId}/interviews`),
    enabled: open && !!candidateId,
  });

  const statusMut = useMutation({
    mutationFn: (status: CandidateStatus) =>
      api.patch(`/api/hr/recruitment/${candidateId}/status`, { status }),
    onSuccess: () => {
      toast.success('Status updated.');
      qc.invalidateQueries({ queryKey: ['hr-recruitment'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not update status'),
  });

  const deleteInterview = useMutation({
    mutationFn: (id: number) => api.delete(`/api/hr/recruitment/interviews/${id}`),
    onSuccess: () => {
      toast.success('Interview deleted.');
      setInterviewDialog({ kind: 'none' });
      qc.invalidateQueries({ queryKey: ['hr-recruitment'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not delete interview'),
  });

  const c = detail.data;
  const interviews = interviewsQ.data ?? c?.interviews ?? [];
  const isConverted = !!c?.converted_user_id;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden">
        {/* Header hero */}
        <DialogHeader className="bg-gradient-to-br from-accent-cyan/10 to-brand-blue/10 px-5 pt-5 pb-4 space-y-0">
          <DialogTitle className="sr-only">Candidate details</DialogTitle>
          {detail.isLoading && (
            <div className="flex items-center gap-3">
              <Skeleton className="size-12 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-5 w-48" />
                <Skeleton className="h-3 w-32" />
              </div>
            </div>
          )}
          {c && (
            <div className="flex items-start gap-3">
              <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-accent-cyan text-white text-[14px] font-semibold shadow-sm">
                {initials(c.name)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h2 className="truncate text-[16px] font-semibold text-fg">{c.name}</h2>
                  <StatusControl
                    current={c.status}
                    label={c.status_label}
                    canUpdate={canStatusUpdate && !isConverted}
                    pending={statusMut.isPending}
                    onChange={(s) => statusMut.mutate(s)}
                  />
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-fg-subtle">
                  {c.designation && (
                    <span className="inline-flex items-center gap-1">
                      <BriefcaseBusiness className="size-3" /> {c.designation.name}
                    </span>
                  )}
                  {c.location && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="size-3" /> {c.location.name}
                    </span>
                  )}
                  {c.city && (
                    <span className="inline-flex items-center gap-1">
                      <Building2 className="size-3" /> {c.city.name}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 text-fg-subtle/80">
                    <Hash className="size-3" /> {c.id}
                  </span>
                </div>
              </div>
            </div>
          )}
        </DialogHeader>

        {detail.error && (
          <div className="mx-5 my-3 rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
            {(detail.error as Error).message}
          </div>
        )}

        {c && (
          <div className="max-h-[calc(100vh-260px)] overflow-y-auto px-5 py-4 space-y-5">
            {/* Contact + Notes */}
            <section>
              <SectionHeader icon={UserCircle2} title="Contact" />
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <ContactRow icon={Mail} label="Email" value={c.email} />
                <ContactRow icon={Phone} label="Phone" value={c.phone} />
              </div>
              {c.notes && (
                <div className="mt-3 rounded-lg bg-surface/60 p-3 ring-1 ring-inset ring-hairline">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                    <MessageSquare className="size-3" /> Notes
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-[13px] text-fg">{c.notes}</p>
                </div>
              )}
            </section>

            {/* CV */}
            <section>
              <SectionHeader icon={FileText} title="CV" />
              <CvBlock candidate={c} />
            </section>

            {/* Interviews */}
            <section>
              <div className="mb-2 flex items-center justify-between">
                <SectionHeader
                  icon={CalendarDays}
                  title={`Interviews (${interviews.length})`}
                />
                {canManageInterviews && interviews.length > 0 && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setInterviewDialog({ kind: 'create' })}
                  >
                    <Plus className="size-3.5" /> Schedule
                  </Button>
                )}
              </div>

              {interviewsQ.isLoading && !c.interviews && (
                <div className="space-y-2">
                  <Skeleton className="h-14 w-full" />
                  <Skeleton className="h-14 w-full" />
                </div>
              )}

              {!interviewsQ.isLoading && interviews.length === 0 && (
                <div className="rounded-xl bg-surface/50 px-4 py-6 text-center ring-1 ring-inset ring-hairline">
                  <div className="mx-auto flex size-10 items-center justify-center rounded-full bg-surface text-fg-subtle">
                    <CalendarPlus className="size-4" />
                  </div>
                  <div className="mt-2 text-[12.5px] text-fg-muted">
                    No interviews scheduled yet.
                  </div>
                  {canManageInterviews && (
                    <Button
                      size="sm"
                      className="mt-2"
                      onClick={() => setInterviewDialog({ kind: 'create' })}
                    >
                      <CalendarPlus className="size-3.5" /> Schedule first interview
                    </Button>
                  )}
                </div>
              )}

              {interviews.length > 0 && (
                <ul className="space-y-2">
                  {interviews.map((iv) => (
                    <li
                      key={iv.id}
                      className="rounded-xl bg-surface/40 p-3 ring-1 ring-inset ring-hairline transition-colors hover:bg-surface/70"
                    >
                      <div className="flex items-start gap-3">
                        <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent-cyan/10 text-[11px] font-semibold text-accent-cyan">
                          {initials(iv.interviewer?.name ?? 'TBD')}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[12.5px] font-medium text-fg">
                              {iv.interviewer?.name ?? 'Interviewer TBD'}
                            </span>
                            <Badge variant="neutral" className="text-[10px]">
                              {iv.interview_type_label ?? iv.interview_type ?? '—'}
                            </Badge>
                            {iv.verdict && <VerdictBadge verdict={iv.verdict} />}
                          </div>
                          <div className="mt-0.5 flex items-center gap-2 text-[11.5px] text-fg-subtle">
                            <CalendarDays className="size-3" />
                            {iv.interview_date
                              ? new Date(iv.interview_date).toLocaleString()
                              : '—'}
                            {typeof iv.average_score === 'number' && (
                              <span className="inline-flex items-center gap-0.5 text-warning">
                                <Star className="size-3 fill-warning" />
                                {iv.average_score.toFixed(1)}/5
                              </span>
                            )}
                          </div>
                          {iv.interview_notes && (
                            <p className="mt-1.5 whitespace-pre-wrap rounded-md bg-surface/80 px-2 py-1 text-[11.5px] text-fg-muted">
                              {iv.interview_notes}
                            </p>
                          )}
                        </div>
                        {canManageInterviews && (
                          <div className="flex shrink-0 items-center gap-0.5">
                            <IconBtn
                              icon={Pencil}
                              label="Edit"
                              onClick={() =>
                                setInterviewDialog({ kind: 'edit', interview: iv })
                              }
                            />
                            <IconBtn
                              icon={Trash2}
                              label="Delete"
                              destructive
                              onClick={() =>
                                setInterviewDialog({ kind: 'delete', interview: iv })
                              }
                            />
                          </div>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {c.converted_user && (
              <div className="flex items-center gap-2 rounded-xl bg-success-soft px-4 py-3 text-[12.5px] text-success ring-1 ring-inset ring-success/30">
                <Check className="size-4" />
                <span>
                  Converted to employee:{' '}
                  <Link
                    to={`/hr/employees/${c.converted_user.id}`}
                    className="inline-flex items-center gap-1 font-semibold hover:underline"
                  >
                    {c.converted_user.name}
                    <ExternalLink className="size-3" />
                  </Link>
                </span>
              </div>
            )}
          </div>
        )}

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          {c && canConvert && !isConverted && (
            <Button size="sm" onClick={() => onConvertRequested?.(c.id, c.name)}>
              Convert to employee
            </Button>
          )}
        </DialogFooter>
      </DialogContent>

      {interviewDialog.kind === 'create' && (
        <InterviewFormDialog
          mode="create"
          candidateId={candidateId}
          open
          onOpenChange={(o) => !o && setInterviewDialog({ kind: 'none' })}
        />
      )}
      {interviewDialog.kind === 'edit' && (
        <InterviewFormDialog
          mode="edit"
          candidateId={candidateId}
          interview={interviewDialog.interview}
          open
          onOpenChange={(o) => !o && setInterviewDialog({ kind: 'none' })}
        />
      )}

      <Dialog
        open={interviewDialog.kind === 'delete'}
        onOpenChange={(o) =>
          !o && !deleteInterview.isPending && setInterviewDialog({ kind: 'none' })
        }
      >
        <DialogContent className="max-w-md">
          {interviewDialog.kind === 'delete' && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <span className="flex size-8 items-center justify-center rounded-full bg-danger-soft text-danger">
                    <AlertTriangle className="size-4" />
                  </span>
                  Delete interview?
                </DialogTitle>
                <DialogDescription>
                  Interview with{' '}
                  <span className="font-medium text-fg">
                    {interviewDialog.interview.interviewer?.name ?? 'TBD'}
                  </span>{' '}
                  on{' '}
                  {interviewDialog.interview.interview_date
                    ? new Date(interviewDialog.interview.interview_date).toLocaleString()
                    : '—'}{' '}
                  will be removed.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setInterviewDialog({ kind: 'none' })}
                  disabled={deleteInterview.isPending}
                >
                  Cancel
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => deleteInterview.mutate(interviewDialog.interview.id)}
                  disabled={deleteInterview.isPending}
                >
                  {deleteInterview.isPending && <Loader2 className="size-4 animate-spin" />}
                  Delete
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}

// ──────────────────────────────────────────────────────────────────────────────

function StatusControl({
  current,
  label,
  canUpdate,
  pending,
  onChange,
}: {
  current: CandidateStatus;
  label?: string;
  canUpdate: boolean;
  pending: boolean;
  onChange: (next: CandidateStatus) => void;
}) {
  const variant = STATUS_VARIANT[current] ?? 'neutral';
  const fallback = CANDIDATE_STATUSES.find((s) => s.id === current)?.name ?? current;
  const badge = (
    <Badge variant={variant} dot>
      {label || fallback}
    </Badge>
  );
  if (!canUpdate) return badge;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={pending}
          className="inline-flex items-center gap-1 rounded-full outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-accent-cyan/50 disabled:opacity-60"
          title="Change status"
        >
          {badge}
          {pending ? (
            <Loader2 className="size-3 animate-spin text-fg-subtle" />
          ) : (
            <ChevronDown className="size-3 text-fg-subtle" />
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-44">
        {CANDIDATE_STATUSES.map((s) => (
          <DropdownMenuItem
            key={s.id}
            onSelect={() => {
              if (s.id !== current) onChange(s.id);
            }}
            className={cn(
              'flex items-center justify-between',
              s.id === current && 'font-medium text-accent-cyan',
            )}
          >
            <span>{s.name}</span>
            {s.id === current && <Check className="size-3.5" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SectionHeader({
  icon: Icon,
  title,
}: {
  icon: typeof UserCircle2;
  title: string;
}) {
  return (
    <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-fg-muted">
      <Icon className="size-3 text-fg-subtle" />
      {title}
    </div>
  );
}

function ContactRow({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Mail;
  label: string;
  value: string | null | undefined;
}) {
  return (
    <div className="flex items-center gap-2.5 rounded-lg bg-surface/60 px-3 py-2 ring-1 ring-inset ring-hairline">
      <Icon className="size-4 shrink-0 text-fg-subtle" />
      <div className="min-w-0">
        <div className="text-[10.5px] uppercase tracking-wide text-fg-subtle">{label}</div>
        <div className="truncate text-[12.5px] font-medium text-fg">{value || '—'}</div>
      </div>
    </div>
  );
}

function CvBlock({ candidate }: { candidate: RecruitmentCandidate }) {
  if (!candidate.has_cv) {
    return (
      <div className="rounded-xl border border-dashed border-hairline bg-surface/30 px-4 py-3 text-center text-[12px] text-fg-subtle">
        No CV uploaded.
      </div>
    );
  }
  return (
    <div className="flex items-center justify-between gap-2 rounded-xl bg-surface/60 px-4 py-2.5 ring-1 ring-inset ring-hairline">
      <div className="flex items-center gap-2.5">
        <div className="flex size-9 items-center justify-center rounded-lg bg-brand-blue/10 text-brand-blue">
          <FileText className="size-4" />
        </div>
        <div>
          <div className="text-[12.5px] font-medium text-fg">Candidate CV</div>
          <div className="text-[11px] text-fg-subtle">On file · PDF / DOC / DOCX</div>
        </div>
      </div>
      <div className="flex items-center gap-1.5">
        <Button variant="secondary" size="sm" onClick={() => openCv(candidate.id, 'preview')}>
          Preview
        </Button>
        <Button variant="secondary" size="sm" onClick={() => openCv(candidate.id, 'download')}>
          <Download className="size-3.5" /> Download
        </Button>
      </div>
    </div>
  );
}

function IconBtn({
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

function VerdictBadge({ verdict }: { verdict: NonNullable<InterviewItem['verdict']> }) {
  const variant = VERDICT_VARIANT[verdict] ?? 'neutral';
  const label = VERDICT_LABEL[verdict] ?? verdict;
  return <Badge variant={variant}>{label}</Badge>;
}

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('') || '?'
  );
}

const VERDICT_VARIANT: Record<string, 'success' | 'warning' | 'danger' | 'neutral' | 'accent' | 'brand'> = {
  strong_hire: 'success',
  hire: 'success',
  no_hire: 'danger',
  strong_no_hire: 'danger',
};

const VERDICT_LABEL: Record<string, string> = {
  strong_hire: 'Strong Hire',
  hire: 'Hire',
  no_hire: 'No Hire',
  strong_no_hire: 'Strong No Hire',
};

const STATUS_VARIANT: Record<string, 'success' | 'warning' | 'danger' | 'neutral' | 'accent' | 'brand'> = {
  scheduled: 'accent',
  in_review: 'accent',
  shortlisted: 'brand',
  on_hold: 'warning',
  offer: 'success',
  hired: 'success',
  offer_declined: 'danger',
  rejected: 'danger',
  blacklisted: 'neutral',
};

async function openCv(id: number, kind: 'preview' | 'download') {
  const base = import.meta.env.VITE_API_BASE_URL ?? '';
  const suffix = kind === 'preview' ? '' : '/download';
  const url = `${base}/api/hr/recruitment/${id}/cv${suffix}`;
  const headers: Record<string, string> = {};
  if (AUTH_MODE === 'bearer') {
    const token = tokenStore.get();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  try {
    const res = await fetch(url, { method: 'GET', headers, credentials: 'include' });
    if (!res.ok) throw new Error(`CV fetch failed (HTTP ${res.status})`);
    const blob = await res.blob();
    const href = URL.createObjectURL(blob);
    if (kind === 'preview') {
      window.open(href, '_blank', 'noopener,noreferrer');
    } else {
      const a = document.createElement('a');
      a.href = href;
      a.download = `candidate_${id}_cv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    setTimeout(() => URL.revokeObjectURL(href), 60_000);
  } catch {
    // surfaced via UI would be nice but the button is best-effort
  }
}

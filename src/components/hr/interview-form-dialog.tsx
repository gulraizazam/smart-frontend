import React, { useEffect, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Calendar,
  CalendarDays,
  Clock,
  Loader2,
  MessageSquare,
  Sparkles,
  Star,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { api, ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import {
  INTERVIEW_TYPES,
  INTERVIEW_VERDICTS,
  type InterviewItem,
} from './recruitment-types';

/**
 * Schedule / edit a single interview round.
 *
 *   POST   /api/hr/recruitment/{candidate}/interviews   (create)
 *   PATCH  /api/hr/recruitment/interviews/{interview}   (update)
 */

interface Props {
  mode: 'create' | 'edit';
  candidateId: number;
  interview?: InterviewItem;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const optionalScore = z
  .union([
    z.literal(''),
    z.literal(null),
    z.coerce.number().int().min(1).max(5),
  ])
  .optional()
  .transform((v) => (v === '' || v === null || v === undefined ? null : Number(v)));

const schema = z.object({
  interviewer_id: z.string().min(1, 'Interviewer is required'),
  interview_date: z.string().min(1, 'Date is required'),
  interview_time: z.string().min(1, 'Time is required'),
  interview_type: z.enum(['ceo', 'director', 'hr']),
  interview_notes: z.string().max(150).optional().or(z.literal('')),
  score_communication: optionalScore,
  score_technical: optionalScore,
  score_cultural_fit: optionalScore,
  score_experience: optionalScore,
  score_personality: optionalScore,
  verdict: z
    .union([z.literal(''), z.enum(['strong_hire', 'hire', 'no_hire', 'strong_no_hire'])])
    .optional(),
});

type Values = z.input<typeof schema>;
type Parsed = z.output<typeof schema>;

const SCORE_AXES: Array<{
  key:
    | 'score_communication'
    | 'score_technical'
    | 'score_cultural_fit'
    | 'score_experience'
    | 'score_personality';
  label: string;
  hint: string;
}> = [
  { key: 'score_communication', label: 'Communication', hint: 'Clarity, articulation' },
  { key: 'score_technical', label: 'Technical', hint: 'Depth of craft' },
  { key: 'score_cultural_fit', label: 'Culture fit', hint: 'Team alignment' },
  { key: 'score_experience', label: 'Experience', hint: 'Role-relevant history' },
  { key: 'score_personality', label: 'Personality', hint: 'Temperament, attitude' },
];

export function InterviewFormDialog({ mode, candidateId, interview, open, onOpenChange }: Props) {
  const qc = useQueryClient();

  const interviewers = useQuery({
    queryKey: ['hr-recruitment', 'interviewers'],
    queryFn: () =>
      api.post<{ data: Array<{ id: number; name: string }> }>(
        '/api/users/datatable',
        { pagination: { page: 1, perpage: 200 } },
        { raw: true },
      ),
    enabled: open,
    staleTime: 10 * 60 * 1000,
  });

  const interviewerOptions = useMemo(
    () => (interviewers.data?.data ?? []).map((u) => ({ id: String(u.id), name: u.name })),
    [interviewers.data],
  );

  const {
    register,
    handleSubmit,
    reset,
    control,
    watch,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      interviewer_id: '',
      interview_date: '',
      interview_time: '',
      interview_type: 'hr',
      interview_notes: '',
      score_communication: '',
      score_technical: '',
      score_cultural_fit: '',
      score_experience: '',
      score_personality: '',
      verdict: '',
    } as never,
  });

  useEffect(() => {
    if (!open) return;
    if (mode === 'edit' && interview) {
      const [datePart, timePart] = splitIsoToDateTime(interview.interview_date);
      reset({
        interviewer_id: interview.interviewer ? String(interview.interviewer.id) : '',
        interview_date: datePart,
        interview_time: timePart,
        interview_type: interview.interview_type ?? 'hr',
        interview_notes: interview.interview_notes ?? '',
        score_communication: (interview.scores.communication ?? '') as never,
        score_technical: (interview.scores.technical ?? '') as never,
        score_cultural_fit: (interview.scores.cultural_fit ?? '') as never,
        score_experience: (interview.scores.experience ?? '') as never,
        score_personality: (interview.scores.personality ?? '') as never,
        verdict: interview.verdict ?? '',
      } as never);
    } else {
      reset();
    }
  }, [open, mode, interview, reset]);

  const mutation = useMutation({
    mutationFn: (parsed: Parsed) => {
      const body: Record<string, unknown> = {
        interviewer_id: Number(parsed.interviewer_id),
        interview_date: `${parsed.interview_date} ${parsed.interview_time}`,
        interview_type: parsed.interview_type,
      };
      if (parsed.interview_notes) body.interview_notes = parsed.interview_notes;
      if (parsed.score_communication != null) body.score_communication = parsed.score_communication;
      if (parsed.score_technical != null) body.score_technical = parsed.score_technical;
      if (parsed.score_cultural_fit != null) body.score_cultural_fit = parsed.score_cultural_fit;
      if (parsed.score_experience != null) body.score_experience = parsed.score_experience;
      if (parsed.score_personality != null) body.score_personality = parsed.score_personality;
      if (parsed.verdict) body.verdict = parsed.verdict;

      if (mode === 'create') {
        return api.post(`/api/hr/recruitment/${candidateId}/interviews`, body);
      }
      return api.patch(`/api/hr/recruitment/interviews/${interview!.id}`, body);
    },
    onSuccess: () => {
      toast.success(mode === 'create' ? 'Interview scheduled.' : 'Interview updated.');
      qc.invalidateQueries({ queryKey: ['hr-recruitment'] });
      onOpenChange(false);
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not save interview'),
  });

  // Live aggregates for the scorecard panel header
  const scoreValues = [
    watch('score_communication'),
    watch('score_technical'),
    watch('score_cultural_fit'),
    watch('score_experience'),
    watch('score_personality'),
  ]
    .map((v) => (typeof v === 'number' ? v : Number.isFinite(Number(v)) ? Number(v) : null))
    .filter((v): v is number => v != null && v > 0);
  const avg =
    scoreValues.length > 0
      ? scoreValues.reduce((a, b) => a + b, 0) / scoreValues.length
      : null;

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden">
        <DialogHeader className="bg-gradient-to-br from-accent-cyan/10 to-brand-blue/10 px-5 pt-5 pb-4 space-y-1">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-lg bg-accent-cyan text-white shadow-sm">
              <CalendarDays className="size-4" />
            </span>
            <div>
              <DialogTitle className="text-[15px]">
                {mode === 'create' ? 'Schedule interview' : 'Edit interview'}
              </DialogTitle>
              <p className="text-[11.5px] text-fg-subtle">
                Any star rating promotes the candidate from Scheduled → In Review on save.
              </p>
            </div>
          </div>
        </DialogHeader>

        <form
          onSubmit={handleSubmit((v) => mutation.mutate(v as unknown as Parsed))}
          className="max-h-[calc(100vh-220px)] overflow-y-auto px-5 py-4 space-y-5"
        >
          {/* Interview meta */}
          <section>
            <SectionHeader icon={Sparkles} title="Round details" />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Type" error={errors.interview_type?.message} required>
                <Select {...register('interview_type')}>
                  {INTERVIEW_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Interviewer" error={errors.interviewer_id?.message} required>
                <Select {...register('interviewer_id')} placeholder="Select interviewer…">
                  <option value="">Select interviewer…</option>
                  {interviewerOptions.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="Date & time"
                error={errors.interview_date?.message || errors.interview_time?.message}
                required
              >
                <div className="flex min-w-0 gap-2">
                  <IconInput icon={Calendar} type="date" {...register('interview_date')} />
                  <IconInput icon={Clock} type="time" {...register('interview_time')} />
                </div>
              </Field>
              <Field label="Verdict" error={errors.verdict?.message}>
                <Select {...register('verdict')}>
                  <option value="">—</option>
                  {INTERVIEW_VERDICTS.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          </section>

          {/* Scorecard */}
          <section>
            <div className="flex items-center justify-between">
              <SectionHeader icon={Star} title="Scorecard" subtitle="Rate 1–5, optional" />
              {avg != null && (
                <div className="inline-flex items-center gap-1.5 rounded-full bg-warning-soft px-2.5 py-1 text-[11.5px] font-semibold text-warning">
                  <Star className="size-3 fill-warning" />
                  Avg {avg.toFixed(1)} / 5
                </div>
              )}
            </div>
            <div className="rounded-xl bg-surface/60 ring-1 ring-inset ring-hairline divide-y divide-hairline/60">
              {SCORE_AXES.map((axis) => (
                <div key={axis.key} className="flex items-center gap-3 px-4 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] font-medium text-fg">{axis.label}</div>
                    <div className="text-[11px] text-fg-subtle">{axis.hint}</div>
                  </div>
                  <Controller
                    control={control}
                    name={axis.key}
                    render={({ field }) => (
                      <StarRating
                        value={toNumberOrNull(field.value as unknown)}
                        onChange={(v) => field.onChange(v == null ? '' : v)}
                      />
                    )}
                  />
                </div>
              ))}
            </div>
          </section>

          {/* Notes */}
          <section>
            <SectionHeader icon={MessageSquare} title="Notes" subtitle="Max 150 characters" />
            <textarea
              {...register('interview_notes')}
              rows={3}
              maxLength={150}
              placeholder="Impressions, follow-ups, red flags…"
              className="w-full resize-none rounded-lg bg-elevated px-3 py-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            />
            {errors.interview_notes?.message && (
              <div className="mt-1 text-[11px] text-danger">{errors.interview_notes.message}</div>
            )}
          </section>
        </form>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={mutation.isPending}
          >
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={handleSubmit((v) => mutation.mutate(v as unknown as Parsed))}
            disabled={mutation.isPending}
          >
            {mutation.isPending && <Loader2 className="size-4 animate-spin" />}
            {mode === 'create' ? 'Schedule' : 'Save changes'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ──────────────────────────────────────────────────────────────────────────────

function StarRating({
  value,
  onChange,
}: {
  value: number | null;
  onChange: (next: number | null) => void;
}) {
  const [hover, setHover] = React.useState<number | null>(null);
  const shown = hover ?? value ?? 0;

  return (
    <div
      className="flex items-center gap-0.5"
      onMouseLeave={() => setHover(null)}
      role="radiogroup"
      aria-label="Score"
    >
      {[1, 2, 3, 4, 5].map((n) => {
        const filled = n <= shown;
        return (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n} star${n === 1 ? '' : 's'}`}
            onMouseEnter={() => setHover(n)}
            onClick={() => onChange(value === n ? null : n)}
            className={cn(
              'inline-flex size-7 items-center justify-center rounded-md transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
              filled ? 'text-warning' : 'text-fg-subtle hover:text-warning/70',
            )}
          >
            <Star className={cn('size-4 transition-all', filled && 'fill-warning')} />
          </button>
        );
      })}
      {value != null && (
        <button
          type="button"
          onClick={() => onChange(null)}
          className="ml-1 text-[11px] font-medium text-fg-subtle hover:text-fg"
          aria-label="Clear rating"
        >
          clear
        </button>
      )}
    </div>
  );
}

function SectionHeader({
  icon: Icon,
  title,
  subtitle,
}: {
  icon: typeof Star;
  title: string;
  subtitle?: string;
}) {
  return (
    <div className="mb-2 flex items-center gap-2">
      <div className="flex size-5 items-center justify-center rounded text-fg-subtle">
        <Icon className="size-3.5" />
      </div>
      <div className="flex items-baseline gap-2">
        <span className="text-[11.5px] font-semibold uppercase tracking-wide text-fg-muted">
          {title}
        </span>
        {subtitle && <span className="text-[11px] text-fg-subtle">· {subtitle}</span>}
      </div>
    </div>
  );
}

const IconInput = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement> & { icon: typeof Calendar }
>(({ icon: Icon, className, ...props }, ref) => (
  <div className="relative min-w-0 flex-1">
    <input
      ref={ref}
      {...props}
      className={cn(
        'no-native-picker-icon flex h-10 w-full rounded-lg bg-elevated pl-3 pr-8 py-2 text-sm text-fg ring-1 ring-inset ring-hairline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue',
        className,
      )}
    />
    <Icon className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
  </div>
));
IconInput.displayName = 'IconInput';

function Field({
  label,
  error,
  required,
  children,
}: {
  label: string;
  error?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <Label className="mb-1 block text-[11.5px] font-medium text-fg-muted">
        {label}
        {required && <span className="ml-0.5 text-danger">*</span>}
      </Label>
      {children}
      {error && <div className="mt-1 text-[11px] text-danger">{error}</div>}
    </div>
  );
}

function splitIsoToDateTime(iso: string | null | undefined): [string, string] {
  if (!iso) return ['', ''];
  const d = new Date(iso);
  if (isNaN(d.getTime())) return ['', ''];
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return [date, time];
}

function toNumberOrNull(v: unknown): number | null {
  if (v === '' || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

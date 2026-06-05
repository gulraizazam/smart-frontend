import { useEffect, useState } from 'react';
import { Loader2, Search, Star, User as UserIcon } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/toast';
import { searchPatients, type PatientSearchResult } from '@/lib/plan-api';
import { useQuery } from '@tanstack/react-query';
import {
  useAvailableTreatments,
  useStoreFeedback,
  useUpdateFeedback,
  type FeedbackRow,
} from '@/lib/feedbacks-api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';

/**
 * Add / edit a doctor-rating feedback.
 *
 * Add: pick a patient → pick one of their completed treatments that doesn't
 * already have feedback → rate + comment. (The backend ties a feedback to a
 * treatment, one per appointment.) Edit: change the rating + comment only.
 */

const RATING_MIN = 1;
const RATING_MAX = 10;

interface Props {
  mode: 'add' | 'edit';
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Required in edit mode. */
  feedback?: FeedbackRow | null;
}

export function FeedbackFormDialog({ mode, open, onOpenChange, feedback }: Props) {
  const [rating, setRating] = useState(0);
  const [hoverRating, setHoverRating] = useState(0);
  const [comment, setComment] = useState('');

  // Add-mode state
  const [patient, setPatient] = useState<PatientSearchResult | null>(null);
  const [patientQuery, setPatientQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [treatmentId, setTreatmentId] = useState('');

  const storeMut = useStoreFeedback();
  const updateMut = useUpdateFeedback();

  // Reset on open. In edit mode prefill from the row.
  useEffect(() => {
    if (!open) return;
    setHoverRating(0);
    if (mode === 'edit' && feedback) {
      setRating(Number(feedback.rating) || 0);
      setComment(feedback.comment ?? '');
    } else {
      setRating(0);
      setComment('');
      setPatient(null);
      setPatientQuery('');
      setDebouncedQuery('');
      setTreatmentId('');
    }
  }, [open, mode, feedback?.id]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(patientQuery.trim()), 250);
    return () => clearTimeout(t);
  }, [patientQuery]);

  const patientSearch = useQuery({
    queryKey: ['feedbacks', 'patient-search', debouncedQuery],
    queryFn: () => searchPatients(debouncedQuery),
    enabled: open && mode === 'add' && !patient && debouncedQuery.length >= 2,
    staleTime: 30_000,
  });

  const treatments = useAvailableTreatments(
    mode === 'add' ? patient?.id ?? null : null,
    open,
  );

  const busy = storeMut.isPending || updateMut.isPending;

  const onSubmit = () => {
    if (rating < RATING_MIN || rating > RATING_MAX) {
      toast.error('Pick a rating between 1 and 10.');
      return;
    }

    if (mode === 'edit') {
      if (!feedback) return;
      updateMut.mutate(
        { id: feedback.id, rating, comment: comment.trim() || undefined },
        {
          onSuccess: () => {
            toast.success('Feedback updated.');
            onOpenChange(false);
          },
          onError: (err) =>
            toast.error(err instanceof ApiError ? err.message : (err as Error).message),
        },
      );
      return;
    }

    // add
    if (!patient) return toast.error('Pick a patient first.');
    if (!treatmentId) return toast.error('Pick a treatment to rate.');
    storeMut.mutate(
      { treatment: Number(treatmentId), rating, comment: comment.trim() || undefined },
      {
        onSuccess: () => {
          toast.success('Feedback recorded.');
          onOpenChange(false);
        },
        onError: (err) =>
          toast.error(err instanceof ApiError ? err.message : (err as Error).message),
      },
    );
  };

  const treatmentRows = treatments.data?.treatments ?? [];

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onOpenChange(false)}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={Star}
          title={mode === 'edit' ? 'Edit feedback' : 'Add feedback'}
          description={
            mode === 'edit'
              ? feedback?.paient_name
                ? `${feedback.paient_name} · ${feedback.treatment || feedback.service || 'Treatment'}`
                : 'Update the rating and comment.'
              : 'Pick a patient and one of their completed treatments to rate.'
          }
        />

        <div className="px-5 py-4 space-y-4">
          {mode === 'add' && (
            <>
              {/* Patient picker */}
              <div>
                <Label>Patient <span className="text-danger">*</span></Label>
                {patient ? (
                  <div className="mt-1 flex items-center justify-between gap-2 rounded-lg bg-surface/50 px-3 py-2 text-[13px]">
                    <span className="inline-flex items-center gap-2">
                      <UserIcon className="size-3.5 text-fg-subtle" />
                      <span className="text-fg">{patient.name}</span>
                      {patient.phone && <span className="text-fg-subtle nums-tabular">· {patient.phone}</span>}
                    </span>
                    <button
                      type="button"
                      onClick={() => { setPatient(null); setTreatmentId(''); }}
                      className="text-[11.5px] text-fg-subtle hover:text-fg"
                    >
                      Change
                    </button>
                  </div>
                ) : (
                  <div className="mt-1 space-y-1">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
                      <input
                        type="search"
                        value={patientQuery}
                        onChange={(e) => setPatientQuery(e.target.value)}
                        placeholder="Search by name or phone…"
                        aria-label="Search patient"
                        className="h-9 w-full rounded-lg bg-elevated pl-9 pr-2 text-[13px] text-fg ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
                      />
                    </div>
                    {debouncedQuery.length >= 2 && (
                      <div className="max-h-[160px] overflow-y-auto rounded-lg ring-1 ring-inset ring-hairline">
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
                                  onClick={() => { setPatient(p); setPatientQuery(''); }}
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
                  </div>
                )}
              </div>

              {/* Treatment picker */}
              <div>
                <Label htmlFor="fb-treatment">Treatment <span className="text-danger">*</span></Label>
                <Select
                  id="fb-treatment"
                  value={treatmentId}
                  onChange={(e) => setTreatmentId(e.target.value)}
                  disabled={!patient || treatments.isLoading}
                >
                  <option value="">
                    {!patient
                      ? 'Pick a patient first…'
                      : treatments.isLoading
                        ? 'Loading…'
                        : treatmentRows.length === 0
                          ? 'No un-rated completed treatments'
                          : 'Pick a treatment…'}
                  </option>
                  {treatmentRows.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.service_name}{t.scheduled_date ? ` · ${t.scheduled_date}` : ''}
                    </option>
                  ))}
                </Select>
                {patient && !treatments.isLoading && treatmentRows.length === 0 && (
                  <p className="mt-1 text-[11.5px] text-fg-subtle">
                    Only completed treatments from the last 7 days without existing feedback can be rated.
                  </p>
                )}
              </div>
            </>
          )}

          {/* Rating */}
          <div>
            <Label>Rating <span className="text-danger">*</span></Label>
            <div
              className="mt-2 flex flex-wrap gap-1"
              role="radiogroup"
              aria-label="Rating from 1 to 10"
              onMouseLeave={() => setHoverRating(0)}
            >
              {Array.from({ length: RATING_MAX }, (_, i) => i + 1).map((n) => {
                const active = (hoverRating || rating) >= n;
                return (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={rating === n}
                    aria-label={`${n} of ${RATING_MAX}`}
                    onClick={() => setRating(n)}
                    onMouseEnter={() => setHoverRating(n)}
                    className={cn(
                      'inline-flex size-8 items-center justify-center rounded-md transition-all',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50',
                      active
                        ? 'bg-accent-cyan/15 text-accent-cyan-hover'
                        : 'bg-surface text-fg-subtle hover:bg-elevated hover:text-fg',
                    )}
                  >
                    <Star className={cn('size-4', active && 'fill-current')} />
                  </button>
                );
              })}
              <span className="ml-2 self-center text-[12.5px] text-fg-muted nums-tabular">
                {rating > 0 ? `${rating} / ${RATING_MAX}` : '—'}
              </span>
            </div>
          </div>

          {/* Comment */}
          <div>
            <Label htmlFor="fb-comment">Comment</Label>
            <textarea
              id="fb-comment"
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              maxLength={1000}
              placeholder="Anything to capture about the visit…"
              className="mt-1 w-full rounded-lg bg-elevated px-3 py-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            />
            <p className="mt-1 text-right text-[11px] text-fg-subtle nums-tabular">{comment.length} / 1000</p>
          </div>
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={onSubmit}
            disabled={busy || rating < RATING_MIN || (mode === 'add' && (!patient || !treatmentId))}
          >
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            {mode === 'edit' ? 'Save changes' : 'Save feedback'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

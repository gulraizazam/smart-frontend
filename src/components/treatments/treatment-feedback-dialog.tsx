import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, Star } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/cn';
import type { Treatment } from '@/lib/treatments-api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';

/**
 * Capture patient feedback against an arrived treatment.
 *
 * Endpoint: `POST /api/feedbacks` — body `{ treatment, rating, comment? }`,
 * mirrors the legacy `admin.appointments.feedback.index` action that
 * the Bootstrap modal posted to. Backend gate: `feedbacks_create`.
 *
 * Only meaningful for treatments whose status is "Arrived" — the row
 * action that triggers this dialog is only surfaced in that case.
 */

const RATING_MIN = 1;
const RATING_MAX = 10;

interface Props {
  target: Treatment | null;
  onOpenChange: (open: boolean) => void;
}

export function TreatmentFeedbackDialog({ target, onOpenChange }: Props) {
  const qc = useQueryClient();
  const open = !!target;

  const [rating, setRating] = useState<number>(0);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [comment, setComment] = useState<string>('');

  // Fresh state every time the dialog opens for a new target.
  useEffect(() => {
    if (!open) return;
    setRating(0);
    setHoverRating(0);
    setComment('');
  }, [open, target?.id]);

  const mutation = useMutation({
    mutationFn: () =>
      api.post<unknown>('/api/feedbacks', {
        treatment: target!.id,
        rating,
        ...(comment.trim() ? { comment: comment.trim() } : {}),
      }),
    onSuccess: () => {
      toast.success('Feedback recorded.');
      // Refresh the treatments cache in case the row surfaces feedback
      // state somewhere visible (badge counts on dashboards etc.).
      qc.invalidateQueries({ queryKey: ['treatments'] });
      onOpenChange(false);
    },
    onError: (err) => {
      const msg = err instanceof ApiError ? err.message : (err as Error).message;
      toast.error(msg || 'Could not save feedback.');
    },
  });

  const onSubmit = () => {
    if (rating < RATING_MIN || rating > RATING_MAX) {
      toast.error('Pick a rating between 1 and 10.');
      return;
    }
    mutation.mutate();
  };

  const targetName = target?.patient?.name ?? target?.name ?? (target ? `#${target.id}` : '');

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !mutation.isPending && onOpenChange(false)}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <DialogHero
          icon={Star}
          title="Add feedback"
          description={target ? (
            <>
              How satisfied was{' '}
              <span className="font-medium text-fg">{targetName}</span> with the treatment?
            </>
          ) : undefined}
        />

        <div className="px-5 py-4 space-y-4">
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

          <div>
            <Label htmlFor="feedback-comment">Comment</Label>
            <textarea
              id="feedback-comment"
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              maxLength={1000}
              placeholder="Anything the operator wants to capture about the visit…"
              className="mt-1 w-full rounded-lg bg-elevated px-3 py-2 text-[13px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
            />
            <p className="mt-1 text-right text-[11px] text-fg-subtle nums-tabular">
              {comment.length} / 1000
            </p>
          </div>
        </div>

        <DialogFooter className="border-t border-hairline px-5 py-3">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={onSubmit}
            disabled={mutation.isPending || rating < RATING_MIN}
          >
            {mutation.isPending && <Loader2 className="size-3.5 animate-spin" />}
            Save feedback
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowRightLeft } from 'lucide-react';
import {
  type Movement,
  type MovementCreateInput,
  type MovementFormData,
  type MovementWalletType,
  createMovement,
  deleteMovementAttachment,
  deleteStaffMovementAttachment,
  fetchMovementsFormData,
  uploadMovementAttachment,
  uploadStaffMovementAttachment,
} from '@/lib/cashflow-api';
import { minDateISO, todayISO } from '@/lib/dates';
import { useFormDialogMutation } from '@/lib/use-form-dialog-mutation';
import { Dialog, DialogContent, DialogHero } from '@/components/ui/dialog';
import { FormDialogFooter } from '@/components/ui/form-dialog-footer';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  AttachmentDropZone,
  type AttachmentDropZoneItem,
} from './attachment-drop-zone';

// Method / reference number were dropped 2026-05-15 — staff never used
// reference_no (0/6 cash_transfers ever set it) and method was technical
// noise the operator didn't care about. Attachment moved to the drop-zone
// (cash_transfer_attachments table); the legacy `attachment_url` Google
// Drive link still renders on pre-cutover rows but new transfers no
// longer accept one.

/**
 * Unified create dialog for the Cash Movements page.
 *
 * One form, four combinations:
 *   pool→pool   — transfer (date + method + attachment + reference)
 *   pool→staff  — staff advance (today-only, threshold/eligibility enforced server-side)
 *   staff→pool  — staff return (today-only, outstanding cap enforced server-side)
 *   staff→staff — disabled in Phase A; lands in Phase B once `staff_transfers` ships
 *
 * The combination is derived from the source + dest wallet pickers
 * (`<type>:<id>` value format). Per-combination fields render via a
 * `combo` discriminator.
 */

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pre-fill the source picker, e.g. when the user clicks "+" on a wallet
   *  row in the Cash Movements rail. Format: `pool:<id>` or `staff:<id>`. */
  initialSource?: string;
}

type Combo = 'pool_pool' | 'pool_staff' | 'staff_pool' | 'staff_staff' | 'invalid';

const baseShape = {
  source: z.string().min(1, 'Pick a source'),
  dest: z.string().min(1, 'Pick a destination'),
  amount: z.coerce.number().int('Whole numbers only').min(1, 'Amount must be at least 1').max(99_999_999),
  description: z.string().trim().max(500).optional().default(''),
  // pool→pool only — kept optional in the unified schema, refined at submit time.
  transfer_date: z.string().optional().default(''),
};

const schema = z
  .object(baseShape)
  .superRefine((v, ctx) => {
    const combo = comboFromWallets(v.source, v.dest);

    if (combo === 'pool_pool' && v.source === v.dest) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['dest'],
        message: 'Source and destination pools must be different.',
      });
    }

    // Date is required for EVERY combo (since 2026-05-15) — each staff
    // table now has its own date column and the SPA defaults today.
    if (combo !== 'invalid' && !v.transfer_date) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['transfer_date'],
        message: 'Date is required.',
      });
    }

    if (combo === 'staff_staff' && v.source === v.dest) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['dest'],
        message: 'Source and destination staff must be different.',
      });
    }
  });

type Values = z.infer<typeof schema>;

export function MovementFormDialog({ open, onOpenChange, initialSource }: Props) {
  const formData = useQuery({
    queryKey: ['cashflow', 'movements-form-data'] as const,
    queryFn: ({ signal }) => fetchMovementsFormData(signal),
    enabled: open,
    staleTime: 60_000,
  });

  const {
    control,
    register,
    handleSubmit,
    reset,
    setError,
    watch,
    formState: { errors, isDirty },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: emptyValues(initialSource),
  });

  // Drop-zone attachments live outside the form schema — the upload
  // endpoint returns IDs as soon as files land, and we ship those IDs
  // alongside the form payload via `attachment_ids`.
  const [attachments, setAttachments] = useState<AttachmentDropZoneItem[]>([]);

  useEffect(() => {
    if (!open) {
      reset(emptyValues());
      setAttachments([]);
    } else if (initialSource) {
      reset(emptyValues(initialSource));
    }
  }, [open, initialSource, reset]);

  const sourceVal = watch('source');
  const destVal = watch('dest');
  const combo: Combo = comboFromWallets(sourceVal, destVal);

  const mutation = useFormDialogMutation<Movement, Values, Values>({
    mutationFn: (v) =>
      createMovement(toApiPayload(v, attachments.map((a) => a.id))),
    // Refresh both the unified list AND the legacy keys so shadow-run keeps
    // both screens consistent.
    invalidateKeys: [
      ['cashflow', 'movements'],
      ['cashflow', 'transfers'],
      ['cashflow', 'staff-summary'],
      ['cashflow', 'staff-recent'],
      ['cashflow', 'settings'],
    ],
    successMessage: 'Movement recorded.',
    errorFallback: 'Could not record movement',
    setError: setError as never,
    fields: ['source', 'dest', 'amount', 'description', 'transfer_date'] as const,
    onClose: () => onOpenChange(false),
  });

  const heroDescription = useMemo(() => {
    switch (combo) {
      case 'pool_pool':
        return 'Move money between two pools. Attachments are optional; date can be up to 7 days back.';
      case 'pool_staff':
        return 'Cash fronted from a pool to a staff member. See the rules below.';
      case 'staff_pool':
        return 'Cash returned by a staff member into a pool. See the rules below.';
      case 'staff_staff':
        return 'Peer handover between two staff members. Pool balances are not touched; both ledgers update at once.';
      default:
        return 'Pick a source and destination to continue. Each combination has its own validation rules.';
    }
  }, [combo]);

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden">
        <DialogHero
          icon={ArrowRightLeft}
          title="New cash movement"
          description={heroDescription}
        />
        <form
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
          className="max-h-[70vh] overflow-y-auto px-5 py-4"
        >
          {formData.isLoading || !formData.data ? (
            <FormSkeleton />
          ) : (
            <Body
              control={control as never}
              register={register as never}
              errors={errors as Record<string, { message?: string } | undefined>}
              formData={formData.data}
              combo={combo}
              attachments={attachments}
              onAttachmentsChange={setAttachments}
            />
          )}
        </form>
        <FormDialogFooter
          mode="create"
          submitLabel="Submit movement"
          isSubmitting={mutation.isPending}
          isDirty={isDirty}
          submitDisabled={formData.isLoading || combo === 'invalid'}
          onCancel={() => onOpenChange(false)}
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
        />
      </DialogContent>
    </Dialog>
  );
}

function FormSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="space-y-1.5">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-9 w-full" />
        </div>
      ))}
    </div>
  );
}

type LooseControl = Parameters<typeof Controller>[0]['control'];
type LooseRegister = (name: string) => Record<string, unknown>;

function Body({
  control,
  register,
  errors,
  formData,
  combo,
  attachments,
  onAttachmentsChange,
}: {
  control: LooseControl;
  register: LooseRegister;
  errors: Record<string, { message?: string } | undefined>;
  formData: MovementFormData;
  combo: Combo;
  attachments: AttachmentDropZoneItem[];
  onAttachmentsChange: (next: AttachmentDropZoneItem[]) => void;
}) {
  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField label="From (source)" error={errors.source?.message} required>
          <Controller
            control={control}
            name="source"
            render={({ field }) => (
              <WalletSelect
                value={field.value as string}
                onChange={field.onChange}
                onBlur={field.onBlur}
                refProp={field.ref}
                pools={formData.pools}
                staff={formData.eligible_staff}
                placeholder="Select source…"
              />
            )}
          />
        </FormField>
        <FormField label="To (destination)" error={errors.dest?.message} required>
          <Controller
            control={control}
            name="dest"
            render={({ field }) => (
              <WalletSelect
                value={field.value as string}
                onChange={field.onChange}
                onBlur={field.onBlur}
                refProp={field.ref}
                pools={formData.pools}
                staff={formData.eligible_staff}
                placeholder="Select destination…"
              />
            )}
          />
        </FormField>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField label="Amount (PKR)" error={errors.amount?.message} required>
          <Input type="number" min="1" step="1" {...register('amount')} />
        </FormField>

        {/* Date field is rendered for every combo since 2026-05-15 —
            staff_advances/staff_returns/staff_transfers all carry their
            own date column now, and MovementService routes the form's
            `transfer_date` into the appropriate column. */}
        {combo !== 'invalid' && (
          <FormField
            label="Date"
            error={errors.transfer_date?.message}
            required
            description="Today or up to 7 days ago."
          >
            <Input type="date" min={minDateISO()} max={todayISO()} {...register('transfer_date')} />
          </FormField>
        )}
      </div>

      {/* Combo-specific rule reminders — no longer pinned to "today
          only" since the form supports backdating across the board. */}
      {(combo === 'pool_staff' || combo === 'staff_pool' || combo === 'staff_staff') && (
        <div className="mt-3 rounded-md border border-hairline bg-elevated/40 px-3 py-2 text-[12px] text-fg-muted">
          {combo === 'pool_staff' && (
            <>Subject to the cumulative advance threshold from Settings.</>
          )}
          {combo === 'staff_pool' && (
            <>Capped at the staff member's outstanding balance.</>
          )}
          {combo === 'staff_staff' && (
            <>Pool balances unchanged. Capped at the source's outstanding balance.</>
          )}
        </div>
      )}

      {combo !== 'invalid' && (
        <div className="mt-3">
          <FormField
            label="Attachments"
            description={
              combo === 'pool_pool'
                ? 'Optional — drop a deposit slip / transfer receipt photo or PDF. Up to 5 files.'
                : 'Optional — drop a signed slip / receipt photo or PDF. Up to 5 files.'
            }
          >
            {/* Pool→pool attachments live in `cash_transfer_attachments`;
                the three staff combos live in `movement_attachments`. The
                drop-zone is identical UI — only the upload/remove
                handlers differ. */}
            <AttachmentDropZone
              value={attachments}
              onChange={onAttachmentsChange}
              upload={
                combo === 'pool_pool'
                  ? uploadMovementAttachment
                  : uploadStaffMovementAttachment
              }
              remove={
                combo === 'pool_pool'
                  ? deleteMovementAttachment
                  : deleteStaffMovementAttachment
              }
              maxFiles={5}
            />
          </FormField>
        </div>
      )}

      <div className="mt-3">
        <FormField label="Notes" error={errors.description?.message} description="Optional, max 500 chars.">
          <Input {...register('description')} maxLength={500} />
        </FormField>
      </div>
    </>
  );
}

/**
 * Combined source/destination dropdown — pools grouped first, staff second.
 * Value format `<type>:<id>` keeps the form state flat while preserving the
 * type discriminator the backend needs.
 */
function WalletSelect({
  value,
  onChange,
  onBlur,
  refProp,
  pools,
  staff,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  onBlur: () => void;
  refProp: React.Ref<HTMLSelectElement>;
  pools: MovementFormData['pools'];
  staff: MovementFormData['eligible_staff'];
  placeholder: string;
}) {
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} onBlur={onBlur} ref={refProp}>
      <option value="">{placeholder}</option>
      <optgroup label="Pools">
        {pools.map((p) => (
          <option key={`pool-${p.id}`} value={`pool:${p.id}`}>
            {p.name}
          </option>
        ))}
      </optgroup>
      <optgroup label="Staff">
        {staff.map((s) => (
          <option key={`staff-${s.id}`} value={`staff:${s.id}`}>
            {s.name}
          </option>
        ))}
      </optgroup>
    </Select>
  );
}

// ---------------------------------------------------------------------
// Helpers — parse wallet strings, build payloads, derive combinations.
// ---------------------------------------------------------------------

function parseWallet(walletStr: string): { type: MovementWalletType; id: number } | null {
  if (!walletStr || !walletStr.includes(':')) return null;
  const [type, idStr] = walletStr.split(':');
  if (type !== 'pool' && type !== 'staff') return null;
  const id = Number(idStr);
  if (!Number.isFinite(id) || id <= 0) return null;
  return { type, id };
}

function comboFromWallets(sourceStr: string, destStr: string): Combo {
  const s = parseWallet(sourceStr);
  const d = parseWallet(destStr);
  if (!s || !d) return 'invalid';
  if (s.type === 'pool' && d.type === 'pool') return 'pool_pool';
  if (s.type === 'pool' && d.type === 'staff') return 'pool_staff';
  if (s.type === 'staff' && d.type === 'pool') return 'staff_pool';
  return 'staff_staff';
}

function emptyValues(initialSource?: string): Values {
  return {
    source: initialSource ?? '',
    dest: '',
    amount: 0,
    description: '',
    // Default to today — the typical transfer is "the one I'm recording
    // right now." Users can still backdate up to 7 days for late entries.
    transfer_date: todayISO(),
  };
}

function toApiPayload(v: Values, attachmentIds: number[]): MovementCreateInput {
  const source = parseWallet(v.source);
  const dest = parseWallet(v.dest);
  if (!source || !dest) {
    // Caught upstream by Zod; this branch is defensive only.
    throw new Error('Source and destination are required.');
  }
  return {
    source_type: source.type,
    source_id: source.id,
    dest_type: dest.type,
    dest_id: dest.id,
    amount: Number(v.amount),
    description: v.description || null,
    // Every combo now ships a date — MovementService routes it to the
    // appropriate per-table column (transfer_date / advance_date /
    // return_date / transfer_date on staff_transfers).
    transfer_date: v.transfer_date || undefined,
    // attachment_ids ships for every combo. The backend routes the IDs
    // to the appropriate table — `cash_transfer_attachments` for pool→
    // pool, `movement_attachments` for the three staff kinds — based on
    // (source_type, dest_type). Different ID spaces, so no collision.
    attachment_ids: attachmentIds.length > 0 ? attachmentIds : undefined,
  };
}

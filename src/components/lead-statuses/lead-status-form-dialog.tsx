import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2, Tag } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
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
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';

/**
 * Unified create + edit form for lead statuses.
 *
 * Fields: name, parent_id, is_default, is_booked, is_arrived, is_converted,
 * is_junk, is_comment, active. All flags map to the backend's "unique flag"
 * set — the service automatically resets the same flag on all other rows
 * when this one is set to 1, so the form doesn't need to warn about that.
 *
 * Endpoints:
 *   • GET  /api/lead_statuses/create          — { parentLeadStatuses, lead_status }
 *   • GET  /api/lead_statuses/{id}/edit       — { lead_statuse, parentLeadStatuses }
 *     (uses LeadStatusFormResource → raw integer/boolean values)
 *   • POST /api/lead_statuses                 — create
 *   • PUT  /api/lead_statuses/{id}            — update
 */

const schema = z.object({
  name: z.string().min(1, 'Lead status name is required').max(255),
  parent_id: z.string().optional(),
  is_default: z.enum(['0', '1']),
  is_booked: z.enum(['0', '1']),
  is_arrived: z.enum(['0', '1']),
  is_converted: z.enum(['0', '1']),
  is_junk: z.enum(['0', '1']),
  is_comment: z.boolean(),
  active: z.enum(['0', '1']),
});

type FormValues = z.infer<typeof schema>;

type CreateResponse = {
  parentLeadStatuses: Record<string, string>;
  lead_status: {
    is_default: number;
    is_booked: number;
    is_arrived: number;
    is_converted: number;
    is_junk: number;
    is_comment: number;
  };
};

// Wire format from `/api/lead_statuses/{id}/edit`. The backend returns the
// DataTable-transformed row here, so every flag is "Yes"/"No" (string) and
// `parent_id` is the parent's display name (or "-" for no parent) — NOT the
// raw int / id like LeadStatusFormResource would suggest. We normalise on
// read below.
type EditResponse = {
  lead_statuse: {
    id: number;
    name: string;
    parent_id: string; // parent NAME, or "-"
    is_comment: string; // "Yes" | "No"
    is_default: string;
    is_booked: string;
    is_arrived: string;
    is_converted: string;
    is_junk: string;
    active: boolean | number;
  };
  parentLeadStatuses: Record<string, string>;
};

/** "Yes" → "1", anything else → "0". Backend returns these as strings on
 *  the edit endpoint; a naive truthy check mis-classifies "No" as true. */
function yesNoToFlag(v: unknown): '0' | '1' {
  return v === 'Yes' || v === 1 || v === '1' || v === true ? '1' : '0';
}

/** Parent comes back as a name on this endpoint. Reverse-lookup against
 *  parentLeadStatuses (id → name) to get the id the <Select> needs. */
function resolveParentId(
  parentName: unknown,
  parents: Record<string, string>,
): string {
  if (!parentName || parentName === '-' || typeof parentName !== 'string') return '';
  const match = Object.entries(parents).find(([, name]) => name === parentName);
  return match ? match[0] : '';
}

interface Props {
  mode: 'create' | 'edit';
  statusId?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const CREATE_DEFAULTS: FormValues = {
  name: '',
  parent_id: '',
  is_default: '0',
  is_booked: '0',
  is_arrived: '0',
  is_converted: '0',
  is_junk: '0',
  is_comment: false,
  active: '1',
};

export function LeadStatusFormDialog({ mode, statusId, open, onOpenChange }: Props) {
  const createData = useQuery({
    queryKey: ['lead-statuses', 'create'],
    queryFn: () => api.get<CreateResponse>('/api/lead_statuses/create'),
    enabled: open && mode === 'create',
    staleTime: 5 * 60_000,
  });

  const editData = useQuery({
    queryKey: ['lead-statuses', 'edit', statusId],
    queryFn: () => api.get<EditResponse>(`/api/lead_statuses/${statusId}/edit`),
    enabled: open && mode === 'edit' && !!statusId,
    // Always refetch on reopen — we don't want the body to mount from
    // pre-save cached flags. Pair this with the `!isFetching` gate below
    // so the skeleton stays up until the fresh row arrives.
    refetchOnMount: 'always',
    staleTime: 0,
    gcTime: 0,
  });

  // Mount the form only once we have the data we need — both the parent
  // dropdown options AND (for edit) the row being edited. Mounting fresh
  // lets useForm use real `defaultValues` for every field, so radio
  // groups, Switch, and Select all render the correct selected state on
  // first paint. reset() after mount doesn't reliably push values into
  // the DOM `.checked` state of radios, which is why edits were showing
  // every flag as "Yes". The `!isFetching` guard is what makes the body
  // remount with fresh values after a save — same statusId → same key,
  // so we have to wait for the refetch to land before rendering.
  const ready =
    (mode === 'create' && !!createData.data && !createData.isFetching) ||
    (mode === 'edit' && !!editData.data && !editData.isFetching);

  const parentStatuses =
    mode === 'create' ? createData.data?.parentLeadStatuses : editData.data?.parentLeadStatuses;
  const parentOptions = parentStatuses
    ? Object.entries(parentStatuses).filter(([id]) => id !== '')
    : [];

  const initial: FormValues = (() => {
    if (mode === 'edit' && editData.data) {
      const s = editData.data.lead_statuse;
      return {
        name: s.name ?? '',
        parent_id: resolveParentId(s.parent_id, editData.data.parentLeadStatuses),
        is_default: yesNoToFlag(s.is_default),
        is_booked: yesNoToFlag(s.is_booked),
        is_arrived: yesNoToFlag(s.is_arrived),
        is_converted: yesNoToFlag(s.is_converted),
        is_junk: yesNoToFlag(s.is_junk),
        is_comment: yesNoToFlag(s.is_comment) === '1',
        active: s.active ? '1' : '0',
      };
    }
    if (mode === 'create' && createData.data) {
      const ls = createData.data.lead_status;
      return {
        ...CREATE_DEFAULTS,
        is_default: ls.is_default ? '1' : '0',
        is_booked: ls.is_booked ? '1' : '0',
        is_arrived: ls.is_arrived ? '1' : '0',
        is_converted: ls.is_converted ? '1' : '0',
        is_junk: ls.is_junk ? '1' : '0',
        is_comment: !!ls.is_comment,
      };
    }
    return CREATE_DEFAULTS;
  })();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl p-0 overflow-hidden">
        <DialogHero
          icon={Tag}
          title={mode === 'create' ? 'Add lead status' : 'Edit lead status'}
          description="Tag leads with where they are in the funnel."
        />
        {ready ? (
          <LeadStatusFormBody
            key={mode === 'edit' ? `edit-${statusId}` : 'create'}
            mode={mode}
            statusId={statusId}
            initial={initial}
            parentOptions={parentOptions}
            onClose={() => onOpenChange(false)}
          />
        ) : (
          <div className="px-5 py-4 space-y-3">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-1/2" />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function LeadStatusFormBody({
  mode,
  statusId,
  initial,
  parentOptions,
  onClose,
}: {
  mode: 'create' | 'edit';
  statusId?: number;
  initial: FormValues;
  parentOptions: [string, string][];
  onClose: () => void;
}) {
  const qc = useQueryClient();

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: initial,
  });

  const mutation = useMutation({
    mutationFn: (values: FormValues) => {
      const payload = {
        name: values.name,
        parent_id: values.parent_id ? Number(values.parent_id) : 0,
        is_default: values.is_default,
        is_booked: values.is_booked,
        is_arrived: values.is_arrived,
        is_converted: values.is_converted,
        is_junk: values.is_junk,
        is_comment: values.is_comment ? 1 : 0,
        active: values.active,
      };
      return mode === 'create'
        ? api.post('/api/lead_statuses', payload)
        : api.put(`/api/lead_statuses/${statusId}`, payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['lead-statuses', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['lead-statuses', 'edit'] });
      onClose();
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        for (const [field, messages] of Object.entries(err.fieldErrors)) {
          if (field in schema.shape) {
            setError(field as keyof FormValues, { message: messages[0] });
          }
        }
      }
    },
  });

  const onSubmit = handleSubmit((values) => mutation.mutate(values));

  return (
    <form onSubmit={onSubmit} className="max-h-[70vh] overflow-y-auto px-5 py-4 space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="lst-name">
            Name <span className="text-danger">*</span>
          </Label>
          <Input id="lst-name" autoFocus {...register('name')} />
          {errors.name && (
            <p role="alert" className="mt-1 text-[12px] text-danger">
              {errors.name.message}
            </p>
          )}
        </div>

        <div>
          <Label htmlFor="lst-parent">Parent</Label>
          <Select id="lst-parent" defaultValue={initial.parent_id} {...register('parent_id')}>
            <option value="">None</option>
            {parentOptions.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FlagField label="Default for Open leads" name="is_default" register={register} current={initial.is_default} />
        <FlagField label="Default for Booked leads" name="is_booked" register={register} current={initial.is_booked} />
        <FlagField label="Default for Arrived leads" name="is_arrived" register={register} current={initial.is_arrived} />
        <FlagField label="Default for Converted leads" name="is_converted" register={register} current={initial.is_converted} />
        <FlagField label="Default for Junk leads" name="is_junk" register={register} current={initial.is_junk} />

        <div className="flex items-center gap-2 pt-6">
          <input
            id="lst-is-comment"
            type="checkbox"
            defaultChecked={initial.is_comment}
            className="size-4 rounded border-hairline"
            {...register('is_comment')}
          />
          <Label htmlFor="lst-is-comment" className="cursor-pointer text-[13px] font-normal">
            Ask for comments
          </Label>
        </div>
      </div>

      <div>
        <Label>Status</Label>
        <div className="pt-1">
          <Switch defaultValue={initial.active} {...register('active')} />
        </div>
      </div>

      {mutation.error && (
        <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
          {(mutation.error as Error).message}
        </div>
      )}

      <DialogFooter className="-mx-5 -mb-4 mt-4 border-t border-hairline bg-surface/30 px-5 py-3">
        <Button type="button" variant="secondary" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={isSubmitting || mutation.isPending || !isDirty}>
          {(isSubmitting || mutation.isPending) && <Loader2 className="size-3.5 animate-spin" />}
          {mode === 'create' ? 'Create' : 'Save changes'}
        </Button>
      </DialogFooter>
    </form>
  );
}

function FlagField({
  label,
  name,
  register,
  current,
}: {
  label: string;
  name: 'is_default' | 'is_booked' | 'is_arrived' | 'is_converted' | 'is_junk';
  register: ReturnType<typeof useForm<FormValues>>['register'];
  current: '0' | '1';
}) {
  return (
    <div>
      <Label className="text-[12px]">{label}</Label>
      <div className="flex gap-3 pt-1 text-[13px]">
        <label className="inline-flex items-center gap-1.5">
          <input type="radio" value="1" defaultChecked={current === '1'} {...register(name)} />
          Yes
        </label>
        <label className="inline-flex items-center gap-1.5">
          <input type="radio" value="0" defaultChecked={current === '0'} {...register(name)} />
          No
        </label>
      </div>
    </div>
  );
}

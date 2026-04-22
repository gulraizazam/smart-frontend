import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Calendar, CalendarClock, Check, Loader2, MapPin, Search } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import type {
  ClosureCreateLookup,
  ClosureEditLookup,
  LocationOption,
} from './types';

interface Props {
  mode: 'create' | 'edit';
  closureId?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const schema = z
  .object({
    title: z.string().trim().min(1, 'Title is required').max(255),
    location_ids: z.array(z.number()).min(1, 'Select at least one location'),
    start_date: z.string().min(1, 'Start date is required'),
    end_date: z.string().min(1, 'End date is required'),
  })
  .refine((v) => v.end_date >= v.start_date, {
    message: 'End date must be after or equal to start date',
    path: ['end_date'],
  });

type Values = z.infer<typeof schema>;

export function BusinessClosureFormDialog({ mode, closureId, open, onOpenChange }: Props) {
  const qc = useQueryClient();

  const createLookup = useQuery({
    queryKey: ['business-closures', 'create-lookup'],
    queryFn: () => api.get<ClosureCreateLookup>('/api/business-closures/create'),
    enabled: open && mode === 'create',
    staleTime: 10 * 60 * 1000,
  });

  const editLookup = useQuery({
    queryKey: ['business-closures', 'edit', closureId],
    queryFn: () => api.get<ClosureEditLookup>(`/api/business-closures/${closureId}/edit`),
    enabled: open && mode === 'edit' && !!closureId,
  });

  const locations: LocationOption[] =
    (mode === 'create' ? createLookup.data?.locations : editLookup.data?.locations) ?? [];

  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      title: '',
      location_ids: [],
      start_date: '',
      end_date: '',
    },
  });

  // Seed in edit mode once the lookup arrives
  useEffect(() => {
    if (mode !== 'edit' || !editLookup.data) return;
    const c = editLookup.data.closure;
    reset({
      title: c.title ?? '',
      location_ids: editLookup.data.location_ids ?? [],
      start_date: toDateInput(c.start_date),
      end_date: toDateInput(c.end_date),
    });
  }, [mode, editLookup.data, reset]);

  useEffect(() => {
    if (!open) reset();
  }, [open, reset]);

  const mutation = useMutation({
    mutationFn: (v: Values) => {
      const payload = {
        title: v.title,
        location_ids: v.location_ids,
        start_date: v.start_date,
        end_date: v.end_date,
      };
      if (mode === 'create') {
        return api.post('/api/business-closures', payload);
      }
      return api.put(`/api/business-closures/${closureId}`, payload);
    },
    onSuccess: () => {
      toast.success(mode === 'create' ? 'Closure created.' : 'Closure updated.');
      qc.invalidateQueries({ queryKey: ['business-closures'] });
      onOpenChange(false);
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not save closure'),
  });

  const loadingLookup =
    (mode === 'create' && createLookup.isLoading) ||
    (mode === 'edit' && editLookup.isLoading);

  return (
    <Dialog open={open} onOpenChange={(o) => !mutation.isPending && onOpenChange(o)}>
      <DialogContent className="max-w-xl p-0 overflow-hidden">
        <DialogHeader className="bg-gradient-to-br from-accent-cyan/10 to-brand-blue/10 px-5 pt-5 pb-4 space-y-0">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-lg bg-accent-cyan text-white shadow-sm">
              <CalendarClock className="size-4" />
            </span>
            <div>
              <DialogTitle className="text-[15px]">
                {mode === 'create' ? 'Add closure' : 'Edit closure'}
              </DialogTitle>
              <p className="text-[11.5px] text-fg-subtle">
                Dates span from the start through the end, inclusive.
              </p>
            </div>
          </div>
        </DialogHeader>

        <form
          onSubmit={handleSubmit((v) => mutation.mutate(v))}
          className="max-h-[calc(100vh-220px)] overflow-y-auto px-5 py-4 space-y-4"
        >
          <Field label="Title" error={errors.title?.message} required>
            <Input placeholder="e.g. Annual maintenance, Eid holidays" {...register('title')} />
          </Field>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Start date" error={errors.start_date?.message} required>
              <IconInput icon={Calendar} type="date" {...register('start_date')} />
            </Field>
            <Field label="End date" error={errors.end_date?.message} required>
              <IconInput icon={Calendar} type="date" {...register('end_date')} />
            </Field>
          </div>

          <Field
            label="Locations"
            error={(errors.location_ids as { message?: string } | undefined)?.message}
            required
          >
            {loadingLookup ? (
              <Skeleton className="h-20 w-full" />
            ) : (
              <Controller
                control={control}
                name="location_ids"
                render={({ field }) => (
                  <LocationMultiSelect
                    options={locations}
                    value={field.value}
                    onChange={field.onChange}
                  />
                )}
              />
            )}
          </Field>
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
            onClick={handleSubmit((v) => mutation.mutate(v))}
            disabled={mutation.isPending || loadingLookup}
          >
            {mutation.isPending && <Loader2 className="size-4 animate-spin" />}
            {mode === 'create' ? 'Create' : 'Save changes'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ──────────────────────────────────────────────────────────────────────────────

function LocationMultiSelect({
  options,
  value,
  onChange,
}: {
  options: LocationOption[];
  value: number[];
  onChange: (next: number[]) => void;
}) {
  const [search, setSearch] = useState('');
  const selected = new Set(value);
  const filtered = search
    ? options.filter((o) => o.name.toLowerCase().includes(search.toLowerCase()))
    : options;

  const toggle = (id: number) => {
    if (selected.has(id)) {
      onChange(value.filter((x) => x !== id));
    } else {
      onChange([...value, id]);
    }
  };

  const selectAll = () => onChange(options.map((o) => o.id));
  const clearAll = () => onChange([]);

  return (
    <div className="rounded-lg bg-elevated ring-1 ring-inset ring-hairline">
      <div className="flex items-center gap-2 border-b border-hairline px-2.5 py-1.5">
        <Search className="size-3.5 text-fg-subtle" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search locations…"
          className="w-full bg-transparent text-[12.5px] text-fg placeholder:text-fg-subtle focus:outline-none"
        />
        <button
          type="button"
          onClick={value.length === options.length ? clearAll : selectAll}
          className="text-[11px] font-medium text-accent-cyan hover:underline"
        >
          {value.length === options.length ? 'Clear' : 'Select all'}
        </button>
      </div>
      <div className="max-h-56 overflow-y-auto p-1.5">
        {filtered.length === 0 && (
          <div className="px-2 py-3 text-center text-[12px] text-fg-subtle">
            No locations match.
          </div>
        )}
        {filtered.map((opt) => {
          const checked = selected.has(opt.id);
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => toggle(opt.id)}
              className={cn(
                'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] transition-colors',
                checked ? 'bg-accent-cyan/10 text-fg' : 'text-fg-muted hover:bg-surface',
              )}
            >
              <span
                className={cn(
                  'flex size-4 shrink-0 items-center justify-center rounded border',
                  checked
                    ? 'border-accent-cyan bg-accent-cyan text-white'
                    : 'border-hairline bg-elevated',
                )}
              >
                {checked && <Check className="size-3" />}
              </span>
              <MapPin className="size-3 text-fg-subtle" />
              <span className="truncate">{opt.name}</span>
            </button>
          );
        })}
      </div>
      {value.length > 0 && (
        <div className="border-t border-hairline bg-surface/40 px-3 py-1.5 text-[11px] text-fg-subtle">
          {value.length} selected
        </div>
      )}
    </div>
  );
}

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

function toDateInput(s: string | null | undefined): string {
  if (!s) return '';
  // Backend may emit pre-formatted "Mon Jan 1, 2026" or ISO; normalise to YYYY-MM-DD.
  const d = new Date(s);
  if (isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

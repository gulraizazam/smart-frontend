import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Layers, Loader2, Search } from 'lucide-react';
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
import { cn } from '@/lib/cn';

/**
 * Bulk-create service bundles. Mirrors legacy `bulk-create.blade.php`:
 * pick many services + a single sessions/discount pair, server creates
 * one `ServiceBundle` row per selected service.
 *
 * Endpoint: `POST /api/service-bundles/bulk`
 * Payload: `{ service_ids: number[], sessions: int 1–999, discount_percentage: number 0–100 }`
 */

type CatalogService = {
  id: number;
  name: string;
  price: number | string;
  parent_id: number | null;
  parent?: { id: number; name: string } | null;
};

type DatatableResp = {
  filter_values?: { services?: CatalogService[] };
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function BundleBulkCreateDialog({ open, onOpenChange }: Props) {
  const qc = useQueryClient();

  const formData = useQuery({
    queryKey: ['service-bundles', 'form-data', 'bulk'],
    enabled: open,
    staleTime: 60_000,
    queryFn: async () => {
      const dt = await api.post<DatatableResp>(
        '/api/service-bundles/datatable',
        { pagination: { page: 1, perpage: 1 } },
        { raw: true },
      );
      return dt.filter_values?.services ?? [];
    },
  });

  const services = formData.data ?? [];

  const [search, setSearch] = useState('');
  const [sessions, setSessions] = useState<string>('1');
  const [discount, setDiscount] = useState<string>('0');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSearch('');
    setSessions('1');
    setDiscount('0');
    setSelected(new Set());
    setCollapsed(new Set());
    setError(null);
  }, [open]);

  const grouped = useMemo(() => {
    const q = search.trim().toLowerCase();
    const m = new Map<string, CatalogService[]>();
    for (const s of services) {
      if (q && !s.name.toLowerCase().includes(q)) continue;
      const cat = s.parent?.name ?? 'Uncategorised';
      if (!m.has(cat)) m.set(cat, []);
      m.get(cat)!.push(s);
    }
    return Array.from(m.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [services, search]);

  // Default-collapse every category once services arrive — long lists
  // stacked vertically (e.g. 22 body-contouring + 12 chemical-peel) make
  // it painful to find a category. Browse via the headers, expand on demand.
  const allCategoryNames = useMemo(() => {
    const set = new Set<string>();
    for (const s of services) set.add(s.parent?.name ?? 'Uncategorised');
    return set;
  }, [services]);

  useEffect(() => {
    if (!open || allCategoryNames.size === 0) return;
    setCollapsed(new Set(allCategoryNames));
  }, [open, allCategoryNames]);

  // While searching, force-expand every group so matches are visible.
  const isSearching = search.trim().length > 0;
  const effectiveCollapsed = isSearching ? new Set<string>() : collapsed;

  const allFilteredIds = useMemo(
    () => new Set(grouped.flatMap(([, items]) => items.map((s) => s.id))),
    [grouped],
  );

  const allSelected = allFilteredIds.size > 0
    && Array.from(allFilteredIds).every((id) => selected.has(id));

  const toggleService = (id: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleCategory = (items: CatalogService[]) => {
    const ids = items.map((s) => s.id);
    const allOn = ids.every((id) => selected.has(id));
    setSelected((prev) => {
      const next = new Set(prev);
      if (allOn) ids.forEach((id) => next.delete(id));
      else ids.forEach((id) => next.add(id));
      return next;
    });
  };

  const toggleAll = () => {
    setSelected((prev) => {
      if (allSelected) {
        const next = new Set(prev);
        allFilteredIds.forEach((id) => next.delete(id));
        return next;
      }
      const next = new Set(prev);
      allFilteredIds.forEach((id) => next.add(id));
      return next;
    });
  };

  const toggleCollapsed = (cat: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  };

  const allCollapsed = collapsed.size > 0
    && Array.from(allCategoryNames).every((c) => collapsed.has(c));
  const toggleAllCollapsed = () =>
    setCollapsed(allCollapsed ? new Set() : new Set(allCategoryNames));

  const sessionsNum = Number(sessions || 0);
  const discountNum = Number(discount || 0);

  const totals = useMemo(() => {
    let regular = 0;
    let bundle = 0;
    for (const s of services) {
      if (!selected.has(s.id)) continue;
      const unit = Number(s.price);
      const reg = unit * sessionsNum;
      const bun = Math.round(reg * (1 - discountNum / 100) * 100) / 100;
      regular += reg;
      bundle += bun;
    }
    return { regular, bundle, save: Math.max(0, regular - bundle) };
  }, [services, selected, sessionsNum, discountNum]);

  const mutation = useMutation({
    mutationFn: () =>
      api.post('/api/service-bundles/bulk', {
        service_ids: Array.from(selected),
        sessions: sessionsNum,
        discount_percentage: discountNum,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['service-bundles', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['service-bundles', 'form-data'] });
      onOpenChange(false);
    },
    onError: (err) => {
      setError(err instanceof ApiError ? err.message : (err as Error).message);
    },
  });

  const onSubmit = () => {
    setError(null);
    if (selected.size === 0) {
      setError('Pick at least one service.');
      return;
    }
    if (!sessionsNum || sessionsNum < 1 || sessionsNum > 999) {
      setError('Sessions must be between 1 and 999.');
      return;
    }
    if (Number.isNaN(discountNum) || discountNum < 0 || discountNum > 100) {
      setError('Discount must be between 0 and 100.');
      return;
    }
    mutation.mutate();
  };

  const fmt = (n: number) =>
    n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const loading = formData.isLoading;
  const hasSelection = selected.size > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden p-0"
        aria-describedby={undefined}
      >
        <DialogHero
          icon={Layers}
          title="Bulk create bundles"
          description="One bundle per selected service, all with the same sessions and discount."
        />

        {/* Config strip — Sessions + Discount, always visible */}
        <div className="flex items-center gap-3 border-b border-hairline bg-surface/40 px-5 py-3">
          <div className="flex items-center gap-2">
            <Label htmlFor="sb-bulk-sessions" className="text-[12px] font-medium text-fg-muted">
              Sessions
            </Label>
            <Input
              id="sb-bulk-sessions"
              type="number"
              inputMode="numeric"
              min={1}
              max={999}
              step={1}
              value={sessions}
              onChange={(e) => setSessions(e.target.value)}
              className="no-spinner h-8 w-20 nums-tabular"
            />
          </div>
          <div className="flex items-center gap-2">
            <Label htmlFor="sb-bulk-discount" className="text-[12px] font-medium text-fg-muted">
              Discount
            </Label>
            <div className="relative">
              <Input
                id="sb-bulk-discount"
                type="number"
                inputMode="decimal"
                min={0}
                max={100}
                step={0.5}
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
                className="no-spinner h-8 w-24 nums-tabular pr-7"
              />
              <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[12px] text-fg-subtle">
                %
              </span>
            </div>
          </div>
          <div className="ml-auto text-[11.5px] text-fg-subtle">
            Applied to every selected service
          </div>
        </div>

        {/* Search + select/expand toggles */}
        <div className="flex items-center gap-3 border-b border-hairline px-5 py-2.5">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
            <Input
              placeholder="Filter services by name…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 pl-8"
              disabled={loading}
            />
          </div>
          <button
            type="button"
            onClick={toggleAllCollapsed}
            disabled={loading || allCategoryNames.size === 0 || isSearching}
            className="text-[12px] font-medium text-fg-muted hover:text-fg disabled:opacity-50"
            title={isSearching ? 'Disabled while searching' : undefined}
          >
            {allCollapsed ? 'Expand all' : 'Collapse all'}
          </button>
          <span className="h-4 w-px bg-hairline" aria-hidden />
          <button
            type="button"
            onClick={toggleAll}
            disabled={loading || allFilteredIds.size === 0}
            className="text-[12px] font-medium text-accent-cyan-hover hover:underline disabled:opacity-50"
          >
            {allSelected ? 'Clear all' : 'Select all'}
          </button>
        </div>

        {/* Service list — fills remaining height, scrolls */}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {loading && (
            <div className="px-5 py-10 text-center text-[13px] text-fg-muted">
              Loading services…
            </div>
          )}
          {!loading && grouped.length === 0 && (
            <div className="px-5 py-10 text-center text-[13px] text-fg-muted">
              {search ? 'No services match your search.' : 'No services available.'}
            </div>
          )}
          {!loading && grouped.map(([cat, items]) => {
            const allOn = items.every((s) => selected.has(s.id));
            const someOn = !allOn && items.some((s) => selected.has(s.id));
            const isCollapsed = effectiveCollapsed.has(cat);
            const selCount = items.filter((s) => selected.has(s.id)).length;
            return (
              <div key={cat} className="border-b border-hairline/70 last:border-b-0">
                <button
                  type="button"
                  onClick={() => toggleCollapsed(cat)}
                  className="sticky top-0 z-10 flex w-full items-center gap-2.5 border-b border-hairline/70 bg-elevated px-5 py-2 text-left hover:bg-surface"
                >
                  <ChevronDown
                    className={cn(
                      'size-3.5 shrink-0 text-fg-subtle transition-transform',
                      isCollapsed && '-rotate-90',
                    )}
                  />
                  <input
                    type="checkbox"
                    aria-label={`Select all in ${cat}`}
                    checked={allOn}
                    ref={(el) => {
                      if (el) el.indeterminate = someOn;
                    }}
                    onChange={() => toggleCategory(items)}
                    onClick={(e) => e.stopPropagation()}
                    className="size-4 cursor-pointer"
                  />
                  <span className="text-[12px] font-semibold uppercase tracking-wider text-fg">
                    {cat}
                  </span>
                  <span className="text-[11.5px] text-fg-subtle">
                    {selCount > 0 ? `${selCount} of ${items.length}` : `${items.length}`}
                  </span>
                </button>
                {!isCollapsed && (
                  <ul>
                    {items.map((s) => {
                      const checked = selected.has(s.id);
                      return (
                        <li key={s.id}>
                          <label
                            className={cn(
                              'flex cursor-pointer items-center gap-3 px-5 py-2 text-[13px] hover:bg-surface/40',
                              checked && 'bg-accent-cyan/5',
                            )}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleService(s.id)}
                              className="size-4 cursor-pointer"
                            />
                            <span className="min-w-0 flex-1 truncate text-fg">{s.name}</span>
                            <span className="nums-tabular text-[12.5px] text-fg-subtle">
                              {fmt(Number(s.price))}
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </div>

        {error && (
          <div
            role="alert"
            className="border-t border-danger/20 bg-danger-soft px-5 py-2 text-[12.5px] text-danger"
          >
            {error}
          </div>
        )}

        {/* Summary + actions — sticky bottom bar */}
        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3 sm:items-center sm:justify-between">
          <div className="flex items-baseline gap-3 text-[12.5px]">
            <span className="font-medium text-fg">
              {selected.size} selected
            </span>
            {hasSelection && (
              <>
                <span className="text-fg-subtle">·</span>
                <span className="text-fg-muted">
                  Bundle total{' '}
                  <span className="nums-tabular font-medium text-fg">{fmt(totals.bundle)}</span>
                </span>
                {totals.save > 0 && (
                  <>
                    <span className="text-fg-subtle">·</span>
                    <span className="text-success">
                      Save <span className="nums-tabular">{fmt(totals.save)}</span>
                    </span>
                  </>
                )}
              </>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={onSubmit}
              disabled={mutation.isPending || loading || selected.size === 0}
            >
              {mutation.isPending && <Loader2 className="size-4 animate-spin" />}
              Create {selected.size > 0 ? `${selected.size} ` : ''}
              {selected.size === 1 ? 'bundle' : 'bundles'}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

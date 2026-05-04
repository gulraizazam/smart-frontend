import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ArrowUpDown, GripVertical, Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHero,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';

/**
 * Reorder bundle CATEGORIES (parent services), not individual bundles.
 *
 * The legacy admin's `service-bundles/sort.blade.php` + `service-bundles-sort.js`
 * reorder is category-level only — backend `ServiceBundleService::saveCategorySortOrder`
 * writes `services.sort_no` on parent rows. The order then drives the
 * grouping seen on the index page (categories interleaved as headers).
 *
 * Endpoints:
 *   GET  /api/service-bundles/sort/get   → { id, name, count, bundles: string[] }[]
 *   POST /api/service-bundles/sort/save  ← { category_ids: number[] }  (parent-service ids in display order)
 *
 * The `bundles` field on each category is a labelled preview (e.g.
 * `["6x Hydrafacial", "12x Hydrafacial Platinum"]`) the legacy modal
 * uses to remind the operator what's inside each category before they
 * drag it. We surface a count + first-3 names for the same affordance.
 */

type CategorySortItem = {
  id: number;
  name: string;
  count: number;
  bundles: string[];
};

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function BundleSortDialog({ open, onOpenChange }: Props) {
  const qc = useQueryClient();
  const [items, setItems] = useState<CategorySortItem[]>([]);
  const [dirty, setDirty] = useState(false);

  const tree = useQuery({
    queryKey: ['service-bundles', 'sort-list'],
    queryFn: () => api.get<CategorySortItem[]>('/api/service-bundles/sort/get'),
    enabled: open,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    if (tree.data) {
      setItems(tree.data);
      setDirty(false);
    }
  }, [tree.data]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const save = useMutation({
    mutationFn: () =>
      api.post('/api/service-bundles/sort/save', {
        // Backend reads `category_ids` (parent service ids), NOT `item_ids`
        // — see `Api\ServiceBundlesController::sortOrderSave:255`.
        category_ids: items.map((i) => i.id),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['service-bundles', 'datatable'] });
      qc.invalidateQueries({ queryKey: ['service-bundles', 'sort-list'] });
      onOpenChange(false);
    },
  });

  const handleDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    setItems((list) => {
      const oldIndex = list.findIndex((p) => p.id === Number(active.id));
      const newIndex = list.findIndex((p) => p.id === Number(over.id));
      if (oldIndex < 0 || newIndex < 0) return list;
      return arrayMove(list, oldIndex, newIndex);
    });
    setDirty(true);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl p-0 overflow-hidden">
        <DialogHero
          icon={ArrowUpDown}
          title="Reorder categories"
          description="Drag to reorder bundle categories. The order drives every screen that groups bundles by category."
        />

        <div className="px-5 py-4 space-y-3">
          <div className="max-h-[60vh] overflow-y-auto rounded-lg ring-1 ring-inset ring-hairline">
            {tree.isLoading && (
              <div className="space-y-2 p-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <Skeleton key={i} className="h-9 w-full" />
                ))}
              </div>
            )}
            {!tree.isLoading && items.length === 0 && (
              <div className="p-6 text-center text-[13px] text-fg-muted">No categories to sort.</div>
            )}
            {!tree.isLoading && items.length > 0 && (
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                <SortableContext items={items.map((c) => c.id)} strategy={verticalListSortingStrategy}>
                  <ul className="divide-y divide-hairline/60">
                    {items.map((c) => (
                      <CategoryRow key={c.id} category={c} />
                    ))}
                  </ul>
                </SortableContext>
              </DndContext>
            )}
          </div>

          {save.error && (
            <div role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger ring-1 ring-inset ring-danger/20">
              Couldn’t save order: {(save.error as Error).message}
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-hairline bg-surface/30 px-5 py-3">
          <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!dirty || save.isPending}
            onClick={() => save.mutate()}
          >
            {save.isPending && <Loader2 className="size-3.5 animate-spin" />}
            Save order
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CategoryRow({ category }: { category: CategorySortItem }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: category.id,
  });
  const style = { transform: CSS.Transform.toString(transform), transition };

  // Show up to 3 bundle names as a peek, "+ N more" otherwise.
  const peek = category.bundles.slice(0, 3).join(' · ');
  const more = category.bundles.length > 3 ? ` +${category.bundles.length - 3} more` : '';

  return (
    <li ref={setNodeRef} style={style} className={cn('bg-elevated', isDragging && 'opacity-60')}>
      <div className="flex items-center gap-2 px-2 py-2">
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Reorder ${category.name}`}
          className="inline-flex size-7 cursor-grab items-center justify-center rounded-md text-fg-subtle hover:bg-surface hover:text-fg active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue"
        >
          <GripVertical className="size-3.5" />
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-[13px] font-medium text-fg">{category.name}</span>
            <span className="shrink-0 text-[11px] text-fg-subtle">
              · {category.count} {category.count === 1 ? 'bundle' : 'bundles'}
            </span>
          </div>
          {peek && (
            <div className="mt-0.5 truncate text-[11.5px] text-fg-subtle">
              {peek}
              {more}
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

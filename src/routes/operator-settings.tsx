import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  Globe,
  Loader2,
  Pencil,
  Search,
  Settings2,
  User,
  X,
} from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { usePermissions } from '@/lib/permissions';
import { toast } from '@/lib/toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { OperatorEditDialog } from '@/components/operator-settings/operator-edit-dialog';
import type {
  OperatorIndexResponse,
  OperatorSetting,
} from '@/components/operator-settings/types';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

type DialogState = { kind: 'none' } | { kind: 'edit'; id: number };

export default function OperatorSettingsPage() {
  const qc = useQueryClient();
  const { has } = usePermissions();
  const canManage = has('user_operator_settings_manage');

  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });

  useEffect(() => {
    const t = setTimeout(() => {
      if (searchInput !== search) {
        setSearch(searchInput.trim());
        setPage(1);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput, search]);

  const query = useQuery({
    queryKey: ['operator-settings', 'index', page, perPage, search],
    placeholderData: keepPreviousData,
    enabled: canManage,
    queryFn: () => {
      const qs = new URLSearchParams();
      qs.set('page', String(page));
      qs.set('per_page', String(perPage));
      if (search) qs.set('search', search);
      return api.get<OperatorIndexResponse>(`/api/operator-settings?${qs.toString()}`);
    },
  });

  const rows = query.data?.items ?? [];
  const meta = query.data?.meta;
  const total = meta?.total ?? 0;
  const totalPages = meta?.last_page ?? 1;

  const toggleTestMode = useMutation({
    mutationFn: ({ id, next }: { id: number; next: 0 | 1 }) =>
      api.patch(`/api/operator-settings/${id}/test-mode`, { test_mode: next }),
    onSuccess: () => {
      toast.success('Test mode updated.');
      qc.invalidateQueries({ queryKey: ['operator-settings'] });
    },
    onError: (err) => toast.error((err as ApiError).message || 'Could not update test mode'),
  });

  if (!canManage) {
    return (
      <div className="mx-auto max-w-[800px] px-4 py-10 text-center">
        <Card className="px-6 py-10">
          <h1 className="text-lg font-semibold text-fg">Operator Settings</h1>
          <p className="mt-2 text-[13px] text-fg-muted">
            You don't have permission to manage operator settings.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 px-4 py-4 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Operator Settings</h1>
          <p className="mt-0.5 text-[12.5px] text-fg-muted">
            Configure third-party SMS / marketing operator credentials for this account.
          </p>
        </div>
        {total > 0 && (
          <span className="ml-2 text-[13px] text-fg-subtle nums-tabular">
            <span className="font-medium text-fg-muted">{total.toLocaleString()}</span> configured
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <div className="relative min-w-[260px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by operator name…"
            aria-label="Search operators"
            className="h-8 w-full rounded-lg bg-elevated pl-9 pr-8 text-[12.5px] text-fg shadow-xs ring-1 ring-inset ring-hairline placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
          />
          {searchInput && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setSearchInput('');
                setSearch('');
              }}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex size-5 items-center justify-center rounded text-fg-subtle hover:bg-surface hover:text-fg"
            >
              <X className="size-3" />
            </button>
          )}
        </div>
      </div>

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="border-b border-hairline">
              <TableHead className="w-[28%] pl-4">Operator</TableHead>
              <TableHead className="w-[30%]">URL</TableHead>
              <TableHead className="w-[18%]">Username</TableHead>
              <TableHead className="w-[14%]">Mode</TableHead>
              <TableHead className="w-[90px] pr-3 text-end" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {query.isLoading &&
              Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={`sk-${i}`}>
                  <TableCell className="py-2.5 pl-4"><Skeleton className="h-4 w-40" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-56" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-4 w-28" /></TableCell>
                  <TableCell className="py-2.5"><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}
            {!query.isLoading &&
              rows.map((r) => (
                <OperatorRow
                  key={r.id}
                  r={r}
                  onEdit={() => setDialog({ kind: 'edit', id: r.id })}
                  onToggleTest={() =>
                    toggleTestMode.mutate({ id: r.id, next: r.test_mode === 1 ? 0 : 1 })
                  }
                  togglePending={toggleTestMode.isPending && toggleTestMode.variables?.id === r.id}
                />
              ))}
          </TableBody>
        </Table>

        {!query.isLoading && rows.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex size-12 items-center justify-center rounded-full bg-surface text-fg-subtle">
              <Settings2 className="size-5" />
            </div>
            <h3 className="mt-4 text-[14px] font-medium text-fg">
              {search ? 'No operators match your search' : 'No operators configured yet'}
            </h3>
          </div>
        )}

        {query.error && (
          <div className="border-t border-hairline bg-danger-soft px-4 py-3 text-[12.5px] text-danger">
            Couldn't load operators: {(query.error as Error).message}
          </div>
        )}

        {!!meta && rows.length > 0 && (
          <div className="flex flex-col items-center justify-between gap-3 border-t border-hairline px-4 py-3 sm:flex-row">
            <div className="flex items-center gap-2 text-[12.5px] text-fg-muted">
              <span>Rows per page</span>
              <Select
                value={String(perPage)}
                onChange={(e) => {
                  setPerPage(Number(e.target.value));
                  setPage(1);
                }}
                className="h-8 w-20"
              >
                {PAGE_SIZE_OPTIONS.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </Select>
              <span className="ml-2">
                {(page - 1) * perPage + 1}–{Math.min(page * perPage, total)} of {total.toLocaleString()}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <Button variant="secondary" size="sm" disabled={page <= 1 || query.isFetching} onClick={() => setPage(page - 1)}>
                <ChevronLeft className="size-3.5" /> Prev
              </Button>
              <div className="px-2 text-[12.5px] text-fg-muted">
                Page <span className="font-medium text-fg">{page}</span> of {totalPages}
              </div>
              <Button variant="secondary" size="sm" disabled={page >= totalPages || query.isFetching} onClick={() => setPage(page + 1)}>
                Next <ChevronRight className="size-3.5" />
              </Button>
            </div>
          </div>
        )}
      </Card>

      {dialog.kind === 'edit' && (
        <OperatorEditDialog
          operatorId={dialog.id}
          open
          onOpenChange={(o) => !o && setDialog({ kind: 'none' })}
        />
      )}
    </div>
  );
}

function OperatorRow({
  r,
  onEdit,
  onToggleTest,
  togglePending,
}: {
  r: OperatorSetting;
  onEdit: () => void;
  onToggleTest: () => void;
  togglePending: boolean;
}) {
  const isTest = r.test_mode === 1;
  return (
    <TableRow className="group">
      <TableCell className="py-2.5 pl-4">
        <div className="flex items-center gap-2">
          <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent-cyan/10 text-accent-cyan">
            <Settings2 className="size-3.5" />
          </div>
          <div className="min-w-0">
            <button
              type="button"
              onClick={onEdit}
              className="block max-w-full truncate text-start text-[13px] font-medium text-fg transition-colors hover:text-accent-cyan focus-visible:outline-none focus-visible:underline"
            >
              {r.operator_name ?? `Operator #${r.id}`}
            </button>
            {r.mask && (
              <div className="truncate text-[11px] text-fg-subtle">Mask: {r.mask}</div>
            )}
          </div>
        </div>
      </TableCell>
      <TableCell className="py-2.5 text-[12.5px] text-fg-muted">
        {r.url ? (
          <span className="inline-flex items-center gap-1">
            <Globe className="size-3 text-fg-subtle" />
            <span className="truncate">{r.url}</span>
          </span>
        ) : (
          <span className="text-fg-subtle">—</span>
        )}
      </TableCell>
      <TableCell className="py-2.5 text-[12.5px] text-fg-muted">
        {r.username ? (
          <span className="inline-flex items-center gap-1">
            <User className="size-3 text-fg-subtle" />
            {r.username}
          </span>
        ) : (
          <span className="text-fg-subtle">—</span>
        )}
      </TableCell>
      <TableCell className="py-2.5">
        <button
          type="button"
          onClick={onToggleTest}
          disabled={togglePending}
          className={cn(
            'inline-flex items-center gap-1 rounded-full outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-accent-cyan/50 disabled:opacity-60',
          )}
          title={isTest ? 'Click to switch to Live' : 'Click to switch to Test mode'}
        >
          <Badge variant={isTest ? 'warning' : 'success'} dot>
            {isTest ? 'Test mode' : 'Live'}
          </Badge>
          {togglePending && <Loader2 className="size-3 animate-spin text-fg-subtle" />}
        </button>
      </TableCell>
      <TableCell className="py-2.5 pr-3 text-end">
        <button
          type="button"
          aria-label="Edit"
          title="Edit"
          onClick={onEdit}
          className="inline-flex size-7 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan/50"
        >
          <Pencil className="size-3.5" />
        </button>
      </TableCell>
    </TableRow>
  );
}

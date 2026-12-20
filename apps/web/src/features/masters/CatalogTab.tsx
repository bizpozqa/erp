/** One master-data tab (Products, Services or Packages): search, filters, checkboxes, bulk delete, Excel. */
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Plus, Star, Trash2, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  Button, Card, DataTable, Dropdown, EmptyState, FilterSelect, Pagination, SelectionBar, StatusBadge, Toolbar, toast, useConfirm,
} from '../../components/ui';
import { api, type Page } from '../../lib/api';
import { useAuth, useTenantMe } from '../../lib/auth';
import { exportRows } from '../../lib/excel';
import { fmtMoney } from '../../lib/format';
import { useListState } from '../../lib/hooks';
import { BulkImportModal } from './BulkImportModal';
import { CatalogFormModal } from './CatalogFormModal';
import type { CatalogConfig, CatalogRow } from './catalogConfig';

interface BulkSummary { succeeded: number; failed: number; results: { index: number; ok: boolean; error?: string }[] }

export function CatalogTab({ config }: { config: CatalogConfig }) {
  const { can } = useAuth();
  const me = useTenantMe();
  const currency = me.tenant.currency;
  const branchName = me.branches.find((b) => b.id === me.activeBranchId)?.name ?? null;
  const qc = useQueryClient();
  const list = useListState();
  const confirm = useConfirm();
  const [editing, setEditing] = useState<CatalogRow | null | undefined>(undefined);
  const [importing, setImporting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [exporting, setExporting] = useState(false);
  const key = config.kind;

  useEffect(() => setSelected(new Set()), [key]);

  const q = useQuery({
    queryKey: ['catalog', key, me.activeBranchId, list.page, list.debouncedSearch, list.filters],
    queryFn: () => api.get<Page<CatalogRow>>(config.endpoint, { page: list.page, pageSize: 20, search: list.debouncedSearch, ...list.filters }),
    placeholderData: keepPreviousData,
  });
  const cats = useQuery({
    queryKey: ['categories', 'for', key],
    queryFn: () => api.get<Page<{ id: string; name: string; status: string }>>('/api/categories', { for: key, pageSize: 100 }),
  });
  const reload = () => Promise.all([qc.invalidateQueries({ queryKey: ['catalog'] }), qc.invalidateQueries({ queryKey: ['categories'] })]);

  const canDelete = can(config.perms.delete);
  const deleteMany = (ids: string[], label: string) =>
    confirm.ask({
      title: `Delete ${label}?`,
      message: `${label.charAt(0).toUpperCase() + label.slice(1)} will be removed from the list. The audit log keeps a record.`,
      confirmLabel: 'Delete',
      danger: true,
      action: async () => {
        try {
          const r = await api.post<BulkSummary>(`${config.endpoint}/bulk-delete`, { ids });
          if (r.failed) {
            const first = r.results.find((x) => !x.ok)?.error;
            toast.error(`${r.succeeded} deleted, ${r.failed} not deleted${first ? `: ${first}` : ''}`);
          } else toast.success(`${r.succeeded} deleted`);
          setSelected((s) => {
            const n = new Set(s);
            r.results.forEach((x) => x.ok && n.delete(ids[x.index]));
            return n;
          });
        } catch (e) {
          toast.error(e instanceof Error ? e.message : 'Delete failed.');
        }
        await reload();
      },
    });

  const doExport = async () => {
    setExporting(true);
    try {
      const all: CatalogRow[] = [];
      for (let page = 1; page < 1000; page++) {
        const p = await api.get<Page<CatalogRow>>(config.endpoint, { page, pageSize: 100, search: list.debouncedSearch, ...list.filters });
        all.push(...p.items);
        if (all.length >= p.total || !p.items.length) break;
      }
      const rows = all.map((r) => ({
        ...r,
        price: Number(r.price),
        cost: r.cost === null ? null : Number(r.cost),
        taxRate: Number(r.taxRate),
        components: r.componentsText ?? '',
        status: r.status === 'active' ? 'Active' : 'Inactive',
        commissionType: r.commissionType === 'percent' ? 'Percent' : r.commissionType === 'amount' ? 'Value' : null,
        commissionValue: r.commissionValue === null ? null : Number(r.commissionValue),
        openPrice: r.openPrice ? 'Yes' : 'No',
        favorite: r.favorite ? 'Yes' : 'No',
      }));
      await exportRows(config.sheet, rows, `${config.title.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch {
      toast.error('Export failed.');
    } finally {
      setExporting(false);
    }
  };

  const extra = config.kind === 'product'
    ? { header: 'Unit', cell: (r: CatalogRow) => r.unit ?? '—' }
    : config.kind === 'service'
      ? { header: 'Duration', cell: (r: CatalogRow) => (r.durationMinutes ? `${r.durationMinutes} min` : '—') }
      : { header: 'Includes', cell: (r: CatalogRow) => <span className="text-slate-600">{r.components?.map((c) => `${c.code} × ${Number(c.quantity)}`).join(', ') || '—'}</span> };

  return (
    <>
      <div className="mb-3 flex flex-wrap justify-end gap-2">
        {can(config.perms.export) && <Button variant="secondary" icon={<Download className="h-4 w-4" />} loading={exporting} onClick={doExport}>Export</Button>}
        {can(config.perms.create) && <Button variant="secondary" icon={<Upload className="h-4 w-4" />} onClick={() => setImporting(true)}>Bulk upload (Excel)</Button>}
        {can(config.perms.create) && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing(null)}>{`New ${config.singular}`}</Button>}
      </div>
      <Card padded={false}>
        <Toolbar search={list.search} onSearch={list.setSearch} placeholder={config.searchHint}>
          {!!cats.data?.items.length && (
            <FilterSelect label="Category" value={list.filters.categoryId ?? ''} onChange={(v) => list.setFilter('categoryId', v)} options={cats.data.items.map((c) => ({ value: c.id, label: c.name }))} />
          )}
          <FilterSelect label="Status" value={list.filters.status ?? ''} onChange={(v) => list.setFilter('status', v)} options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} />
        </Toolbar>
        {canDelete && (
          <SelectionBar count={selected.size} onClear={() => setSelected(new Set())}>
            <Button size="sm" variant="danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => deleteMany([...selected], selected.size === 1 ? `1 ${config.singular}` : `${selected.size} ${config.title.toLowerCase()}`)}>
              Delete selected
            </Button>
          </SelectionBar>
        )}
        <DataTable<CatalogRow>
          rows={q.data?.items}
          loading={q.isLoading}
          error={q.error}
          onRetry={q.refetch}
          rowKey={(r) => r.id}
          selection={canDelete ? { selected, onChange: setSelected } : undefined}
          onRowClick={can(config.perms.edit) ? (r) => setEditing(r) : undefined}
          empty={
            <EmptyState
              title={`No ${config.title.toLowerCase()} found`}
              description={list.debouncedSearch ? 'Try a different search.' : `Add your first ${config.singular}, or upload many at once from Excel.`}
            />
          }
          columns={[
            { key: 'code', header: config.codeLabel, cell: (r) => <span className="font-mono text-xs text-slate-600">{r.code}</span> },
            { key: 'name', header: 'Name', cell: (r) => <div className="max-w-[16rem]"><p className="flex items-center gap-1.5 font-medium text-slate-800">{r.favorite && <Star className="h-4 w-4 shrink-0 fill-amber-400 text-amber-400" aria-label="Favorite" />}<span className="truncate">{r.name}</span></p>{r.barcode && <p className="truncate text-xs text-slate-500">{r.barcode}</p>}</div> },
            { key: 'category', header: 'Category', hideOnMobile: true, cell: (r) => r.category ?? <span className="text-slate-400">—</span> },
            { key: 'extra', header: extra.header, hideOnMobile: true, cell: extra.cell },
            ...(config.kind === 'service' ? [{
              key: 'commission', header: 'Commission', hideOnMobile: true, className: 'whitespace-nowrap',
              cell: (r: CatalogRow) => (r.commissionType === 'percent' ? `${Number(r.commissionValue)}%` : r.commissionType === 'amount' ? fmtMoney(r.commissionValue ?? 0, currency) : '—'),
            }] : []),
            { key: 'price', header: 'Price', className: 'text-right whitespace-nowrap', cell: (r) => fmtMoney(r.price, currency) },
            ...(config.kind === 'product'
              ? [{
                  key: 'stock', header: branchName ? `Stock (${branchName})` : 'Stock', className: 'text-right whitespace-nowrap',
                  cell: (r: CatalogRow) => r.stock === null || r.stock === undefined
                    ? <span className="text-slate-400">—</span>
                    : <span className={r.stock <= 0 ? 'font-semibold text-red-700' : r.stock <= 5 ? 'font-semibold text-amber-700' : 'text-slate-800'}>{r.stock}</span>,
                }]
              : []),
            { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
            {
              key: 'actions', header: '', className: 'text-right', cell: (r) => (
                <Dropdown items={[
                  { label: 'Edit', onClick: () => setEditing(r), hidden: !can(config.perms.edit) },
                  { label: 'Delete', danger: true, hidden: !canDelete, onClick: () => deleteMany([r.id], `${config.singular} ${r.code}`) },
                ]} />
              ),
            },
          ]}
        />
        {q.data && <Pagination page={list.page} pageSize={q.data.pageSize} total={q.data.total} onPage={list.setPage} />}
      </Card>
      <CatalogFormModal open={editing !== undefined} item={editing} config={config} categories={cats.data?.items ?? []} branchName={branchName} currency={currency} onClose={() => setEditing(undefined)} onSaved={reload} />
      <BulkImportModal
        open={importing}
        onClose={() => setImporting(false)}
        onDone={reload}
        config={{
          noun: config.title.toLowerCase(),
          endpoint: `${config.endpoint}/import`,
          columns: config.sheet,
          examples: config.examples,
          templateName: `${config.title.toLowerCase()}-template.xlsx`,
          maxRows: 1000,
          allowUpdate: can(config.perms.edit),
          notes: [
            `Prices are in ${currency}. Status is Active or Inactive (blank = Active).`,
            'Category: the name of a category from the Categories tab (add new ones there first).',
            ...(config.kind === 'service' ? ['Commission type: Percent (of the value after discount) or Value (fixed per service). Leave Commission empty for none.'] : []),
            ...(config.kind === 'package' ? ['Includes: product or service codes with quantities, e.g. BP01:1; SV01:2. Add those products and services first.'] : []),
          ],
        }}
      />
      {confirm.dialog}
    </>
  );
}

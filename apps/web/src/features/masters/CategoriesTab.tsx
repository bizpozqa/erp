/** Categories tab: the list that products, services and packages pick their category from. */
import { P } from '@biz/shared';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Plus, Trash2, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  Badge, Button, Card, DataTable, Dropdown, EmptyState, Field, FilterSelect, Input, Modal, Pagination, Select, SelectionBar, StatusBadge,
  Textarea, Toolbar, toast, useConfirm,
} from '../../components/ui';
import { api, type Page } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { exportRows, type SheetColumn } from '../../lib/excel';
import { useForm } from '../../lib/form';
import { useListState } from '../../lib/hooks';
import { BulkImportModal } from './BulkImportModal';

interface CategoryRow { id: string; name: string; appliesTo: string; description: string | null; status: string; itemCount: number }

const USED_FOR: Record<string, string> = { all: 'All', product: 'Products', service: 'Services', package: 'Packages' };
const SHEET: SheetColumn[] = [
  { key: 'name', title: 'Category name', required: true, width: 24 },
  { key: 'appliesTo', title: 'Used for', width: 14, hint: 'All, Products, Services or Packages' },
  { key: 'description', title: 'Description', width: 40 },
  { key: 'status', title: 'Status', width: 10 },
];

export function CategoriesTab() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const list = useListState();
  const confirm = useConfirm();
  const [editing, setEditing] = useState<CategoryRow | null | undefined>(undefined);
  const [importing, setImporting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [exporting, setExporting] = useState(false);
  const q = useQuery({
    queryKey: ['categories', list.page, list.debouncedSearch, list.filters],
    queryFn: () => api.get<Page<CategoryRow>>('/api/categories', { page: list.page, pageSize: 20, search: list.debouncedSearch, ...list.filters }),
    placeholderData: keepPreviousData,
  });
  const reload = () => qc.invalidateQueries({ queryKey: ['categories'] });
  const canDelete = can(P.categories.delete);

  const deleteMany = (ids: string[], label: string) =>
    confirm.ask({
      title: `Delete ${label}?`,
      message: 'Categories still used by products, services or packages are not deleted; move those items first.',
      confirmLabel: 'Delete',
      danger: true,
      action: async () => {
        try {
          const r = await api.post<{ succeeded: number; failed: number; results: { index: number; ok: boolean; error?: string }[] }>('/api/categories/bulk-delete', { ids });
          if (r.failed) toast.error(`${r.succeeded} deleted, ${r.failed} not deleted: ${r.results.find((x) => !x.ok)?.error ?? ''}`);
          else toast.success(`${r.succeeded} deleted`);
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
      const all: CategoryRow[] = [];
      for (let page = 1; page < 1000; page++) {
        const p = await api.get<Page<CategoryRow>>('/api/categories', { page, pageSize: 100, search: list.debouncedSearch, ...list.filters });
        all.push(...p.items);
        if (all.length >= p.total || !p.items.length) break;
      }
      await exportRows(SHEET, all.map((c) => ({ ...c, appliesTo: USED_FOR[c.appliesTo], status: c.status === 'active' ? 'Active' : 'Inactive' })), `categories-${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch {
      toast.error('Export failed.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <div className="mb-3 flex flex-wrap justify-end gap-2">
        {can(P.categories.export) && <Button variant="secondary" icon={<Download className="h-4 w-4" />} loading={exporting} onClick={doExport}>Export</Button>}
        {can(P.categories.create) && <Button variant="secondary" icon={<Upload className="h-4 w-4" />} onClick={() => setImporting(true)}>Bulk upload (Excel)</Button>}
        {can(P.categories.create) && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing(null)}>New category</Button>}
      </div>
      <Card padded={false}>
        <Toolbar search={list.search} onSearch={list.setSearch} placeholder="Search category name or description">
          <FilterSelect label="Used for" value={list.filters.appliesTo ?? ''} onChange={(v) => list.setFilter('appliesTo', v)} options={Object.entries(USED_FOR).map(([value, label]) => ({ value, label }))} />
          <FilterSelect label="Status" value={list.filters.status ?? ''} onChange={(v) => list.setFilter('status', v)} options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} />
        </Toolbar>
        {canDelete && (
          <SelectionBar count={selected.size} onClear={() => setSelected(new Set())}>
            <Button size="sm" variant="danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => deleteMany([...selected], selected.size === 1 ? '1 category' : `${selected.size} categories`)}>Delete selected</Button>
          </SelectionBar>
        )}
        <DataTable<CategoryRow>
          rows={q.data?.items}
          loading={q.isLoading}
          error={q.error}
          onRetry={q.refetch}
          rowKey={(r) => r.id}
          selection={canDelete ? { selected, onChange: setSelected } : undefined}
          onRowClick={can(P.categories.edit) ? (r) => setEditing(r) : undefined}
          empty={<EmptyState title="No categories found" description={list.debouncedSearch ? 'Try a different search.' : 'Add categories here, then pick them when you create products, services and packages.'} />}
          columns={[
            { key: 'name', header: 'Category', cell: (r) => <div className="max-w-[18rem]"><p className="truncate font-medium text-slate-800">{r.name}</p>{r.description && <p className="truncate text-xs text-slate-500">{r.description}</p>}</div> },
            { key: 'for', header: 'Used for', cell: (r) => <Badge tone={r.appliesTo === 'all' ? 'slate' : 'blue'}>{USED_FOR[r.appliesTo]}</Badge> },
            { key: 'items', header: 'Items', hideOnMobile: true, cell: (r) => r.itemCount },
            { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
            {
              key: 'actions', header: '', className: 'text-right', cell: (r) => (
                <Dropdown items={[
                  { label: 'Edit', onClick: () => setEditing(r), hidden: !can(P.categories.edit) },
                  { label: 'Delete', danger: true, hidden: !canDelete, onClick: () => deleteMany([r.id], `category ${r.name}`) },
                ]} />
              ),
            },
          ]}
        />
        {q.data && <Pagination page={list.page} pageSize={q.data.pageSize} total={q.data.total} onPage={list.setPage} />}
      </Card>
      <CategoryFormModal open={editing !== undefined} item={editing} onClose={() => setEditing(undefined)} onSaved={reload} />
      <BulkImportModal
        open={importing}
        onClose={() => setImporting(false)}
        onDone={reload}
        config={{
          noun: 'categories',
          endpoint: '/api/categories/import',
          columns: SHEET,
          examples: [
            { name: 'Hardware', appliesTo: 'Products', description: 'POS terminals, printers, scanners', status: 'Active' },
            { name: 'Installation', appliesTo: 'Services', status: 'Active' },
            { name: 'Bundles', appliesTo: 'Packages', status: 'Active' },
            { name: 'General', appliesTo: 'All', status: 'Active' },
          ],
          templateName: 'categories-template.xlsx',
          maxRows: 1000,
          allowUpdate: can(P.categories.edit),
          notes: ['Used for: All, Products, Services or Packages (blank = All).', 'Status is Active or Inactive (blank = Active).'],
        }}
      />
      {confirm.dialog}
    </>
  );
}

const empty = { name: '', appliesTo: 'all', description: '', status: 'active' };

function CategoryFormModal({ open, onClose, onSaved, item }: { open: boolean; onClose: () => void; onSaved: () => void; item?: CategoryRow | null }) {
  const f = useForm(empty);
  useEffect(() => {
    if (!open) return;
    f.setValues(item ? { name: item.name, appliesTo: item.appliesTo, description: item.description ?? '', status: item.status } : empty);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, item]);
  const save = f.submit(async (v) => {
    if (item) await api.put(`/api/categories/${item.id}`, v);
    else await api.post('/api/categories', v);
    onSaved();
    onClose();
  }, item ? 'Category saved' : 'Category created');
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={item ? 'Edit category' : 'New category'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={() => save()} loading={f.submitting}>Save</Button></>}
    >
      <form onSubmit={save} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Category name" required error={f.errors.name} className="sm:col-span-2"><Input {...f.bind('name')} autoFocus /></Field>
        <Field label="Used for" error={f.errors.appliesTo} help="Which lists offer this category">
          <Select {...f.bind('appliesTo')}>
            {Object.entries(USED_FOR).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
        </Field>
        <Field label="Status" error={f.errors.status}>
          <Select {...f.bind('status')}><option value="active">Active</option><option value="inactive">Inactive</option></Select>
        </Field>
        <Field label="Description" error={f.errors.description} className="sm:col-span-2"><Textarea {...f.bind('description')} /></Field>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}

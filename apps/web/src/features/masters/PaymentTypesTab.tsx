/** Payment Types tab: cash, card, Fawran, … that sales can be paid with. */
import { P, PAYMENT_METHOD_LABELS } from '@biz/shared';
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

interface PaymentTypeRow { id: string; name: string; code: string; method: string; requiresReference: boolean; sortOrder: number; description: string | null; status: string }

const METHODS = PAYMENT_METHOD_LABELS as Record<string, string>;
const SHEET: SheetColumn[] = [
  { key: 'name', title: 'Payment type', required: true, width: 20 },
  { key: 'code', title: 'Code', required: true, width: 12 },
  { key: 'method', title: 'Method', width: 16 },
  { key: 'requiresReference', title: 'Needs reference', width: 14 },
  { key: 'sortOrder', title: 'Order', width: 8 },
  { key: 'description', title: 'Description', width: 36 },
  { key: 'status', title: 'Status', width: 10 },
];

export function PaymentTypesTab() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const list = useListState();
  const confirm = useConfirm();
  const [editing, setEditing] = useState<PaymentTypeRow | null | undefined>(undefined);
  const [importing, setImporting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [exporting, setExporting] = useState(false);
  const q = useQuery({
    queryKey: ['payment-types', list.page, list.debouncedSearch, list.filters],
    queryFn: () => api.get<Page<PaymentTypeRow>>('/api/payment-types', { page: list.page, pageSize: 20, search: list.debouncedSearch, ...list.filters }),
    placeholderData: keepPreviousData,
  });
  const reload = () => qc.invalidateQueries({ queryKey: ['payment-types'] });
  const canDelete = can(P.paymentTypes.delete);

  const deleteMany = (ids: string[], label: string) =>
    confirm.ask({
      title: `Delete ${label}?`,
      message: 'They will no longer be offered when taking payments. Past records keep them.',
      confirmLabel: 'Delete',
      danger: true,
      action: async () => {
        try {
          const r = await api.post<{ succeeded: number; failed: number; results: { index: number; ok: boolean; error?: string }[] }>('/api/payment-types/bulk-delete', { ids });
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
      const all: PaymentTypeRow[] = [];
      for (let page = 1; page < 1000; page++) {
        const p = await api.get<Page<PaymentTypeRow>>('/api/payment-types', { page, pageSize: 100, search: list.debouncedSearch, ...list.filters });
        all.push(...p.items);
        if (all.length >= p.total || !p.items.length) break;
      }
      await exportRows(SHEET, all.map((c) => ({ ...c, method: METHODS[c.method], requiresReference: c.requiresReference ? 'Yes' : 'No', status: c.status === 'active' ? 'Active' : 'Inactive' })), `payment-types-${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch {
      toast.error('Export failed.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <div className="mb-3 flex flex-wrap justify-end gap-2">
        {can(P.paymentTypes.export) && <Button variant="secondary" icon={<Download className="h-4 w-4" />} loading={exporting} onClick={doExport}>Export</Button>}
        {can(P.paymentTypes.create) && <Button variant="secondary" icon={<Upload className="h-4 w-4" />} onClick={() => setImporting(true)}>Bulk upload (Excel)</Button>}
        {can(P.paymentTypes.create) && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing(null)}>New payment type</Button>}
      </div>
      <Card padded={false}>
        <Toolbar search={list.search} onSearch={list.setSearch} placeholder="Search name, code or description">
          <FilterSelect label="Method" value={list.filters.method ?? ''} onChange={(v) => list.setFilter('method', v)} options={Object.entries(METHODS).map(([value, label]) => ({ value, label }))} />
          <FilterSelect label="Status" value={list.filters.status ?? ''} onChange={(v) => list.setFilter('status', v)} options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} />
        </Toolbar>
        {canDelete && (
          <SelectionBar count={selected.size} onClear={() => setSelected(new Set())}>
            <Button size="sm" variant="danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => deleteMany([...selected], selected.size === 1 ? '1 payment type' : `${selected.size} payment types`)}>Delete selected</Button>
          </SelectionBar>
        )}
        <DataTable<PaymentTypeRow>
          rows={q.data?.items}
          loading={q.isLoading}
          error={q.error}
          onRetry={q.refetch}
          rowKey={(r) => r.id}
          selection={canDelete ? { selected, onChange: setSelected } : undefined}
          onRowClick={can(P.paymentTypes.edit) ? (r) => setEditing(r) : undefined}
          empty={<EmptyState title="No payment types found" description={list.debouncedSearch ? 'Try a different search.' : 'Add the ways your customers can pay, such as cash, card or Fawran.'} />}
          columns={[
            { key: 'code', header: 'Code', cell: (r) => <span className="font-mono text-xs text-slate-600">{r.code}</span> },
            { key: 'name', header: 'Payment type', cell: (r) => <div className="max-w-[18rem]"><p className="truncate font-medium text-slate-800">{r.name}</p>{r.description && <p className="truncate text-xs text-slate-500">{r.description}</p>}</div> },
            { key: 'method', header: 'Method', hideOnMobile: true, cell: (r) => <Badge tone="blue">{METHODS[r.method] ?? r.method}</Badge> },
            { key: 'ref', header: 'Needs reference', hideOnMobile: true, cell: (r) => (r.requiresReference ? 'Yes' : 'No') },
            { key: 'order', header: 'Order', hideOnMobile: true, cell: (r) => r.sortOrder },
            { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
            {
              key: 'actions', header: '', className: 'text-right', cell: (r) => (
                <Dropdown items={[
                  { label: 'Edit', onClick: () => setEditing(r), hidden: !can(P.paymentTypes.edit) },
                  { label: 'Delete', danger: true, hidden: !canDelete, onClick: () => deleteMany([r.id], `payment type ${r.name}`) },
                ]} />
              ),
            },
          ]}
        />
        {q.data && <Pagination page={list.page} pageSize={q.data.pageSize} total={q.data.total} onPage={list.setPage} />}
      </Card>
      <PaymentTypeFormModal open={editing !== undefined} item={editing} onClose={() => setEditing(undefined)} onSaved={reload} />
      <BulkImportModal
        open={importing}
        onClose={() => setImporting(false)}
        onDone={reload}
        config={{
          noun: 'payment types',
          endpoint: '/api/payment-types/import',
          columns: SHEET,
          examples: [
            { name: 'Apple Pay', code: 'APPLEPAY', method: 'Mobile wallet', requiresReference: 'No', sortOrder: 4, status: 'Active' },
            { name: 'Bank cheque', code: 'CHQ', method: 'Cheque', requiresReference: 'Yes', sortOrder: 5, status: 'Active' },
          ],
          templateName: 'payment-types-template.xlsx',
          maxRows: 1000,
          allowUpdate: can(P.paymentTypes.edit),
          notes: ['Method: Cash, Card, Bank transfer, Mobile wallet, Cheque or Other.', 'Needs reference: Yes or No (blank = No). Status: Active or Inactive (blank = Active).'],
        }}
      />
      {confirm.dialog}
    </>
  );
}

const empty = { name: '', code: '', method: 'cash', requiresReference: 'no', sortOrder: '', description: '', status: 'active' };

function PaymentTypeFormModal({ open, onClose, onSaved, item }: { open: boolean; onClose: () => void; onSaved: () => void; item?: PaymentTypeRow | null }) {
  const f = useForm(empty);
  useEffect(() => {
    if (!open) return;
    f.setValues(item ? { name: item.name, code: item.code, method: item.method, requiresReference: item.requiresReference ? 'yes' : 'no', sortOrder: String(item.sortOrder), description: item.description ?? '', status: item.status } : empty);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, item]);
  const save = f.submit(async (v) => {
    const body = { ...v, requiresReference: v.requiresReference === 'yes' };
    if (item) await api.put(`/api/payment-types/${item.id}`, body);
    else await api.post('/api/payment-types', body);
    onSaved();
    onClose();
  }, item ? 'Payment type saved' : 'Payment type created');
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={item ? 'Edit payment type' : 'New payment type'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={() => save()} loading={f.submitting}>Save</Button></>}
    >
      <form onSubmit={save} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Name" required error={f.errors.name} help="As shown at the till, e.g. Fawran"><Input {...f.bind('name')} autoFocus /></Field>
        <Field label="Code" required error={f.errors.code} help="Short unique code, e.g. FAWRAN"><Input {...f.bind('code')} /></Field>
        <Field label="Method" error={f.errors.method}>
          <Select {...f.bind('method')}>{Object.entries(METHODS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
        </Field>
        <Field label="Needs reference" error={f.errors.requiresReference} help="Ask for a slip or transfer number">
          <Select {...f.bind('requiresReference')}><option value="no">No</option><option value="yes">Yes</option></Select>
        </Field>
        <Field label="Order" error={f.errors.sortOrder} help="Lower numbers are listed first"><Input {...f.bind('sortOrder')} type="number" min="0" step="1" /></Field>
        <Field label="Status" error={f.errors.status}>
          <Select {...f.bind('status')}><option value="active">Active</option><option value="inactive">Inactive</option></Select>
        </Field>
        <Field label="Description" error={f.errors.description} className="sm:col-span-2"><Textarea {...f.bind('description')} /></Field>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}

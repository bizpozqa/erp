import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Card, DataTable, EmptyState, FilterSelect, Input, Modal, PageHeader, Pagination, Toolbar } from '../../components/ui';
import { api, type Page } from '../../lib/api';
import { fmtDateTime, titleCase } from '../../lib/format';
import { useListState } from '../../lib/hooks';

export function ChangesView({ changes }: { changes: Record<string, { from: unknown; to: unknown }> | null }) {
  if (!changes) return <p className="text-sm text-slate-500">No field changes recorded.</p>;
  const show = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));
  return (
    <table className="w-full text-sm">
      <thead><tr className="text-left text-xs uppercase text-slate-500"><th className="py-1 pr-2">Field</th><th className="py-1 pr-2">Before</th><th className="py-1">After</th></tr></thead>
      <tbody className="divide-y divide-slate-100">
        {Object.entries(changes).map(([k, v]) => (
          <tr key={k} className="align-top"><td className="py-1.5 pr-2 font-medium">{titleCase(k)}</td><td className="break-all py-1.5 pr-2 text-red-700">{show(v.from)}</td><td className="break-all py-1.5 text-emerald-700">{show(v.to)}</td></tr>
        ))}
      </tbody>
    </table>
  );
}

const ENTITY_TYPES = ['tenant', 'branch', 'user', 'role', 'module', 'settings', 'subscription'];

export function AuditTable({ url, showTenant }: { url: string; showTenant?: boolean }) {
  const list = useListState();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [open, setOpen] = useState<any>(null);
  const q = useQuery({
    queryKey: ['audit', url, list.page, list.debouncedSearch, list.filters, from, to],
    queryFn: () => api.get<Page<any>>(url, { page: list.page, pageSize: 25, search: list.debouncedSearch, from, to, ...list.filters }),
    placeholderData: keepPreviousData,
  });
  return (
    <Card padded={false}>
      <Toolbar search={list.search} onSearch={list.setSearch} placeholder="Search action, person or summary">
        {!showTenant && <FilterSelect label="Type" value={list.filters.entityType ?? ''} onChange={(v) => list.setFilter('entityType', v)} options={ENTITY_TYPES.map((t) => ({ value: t, label: titleCase(t) }))} />}
        {!showTenant && <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From date" className="w-auto" />}
        {!showTenant && <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To date" className="w-auto" />}
      </Toolbar>
      <DataTable
        rows={q.data?.items}
        loading={q.isLoading}
        error={q.error}
        rowKey={(r: any) => r.id}
        onRowClick={setOpen}
        empty={<EmptyState title="No activity found" />}
        columns={[
          { key: 'time', header: 'Time', cell: (r: any) => <span className="whitespace-nowrap text-slate-500">{fmtDateTime(r.createdAt)}</span> },
          ...(showTenant ? [{ key: 'tenant', header: 'Company', cell: (r: any) => r.tenantName ?? <span className="text-slate-400">Platform</span>, hideOnMobile: true }] : []),
          { key: 'who', header: 'By', cell: (r: any) => r.actorName ?? 'System' },
          { key: 'what', header: 'Activity', cell: (r: any) => <div><p className="text-slate-800">{r.summary}</p><p className="text-xs text-slate-400">{r.action}</p></div> },
          { key: 'ip', header: 'IP', cell: (r: any) => r.ip ?? '—', hideOnMobile: true },
        ]}
      />
      {q.data && <Pagination page={list.page} pageSize={q.data.pageSize} total={q.data.total} onPage={list.setPage} />}
      <Modal open={!!open} onClose={() => setOpen(null)} title={open?.summary ?? ''}>
        {open && (
          <div className="space-y-3 text-sm">
            <p className="text-slate-500">{open.actorName} · {fmtDateTime(open.createdAt)} · {open.ip ?? 'no IP'}</p>
            <ChangesView changes={open.changes} />
          </div>
        )}
      </Modal>
    </Card>
  );
}

export function ActivityAuditPage() {
  return (
    <div>
      <PageHeader title="Audit logs" description="Every change made in your company: who, what, when, and the values before and after." />
      <AuditTable url="/api/activity/audit" />
    </div>
  );
}

import { P } from '@biz/shared';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, DataTable, Dropdown, EmptyState, FilterSelect, PageHeader, Pagination, StatusBadge, Toolbar, useConfirm } from '../../components/ui';
import { api, type Page } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { act } from '../../lib/form';
import { useListState } from '../../lib/hooks';
import { BranchFormModal, type BranchRow } from './BranchFormModal';

type Row = BranchRow & { managerName: string | null; userCount: number };

export function BranchesPage() {
  const { can, refresh, me } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const list = useListState();
  const confirm = useConfirm();
  const [editing, setEditing] = useState<Row | null | undefined>(undefined);
  const companyWide = me?.kind === 'user' && me.allBranches;
  const q = useQuery({
    queryKey: ['branches', list.page, list.debouncedSearch, list.filters],
    queryFn: () => api.get<Page<Row>>('/api/branches', { page: list.page, pageSize: 20, search: list.debouncedSearch, ...list.filters }),
    placeholderData: keepPreviousData,
  });
  const reload = async () => {
    await qc.invalidateQueries({ queryKey: ['branches'] });
    await refresh();
  };

  return (
    <div>
      <PageHeader
        title="Branches"
        description={companyWide ? 'Stores, branches and locations of your company.' : 'The branches assigned to you.'}
        actions={can(P.branches.create) && companyWide && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing(null)}>New branch</Button>}
      />
      <Card padded={false}>
        <Toolbar search={list.search} onSearch={list.setSearch} placeholder="Search name or code">
          <FilterSelect label="Status" value={list.filters.status ?? ''} onChange={(v) => list.setFilter('status', v)} options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} />
        </Toolbar>
        <DataTable<Row>
          rows={q.data?.items}
          loading={q.isLoading}
          error={q.error}
          onRetry={q.refetch}
          rowKey={(r) => r.id}
          onRowClick={(r) => nav(`/business/branches/${r.id}`)}
          empty={<EmptyState title="No branches found" description={list.debouncedSearch ? 'Try a different search.' : 'Create your first branch to get started.'} />}
          columns={[
            { key: 'name', header: 'Branch', cell: (r) => <div><p className="font-medium text-slate-800">{r.name}</p><p className="text-xs text-slate-500">{r.code}</p></div> },
            { key: 'manager', header: 'Manager', cell: (r) => r.managerName ?? <span className="text-slate-400">—</span>, hideOnMobile: true },
            { key: 'phone', header: 'Phone', cell: (r) => r.phone ?? '—', hideOnMobile: true },
            { key: 'users', header: 'Users', cell: (r) => r.userCount, hideOnMobile: true },
            { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
            {
              key: 'actions', header: '', className: 'text-right', cell: (r) => (
                <Dropdown items={[
                  { label: 'View', onClick: () => nav(`/business/branches/${r.id}`) },
                  { label: 'Edit', onClick: () => setEditing(r), hidden: !can(P.branches.edit) },
                  {
                    label: 'Delete', danger: true, hidden: !can(P.branches.delete) || !companyWide,
                    onClick: () => confirm.ask({ title: 'Delete branch?', message: `"${r.name}" will be removed and its users lose access to it.`, confirmLabel: 'Delete', danger: true, action: () => act(async () => { await api.del(`/api/branches/${r.id}`); await reload(); }, 'Branch deleted') }),
                  },
                ]} />
              ),
            },
          ]}
        />
        {q.data && <Pagination page={list.page} pageSize={q.data.pageSize} total={q.data.total} onPage={list.setPage} />}
      </Card>
      <BranchFormModal open={editing !== undefined} branch={editing} onClose={() => setEditing(undefined)} onSaved={reload} />
      {confirm.dialog}
    </div>
  );
}

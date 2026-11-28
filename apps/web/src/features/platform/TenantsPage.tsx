import { PLATFORM_PERMISSIONS as PP } from '@biz/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, DataTable, EmptyState, FilterSelect, PageHeader, Pagination, StatusBadge, Toolbar } from '../../components/ui';
import { api, type Page } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fmtDate } from '../../lib/format';
import { useListState } from '../../lib/hooks';

export function TenantTable({ initialStatus }: { initialStatus?: string }) {
  const nav = useNavigate();
  const list = useListState(initialStatus ? { status: initialStatus } : {});
  const q = useQuery({
    queryKey: ['platform', 'tenants', list.page, list.debouncedSearch, list.filters],
    queryFn: () => api.get<Page<any>>('/api/platform/tenants', { page: list.page, pageSize: 20, search: list.debouncedSearch, ...list.filters }),
    placeholderData: keepPreviousData,
  });
  return (
    <Card padded={false}>
      <Toolbar search={list.search} onSearch={list.setSearch} placeholder="Search name, code or email">
        <FilterSelect label="Status" value={list.filters.status ?? ''} onChange={(v) => list.setFilter('status', v)} options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }, { value: 'suspended', label: 'Suspended' }]} />
      </Toolbar>
      <DataTable
        rows={q.data?.items}
        loading={q.isLoading}
        error={q.error}
        rowKey={(r: any) => r.id}
        onRowClick={(r: any) => nav(`/admin/tenants/${r.id}`)}
        empty={<EmptyState title="No companies found" />}
        columns={[
          { key: 'name', header: 'Company', cell: (r: any) => <div><p className="font-medium text-slate-800">{r.name}</p><p className="font-mono text-xs text-slate-500">{r.code}</p></div> },
          { key: 'plan', header: 'Plan', cell: (r: any) => r.planName ?? '—', hideOnMobile: true },
          { key: 'sub', header: 'Subscription', cell: (r: any) => <div><StatusBadge status={r.subscriptionStatus} /><p className="mt-0.5 text-xs text-slate-500">until {fmtDate(r.subscriptionEnd)}</p></div>, hideOnMobile: true },
          { key: 'size', header: 'Branches / users', cell: (r: any) => `${r.branchCount} / ${r.userCount}`, hideOnMobile: true },
          { key: 'status', header: 'Status', cell: (r: any) => <StatusBadge status={r.status} /> },
        ]}
      />
      {q.data && <Pagination page={list.page} pageSize={q.data.pageSize} total={q.data.total} onPage={list.setPage} />}
    </Card>
  );
}

export function TenantsPage() {
  const { can } = useAuth();
  const nav = useNavigate();
  return (
    <div>
      <PageHeader title="Companies" description="Every business on the platform." actions={can(PP.tenantsManage) && <Button icon={<Plus className="h-4 w-4" />} onClick={() => nav('/admin/tenants/new')}>New company</Button>} />
      <TenantTable />
    </div>
  );
}

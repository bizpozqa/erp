import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Card, DataTable, EmptyState, FilterSelect, PageHeader, Pagination, StatusBadge, Toolbar } from '../../components/ui';
import { api, type Page } from '../../lib/api';
import { fmtDate, titleCase } from '../../lib/format';
import { useListState } from '../../lib/hooks';

export function SubscriptionsAdminPage() {
  const nav = useNavigate();
  const list = useListState();
  const q = useQuery({
    queryKey: ['platform', 'subs', list.page, list.debouncedSearch, list.filters],
    queryFn: () => api.get<Page<any>>('/api/platform/subscriptions', { page: list.page, pageSize: 20, search: list.debouncedSearch, ...list.filters }),
    placeholderData: keepPreviousData,
  });
  return (
    <div>
      <PageHeader title="Subscription management" description="Current subscription of every company, soonest expiry first. Open a company to change it." />
      <Card padded={false}>
        <Toolbar search={list.search} onSearch={list.setSearch} placeholder="Search company">
          <FilterSelect label="Status" value={list.filters.status ?? ''} onChange={(v) => list.setFilter('status', v)} options={['trial', 'active', 'expired', 'suspended', 'cancelled'].map((s) => ({ value: s, label: titleCase(s) }))} />
        </Toolbar>
        <DataTable rows={q.data?.items} loading={q.isLoading} error={q.error} rowKey={(r: any) => r.id} onRowClick={(r: any) => nav(`/admin/tenants/${r.tenantId}`)} empty={<EmptyState title="No subscriptions found" />} columns={[
          { key: 'tenant', header: 'Company', cell: (r: any) => <div><p className="font-medium">{r.tenantName}</p><p className="font-mono text-xs text-slate-500">{r.tenantCode}</p></div> },
          { key: 'plan', header: 'Plan', cell: (r: any) => r.planName },
          { key: 'status', header: 'Status', cell: (r: any) => <StatusBadge status={r.effectiveStatus} /> },
          { key: 'cycle', header: 'Cycle', cell: (r: any) => titleCase(r.billingCycle), hideOnMobile: true },
          { key: 'end', header: 'Expires', cell: (r: any) => fmtDate(r.trialEndsAt ?? r.currentPeriodEnd) },
        ]} />
        {q.data && <Pagination page={list.page} pageSize={q.data.pageSize} total={q.data.total} onPage={list.setPage} />}
      </Card>
    </div>
  );
}

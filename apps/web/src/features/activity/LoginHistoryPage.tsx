import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Card, DataTable, EmptyState, FilterSelect, PageHeader, Pagination, StatusBadge, Toolbar } from '../../components/ui';
import { api, type Page } from '../../lib/api';
import { fmtDateTime, titleCase } from '../../lib/format';
import { useListState } from '../../lib/hooks';

export function LoginTable({ url, showTenant }: { url: string; showTenant?: boolean }) {
  const list = useListState();
  const q = useQuery({
    queryKey: ['logins', url, list.page, list.debouncedSearch, list.filters],
    queryFn: () => api.get<Page<any>>(url, { page: list.page, pageSize: 25, search: list.debouncedSearch, ...list.filters }),
    placeholderData: keepPreviousData,
  });
  return (
    <Card padded={false}>
      <Toolbar search={list.search} onSearch={list.setSearch} placeholder="Search user">
        <FilterSelect label="Result" value={list.filters.status ?? ''} onChange={(v) => list.setFilter('status', v)} options={[{ value: 'success', label: 'Success' }, { value: 'failed', label: 'Failed' }]} />
      </Toolbar>
      <DataTable
        rows={q.data?.items}
        loading={q.isLoading}
        error={q.error}
        rowKey={(r: any) => r.id}
        empty={<EmptyState title="No sign-ins found" />}
        columns={[
          { key: 'time', header: 'Time', cell: (r: any) => <span className="whitespace-nowrap text-slate-500">{fmtDateTime(r.createdAt)}</span> },
          ...(showTenant ? [{ key: 'tenant', header: 'Company', cell: (r: any) => r.tenantName ?? 'Platform', hideOnMobile: true }] : []),
          { key: 'user', header: 'User', cell: (r: any) => <div><p>{r.fullName ?? r.identifier}</p>{r.fullName && <p className="text-xs text-slate-400">{r.identifier}</p>}</div> },
          { key: 'result', header: 'Result', cell: (r: any) => <StatusBadge status={r.success ? 'success' : 'failed'} /> },
          { key: 'reason', header: 'Reason', cell: (r: any) => (r.reason ? titleCase(r.reason) : '—'), hideOnMobile: true },
          { key: 'ip', header: 'IP', cell: (r: any) => r.ip ?? '—', hideOnMobile: true },
        ]}
      />
      {q.data && <Pagination page={list.page} pageSize={q.data.pageSize} total={q.data.total} onPage={list.setPage} />}
    </Card>
  );
}

export function LoginHistoryPage() {
  return (
    <div>
      <PageHeader title="Login history" description="Successful and failed sign-ins to your company." />
      <LoginTable url="/api/activity/logins" />
    </div>
  );
}

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Card, DataTable, EmptyState, FilterSelect, PageHeader, Pagination, StatusBadge, Toolbar } from '../../components/ui';
import { api, type Page } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { useListState } from '../../lib/hooks';

export function SystemLogsPage() {
  const list = useListState();
  const q = useQuery({
    queryKey: ['platform', 'syslogs', list.page, list.debouncedSearch, list.filters],
    queryFn: () => api.get<Page<any>>('/api/platform/system-logs', { page: list.page, pageSize: 25, search: list.debouncedSearch, ...list.filters }),
    placeholderData: keepPreviousData,
  });
  return (
    <div>
      <PageHeader title="System logs" description="Server errors and background events." />
      <Card padded={false}>
        <Toolbar search={list.search} onSearch={list.setSearch} placeholder="Search message or source">
          <FilterSelect label="Level" value={list.filters.level ?? ''} onChange={(v) => list.setFilter('level', v)} options={[{ value: 'error', label: 'Error' }, { value: 'warn', label: 'Warning' }, { value: 'info', label: 'Info' }]} />
        </Toolbar>
        <DataTable rows={q.data?.items} loading={q.isLoading} error={q.error} rowKey={(r: any) => r.id} empty={<EmptyState title="No system events" description="Errors and warnings will be listed here." />} columns={[
          { key: 'time', header: 'Time', cell: (r: any) => <span className="whitespace-nowrap">{fmtDateTime(r.createdAt)}</span> },
          { key: 'level', header: 'Level', cell: (r: any) => <StatusBadge status={r.level} /> },
          { key: 'source', header: 'Source', cell: (r: any) => r.source, hideOnMobile: true },
          { key: 'message', header: 'Message', cell: (r: any) => <span className="line-clamp-2">{r.message}</span> },
        ]} />
        {q.data && <Pagination page={list.page} pageSize={q.data.pageSize} total={q.data.total} onPage={list.setPage} />}
      </Card>
    </div>
  );
}

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, DataTable, EmptyState, PageHeader, Select } from '../../components/ui';
import { api } from '../../lib/api';
import { act } from '../../lib/form';
import { fmtDateTime } from '../../lib/format';

export function SupportRequestsPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['platform', 'support'], queryFn: () => api.get('/api/platform/support') });
  return (
    <div>
      <PageHeader title="Support / assistance" description="Help requests sent by companies." />
      <Card padded={false}>
        <DataTable rows={q.data?.items} loading={q.isLoading} error={q.error} rowKey={(r: any) => r.id} empty={<EmptyState title="No support requests" description="Requests from companies will appear here." />} columns={[
          { key: 'req', header: 'Request', cell: (r: any) => <div><p className="font-medium">{r.subject}</p><p className="line-clamp-2 text-xs text-slate-500">{r.message}</p></div> },
          { key: 'from', header: 'From', cell: (r: any) => <div><p>{r.tenantName}</p><p className="text-xs text-slate-500">{r.userName}</p></div>, hideOnMobile: true },
          { key: 'time', header: 'Received', cell: (r: any) => fmtDateTime(r.createdAt), hideOnMobile: true },
          {
            key: 'status', header: 'Status', cell: (r: any) => (
              <Select className="w-36" value={r.status} aria-label="Status" onChange={(e) => act(async () => { await api.patch(`/api/platform/support/${r.id}`, { status: e.target.value }); await qc.invalidateQueries({ queryKey: ['platform', 'support'] }); }, 'Status updated')}>
                <option value="open">Open</option><option value="in_progress">In progress</option><option value="resolved">Resolved</option>
              </Select>
            ),
          },
        ]} />
      </Card>
    </div>
  );
}

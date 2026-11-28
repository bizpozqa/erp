import { P } from '@biz/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Avatar, Button, Card, DetailList, EmptyState, ErrorState, PageHeader, Spinner, StatusBadge } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fmtDate } from '../../lib/format';
import { BranchFormModal } from './BranchFormModal';

export function BranchDetailPage() {
  const { id } = useParams();
  const { can } = useAuth();
  const qc = useQueryClient();
  const [edit, setEdit] = useState(false);
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['branches', id], queryFn: () => api.get(`/api/branches/${id}`) });
  if (isLoading) return <Spinner />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  return (
    <div>
      <PageHeader
        title={data.name}
        description={<>Code <span className="font-mono">{data.code}</span> · <StatusBadge status={data.status} /></>}
        actions={can(P.branches.edit) && <Button variant="secondary" icon={<Pencil className="h-4 w-4" />} onClick={() => setEdit(true)}>Edit</Button>}
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="Branch information" className="lg:col-span-2">
          <DetailList
            items={[
              { label: 'Address', value: data.address },
              { label: 'Phone', value: data.phone },
              { label: 'Email', value: data.email },
              { label: 'Opening date', value: fmtDate(data.openingDate) },
              { label: 'Time zone', value: data.timezone ?? 'Company default' },
              { label: 'Manager', value: data.users.find((u: any) => u.id === data.managerUserId)?.fullName ?? '—' },
              { label: 'Notes', value: data.notes },
            ]}
          />
        </Card>
        <Card title={`Assigned users (${data.users.length})`} padded={false}>
          {data.users.length ? (
            <ul className="divide-y divide-slate-100">
              {data.users.map((u: any) => (
                <li key={u.id} className="flex items-center gap-3 px-4 py-2.5">
                  <Avatar name={u.fullName} size="sm" />
                  <div className="min-w-0 flex-1">
                    {can(P.users.view) ? <Link to={`/access/users/${u.id}`} className="text-sm font-medium text-slate-800 hover:underline">{u.fullName}</Link> : <p className="text-sm font-medium">{u.fullName}</p>}
                    <p className="text-xs text-slate-500">{u.username}</p>
                  </div>
                  <StatusBadge status={u.status} />
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No users assigned" description="Company-wide users can also work here." />
          )}
        </Card>
      </div>
      <BranchFormModal open={edit} branch={data} onClose={() => setEdit(false)} onSaved={() => qc.invalidateQueries({ queryKey: ['branches'] })} />
    </div>
  );
}

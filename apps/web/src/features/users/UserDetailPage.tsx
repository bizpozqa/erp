import { P } from '@biz/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Pencil } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Avatar, Badge, Button, Card, DataTable, DetailList, EmptyState, ErrorState, PageHeader, Spinner, StatusBadge } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth, useTenantMe } from '../../lib/auth';
import { fmtDate, fmtDateTime, titleCase } from '../../lib/format';
import { ResetPasswordModal } from './ResetPasswordModal';
import { UserFormModal } from './UserFormModal';

export function UserDetailPage() {
  const { id } = useParams();
  const { can } = useAuth();
  const me = useTenantMe();
  const qc = useQueryClient();
  const [edit, setEdit] = useState(false);
  const [reset, setReset] = useState(false);
  const u = useQuery({ queryKey: ['users', id], queryFn: () => api.get(`/api/users/${id}`) });
  const hist = useQuery({ queryKey: ['users', id, 'logins'], queryFn: () => api.get(`/api/users/${id}/login-history`) });
  if (u.isLoading) return <Spinner />;
  if (u.error) return <ErrorState error={u.error} onRetry={u.refetch} />;
  const user = u.data;
  const manageable = !user.isOwner || me.user.isOwner;
  return (
    <div>
      <PageHeader
        title={user.fullName}
        description={<span className="flex flex-wrap items-center gap-2">{user.username} <StatusBadge status={user.locked ? 'locked' : user.status} /> {user.isOwner && <Badge tone="blue">Company Owner</Badge>}</span>}
        actions={
          <>
            {can(P.users.resetPassword) && manageable && user.id !== me.user.id && <Button variant="secondary" icon={<KeyRound className="h-4 w-4" />} onClick={() => setReset(true)}>Reset password</Button>}
            {can(P.users.edit) && manageable && <Button variant="secondary" icon={<Pencil className="h-4 w-4" />} onClick={() => setEdit(true)}>Edit</Button>}
          </>
        }
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="Profile">
          <div className="mb-4 flex items-center gap-4">
            <Avatar name={user.fullName} src={user.avatarUrl} size="lg" />
            <div className="min-w-0">
              <p className="truncate font-medium">{user.fullName}</p>
              <p className="truncate text-sm text-slate-500">{user.email}</p>
            </div>
          </div>
          <DetailList
            items={[
              { label: 'Phone', value: user.phone },
              { label: 'Created', value: fmtDate(user.createdAt) },
              { label: 'Last login', value: fmtDateTime(user.lastLoginAt) },
              { label: 'Password changed', value: fmtDateTime(user.passwordChangedAt) },
            ]}
          />
        </Card>
        <Card title="Access" className="lg:col-span-2">
          <DetailList
            items={[
              { label: 'Roles', value: user.isOwner ? 'Owner (all permissions)' : <div className="flex flex-wrap gap-1">{user.roles.length ? user.roles.map((r: any) => <Badge key={r.id}>{r.name}</Badge>) : '—'}</div> },
              { label: 'Branch access', value: user.isOwner || user.allBranches ? 'Company-wide (all branches)' : user.branches.map((b: any) => b.name).join(', ') || 'No branches' },
            ]}
          />
        </Card>
      </div>
      <Card title="Login history" padded={false} className="mt-4">
        <DataTable
          rows={hist.data?.items}
          loading={hist.isLoading}
          error={hist.error}
          rowKey={(r: any) => r.id}
          empty={<EmptyState title="No sign-ins yet" />}
          columns={[
            { key: 'time', header: 'Time', cell: (r: any) => fmtDateTime(r.createdAt) },
            { key: 'result', header: 'Result', cell: (r: any) => <StatusBadge status={r.success ? 'success' : 'failed'} /> },
            { key: 'reason', header: 'Reason', cell: (r: any) => (r.reason ? titleCase(r.reason) : '—'), hideOnMobile: true },
            { key: 'ip', header: 'IP address', cell: (r: any) => r.ip ?? '—', hideOnMobile: true },
            { key: 'device', header: 'Device', cell: (r: any) => <span className="line-clamp-1 max-w-xs text-xs text-slate-500">{r.userAgent ?? '—'}</span>, hideOnMobile: true },
          ]}
        />
      </Card>
      <UserFormModal open={edit} user={user} onClose={() => setEdit(false)} onSaved={() => qc.invalidateQueries({ queryKey: ['users'] })} />
      <ResetPasswordModal user={reset ? user : null} onClose={() => setReset(false)} />
    </div>
  );
}

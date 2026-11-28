import { P } from '@biz/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge, Button, Card, DataTable, Dropdown, EmptyState, PageHeader, useConfirm } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { act } from '../../lib/form';
import { fmtDate } from '../../lib/format';

export function RolesPage() {
  const { can } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const q = useQuery({ queryKey: ['roles'], queryFn: () => api.get('/api/roles') });
  return (
    <div>
      <PageHeader
        title="Roles & permissions"
        description="Create any role your business needs and choose exactly what it can do."
        actions={can(P.roles.create) && <Button icon={<Plus className="h-4 w-4" />} onClick={() => nav('/access/roles/new')}>New role</Button>}
      />
      <Card padded={false}>
        <DataTable
          rows={q.data?.items}
          loading={q.isLoading}
          error={q.error}
          onRetry={q.refetch}
          rowKey={(r: any) => r.id}
          onRowClick={(r: any) => nav(`/access/roles/${r.id}`)}
          empty={<EmptyState title="No roles yet" />}
          columns={[
            { key: 'name', header: 'Role', cell: (r: any) => <div><p className="font-medium text-slate-800">{r.name} {r.isTemplate && <Badge>Template</Badge>}</p><p className="text-xs text-slate-500">{r.description}</p></div> },
            { key: 'perms', header: 'Permissions', cell: (r: any) => r.permissionCount },
            { key: 'users', header: 'Users', cell: (r: any) => r.userCount },
            { key: 'updated', header: 'Updated', cell: (r: any) => fmtDate(r.updatedAt), hideOnMobile: true },
            {
              key: 'actions', header: '', className: 'text-right', cell: (r: any) => (
                <Dropdown items={[
                  { label: can(P.roles.edit) ? 'Edit permissions' : 'View permissions', onClick: () => nav(`/access/roles/${r.id}`) },
                  {
                    label: 'Delete', danger: true, hidden: !can(P.roles.delete),
                    onClick: () => confirm.ask({ title: 'Delete role?', message: r.userCount ? `This role is assigned to ${r.userCount} user(s). Remove it from them first.` : `"${r.name}" will be deleted.`, confirmLabel: 'Delete', danger: true, action: () => act(async () => { await api.del(`/api/roles/${r.id}`); await qc.invalidateQueries({ queryKey: ['roles'] }); }, 'Role deleted') }),
                  },
                ]} />
              ),
            },
          ]}
        />
      </Card>
      {confirm.dialog}
    </div>
  );
}

import { P } from '@biz/shared';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Avatar, Badge, Button, Card, DataTable, Dropdown, EmptyState, FilterSelect, PageHeader, Pagination, StatusBadge, Toolbar, useConfirm } from '../../components/ui';
import { api, type Page } from '../../lib/api';
import { useAuth, useTenantMe } from '../../lib/auth';
import { act } from '../../lib/form';
import { fmtDateTime } from '../../lib/format';
import { useListState } from '../../lib/hooks';
import { ResetPasswordModal } from './ResetPasswordModal';
import { UserFormModal, type UserRow } from './UserFormModal';

export function UsersPage() {
  const { can } = useAuth();
  const me = useTenantMe();
  const nav = useNavigate();
  const qc = useQueryClient();
  const list = useListState();
  const confirm = useConfirm();
  const [editing, setEditing] = useState<UserRow | null | undefined>(undefined);
  const [resetting, setResetting] = useState<UserRow | null>(null);
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => api.get('/api/roles'), enabled: can(P.roles.view) });
  const q = useQuery({
    queryKey: ['users', list.page, list.debouncedSearch, list.filters],
    queryFn: () => api.get<Page<UserRow>>('/api/users', { page: list.page, pageSize: 20, search: list.debouncedSearch, ...list.filters }),
    placeholderData: keepPreviousData,
  });
  const reload = () => qc.invalidateQueries({ queryKey: ['users'] });
  const setStatus = (u: UserRow, status: string) =>
    confirm.ask({
      title: status === 'active' ? 'Activate user?' : 'Deactivate user?',
      message: status === 'active' ? `${u.fullName} will be able to sign in again.` : `${u.fullName} will be signed out everywhere and cannot sign in.`,
      confirmLabel: status === 'active' ? 'Activate' : 'Deactivate',
      danger: status !== 'active',
      action: () => act(async () => { await api.patch(`/api/users/${u.id}/status`, { status }); await reload(); }, 'User updated'),
    });

  return (
    <div>
      <PageHeader
        title="Users"
        description={me.allBranches ? 'Everyone who can sign in to your company.' : 'Users in your branches.'}
        actions={can(P.users.create) && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing(null)}>New user</Button>}
      />
      <Card padded={false}>
        <Toolbar search={list.search} onSearch={list.setSearch} placeholder="Search name, username or email">
          <FilterSelect label="Status" value={list.filters.status ?? ''} onChange={(v) => list.setFilter('status', v)} options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }, { value: 'locked', label: 'Locked' }]} />
          {roles.data && <FilterSelect label="Role" value={list.filters.roleId ?? ''} onChange={(v) => list.setFilter('roleId', v)} options={roles.data.items.map((r: any) => ({ value: r.id, label: r.name }))} />}
          {me.branches.length > 1 && <FilterSelect label="Branch" value={list.filters.branchId ?? ''} onChange={(v) => list.setFilter('branchId', v)} options={me.branches.map((b) => ({ value: b.id, label: b.name }))} />}
        </Toolbar>
        <DataTable<UserRow>
          rows={q.data?.items}
          loading={q.isLoading}
          error={q.error}
          onRetry={q.refetch}
          rowKey={(r) => r.id}
          onRowClick={(r) => nav(`/access/users/${r.id}`)}
          empty={<EmptyState title="No users found" description="Try another search or filter." />}
          columns={[
            {
              key: 'name', header: 'User', cell: (u) => (
                <div className="flex items-center gap-3">
                  <Avatar name={u.fullName} src={u.avatarUrl} size="sm" />
                  <div className="min-w-0 max-w-[10rem] sm:max-w-none">
                    <p className="truncate font-medium text-slate-800">{u.fullName} {u.isOwner && <Badge tone="blue">Owner</Badge>}</p>
                    <p className="truncate text-xs text-slate-500">{u.username} · {u.email}</p>
                  </div>
                </div>
              ),
            },
            { key: 'roles', header: 'Roles', hideOnMobile: true, cell: (u) => <div className="flex flex-wrap gap-1">{u.roles.length ? u.roles.map((r) => <Badge key={r.id}>{r.name}</Badge>) : <span className="text-slate-400">—</span>}</div> },
            { key: 'branches', header: 'Branches', hideOnMobile: true, cell: (u) => (u.isOwner || u.allBranches ? <span className="text-slate-600">All branches</span> : <span className="text-slate-600">{u.branches.map((b) => b.name).join(', ') || '—'}</span>) },
            { key: 'last', header: 'Last login', hideOnMobile: true, cell: (u) => <span className="text-slate-500">{fmtDateTime(u.lastLoginAt)}</span> },
            { key: 'status', header: 'Status', cell: (u) => <StatusBadge status={u.locked ? 'locked' : u.status} /> },
            {
              key: 'actions', header: '', className: 'text-right', cell: (u) => (
                <Dropdown items={[
                  { label: 'View profile', onClick: () => nav(`/access/users/${u.id}`) },
                  { label: 'Edit', onClick: () => setEditing(u), hidden: !can(P.users.edit) || (u.isOwner && !me.user.isOwner) },
                  { label: 'Reset password', onClick: () => setResetting(u), hidden: !can(P.users.resetPassword) || u.id === me.user.id || (u.isOwner && !me.user.isOwner) },
                  { label: u.status === 'active' ? 'Deactivate' : 'Activate', onClick: () => setStatus(u, u.status === 'active' ? 'inactive' : 'active'), hidden: !can(P.users.edit) || u.isOwner || u.id === me.user.id, danger: u.status === 'active' },
                  {
                    label: 'Delete', danger: true, hidden: !can(P.users.delete) || u.isOwner || u.id === me.user.id,
                    onClick: () => confirm.ask({ title: 'Delete user?', message: `${u.fullName} will be removed and signed out. Their history stays in the logs.`, confirmLabel: 'Delete', danger: true, action: () => act(async () => { await api.del(`/api/users/${u.id}`); await reload(); }, 'User deleted') }),
                  },
                ]} />
              ),
            },
          ]}
        />
        {q.data && <Pagination page={list.page} pageSize={q.data.pageSize} total={q.data.total} onPage={list.setPage} />}
      </Card>
      <UserFormModal open={editing !== undefined} user={editing} onClose={() => setEditing(undefined)} onSaved={reload} />
      <ResetPasswordModal user={resetting} onClose={() => setResetting(null)} />
      {confirm.dialog}
    </div>
  );
}

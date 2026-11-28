import { PLATFORM_PERMISSIONS as PP } from '@biz/shared';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, Card, DataTable, Dropdown, EmptyState, Field, FilterSelect, Input, Modal, PageHeader, Pagination, Select, StatusBadge, Toolbar, useConfirm } from '../../components/ui';
import { api, type Page } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { act, useForm } from '../../lib/form';
import { fmtDateTime, titleCase } from '../../lib/format';
import { useListState } from '../../lib/hooks';

function NewStaffModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const f = useForm({ fullName: '', email: '', role: 'support', password: '' });
  const save = f.submit(async (v) => { await api.post('/api/platform/users/platform', v); await qc.invalidateQueries({ queryKey: ['platform', 'staff'] }); onClose(); }, 'Platform user created');
  return (
    <Modal open={open} onClose={onClose} title="New platform user" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={() => save()} loading={f.submitting}>Create</Button></>}>
      <form onSubmit={save} className="space-y-4">
        <Field label="Full name" error={f.errors.fullName}><Input {...f.bind('fullName')} /></Field>
        <Field label="Email" error={f.errors.email}><Input type="email" {...f.bind('email')} /></Field>
        <Field label="Role"><Select {...f.bind('role')}><option value="support">Support (read-only)</option><option value="super_admin">Super Admin</option></Select></Field>
        <Field label="Password" error={f.errors.password} help="At least 10 characters."><Input type="password" {...f.bind('password')} /></Field>
      </form>
    </Modal>
  );
}

export function GlobalUsersPage() {
  const { can, me } = useAuth();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [newStaff, setNewStaff] = useState(false);
  const list = useListState();
  const tenants = useQuery({ queryKey: ['platform', 'tenants', 'all'], queryFn: () => api.get('/api/platform/tenants', { pageSize: 100 }) });
  const users = useQuery({
    queryKey: ['platform', 'users', list.page, list.debouncedSearch, list.filters],
    queryFn: () => api.get<Page<any>>('/api/platform/users', { page: list.page, pageSize: 25, search: list.debouncedSearch, ...list.filters }),
    placeholderData: keepPreviousData,
  });
  const staff = useQuery({ queryKey: ['platform', 'staff'], queryFn: () => api.get('/api/platform/users/platform') });
  const toggle = (url: string, name: string, status: string) =>
    confirm.ask({ title: `${status === 'active' ? 'Activate' : 'Deactivate'} ${name}?`, message: status === 'active' ? 'They will be able to sign in again.' : 'They will be signed out everywhere.', danger: status !== 'active', confirmLabel: titleCase(status === 'active' ? 'activate' : 'deactivate'), action: () => act(async () => { await api.patch(url, { status }); await qc.invalidateQueries({ queryKey: ['platform'] }); }, 'User updated') });

  return (
    <div>
      <PageHeader title="Global user management" description="Company users across every tenant, and platform staff." />
      <Card padded={false} className="mb-5" title="Company users">
        <Toolbar search={list.search} onSearch={list.setSearch} placeholder="Search name, username or email">
          <FilterSelect label="Company" value={list.filters.tenantId ?? ''} onChange={(v) => list.setFilter('tenantId', v)} options={(tenants.data?.items ?? []).map((t: any) => ({ value: t.id, label: t.name }))} />
          <FilterSelect label="Status" value={list.filters.status ?? ''} onChange={(v) => list.setFilter('status', v)} options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} />
        </Toolbar>
        <DataTable rows={users.data?.items} loading={users.isLoading} error={users.error} rowKey={(r: any) => r.id} empty={<EmptyState title="No users found" />} columns={[
          { key: 'name', header: 'User', cell: (r: any) => <div><p className="font-medium">{r.fullName} {r.isOwner && <Badge tone="blue">Owner</Badge>}</p><p className="text-xs text-slate-500">{r.username} · {r.email}</p></div> },
          { key: 'tenant', header: 'Company', cell: (r: any) => r.tenantName, hideOnMobile: true },
          { key: 'last', header: 'Last login', cell: (r: any) => fmtDateTime(r.lastLoginAt), hideOnMobile: true },
          { key: 'status', header: 'Status', cell: (r: any) => <StatusBadge status={r.status} /> },
          { key: 'actions', header: '', className: 'text-right', cell: (r: any) => <Dropdown items={[{ label: r.status === 'active' ? 'Deactivate' : 'Activate', hidden: !can(PP.usersManage), danger: r.status === 'active', onClick: () => toggle(`/api/platform/users/${r.id}/status`, r.fullName, r.status === 'active' ? 'inactive' : 'active') }]} /> },
        ]} />
        {users.data && <Pagination page={list.page} pageSize={users.data.pageSize} total={users.data.total} onPage={list.setPage} />}
      </Card>
      <Card padded={false} title="Platform staff" actions={can(PP.usersManage) && <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setNewStaff(true)}>New</Button>}>
        <DataTable rows={staff.data?.items} loading={staff.isLoading} rowKey={(r: any) => r.id} columns={[
          { key: 'name', header: 'Name', cell: (r: any) => <div><p className="font-medium">{r.fullName}</p><p className="text-xs text-slate-500">{r.email}</p></div> },
          { key: 'role', header: 'Role', cell: (r: any) => titleCase(r.role) },
          { key: 'last', header: 'Last login', cell: (r: any) => fmtDateTime(r.lastLoginAt), hideOnMobile: true },
          { key: 'status', header: 'Status', cell: (r: any) => <StatusBadge status={r.status} /> },
          { key: 'actions', header: '', className: 'text-right', cell: (r: any) => <Dropdown items={[{ label: r.status === 'active' ? 'Deactivate' : 'Activate', hidden: !can(PP.usersManage) || r.id === me?.user.id, danger: r.status === 'active', onClick: () => toggle(`/api/platform/users/platform/${r.id}/status`, r.fullName, r.status === 'active' ? 'inactive' : 'active') }]} /> },
        ]} />
      </Card>
      <NewStaffModal open={newStaff} onClose={() => setNewStaff(false)} />
      {confirm.dialog}
    </div>
  );
}

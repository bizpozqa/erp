/** Create / edit a user, including role and branch assignment. */
import { P } from '@biz/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Button, Checkbox, Field, Input, Modal, Select } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth, useTenantMe } from '../../lib/auth';
import { useForm } from '../../lib/form';

export interface UserRow {
  id: string; fullName: string; username: string; email: string; phone: string | null; status: string; isOwner: boolean;
  allBranches: boolean; avatarUrl: string | null; lastLoginAt: string | null; createdAt: string; locked: boolean;
  roles: { id: string; name: string }[]; branches: { id: string; name: string }[];
}

export function UserFormModal({ open, onClose, user, onSaved }: { open: boolean; onClose: () => void; user?: UserRow | null; onSaved: () => void }) {
  const me = useTenantMe();
  const { can } = useAuth();
  const isEdit = !!user;
  const f = useForm({ fullName: '', username: '', email: '', phone: '', password: '', status: 'active', roleIds: [] as string[], branchIds: [] as string[], allBranches: false });
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => api.get('/api/roles'), enabled: open && can(P.roles.view) });
  useEffect(() => {
    if (!open) return;
    f.setValues(
      user
        ? { fullName: user.fullName, username: user.username, email: user.email, phone: user.phone ?? '', password: '', status: user.status, roleIds: user.roles.map((r) => r.id), branchIds: user.branches.map((b) => b.id), allBranches: user.allBranches }
        : { fullName: '', username: '', email: '', phone: '', password: '', status: 'active', roleIds: [], branchIds: me.allBranches ? [] : me.activeBranchId ? [me.activeBranchId] : [], allBranches: false },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, user]);

  const canRoles = can(P.users.assignRoles) && (!isEdit || user!.id !== me.user.id || me.user.isOwner);
  const canBranches = can(P.users.assignBranches) && (!isEdit || user!.id !== me.user.id || me.user.isOwner);
  const toggle = (key: 'roleIds' | 'branchIds', id: string, on: boolean) => f.set(key, on ? [...f.values[key], id] : f.values[key].filter((x) => x !== id));

  const save = f.submit(async (v) => {
    const body: Record<string, unknown> = { fullName: v.fullName, username: v.username, email: v.email, phone: v.phone };
    if (canRoles) body.roleIds = v.roleIds;
    if (canBranches) {
      body.allBranches = v.allBranches;
      body.branchIds = v.allBranches ? [] : v.branchIds;
    }
    if (isEdit) await api.put(`/api/users/${user!.id}`, body);
    else await api.post('/api/users', { ...body, password: v.password, status: v.status, roleIds: v.roleIds, branchIds: v.allBranches ? [] : v.branchIds, allBranches: v.allBranches });
    onSaved();
    onClose();
  }, isEdit ? 'User saved' : 'User created. They must change the password at first sign-in.');

  return (
    <Modal open={open} onClose={onClose} title={isEdit ? `Edit ${user!.fullName}` : 'New user'} size="lg" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={() => save()} loading={f.submitting}>Save</Button></>}>
      <form onSubmit={save} className="space-y-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Full name" required error={f.errors.fullName}><Input {...f.bind('fullName')} autoFocus /></Field>
          <Field label="Username" required error={f.errors.username}><Input {...f.bind('username')} autoComplete="off" /></Field>
          <Field label="Email" required error={f.errors.email}><Input {...f.bind('email')} type="email" /></Field>
          <Field label="Phone" error={f.errors.phone}><Input {...f.bind('phone')} /></Field>
          {!isEdit && (
            <>
              <Field label="Temporary password" required error={f.errors.password} help="The user must change it at first sign-in."><Input {...f.bind('password')} type="password" autoComplete="new-password" /></Field>
              <Field label="Status"><Select {...f.bind('status')}><option value="active">Active</option><option value="inactive">Inactive</option></Select></Field>
            </>
          )}
        </div>

        {canRoles && (
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-slate-700">Roles</legend>
            {f.errors.roleIds && <p className="mb-2 text-xs text-red-600">{f.errors.roleIds}</p>}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {roles.data?.items.map((r: any) => <Checkbox key={r.id} label={r.name} description={r.description ?? undefined} checked={f.values.roleIds.includes(r.id)} onChange={(on) => toggle('roleIds', r.id, on)} />)}
            </div>
          </fieldset>
        )}

        {canBranches && !(isEdit && user!.isOwner) && (
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-slate-700">Branch access</legend>
            {me.allBranches && (
              <div className="mb-3">
                <Checkbox label="Company-wide access" description="Can work in every branch, including new ones." checked={f.values.allBranches} onChange={(on) => f.set('allBranches', on)} />
              </div>
            )}
            {!f.values.allBranches && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {me.branches.map((b) => <Checkbox key={b.id} label={`${b.name} (${b.code})`} checked={f.values.branchIds.includes(b.id)} onChange={(on) => toggle('branchIds', b.id, on)} />)}
              </div>
            )}
            {f.errors.branchIds && <p className="mt-2 text-xs text-red-600">{f.errors.branchIds}</p>}
          </fieldset>
        )}
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}

import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Button, Field, Input, Modal, Select, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import { useForm } from '../../lib/form';
import { TIMEZONES } from '../../lib/options';

export interface BranchRow {
  id: string; name: string; code: string; address: string | null; phone: string | null; email: string | null;
  managerUserId: string | null; status: string; openingDate: string | null; timezone?: string | null; notes?: string | null;
}

const empty = { name: '', code: '', address: '', phone: '', email: '', managerUserId: '', status: 'active', openingDate: '', timezone: '', notes: '' };

export function BranchFormModal({ open, onClose, branch, onSaved }: { open: boolean; onClose: () => void; branch?: BranchRow | null; onSaved: () => void }) {
  const f = useForm(empty);
  const users = useQuery({ queryKey: ['users', 'options'], queryFn: () => api.get('/api/users', { pageSize: 100, status: 'active' }), enabled: open });
  useEffect(() => {
    if (!open) return;
    f.setValues(branch ? { ...empty, ...Object.fromEntries(Object.entries(branch).map(([k, v]) => [k, v ?? ''])) } as typeof empty : empty);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, branch]);
  const save = f.submit(async (v) => {
    if (branch) await api.put(`/api/branches/${branch.id}`, v);
    else await api.post('/api/branches', v);
    onSaved();
    onClose();
  }, branch ? 'Branch saved' : 'Branch created');
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={branch ? 'Edit branch' : 'New branch'}
      size="lg"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={() => save()} loading={f.submitting}>Save</Button></>}
    >
      <form onSubmit={save} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Branch name" required error={f.errors.name}><Input {...f.bind('name')} autoFocus /></Field>
        <Field label="Branch code" required error={f.errors.code} help="Short unique code, e.g. DT"><Input {...f.bind('code')} /></Field>
        <Field label="Phone" error={f.errors.phone}><Input {...f.bind('phone')} /></Field>
        <Field label="Email" error={f.errors.email}><Input {...f.bind('email')} type="email" /></Field>
        <Field label="Address" error={f.errors.address} className="sm:col-span-2"><Textarea {...f.bind('address')} /></Field>
        <Field label="Branch manager" error={f.errors.managerUserId} help="The manager is given access to this branch.">
          <Select {...f.bind('managerUserId')}>
            <option value="">None</option>
            {users.data?.items.map((u: any) => <option key={u.id} value={u.id}>{u.fullName}</option>)}
          </Select>
        </Field>
        <Field label="Status" error={f.errors.status}>
          <Select {...f.bind('status')}><option value="active">Active</option><option value="inactive">Inactive</option></Select>
        </Field>
        <Field label="Opening date" error={f.errors.openingDate}><Input {...f.bind('openingDate')} type="date" /></Field>
        <Field label="Branch time zone" error={f.errors.timezone} help="Optional. Defaults to the company time zone.">
          <Select {...f.bind('timezone')}>
            <option value="">Company default</option>
            {TIMEZONES.map((t) => <option key={t}>{t}</option>)}
          </Select>
        </Field>
        <Field label="Notes" error={f.errors.notes} className="sm:col-span-2"><Textarea {...f.bind('notes')} /></Field>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}

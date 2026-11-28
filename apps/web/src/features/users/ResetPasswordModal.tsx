import { Button, Field, Input, Modal } from '../../components/ui';
import { api } from '../../lib/api';
import { useForm } from '../../lib/form';

export function ResetPasswordModal({ user, onClose }: { user: { id: string; fullName: string } | null; onClose: () => void }) {
  const f = useForm({ newPassword: '' });
  const save = f.submit(async (v) => {
    await api.post(`/api/users/${user!.id}/reset-password`, v);
    f.set('newPassword', '');
    onClose();
  }, 'Password reset. The user is signed out and must choose a new password.');
  return (
    <Modal open={!!user} onClose={onClose} title={`Reset password for ${user?.fullName ?? ''}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={() => save()} loading={f.submitting}>Reset password</Button></>}>
      <form onSubmit={save}>
        <Field label="Temporary password" error={f.errors.newPassword} help="Share it securely. The user must change it at next sign-in.">
          <Input {...f.bind('newPassword')} type="password" autoComplete="new-password" autoFocus />
        </Field>
      </form>
    </Modal>
  );
}

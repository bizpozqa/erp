import { useNavigate } from 'react-router-dom';
import { Alert, Button, Card, Field, Input, PageHeader, toast } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useForm } from '../../lib/form';

export function ChangePasswordPage() {
  const { me, refresh } = useAuth();
  const nav = useNavigate();
  const forced = me?.kind === 'user' && me.user.mustChangePassword;
  const f = useForm({ currentPassword: '', newPassword: '', confirm: '' });
  const onSubmit = f.submit(async (v) => {
    if (v.newPassword !== v.confirm) {
      toast.error('The new passwords do not match.');
      return;
    }
    await api.post('/api/auth/change-password', { currentPassword: v.currentPassword, newPassword: v.newPassword });
    toast.success('Password changed. Other devices were signed out.');
    await refresh();
    nav(me?.kind === 'platform' ? '/admin' : '/');
  });
  return (
    <div className="max-w-lg">
      <PageHeader title="Change password" />
      {forced && <div className="mb-4"><Alert tone="warning">Your password was reset by an administrator. Choose a new password to continue.</Alert></div>}
      <Card>
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <Field label="Current password" error={f.errors.currentPassword}>
            <Input {...f.bind('currentPassword')} type="password" autoComplete="current-password" />
          </Field>
          <Field label="New password" error={f.errors.newPassword}>
            <Input {...f.bind('newPassword')} type="password" autoComplete="new-password" />
          </Field>
          <Field label="Confirm new password">
            <Input {...f.bind('confirm')} type="password" autoComplete="new-password" />
          </Field>
          <Button type="submit" loading={f.submitting}>Change password</Button>
        </form>
      </Card>
    </div>
  );
}

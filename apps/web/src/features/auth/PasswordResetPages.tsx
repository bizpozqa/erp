import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Button, Field, Input } from '../../components/ui';
import { api } from '../../lib/api';
import { useForm } from '../../lib/form';
import { PUBLIC_SITE } from '../../lib/site';
import { AuthLayout } from './AuthLayout';

export function ForgotPasswordPage() {
  const [sent, setSent] = useState<string | null>(null);
  const f = useForm({ companyCode: '', email: '' });
  const onSubmit = f.submit(async (v) => {
    const r = await api.post('/api/auth/forgot-password', { email: v.email, companyCode: v.companyCode || undefined });
    setSent(r.message);
  });
  return (
    <AuthLayout title="Reset your password" subtitle="We'll email you a link to set a new password." footer={<Link to="/login" className="hover:text-slate-700">Back to sign in</Link>}>
      {sent ? (
        <Alert tone="success">{sent}</Alert>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <Field
            label={PUBLIC_SITE ? 'Company code (optional)' : 'Company code'}
            help={PUBLIC_SITE ? "Leave empty if you don't remember it. We'll email a link for every account with this email." : 'Leave empty if you are platform staff.'}
            error={f.errors.companyCode}
          >
            <Input {...f.bind('companyCode')} />
          </Field>
          <Field label="Email" error={f.errors.email}>
            <Input {...f.bind('email')} type="email" required />
          </Field>
          <Button type="submit" className="w-full" loading={f.submitting}>Send reset link</Button>
        </form>
      )}
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const f = useForm({ newPassword: '', confirm: '' });
  const onSubmit = f.submit(async (v) => {
    if (v.newPassword !== v.confirm) throw Object.assign(new Error('Passwords do not match.'), {});
    await api.post('/api/auth/reset-password', { token: params.get('token') ?? '', newPassword: v.newPassword });
    nav('/login');
  }, 'Password changed. Sign in with your new password.');
  return (
    <AuthLayout title="Choose a new password">
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <Field label="New password" error={f.errors.newPassword} help="At least 8 characters.">
          <Input {...f.bind('newPassword')} type="password" autoComplete="new-password" />
        </Field>
        <Field label="Confirm new password">
          <Input {...f.bind('confirm')} type="password" autoComplete="new-password" />
        </Field>
        <Button type="submit" className="w-full" loading={f.submitting}>Set password</Button>
      </form>
    </AuthLayout>
  );
}

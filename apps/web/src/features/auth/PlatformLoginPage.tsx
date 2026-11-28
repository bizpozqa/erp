import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Button, Field, Input } from '../../components/ui';
import { api } from '../../lib/api';
import { useForm } from '../../lib/form';
import { AuthLayout } from './AuthLayout';

export function PlatformLoginPage() {
  const qc = useQueryClient();
  const f = useForm({ email: '', password: '' });
  const onSubmit = f.submit(async (v) => {
    await api.post('/api/auth/platform/login', v);
    await qc.invalidateQueries({ queryKey: ['me'] });
  });
  return (
    <AuthLayout title="Platform administration" subtitle="For SaaS owner staff only." footer={<Link to="/login" className="hover:text-slate-700">Company user sign in</Link>}>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <Field label="Email" error={f.errors.email}>
          <Input {...f.bind('email')} type="email" autoComplete="username" required />
        </Field>
        <Field label="Password" error={f.errors.password}>
          <Input {...f.bind('password')} type="password" autoComplete="current-password" required />
        </Field>
        <Button type="submit" className="w-full" loading={f.submitting}>Sign in</Button>
      </form>
    </AuthLayout>
  );
}

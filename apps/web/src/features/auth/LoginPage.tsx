import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Button, Field, Input } from '../../components/ui';
import { api } from '../../lib/api';
import { useForm } from '../../lib/form';
import { PUBLIC_SITE } from '../../lib/site';
import { AuthLayout } from './AuthLayout';

const REMEMBER = 'biz.companyCode';

export function LoginPage() {
  const qc = useQueryClient();
  const f = useForm({ companyCode: localStorageGet(REMEMBER), identifier: '', password: '' });
  const onSubmit = f.submit(async (v) => {
    await api.post('/api/auth/login', v);
    localStorageSet(REMEMBER, v.companyCode);
    await qc.invalidateQueries({ queryKey: ['me'] });
  });
  return (
    <AuthLayout title="Sign in" subtitle="Use your company code and your username or email." footer={!PUBLIC_SITE ? <Link to="/admin/login" className="hover:text-slate-700">Platform administrator sign in</Link> : <>New here? <Link to="/signup" className="font-medium text-brand-600 hover:underline">Create an account</Link><span className="mx-2">·</span><Link to="/" className="hover:text-slate-700">Home</Link><span className="mx-2">·</span><Link to="/admin/login" className="hover:text-slate-700">Admin</Link></>}>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <Field label="Company code" error={f.errors.companyCode}>
          <Input {...f.bind('companyCode')} autoComplete="organization" placeholder="e.g. ACME" autoCapitalize="characters" required />
        </Field>
        <Field label="Username or email" error={f.errors.identifier}>
          <Input {...f.bind('identifier')} autoComplete="username" required />
        </Field>
        <Field label="Password" error={f.errors.password}>
          <Input {...f.bind('password')} type="password" autoComplete="current-password" required />
        </Field>
        <div className="flex justify-end">
          <Link to="/forgot-password" className="text-sm text-brand-600 hover:underline">Forgot password?</Link>
        </div>
        <Button type="submit" className="w-full" loading={f.submitting}>Sign in</Button>
      </form>
    </AuthLayout>
  );
}

function localStorageGet(k: string) {
  try {
    return localStorage.getItem(k) ?? '';
  } catch {
    return '';
  }
}
function localStorageSet(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* ignore */
  }
}

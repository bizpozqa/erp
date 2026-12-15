/** Self-service sign up: enter details -> verify email link -> set password -> signed in. */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MailCheck } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Button, Field, Input, Spinner } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { useForm } from '../../lib/form';
import { SiteCard } from './SiteLayout';

export function SignupPage() {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const f = useForm({ businessName: '', fullName: '', email: '', phone: '' });
  const onSubmit = f.submit(async (v) => {
    await api.post('/api/public/signup', v);
    setSentTo(v.email.trim());
  });

  if (sentTo) {
    return (
      <SiteCard title="Check your email" footer={<>Wrong email? <button type="button" className="text-brand-600 hover:underline" onClick={() => setSentTo(null)}>Start again</button></>}>
        <div className="flex flex-col items-center text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 text-brand-600"><MailCheck className="h-7 w-7" /></span>
          <p className="mt-4 text-sm text-slate-600">
            We sent a verification link to <strong className="text-slate-900">{sentTo}</strong>. Open it within 24 hours to verify your email and set your password.
          </p>
          <p className="mt-3 text-xs text-slate-500">Can't find it? Check your spam or junk folder.</p>
        </div>
      </SiteCard>
    );
  }

  return (
    <SiteCard
      title="Create your account"
      subtitle="Start your free trial. No credit card needed."
      footer={<>Already have an account? <Link to="/login" className="text-brand-600 hover:underline">Sign in</Link> · <Link to="/forgot-password" className="text-brand-600 hover:underline">Forgot password?</Link></>}
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <Field label="Business name" error={f.errors.businessName} required>
          <Input {...f.bind('businessName')} autoComplete="organization" placeholder="e.g. Glow Salon" />
        </Field>
        <Field label="Your name" error={f.errors.fullName} required>
          <Input {...f.bind('fullName')} autoComplete="name" />
        </Field>
        <Field label="Email" error={f.errors.email} required help="We'll send a link here to verify it.">
          <Input {...f.bind('email')} type="email" autoComplete="email" />
        </Field>
        <Field label="Phone" error={f.errors.phone}>
          <Input {...f.bind('phone')} type="tel" autoComplete="tel" />
        </Field>
        <Button type="submit" className="w-full" loading={f.submitting}>Sign up</Button>
        <p className="text-center text-xs text-slate-500">By signing up you agree to be contacted about your account.</p>
      </form>
    </SiteCard>
  );
}

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const nav = useNavigate();
  const qc = useQueryClient();
  const [done, setDone] = useState<string | null>(null);
  const check = useQuery({
    queryKey: ['signup-verify', token],
    queryFn: () => api.get<{ email: string; fullName: string; businessName: string }>('/api/public/signup/verify', { token }),
    enabled: token.length >= 20,
    retry: false,
  });
  const f = useForm({ password: '', confirm: '' });
  const onSubmit = f.submit(async (v) => {
    if (v.password !== v.confirm) throw new ApiError(400, 'MISMATCH', 'Passwords do not match.', { confirm: 'Passwords do not match' });
    const r = await api.post<{ companyCode: string }>('/api/public/signup/complete', { token, password: v.password });
    setDone(r.companyCode);
  });

  if (done) {
    return (
      <SiteCard title="Your account is ready">
        <Alert tone="success">Your email is verified and your password is set.</Alert>
        <div className="mt-4 rounded-xl bg-slate-50 p-4 text-center">
          <p className="text-xs uppercase tracking-wide text-slate-500">Your company code</p>
          <p className="mt-1 text-2xl font-bold tracking-wider text-slate-900">{done}</p>
          <p className="mt-2 text-xs text-slate-500">You'll use this code with your email and password to sign in. We've also emailed it to you.</p>
        </div>
        <Button
          className="mt-6 w-full"
          onClick={async () => {
            await qc.invalidateQueries({ queryKey: ['me'] });
            nav('/', { replace: true });
          }}
        >
          Go to my dashboard
        </Button>
      </SiteCard>
    );
  }

  if (token.length < 20 || check.isError) {
    return (
      <SiteCard title="Link expired or invalid" footer={<Link to="/login" className="text-brand-600 hover:underline">Sign in</Link>}>
        <p className="text-sm text-slate-600">
          {check.error instanceof ApiError ? check.error.message : 'This verification link is invalid or has expired.'}
        </p>
        <Link to="/signup" className="btn-primary mt-6 w-full">Sign up again</Link>
      </SiteCard>
    );
  }
  if (check.isLoading || !check.data) return <SiteCard title="Verifying your email…"><Spinner /></SiteCard>;

  return (
    <SiteCard title="Set your password" subtitle={<>Email verified for <strong className="text-slate-700">{check.data.email}</strong> ({check.data.businessName}).</>}>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <Field label="Password" error={f.errors.password} help="At least 8 characters." required>
          <Input {...f.bind('password')} type="password" autoComplete="new-password" />
        </Field>
        <Field label="Confirm password" error={f.errors.confirm} required>
          <Input {...f.bind('confirm')} type="password" autoComplete="new-password" />
        </Field>
        <Button type="submit" className="w-full" loading={f.submitting}>Create my account</Button>
      </form>
    </SiteCard>
  );
}

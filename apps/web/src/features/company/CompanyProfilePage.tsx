import { P } from '@biz/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Button, Card, DetailList, ErrorState, Field, Input, PageHeader, Spinner, StatusBadge, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { act, useForm } from '../../lib/form';
import { fmtDate } from '../../lib/format';
import { CURRENCIES, TIMEZONES } from '../../lib/options';

export function CompanyProfilePage() {
  const { can, refresh } = useAuth();
  const qc = useQueryClient();
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['company'], queryFn: () => api.get('/api/company') });
  const editable = can(P.company.edit);
  const fileRef = useRef<HTMLInputElement>(null);
  const f = useForm({ name: '', contactPerson: '', phone: '', email: '', address: '', country: '', currency: 'USD', timezone: 'UTC', notes: '' });
  useEffect(() => {
    if (data) f.setValues({ name: data.name, contactPerson: data.contactPerson ?? '', phone: data.phone ?? '', email: data.email ?? '', address: data.address ?? '', country: data.country ?? '', currency: data.currency, timezone: data.timezone, notes: data.notes ?? '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  if (isLoading) return <Spinner />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;

  const save = f.submit(async (v) => {
    await api.put('/api/company', v);
    await qc.invalidateQueries({ queryKey: ['company'] });
    await refresh();
  }, 'Company profile saved');

  const uploadLogo = async (file?: File) => {
    if (!file) return;
    await act(async () => {
      await api.upload('/api/company/logo', file);
      await qc.invalidateQueries({ queryKey: ['company'] });
      await refresh();
    }, 'Logo updated');
  };

  return (
    <div>
      <PageHeader title="Company profile" description="Your business details, shown across the platform." />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="space-y-4">
          <Card title="Logo">
            <div className="flex items-center gap-4">
              {data.logoUrl ? <img src={data.logoUrl} alt="Company logo" className="h-16 w-16 rounded-xl object-cover" /> : <span className="flex h-16 w-16 items-center justify-center rounded-xl bg-brand-600 text-2xl font-bold text-white">{data.name[0]}</span>}
              {editable && (
                <>
                  <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => uploadLogo(e.target.files?.[0])} />
                  <Button variant="secondary" size="sm" icon={<Upload className="h-4 w-4" />} onClick={() => fileRef.current?.click()}>Upload</Button>
                </>
              )}
            </div>
            <p className="mt-2 text-xs text-slate-500">PNG, JPG or WebP, up to 2 MB.</p>
          </Card>
          <Card title="Account">
            <DetailList
              items={[
                { label: 'Company code', value: <span className="font-mono">{data.code}</span> },
                { label: 'Status', value: <StatusBadge status={data.status} /> },
                { label: 'Registered', value: fmtDate(data.registeredAt) },
                { label: 'Plan', value: data.subscription?.planName ?? '—' },
                { label: 'Subscription', value: data.subscription ? <StatusBadge status={data.subscription.status} /> : '—' },
                { label: 'Expires', value: fmtDate(data.subscription?.expiresAt) },
              ]}
            />
          </Card>
        </div>
        <Card title="Details" className="lg:col-span-2">
          <form onSubmit={save} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Company name" required error={f.errors.name} className="sm:col-span-2"><Input {...f.bind('name')} disabled={!editable} /></Field>
            <Field label="Contact person" error={f.errors.contactPerson}><Input {...f.bind('contactPerson')} disabled={!editable} /></Field>
            <Field label="Phone" error={f.errors.phone}><Input {...f.bind('phone')} disabled={!editable} /></Field>
            <Field label="Email" error={f.errors.email}><Input {...f.bind('email')} type="email" disabled={!editable} /></Field>
            <Field label="Country" error={f.errors.country}><Input {...f.bind('country')} disabled={!editable} /></Field>
            <Field label="Address" error={f.errors.address} className="sm:col-span-2"><Textarea {...f.bind('address')} disabled={!editable} /></Field>
            <Field label="Currency" error={f.errors.currency}>
              <select className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm disabled:bg-slate-50" {...f.bind('currency')} disabled={!editable}>
                {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </Field>
            <Field label="Time zone" error={f.errors.timezone}>
              <select className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm disabled:bg-slate-50" {...f.bind('timezone')} disabled={!editable}>
                {TIMEZONES.map((t) => <option key={t}>{t}</option>)}
              </select>
            </Field>
            <Field label="Notes" error={f.errors.notes} className="sm:col-span-2"><Textarea {...f.bind('notes')} disabled={!editable} /></Field>
            {editable && <div className="sm:col-span-2"><Button type="submit" loading={f.submitting}>Save changes</Button></div>}
          </form>
        </Card>
      </div>
    </div>
  );
}

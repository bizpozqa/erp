import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Button, Card, Field, Input, PageHeader, Select, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import { useForm } from '../../lib/form';
import { CURRENCIES, TIMEZONES } from '../../lib/options';

export function TenantCreatePage() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const plans = useQuery({ queryKey: ['platform', 'plans'], queryFn: () => api.get('/api/platform/plans') });
  const f = useForm({
    name: '', code: '', contactPerson: '', phone: '', email: '', address: '', country: '', currency: 'QAR', timezone: 'Asia/Qatar', notes: '',
    planId: '', subscriptionStatus: 'trial', billingCycle: 'monthly', ownerFullName: '', ownerUsername: '', ownerEmail: '', ownerPassword: '',
  });
  const e = (k: string) => f.errors[k] ?? f.errors[`owner.${k.replace('owner', '').replace(/^./, (c) => c.toLowerCase())}`];
  const save = f.submit(async (v) => {
    const { ownerFullName, ownerUsername, ownerEmail, ownerPassword, ...rest } = v;
    const t = await api.post('/api/platform/tenants', { ...rest, planId: v.planId || plans.data?.items[0]?.id, owner: { fullName: ownerFullName, username: ownerUsername, email: ownerEmail, password: ownerPassword } });
    await qc.invalidateQueries({ queryKey: ['platform'] });
    nav(`/admin/tenants/${t.id}`);
  }, 'Company created');
  return (
    <div className="max-w-4xl">
      <PageHeader title="Create new company" description="Sets up the company, its subscription, starter roles, a main branch and the owner account." />
      <form onSubmit={save} className="space-y-4">
        <Card title="Company">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Company name" required error={e('name')}><Input {...f.bind('name')} /></Field>
            <Field label="Company code" required error={e('code')} help="Users type this to sign in. Letters and numbers."><Input {...f.bind('code')} /></Field>
            <Field label="Contact person" error={e('contactPerson')}><Input {...f.bind('contactPerson')} /></Field>
            <Field label="Phone" error={e('phone')}><Input {...f.bind('phone')} /></Field>
            <Field label="Email" error={e('email')}><Input {...f.bind('email')} type="email" /></Field>
            <Field label="Country" error={e('country')}><Input {...f.bind('country')} /></Field>
            <Field label="Address" className="sm:col-span-2" error={e('address')}><Textarea {...f.bind('address')} /></Field>
            <Field label="Currency"><Select {...f.bind('currency')}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
            <Field label="Time zone"><Select {...f.bind('timezone')}>{TIMEZONES.map((t) => <option key={t}>{t}</option>)}</Select></Field>
            <Field label="Notes" className="sm:col-span-2"><Textarea {...f.bind('notes')} /></Field>
          </div>
        </Card>
        <Card title="Subscription">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="Plan" required error={e('planId')}>
              <Select {...f.bind('planId')}>
                <option value="">Choose a plan</option>
                {plans.data?.items.filter((p: any) => p.status === 'active').map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            </Field>
            <Field label="Start as"><Select {...f.bind('subscriptionStatus')}><option value="trial">Trial</option><option value="active">Active (paid)</option></Select></Field>
            <Field label="Billing cycle"><Select {...f.bind('billingCycle')}><option value="monthly">Monthly</option><option value="annual">Annual</option></Select></Field>
          </div>
        </Card>
        <Card title="Company owner (administrator)">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Full name" required error={e('ownerFullName')}><Input {...f.bind('ownerFullName')} /></Field>
            <Field label="Username" required error={e('ownerUsername')}><Input {...f.bind('ownerUsername')} autoComplete="off" /></Field>
            <Field label="Email" required error={e('ownerEmail')}><Input {...f.bind('ownerEmail')} type="email" /></Field>
            <Field label="Initial password" required error={e('ownerPassword')}><Input {...f.bind('ownerPassword')} type="password" autoComplete="new-password" /></Field>
          </div>
        </Card>
        <div className="flex gap-2">
          <Button type="submit" loading={f.submitting}>Create company</Button>
          <Button variant="secondary" onClick={() => nav('/admin/tenants')}>Cancel</Button>
        </div>
      </form>
    </div>
  );
}

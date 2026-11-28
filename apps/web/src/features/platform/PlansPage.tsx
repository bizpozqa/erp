import { PLATFORM_PERMISSIONS as PP } from '@biz/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge, Button, Card, Checkbox, ErrorState, Field, Input, Modal, PageHeader, Select, Spinner, StatusBadge, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useForm } from '../../lib/form';
import { fmtMoney } from '../../lib/format';

const empty = { name: '', code: '', description: '', monthlyPrice: '0', annualPrice: '0', maxBranches: '1', maxUsers: '5', trialDays: '14', durationMonths: '1', status: 'active', moduleKeys: [] as string[] };

function PlanModal({ plan, open, onClose, modules }: { plan: any; open: boolean; onClose: () => void; modules: { key: string; name: string; status: string }[] }) {
  const qc = useQueryClient();
  const f = useForm(empty);
  useEffect(() => {
    if (open) f.setValues(plan ? { ...empty, ...Object.fromEntries(Object.entries(plan).map(([k, v]) => [k, Array.isArray(v) ? v : v == null ? '' : String(v)])) } as typeof empty : empty);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, plan]);
  const save = f.submit(async (v) => {
    if (plan) await api.put(`/api/platform/plans/${plan.id}`, v);
    else await api.post('/api/platform/plans', v);
    await qc.invalidateQueries({ queryKey: ['platform', 'plans'] });
    onClose();
  }, 'Plan saved');
  const num = (k: keyof typeof empty, label: string) => <Field label={label} error={f.errors[k]}><Input type="number" min={0} {...f.bind(k)} /></Field>;
  return (
    <Modal open={open} onClose={onClose} title={plan ? `Edit ${plan.name}` : 'New plan'} size="lg" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={() => save()} loading={f.submitting}>Save</Button></>}>
      <form onSubmit={save} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Plan name" required error={f.errors.name}><Input {...f.bind('name')} /></Field>
        <Field label="Plan code" required error={f.errors.code}><Input {...f.bind('code')} /></Field>
        <Field label="Description" className="sm:col-span-2"><Textarea {...f.bind('description')} /></Field>
        {num('monthlyPrice', 'Monthly price (USD)')}
        {num('annualPrice', 'Annual price (USD)')}
        {num('maxBranches', 'Maximum branches')}
        {num('maxUsers', 'Maximum users')}
        {num('trialDays', 'Trial period (days)')}
        {num('durationMonths', 'Subscription duration (months)')}
        <Field label="Status"><Select {...f.bind('status')}><option value="active">Active</option><option value="inactive">Inactive</option></Select></Field>
        <fieldset className="sm:col-span-2">
          <legend className="mb-2 text-sm font-medium text-slate-700">Enabled modules</legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {modules.map((m) => (
              <Checkbox key={m.key} label={m.name} description={m.status === 'coming_soon' ? 'Coming soon' : undefined} checked={f.values.moduleKeys.includes(m.key)} onChange={(on) => f.set('moduleKeys', on ? [...f.values.moduleKeys, m.key] : f.values.moduleKeys.filter((k) => k !== m.key))} />
            ))}
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}

export function PlansPage() {
  const { can } = useAuth();
  const [editing, setEditing] = useState<any>(undefined);
  const q = useQuery({ queryKey: ['platform', 'plans'], queryFn: () => api.get('/api/platform/plans') });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={q.refetch} />;
  const names = Object.fromEntries(q.data.availableModules.map((m: any) => [m.key, m.name]));
  return (
    <div>
      <PageHeader title="Plans & packages" description="What each plan costs, its limits and the modules it includes." actions={can(PP.plansManage) && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing(null)}>New plan</Button>} />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {q.data.items.map((p: any) => (
          <Card key={p.id} title={<span className="flex items-center gap-2">{p.name} <StatusBadge status={p.status} /></span>} actions={can(PP.plansManage) && <Button size="sm" variant="ghost" onClick={() => setEditing(p)}>Edit</Button>}>
            <p className="text-2xl font-semibold">{fmtMoney(p.monthlyPrice)}<span className="text-sm font-normal text-slate-500"> / month</span></p>
            <p className="text-sm text-slate-500">{fmtMoney(p.annualPrice)} / year · code <span className="font-mono">{p.code}</span></p>
            <p className="mt-3 text-sm text-slate-600">{p.description}</p>
            <ul className="mt-3 space-y-1 text-sm text-slate-700">
              <li>Up to {p.maxBranches} branches and {p.maxUsers} users</li>
              <li>{p.trialDays}-day trial, {p.durationMonths}-month term</li>
              <li>{p.tenantCount} companies on this plan</li>
            </ul>
            <div className="mt-3 flex flex-wrap gap-1">{p.moduleKeys.length ? p.moduleKeys.map((k: string) => <Badge key={k} tone="blue">{names[k] ?? k}</Badge>) : <span className="text-xs text-slate-400">Core platform only</span>}</div>
          </Card>
        ))}
      </div>
      <PlanModal plan={editing} open={editing !== undefined} onClose={() => setEditing(undefined)} modules={q.data.availableModules} />
    </div>
  );
}

import { useQuery } from '@tanstack/react-query';
import { Card, DataTable, DetailList, ErrorState, PageHeader, Spinner, StatusBadge } from '../../components/ui';
import { Icon } from '../../layout/icons';
import { api } from '../../lib/api';
import { useTenantMe } from '../../lib/auth';
import { fmtDate, fmtMoney, titleCase } from '../../lib/format';

const useSub = () => useQuery({ queryKey: ['subscription'], queryFn: () => api.get('/api/subscription') });

function Usage({ label, used, max }: { label: string; used: number; max: number }) {
  const pct = Math.min(100, Math.round((used / max) * 100));
  return (
    <div>
      <div className="mb-1 flex justify-between text-sm"><span className="text-slate-600">{label}</span><span className="font-medium">{used} / {max}</span></div>
      <div className="h-2 rounded-full bg-slate-100"><div className={`h-2 rounded-full ${pct >= 90 ? 'bg-amber-500' : 'bg-brand-500'}`} style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

export function CurrentPlanPage() {
  const me = useTenantMe();
  const { data, isLoading, error, refetch } = useSub();
  if (isLoading) return <Spinner />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const plan = data.plan;
  return (
    <div>
      <PageHeader title="Current plan" description="Plan changes and renewals are handled by the platform team for now." />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="Plan" className="lg:col-span-2">
          {plan ? (
            <>
              <div className="flex flex-wrap items-baseline gap-3">
                <p className="text-2xl font-semibold text-slate-900">{plan.name}</p>
                <StatusBadge status={data.status} />
              </div>
              <p className="mt-1 text-sm text-slate-500">{plan.description}</p>
              <p className="mt-3 text-sm text-slate-700">{fmtMoney(plan.monthlyPrice, me.tenant.currency === 'USD' ? 'USD' : 'USD')} / month · {fmtMoney(plan.annualPrice)} / year</p>
              <h3 className="mb-2 mt-5 text-sm font-semibold text-slate-700">Included modules</h3>
              <ul className="flex flex-wrap gap-2">
                <li className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-sm"><Icon name="LayoutGrid" /> Core Platform</li>
                {data.modules.map((m: any) => <li key={m.key} className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-sm"><Icon name={m.icon} /> {m.name}</li>)}
              </ul>
            </>
          ) : <p className="text-sm text-slate-500">No plan assigned.</p>}
        </Card>
        <Card title="Usage">
          {plan && (
            <div className="space-y-4">
              <Usage label="Branches" used={data.usage.branches} max={plan.maxBranches} />
              <Usage label="Users" used={data.usage.users} max={plan.maxUsers} />
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

export function SubscriptionDetailsPage() {
  const { data, isLoading, error, refetch } = useSub();
  if (isLoading) return <Spinner />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const s = data.subscription;
  return (
    <div>
      <PageHeader title="Subscription details" />
      <Card title="Current subscription" className="mb-4">
        {s ? (
          <DetailList
            items={[
              { label: 'Status', value: <StatusBadge status={data.status} /> },
              { label: 'Plan', value: data.plan?.name },
              { label: 'Billing cycle', value: titleCase(s.billingCycle) },
              { label: 'Started', value: fmtDate(s.currentPeriodStart) },
              { label: s.status === 'trial' ? 'Trial ends' : 'Renews / expires', value: fmtDate(s.trialEndsAt ?? s.currentPeriodEnd) },
              { label: 'Payment method', value: 'Not set up yet (managed by the platform team)' },
            ]}
          />
        ) : <p className="text-sm text-slate-500">No subscription.</p>}
      </Card>
      <Card title="History" padded={false}>
        <DataTable
          rows={data.history}
          rowKey={(r: any) => r.id}
          columns={[
            { key: 'plan', header: 'Plan', cell: (r: any) => r.planName },
            { key: 'status', header: 'Status', cell: (r: any) => <StatusBadge status={r.status} /> },
            { key: 'cycle', header: 'Cycle', cell: (r: any) => titleCase(r.billingCycle), hideOnMobile: true },
            { key: 'period', header: 'Period', cell: (r: any) => `${fmtDate(r.start)} – ${fmtDate(r.end)}` },
            { key: 'current', header: '', cell: (r: any) => (r.isCurrent ? <span className="text-xs text-brand-600">Current</span> : null) },
          ]}
        />
      </Card>
    </div>
  );
}

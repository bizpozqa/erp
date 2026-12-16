/** Company dashboard: placeholder widgets backed by real counts for the user's scope. */
import { useQuery } from '@tanstack/react-query';
import { Boxes, Building2, CreditCard, Users } from 'lucide-react';
import { POS } from '@biz/shared';
import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { Link, useSearchParams } from 'react-router-dom';
import { Card, EmptyState, ErrorState, PageHeader, Skeleton, StatCard, StatusBadge } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth, useTenantMe } from '../../lib/auth';
import { fmtDateTime } from '../../lib/format';
import { BarChart } from './BarChart';
import { SalesDashboard } from './SalesDashboard';
import { ShiftsDashboard } from './ShiftsDashboard';

const PHONE = '(max-width: 767px)';
function usePhone() {
  const [phone, setPhone] = useState(() => window.matchMedia(PHONE).matches);
  useEffect(() => {
    const m = window.matchMedia(PHONE);
    const on = () => setPhone(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return phone;
}

/** On a phone, owners and managers (anyone who sees POS reports) get the cashier shifts view. */
export function DashboardPage() {
  const { can } = useAuth();
  const phone = usePhone();
  if (!can(POS.reports)) return <CompanyDashboard />;
  return phone ? <ShiftsDashboard /> : <CompanyDashboard salesTab />;
}

/** On desktop, people who see POS reports get two tabs: Overview, and Sales & shifts (the phone dashboard, laid out wide). */
function DashboardTabs({ tab, onTab }: { tab: string; onTab: (t: string) => void }) {
  return (
    <nav className="mb-5 flex gap-1 border-b border-slate-200">
      {[['overview', 'Overview'], ['sales', 'Sales & shifts']].map(([k, label]) => (
        <button key={k} type="button" onClick={() => onTab(k)}
          className={clsx('whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium', tab === k ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-700')}>
          {label}
        </button>
      ))}
    </nav>
  );
}

function CompanyDashboard({ salesTab = false }: { salesTab?: boolean }) {
  const [params, setParams] = useSearchParams();
  const tab = salesTab && params.get('tab') === 'sales' ? 'sales' : 'overview';
  const onTab = (t: string) => setParams(t === 'sales' ? { tab: 'sales' } : {}, { replace: true });
  const me = useTenantMe();
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['dashboard', me.activeBranchId], queryFn: () => api.get('/api/dashboard'), enabled: tab === 'overview' });
  const header = <PageHeader title={`Welcome, ${me.user.fullName.split(' ')[0]}`} description={`${me.tenant.name}${me.branches.find((b) => b.id === me.activeBranchId) ? ` · ${me.branches.find((b) => b.id === me.activeBranchId)!.name}` : ''}`} />;
  if (tab === 'sales') return <div>{header}<DashboardTabs tab={tab} onTab={onTab} /><SalesDashboard /></div>;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const c = data?.cards;
  return (
    <div>
      {header}
      {salesTab && <DashboardTabs tab={tab} onTab={onTab} />}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {isLoading ? (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28 w-full rounded-xl" />)
        ) : (
          <>
            <StatCard label={me.allBranches ? 'Total branches' : 'Your branches'} value={c.totalBranches} hint={`${c.activeBranches} active`} icon={<Building2 className="h-5 w-5" />} />
            <StatCard label={me.allBranches ? 'Total users' : 'Users in your branches'} value={c.totalUsers} hint={`${c.activeUsers} active`} icon={<Users className="h-5 w-5" />} />
            <StatCard label="Active modules" value={c.activeModules} hint="Including the core platform" icon={<Boxes className="h-5 w-5" />} />
            <StatCard label="Subscription" value={<StatusBadge status={c.subscriptionStatus} />} hint={<Link to="/subscription/plan" className="text-brand-600 hover:underline">View plan</Link>} icon={<CreditCard className="h-5 w-5" />} />
          </>
        )}
      </div>

      <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="Sign-ins, last 14 days" className="lg:col-span-2">
          {isLoading ? <Skeleton className="h-48 w-full" /> : data.loginsByDay ? <BarChart data={data.loginsByDay} /> : <EmptyState title="Chart hidden" description="You need login history access to see this chart." />}
        </Card>
        <Card title="Recent activity" padded={false}>
          {isLoading ? (
            <div className="space-y-3 p-4"><Skeleton /><Skeleton /><Skeleton /></div>
          ) : data.recentActivity.length ? (
            <ul className="divide-y divide-slate-100">
              {data.recentActivity.map((a: any) => (
                <li key={a.id} className="px-4 py-3">
                  <p className="text-sm text-slate-800">{a.summary}</p>
                  <p className="mt-0.5 text-xs text-slate-500">{a.actorName} · {fmtDateTime(a.createdAt)}</p>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No activity to show" description="Changes made in your company appear here." />
          )}
        </Card>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
        {['Sales overview', 'Stock alerts', 'Finance summary'].map((t) => (
          <Card key={t} title={t}>
            <EmptyState title="Coming with business modules" description="This widget fills in when its module is added." />
          </Card>
        ))}
      </div>
    </div>
  );
}

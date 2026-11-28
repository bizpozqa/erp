import { useQuery } from '@tanstack/react-query';
import { Ban, Building2, CheckCircle2, CreditCard, Timer, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card, DataTable, ErrorState, PageHeader, Skeleton, StatCard, StatusBadge } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDate } from '../../lib/format';
import { BarChart } from '../dashboard/BarChart';

export function PlatformDashboardPage() {
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['platform', 'dashboard'], queryFn: () => api.get('/api/platform/dashboard') });
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const c = data?.cards;
  const cards = c && [
    { label: 'Total companies', value: c.totalCompanies, icon: <Building2 className="h-5 w-5" /> },
    { label: 'Active companies', value: c.activeCompanies, icon: <CheckCircle2 className="h-5 w-5" /> },
    { label: 'Suspended companies', value: c.suspendedCompanies, icon: <Ban className="h-5 w-5" /> },
    { label: 'Total users', value: c.totalUsers, icon: <Users className="h-5 w-5" /> },
    { label: 'Active subscriptions', value: c.activeSubscriptions, hint: `${c.trialSubscriptions} on trial`, icon: <CreditCard className="h-5 w-5" /> },
    { label: 'Expired subscriptions', value: c.expiredSubscriptions, icon: <Timer className="h-5 w-5" /> },
  ];
  return (
    <div>
      <PageHeader title="Platform dashboard" description="All companies on the platform at a glance." />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {isLoading ? Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-28 w-full rounded-xl" />) : cards!.map((k: any) => <StatCard key={k.label} {...k} />)}
      </div>
      <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card title="New companies per month">
          {isLoading ? <Skeleton className="h-48 w-full" /> : <BarChart data={data.growth.map((g: any) => ({ day: `${g.month}-01`, count: g.count }))} />}
        </Card>
        <Card title="Recently created companies" padded={false} actions={<Link to="/admin/tenants" className="text-sm text-brand-600 hover:underline">View all</Link>}>
          <DataTable rows={data?.recentTenants} loading={isLoading} rowKey={(r: any) => r.id} columns={[
            { key: 'name', header: 'Company', cell: (r: any) => <Link to={`/admin/tenants/${r.id}`} className="font-medium hover:underline">{r.name}</Link> },
            { key: 'code', header: 'Code', cell: (r: any) => <span className="font-mono text-xs">{r.code}</span> },
            { key: 'status', header: 'Status', cell: (r: any) => <StatusBadge status={r.status} /> },
            { key: 'created', header: 'Created', cell: (r: any) => fmtDate(r.createdAt), hideOnMobile: true },
          ]} />
        </Card>
      </div>
    </div>
  );
}

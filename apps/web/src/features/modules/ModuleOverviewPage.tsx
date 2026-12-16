import { useQuery } from '@tanstack/react-query';
import { Card, ErrorState, PageHeader, Spinner, StatusBadge, Badge } from '../../components/ui';
import { Icon } from '../../layout/icons';
import { api } from '../../lib/api';
import { titleCase } from '../../lib/format';

export interface ModuleRow {
  key: string; name: string; icon: string; description: string; category: string; status: string; version: string; placeholder: boolean;
  branchScoped: boolean; tenantAvailable: boolean; permissionCount: number; includedInPlan: boolean; enabled: boolean; tenantEnabled: boolean;
  restrictToBranches: boolean; branchIds: string[];
}

export function useModules() {
  return useQuery({ queryKey: ['modules'], queryFn: () => api.get<{ items: ModuleRow[] }>('/api/modules') });
}

export function ModuleOverviewPage() {
  const { data, isLoading, error, refetch } = useModules();
  if (isLoading) return <Spinner />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const groups = ['active', 'available', 'upcoming'] as const;
  const bucket = (m: ModuleRow) => (m.enabled ? 'active' : m.tenantAvailable ? 'available' : 'upcoming');
  const labels = { active: 'Active in your company', available: 'Available', upcoming: 'Coming soon' };
  return (
    <div>
      <PageHeader title="Apps" description="Apps available to your company. New ones appear here as they are released. Switch them on under Module Configuration." />
      {groups.map((g) => {
        const items = data!.items.filter((m) => bucket(m) === g);
        if (!items.length) return null;
        return (
          <section key={g} className="mb-6">
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">{labels[g]}</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {items.map((m) => (
                <Card key={m.key}>
                  <div className="flex items-start gap-3">
                    <span className="rounded-lg bg-slate-100 p-2 text-slate-600"><Icon name={m.icon} className="h-5 w-5" /></span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-medium text-slate-900">{m.name}</p>
                        <StatusBadge status={m.status} />
                      </div>
                      <p className="mt-1 text-sm text-slate-500">{m.description}</p>
                      <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
                        <Badge>{titleCase(m.category)}</Badge>
                        <Badge>v{m.version}</Badge>
                        {m.branchScoped && <Badge>Per branch</Badge>}
                        {!m.includedInPlan && m.tenantAvailable && <Badge tone="amber">Not in your plan</Badge>}
                        {m.placeholder && <Badge tone="slate">Placeholder</Badge>}
                      </div>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

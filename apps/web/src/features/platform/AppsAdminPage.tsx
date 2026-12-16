/**
 * Platform admin "Apps" page: every app the platform offers. Activating an app makes it show
 * on each company's Apps page, where its store admin can switch it on (if their plan includes it).
 */
import { PLATFORM_PERMISSIONS as PP } from '@biz/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Card, ErrorState, PageHeader, Spinner, StatusBadge, Switch } from '../../components/ui';
import { Icon } from '../../layout/icons';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { act } from '../../lib/form';
import { titleCase } from '../../lib/format';

interface AppRow {
  key: string; name: string; icon: string; description: string; category: string; status: string; version: string;
  placeholder: boolean; core: boolean; active: boolean; planCount: number; companyCount: number;
}

export function AppsAdminPage() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['platform', 'apps'], queryFn: () => api.get<{ items: AppRow[] }>('/api/platform/apps') });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={q.refetch} />;
  const manage = can(PP.appsManage);
  const toggle = (a: AppRow, active: boolean) =>
    act(async () => {
      await api.put(`/api/platform/apps/${a.key}`, { active });
      await qc.invalidateQueries({ queryKey: ['platform', 'apps'] });
    }, `${a.name} ${active ? 'activated' : 'deactivated'}`);
  const items = q.data!.items;
  const activeCount = items.filter((a) => a.active).length;
  return (
    <div>
      <PageHeader
        title="Apps"
        description={`All apps on the platform. Active apps appear on every company's Apps page, where the store admin can switch them on. ${activeCount} of ${items.length} active.`}
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {items.map((a) => (
          <Card key={a.key} className={a.active ? '' : 'opacity-80'}>
            <div className="flex items-start gap-3">
              <span className={`rounded-lg p-2 ${a.active ? 'bg-brand-50 text-brand-700' : 'bg-slate-100 text-slate-500'}`}><Icon name={a.icon} className="h-5 w-5" /></span>
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium text-slate-900">{a.name}</p>
                    <StatusBadge status={a.status} />
                  </div>
                  <Switch label={`${a.active ? 'Deactivate' : 'Activate'} ${a.name}`} checked={a.active} disabled={!manage || a.core} onChange={(on) => toggle(a, on)} />
                </div>
                <p className="mt-1 text-sm text-slate-500">{a.description}</p>
                <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
                  {a.active ? <Badge tone="green">Active</Badge> : <Badge tone="slate">Inactive</Badge>}
                  <Badge>{titleCase(a.category)}</Badge>
                  <Badge>v{a.version}</Badge>
                  {a.placeholder && <Badge tone="slate">Placeholder</Badge>}
                </div>
                {!a.core && (
                  <p className="mt-2 text-xs text-slate-500">
                    In {a.planCount} plan{a.planCount === 1 ? '' : 's'} · switched on by {a.companyCount} compan{a.companyCount === 1 ? 'y' : 'ies'}
                  </p>
                )}
                {a.core && <p className="mt-2 text-xs text-slate-500">Always active.</p>}
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

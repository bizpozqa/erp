import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Badge, Button, Card, Checkbox, ErrorState, Modal, PageHeader, Spinner, StatusBadge, Switch } from '../../components/ui';
import { Icon } from '../../layout/icons';
import { api } from '../../lib/api';
import { useAuth, useTenantMe } from '../../lib/auth';
import { act } from '../../lib/form';
import { useModules, type ModuleRow } from './ModuleOverviewPage';

export function ModuleConfigPage() {
  const { data, isLoading, error, refetch } = useModules();
  const { refresh } = useAuth();
  const me = useTenantMe();
  const qc = useQueryClient();
  const [branchFor, setBranchFor] = useState<ModuleRow | null>(null);
  const [branchIds, setBranchIds] = useState<string[]>([]);
  if (isLoading) return <Spinner />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;

  const update = (m: ModuleRow, body: { enabled: boolean; branchIds?: string[] }) =>
    act(async () => {
      await api.put(`/api/modules/${m.key}`, body);
      await qc.invalidateQueries({ queryKey: ['modules'] });
      await refresh();
    }, `${m.name} updated`);

  const rows = data!.items.filter((m) => m.key !== 'core');
  return (
    <div>
      <PageHeader title="Module configuration" description="Turn modules on or off for your company, and limit branch-level modules to chosen branches." />
      <Card padded={false}>
        <ul className="divide-y divide-slate-100">
          {rows.map((m) => {
            const can = m.tenantAvailable && m.includedInPlan && me.allBranches;
            return (
              <li key={m.key} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center">
                <div className="flex flex-1 items-start gap-3">
                  <span className="rounded-lg bg-slate-100 p-2 text-slate-600"><Icon name={m.icon} className="h-5 w-5" /></span>
                  <div>
                    <p className="flex flex-wrap items-center gap-2 font-medium text-slate-900">{m.name} <StatusBadge status={m.status} /></p>
                    <p className="text-sm text-slate-500">
                      {!m.tenantAvailable ? 'Not released yet.' : !m.includedInPlan ? 'Upgrade your plan to use this module.' : m.branchScoped ? (m.restrictToBranches ? `Limited to ${m.branchIds.length} branch(es).` : 'Available in all branches.') : 'Company-level module.'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  {m.branchScoped && m.tenantEnabled && can && (
                    <Button size="sm" variant="secondary" onClick={() => { setBranchFor(m); setBranchIds(m.restrictToBranches ? m.branchIds : []); }}>Branches</Button>
                  )}
                  {!m.includedInPlan && m.tenantAvailable && <Badge tone="amber">Upgrade</Badge>}
                  <Switch label={`Enable ${m.name}`} checked={m.tenantEnabled && m.includedInPlan} disabled={!can} onChange={(on) => update(m, { enabled: on })} />
                </div>
              </li>
            );
          })}
        </ul>
      </Card>
      <Modal
        open={!!branchFor}
        onClose={() => setBranchFor(null)}
        title={`${branchFor?.name ?? ''}: branches`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setBranchFor(null)}>Cancel</Button>
            <Button onClick={async () => { if (await update(branchFor!, { enabled: true, branchIds: branchIds.length ? branchIds : undefined })) setBranchFor(null); }}>Save</Button>
          </>
        }
      >
        <p className="mb-3 text-sm text-slate-500">Leave all unticked to make it available in every branch.</p>
        <div className="space-y-2">
          {me.branches.map((b) => <Checkbox key={b.id} label={b.name} checked={branchIds.includes(b.id)} onChange={(on) => setBranchIds((ids) => (on ? [...ids, b.id] : ids.filter((x) => x !== b.id)))} />)}
        </div>
      </Modal>
    </div>
  );
}

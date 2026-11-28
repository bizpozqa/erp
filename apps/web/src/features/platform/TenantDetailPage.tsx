import { PLATFORM_PERMISSIONS as PP } from '@biz/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Alert, Badge, Button, Card, DataTable, DetailList, ErrorState, Field, Input, Modal, PageHeader, Select, Spinner, StatusBadge, Textarea, useConfirm } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { act, useForm } from '../../lib/form';
import { fmtDate, fmtDateTime, titleCase } from '../../lib/format';

function SubscriptionModal({ tenant, open, onClose, onSaved }: { tenant: any; open: boolean; onClose: () => void; onSaved: () => void }) {
  const plans = useQuery({ queryKey: ['platform', 'plans'], queryFn: () => api.get('/api/platform/plans'), enabled: open });
  const s = tenant.subscription;
  const f = useForm({ planId: '', status: 'active', billingCycle: 'monthly', currentPeriodEnd: '', notes: '' });
  useEffect(() => {
    if (open) f.setValues({ planId: s?.planId ?? '', status: s?.status ?? 'active', billingCycle: s?.billingCycle ?? 'monthly', currentPeriodEnd: (s?.trialEndsAt ?? s?.currentPeriodEnd ?? '').slice(0, 10), notes: '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const save = f.submit(async (v) => {
    await api.put(`/api/platform/subscriptions/tenant/${tenant.id}`, v);
    onSaved();
    onClose();
  }, 'Subscription updated');
  return (
    <Modal open={open} onClose={onClose} title="Change subscription" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={() => save()} loading={f.submitting}>Save</Button></>}>
      <form onSubmit={save} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Plan" error={f.errors.planId}><Select {...f.bind('planId')}>{plans.data?.items.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
        <Field label="Status" error={f.errors.status}><Select {...f.bind('status')}>{['trial', 'active', 'expired', 'suspended', 'cancelled'].map((x) => <option key={x} value={x}>{titleCase(x)}</option>)}</Select></Field>
        <Field label="Billing cycle"><Select {...f.bind('billingCycle')}><option value="monthly">Monthly</option><option value="annual">Annual</option></Select></Field>
        <Field label="Valid until" error={f.errors.currentPeriodEnd}><Input type="date" {...f.bind('currentPeriodEnd')} /></Field>
        <Field label="Notes" className="sm:col-span-2"><Textarea {...f.bind('notes')} /></Field>
      </form>
      <p className="mt-3 text-xs text-slate-500">The previous subscription is kept in the history. No payment is taken: billing integration comes later.</p>
    </Modal>
  );
}

export function TenantDetailPage() {
  const { id } = useParams();
  const { can } = useAuth();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [subOpen, setSubOpen] = useState(false);
  const [reason, setReason] = useState('');
  const q = useQuery({ queryKey: ['platform', 'tenant', id], queryFn: () => api.get(`/api/platform/tenants/${id}`) });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={q.refetch} />;
  const t = q.data;
  const reload = () => qc.invalidateQueries({ queryKey: ['platform'] });
  const setStatus = (status: string, label: string) =>
    confirm.ask({
      title: `${label} ${t.name}?`,
      message: (
        <div className="space-y-3">
          <p>{status === 'active' ? 'Its users will be able to sign in again.' : 'Everyone in this company will be signed out and cannot sign in until it is reactivated.'}</p>
          {status !== 'active' && <Input placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} />}
        </div>
      ),
      confirmLabel: label,
      danger: status !== 'active',
      action: () => act(async () => { await api.patch(`/api/platform/tenants/${t.id}/status`, { status, reason }); setReason(''); await reload(); }, `Company ${status === 'active' ? 'activated' : status}`),
    });

  return (
    <div>
      <PageHeader
        title={t.name}
        description={<span className="flex flex-wrap items-center gap-2"><span className="font-mono">{t.code}</span><StatusBadge status={t.status} /></span>}
        actions={can(PP.tenantsStatus) && (
          <>
            {t.status !== 'active' && <Button onClick={() => setStatus('active', 'Activate')}>Activate</Button>}
            {t.status === 'active' && <Button variant="secondary" onClick={() => setStatus('inactive', 'Deactivate')}>Deactivate</Button>}
            {t.status !== 'suspended' && <Button variant="danger" onClick={() => setStatus('suspended', 'Suspend')}>Suspend</Button>}
          </>
        )}
      />
      {t.statusReason && t.status !== 'active' && <div className="mb-4"><Alert tone="warning">Reason: {t.statusReason}</Alert></div>}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="Company profile" className="lg:col-span-2">
          <DetailList items={[
            { label: 'Contact person', value: t.contactPerson }, { label: 'Phone', value: t.phone }, { label: 'Email', value: t.email },
            { label: 'Country', value: t.country }, { label: 'Currency', value: t.currency }, { label: 'Time zone', value: t.timezone },
            { label: 'Address', value: t.address }, { label: 'Registered', value: fmtDate(t.registeredAt) }, { label: 'Notes', value: t.notes },
          ]} />
        </Card>
        <Card title="Subscription" actions={can(PP.subscriptionsManage) && <Button size="sm" variant="secondary" onClick={() => setSubOpen(true)}>Change</Button>}>
          {t.subscription ? (
            <DetailList items={[
              { label: 'Plan', value: t.subscription.plan?.name },
              { label: 'Status', value: <StatusBadge status={t.subscription.effectiveStatus} /> },
              { label: 'Billing', value: titleCase(t.subscription.billingCycle) },
              { label: 'Expires', value: fmtDate(t.subscription.trialEndsAt ?? t.subscription.currentPeriodEnd) },
              { label: 'Limits', value: `${t.subscription.plan?.maxBranches} branches, ${t.subscription.plan?.maxUsers} users` },
            ]} />
          ) : <p className="text-sm text-slate-500">No subscription.</p>}
        </Card>
      </div>
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card title={`Branches (${t.branches.length})`} padded={false}>
          <DataTable rows={t.branches} rowKey={(r: any) => r.id} columns={[
            { key: 'name', header: 'Branch', cell: (r: any) => r.name },
            { key: 'code', header: 'Code', cell: (r: any) => <span className="font-mono text-xs">{r.code}</span> },
            { key: 'status', header: 'Status', cell: (r: any) => <StatusBadge status={r.status} /> },
          ]} />
        </Card>
        <Card title={`Users (${t.users.length})`} padded={false}>
          <DataTable rows={t.users} rowKey={(r: any) => r.id} columns={[
            { key: 'name', header: 'User', cell: (r: any) => <div><p>{r.fullName} {r.isOwner && <Badge tone="blue">Owner</Badge>}</p><p className="text-xs text-slate-500">{r.email}</p></div> },
            { key: 'last', header: 'Last login', cell: (r: any) => fmtDateTime(r.lastLoginAt), hideOnMobile: true },
            { key: 'status', header: 'Status', cell: (r: any) => <StatusBadge status={r.status} /> },
          ]} />
        </Card>
      </div>
      <SubscriptionModal tenant={t} open={subOpen} onClose={() => setSubOpen(false)} onSaved={reload} />
      {confirm.dialog}
    </div>
  );
}
